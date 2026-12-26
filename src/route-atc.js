// The radio of a route flight: who you talk to, when, and the exact words. Every phrase has at most 12 words.
// Checked in 2026 against the phrase list and rules of SERA (EU 923/2012: appendix to AMC1 SERA.14001, SERA.8015): "contact (unit) (frequency)", "climb to", "identified", "runway vacated", "going around",
// read-back of route clearance, runway, QNH, squawk, new frequency, level. Not checked word for word: "ready for departure" (the list has "ready"), the calls of an uncontrolled airfield, "off your route".
// One step = [the unit you leave says "contact ..."] -> you call -> the answer -> you read back. Enter does all of it, as today.
import { ATC } from './monitor.js';
import { AIRPORT, onRunway } from './airport.js';
import { SITES } from './airports.js';
import { hdgToWorld } from './nav.js';
import { frame } from './terrain.js';

/** station: [name, frequency, tag for the log] */
export const STATIONS = {
  VSKH: { delivery: ['Skyhaven Delivery', '121.65', 'DEL'], ground: ['Skyhaven Ground', '121.90', 'GND'], tower: ['Skyhaven Tower', '118.10', 'TWR'], departure: ['Skyhaven Departure', '119.80', 'DEP'], approach: ['Skyhaven Approach', '119.80', 'APP'] },
  VSVH: { delivery: ['Varnholt Delivery', '121.85', 'DEL'], ground: ['Varnholt Ground', '121.75', 'GND'], tower: ['Varnholt Tower', '118.70', 'TWR'], departure: ['Varnholt Departure', '120.55', 'DEP'], approach: ['Varnholt Approach', '120.55', 'APP'] },
  VSMY: { ground: ['Merrowby Information', '122.50', 'AFIS'], tower: ['Merrowby Information', '122.50', 'AFIS'] },
  control: ['Haven Control', '128.35', 'CTL'], info: ['Haven Information', '124.20', 'INFO'],
};
const three = (h) => String(Math.round(h / 10) * 10 % 360 || 360).padStart(3, '0');

/**
 * The steps of one flight. when(q): q = { ground, flew, engine, atHold, ra, alt, toGo, todNm, distNm, xtk, last, landed, vacated, id }.
 * hand: the unit before speaks first (the pilot does nothing until then). ft: new cleared altitude. bot: the pilot of route-flight.js says it (AIPilot says the others itself).
 */
