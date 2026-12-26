// The strict part: air traffic control, the examiner (rule monitor and scoring),
// cockpit warnings and automatic callouts. No THREE, no DOM.
import { KT, FT } from './aircraft-data.js';
import { AIRPORT, onRunway, insideRunwayArea, approachGeometry } from './airport.js';
import { groundHeight, MSL_OFFSET } from './terrain.js';
import { wrap180 } from './physics.js';

const stoppedOn = (ac) => ac.onGround && ac.gs < 0.6;

// ---------------------------------------------------------------------------- ATC
export class ATC {
  constructor(s) { this.s = s; this.queue = []; this.last = null; this.reset('parked'); }

  reset(state) {
    this.state = state;
    // enter = allowed to be on the runway. taxi / takeoff / land = clearances received.
    this.clear = { taxi: state !== 'parked', enter: state === 'lineup', takeoff: false, land: false };
    this.queue.length = 0;
    this.ch = state === 'parked' || state === 'taxi' ? 'ground' : 'tower';
  }

  /** The station on the selected frequency: its name, frequency and short call sign for the log. */
  /** Above the tower's airspace: the en-route controller has the aircraft. */
  get high() { const ac = this.s.ac; return !ac.onGround && ac.altFt > 10500; }
  get station() { return this.high ? { name: 'Control', freq: '128.35', tag: 'CTL' } : this.ch === 'ground' ? { name: 'Ground', freq: AIRPORT.groundFreq, tag: 'GND' } : { name: 'Tower', freq: AIRPORT.towerFreq, tag: 'TWR' }; }
  /** The frequency follows the station that is called: "Skyhaven Ground, ..." or "Skyhaven Tower, ...". */
  tune(text) { const m = /\w (Ground|Tower)\b/.exec(text); if (m) this.ch = m[1].toLowerCase(); }
  /** Near a holding point (or on the runway): the only places to ask for take-off. */
  get atHold() { const { x, z } = this.s.ac; return insideRunwayArea(x, z) || AIRPORT.holdLines.some((h) => Math.hypot(x - h.x, z - h.z) < 45); }

  get cs() { return this.s.ac.spec.callsign; }
  get wind() { const w = this.s.wx; return `wind ${String(Math.round(w.windDir / 10) * 10).padStart(3, '0')} degrees ${Math.round(w.windKt)} knots${w.gustKt > 4 ? ', gusting ' + Math.round(w.windKt + w.gustKt) : ''}`; }

  _pilot(text) { this.s.radio(text, 'radio'); }
  /** short: the clearance in a few words, for the strip that shows while the overhead panel covers the radio. */
  _atc(text, fn, delay = 4, short = '') { this.queue.push(this.s.ac.radioOK ? { t: delay, text, fn, short } : { t: delay, lost: true }); }   // a dead radio: you talk, nobody answers
  /** Climbing away from the approach with a landing clearance: the tower has to know. */
  get goingAround() { const s = this.s, ac = s.ac, g = approachGeometry('09', ac.x, ac.y, ac.z); return this.clear.land && !s.mayday && !ac.onGround && ac.vs > 400 && ac.ra < 3000 && g.dist > -6000 && g.dist < 12000 && Math.abs(g.xtk) < 1500 && Math.abs(wrap180(ac.hdg - 90)) < 45; }
  /** Light signals from the tower for an aircraft without a radio. ICAO: steady green = cleared to land, steady red = give way and go on circling, flashing green (on the ground) = cleared to taxi. */
  _lights() {
    const s = this.s, ac = s.ac, was = this.light;
    if (ac.radioOK || s.ai) { this.light = null; return; }
    if (ac.onGround) { if (s.flags.vacated) { this.light = 'green-flash'; this.clear.taxiIn = true; } else if (!s.flags.flew) this.light = null; }
    else {
      const g = approachGeometry('09', ac.x, ac.y, ac.z), near = ac.vs < 200 && (this._onFinal() && g.dist < 6000 || !!was && ac.ra < 150);   // the lamp stays on to the wheels, also past the aiming point
      if (!near) { if (was === 'red' && (ac.vs > 200 || g.dist < 0)) this._expected = true; this.light = null; if (was) this.clear.land = false; }
      else if (!was) { this.light = this._expected || ['7600', '7700'].includes(ac.sys.xpdr) ? 'green' : 'red'; if (this.light === 'green') this.clear.land = this.clear.enter = true; }   // the code on the radar told the tower: keep the runway free (model)
    }
    if (this.light && this.light !== was) {
      s.banner({ green: 'TOWER LIGHT: STEADY GREEN — cleared to land', red: 'TOWER LIGHT: STEADY RED — do not land, go around', 'green-flash': 'TOWER LIGHT: FLASHING GREEN — cleared to taxi' }[this.light], this.light === 'red' ? 'warn' : 'info', 6);
      s.radio({ green: 'Steady green lamp. We are cleared to land.', red: 'Steady red lamp. We must not land.', 'green-flash': 'Flashing green lamp. We may taxi.' }[this.light], 'radio');   // it stays on the radio card
    }
  }

  /** What the Enter key will do now. Shown on screen. */
  prompt() {
    const s = this.s, ac = s.ac, c = this.clear;
    if (this.queue.length) return 'Wait for the answer...';
    if (s.tcas?.call) return s.tcas.call === 'ra' ? 'Report "TCAS RA"' : 'Report "clear of conflict"';
    if (s.tcas?.ra) return '';   // fly first
    if (this.goingAround) return 'Report "going around"';
    // a lesson in the air shows a call only if it still needs one (the first flight does not: no "inbound for landing" there)
    if (s.mode === 'lesson' && !ac.onGround && !s.item.steps.slice(Math.max(0, s.stepIdx - 1)).some((st) => /Enter/.test((st.hint || '') + (st.act || '')))) return '';
    if (ac.onGround) {
      if (s.flags.landed) return onRunway(ac.x, ac.z) ? '' : (c.taxiIn ? '' : 'Report "runway vacated"');
      if (!ac.anyEngine) return '';
      if (!c.taxi) return 'Request taxi';
      if (!c.takeoff) return this.atHold ? 'Report "ready for departure"' : '';
      return '';
    }
    if (this.high) return '';   // the tower is far below: no circuit call up here
    if (!c.land) return this.state === 'pattern' || this._onFinal() ? 'Request landing clearance' : 'Call the tower: inbound for landing';
    return '';
  }

  _onFinal() {
    const ac = this.s.ac;
    const g = approachGeometry('09', ac.x, ac.y, ac.z);
    return g.dist > 0 && g.dist < 22000 && Math.abs(g.xtk) < 1200 && Math.abs(wrap180(ac.hdg - 90)) < 45;
  }

