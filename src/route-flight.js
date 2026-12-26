// One flight from airport A to airport B: the active frame, the plan, the weather between the two airports, and the pilot who flies it ("Watch a pilot"). No THREE, no DOM.
//
// ==== CONTRACT for main.js, the menus and the world (do not change without a message to all three owners) ====
// CONFIG   startSession({ mode: 'route', route: 'VSKH-VSVH', aircraft: ROUTES[route].type, extraFuelKg: 0, time, dep, arr, daily: null })     the player flies
//          startSession({ mode: 'watch', route: 'VSKH-VSVH', ... })     RoutePilot flies: no fuel choice, no grade, nothing is booked
//          dep, arr = { windDir (true), windKt, gustKt, turbulence, visibility (m), cloudCover, cloudBaseFt, cloudTopFt (above the sea), rain, tempC, qnh }, all optional.
//          daily: true = the flight of the day: route-session.js gets its route, hour, weather and failure from career.dailyFlight(today, UTC) and starts the one attempt. Never together with a real airport (LOWI).
// START    flight = new RouteFlight(route, { onSwap, fail: daily?.fail, onFail: (kind) => {} }); flight.begin();     sets the departure airport; onSwap(f, f) is called one time
//          s.flight = flight; s.wx = new RouteWeather(R.from, R.to, dep, arr, { hour });     R = flight.route { from, to, alternate, type, vfr, cruiseFt, flightNo, ... }
//          aircraft at AIRPORT.stands.R1 (A320) or G1 (C172), cold and dark; ac.fuelKg = fuelPlan(route, { night, extra: extraFuelKg }).total     (fuelplan.js, kg; night = Cessna reserve of 45 min); then flight.locate(ac)
//          s.ap.nav = () => flight.heading(ac);     the NAV button sets ap.lat = 'NAV'
//          s.ai = watch ? new RoutePilot(ac, wx, flight, { s }) : null;  s.atc = new RouteATC(s) (instead of ATC);  s.mon = new Monitor(s);  s.rules = new RouteRules(s, { night })     in this order
// STEP     ac.step(h, s.wx); flight.update(ac, s.wx);     directly after the step, before all that reads a position. fail starts by itself: onFail(kind) is for the message
//          events: s.rules.touchdown(e) before s.mon.onEvent(e) for e.type === 'touchdown';  s.mon.update(); s.rules.update();  s.atc.update(h) also in watch mode
//          s.dt must be the step h. Watch mode: no rules and no monitor. Speed of time: min(s.rate, accelLimit({...}).max) of nav.js; show .why. More steps, not longer steps.
// PLAYER   ac.baro (hPa) is the altimeter setting: a control for it, and one press for STD (1013); the report of the active weather is s.wx.qnh. Start with ac.baro = 1013: the crew must set it.
//          No approach mode (ap.armApproach) when AIRPORT.runway.ends[end].ilsId is empty (Merrowby): the runway is flown by eye.
//          Go-around, second approach and diversion change flight.route and flight.plan: read them each time, keep no copy. The player diverts with flight.divert(flight.route.alternate, ac).
//          RouteATC loads its new steps by itself (flight.onReplan belongs to it). Enter = s.atc.request(), M = s.atc.mayday(), \ = s.atc.pan(), as in the circuits.
// SCREENS  flight.data(ac) = { id, distNm, dtk, xtk (m), xtkNm, ete, eteNext (s, or null), toGoNm, todNm (< 0 = after the top of descent), pathFt, devFt, ... };  s.rules.f = { state, land (kg at landing) };  s.atc.clearedFt
//          flight.local() = [[x, z, id], ...] for d.map.route: again after each swap and each new plan.  Names: SITES[id].short, not the word "Skyhaven".
// SWAP     onSwap(a, b), a and b = { id, x, z, dy, off, c, s, msl } (nav.js). The flight has already moved the aircraft, AIRPORT and the terrain. main.js moves, in the same call:
//          world.setFrame(a, b);  s.ap.hdgSel = wrap360(s.ap.hdgSel + a.off - b.off);  rebaseThing(o, a, b) for traffic, other players and the stored contact points;
//          camera.position, the free camera, the chase-camera memory and the previous camera position (rebase(), or the picture jumps);  smoke and other particles;  env.worldTurn = b.off;  d.map.route.
//          Multiplayer sends and gets Skyhaven coordinates: toWorld(frame, x, z) out, toLocal(frame, X, Z) in.
//          world.setFrame(a, b): puts each airport group, the terrain and the water at the place that placeOf(b, site frame) gives. a === b one time, at the start: only place all.
// END      the flight ends when the aircraft stands with the engines off after a landing, at any place and any airport (after a hydraulic failure: on the runway), or after the accident view.
//          r = s.rules.close(accident)     ONE time, before activate('VSKH'). accident: the class of s.out.report(). It works out grade and score; routeRecord({ end: r, ... }) of career.js only copies them.
//          r = { routeId, exam, flightNo, from, to, scheduledMin, blockMin, late (min), onTime, arrived, diverted, goArounds, failure (kind | null), score 0..100,
//            landing: { score, letter, why } | null, touchdown: { fpm, dev, fromThr, kt, vref, bounces, ... } | null, fuelStart, fuelUsed, fuelLeft (at touchdown), reserve (kg), comfort 0..100, comfortWhy }
//          comfortWhy: 'g' | 'bank' | 'brake' | 'landing' | ''.  Then recordFlight(data, report, record) books it one time, also the flight of the day.
//          Always when a session ends or the player leaves: activate('VSKH', null, onSwap). All lessons expect the Skyhaven frame.
import { KT, FT, NM, DEG } from './aircraft-data.js';
import { Weather, wrap180, wrap360 } from './physics.js';
import { AIRPORT, setAirport, onRunway } from './airport.js';
import { frame, setFrame } from './terrain.js';
import { SITES } from './airports.js';
import { ROUTES, missedApproach } from './flightplan-data.js';
import { AIPilot, levelOffFt } from './autopilot.js';
import { gateFt, unstableWhy } from './monitor.js';
import { fuelPlan, burnToGo } from './fuelplan.js';
import { atcScript, goAroundReply, STATIONS } from './route-atc.js';
import { minima } from './route-rules.js';
import { TRANSITION_FT, FlightPlan, descentProfile, steer, pickFrame, rebase, rebaseVec, rebaseAircraft, toWorld, hdgToWorld, hdgToLocal } from './nav.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

