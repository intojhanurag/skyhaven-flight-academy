// Autopilot (for you) and the AI pilot (for "Watch a pilot" and for traffic).
// Pure maths, no THREE. Both drive the same physics through the same controls.
import { KT, FT, G, DEG } from './aircraft-data.js';
import { wrap180, wrap360 } from './physics.js';
import { AIRPORT, approachGeometry, GLIDE_DEG } from './airport.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const toward = (v, target, maxStep) => (Math.abs(target - v) <= maxStep ? target : v + Math.sign(target - v) * maxStep);
const TAN_GS = Math.tan(GLIDE_DEG * DEG);
/** Feet before the selected altitude where a climb with this vertical speed (ft/min) must change to ALT: v squared / 1.6 m/s2 and a little more. */
export const levelOffFt = (vs) => Math.max(60, vs * vs * 5.8e-5);

// ---------------------------------------------------------------------------- Autopilot
export class Autopilot {
  constructor(ac) {
    this.ac = ac;
    this.on = false;
    this.athr = false;
    this.lat = 'HDG';        // HDG | NAV (follows nav(): the heading of the flight plan) | LOC
    this.nav = null;         // () => heading in degrees, or null. Route flights: () => flight.heading(ac)
    this.vert = 'ALT';       // ALT | VS | GS | SPD (hold speed with pitch) | PITCH
    this.hdgSel = 90; this.altSel = 3000; this.vsSel = 0; this.spdSel = 100;
    this.apprArmed = false; this.locCaptured = false; this.gsCaptured = false;
    this.ilsEnd = '09';
    this.pitchT = 0; this.bankT = 0; this.alphaF = 0;
    this.bankLimit = null; this.rudder = undefined;
    this.vsUp = null; this.vsDn = null;
    this.speed = null;       // () => knots: another source for the airspeed when the probe is blocked
  }

  engage() {
    const ac = this.ac;
    this.on = true;
    this.pitchT = ac.pitch; this.bankT = ac.roll; this.alphaF = ac.alpha / DEG;
    ac._loop.iq = 0; this.vsC = undefined;
  }
  disengage() { this.on = false; this.visual = false; this.ac.external = false; this.ac.autotrim = false; this.apprArmed = false; this.locCaptured = false; this.gsCaptured = false; if (this.lat === 'LOC') this.lat = 'HDG'; if (this.vert === 'GS') this.vert = 'ALT'; }

  /** visual: the pilot of the demonstration flies this approach by eye. The same guidance moves the controls, but it is not an ILS: the displays must show no autopilot mode and no ILS (a runway without an ILS is always visual). */
  armApproach(end = '09', visual = false) { this.ilsEnd = end; this.apprArmed = true; this.locCaptured = false; this.gsCaptured = false; this.visual = visual || !AIRPORT.runway.ends[end].ilsId; }

  geo() { const ac = this.ac; return approachGeometry(this.ilsEnd, ac.x, ac.y - ac.spec.cgHeight, ac.z); }

  /** The airspeed that it believes: the one on the screen, also when the probe is blocked. */
  get kt() { return this.speed ? this.speed() : this.ac.iasInd; }

  /** Autothrust / the pilot's hand on the throttle: hold spdSel. */
  updateThrust(dt) {
    const ac = this.ac;
    const e = this.spdSel - this.kt;
    const rate = clamp(0.022 * e - 0.07 * ac.accelKt, -0.35, 0.35);
    ac.ctl.throttle = clamp(ac.ctl.throttle + rate * dt, 0, 1);
  }