  request() {
    const s = this.s, ac = s.ac, c = this.clear, cs = this.cs;
    if (this.queue.length) return;
    if (s.tcas?.call) return s.tcas.report();
    if (ac.onGround) {
      if (s.flags.landed) {
        if (onRunway(ac.x, ac.z) || c.taxiIn) return;
        this._pilot(`Skyhaven Tower, ${cs}, runway vacated.`);
        this._atc(`${cs}, roger. Taxi to ${ac.type === 'c172' ? 'general aviation parking via Alpha and Charlie' : 'stand Romeo 1 via Alpha and Bravo'}.`, () => { c.taxiIn = true; }, 4, ac.type === 'c172' ? 'Taxi to parking via Alpha and Charlie' : 'Taxi to stand R1 via Alpha and Bravo');
        return;
      }
      if (!ac.anyEngine) return;
      if (!c.taxi) {
        this._pilot(`Skyhaven Ground, ${cs}, ${ac.type === 'c172' ? 'general aviation apron' : 'stand Romeo 1'}, request taxi.`);
        this._atc(`${cs}, Skyhaven Ground. Taxi to holding point Alpha 1, runway 09, via ${ac.type === 'c172' ? 'Charlie' : 'Bravo'} and Alpha. QNH 1013.`, () => { c.taxi = true; this.state = 'taxi'; }, 4, `Taxi via ${ac.type === 'c172' ? 'Charlie' : 'Bravo'} and Alpha · Hold A1 · RWY 09`);
        return;
      }
      if (!c.takeoff) {
        if (!this.atHold) return s.banner('Taxi to the holding point first', 'info', 2.5);   // same rule as the prompt
        this._pilot(`Skyhaven Tower, ${cs}, ready for departure, runway 09.`);
        this._atc(`${cs}, Skyhaven Tower, ${this.wind}. Runway 09, cleared for take-off.`, () => { c.takeoff = true; c.enter = true; this.state = 'departure'; }, 4, 'Cleared for take-off · RWY 09');
        return;
      }
      return;
    }
    if (this.goingAround) {
      s.flags.toldGA = true; c.land = false; this.state = 'pattern';
      this._pilot(`Skyhaven Tower, ${cs}, going around.`);
      this._atc(`${cs}, roger. Climb straight ahead to ${ac.type === 'c172' ? '1000' : '3000'} feet.`, null, 4, `Climb straight ahead · ${ac.type === 'c172' ? '1000' : '3000'} ft`);
      return;
    }
    if (c.land) return;
    if (this.state === 'pattern' || this._onFinal()) {
      this._pilot(`${cs}, final runway 09.`);
      this._atc(`${cs}, ${this.wind}. Runway 09, cleared to land.`, () => { c.land = true; }, 4, 'Cleared to land · RWY 09');
    } else {
      const d = Math.round(Math.hypot(ac.x, ac.z) / 1852);
      this._pilot(`Skyhaven Tower, ${cs}, ${d} miles from the airport, ${Math.round(ac.altFt / 100) * 100} feet, inbound for landing.`);
      this._atc(ac.type === 'c172'
        ? `${cs}, Skyhaven Tower. Join left downwind runway 09, circuit height 1000 feet. QNH 1013. Report final.`
        : `${cs}, Skyhaven Tower. Descend 3000 feet, cleared ILS approach runway 09. QNH 1013. Report established.`, () => { this.state = 'pattern'; }, 4, ac.type === 'c172' ? 'Left downwind RWY 09 · 1000 ft · Report final' : 'Descend 3000 ft · Cleared ILS RWY 09');
    }
  }

  mayday() {
    const s = this.s, cs = this.cs;
    if (s.mayday) return;
    s.mayday = true;
    s.ac.sys.xpdr = '7700';
    this.queue.length = 0;
    this._pilot(`MAYDAY, MAYDAY, MAYDAY. ${cs}. Emergency. Request immediate landing.`);
    const ok = () => { this.clear.land = true; this.clear.enter = true; }, ac = s.ac;
    if (this.high) this._atc(`${cs}, Haven Control, roger MAYDAY. Descend when ready, no traffic below you. Skyhaven is ${Math.round(Math.hypot(ac.x, ac.z) / 1852)} miles, heading ${String(Math.round(((Math.atan2(-ac.x, ac.z) * 180 / Math.PI + 360) % 360) / 10) * 10 || 360).padStart(3, '0')}. All runways are available for you.`, ok, 3.5, 'Mayday received · Descend when ready');
    else this._atc(`${cs}, Skyhaven Tower, roger MAYDAY. All runways are available, you are cleared to land. ${this.wind}. Emergency services are standing by.`, ok, 3.5, 'Mayday received · Cleared to land, any runway');
  }

  /** PAN PAN: urgent, but no direct danger (a sick passenger, one failure that is not critical). Priority, not every rule off. */
  pan() {
    const s = this.s, cs = this.cs;
    if (s.mayday || s.pan) return;
    s.pan = true;
    const air = !s.ac.onGround;
    this.queue.length = 0;
    this._pilot(`PAN PAN, PAN PAN, PAN PAN. ${cs}. ${s.cabin?.medical ? 'Medical emergency on board' : s.cabin?.burn ? 'Smoke in the cabin' : 'Technical problem'}. Request ${air ? 'priority landing' : 'assistance'}.`);
    this._atc(air ? `${cs}, Skyhaven Tower, roger PAN PAN. You are number one, runway 09, cleared to land. ${this.wind}.${s.cabin?.medical ? ' An ambulance will meet you at the stand.' : ''}` : `${cs}, Skyhaven Tower, roger PAN PAN. Hold position. Help is on the way.`, () => { if (air) { this.clear.land = true; this.state = 'pattern'; } }, 3.5, air ? 'PAN PAN received · Number one, cleared to land' : 'PAN PAN received · Hold position');
  }

  update(dt) {
    this._lights();
    const q = this.queue[0];
    if (q?.lost) { q.t -= dt; if (q.t <= 0) { this.queue.shift(); this.unanswered = (this.unanswered || 0) + 1; this.s.banner('NO ANSWER — check volume, frequency and headset', 'caution', 5); } }
    else if (q) { q.t -= dt; if (q.t <= 0) { this.queue.shift(); this.s.radio(q.text, 'atc'); if (q.short) this.last.short = q.short; q.fn?.(); } }
  }
}

// ---------------------------------------------------------------------------- Cabin (what the captain owes to the people behind the door)
// s.cabin. Seconds and distances here are our own values (model), not from a manual.
const CABIN_WORK = 45, CABIN_BASE = 25;   // seconds of work for "Cabin secure"; the part that the crew does alone during the taxi (sign ON)
const BROKEN = ['gear-collapse', 'belly', 'collision', 'wing-strike', 'high-energy', 'ditching'];

export class Cabin {
  constructor(s) {
    this.s = s; this.secure = s.ac.type !== 'a320'; this.braceCalled = null; this.evac = { ordered: false, t: null }; this.remainSeated = false; this.pa = [];
    this.work = null; this.base = 0; this.medical = null; this._stopped = 0; this._init = false; this._sure = -99; this._off = 0; this._sick = 0;
    this.smoke = 0; this.smokeSource = null; this.burn = null;       // smoke 0..1, 'lav-front' | 'lav-rear' | 'cabin', and the fire behind it
    this.turbulence = 0; this.rough = false; this.jolt = null; this.help = null;   // rough: rough air is announced. jolt: people may be hurt. help: a pilot needs the crew
  }
  get jet() { return this.s.ac.type === 'a320'; }
  /** Mirror of the switch. The C172 has no sign: belts are always on. */
  get seatBelt() { return this.jet ? !!this.s.ac.sys.seatbelts : true; }
  get stopped() { const ac = this.s.ac; return (ac.onGround || !!ac.ditched) && ac.gs < 0.6; }
  get fire() { const ac = this.s.ac; return !!ac.wreck?.fire || ac.engines.some((e) => e.fire); }
  /** An evacuation can be right here: fire, water, or a broken aircraft. */
  get danger() { const ac = this.s.ac; return this.fire || this.smoke > 0.12 || !!ac.ditched || BROKEN.includes(ac.wreck?.kind); }
  /** The stop was not normal: the cabin waits for one of the two commands. */
  get decision() { return this.stopped && (this.danger || !!this.s.ac.wreck || !!this.s.hadFire) && !this.evac.ordered && !this.remainSeated; }