/** Makes an airport active. onSwap(a, b) then moves everything else that has a position (see PLAN.md, "swap list"). */
export function activate(id, ac, onSwap) {
  const a = frame, b = SITES[id].frame; if (a.id === b.id) return;
  setFrame(b); setAirport(SITES[id].def);
  if (ac) rebaseAircraft(ac, a, b);
  onSwap?.(a, b);
}
/** For the swap list: moves one thing { x, y, z, hdg?, vx?, vz? } from frame a to b. */
export function rebaseThing(o, a, b) {
  [o.x, o.y, o.z] = rebase(a, b, o.x, o.y ?? 0, o.z);
  if (o.hdg !== undefined) o.hdg = wrap360(o.hdg + a.off - b.off);
  if (o.vx !== undefined) [o.vx, o.vz] = rebaseVec(a, b, o.vx, o.vz);
  return o;
}

// ---------------------------------------------------------------------------- weather between two airports
/**
 * dep, arr: { windDir (true), windKt, gustKt, turbulence, visibility, cloudCover, cloudBaseFt, cloudTopFt (above the sea), rain, tempC, qnh }.
 * windDir, cloudBase and cloudTop of the object stay in the active frame, as all of the game expects. The wind field itself lives in the world: no jump at a swap.
 */
export class RouteWeather extends Weather {
  constructor(from, to, dep, arr, o = {}) {
    super(o); this.from = SITES[from].frame; this.to = SITES[to].frame; this.dep = { ...this._base(), ...dep }; this.arr = { ...this._base(), ...arr };
    const f = SITES[from].frame; this.follow(f.x, f.z);
  }
  _base() { return { windDir: 90, windKt: 5, gustKt: 0, turbulence: 0, visibility: 30000, cloudCover: 0.2, cloudBaseFt: 4600, cloudTopFt: 6500, rain: 0, tempC: 15, qnh: 1013 }; }
  /** The weather report of one airport. Any other airport: the weather where the aircraft is. */
  report(id) { return id === this.to.id ? this.arr : id === this.from.id ? this.dep : { ...this, windDir: this.trueDir, cloudBaseFt: (this.cloudBase + frame.msl) / FT }; }
  /** 0 at the departure, 1 at the destination. The change is in the middle half of the flight. */
  share(X, Z) { const a = Math.hypot(X - this.from.x, Z - this.from.z), b = Math.hypot(X - this.to.x, Z - this.to.z); return smooth(0.25, 0.75, a / (a + b || 1)); }
  follow(X, Z) {
    const k = this.k = this.share(X, Z), a = this.dep, b = this.arr;
    for (const key of ['windKt', 'gustKt', 'turbulence', 'visibility', 'cloudCover', 'rain', 'tempC', 'qnh']) this[key] = lerp(a[key], b[key], k);
    this.trueDir = wrap360(a.windDir + wrap180(b.windDir - a.windDir) * k);
    this.windDir = hdgToLocal(frame, this.trueDir);
    this.cloudBase = lerp(a.cloudBaseFt, b.cloudBaseFt, k) * FT - frame.msl; this.cloudTop = lerp(a.cloudTopFt, b.cloudTopFt, k) * FT - frame.msl;
    this.ground = lerp(this.from.dy, this.to.dy, k);   // ground level for the wind gradient
  }
  windAt(x, y, z, t, out) {
    const f = frame, [X, Z] = toWorld(f, x, z), local = this.windDir;
    this.windDir = this.trueDir; super.windAt(X, y + f.dy - this.ground, Z, t, out); this.windDir = local;
    if (f.off !== 0) { const n = out[0], e = out[1]; out[1] = e * f.c - n * f.s; out[0] = n * f.c + e * f.s; }
    return out;
  }
}