  update(dt) {
    const ac = this.ac;
    if (!this.on) return;
    ac.external = true; ac.autotrim = true;
    const jet = ac.spec.engineType === 'jet';
    const geo = this.geo();
    const h = ac.y - ac.spec.cgHeight;

    if (this.apprArmed) {
      if (!this.locCaptured) {
        const delta = Math.abs(wrap180(ac.track - geo.hdg));
        const Rt = ac.gs * ac.gs / (G * Math.tan(22 * DEG));
        const cap = Rt * (1 - Math.cos(Math.min(delta, 90) * DEG)) * 1.25 + 20;
        if ((Math.abs(geo.xtk) < cap || (delta < 15 && Math.abs(geo.locDeg) < 1)) && delta < 110 && geo.dist > 300 && geo.dist < 50000) { this.locCaptured = true; this.lat = 'LOC'; }
      }
      if (this.locCaptured && !this.gsCaptured && Math.abs(geo.locDeg) < 1.6) {
        if (h >= geo.gpAlt - 12 && h < geo.gpAlt + 90) { this.gsCaptured = true; this.vert = 'GS'; }
      }
    }

    // ---- lateral
    let err;
    if (this.lat === 'LOC') {
      const Lk = Math.max(350, ac.gs * 13);
      const off = clamp(Math.atan2(geo.xtk, Lk) / DEG, -40, 40);
      const drift = ac.gs > 10 ? wrap180(ac.hdg - ac.track) : 0;
      err = wrap180(geo.hdg - off + drift - ac.hdg);
    } else {
      if (this.lat === 'NAV') { const h = this.nav?.(); if (h == null) this.lat = 'HDG'; else this.hdgSel = h; }   // no plan: hold the last heading
      err = wrap180(this.hdgSel - ac.hdg);
    }
    const bankMax = this.bankLimit ?? (jet ? 25 : 20);
    this.bankT = toward(this.bankT, clamp(err * 1.4, -bankMax, bankMax), (jet ? 6 : 9) * dt);

    // ---- vertical
    const V = Math.max(ac.tas, 20);
    this.alphaF = lerp(this.alphaF, ac.alpha / DEG, clamp(dt / 0.7, 0, 1));
    const vsUp = this.vsUp ?? (jet ? 2000 : 600), vsDn = this.vsDn ?? (jet ? 1800 : 600);
    let vsT = null; // m/s
    if (this.vert === 'ALT') {
      const e = (this.altSel - ac.altInd) * FT, a = Math.abs(e);
      vsT = Math.sign(e) * Math.min(a * 7 / 60, Math.sqrt(1.6 * a), (e > 0 ? vsUp : vsDn) * FT / 60);   // the level-off begins early enough for 0.08 g
    } else if (this.vert === 'VS') {
      vsT = this.vsSel * FT / 60;
      const e = this.altSel - ac.altInd;
      if (Math.abs(e) < Math.max(levelOffFt(ac.vs), Math.abs(ac.vs) / 7) && Math.sign(e) !== -Math.sign(this.vsSel) || (this.vsSel !== 0 && Math.sign(e) !== Math.sign(this.vsSel) && Math.abs(e) < 300)) this.vert = 'ALT';
    } else if (this.vert === 'GS') {
      vsT = -ac.gs * TAN_GS + clamp(0.2 * (geo.gpAlt - h), -2.5, 2.5);
    }
    // ALT and VS change the vertical speed with 0.1 g: passengers do not feel it
    if (vsT !== null && this.vert !== 'GS') vsT = this.vsC = toward(this.vsC ?? -ac.vel[2], vsT, dt); else this.vsC = undefined;
    const pLo = jet ? -10 : -12, pHi = jet ? 20 : 15;
    if (vsT !== null) {
      let want = Math.asin(clamp(vsT / V, -0.4, 0.4)) / DEG + this.alphaF;
      // Do not pull up into a stall.
      const vMin = ac.stallSpeedKt() * 1.2;
      if (ac.ias < vMin) want -= (vMin - ac.ias) * 0.6;
      this.pitchT = toward(this.pitchT, clamp(want, pLo, pHi), (jet ? 2.5 : 4) * dt);
    } else if (this.vert === 'SPD') {
      // a new speed target far away: accelerate in the climb with less than 1 kt/s, never dive for it; the nose moves with at most 0.12 g
      const kt = this.kt, spd = clamp(this.spdSel, kt - 3, kt + 3), q = Math.min(2.5, 0.12 * G / V / DEG);
      this.pitchT = clamp(this.pitchT + clamp(0.22 * (kt - spd) + 0.9 * ac.accelKt, -q, q) * dt, pLo + 6, pHi);
    }
    if (this.athr) this.updateThrust(dt);
    ac.flyAttitude(this.pitchT, this.bankT, dt, { rudder: this.rudder });
  }
}

// ---------------------------------------------------------------------------- taxi path follower
class Path {
  constructor(pts) { this.pts = pts; this.i = 0; }
  /** Returns the look-ahead target and the distances left. */
  track(x, z, Ld) {
    const p = this.pts;
    let i = this.i, t = 0;
    for (;;) {
      const a = p[i], b = p[i + 1];
      const vx = b[0] - a[0], vz = b[1] - a[1], l2 = vx * vx + vz * vz || 1;
      t = ((x - a[0]) * vx + (z - a[1]) * vz) / l2;
      if (t >= 1 && i < p.length - 2) { i++; continue; }
      break;
    }
    this.i = i;
    t = clamp(t, 0, 1);
    const a = p[i], b = p[i + 1];
    let cx = a[0] + (b[0] - a[0]) * t, cz = a[1] + (b[1] - a[1]) * t;
    const segLeft = Math.hypot(b[0] - cx, b[1] - cz);
    let toEnd = segLeft;
    for (let k = i + 1; k < p.length - 1; k++) toEnd += Math.hypot(p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1]);
    // walk Ld along the path
    let left = Ld, k = i, tx = cx, tz = cz;
    for (;;) {
      const e = p[k + 1];
      const d = Math.hypot(e[0] - tx, e[1] - tz);
      if (d >= left || k >= p.length - 2) {
        const f = d > 0 ? Math.min(1.5, left / d) : 0;
        tx += (e[0] - tx) * f; tz += (e[1] - tz) * f;
        break;
      }
      left -= d; tx = e[0]; tz = e[1]; k++;
    }
    // angle of the next corner
    let corner = 0;
    if (i < p.length - 2) {
      const n = p[i + 2];
      const h1 = Math.atan2(b[0] - a[0], -(b[1] - a[1])), h2 = Math.atan2(n[0] - b[0], -(n[1] - b[1]));
      corner = Math.abs(wrap180((h2 - h1) / DEG));
    }
    return { tx, tz, toEnd, segLeft, corner, last: i >= p.length - 2 };
  }
}

const hdgTo = (x, z, tx, tz) => wrap360(Math.atan2(tx - x, -(tz - z)) / DEG);

// ---------------------------------------------------------------------------- AI pilot
/**
 * Flies a complete flight like a line pilot: start-up, taxi, take-off, circuit,
 * ILS approach, landing, taxi in, shut-down. It explains what it does in
 * this.narration (array of { text, kind }), which the game reads and clears.
 * kind: 'pilot' (explanation), 'crew' (callout), 'radio' (pilot on the radio), 'atc'.
 */
export class AIPilot {
  constructor(ac, wx, o = {}) {
    this.ac = ac; this.wx = wx;
    this.ap = new Autopilot(ac);
    this.narration = [];
    this.phase = o.startPhase || 'preflight';
    this.pt = 0; this.step = 0; this.wait = 0;
    this.done = false;
    this.path = null; this.taxiI = 0;
    this.pitchT = 0;
    this.called = {};
    this.stand = ac.type === 'c172' ? AIRPORT.stands.G1 : AIRPORT.stands.R1;
    this.label = 'Before start';
    ac.external = true;
  }