  _say(text) { this.pa.push({ t: this.s.t, text }); this.s.radio(text, 'radio'); }

  /** A fire inside the cabin. The crew can fight a fire in a lavatory. A fire behind a panel (hidden) they cannot reach. Times are our own (model). */
  startSmoke(source, hidden = source === 'cabin') { this.secure = false;
    this.smokeSource = source; this.burn = { t: 0, hidden, out: false, said: 0 };
    this.s.crew(hidden ? 'Captain, thick smoke comes out of the ceiling panels. We cannot find the fire.' : `Captain, smoke comes from the ${source === 'lav-rear' ? 'rear' : 'front'} lavatory. We fight the fire now.`);
  }
  _smoke(dt) {
    const b = this.burn, s = this.s, ac = s.ac; if (!b) return;
    b.t += dt;
    if (!b.hidden && !b.out && b.t > 170) { b.out = true; s.crew('Captain, the fire is out. The smoke is still in the cabin. One of us watches the lavatory.'); }
    else if (!b.hidden && !b.said && b.t > 60) { b.said = 1; s.crew('Captain, the first extinguisher is empty. We use the second one. People at the rear cannot breathe well.'); }
    else if (b.hidden && b.t > 150 * (b.said + 1)) { b.said++; s.crew(['Captain, the smoke gets worse. We must land now.', 'Captain, people cannot breathe. How long?', 'Captain, the floor is hot.'][Math.min(b.said - 1, 2)]); }
    this.smoke = Math.max(0, Math.min(b.hidden ? 1 : 0.6, this.smoke + dt * (b.out ? -1 / 500 : b.hidden ? 1 / 420 : 1 / 240)));
    if (ac.onGround) return;
    const air = !ac.sys.masks && this.smoke > 0.25; b.breath = Math.max(0, (b.breath || 0) + (air ? dt / 100 : -dt / 20)); s.flags.hypoxia = Math.min(1, b.breath);
    if (b.breath > 1) s.incap ??= { t: s.t, why: 'smoke' };
    if (b.hidden && b.t > 660 && ac.fail.fbw !== 'direct') { ac.fail.fbw = 'direct'; s.banner('F/CTL DIRECT LAW', 'warn'); }
    if (b.hidden && b.t > 900) ac.crash('The fire inside the cabin burned through the flight controls.');
  }
  /** People and things flew about: the captain has to ask who is hurt. */
  _jolts() {
    const s = this.s, ac = s.ac;
    if (!ac.onGround && ac.airTime > 5 && (ac.nz > 1.95 || ac.nz < 0.1)) this.jolt = { t: s.t, asked: false };
  }

  update(dt) {
    const s = this.s, ac = s.ac;
    if (!ac.crashed) this._smoke(dt);
    if (!this.jet) return;
    this._jolts();
    if (!this._init) {   // a flight that starts on the runway or on the approach: the cabin is ready already
      this._init = true;
      this.secure = this.seatBelt && (ac.onGround ? insideRunwayArea(ac.x, ac.z) && ac.anyEngine : ac.altFt < 10500);
      if (s.cfg?.randomFail && Math.random() < 0.3) this._sick = 200 + Math.random() * 300;
    }
    if (ac.crashed) return;
    const kt = ac.gs / KT;
    this._off = this.seatBelt ? 0 : this._off + dt;
    if (this._off > 5 || (!ac.onGround && ac.altFt > 10500)) this.secure = false;   // people stand up, the service starts
    if (s.flags.vacated && kt < 1 && !ac.anyEngine) this.secure = false;
    const speed = !this.seatBelt ? 0 : ac.onGround && kt > 20 ? 0.4 : Math.abs(ac.nz - 1) > 0.3 ? 0.4 : 1;   // fast taxi or rough air: slow work
    if (this.work) {
      this.work.left -= dt * (this.work.kind ? 1 : speed);
      if (this.work.left <= 0) {
        const k = this.work.kind; this.work = null;
        if (k === 'ask') { const i = s.out?.state.injuries || {}, n = (i.minor || 0) + (i.serious || 0); this.jolt = null; if (n) this.medical = { t: s.t, who: n > 1 ? `${n} people` : 'one person', what: i.serious ? 'broken bones' : 'cuts and bruises' }; s.crew(n ? `Captain, ${n === 1 ? 'one person is' : n + ' people are'} hurt${i.serious ? `, ${i.serious} badly` : ''}. We need a doctor on the ground.` : 'Captain, nobody is hurt. The cabin is calm.'); }
        else if (k === 'help') { this.help.done = true; s.crew('Captain, your first officer is clear of the controls. The seat is back and the belt is locked. We give oxygen.'); }
        else { this.secure = true; this.base = 0; s.crew(k === 'seated' ? 'Cabin crew are seated.' : 'Cabin secure.'); }
      }
    } else if (ac.onGround && ac.anyEngine && !this.secure) this.base = Math.min(CABIN_BASE, this.base + dt * speed);
    if (this._sick && s.flags.flew && s.t > this._sick && !ac.onGround) { this._sick = 0; this.medical = { t: s.t, who: 'passenger', what: 'chest pain' }; s.crew('Captain, a passenger has strong chest pain. We need a doctor on the ground.'); }
    if (s.ai && this.prompt()?.key === '7') this.call();   // the AI captain does this duty
  }

  /** The call that fits now: { key, text } or null. main.js shows it next to the radio call. */
  prompt() {
    const s = this.s, ac = s.ac, jet = this.jet;
    if (this.evac.ordered) return null;
    if (this.decision) return this.danger ? { key: '9', text: jet ? 'Evacuate' : 'Everybody out', alt: { key: '0', text: 'Remain seated (zero)' } } : { key: '0', text: 'Remain seated (zero)', alt: { key: '9', text: 'Evacuate' } };
    if (ac.crashed || this.stopped && s.flags.landed) return null;
    const dead = !ac.onGround && ac.engines.every((e) => e.failed || !e.running), gear = ac.fail.gearStuck && ac.vs < 0;
    if (this.braceCalled === null && !ac.onGround && ((dead && ac.ra < 1500) || (gear && ac.ra < 1000)) && ac.airTime > 5) return { key: '8', text: 'Brace for impact' };
    if (this.help && !this.help.done && !this.work) return { key: '7', text: 'Cabin crew to the cockpit' };
    if (this.jolt && !this.jolt.asked && s.t - this.jolt.t > 4 && !this.work) return { key: '7', text: 'Ask the cabin: who is hurt?' };
    if (this.rough && !this.secure && !this.work) return this.seatBelt ? { key: '7', text: 'Cabin crew, be seated' } : { key: ';', text: 'Seat-belt sign ON' };
    if (this.burn && !s.pan && !s.mayday) return { key: 'M', text: 'MAYDAY', alt: { key: '\\', text: 'PAN PAN' } };
    if (this.medical && !s.pan && !s.mayday) return { key: '\\', text: 'PAN PAN' };
    if (!jet || this.work || this.secure) return null;
    const out = ac.onGround && !s.flags.landed && s.atc.clear.taxi && ac.anyEngine, down = !ac.onGround && ac.altFt < 12000 && (ac.vs < -300 || s.atc.state === 'pattern' || s.atc._onFinal());
    if (!out && !down) return null;
    return this.seatBelt ? { key: '7', text: out ? 'Cabin crew, prepare for take-off' : 'Cabin crew, prepare for landing' } : { key: ';', text: 'Seat-belt sign ON' };
  }