// ---------------------------------------------------------------------------- the flight
export class RouteFlight {
  /** onSwap(a, b): the game moves the rest of the world. fail: { kind, at } of dailyFlight; onFail(kind): the game shows it. onReplan: RouteATC takes it. */
  constructor(routeId, { onSwap, fail = null, onFail } = {}) {
    this.id = routeId; this.onSwap = onSwap; this.fail = fail; this.onFail = onFail; this.onReplan = null; this.goArounds = 0; this.swaps = []; this._load(ROUTES[routeId]);
  }
  _load(route) { this.route = route; this.plan = new FlightPlan(route); this.dest = route.to; this.path = descentProfile(this.plan, route.cruiseFt, { fast: route.cruiseKt, slow: route.vfr ? 90 : 210 }); }
  /** The route to another airport: from here to the first point of its arrival that is nearer to it than we are, then the published route. */
  way(to, ac) {
    const R = ROUTES[`${this.dest}-${to}`], [X, Z] = this.locate(ac), f = SITES[to].frame, d = Math.hypot(X - f.x, Z - f.z);
    const last = R.points.findIndex((p) => p.alt?.at), k = Math.min(last, Math.max(1, R.points.findIndex((p, i) => i > 0 && Math.hypot(p.X - f.x, p.Z - f.z) < d)));
    return { ...R, points: [{ id: 'PPOS', X, Z }, ...R.points.slice(k)] };
  }
  divert(to, ac) { const R = this.way(to, ac); this.diverted = { from: this.dest, to }; this._load({ ...R, flightNo: this.route.flightNo });   // a flight keeps its call sign when it diverts
    this.onReplan?.('divert'); }
  /** After a go-around: straight ahead, a left circuit at the altitude of the approach, and the same approach again. */
  missed(ac) { const [X, Z] = this.locate(ac), R = this.route, ft = this.path.first[1]; this.goArounds++; this._load({ ...R, cruiseFt: ft, cruiseKt: R.vfr ? 90 : 210, points: [{ id: 'PPOS', X, Z }, ...missedApproach(R)] }); this.onReplan?.('missed'); }
  /** Puts the departure airport in place, before the aircraft is placed at the stand. */
  begin() { activate(this.route.from); this.onSwap?.(frame, frame); }
  locate(ac) { [this.X, this.Z] = toWorld(frame, ac.x, ac.z); return [this.X, this.Z]; }
  /** Call after each physics step. */
  update(ac, wx) {
    const [X, Z] = this.locate(ac);
    wx?.follow?.(X, Z);
    if (ac.onGround) return null;
    if (this.fail && 1 - this.plan.where(X, Z).toGoNm / this.plan.totalNm >= this.fail.at) { const { kind } = this.fail; this.fail = null; this.failure = kind; ac.fail[kind] = true; if (kind === 'pitotBlocked' && ac.spec.fbw) ac.fail.fbw = 'alternate'; this.onFail?.(kind); }
    const list = Object.values(SITES).filter((s) => s.id === this.route.from || s.id === this.route.to || Math.hypot(X - s.frame.x, Z - s.frame.z) < 12 * NM).map((s) => s.frame);
    const f = pickFrame(frame, list, X, Z, false);   // at any height: a Cessna can fly low all the way
    if (f.id !== frame.id) {
      const from = frame.id; this.swaps.push({ from, to: f.id, X, Z, altFt: ac.altFt });
      activate(f.id, ac, this.onSwap); wx?.follow?.(X, Z);
    }
    return this.plan.sequence(X, Z, ac.gs, this.route.vfr ? 18 : 25) ? this.plan.next : null;
  }
  /** Heading for the autopilot in this frame. NAV mode: ap.nav = () => flight.heading(ac); ap.lat = 'NAV'. */
  heading(ac) { return hdgToLocal(frame, steer(this.plan, this.X, this.Z, ac.gs, hdgToWorld(frame, ac.hdg), hdgToWorld(frame, ac.track))); }
  /** What the screens show. */
  data(ac) {
    const w = this.plan.where(this.X, this.Z, ac.gs), todIn = w.toGoNm - this.path.tod;
    return { ...w, todNm: todIn, pathFt: this.path.alt(w.toGoNm), devFt: ac.altFt - this.path.alt(w.toGoNm) };
  }
  /** Altitude to select in the descent (as the altimeter shows it) so that the ALT mode (7 fpm for each foot) stays on the path without a lag. */
  descentAlt(ac) { return this.path.alt(Math.max(0, this.plan.where(this.X, this.Z).toGoNm - ac.gs * (60 / 7) / NM)) + ac.altInd - ac.altFt; }
  /** The plan in the active frame, for d.map.route: [[x, z, id], ...]. */
  local() { return this.plan.pts.map((p) => { const [x, , z] = rebase(SITES.VSKH.frame, frame, p.X, 0, p.Z); return [x, z, p.id]; }); }
}