  /** card: 'Title | what the captain does now' for the instructor card (max 3 and 12 words). The voice says text. */
  say(text, kind = 'pilot', card) { this.narration.push({ text, kind, card }); }
  once(key, text, kind, card) { if (this.called[key]) return false; this.called[key] = true; if (text) this.say(text, kind, card); return true; }
  go(phase, label) { this.phase = phase; this.pt = 0; this.step = 0; this.wait = 0; if (label) this.label = label; }

  get cs() { return this.ac.spec.callsign; }
  get windText() { return `wind ${String(Math.round(this.wx.windDir / 10) * 10).padStart(3, '0')} degrees, ${Math.round(this.wx.windKt)} knots`; }

  update(dt) {
    if (this.done || this.ac.crashed) return;
    this.ac.external = true;
    this.pt += dt;
    this['_' + this.phase](dt);
  }

  /** Run a list of timed actions: [seconds to wait first, action(), optional wait-until()] */
  _script(dt, list, next) {
    const item = list[this.step];
    if (!item) return next();
    this.wait += dt;
    if (!item._done) {
      if (this.wait < item[0]) return;
      item[1]();
      item._done = true;
    }
    if (item[2] && !item[2]()) return;
    this.step++; this.wait = 0;
  }

  _hold() { const c = this.ac.cmd; c.elevator = 0; c.aileron = 0; c.rudder = 0; }

  // ------------------------------------------------------------ start-up
  _preflight(dt) {
    const ac = this.ac, y = ac.sys, L = y.lights, jet = ac.type === 'a320';
    this._hold();
    ac.ctl.parkBrake = true; ac.ctl.throttle = 0;
    if (!this._pre) {
      this._pre = jet ? [
        [2, () => this.say('We are at the stand. The aircraft is cold and dark: all systems are off. First I check that the parking brake is set.', 'pilot', 'Cold and dark | Check that the parking brake is set.')],
        [5, () => { y.battery = true; this.say('Batteries ON. The screens come on.', 'pilot', 'Batteries on | The screens come on.'); }],
        [4, () => { y.apu = true; L.nav = true; this.say('I start the APU. It is a small engine in the tail. It gives electrical power and the air that we need to start the main engines.', 'pilot', 'Start the APU | It gives power and air for the engine start.'); }, () => ac.apuAvail],
        [2, () => { L.beacon = true; y.fuelPump = true; y.seatbelts = true; this.say('Beacon ON. The red flashing light tells the ground crew that the engines will start. Fuel pumps ON. Seat belt signs ON.', 'pilot', 'Beacon on | It warns people: the engines will start.'); }],
        [4, () => { y.engMaster[1] = true; this.say('Engine 2 master switch ON. The engine turns, fuel and ignition come in, and it starts by itself. I watch N2, EGT and oil pressure.', 'pilot', 'Start engine 2 | Watch N2, EGT and oil pressure.'); }, () => ac.engines[1].running],
        [1, () => { y.engMaster[0] = true; this.say('Engine 2 is stable. Now engine 1 master switch ON.', 'pilot', 'Start engine 1 | Engine 2 is stable. ENG 1 MASTER on.'); }, () => ac.engines[0].running],
        [2, () => { y.apu = false; y.pitotHeat = true; this.say('Both engines run. APU OFF. Probe heat ON so ice cannot block the airspeed sensors.', 'pilot', 'Engines running | APU off, probe heat on.'); }],
        [4, () => { ac.ctl.flapIndex = 1; ac.ctl.spoilersArmed = true; y.autobrake = 'MAX'; ac.ctl.trim = 0.05; this.say('After-start checklist: flaps 1 for take-off, ground spoilers ARMED, autobrake MAX. If we must stop the take-off, the aircraft brakes by itself.', 'pilot', 'Set for take-off | Flaps 1, spoilers armed, autobrake MAX.'); }],
        [5, () => this.say(`Skyhaven Ground, ${this.cs}, stand Romeo 1, request taxi.`, 'radio')],
        [5, () => this.say(`${this.cs}, Skyhaven Ground, taxi to holding point Alpha 1, runway 09, via Bravo and Alpha.`, 'atc')],
        [5, () => { this.say(`Taxi to holding point Alpha 1, runway 09, via Bravo and Alpha, ${this.cs}.`, 'radio'); L.taxi = true; }],
      ] : [
        [2, () => this.say('We are at the parking position. The aircraft is cold and dark. First I check that the parking brake is set.', 'pilot', 'Cold and dark | Check that the parking brake is set.')],
        [5, () => { y.battery = true; this.say('Battery master switch ON. Now the aircraft has electrical power.', 'pilot', 'Battery on | The aircraft has electrical power now.'); }],
        [4, () => { L.beacon = true; this.say('Beacon light ON. It tells people near the aircraft that the engine will start.', 'pilot', 'Beacon on | It warns people: the engine will start.'); }],
        [4, () => { y.fuelPump = true; y.mixture = true; this.say('Fuel pump ON. Mixture RICH. Now fuel can go to the engine.', 'pilot', 'Fuel on | Fuel pump on, mixture rich.'); }],
        [4, () => { y.magnetos = true; this.say('Magnetos to BOTH. I look around the propeller and call: "Clear prop!" Then I turn the key to START.', 'pilot', 'Clear the propeller | Magnetos BOTH, look around, then START.'); }],
        [3, () => { ac.ctl.starter = true; }, () => ac.engines[0].running],
        [0.5, () => { ac.ctl.starter = false; this.say('The engine runs. I release the key and check that the oil pressure is in the green.', 'pilot', 'Engine running | Check that the oil pressure is in the green.'); }],
        [4, () => { y.alternator = true; y.avionics = true; y.fuelPump = false; this.say('Alternator ON. It charges the battery. Avionics ON. The flight displays come on.', 'pilot', 'Alternator, avionics on | The flight displays come on.'); }],
        [5, () => { L.nav = true; y.pitotHeat = true; this.say('Navigation lights ON. Pitot heat ON. I move the yoke and the pedals: flight controls are free and correct. Flaps are UP for take-off.', 'pilot', 'Check the controls | Free and correct. Flaps up.'); }],
        [5, () => this.say(`Skyhaven Ground, ${this.cs}, general aviation apron, request taxi for circuits.`, 'radio')],
        [5, () => this.say(`${this.cs}, Skyhaven Ground, taxi to holding point Alpha 1, runway 09, via Charlie and Alpha.`, 'atc')],
        [5, () => { this.say(`Taxi to holding point Alpha 1, runway 09, via Charlie and Alpha, ${this.cs}.`, 'radio'); L.taxi = true; }],
      ];
    }
    this._script(dt, this._pre, () => {
      const s = this.stand, jetStop = jet ? 98 : 82;
      this.path = new Path([[s.x, s.z], [s.x, 190], [-1440, 190], [-1440, jetStop]]);
      this.say('Parking brake released. I add a little power to start moving, then I taxi slowly. I steer with my feet: the rudder pedals turn the nose wheel. I follow the yellow line.', 'pilot', 'Start the taxi | A little power, then steer with the pedals.');
      ac.ctl.parkBrake = false;
      this.go('taxiOut', 'Taxi to runway 09');
    });
  }