  /** Key 7. */
  call() {
    const s = this.s, ac = s.ac;
    if (!this.jet) return s.banner('No cabin crew in this aircraft', 'info', 2);
    if (this.work) return s.banner('The cabin crew is working', 'info', 2);
    if (ac.crashed || this.stopped && s.flags.landed) return;
    if (this.help && !this.help.done) { this._say('Cabin crew to the cockpit, please. Now.'); this.work = { left: 14, kind: 'help' }; return; }
    if (this.jolt && !this.jolt.asked && s.t - this.jolt.t > 4) { this.jolt.asked = true; this._say('Cabin crew, this is the captain. Is anybody hurt?'); this.work = { left: 8, kind: 'ask' }; return; }
    if (this.rough && !this.secure) { this._say('Cabin crew, be seated immediately.'); if (!this.seatBelt) s.crew('Captain, the seat-belt sign is OFF.'); this.work = { left: 14, kind: 'seated' }; return; }
    if (this.secure) { this._say('Cabin crew, please be seated.'); return; }
    if (ac.onGround && !ac.anyEngine) return s.banner('Start the engines first', 'info', 2);
    this._say(ac.onGround ? 'Cabin crew, prepare for take-off.' : ac.altFt < 14000 ? 'Cabin crew, prepare for landing.' : 'Cabin crew, please be seated.');
    if (!this.seatBelt) s.crew('Captain, the seat-belt sign is OFF.');
    this.work = { left: Math.max(8, CABIN_WORK - this.base) };
  }
  /** Key 8. */
  brace() {
    const s = this.s;
    if (this.stopped) return s.banner('The aircraft does not move', 'info', 2);
    if (this.braceCalled !== null && s.t - this.braceCalled < 90) return;   // later: a new approach needs a new command
    this.braceCalled = s.t; this._say('Brace for impact! Brace! Brace!');
  }
  /** Key 9. Without a visible reason it asks for a second press. */
  evacuate() {
    const s = this.s, ac = s.ac;
    if (this.evac.ordered) return;
    if (!this.stopped) return s.banner('Stop the aircraft first', 'info', 2.5);
    if (!this.danger && s.t - this._sure > 5) { this._sure = s.t; return s.banner('NO FIRE SEEN — press 9 again to evacuate', 'caution', 4); }
    this.evac = { ordered: true, t: s.t }; this.remainSeated = false;
    this._say(this.jet ? 'Evacuate! Evacuate! Evacuate!' : 'Unlock the doors. Everybody out!');
    if (!this.danger) s.mon.add('evacNeedless', 10, 'Evacuation without fire, smoke or danger. Slides hurt people.');
    if (ac.engines.some((e) => e.running)) { s.mon.add('evacEng', 10, 'Evacuation with an engine running.'); s.banner('ENGINE STILL RUNNING', 'warn', 4); }
  }
  /** Key 0. */
  remain() {
    const s = this.s;
    if (this.evac.ordered || this.remainSeated) return;
    if (!this.stopped) return s.banner('Stop the aircraft first', 'info', 2.5);
    this.remainSeated = true; this._say(this.jet ? 'Cabin crew and passengers, remain seated.' : 'Stay in your seat.');
  }
}

// ---------------------------------------------------------------------------- Monitor (the examiner)
/** Height of the stable-approach gate, feet. Flight Safety Foundation: 1,000 ft in cloud, 500 ft in visual flight. The Cessna gate is a game value: at 500 ft it is still in the turn to final. */
export const gateFt = (ac) => (ac.type === 'a320' ? 1000 : 400);
/** What is not stable, or null. g = approachGeometry. Speed (up to +20 kt) and sink rate (1,000 ft/min) of the A320: Flight Safety Foundation. The other limits are game values. A = Monitor.allow. */
export function unstableWhy(ac, g, A = {}) {
  const jet = ac.type === 'a320', v = ac.approachKt, why = [];
  if (ac.ias > v + (jet ? 20 : 15)) why.push(`too fast (${Math.round(ac.ias)} knots)`);
  if (ac.ias < v - 6 && !A.stall) why.push(`too slow (${Math.round(ac.ias)} knots)`);
  if (ac.vs < -(jet ? Math.max(1000, 6.4 * v) : 900))   // a landing without flaps is faster: the same 3 degrees need more feet per minute (briefed, as the FSF text permits)
    why.push('sink rate too high');
  if (jet && ac.surf.gearPos < 1 && !A.gearUp) why.push('gear not down');
  if (!A.noFlaps && !ac.flapsDead && ac.ctl.flapIndex < (jet ? 3 : 2)) why.push('flaps not set');
  if (Math.abs(g.locDeg) > 1.2) why.push('not on the centreline');
  if (Math.abs(g.gsDeg) > 0.7) why.push(g.gsDeg > 0 ? 'too high' : 'too low');
  return why.length ? why.join(', ') : null;
}
export class Monitor {
  constructor(s) {
    this.s = s;
    this.items = [];          // { t, key, pts, text, critical }
    this.good = [];           // positive notes
    this.cool = {};
    this.tm = {};             // timers for "sustained" checks
    this.allow = {};          // scenario exceptions: stall, steep, low, fast, offRunway, gearUp ...
    this.critical = false;
    this.landing = null;
    this.landings = 0;
    this.strict = true;
  }

  get score() { return Math.max(0, 100 - this.items.reduce((n, i) => n + i.pts, 0)); }

  add(key, pts, text, o = {}) {
    const s = this.s;
    if (this.allow[key]) return false;   // a scenario can switch a rule off, e.g. a forced landing may leave the runway
    if (this.cool[key] !== undefined && s.t - this.cool[key] < (o.cooldown ?? 30)) return false;
    this.cool[key] = s.t;
    this.items.push({ t: s.t, key, pts, text, critical: !!o.critical });
    if (o.critical) this.critical = true;
    s.toast(text, o.critical ? 'bad' : 'warn', pts);
    return true;
  }
  note(text) { this.good.push(text); }

  /** true when cond has been true for secs. */
  sus(key, cond, secs) {
    const dt = this.s.dt;
    this.tm[key] = cond ? (this.tm[key] || 0) + dt : 0;
    return this.tm[key] >= secs;
  }