// ---------------------------------------------------------------------------- the pilot who flies it
/**
 * AIPilot with a journey between take-off and landing. Taxi, take-off, circuit, final, flare, rollout and shut-down are the code of AIPilot, in the frame of the active airport.
 * o.s = the session: the pilot looks at s.traffic for an aircraft on the runway and calls s.atc.pan() after a failure.
 */
export class RoutePilot extends AIPilot {
  constructor(ac, wx, flight, o = {}) { super(ac, wx, o); this.s = o.s; this.flight = flight; this.ap.nav = () => flight.heading(ac); this.tries = 0; this._script2(); }
  _script2() { this.radio = atcScript(this.flight.route, (id) => this.wx.report(id)).filter((x) => x.bot); this.quiet = 0; }
  /** The calls between take-off and landing. The others are in AIPilot. */
  _talk(dt) {
    const x = this.radio[0], ac = this.ac, F = this.flight; this.quiet -= dt; if (!x || ac.onGround || this.quiet > 0 || !ac.radioOK) return;
    const d = F.data(ac), f = SITES[F.dest].frame, g = SITES[F.route.from].frame, q = { ...d, ground: false, ra: ac.ra, alt: ac.altFt, toGo: d.toGoNm, last: F.plan.last, distToDest: Math.hypot(F.X - f.x, F.Z - f.z) / NM, flownNm: Math.hypot(F.X - g.x, F.Z - g.z) / NM };
    if (!x.when(q)) return;
    const t = (v) => (typeof v === 'function' ? v(q) : v);
    if (x.hand) super.say(x.hand, 'atc');
    super.say(t(x.call), 'radio'); super.say(x.reply(), 'atc'); super.say(x.read, 'radio');
    if (x.ft) this.clearedFt = x.ft;
    this.radio.shift(); this.quiet = 25;
  }
  update(dt) {
    const ac = this.ac, F = this.flight;
    if (F.X !== undefined && !this.done && !ac.crashed) {
      ac.baro = Math.round(ac.altFt > TRANSITION_FT ? 1013 : this.wx.qnh);   // STD above the transition altitude, the reported pressure below it
      if (!ac.onGround) { this._abnormal(); this._talk(dt); if (this.leave && ac.ra > 1000 && (ac.type === 'c172' || ac.ctl.flapIndex === 0)) this._divertTo(F.route.alternate, this.leave); }
    }
    super.update(dt);
  }