  // ------------------------------------------------------------ taxi
  /** Follow this.path. Returns true when stopped at the end. */
  _taxi(dt, vMaxKt) {
    const ac = this.ac, jet = ac.type === 'a320', g = ac.spec.gear;
    const Ld = jet ? 22 : 9;
    const tr = this.path.track(ac.x, ac.z, Ld);
    const want = hdgTo(ac.x, ac.z, tr.tx, tr.tz);
    const e = wrap180(want - ac.hdg);
    const wheelbase = g.nose[0] - g.left[0];
    const delta = Math.atan(2 * wheelbase * Math.sin(e * DEG) / Ld);
    ac.cmd.rudder = clamp(delta / ac.steerMax, -1, 1);
    ac.cmd.elevator = 0; ac.cmd.aileron = 0;

    let vT = vMaxKt * KT;
    const vTurn = (jet ? 8 : 6) * KT;
    if ((tr.corner > 30 && tr.segLeft < (jet ? 55 : 22)) || Math.abs(e) > 12) vT = vTurn;
    vT = Math.min(vT, Math.sqrt(2 * 0.5 * Math.max(0, tr.toEnd - 1.5)));
    const stopping = tr.last && tr.toEnd < 1.5;
    if (stopping) vT = 0;
    const err = vT - ac.gs;
    const thrMax = jet ? 0.25 : 0.45;
    if (err < -0.8 || stopping) {
      this.taxiI = 0; ac.ctl.throttle = 0;
      ac.ctl.brake = stopping ? 0.7 : clamp(-err * 0.25, 0.05, 0.7);
    } else {
      ac.ctl.brake = 0;
      this.taxiI = clamp(this.taxiI + (jet ? 0.012 : 0.03) * err * dt, 0, thrMax);
      ac.ctl.throttle = clamp(this.taxiI + (jet ? 0.03 : 0.06) * err, 0, thrMax);
    }
    return stopping && ac.gs < 0.3;
  }

  _taxiOut(dt) {
    const ac = this.ac;
    if (this.pt > 12) this.once('taxiSpd', 'I keep the speed low, like a fast walk, and slower in the turns. An aircraft is heavy and wide. On the ground you must be slow and careful.', 'pilot', 'Taxi slowly | Like a fast walk, and slower in the turns.');
    if (ac.x < -900) this.once('holdAhead', 'Holding point Alpha 1 is ahead. I must stop before the yellow hold-short lines. Nobody enters a runway without a clearance from the tower.', 'pilot', 'Stop before A1 | No clearance, no runway.');
    if (this._taxi(dt, ac.spec.limits.taxiKt * 0.85)) {
      ac.ctl.brake = 1;
      this.go('holdShort', 'Holding short of runway 09');
    }
  }

  _holdShort(dt) {
    const ac = this.ac, y = ac.sys, jet = ac.type === 'a320';
    this._hold(); ac.ctl.brake = 1; ac.ctl.throttle = 0;
    if (!this._hs) {
      this._hs = [
        [2, () => this.say(jet
          ? 'We stop at the holding point. Before-take-off checklist: flaps 1, spoilers armed, autobrake MAX, flight controls checked, cabin ready.'
          : 'We stop at the holding point. Before-take-off checks: engine instruments green, flaps UP, trim set for take-off, doors closed, controls free.', 'pilot', 'Before take-off | Flaps, spoilers, autobrake, controls, cabin ready.')],
        [6, () => this.say(`Skyhaven Tower, ${this.cs}, holding point Alpha 1, ready for departure.`, 'radio')],
        [5, () => this.say(`${this.cs}, Skyhaven Tower, ${this.windText}, runway 09, cleared for take-off.`, 'atc')],
        [5, () => { this.say(`Cleared for take-off runway 09, ${this.cs}.`, 'radio'); y.lights.landing = true; y.lights.strobe = true; y.lights.taxi = false; y.xpdr = jet ? '4521' : '7000'; }],
        [3, () => this.say('Landing lights and strobe lights ON. I look left and right: the approach is clear. Now I enter the runway and line up on the centreline.', 'pilot', 'Line up | Lights on, approach clear, then the centreline.')],
      ];
    }
    this._script(dt, this._hs, () => {
      const zs = ac.z;
      this.path = new Path([[-1440, zs], [-1440, 34], [-1424, 10], [-1396, 0], [-1320, 0]]);
      this.taxiI = 0;
      this.go('lineUp', 'Lining up on runway 09');
    });
  }