  update() {
    const s = this.s, ac = s.ac, sp = ac.spec, lim = sp.limits, c = ac.ctl, y = ac.sys, A = this.allow;
    const jet = ac.type === 'a320';
    const cl = s.atc.clear;
    const emergency = s.mode === 'emergency' || s.mayday;
    if (ac.crashed) return;
    // Unconscious crew: nobody flies. The aircraft goes on as it is. No accident is invented: the exercise stops after 20 seconds.
    if (s.incap) {
      const smoke = s.incap.why === 'smoke'; s.flags.hypoxia = 1;
      if (this.add('incap', 60, smoke ? 'You lost consciousness in the smoke. No oxygen mask.' : 'You lost consciousness. No oxygen mask in time.', { critical: true, cooldown: 1e9 })) s.banner('YOU LOST CONSCIOUSNESS', 'warn');
      if (s.t - s.incap.t > 20) s.endRes ??= { ok: false, text: `Both pilots lost consciousness${smoke ? ' in the smoke' : ''}: no oxygen mask${smoke ? '' : ' in time'}. Nobody flies the aircraft. The exercise stops here. A real aircraft flies on until the fuel is gone, as Helios flight 522 did in 2005.` };
      return;
    }

    if (ac.onGround) {
      const onRw = onRunway(ac.x, ac.z), inArea = insideRunwayArea(ac.x, ac.z);
      const kt = ac.gs / KT;
      if (this.sus('taxi', !inArea && kt > lim.taxiKt + 6 && ac.groundTime > 3 && !s.flags.rollout, 2)) this.add('taxi', 4, `Taxi speed too high: ${Math.round(kt)} knots. The limit is ${lim.taxiKt}.`);
      if (this.sus('grass', ac.surface === 'grass' && ac.gs > 1, 0.6) && !A.offRunway) this.add('excursion', 12, 'You left the paved surface.', { cooldown: 60 });
      if (inArea && !(cl.enter || cl.takeoff || cl.land || s.flags.landed || s.mayday) && ac.anyEngine) this.add('incursion', 30, 'Runway incursion. Stop before the hold-short line.', { critical: true, cooldown: 600 });
      if (onRw && !s.flags.landed && !cl.takeoff && !s.mayday && kt > 40 && c.throttle > 0.6) this.add('noTakeoffClr', 25, 'Take-off without a clearance.', { critical: true, cooldown: 600 });
      if (this.sus('beacon', ac.anyEngine && !y.lights.beacon, 25)) this.add('beacon', 2, 'Beacon is OFF with the engine running.', { cooldown: 600 });
      if (jet && c.throttle > 0.7 && ac.ias < 80 && !s.flags.landed) {
        const bad = c.flapIndex === 0 ? 'flaps are UP' : c.flapIndex > 3 ? 'flaps are FULL' : c.parkBrake ? 'parking brake is SET' : ac.surf.spoilerPos > 0.1 ? 'speed brakes are OUT' : null;
        if (bad && !A.config) { if (this.add('config', 10, `Take-off configuration warning: ${bad}.`, { cooldown: 120 })) s.banner('T.O CONFIG', 'warn'); }
      }
      // Start of the take-off roll: the before-take-off items must be done.
      if (onRw && !s.flags.landed && !s.flags.flew && kt > 30 && c.throttle > 0.6 && !this._toChecked) {
        this._toChecked = true;
        if (!emergency) {
          if (!y.lights.landing || !y.lights.strobe) this.add('toLights', 3, 'Landing lights and strobes must be ON for take-off.');
          if (!jet && y.fuelSel !== 'BOTH') this.add('fuelSel', 5, 'The fuel selector must be on BOTH for take-off and landing.');
          if (!jet && (y.magSel !== 'BOTH' || ac.engines[0].rough)) this.add('magTO', 8, 'Take-off with an engine that does not run on two good magnetos.');
          if (!jet && c.flapIndex > 1) this.add('toFlaps', 5, 'Wrong flap setting for take-off.');
          if (jet && !y.seatbelts) this.add('belts', 4, 'Seat-belt sign was OFF for take-off.');
          else if (jet && s.cabin && !s.cabin.secure) this.add('cabinTO', 8, 'Take-off before the cabin crew reported "Cabin secure".');
          if (jet && !c.spoilersArmed) this.add('toSpl', 2, 'Ground spoilers were not armed for take-off.');
          if (s.wxNight && !y.lights.nav) this.add('navNight', 2, 'Navigation lights must be ON at night.');
        }
      }
      return;
    }

    // ---- in the air
    this._toChecked = false;
    if (this.sus('stallw', ac.stallWarn, 1.0) && !A.stall) this.add('stallWarn', 8, 'Stall warning. The speed was too low or the pull too hard.', { cooldown: 20 });
    if (this.sus('stall', ac.stalled, 0.5) && !A.stall) this.add('stall', 15, 'The aircraft stalled.', { cooldown: 20, critical: s.mode === 'exam' });
    const vmax = Math.min(lim.vne, lim.vmo);
    if (this.sus('ovs', ac.ias > vmax + 3 || ac.mach > lim.mmo + 0.01, 2)) this.add('overspeed', 10, ac.ias > vmax + 3 ? `Overspeed: ${Math.round(ac.ias)} knots. The limit is ${vmax}.` : `Overspeed: Mach ${ac.mach.toFixed(2)}. The limit is Mach ${lim.mmo}.`);
    if (jet && this.sus('s250', ac.altFt < 9500 && ac.ias > 262, 8) && !A.fast && !emergency) this.add('s250', 3, 'Speed above 250 knots below 10 000 feet.', { cooldown: 120 });
    const fi = Math.ceil(ac.surf.flapPos - 0.02);
    if (fi > 0 && this.sus('vfe', ac.ias > sp.flaps[fi].vfe + 5, 3)) this.add('vfe', 6, `Flap speed limit exceeded: ${Math.round(ac.ias)} knots with flaps ${sp.flaps[fi].label} (limit ${sp.flaps[fi].vfe}).`);
    if (jet && this.sus('vle', ac.surf.gearPos > 0 && ac.ias > lim.vle + 5, 3)) this.add('vle', 6, `Landing gear speed limit exceeded (limit ${lim.vle}).`);
    const bank = Math.abs(ac.roll);
    if (this.sus('bank', bank > (jet ? 35 : 45), 2) && !A.steep) this.add('bank', bank > 60 ? 10 : 4, `Bank angle ${Math.round(bank)} degrees. ${jet ? 'Passengers feel more than 30.' : 'Normal turns use 30 or less.'}`);
    if (this.sus('g', ac.nz > lim.gPos || ac.nz < lim.gNeg, 0.3)) this.add('g', 10, `Load factor ${ac.nz.toFixed(1)} g. The limit is ${lim.gPos} g.`);
    const farFromRunway = Math.abs(ac.z) > 900 || Math.abs(ac.x) > 9500;
    if (this.sus('low', ac.ra < 400 && farFromRunway && ac.airTime > 20, 6) && !A.low && !emergency) this.add('low', 8, 'Low flying: below 500 feet away from the runway.', { cooldown: 90 });

    // Duties to the cabin.
    if (jet && s.cabin && !emergency) {
      const rough = s.wx.turbulence > 0.5;
      if (this.sus('belts', !y.seatbelts && ac.altFt < 9500, 20)) this.add('belts', 3, 'Seat-belt sign OFF below 10 000 feet.', { cooldown: 300 });
      if (this.sus('beltsT', !y.seatbelts && (rough || Math.abs(ac.nz - 1) > 0.6), rough ? 15 : 0.5)) this.add('beltsTurb', 5, 'Seat-belt sign OFF in rough air.', { cooldown: 300 });
      if (this.sus('sick', s.cabin.medical && !s.pan && !s.mayday, 120)) this.add('medical', 6, 'A passenger is very ill. No PAN PAN call was made.', { cooldown: 900 });
    }

    // Radio failure, smoke, empty tank: what the pilot owes in any flight.
    if (this.sus('nordo', !ac.radioOK && !['7600', '7700'].includes(y.xpdr), 90)) this.add('nordo', 5, 'Radio failure: the transponder was not set to 7600.', { cooldown: 900 });
    if (this.sus('smokeCall', s.cabin?.burn && !s.pan && !s.mayday, 60)) this.add('smokeCall', 10, 'Smoke in the cabin. No MAYDAY or PAN PAN call was made.', { cooldown: 900 });
    if (this.sus('dryTank', !jet && ac.fuelFeed <= 0 && !ac.fuelLeak && !ac.sys.fuelShutoff, 1)) this.add('dryTank', 12, ac.fuelKg > 0 ? 'The engine stopped: the selected tank is empty. The other tank has fuel.' : 'The engine stopped: no fuel left. You must always land with a reserve.', { cooldown: 900 });

    // Stable approach gate.
    const g = approachGeometry('09', ac.x, ac.y - sp.cgHeight, ac.z);
    const onFinal = g.dist > 0 && g.dist < 9000 && Math.abs(g.xtk) < 400 && ac.vs < -100;
    const gate = gateFt(ac);
    if (onFinal && ac.ra < gate && ac.ra > gate - 120 && !this._gateDone) {
      this._gateDone = true;
      this._unstable = unstableWhy(ac, g, A);
      if (this._unstable && !emergency) s.toast(`Not stable at ${gate} feet: ${this._unstable}. The correct action is a go-around.`, 'warn');
      else if (!emergency) this.note(`Stable approach at ${gate} feet.`);
    }
    if (ac.ra > gate + 300) {
      if (this._gateDone && this._unstable && ac.vs > 300) this.note('Good decision: you went around from an unstable approach.');
      this._gateDone = false; if (ac.vs > 300) this._unstable = null;
    }
  }