  // ------------------------------------------------------------ failures: the flight goes on to a normal airport, with the procedure of the real aircraft in small
  /** No airspeed from the probe: ground speed of the GPS + the reported wind, turned into an indicated airspeed. */
  _gpsKt() {
    const ac = this.ac, w = this.wx, tas = ac.gs / KT + w.windKt * Math.cos((w.windDir - ac.hdg) * DEG);
    return tas * Math.pow(1 - 6.5 * ac.altInd * FT / 288150, 2.128);   // square root of the air density, standard atmosphere
  }
  _abnormal() {
    const ac = this.ac, F = this.flight, f = ac.fail, y = ac.sys, ap = this.ap, jet = ac.type === 'a320', c = ac.ctl;
    const pan = (what) => { this.say(what); this.s?.atc?.pan?.(); };
    if (f.pitotBlocked && !ap.speed) { ap.speed = () => this._gpsKt(); y.pitotHeat = true; pan('The airspeed is wrong: it does not agree with pitch and power. I do not follow it. I use the ground speed and the wind, and normal pitch and power.'); }
    if (!f.pitotBlocked) ap.speed = null;
    if (jet && f.hydraulics && this.once('hyd')) pan('Hydraulic failure. No flaps, no spoilers, no reverse, weak brakes, no steering. We need a long runway and a higher approach speed. The gear comes down by gravity.');
    if (jet && f.hydraulics && !F.diverted && !this.leave && ['climb', 'cruise', 'descent'].includes(this.phase) && this.wx.report(F.dest).rain > 0.25 && this.wx.report(F.route.alternate).rain <= 0.25 && ac.fuelKg > fuelPlan(F.id).alternate + fuelPlan(F.id).reserve) this.leave = 'the runway is wet, and with weak brakes we cannot stop on it. The other runway is dry';
    if (c.flapIndex !== Math.round(ac.surf.flapPos)) this.flapT = this.flapT ?? ac.t; else this.flapT = undefined;
    if (f.flapsJam && this.flapT !== undefined && ac.t - this.flapT > 12 && this.once('jam')) pan(`The flaps do not move. We land with the flaps where they are. New approach speed: ${Math.round(ac.approachKt)} knots.`);
    if (!jet && f.alternator) {
      this.alt ??= ac.t; const t = ac.t - this.alt;
      if (t > 8) this.once('alt1', 'Low volts. I switch the alternator OFF and ON one time.');
      if (t > 10 && t < 12) y.alternator = false; else if (t >= 12 && t < 20) y.alternator = true;
      if (t > 20 && this.once('alt2')) { y.alternator = false; pan('No success: alternator OFF. Now I have only the battery. I switch off what I do not need.'); }
      if (t > 20) { y.pitotHeat = y.fuelPump = false; y.lights.landing = y.lights.strobe = y.lights.taxi = false; }
      if (!ac.radioOK && this.once('nordo')) { y.xpdr = '7600'; this.say('The battery is empty. No radio, no screens. I look outside, follow the landmarks and land. I look for the light signals of the tower.'); }
    }
  }