  _lineUp(dt) {
    const ac = this.ac;
    if (this._taxi(dt, 9)) {
      ac.ctl.brake = 1;
      this.say(ac.type === 'a320'
        ? 'Lined up on runway 09. I check the heading: 090. It agrees with the runway number. Brakes released. I set take-off thrust and keep the aircraft on the centreline with the rudder pedals.'
        : 'Lined up on runway 09. Heading 090 agrees with the runway number. Brakes released. I push the throttle fully in, smoothly. The propeller pulls the nose to the left, so I push a little right rudder.', 'pilot', ac.type === 'a320' ? 'Take-off thrust | Heading 090. Hold the centreline with the pedals.' : 'Full throttle | Heading 090. A little right rudder holds the centreline.');
      this.go('takeoffRoll', 'Take-off');
    }
  }

  /** Rudder to hold the runway centreline at speed. */
  _runwayRudder() {
    const ac = this.ac;
    const geo = approachGeometry('09', ac.x, 0, ac.z);
    const k = 1 / (1 + ac.qbar / (ac.type === 'a320' ? 2500 : 500));
    return clamp((-0.035 * geo.xtk + 0.09 * wrap180(90 - ac.hdg) - 2.5 * ac.w[2]) * (0.35 + 0.65 * k), -1, 1);
  }

  // ------------------------------------------------------------ take-off and climb
  _takeoffRoll(dt) {
    const ac = this.ac, sp = ac.spec.speeds, jet = ac.type === 'a320';
    if (this.pt < 2.5) { this._hold(); ac.ctl.brake = 0; ac.ctl.throttle = toward(ac.ctl.throttle, jet ? 0.5 : 1, 0.4 * dt); return; }
    ac.ctl.brake = 0;
    ac.ctl.throttle = toward(ac.ctl.throttle, 1, 0.35 * dt);
    ac.cmd.rudder = this._runwayRudder();
    ac.cmd.aileron = 0;
    if (ac.ias > 40 && !jet) this.once('alive', 'Airspeed is alive. Engine instruments are green.', 'crew');
    if (jet && ac.ias > 100) this.once('100', 'One hundred knots.', 'crew');
    if (jet && ac.ias >= sp.v1) this.once('v1', 'V one.', 'crew') && this.say('V1 is the decision speed. After V1 we do not stop, even if an engine fails. There is not enough runway left.', 'pilot', 'V1 | After this speed we do not stop.');
    if (ac.ias >= sp.vr) {
      if (this.once('rotate', 'Rotate.', 'crew')) {
        this.say(jet ? 'I pull the side-stick back smoothly, about 3 degrees per second, to 15 degrees nose up. Too fast, and the tail hits the runway.' : 'At 55 knots I pull the yoke back gently. The nose wheel comes up, and the aircraft flies off the runway by itself.', 'pilot', jet ? 'Rotate | 3 degrees per second to 15 degrees nose up.' : 'Rotate | Pull gently at 55 knots.');
        this.pitchT = ac.pitch; ac._loop.iq = 0;
      }
      this.pitchT = toward(this.pitchT, ac.spec.profile.rotatePitch, (jet ? 3 : 4) * dt);
      ac.flyAttitude(this.pitchT, 0, dt, { rudder: ac.onGround ? this._runwayRudder() : undefined, trim: !ac.onGround });
    } else ac.cmd.elevator = jet ? 0 : 0.02;
    if (!ac.onGround && ac.ra > 35 && ac.vs > 150) {
      const ap = this.ap;
      this.say('Positive climb.', 'crew');
      if (jet) { ac.ctl.gearDown = false; this.say('Gear up. The wheels make a lot of drag, so we retract them as soon as we climb.', 'pilot', 'Gear up | Wheels make drag. Retract them when we climb.'); }
      else this.say('We climb at 74 knots. This is the best rate of climb speed. I hold the speed with the pitch attitude, not with the throttle.', 'pilot', 'Climb | Hold 74 knots with the pitch attitude.');
      ap.engage(); ap.pitchT = this.pitchT; ap.bankT = 0;
      ap.lat = 'HDG'; ap.hdgSel = 90; ap.vert = 'SPD'; ap.athr = false;
      ap.spdSel = jet ? sp.v2 + 10 : sp.vy;
      this.go('climb', 'Initial climb');
    }
  }