  /** Physics events. */
  onEvent(e) {
    const s = this.s, ac = s.ac, sp = ac.spec, A = this.allow, jet = ac.type === 'a320';
    const emergency = s.mode === 'emergency' || s.mayday;
    if (e.type === 'damage') { this.add('dmg_' + e.what, e.what === 'tailstrike' ? 15 : 12, e.text, { cooldown: 5, critical: s.mode === 'exam' && e.what !== 'scrape' }); return; }
    if (e.type !== 'touchdown') return;
    if (this.landing && s.t - this.landing.t < 0.25) return;   // the second main wheel of the same touchdown, not a bounce
    const bounce = this.landing && s.t - this.landing.t < 7;
    if (bounce) { if (s.t - (this._bounceT ?? -9) > 0.25) this.landing.bounces++; this._bounceT = s.t; this.add('bounce', 5, 'Bounced landing. Do not push forward after a bounce: hold the attitude or go around.', { cooldown: 5 }); return; }
    this.landings++;
    const onRw = onRunway(e.x, e.z);
    const rw = AIRPORT.runway, fromThr = Math.abs(wrap180(ac.hdg - 90)) < 90 ? e.x - rw.x1 : rw.x2 - e.x, zone = Math.round(Math.min(900, rw.length / 3));   // touchdown zone: 900 m, on a short runway the first third
    const L = this.landing = { t: s.t, fpm: e.fpm, dev: Math.abs(e.z), fromThr, bounces: 0, vref: ac.approachKt, kt: e.kt, onRw, surface: e.surface, pitch: e.pitch, roll: e.roll };
    const fpm = Math.round(e.fpm);
    if (e.belly && !A.gearUp) this.add('gearup', 40, 'Landing with the gear UP.', { critical: true });
    if (!onRw) {
      if (!A.offRunway && !emergency) this.add('offRw', 30, e.surface === 'taxiway' ? 'You landed on a taxiway.' : 'You touched down off the runway.', { critical: true });
      return;
    }
    if (s.atc.light === 'red') this.add('redLight', 30, 'You landed against a steady red light from the tower.', { critical: true });
    else if (!s.atc.clear.land && !s.mayday) this.add('noLandClr', 15, 'Landing without a clearance.');
    if (e.fpm >= sp.limits.hardVS) { /* damage event already recorded */ }
    else if (e.fpm > sp.limits.hardVS * 0.7) this.add('firm', 6, `Very firm touchdown: ${fpm} feet per minute.`);
    else if (e.fpm > sp.limits.hardVS * 0.45 && !jet) this.add('firm', 3, `Firm touchdown: ${fpm} feet per minute.`);
    else this.note(`Touchdown at ${fpm} feet per minute${e.fpm < 130 ? ' — very smooth' : ''}.`);
    if (L.dev > 12) this.add('centre', 8, `Touchdown ${L.dev.toFixed(0)} m from the centreline.`);
    else if (L.dev > 5) this.add('centre', 3, `Touchdown ${L.dev.toFixed(0)} m from the centreline.`);
    else this.note('On the centreline.');
    if (fromThr < 0) this.add('short', 25, 'You touched down before the runway threshold.', { critical: true });
    else if (fromThr > zone && !emergency) this.add('long', 8, `Long landing: ${Math.round(fromThr)} m after the threshold. The touchdown zone is the first ${zone} m.`);
    else if (fromThr > 150) this.note(`Touchdown ${Math.round(fromThr)} m after the threshold: inside the touchdown zone.`);
    if (e.nose) this.add('noseFirst', 10, 'The nose wheel touched first. Hold the nose up in the flare.');
    if (Math.abs(e.roll) > 6) this.add('tdBank', 4, `Wings not level at touchdown (${Math.abs(e.roll).toFixed(0)} degrees).`);
    if (e.kt > ac.approachKt + 15 && !A.noFlaps) this.add('tdFast', 4, `Touchdown too fast: ${Math.round(e.kt)} knots.`);
    if (this._unstable && (!emergency || A.gate)) this.add('unstable', 8, `You continued an unstable approach (${this._unstable}).`);
    if (jet && !emergency && s.cabin) {
      if (!ac.sys.seatbelts) this.add('belts', 4, 'Seat-belt sign was OFF for landing.');
      else if (!s.cabin.secure) this.add('cabinLdg', 6, 'The cabin was not prepared for the landing.');
    }
    if (jet && !emergency && !A.noFlaps && !ac.fail.hydraulics) {
      if (!ac.ctl.spoilersArmed && ac.surf.spoilerPos < 0.5) this.add('ldgSpl', 3, 'Ground spoilers were not armed for landing.');
    }
    if (!s.sysLandingLightChecked && !ac.sys.lights.landing && !emergency && !ac.fail.alternator) this.add('ldgLight', 2, 'Landing lights were OFF for landing.');
  }

  /** Summary for the debrief. */
  result(passMark = 75) {
    const score = this.s.ac.crashed ? 0 : this.score;
    const pass = !this.s.ac.crashed && !this.critical && score >= passMark;
    const grade = this.s.ac.crashed ? 'ACCIDENT' : this.critical ? 'FAIL' : score >= 90 ? 'EXCELLENT' : score >= passMark ? 'PASS' : 'FAIL';
    return { score, pass, grade, critical: this.critical, cause: this.items.find((i) => i.critical)?.text || '', items: this.items, good: this.good, landing: this.landing };
  }
}