  // ------------------------------------------------------------ go-around, second approach, diversion
  /** Why this approach cannot end in a landing: [kind, text], or null. */
  _noLanding() {
    const ac = this.ac, F = this.flight, jet = ac.type === 'a320';
    if (ac.ra < gateFt(ac) && this.once('gate')) {
      const m = minima(F.route, this.wx.report(F.dest)); if (!m.ok) return ['weather', m.why];
      const u = unstableWhy(ac, this.ap.geo()); if (u) return ['unstable', `not stable: ${u}`];
    }
    if (jet && ac.ra < 200 && this.once('dh')) { const m = minima(F.route, this.wx.report(F.dest)); if (!m.ok) return ['weather', `no runway in sight, ${m.why}`]; }
    if (this.ap.geo().dist < -300 && ac.ra > 200) return ['unstable', 'too high, the runway is behind us'];
    if (ac.ra < 500 && ac.ra > 40 && this.s?.traffic?.some((t) => !t.air && onRunway(t.x, t.z))) return ['blocked', 'the runway is not free'];
    return null;
  }
  _final(dt) { const why = this._noLanding(); if (why) return this._startGoAround(...why); super._final(dt); }
  _startGoAround(kind, why) {
    const F = this.flight, ac = this.ac, ap = this.ap, R = F.route; this.tries++;
    // our own mistake: one more approach. The weather, a blocked runway without the fuel to wait for it, or a second time: to the alternate.
    const p = fuelPlan(F.id), jet = ac.type === 'a320', again = burnToGo(R.type, jet ? 40 : 7, 0.4), noTime = kind === 'blocked' && ac.fuelKg - again < p.alternate + p.reserve;
    this.leave = !F.diverted && ac.fuelKg > p.alternate * 1.1 && (kind === 'weather' || noTime || this.tries > 1) ? why : null;
    this.say(`Go around: ${why}. Full power, nose up, flaps one step up. ${this.leave ? 'Then we fly to our alternate.' : 'Then we make a new approach.'}`);
    super.say(`${this.cs}, going around.`, 'radio'); F.missed(ac); if (ac.radioOK) super.say(goAroundReply(R, this.cs), 'atc');
    if (ac.fuelKg - (this.leave ? p.alternate : again) < p.reserve && this.once('lowfuel')) { this.say('At the next landing we have less than our final reserve: MAYDAY FUEL.'); this.s?.atc?.mayday?.(); }
    this._script2(); this.radio = this.radio.filter((x) => ['approach', 'landing'].includes(x.id));
    this.pitchT = ap.pitchT; this.called = Object.fromEntries(['hyd', 'jam', 'alt1', 'alt2', 'nordo', 'lowfuel'].filter((k) => this.called[k]).map((k) => [k, true])); this.slow = 0; this.nav = false; this.power = 0; this.circuit = !!R.vfr;
    Object.assign(ap, { apprArmed: false, locCaptured: false, gsCaptured: false, bankLimit: null, vsDn: null, athr: false, lat: 'HDG', hdgSel: 90 });
    Object.assign(ac.ctl, { speedbrake: 0, spoilersArmed: false }); ac.sys.autobrake = 'OFF';
    this.go('goAround', 'Go-around');
  }
  _goAround(dt) {
    const ac = this.ac, ap = this.ap, sp = ac.spec.speeds, jet = ac.type === 'a320', g = ap.geo();
    ac.ctl.throttle = Math.min(1, ac.ctl.throttle + 0.35 * dt);
    this.pitchT = Math.min(jet ? 12.5 : 7, this.pitchT + 2 * dt);
    ac.flyAttitude(this.pitchT, Math.max(-10, Math.min(10, (wrap180(90 - ac.hdg) - g.xtk * 0.05) * 1.4)), dt);
    if (this.pt > 1.5 && this.once('ga1')) ac.ctl.flapIndex = Math.min(ac.ctl.flapIndex, jet ? 3 : 2);
    if (ac.vs > 300 && this.once('ga2')) { this.say('Positive climb.', 'crew'); if (jet && !ac.fail.hydraulics) { ac.ctl.gearDown = false; this.say('Gear up.', 'crew'); } }
    if (ac.vs > 300 && ac.ra > 400 && this.pt > 8) {
      ap.engage(); ap.pitchT = this.pitchT; ap.vert = 'SPD'; ap.spdSel = jet ? Math.max(sp.v2 + 10, ac.approachKt) : sp.vy;
      this.go('climb', 'Missed approach');
    }
  }
  /** The captain decides: the destination cannot be used. */
  _divertTo(id, why) {
    const F = this.flight, ac = this.ac, ap = this.ap, jet = ac.type === 'a320';
    this.say(`We cannot land at ${SITES[F.dest].short}: ${why}. We have the fuel for ${SITES[id].short}, so we divert now.`);
    super.say(`${this.cs}, diverting to ${SITES[id].short}.`, 'radio');
    F.divert(id, ac); this._script2(); this.radio = this.radio.filter((x) => !['departure', 'info', 'control'].includes(x.id));
    for (const k of ['slow', 'f1', 'f2', 'arm', 'brief', 'nav']) delete this.called[k];
    if (this.s) this.s.divertWhy = why;
    this.leave = null; this.tries = 0; this.circuit = false; this.slow = 0; this.nav = true; ac.ctl.flapIndex = 0; ac.ctl.speedbrake = 0;
    ap.apprArmed = ap.locCaptured = ap.gsCaptured = false; ap.vsDn = null; ap.athr = false; ap.vert = 'SPD'; ap.spdSel = jet ? 250 : ac.spec.speeds.vy; this.power = jet ? 0.85 : 1;
    this.go('climb', `Diversion to ${SITES[id].short}`);
  }
  get place() { return SITES[frame.id]; }
  get cs() { return this.flight?.route.flightNo || this.ac.spec.callsign; }
  get windText() { return `wind ${String(Math.round(hdgToWorld(frame, this.wx.windDir) / 10) * 10 % 360 || 360).padStart(3, '0')} degrees, ${Math.round(this.wx.windKt)} knots`; }
  /** The texts of AIPilot say "Skyhaven", "runway 09" and local headings. Here they get the names of the active airport. */
  say(text, kind = 'pilot', card) {
    const A = AIRPORT, info = A.uncontrolled;
    if (this.called.jam || this.called.hyd) { text = text.split(/(?<=[.!?]) /).filter((x) => !/flaps (zero|[123]\b|10|20|full)|full flaps|spoilers (armed|open)|reverse/i.test(x)).join(' ').replace(/speed 135 knots/i, `speed ${Math.round(this.ac.approachKt)} knots`); card = undefined; if (!text) return; }
    if (!this.ac.radioOK && (kind === 'atc' || kind === 'radio')) return;
    const t = text.replace(/Skyhaven (Ground|Tower)/g, (_, s) => `${this.place.short} ${info ? 'Information' : s}`).replace(/runway 09/g, `runway ${A.runway.ends['09'].name}`)
      .replace(/([Hh]eading:? )(\d{3})/g, (_, w, h) => w + String(wrap360(+h + A.hdgOffset) || 360).padStart(3, '0')).replace('request taxi for circuits', `request taxi, visual flight to ${SITES[this.flight.dest].short}`);
    if (kind === 'radio' && /runway vacated/.test(t)) { const g = STATIONS[frame.id].ground; if (!info) super.say(`${this.cs}, contact ${g[0]} ${g[1]}.`, 'atc'); return super.say(`${g[0]}, ${t}`, kind, card); }
    super.say(info ? t.replace(/cleared for take-off/gi, 'take off at your discretion').replace(/cleared to land/gi, 'land at your discretion') : t, kind, card);
  }
  /** A320: flaps up while the speed increases (green dot, S and F speeds in small). */
  _clean() { const ac = this.ac, c = ac.ctl, k = this.ap.kt; if (c.flapIndex > 1 && k > 155) c.flapIndex = 1; else if (c.flapIndex === 1 && k > 185) { c.flapIndex = 0; this.say('Flaps zero.', 'crew'); } }
  _climb(dt) {
    const F = this.flight, R = F.route, ac = this.ac, ap = this.ap, jet = ac.type === 'a320';
    if (this.circuit && ac.ra > 500 && this.once('ga3')) ac.ctl.flapIndex = 0;
    if (this.phase !== 'climb' || this.circuit) return super._climb(dt);   // the circuit at the destination
    if (this.power) ac.ctl.throttle = Math.min(this.power, ac.ctl.throttle + 0.03 * dt);   // after a diversion: slowly, while the nose comes up
    if (jet) {
      if (ac.ra > 1500 && this.once('clb')) { ac.ctl.throttle = 0.85; ap.spdSel = 210; ac.sys.autobrake = 'OFF'; ac.ctl.spoilersArmed = false; this.say('1500 feet. Climb thrust. The nose goes down a little and we accelerate.'); }
      this._clean();
      if (ac.ctl.flapIndex === 0 && ap.kt > 200) ap.spdSel = Math.min(R.cruiseKt, ac.altFt > 10000 ? R.climbKt : 250);
      if (ac.altFt > 10000 && this.once('10k')) { ac.sys.lights.landing = false; this.say('Ten thousand feet. Landing lights OFF. Altimeter to standard, 1013. Now we can fly faster than 250 knots.'); }
    } else if (ac.ra > 300) this.once('clbc', 'After-take-off check: flaps up, engine instruments green, climbing at 74 knots.');
    if (ac.ra > (jet ? 1000 : 500)) { this.nav = true; this.once('nav', jet ? 'NAV mode. The autopilot follows the magenta line of our flight plan.' : `Now I turn on course: heading ${String(Math.round(F.data(ac).dtk)).padStart(3, '0')} to ${F.plan.next.mark || F.plan.next.id}. I note the time.`); }
    if (ac.altInd > R.cruiseFt - levelOffFt(ac.vs)) {
      ap.vert = 'ALT'; ap.altSel = R.cruiseFt; ap.athr = true; ap.spdSel = R.cruiseKt;
      this.say(jet ? `Level at ${R.cruiseFt} feet. ${F.goArounds ? 'We prepare the next approach.' : 'Cruise checklist. I compare the fuel with the plan.'}` : `Level at ${R.cruiseFt} feet. I set cruise power, trim, and check the mixture. At each landmark I compare the time with my plan.`);
      this.go('cruise', 'Cruise');
    }
    this._nav(); ap.update(dt);
  }
  _nav() { if (this.nav && !this.ap.locCaptured) this.ap.lat = 'NAV'; }
  _cruise(dt) {
    const F = this.flight, ac = this.ac, ap = this.ap, d = F.data(ac), jet = ac.type === 'a320';
    if (jet && ac.ctl.flapIndex) this._clean();
    if (F.plan.next.mark && d.distNm < 2) this.once('mk' + d.id, `Look down: ${F.plan.next.mark}. We are on track.`);
    if (d.todNm < 8 && jet && ac.fail.hydraulics) ap.spdSel = 230;   // no speed brake in the descent
    if (d.todNm < 8) this.once('brief', `Descent soon. I brief the landing at ${SITES[F.dest].short}: runway, weather, minimum altitude, and what we do if we cannot land.`);
    if (d.todNm < 0.3) { this.say(jet ? 'Top of descent. 3 degrees down is about 300 feet for each mile. Now I manage height and speed together.' : 'Now I descend slowly to circuit height, 500 feet per minute.'); this.go('descent', 'Descent'); }
    this._nav(); ap.update(dt);
  }
  _descent(dt) {
    const F = this.flight, ac = this.ac, ap = this.ap, d = F.data(ac), jet = ac.type === 'a320', left = d.toGoNm, vMin = ac.flapsDead ? ac.approachKt + 5 : 0;
    if (left < 30 && !F.diverted) { const m = minima(F.route, this.wx.report(F.dest)); if (!m.ok) return this._divertTo(F.route.alternate, `the weather is below our minimum, ${m.why}`); }
    this._nav(); ap.vert = 'ALT'; ap.vsDn = !jet ? 700 : ac.fail.hydraulics && ap.kt > 242 ? 900 : 2400; ap.altSel = F.descentAlt(ac);
    if (jet) {
      const L = F.path.first[0];   // nm to go at the first approach point
      if (d.pathFt < 11000 || ac.altFt < 11000) ap.spdSel = Math.min(250, F.route.cruiseKt);
      if (ac.altFt < 10000) ac.sys.lights.landing = true;
      if (ac.fail.hydraulics) { ap.spdSel = Math.min(ap.spdSel, 230); if (d.pathFt < 9500 && ap.kt < 245) ac.ctl.gearDown = true; }   // no speed brake: slow down early, and the gear is the brake
      if (left < L + 8 && this.once('slow')) { ap.spdSel = 210; this.say('We slow down early. A fast aircraft does not go down and slow down at the same time.'); this.slow = 210; }
      if (left < L + 3 && this.once('f1')) { this.slow = 190; ac.ctl.flapIndex = 1; this.say('Speed 190 knots, flaps 1.'); }
      if (this.slow) ap.spdSel = Math.max(this.slow, vMin);
      // a speed that does not come down in the descent: speed brake, as a real crew does
      // slowly out and in: the lever changes the lift too
      const sb = ac.ctl.throttle < 0.02 ? Math.max(0, Math.min(0.5, (ap.kt - ap.spdSel - 3) / 20)) : 0; ac.ctl.speedbrake += Math.max(-0.04 * dt, Math.min(0.04 * dt, sb - ac.ctl.speedbrake));
      if (F.plan.last && frame.id === F.dest) {
        if (this.once('arm')) { ap.armApproach('09'); this.say(`The ILS identifier is ${AIRPORT.runway.ends['09'].ilsId}: this is the correct airport and the correct runway. Approach mode armed.`); }
        if (d.leftM < 21000 && this.once('f2')) { this.slow = 180; ac.ctl.flapIndex = 2; }
        if (ap.locCaptured) { ac.ctl.speedbrake = 0; ap.spdSel = Math.max(160, vMin); this.nav = false; ap.vert = 'ALT'; ap.altSel = F.path.first[1]; this.say('Localizer captured.'); this.go('final', 'Final approach'); }
      }
    } else {
      if (left < F.path.first[0] + 1.5) ap.spdSel = 90;
      if (d.id === 'DWIND' && frame.id === F.dest) {
        this.nav = false; ap.lat = 'HDG'; ap.hdgSel = 0; ap.vert = 'ALT'; ap.altSel = ac.spec.profile.patternAltFt + AIRPORT.elevationFt; ap.vsDn = null; ap.spdSel = 90;
        this.stand = AIRPORT.stands.G1; this.say(`${this.cs}, crosswind runway 09, to land.`, 'radio'); this.go('crosswind', 'Crosswind leg');
      }
    }
    if (this.phase === 'descent' || this.phase === 'crosswind' || this.phase === 'final') ap.update(dt);
  }
  _rollout(dt) {
    const ac = this.ac; this.stand = AIRPORT.stands[ac.type === 'c172' ? 'G1' : 'R1'];
    if (ac.type === 'a320' && ac.fail.hydraulics) {   // no nose wheel steering: stop on the runway, a truck pulls the aircraft to the stand
      ac.ctl.throttle = 0; ac.ctl.brake = ac.gearWow[0] ? 1 : 0; ac.cmd.rudder = this._runwayRudder(); ac.cmd.aileron = 0; ac.cmd.elevator = Math.max(-0.05, ac.cmd.elevator - 0.25 * dt);
      if (ac.gs < 0.3) { ac.ctl.parkBrake = true; this.towed = true; this.say('We stop on the runway. Without hydraulics we cannot steer. A truck pulls us to the stand.'); this.go('shutdown', 'Shut-down on the runway'); }
      return;
    }
    super._rollout(dt);
  }
}