  _climb(dt) {
    const ac = this.ac, ap = this.ap, sp = ac.spec.speeds, pr = ac.spec.profile, jet = ac.type === 'a320';
    const agl = ac.ra;
    const patAlt = pr.patternAltFt + AIRPORT.elevationFt;
    if (jet) {
      if (agl > 1500 && this.once('clb')) {
        ac.ctl.throttle = 0.82; ap.spdSel = 210; ac.sys.autobrake = 'OFF'; ac.ctl.spoilersArmed = false;
        this.say('1500 feet. I reduce to climb thrust and lower the nose a little. The aircraft accelerates. When the speed is safe, I retract the flaps.', 'pilot', 'Climb thrust | Lower the nose, accelerate, then flaps up.');
      }
      if (ac.ias > 185 && ac.ctl.flapIndex > 0) { ac.ctl.flapIndex = 0; this.say('Flaps zero.', 'crew'); ac.sys.lights.landing = true; }
    } else if (agl > 300) this.once('clbc', 'After-take-off check: flaps up, engine instruments green, climbing at 74 knots.', 'pilot', 'After take-off | Flaps up, engine green, 74 knots.');
    // level-off
    if (ap.vert === 'SPD' && ac.altFt > patAlt - levelOffFt(ac.vs)) {
      ap.vert = 'ALT'; ap.altSel = patAlt; ap.athr = true; ap.spdSel = sp.pattern;
      this.say(jet ? 'Level at 3000 feet. Autothrust holds 210 knots.' : 'Level at 1000 feet above the airport. This is the circuit height. I reduce power to hold 90 knots, and I trim so the aircraft holds the altitude by itself.', 'pilot', jet ? 'Level off | 3,000 feet. Autothrust holds 210 knots.' : 'Level off | 1,000 feet above the airport, 90 knots, trim.');
    }
    if (this.phase === 'climb' && agl >= pr.upwindTurnAltFt && ac.x > (jet ? 5200 : 1500)) {
      ap.hdgSel = 0;
      this.say(jet ? 'We fly a rectangle around the airport, called the circuit or traffic pattern. Left turn to heading 360. This is the crosswind leg.' : 'Left turn to heading 360: the crosswind leg. Before every turn I look out to check for other aircraft. Bank angle is 20 degrees, not more.', 'pilot', jet ? 'Crosswind leg | Left turn to heading 360.' : 'Crosswind leg | Look left, then turn to 360 with 20° bank.');
      this.go('crosswind', 'Crosswind leg');
    }
    ap.update(dt);
  }

  _turnRadius(bank) { const ac = this.ac; return ac.gs * ac.gs / (G * Math.tan(bank * DEG)); }

  _crosswind(dt) {
    const ac = this.ac, ap = this.ap, pr = ac.spec.profile, jet = ac.type === 'a320';
    this._climb(dt);
    if (this.phase !== 'crosswind') return;
    if (ac.z < -(pr.patternOffsetM - this._turnRadius(jet ? 25 : 20) * 1.05)) {
      ap.hdgSel = 270;
      this.say(jet ? 'Left turn to heading 270: the downwind leg. We fly back parallel to the runway, in the opposite direction.' : 'Left turn to heading 270: the downwind leg. We fly parallel to the runway, in the opposite direction. The runway is on my left side.', 'pilot', 'Downwind leg | Heading 270, parallel to the runway.');
      this.say(`${this.cs}, downwind runway 09, for landing.`, 'radio');
      this.go('downwind', 'Downwind leg');
    }
  }

  _downwind(dt) {
    const ac = this.ac, ap = this.ap, sp = ac.spec.speeds, pr = ac.spec.profile, jet = ac.type === 'a320';
    this._climb(dt);
    if (this.phase !== 'downwind') return;
    if (ac.x < 600) this.once('atcLand', `${this.cs}, number one, runway 09, cleared to land, ${this.windText}.`, 'atc') && this.say(`Cleared to land runway 09, ${this.cs}.`, 'radio');
    if (jet) {
      if (ac.x < -15000 && this.once('f1')) { ap.spdSel = 190; ac.ctl.flapIndex = 1; this.say('We slow down for the approach. Speed 190 knots, flaps 1. Flaps let the wing fly slower without a stall.', 'pilot', 'Slow down | 190 knots, flaps 1.'); }
    } else if (ac.x < -1500 && this.once('abeam')) {
      ap.spdSel = 80; ac.ctl.flapIndex = 1; ap.altSel = 600 + AIRPORT.elevationFt; ap.vsDn = 350;
      this.say('We are abeam the landing threshold. Before-landing checks: fuel pump ON, mixture RICH, landing light ON. I reduce power, set flaps 10, and start a slow descent.', 'pilot', 'Before landing | Pump on, mixture rich, light on, flaps 10.');
      ac.sys.fuelPump = true;
    }
    if (ac.x < pr.baseX + this._turnRadius(jet ? 25 : 20) * 1.05) {
      ap.hdgSel = 180;
      if (jet) { ap.spdSel = 180; ac.ctl.flapIndex = 2; this.say('Left turn to heading 180: the base leg. Flaps 2, speed 180 knots.', 'pilot', 'Base leg | Heading 180, flaps 2, 180 knots.'); }
      else { ap.spdSel = 72; ac.ctl.flapIndex = 2; ap.armApproach('09', true); this.say('Left turn to the base leg. Flaps 20, speed 70 knots. I look at the runway to judge when to turn final.', 'pilot', 'Base leg | Flaps 20, 70 knots. Look at the runway.'); }
      this.go('base', 'Base leg');
    }
  }

  _base(dt) {
    const ac = this.ac, ap = this.ap, jet = ac.type === 'a320';
    if (jet && ac.z > -5200 && this.once('icpt')) {
      ap.hdgSel = 120; ap.armApproach('09');
      this.say('Heading 120 to intercept the localizer. The ILS is a radio beam. It shows the runway centreline and the correct 3 degree descent path on my display. Approach mode is armed.', 'pilot', 'Intercept the ILS | Heading 120. Approach mode is armed.');
    }
    if (ap.locCaptured) {
      this.say(jet ? 'Localizer captured. The aircraft turns to follow the runway centreline. We are still level, and we wait for the glideslope to come down to us.' : 'Turning final. The runway is straight ahead. Now I use the PAPI lights next to the runway: two white and two red means I am on the correct path.', 'pilot', jet ? 'Localizer | On the centreline. Wait for the glideslope.' : 'Final | Two white and two red lights: the correct path.');
      if (jet) ap.spdSel = 160;
      this.go('final', 'Final approach');
    }
    ap.update(dt);
  }