// ---------------------------------------------------------------------------- TCAS II (A320)
// Traffic in s.traffic with `air: true` has altFt, vs (fpm), vx, vz (m/s). Times and heights: TCAS II version 7.1, the level between 2,350 and 5,000 ft
// (TA 40 s, RA 25 s, 850 / 600 ft): from memory, so they are never shown to the player.
/** An aircraft in the air that is not flown by anybody: straight, with a vertical speed. */
export function flyTraffic(t, dt) { t.x += t.vx * dt; t.z += t.vz * dt; t.y += t.vs * FT / 60 * dt; t.altFt = (t.y + MSL_OFFSET) / FT; }
export class Tcas {
  constructor(s) { this.s = s; this.ta = false; this.ra = null; this.done = null; this.call = null; }
  _track(t) {
    const ac = this.s.ac, dx = t.x - ac.x, dz = t.z - ac.z, vx = t.vx - ac.vel[1], vz = t.vz + ac.vel[0], range = Math.hypot(dx, dz), v2 = vx * vx + vz * vz || 1;
    const tau = -(dx * vx + dz * vz) / v2;   // seconds to the closest point
    return { t, range, tau, miss: Math.hypot(dx + vx * tau, dz + vz * tau), dh: t.altFt - ac.altFt };
  }
  update() {
    const s = this.s, ac = s.ac;
    if (ac.type !== 'a320' || ac.onGround || ac.crashed || ac.ra < 1000) { this.ta = false; this.ra = null; return; }
    let w = null;
    for (const t of s.traffic || []) if (t.air) { const k = this._track(t); if (!w || Math.abs(k.tau) < Math.abs(w.tau)) w = k; }
    this.threat = w;   // for the displays: the aircraft that TCAS watches
    if (!w) return;
    const r = this.ra, near = w.tau > 0 && w.miss < 1500, dhAt = (T, vs) => w.dh + (w.t.vs - vs) * T / 60;
    if (r) {
      const el = s.t - r.t0, along = ac.vs * r.sense;
      if (!r.ok && along > 1100) { r.ok = el; }
      if (el > 5 && along < -600) r.wrong = true;
      if (el > 5 && s.ap?.on) r.apOn = true;
      if (el > 11 && !r.ok) r.late = true;
      if (r.wrong) s.mon.add('tcasWrong', 30, 'You flew against the TCAS order. The other pilot follows their own TCAS: this is how two aircraft met over Überlingen in 2002.', { critical: true, cooldown: 600 });
      else if (r.late) s.mon.add('tcasLate', 15, 'TCAS order not followed in time. Autopilot OFF and fly the green band at once.', { cooldown: 600 });
      if (el > 8 && (w.tau < -1 || (w.tau < 2 && Math.abs(w.dh) > 600))) { this.done = r; this.ra = null; this.ta = false; this.call = 'clear'; s.gpws('Clear of conflict.'); s.banner('CLEAR OF CONFLICT', 'info', 4); }
      return;
    }
    if (!this.done && near && w.tau < 25 && Math.abs(dhAt(w.tau, ac.vs)) < 600) {
      const up = Math.abs(dhAt(w.tau, 1500)), dn = Math.abs(dhAt(w.tau, -1500)), sense = up >= dn ? 1 : -1;
      this.ra = { t0: s.t, sense, vsT: sense * 1500 }; this.call = 'ra';
      s.gpws(sense > 0 ? 'Climb. Climb.' : 'Descend. Descend.'); s.banner(`TCAS: ${sense > 0 ? 'CLIMB' : 'DESCEND'} — autopilot OFF, ${sense > 0 ? '+' : '−'}1,500 feet per minute`, 'warn', 6);
    } else if (!this.ta && !this.done && near && w.tau < 40 && Math.abs(w.dh) < 850) { this.ta = true; s.gpws('Traffic. Traffic.'); s.banner('TRAFFIC — hands on the stick, look for it', 'caution', 4); }
  }
  /** Enter: the report to ATC. */
  report() {
    const s = this.s, c = this.call; if (!c) return; this.call = null;
    if (c === 'ra') { this.told = true; s.atc._pilot(`${s.atc.cs}, TCAS RA.`); s.atc._atc(`${s.atc.cs}, roger.`, null, 2, 'TCAS RA received'); }
    else { this.toldClear = true; s.atc._pilot(`${s.atc.cs}, clear of conflict, returning to the assigned altitude.`); s.atc._atc(`${s.atc.cs}, roger.${s.item?.id === 'e25' ? ' Maintain 4000 feet.' : ''}`, null, 3); }
  }
}

// ---------------------------------------------------------------------------- callouts and warnings
const RA_WORDS = { 2500: 'Twenty five hundred', 1000: 'One thousand', 500: 'Five hundred', 400: 'Four hundred', 300: 'Three hundred', 200: 'Two hundred', 100: 'One hundred', 50: 'Fifty', 40: 'Forty', 30: 'Thirty', 20: 'Twenty', 10: 'Ten' };
const RA_JET = [2500, 1000, 500, 400, 300, 200, 100, 50, 40, 30, 20, 10];
const RA_GA = [500, 200];

export class Callouts {
  constructor(s) { this.s = s; this.prevRa = 0; this.cool = {}; this.said = {}; this.warn = { pullUp: false }; this.minAnnounced = false; }

  every(key, secs) { const t = this.s.t; if (this.cool[key] !== undefined && t - this.cool[key] < secs) return false; this.cool[key] = t; return true; }