export function atcScript(R, w) {   // w(airport id) = its weather report
  const jet = R.type === 'a320', A = SITES[R.from], B = SITES[R.to], sa = STATIONS[R.from], sb = STATIONS[R.to];
  const ra = (A.def || HOME).runway.ends['09'].name, rb = (B.def || HOME).runway.ends['09'].name, ilsFt = R.points.find((p) => p.alt?.at)?.alt.at;
  const wind = (k) => { const x = w(k); return x.gustKt > 4 ? `wind ${three(x.windDir)} ${Math.round(x.windKt)} gusting ${Math.round(x.windKt + x.gustKt)}` : `wind ${three(x.windDir)} degrees ${Math.round(x.windKt)}${R.type === 'a320' ? ' knots' : ''}`; };
  if (jet) {
    const cs = R.flightNo, go = (st) => `${cs}, contact ${st[0]} ${st[1]}.`;
    return [
      { id: 'clearance', st: sa.delivery, ask: 'Request clearance', when: (q) => q.ground && !q.flew, call: `${sa.delivery[0]}, ${cs}, stand Romeo 1, request clearance to ${B.short}.`, reply: () => `${cs}, cleared ${B.short}, ${R.sid}, climb to 5000 feet, squawk 4521.`, read: `Cleared ${B.short}, ${R.sid}, 5000 feet, squawk 4521, ${cs}.`, ft: 5000 },
      { id: 'start', st: sa.ground, ask: 'Request start-up', when: (q) => q.ground, call: `${sa.ground[0]}, ${cs}, stand Romeo 1, request start-up.`, reply: () => `${cs}, start-up approved, QNH ${Math.round(w(R.from).qnh)}.`, read: `Start-up approved, QNH ${Math.round(w(R.from).qnh)}, ${cs}.` },
      { id: 'taxi', st: sa.ground, ask: 'Request taxi', when: (q) => q.ground && q.engine, call: `${cs}, request taxi.`, reply: () => `${cs}, taxi via Bravo, Alpha, holding point Alpha 1, runway ${ra}.`, read: `Via Bravo, Alpha, holding point Alpha 1, runway ${ra}, ${cs}.`, clear: ['taxi'] },
      { id: 'takeoff', st: sa.tower, ask: 'Report "ready for departure"', when: (q) => q.ground && q.atHold, hand: go(sa.tower), call: `${sa.tower[0]}, ${cs}, holding point Alpha 1, ready for departure.`, reply: () => `${cs}, ${wind(R.from)}, runway ${ra}, cleared for take-off.`, read: `Cleared for take-off runway ${ra}, ${cs}.`, clear: ['enter', 'takeoff'] },
      { id: 'departure', bot: true, st: sa.departure, when: (q) => !q.ground && q.ra > 1500, hand: go(sa.departure), call: (q) => `${sa.departure[0]}, ${cs}, passing ${Math.round(q.alt / 100) * 100} feet.`, reply: () => `${cs}, identified, climb to ${R.cruiseFt} feet.`, read: `Climb to ${R.cruiseFt} feet, ${cs}.`, ft: R.cruiseFt },
      { id: 'control', bot: true, st: STATIONS.control, when: (q) => q.alt > R.cruiseFt - 1500, hand: go(STATIONS.control), call: (q) => `${STATIONS.control[0]}, ${cs}, ${Math.round(q.alt / 100) * 100} feet, on route.`, reply: () => `${cs}, radar contact, maintain ${R.cruiseFt} feet.`, read: `Maintain ${R.cruiseFt} feet, ${cs}.` },
      { id: 'descent', bot: true, st: STATIONS.control, ask: 'Request descent', when: (q) => q.todNm < 6, call: `${cs}, request descent.`, reply: () => `${cs}, descend to 7000 feet, arrival ${R.star}, QNH ${Math.round(w(R.to).qnh)}.`, read: `Descend to 7000 feet, QNH ${Math.round(w(R.to).qnh)}, ${cs}.`, ft: 7000 },
      { id: 'approach', bot: true, st: sb.approach, when: (q) => q.toGo < 36 || (q.todNm < 0 && q.alt < 8800), hand: go(sb.approach), call: (q) => `${sb.approach[0]}, ${cs}, passing ${Math.round(q.alt / 100) * 100} feet.`, reply: () => `${cs}, descend to ${ilsFt} feet, cleared ILS approach runway ${rb}.`, read: `Descend to ${ilsFt} feet, cleared ILS runway ${rb}, ${cs}.`, ft: ilsFt, state: 'pattern' },
      { id: 'landing', bot: true, st: sb.tower, when: (q) => q.last && Math.abs(q.xtk) < 300 && q.toGo < 11, hand: go(sb.tower), call: `${sb.tower[0]}, ${cs}, established ILS runway ${rb}.`, reply: () => `${cs}, ${wind(R.to)}, runway ${rb}, cleared to land.`, read: `Cleared to land runway ${rb}, ${cs}.`, clear: ['land'], ft: null },
      { id: 'taxiIn', st: sb.ground, when: (q) => q.landed && q.vacated, hand: go(sb.ground), call: `${sb.ground[0]}, ${cs}, runway vacated.`, reply: () => `${cs}, taxi to stand Romeo 1 via Alpha, Bravo.`, read: `Stand Romeo 1 via Alpha, Bravo, ${cs}.`, clear: ['taxiIn'] },
    ];
  }
  const full = 'Skyhawk Kilo Alpha', cs = 'Kilo Alpha', afA = R.from === 'VSMY', afB = R.to === 'VSMY';   // short call sign after the first contact
  return [
    { id: 'taxi', st: sa.ground, ask: 'Request taxi', when: (q) => q.ground && q.engine && !q.flew, call: `${sa.ground[0]}, ${full}, visual flight to ${B.short}, request taxi.`, reply: () => `${full}, taxi holding point Alpha 1, runway ${ra}, QNH ${Math.round(w(R.from).qnh)}.`, read: `Holding point Alpha 1, runway ${ra}, QNH ${Math.round(w(R.from).qnh)}, ${cs}.`, clear: ['taxi'] },
    { id: 'takeoff', st: sa.tower, ask: 'Report "ready for departure"', when: (q) => q.ground && q.atHold, call: `${sa.tower[0]}, ${full}, holding point Alpha 1, ready for departure.`, reply: () => (afA ? `${cs}, ${wind(R.from)}, take off at your discretion.` : `${cs}, ${wind(R.from)}, runway ${ra}, cleared for take-off.`), read: afA ? `Taking off, ${cs}.` : `Cleared for take-off runway ${ra}, ${cs}.`, clear: ['enter', 'takeoff'] },
    { id: 'info', bot: true, st: STATIONS.info, when: (q) => !q.ground && q.flownNm > 5, hand: afA ? `${cs}, contact ${STATIONS.info[0]} ${STATIONS.info[1]}.` : `${cs}, leaving the zone, contact ${STATIONS.info[0]} ${STATIONS.info[1]}.`, call: `${STATIONS.info[0]}, ${full}, ${A.short} to ${B.short}, ${R.cruiseFt} feet.`, reply: () => `${cs}, roger, QNH ${Math.round(w(R.to).qnh)}, no known traffic.`, read: `QNH ${Math.round(w(R.to).qnh)}, ${cs}.` },
    { id: 'inbound', bot: true, st: sb.tower, when: (q) => q.toGo < 14, hand: `${cs}, contact ${sb.tower[0]} ${sb.tower[1]}.`, call: (q) => `${sb.tower[0]}, ${full}, ${Math.round(q.distToDest)} miles, inbound to land.`, reply: () => (afB ? `${cs}, runway ${rb}, left circuit, no known traffic.` : `${cs}, join crosswind runway ${rb}, 1000 feet, report final.`), read: afB ? `Runway ${rb}, left circuit, ${cs}.` : `Join crosswind runway ${rb}, 1000 feet, ${cs}.`, state: 'pattern' },
    { id: 'landing', st: sb.tower, ask: 'Report final', when: (q) => q.last && !q.ground, call: `${cs}, final runway ${rb}.`, reply: () => (afB ? `${cs}, ${wind(R.to)}, land at your discretion.` : `${cs}, ${wind(R.to)}, runway ${rb}, cleared to land.`), read: afB ? `Landing, ${cs}.` : `Cleared to land runway ${rb}, ${cs}.`, clear: ['land'] },
    { id: 'taxiIn', st: sb.ground, ask: 'Report "runway vacated"', when: (q) => q.landed && q.vacated, call: `${sb.ground[0]}, ${cs}, runway vacated.`, reply: () => `${cs}, taxi to parking.`, read: `Taxi to parking, ${cs}.`, clear: ['taxiIn'] },
  ];
}
/** The answer to "going around". ILS: the altitude of the first approach point. */
const missedFt = (R) => R.points.findLast((p) => p.alt?.at).alt.at;
export const goAroundReply = (R, cs) => (R.vfr ? `${cs}, roger, left circuit runway ${(SITES[R.to].def || HOME).runway.ends['09'].name}, report final.` : `${cs}, roger, climb to ${missedFt(R)} feet, fly the missed approach.`);
const HOME = { runway: { ends: { '09': { name: '09' } } } };
const AIRPORTS = Object.keys(SITES);
const text = (v, q) => (typeof v === 'function' ? v(q) : v);