  _final(dt) {
    const ac = this.ac, ap = this.ap, sp = ac.spec.speeds, pr = ac.spec.profile, jet = ac.type === 'a320';
    const geo = ap.geo();
    if (jet) {
      if (!ap.gsCaptured && ac.y - ac.spec.cgHeight > geo.gpAlt - 110 && this.once('gd')) { ac.ctl.gearDown = true; this.say('Glideslope is alive. Gear down.', 'crew'); }
      if (ap.gsCaptured && this.once('gs')) { ac.ctl.flapIndex = 3; ap.spdSel = Math.max(150, ac.approachKt); this.say('Glideslope captured. We descend on a 3 degree path: about 700 feet per minute. Flaps 3.', 'pilot', 'Glideslope | Descend at about 700 feet per minute. Flaps 3.'); }
      if (ap.gsCaptured && ap.kt < Math.max(158, ac.approachKt + 8) && this.once('ff')) {
        ac.ctl.flapIndex = 4; ap.spdSel = ac.approachKt; ac.ctl.spoilersArmed = true; ac.sys.autobrake = 'MED';
        this.say('Flaps full. Approach speed 135 knots. Landing checklist: gear down, three greens. Flaps full. Spoilers armed. Autobrake medium. Cleared to land.', 'pilot', 'Landing checklist | Gear down, flaps full, spoilers armed, 135 knots.');
      }
      if (ac.ra < 1000) this.once('stab', 'One thousand. Stable.', 'crew') && this.say('At 1000 feet the approach must be stable: on the centreline, on the glidepath, at the correct speed, in the landing configuration. If it is not stable, we go around. No exceptions.', 'pilot', 'Stable? | Not stable at 1,000 feet: go around.');
      if (ac.ra < 215) this.once('min', 'Minimums. Runway in sight. Landing.', 'crew') && this.say('Autopilot OFF. I fly the last 200 feet by hand. Small corrections only. I look at the far end of the runway.', 'pilot', 'Land by hand | Small corrections. Look at the far end.');
    } else {
      if (ap.gsCaptured && this.once('ffc')) { ac.ctl.flapIndex = 3; ap.spdSel = Math.max(sp.final, ac.approachKt); this.say('Full flaps. Speed 65 knots. I point the nose at the aiming point, the two big white blocks on the runway. Pitch controls the aiming point, power controls the speed.', 'pilot', 'Full flaps | Aim at the white blocks, hold 65 knots.'); }
      if (ac.ra < 250) this.once('short', 'Short final. Speed 65, runway is clear, I am cleared to land. My hand stays on the throttle.', 'pilot', 'Short final | 65 knots, runway clear, hand on the throttle.');
    }
    ap.bankLimit = ac.ra < 60 ? 6 : ac.ra < 300 ? 12 : null;
    if (ac.ra <= pr.flareFt) {
      this.say(jet ? 'Thirty feet. Flare: I pull back a little to reduce the descent rate, and at 20 feet I close the thrust levers.' : 'Over the runway. Flare: throttle to idle, and I pull back slowly, more and more, to hold the aircraft just above the runway. The main wheels must touch first.', 'pilot', jet ? 'Flare | Pull a little at 30 feet, idle at 20.' : 'Flare | Idle, then hold it just above the runway.');
      this.pitchT = ap.pitchT;
      this.go('flare', 'Flare and touchdown');
      return;
    }
    ap.update(dt);
  }

  _flare(dt) {
    const ac = this.ac, ap = this.ap, jet = ac.type === 'a320';
    const ra = ac.ra;
    if (!jet || ra < 28) ac.ctl.throttle = toward(ac.ctl.throttle, 0, 0.8 * dt);
    else ap.updateThrust(dt);
    if (jet && ra < 20) this.once('retard', 'Retard.', 'gpws');
    const geo = ap.geo();
    const V = Math.max(ac.tas, 20);
    // Exponential flare: the lower we are, the slower we sink.
    const vsT = Math.max(-(jet ? 0.45 + ra * FT / 3.4 : 0.25 + ra * FT / 2.8), -ac.gs * TAN_GS - 0.3);
    ap.alphaF = lerp(ap.alphaF, ac.alpha / DEG, clamp(dt / 0.4, 0, 1));
    const gT = Math.asin(clamp(vsT / V, -0.3, 0.3)) / DEG;
    const gNow = Math.asin(clamp(-ac.vel[2] / V, -0.3, 0.3)) / DEG;
    const want = ap.alphaF + gNow + (jet ? 2 : 4) * (gT - gNow);
    this.pitchT = clamp(toward(this.pitchT, want, (jet ? 3 : 5) * dt), -2, jet ? 8 : 11);
    // keep the centreline, wings almost level, nose along the runway
    const Lk = Math.max(300, ac.gs * 10);
    const drift = wrap180(ac.hdg - ac.track);
    const err = wrap180(90 - clamp(Math.atan2(geo.xtk, Lk) / DEG, -15, 15) + drift - ac.hdg);
    const decrab = ra < (jet ? 25 : 12);
    const bank = decrab ? clamp(-0.4 * geo.xtk + 1.2 * ac.vel[0], -4, 4) : clamp(err * 1.4, -6, 6);
    const rud = decrab ? clamp(0.06 * wrap180(90 - ac.hdg) - 1.5 * ac.w[2], -0.7, 0.7) : undefined;
    ac.flyAttitude(this.pitchT, bank, dt, { rudder: rud });
    if (ac.gearWow[1] || ac.gearWow[2]) {
      this.say('Touchdown.', 'crew');
      this.say(jet ? 'Main wheels are on the runway. The ground spoilers open and kill the lift. I select reverse thrust and lower the nose gently. Autobrake slows us down.' : 'Main wheels are on the runway. I hold the yoke back and let the nose wheel come down gently. Then I brake, straight, with my feet.', 'pilot', jet ? 'Reverse | Lower the nose gently, reverse, autobrake.' : 'Hold the nose | Nose wheel down gently, then brake straight.');
      this.go('rollout', 'Landing roll');
    }
    if (ra > 80 && this.pt > 6) { this.go('final', 'Final approach'); }
  }