  update() {
    const s = this.s, ac = s.ac, sp = ac.spec, jet = ac.type === 'a320', c = ac.ctl;
    if (ac.crashed) return;
    const ra = ac.ra;
    const user = !s.ai; // the AI pilot makes its own crew calls

    // Take-off calls from the other pilot.
    if (ac.onGround && !s.flags.landed) {
      if (user && c.throttle > 0.6) {
        if (!jet && ac.ias > 40 && !this.said.alive) { this.said.alive = true; s.crew('Airspeed alive.'); }
        if (jet && ac.ias > 100 && !this.said.h) { this.said.h = true; s.crew('One hundred knots.'); }
        if (jet && ac.ias >= sp.speeds.v1 && !this.said.v1) { this.said.v1 = true; s.crew('V one.'); }
        if (ac.ias >= sp.speeds.vr && !this.said.vr) { this.said.vr = true; s.crew('Rotate.'); }
      }
      if (ac.ias < 30) this.said = {};
    } else if (user && !ac.onGround && this.said.vr && !this.said.pc && ra > 35 && ac.vs > 300) { this.said.pc = true; s.crew('Positive climb.'); }

    if (!ac.onGround && ac.airTime > 3) {
      // Height calls on the way down.
      if (ac.vs < -50) {
        for (const h of jet ? RA_JET : RA_GA) {
          if (this.prevRa > h && ra <= h) {
            s.gpws(RA_WORDS[h]);
            if (h === 200 && jet) s.gpws('Minimums.');
            break;
          }
        }
      }
      // Sink rate and pull up.
      const sink = -ac.vs;
      const tti = sink > 1 ? ra / (sink / 60) : 999;
      const landingCfg = ra < 60;
      this.warn.pullUp = false;
      if (ra < 2500 && ra > 15 && !landingCfg) {
        if (sink > (jet ? 1500 : 1300) && tti < 11) { this.warn.pullUp = true; if (this.every('pull', 1.8)) { s.gpws('PULL UP!'); s.banner('PULL UP', 'warn', 2); s.mon.add('gpws', 8, 'Ground proximity warning: PULL UP.', { cooldown: 25 }); } }
        else if (sink > (jet ? 1150 : 1000) && tti < 22 && this.every('sink', 3)) { s.gpws('Sink rate.'); s.banner('SINK RATE', 'caution', 2); }
      }
      // Terrain ahead.
      const nearField = Math.abs(ac.x) < 9000 && Math.abs(ac.z) < 2500;
      if (!nearField && ra > 30) {
        const look = 22;
        const fx = ac.x + ac.vel[1] * look, fz = ac.z - ac.vel[0] * look, fy = ac.y - ac.vel[2] * look;
        const mx = ac.x + ac.vel[1] * look * 0.5, mz = ac.z - ac.vel[0] * look * 0.5, my = ac.y - ac.vel[2] * look * 0.5;
        if (fy < groundHeight(fx, fz) + 40 || my < groundHeight(mx, mz) + 30) {
          this.warn.pullUp = true;
          if (this.every('terr', 2.5)) { s.gpws('TERRAIN. TERRAIN. PULL UP!'); s.banner('TERRAIN — PULL UP', 'warn', 2.5); s.mon.add('terrain', 10, 'Terrain warning. You flew towards high ground or water.', { cooldown: 40 }); }
        }
      }
      if (jet) {
        if (ra < 500 && ra > 30 && ac.surf.gearPos < 1 && ac.ias < 175 && ac.vs < 0 && !s.mon.allow.gearUp && this.every('gear', 3)) { s.gpws('Too low. Gear.'); s.banner('TOO LOW — GEAR', 'warn', 2); }
        else if (ra < 220 && ra > 30 && c.flapIndex < 3 && ac.surf.gearPos === 1 && ac.vs < 0 && !ac.fail.hydraulics && this.every('flaps', 3.5)) { s.gpws('Too low. Flaps.'); s.banner('TOO LOW — FLAPS', 'caution', 2); }
        if (Math.abs(ac.roll) > 42 && this.every('bank', 3)) s.gpws('Bank angle. Bank angle.');
        if (ac.stallWarn && this.every('stall', 1.6)) s.gpws('STALL! STALL!');
        if (ra < 22 && ra > 2 && c.throttle > 0.06 && ac.vs < 0 && this.every('retard', 1.3)) s.gpws('Retard.');
        if (ac.aFloor && this.every('afloor', 6)) s.banner('A.FLOOR — maximum thrust', 'caution', 3);
      }
    }
    this.prevRa = ac.onGround ? 0 : ra;
  }
}

/** Messages for the engine/warning display, most important first. */
export function buildWarnings(s) {
  const ac = s.ac, y = ac.sys, c = ac.ctl, jet = ac.type === 'a320';
  const w = [];
  const W = (text) => w.push({ level: 'warning', text });
  const C = (text) => w.push({ level: 'caution', text });
  const M = (text) => w.push({ level: 'memo', text });
  if (jet) ac.engines.forEach((e, i) => { if (e.fire) W(`ENG ${i + 1} FIRE`); });   // a C172 has no fire detector: the pilot sees smoke and flames
  if (ac.stallWarn) W('STALL');
  if (s.callouts.warn.pullUp) W('PULL UP');
  if (jet && (ac.ias > Math.min(ac.spec.limits.vne, ac.spec.limits.vmo) + 3 || ac.mach > ac.spec.limits.mmo + 0.01)) W('OVERSPEED');   // a C172 has no overspeed warning: the red line on the tape is all
  if (s.flags.cabin) W('CAB PR EXCESS CAB ALT');
  if (s.tcas?.ra) W(`TCAS: ${s.tcas.ra.sense > 0 ? 'CLIMB' : 'DESCEND'}`);
  if (jet && s.cabin?.smoke > 0.02) W(s.cabin.burn.hidden ? 'SMOKE CABIN' : 'SMOKE LAVATORY');
  ac.engines.forEach((e, i) => { if (e.running && e.oilP < (jet ? 18 : 25) && e.oilLeft < 1) W(jet ? `ENG ${i + 1} OIL LO PR` : 'OIL PRESSURE'); });
  if (jet && ac.fail.pitotBlocked) C('NAV ADR DISAGREE');
  if (jet && !ac.onGround && ac.ra < 750 && ac.surf.gearPos < 1 && ac.vs < 0 && c.throttle < 0.5) W('L/G GEAR NOT DOWN');
  ac.engines.forEach((e, i) => { if (!e.fire && (e.failed || (!e.running && !ac.onGround))) C(jet ? `ENG ${i + 1} FAIL` : 'ENGINE FAILURE'); });
  if (ac.fail.hydraulics) W('HYD G+Y SYS LO PR');   // two systems lost: red on the real aircraft
  if (ac.fail.gearStuck === 'nose' && c.gearDown && ac.surf.gearPos > 0.9) C('L/G NOSE NOT DOWNLOCKED');
  if (ac.damage.flaps || (ac.fail.flapsJam && c.flapIndex !== Math.round(ac.surf.flapPos))) C('F/CTL FLAPS LOCKED');
  if (jet && ac.law === 'alternate') C('F/CTL ALTN LAW (PROT LOST)');
  if (jet && ac.law === 'direct') C('F/CTL DIRECT LAW');
  if (ac.fail.alternator || (!jet && ac.anyEngine && !y.alternator)) C(jet ? 'ELEC GEN FAULT' : 'LOW VOLTS');
  if (ac.fuelKg < ac.spec.fuelCapKg * 0.08) C('FUEL LOW');
  else if (ac.tanks) ac.tanks.forEach((k, i) => { if (k < 8) C(i ? 'LOW FUEL R' : 'LOW FUEL L'); });
  if (ac.ice > 0.25) C('ICE DETECTED');
  if (ac.aFloor) C('A.FLOOR');
  if (ac.damage.tailstrike) C('TAIL STRIKE');
  if (ac.damage.hard) C('HARD LANDING');
  if (c.parkBrake) M('PARK BRK');
  if (jet) {
    if (y.apu) M(ac.apuAvail ? 'APU AVAIL' : 'APU START');
    if (c.spoilersArmed) M('GND SPLRS ARMED');
    if (ac.brakeT && Math.max(...ac.brakeT) > 300) C('BRAKES HOT');
  if (y.autobrake !== 'OFF') M('AUTO BRK ' + y.autobrake);
    if (y.seatbelts) M('SEAT BELTS');
    if (y.antiIce) M('ENG A.ICE');
    if (y.masks) M('CREW OXY ON');
    if (ac.surf.spoilerPos > 0.1 && !ac.onGround) M('SPEED BRK');
  } else {
    if (y.fuelPump) M('FUEL PUMP ON');
    if (y.pitotHeat) M('PITOT HEAT');
  }
  if (y.lights.landing) M('LDG LT');
  if (y.xpdr === '7700' || y.xpdr === '7600') M('XPDR ' + y.xpdr);
  const master = w.some((x) => x.level === 'warning');
  const caut = w.some((x) => x.level === 'caution');
  return { list: w, masterWarn: master, masterCaut: caut && !master };
}