/** Same interface as ATC in monitor.js: prompt(), request() (Enter), update(dt), clear, station, mayday(), pan(). s.flight = RouteFlight, s.wx = RouteWeather. */
export class RouteATC extends ATC {
  constructor(s) { super(s); this.load(s.flight.route); s.flight.onReplan = (why) => this.load(s.flight.route, why); }
  /** A new script: at the start, and by itself after a go-around ('missed') or a diversion ('divert'): then only the steps from the approach on. */
  load(route, why) {
    const wx = this.s.wx; this.steps = atcScript(route, (id) => wx.report(id)); this.i = why ? this.steps.findIndex((x) => x.id === (!route.vfr ? (why === 'missed' ? 'approach' : 'descent') : why === 'missed' ? 'landing' : 'inbound')) : 0;
    this.mode = 'idle'; this.quiet = 0; this.asked = 0; this.clearedFt = null; this.st ??= this.steps[0].st; this.queue.length = 0;
    if (why) { this.clear.land = false; this.state = 'departure'; }
  }
  get cs() { return this.s.flight.route.flightNo || 'Kilo Alpha'; }
  get step() { return this.steps[this.i]; }
  get station() { const [name, freq, tag] = this.st || this.steps[0].st; return { name, freq, tag }; }
  /** The frequency follows the steps. "Watch a pilot": it follows the station that the pilot calls. */
  tune(text) {
    if (!this.s.ai) return;
    const c = this.clear; if (/cleared for take-off|take off at your/i.test(text)) c.enter = c.takeoff = true; if (/cleared to land|land at your/i.test(text)) c.land = true;
    if (/taxi (to )?holding point/i.test(text)) c.taxi = true; if (/taxi to (stand|parking|general)/i.test(text)) c.taxiIn = true;
    this.st = [...Object.values(STATIONS[AIRPORTS[0]]), ...Object.values(STATIONS[AIRPORTS[1]]), ...Object.values(STATIONS[AIRPORTS[2]]), STATIONS.control, STATIONS.info].find((x) => text.startsWith(x[0])) || this.st;
  }
  /** "I have control" in Watch: the player goes on at the step where the pilot was. p = RoutePilot. */
  join(p) {
    const R = this.s.flight.route, left = p.radio[0]?.id, id = p.phase === 'preflight' ? (this.s.ac.anyEngine ? 'taxi' : '') : ['taxiOut', 'holdShort'].includes(p.phase) ? 'takeoff' : ['rollout', 'taxiIn', 'shutdown'].includes(p.phase) ? 'taxiIn' : left || (R.vfr ? 'landing' : 'taxiIn');
    this.i = id ? this.steps.findIndex((x) => x.id === id) : 0; if (this.i < 0) this.i = this.steps.length;
    while (this.step?.clear?.every((k) => this.clear[k])) this.i++;
    const done = this.steps.slice(0, this.i); for (const x of done) { for (const k of x.clear || []) this.clear[k] = true; if (x.state) this.state = x.state; if (x.ft !== undefined) this.clearedFt = x.ft; }
    if (this.s.flight.goArounds && left === 'approach') this.clearedFt = missedFt(R);
    this.mode = 'idle'; this.quiet = 0; this.asked = 0; this.queue.length = 0;
  }
  _q() {
    const s = this.s, ac = s.ac, F = s.flight; F.locate(ac);
    const d = F.data(ac), B = SITES[F.dest].frame, A = SITES[F.route.from].frame;
    return { ground: ac.onGround, flew: !!s.flags.flew, landed: !!s.flags.landed, engine: ac.anyEngine, atHold: this.atHold, vacated: ac.onGround && !onRunway(ac.x, ac.z) && Math.abs(ac.z) > 72, ra: ac.ra, alt: ac.altFt, ...d, toGo: d.toGoNm, last: F.plan.last,
      distToDest: Math.hypot(F.X - B.x, F.Z - B.z) / 1852, flownNm: Math.hypot(F.X - A.x, F.Z - A.z) / 1852 };
  }
  prompt() {
    if (this.queue.length) return 'Wait for the answer...';
    if (this.goingAround) return 'Report "going around"';
    if (this.mode === 'handed') return `Contact ${this.step.st[0]} ${this.step.st[1]}`;
    if (this.mode === 'readback') return 'Read back';
    const x = this.step; return x && !x.hand && x.when(this._q()) ? x.ask : '';
  }
  request() {
    if (this.queue.length) return;
    if (this.goingAround) { this.s.flags.toldGA = true; return this.missed(); }
    if (!this.step) return;
    const x = this.step, q = this._q();
    if (this.mode === 'readback') { this._pilot(x.read); this.mode = 'idle'; this.i++; this.quiet = this.asked = 0; return; }
    if (this.mode !== 'handed' && (x.hand || !x.when(q))) return;
    if (this.mode === 'handed') this._pilot(`${x.st[1]}, ${this.s.flight.route.flightNo || 'Kilo Alpha'}.`);
    this.st = x.st; this._pilot(text(x.call, q)); this._wait(x);
  }
  /** Going around: first the new plan, then the call: one more step in front of the approach. told = false: the controller saw it and speaks first. */
  missed(told = true) {
    const F = this.s.flight, cs = this.cs; F.missed(this.s.ac); const R = F.route, ft = missedFt(R), reply = goAroundReply(R, cs);
    this._extra({ id: 'missed', call: told && `${cs}, going around.`, reply: () => reply, read: R.vfr ? `Left circuit, report final, ${cs}.` : `Climb to ${ft} feet, missed approach, ${cs}.`, ft: R.vfr ? undefined : ft });
  }
  /** After flight.divert(): the captain tells it, and gets the way and the altitude. */
  diverting() {
    const { plan, route: R, dest } = this.s.flight, cs = this.cs, to = SITES[dest].short, now = this.s.ac.altFt, ft = this._q().todNm < 15 ? Math.round(now / 1000) * 1000 : R.cruiseFt, how = now < ft - 300 ? 'climb to' : now > ft + 300 ? 'descend to' : 'maintain';   // too near for a climb: stay here
    this._extra({ id: 'divert', call: `${cs}, diverting to ${to}.`, reply: () => (R.vfr ? `${cs}, roger, route to ${to} is free.` : `${cs}, roger, direct ${plan.next.id}, ${how} ${ft} feet.`), read: R.vfr ? `Route to ${to}, ${cs}.` : `Direct ${plan.next.id}, ${how} ${ft} feet, ${cs}.`, ft: R.vfr ? undefined : ft });
  }
  _extra(x) { x = { st: this.st, when: () => true, ...x }; this.steps.splice(this.i, 0, x); if (x.call) this._pilot(x.call); this._wait(x); }
  /** The answer comes after some seconds, then the read-back. */
  _wait(x) {
    this.quiet = this.asked = 0; this.mode = 'wait';
    this._atc(x.reply(), () => {
      this.mode = 'readback'; for (const k of x.clear || []) this.clear[k] = true;
      if (x.state) this.state = x.state; if (x.ft !== undefined) this.clearedFt = x.ft;
    }, 4, x.reply().replace(/^[^,]+, /, ''));
  }
  /** Priority, but the flight goes on with the same steps: far from the airport nobody can clear you to land. */
  pan() {
    const s = this.s, ac = s.ac, cs = s.flight.route.flightNo || 'Kilo Alpha'; if (s.mayday || s.pan) return; s.pan = true;
    if (this.mode === 'wait') this.mode = this.step.hand ? 'handed' : 'idle'; this.queue.length = 0;
    this._pilot(`PAN PAN, PAN PAN, PAN PAN, ${cs}, ${s.cabin?.medical ? 'medical emergency on board' : s.cabin?.burn ? 'smoke in the cabin' : 'technical problem'}.`);
    const keep = this.mode; this._atc(`${cs}, roger PAN PAN, you are number one. Report when you need help.`, () => { this.mode = keep; }, 4, 'PAN PAN received · Number one');
  }
  /** An airfield without a tower has no lamp: land when the runway is free. */
  _lights() { const ac = this.s.ac; if (!AIRPORT.uncontrolled) return super._lights(); this.light = null; if (!ac.radioOK && !ac.onGround && this._onFinal()) this.clear.land = this.clear.enter = true; if (!ac.radioOK && this.s.flags.vacated) this.clear.taxiIn = true; }
  update(dt) {
    super.update(dt);
    if (this.s.ai) return;   // "Watch a pilot": RoutePilot says all the calls
    if (this.mode === 'wait' && !this.queue.length) this.mode = 'idle';   // the radio is dead: nobody answered
    if (this.s.mayday || !this.s.ac.radioOK) return;
    const F = this.s.flight, ac = this.s.ac; if (F.plan.last && !ac.onGround && frame.id === F.dest && !this.queue.length && ac.x > AIRPORT.runway.x2 + 3000) { this.clear.land = false; return this.missed(false); }   // over the runway and away without a word: the controller speaks first
    const x = this.step; if (!x) return;
    this.gaT = this.goingAround ? (this.gaT || 0) + dt : 0; if (this.gaT > 15 && this.gaT - dt <= 15) this.s.radio(`${this.s.flight.route.flightNo || 'Kilo Alpha'}, are you going around?`, 'atc');
    if (this.mode === 'idle' && x.hand && !this.queue.length && x.when(this._q())) { this.mode = 'handed'; this.s.radio(x.hand, 'atc'); }
    if (this.mode === 'handed' || this.mode === 'readback') {   // no answer: they call again two times, then it is a loss of communication
      this.quiet += dt;
      if (this.quiet > 30 && this.asked < 3) { this.quiet = 0; if (++this.asked < 3) this.s.radio(this.mode === 'handed' ? x.hand : x.reply(), 'atc'); else this.s.mon?.add('noReadback', 6, 'You did not answer the radio.', { cooldown: 60 }); }
    }
  }
  _atc(t, fn, delay, short) { super._atc(t.replace(/Skyhaven Tower/g, this.station.name).replace(/runway 09/g, `runway ${AIRPORT.runway.ends['09'].name}`), fn, delay, short); }
  get wind() { return super.wind.replace(/^wind \d+/, 'wind ' + three(hdgToWorld(frame, this.s.wx.windDir))); }
}