  _rollout(dt) {
    const ac = this.ac, jet = ac.type === 'a320';
    ac.ctl.throttle = 0;
    ac.cmd.aileron = 0;
    ac.cmd.rudder = this._runwayRudder();
    ac.cmd.elevator = toward(ac.cmd.elevator, ac.gearWow[0] ? -0.05 : 0.0, (jet ? 0.25 : 0.5) * dt);
    if (jet) {
      ac.ctl.reverse = ac.gearWow[0] && ac.gs > 31 ? 1 : 0;
      if (ac.gs < 31) this.once('rev', 'Seventy knots. Reverse idle.', 'crew');
      if (ac.gs < 16) { ac.sys.autobrake = 'OFF'; ac.ctl.brake = ac.gs > 11 ? 0.25 : 0; }
    } else ac.ctl.brake = ac.gearWow[0] && ac.gs < 26 ? (ac.gs > 9 ? 0.45 : 0) : 0;
    if (ac.gs < (jet ? 11.5 : 9) && ac.gearWow[0]) {
      const ex = AIRPORT.exits09.find((e) => e.x - ac.x > (jet ? 90 : 35)) || AIRPORT.exits09[2];
      const s = this.stand;
      this.path = new Path([[ac.x, ac.z], [ex.x - (jet ? 45 : 18), 0], [ex.x, 0], [ex.x, 190], [s.x, 190], [s.x, s.z]]);
      this.path.pts.splice(2, 1, [ex.x - 6, 4], [ex.x, 28]);
      this.taxiI = 0; ac.ctl.brake = 0; ac.ctl.reverse = 0;
      ac.ctl.spoilersArmed = false; ac.ctl.speedbrake = 0;
      this.say(`We are at taxi speed. I leave the runway at exit ${ex.name}. The landing is not finished until the aircraft is clear of the runway.`, 'pilot', 'Leave the runway | Finished only when we are clear of it.');
      this.exitName = ex.name;
      this.go('taxiIn', 'Taxi to parking');
    }
  }

  _taxiIn(dt) {
    const ac = this.ac, jet = ac.type === 'a320';
    if (ac.z > 85 && this.once('clear')) {
      ac.ctl.flapIndex = 0; ac.sys.lights.landing = false; ac.sys.lights.strobe = false; ac.sys.lights.taxi = true;
      this.say(`${this.cs}, runway vacated at ${this.exitName}.`, 'radio');
      this.say(`${this.cs}, taxi to ${jet ? 'stand Romeo 1' : 'general aviation parking'} via Alpha.`, 'atc');
      this.say('We are past the hold line, so the runway is free. After-landing checklist: flaps UP, landing lights and strobes OFF, taxi light ON.', 'pilot', 'After landing | Flaps up, strobes off, taxi light on.');
    }
    if (this._taxi(dt, ac.spec.limits.taxiKt * 0.85)) {
      ac.ctl.brake = 1; ac.ctl.parkBrake = true;
      this.go('shutdown', 'Shut-down');
    }
  }

  _shutdown(dt) {
    const ac = this.ac, y = ac.sys, jet = ac.type === 'a320';
    this._hold(); ac.ctl.throttle = 0;
    if (!this._sd) {
      this._sd = [
        [2, () => this.say('We are at the parking position. Parking brake SET.', 'pilot', 'Parked | Parking brake set.')],
        [4, () => {
          if (jet) { y.engMaster = [false, false]; y.seatbelts = false; y.fuelPump = false; }
          else { y.avionics = false; y.mixture = false; }
          y.lights.taxi = false;
          this.say(jet ? 'Engine masters OFF. Seat belt signs OFF. Fuel pumps OFF.' : 'Avionics OFF. Mixture to CUT-OFF: the engine stops because it gets no fuel. Then magnetos OFF.', 'pilot', jet ? 'Engines off | Masters, seat-belt signs and fuel pumps off.' : 'Engine off | Avionics off, mixture cut-off, magnetos off.');
        }],
        [5, () => {
          y.magnetos = false; y.alternator = false; y.lights.beacon = false; y.lights.nav = false; y.pitotHeat = false;
          this.say('The engines have stopped. Beacon OFF. Now people can come near the aircraft safely.', 'pilot', 'Beacon off | People can come near the aircraft now.');
        }],
        [4, () => { y.battery = false; this.say('Battery OFF. The flight is complete. A good flight is a boring flight: checklists done, speeds correct, no surprises.', 'pilot', 'Flight complete | Checklists done, speeds correct, no surprises.'); }],
      ];
    }
    this._script(dt, this._sd, () => { this.done = true; this.label = 'Flight complete'; });
  }
}
