// The session of a route flight in the browser: start, step, swap duties, the data for the screens, the end. No THREE, no DOM. main.js calls it from its "// route:" lines.
//
// ==== CONTRACT for the HUD and instrument coders. All of it is plain data on the session `s` (d.route === s.route), new in every frame. Not a route flight: s.flight is undefined ====
// s.route   = { next: 'TORVA', distNm, ete, eteNext (s to that point | null below 5 kt), dtk, xtkNm, toGoNm, todNm (nm to the top of descent, < 0 after it), pathFt, devFt,
//               flightNo: 'SKY 214' | null, to: 'Varnholt', toId, vfr, daily: bool, training: bool, clearedFt: ft | null (show a dash), planFt (cruise level of the plan), qnhReport: hPa,
//               accel: { rate, max, why },     why is '' at max 8. Buttons: s.setRate(1 | 2 | 4 | 8); comma and period do the same. The rate goes down by itself, never up
//               tod: 'ahead' | 'now' | 'past',
//               descent: null | { state, nm, ft, station },     the T/D card, from 6 nm before it. state: 'request' (ask `station`: Enter) | 'ready' (cleared to ft, wait for nm = 0) | 'now' (set ft, go down) | 'await' (no lower clearance)
//               radio: { state, name, freq, last, ask, toName, toFreq },     the radio card. state: 'idle' | 'handed' | 'wait' | 'readback' | 'noanswer' (they called again). ask: what Enter does now ('' = nothing). to...: the station to contact
//               divert: null | { why, alt: 'Skyhaven', altId: 'VSKH', distNm, landFuelKg, reserveKg, stay },     stay: the player pressed F8: the warning stays, the choice goes. s.divert() = F7, s.stay() = F8
//               shutdown: null | { step: 'brake' | 'engines' },     at the stand after the landing
//               onBlocks: null | { time: '14:32', lateMin, diverted, inTime (not more than 15 min late) } }     s.toResult() or Enter opens the result page; it opens by itself after 90 s
// s.watch   = null | { title (max 3 words), line (max 12 words) }     "Watch a pilot" only. The same two texts are in s.coach.title and s.coach.hint
// d.map     .route = [[x, z, id], ...] in the frame of the active airport: a new array only after a frame swap or a new plan;  .leg = index of the point that we fly to;  .tod = [x, z] | null
//           .site = { id: 'VSVH', name, short, rwy: '05', ils: 'IVHE' | null } = the airport of the active frame (the one that AIRPORT describes)
// d.qnh     = the pressure in the altimeter window (hPa), d.std = true: STD is selected (show STD, not 1013). d.ils = null at a runway without ILS. d.ap.lat = 'NAV' while it follows the plan
// Controls  s.setBaro(hPa) (left and right 1 hPa: s.setBaro(d.qnh + 1)), s.setStd(on = true) (off: the last QNH comes back): in every session.  s.setNav(): NAV back on after a turn of the heading knob
//           s.divert(): with a reason on the card it acts at once; without one it asks for a second press in 5 s.  Enter = s.atc.request(), or s.toResult() when the aircraft is on blocks and the radio has nothing to do
// Lists     checklists: s.cl.lists has more lists on a route (CLIMB, DESCENT; Cessna CRUISE, DESCENT)
// Records   after the flight: r.route = routeRecord(...) of career.js. s.daily = UTC date of the attempt | null
// ================================================================================================================
import { FT, NM, DEG } from './aircraft-data.js';
import { AIRPORT, onRunway } from './airport.js';
import { frame } from './terrain.js';
import { SITES } from './airports.js';
import { ROUTES } from './flightplan-data.js';
import { RouteFlight, RouteWeather, RoutePilot, rebaseThing } from './route-flight.js';
import { RouteATC, STATIONS } from './route-atc.js';
import { RouteRules, minima } from './route-rules.js';
import { standardFlight, dailyFlight, careerOf, startDaily, routeRecord } from './career.js';
import { fuelPlan, fuelState, punctual } from './fuelplan.js';
import { FlightPlan, accelLimit, rebase, rebaseVec, wrap180, wrap360 } from './nav.js';
import { TIMES, routeHint, routeFailure } from './scenarios.js';
import { buildWarnings } from './monitor.js';

const HOME = SITES.VSKH.frame, WET = 0.25;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const nightAt = (hour) => hour < 6 || hour >= 19;

// ---------------------------------------------------------------------------- start
/**
 * Before the aircraft is placed: the departure airport becomes active. Gives { flight, wx, daily }.
 * cfg: { route, extraFuelKg, daily, time } and for tests { dep, arr, fail, hour }. data: the saved game. The attempt of the day starts here when the dispatch page did not start it.
 */
export function openRoute(cfg, ac, data, onSwap) {
  let daily = null;
  if (cfg.daily && cfg.mode === 'route') {   // the date stays the same when midnight comes during the flight
    const today = new Date().toISOString().slice(0, 10), was = careerOf(data).daily[today];
    if (!was) startDaily(data, today);
    if (!was || was.completed === false) daily = today;   // flown already: an ordinary flight on this route
  }
  const f = daily ? dailyFlight(daily) : standardFlight(cfg.route), id = daily ? f.routeId : cfg.route, R = ROUTES[id], hour = cfg.hour ?? (cfg.time ? TIMES[cfg.time].hour : f.hour);
  const flight = new RouteFlight(id, { onSwap, fail: cfg.fail ?? f.fail }); flight.begin();
  const plan = fuelPlan(id, { night: nightAt(hour), extra: cfg.extraFuelKg || 0 });
  return { flight, daily, wx: new RouteWeather(R.from, R.to, { ...f.dep, ...cfg.dep }, { ...f.arr, ...cfg.arr }, { hour }), fuel: Math.min(plan.total, ac.spec.fuelCapKg) };
}
/** After the aircraft stands at its stand. rt = openRoute(). */
export function startRoute(s, rt) {
  const { flight: F } = rt, ac = s.ac; s.flight = F; s.daily = rt.daily; ac.fuelKg = rt.fuel; F.locate(ac);
  s.route = {}; s.accel = { rate: 1, max: 1, why: '' }; s.watch = null; s.fuel0 = ac.fuelKg; s.t0Block = null; s._wt = 0;
  s.hint = routeHint; F.onFail = (kind) => routeFailure(s, kind);
  s.setRate = (r) => { const { max, why } = s.accel; s.rate = Math.min(r, max); if (r > max) s.banner(`TIME ×${max} — ${why || 'Not faster now'}`, 'info', 2.5); };
  s.setNav = () => { if (!s.ap.on) return s.banner('Autopilot first', 'info', 2); if (!s.ap.locCaptured) { s.ap.lat = 'NAV'; s.ap.apprArmed = false; } };
  s.divert = () => divert(s); s.stay = () => { if (s.route.divert) s.stayed = s.route.divert.key; };
  s.toResult = () => { if (s.route.onBlocks) s.endRes ??= { ok: true }; };
  if (s.cfg.mode === 'watch') { s.ai = new RoutePilot(ac, s.wx, F, { s }); s.ap = s.ai.ap; }
  else s.ap.nav = () => F.heading(ac);
  s.atc = new RouteATC(s);
  if (!s.ai || s.cfg.grade) s.rules = new RouteRules(s, { night: nightAt(s.wx.hour) });
  routeData(s);   // the screens can read s.route from the first picture
}
/** Every session: the altimeter window. */
export function altimeter(s) {
  const ac = s.ac; s.std = false; let last = ac.baro;
  s.setBaro = (hPa) => { s.std = false; ac.baro = last = clamp(Math.round(hPa), 940, 1060); };
  s.setStd = (on = true) => { if (on && !s.std) last = ac.baro; s.std = on; ac.baro = on ? 1013 : last; };
}

// ---------------------------------------------------------------------------- step (after each physics step; h = simulated seconds)
/** Before everything that reads a position: the plan, the weather, the frame of the nearest airport. */
export function moveRoute(s) { if (!s.ac.crashed) s.flight.update(s.ac, s.wx); }
/** After the radio, the monitor and the rules. True = the rest of this picture is not simulated: the time goes slower from here. */
export function routeStep(s, h) {
  const F = s.flight, ac = s.ac, f = s.flags;
  if (ac.anyEngine) s.t0Block ??= s.t;
  if (s.rules && !f.landed) s.rules.down = false;   // a touchdown and off again: the next one counts
  if (f.flew !== s._up) { s._up = f.flew; if (f.flew) s.rangeNm = Math.max(s.rangeNm, F.route.vfr ? 10 : 20); }   // the map shows the next point after the take-off; key N changes it
  if (s.ai) { s.std = ac.altFt > 10000; commentary(s, h); }
  if (!s._warn || (s._wt -= h) <= 0) { s._wt = 0.2; s._warn = buildWarnings(s); decide(s); }
  // ---- on blocks
  const still = ac.onGround && ac.gs < 0.3 && f.landed && !s.aftermath && !s.endRes, r = s.route;
  r.shutdown = !still || onRunway(ac.x, ac.z) && !ac.fail.hydraulics || !ac.anyEngine && ac.ctl.parkBrake ? null : { step: ac.ctl.parkBrake ? 'engines' : 'brake' };
  if (!still || ac.anyEngine || !ac.ctl.parkBrake) { r.onBlocks = null; if (s.rules && !s.endRes) s.rules.blockEnd = null; }
  else if (!r.onBlocks) {
    const min = (s.t - (s.t0Block ?? s.t)) / 60, p = punctual(F.id, min), hr = s.wx.hour + s.t / 3600, two = (n) => String(Math.floor(n)).padStart(2, '0');
    r.onBlocks = { time: `${two(hr % 24)}:${two(hr * 60 % 60)}`, lateMin: p.late, diverted: !!F.diverted, inTime: p.onTime }; s.blocksT = s.t;
    if (s.rules) { s.rules.blockEnd = s.t; parked(s); }
  } else if (!s.ai && s.t - s.blocksT > 90 && !s.cabin.decision && !s.atc.queue.length) s.toResult();
  // ---- how fast the time may go
  const d = F.data(ac), ap = s.ap, P = F.plan, busy = s.ai ? s.ai.quiet > 15 : s.atc.mode !== 'idle' || !!s.atc.queue.length;
  const a = accelLimit({ ok: s.mode === 'route' || s.mode === 'watch', apOn: ap.on, nav: ap.lat === 'NAV', vert: ap.vert, altErr: ap.altSel - ac.altInd, vs: ac.vs, roll: ac.roll, warn: s._warn.masterWarn || s._warn.masterCaut || !!r.divert && !r.divert.stay, turbulence: s.wx.turbulence, atcBusy: busy,
    todNm: d.todNm, nextTurnS: P.last ? Infinity : (d.leftM - P.turnLead(ac.gs, F.route.vfr ? 18 : 25)) / Math.max(ac.gs, 1), gs: ac.gs });
  const slower = s.rate > a.max; if (slower) s.rate = a.max;
  s.accel.max = a.max; s.accel.why = a.why; s.accel.rate = s.rate;
  return slower;
}
/** The errors that only the end of a flight shows. */
function parked(s) {
  const ac = s.ac, broken = s.mayday || ac.fail.hydraulics || ac.damage.tyre || ac.damage.gear?.some(Boolean), st = AIRPORT.stands[ac.type === 'c172' ? 'G1' : 'R1'];
  if (onRunway(ac.x, ac.z)) { if (!broken) s.mon.add('rwyStop', 20, 'You stopped the engines on the runway. Nobody else can land.', { cooldown: 9999 }); }
  else if (ac.type === 'c172' ? ac.surface !== 'apron' : Math.hypot(ac.x - st.x, ac.z - st.z) > 25) { if (!broken) s.mon.add('wrongStand', 5, `You did not park at ${ac.type === 'c172' ? 'the general aviation parking' : 'stand Romeo 1'}.`, { cooldown: 9999 }); }
}
/** Enter on a route. True = it opened the result; else the radio gets the key. */
export function routeEnter(s) { if (!s.route.onBlocks || s.atc.queue.length || s.atc.prompt()) return false; s.toResult(); return true; }

// ---------------------------------------------------------------------------- the decision to divert
/** Five times a second: is there a reason not to go on to the destination? */
function decide(s) {
  const F = s.flight, ac = s.ac, R = F.route, r = s.route; r.divert = null;
  if (s.ai || ac.onGround || ac.ra < 1000 || F.diverted || F.data(ac).toGoNm > 45) return;
  const w = s.wx.report(F.dest), m = minima(R, w), here = SITES[F.dest], jet = R.type === 'a320', ft = (v) => Math.round(v).toLocaleString('en-US'); let key = '', why = '';
  if (!m.ok) {
    key = m.why; const low = Math.max(0, Math.round((w.cloudBaseFt - here.frame.msl / FT) / 100) * 100), vis = w.visibility >= 1000 ? `${+(w.visibility / 1000).toFixed(1)} km` : `${Math.round(w.visibility)} m`;
    why = /visib/.test(m.why) ? `${here.short} visibility is ${vis}. The ${jet ? 'ILS' : 'visual'} minimum is ${jet ? '550 m' : '5 km'}.` : `${here.short} cloud base is ${ft(low)} ft. The ${jet ? 'ILS' : 'visual'} minimum is ${jet ? '200' : '1,500'} ft.`;
  } else if (jet && ac.fail.hydraulics && w.rain > WET && s.wx.report(R.alternate).rain <= WET) { key = 'wet runway, weak brakes'; why = `The runway at ${here.short} is wet and your brakes are weak. ${SITES[R.alternate].short} is dry.`; }
  if (!key) return;
  key += F.goArounds;   // after a go-around the question comes again
  const way = F.way(R.alternate, ac), nm = new FlightPlan(way).totalNm, reserveKg = fuelPlan(F.id, { night: nightAt(s.wx.hour) }).reserve;
  r.divert = { key, reason: key.slice(0, -String(F.goArounds).length), why, alt: SITES[R.alternate].short, altId: R.alternate, distNm: nm, landFuelKg: fuelState(R.type, ac.fuelKg, nm, { reserve: reserveKg, alternate: 0 }, clamp((way.cruiseFt - ac.altFt) / way.cruiseFt, 0, 1)).land, reserveKg, stay: s.stayed === key };
}
function divert(s) {
  const F = s.flight, ac = s.ac, to = F.route.alternate; if (s.ai || ac.onGround || ac.crashed) return;
  if (F.diverted) return s.banner(`You divert to ${SITES[F.dest].short} already`, 'info', 3);
  if (!s.route.divert && !(s.t - s._f7 < 5)) { s._f7 = s.t; return s.banner(`DIVERT TO ${SITES[to].short.toUpperCase()}? — press F7 again`, 'caution', 5); }
  s.divertWhy = s.route.divert?.reason || ''; s.route.divert = null; F.divert(to, ac); s.atc.diverting();
  if (s.ap.on && !ac.onGround) Object.assign(s.ap, { lat: 'NAV', apprArmed: false, locCaptured: false, gsCaptured: false, ...(s.ap.vert === 'GS' && { vert: 'ALT', altSel: Math.round(ac.altInd / 100) * 100 }) });
  s.banner(`DIVERTING TO ${SITES[to].short.toUpperCase()}`, 'info', 4);
}

// ---------------------------------------------------------------------------- "I have control" in Watch: from here it is a training flight of the player
export function takeOver(s) {
  const ai = s.ai, ac = s.ac, ap = ai.ap; s.atc.join(ai); s.ai = null; s.watch = null; s.rate = 1;
  ap.disengage(); ac._loop.thetaT = ac.pitch; ac._loop.phiT = ac.roll;
  Object.assign(ap, { vsDn: null, vsUp: null, bankLimit: null, rudder: undefined, speed: null, athr: false, lat: 'HDG', hdgSel: Math.round(ac.hdg), vert: 'ALT', altSel: Math.round(ac.altInd / 100) * 100 });
  s.rules = Object.assign(new RouteRules(s, { night: nightAt(s.wx.hour) }), { fuel0: s.fuel0, blockStart: s.t0Block });
  s.mode = 'route'; Object.assign(s.coach, { name: 'INSTRUCTOR', step: '', title: '', hint: '', text: '' }); s.hints = true;
}

// ---------------------------------------------------------------------------- data for the screens, one time for each picture
export function routeData(s) {
  const F = s.flight, ac = s.ac, R = F.route, A = s.atc, r = s.route, d = F.data(ac), level = d.todNm > -3 && ac.altFt > R.cruiseFt - 300, late = d.todNm < 6 || F.diverted || F.goArounds;
  const cleared = s.ai ? s.ai.clearedFt ?? null : A.clearedFt, lower = R.vfr ? F.path.first[1] : cleared !== null && cleared < R.cruiseFt - 300 ? cleared : null;
  Object.assign(r, d, { next: d.id, flightNo: R.flightNo, to: SITES[F.dest].short, toId: F.dest, vfr: !!R.vfr, daily: !!s.daily, training: s.cfg.mode === 'watch', clearedFt: cleared, planFt: R.cruiseFt, accel: s.accel,
    qnhReport: Math.round(s.wx.report(late ? F.dest : R.from).qnh), tod: s.flags.landed ? 'past' : d.todNm > 0 ? 'ahead' : level && !ac.onGround ? 'now' : 'past' });
  r.descent = s.ai || ac.onGround || F.goArounds || r.tod === 'past' || d.todNm > 6 || ac.altFt < R.cruiseFt - 1500 ? null
    : { state: r.tod === 'now' ? (lower ? 'now' : 'await') : lower ? 'ready' : 'request', nm: Math.max(0, d.todNm), ft: lower, station: A.station.name };
  const st = A.station, x = A.step, state = s.ai ? 'idle' : A.queue.length ? 'wait' : ['handed', 'readback'].includes(A.mode) ? (A.asked ? 'noanswer' : A.mode) : A.mode;
  r.radio = { state, name: st.name, freq: st.freq, last: A.last?.text || '', ask: s.ai || state === 'wait' ? '' : A.prompt(), toName: A.mode === 'handed' ? x.st[0] : null, toFreq: A.mode === 'handed' ? x.st[1] : null };
  return r;
}
/** For panelData: the map and the altimeter. */
export function routePanel(s, d) {
  const F = s.flight, m = d.map, key = frame.id + F.swaps.length + F.goArounds + (F.diverted?.to || ''); d.route = s.route;
  if (s._map !== F.plan || s._mapKey !== key) {
    s._map = F.plan; s._mapKey = key; const e = AIRPORT.runway.ends['09'], S = SITES[frame.id]; m.route = F.local(); m.site = { id: S.id, name: S.name, short: S.short, rwy: e.name, ils: e.ilsId };
    s._tod = null; let left = F.path.tod * NM; const L = F.plan.legs;   // the point on the line with that way to go
    for (let k = L.length - 1; k >= 0; k--) if (left <= L[k].after + L[k].m) { const t = 1 - (left - L[k].after) / L[k].m, [a, b] = [m.route[k], m.route[k + 1]]; s._tod = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; break; }
  }
  m.leg = F.plan.i; m.tod = s.route.tod === 'ahead' ? s._tod : null;
}

// ---------------------------------------------------------------------------- "Watch a pilot": what the captain does now
const cap = (t) => t.charAt(0) + t.slice(1).toLowerCase();
/** The card of this moment: [title, line, now?]. now = it does not wait for the four seconds of the card before. */
function card(s) {
  const ai = s.ai, F = s.flight, R = F.route, ac = s.ac, c = ai.called, jet = ac.type === 'a320', rwy = SITES[F.dest].def?.runway.ends['09'].name || '09', p = F.plan.next, to = SITES[F.dest].short, ft = (v) => v.toLocaleString('en-US');
  const find = p.mark && F.data(ac).distNm < 2.5 && !F.diverted && !F.goArounds && [`Find ${cap(p.id)}`, `The ${/bridge/.test(p.mark) ? 'bridge' : 'town'} confirms we are on course.`];
  switch (ai.phase) {
    case 'preflight': return ['Start up', `We check the fuel before starting the engine${jet ? 's' : ''}.`];
    case 'taxiOut': case 'holdShort': return ['Taxi out', 'The yellow line leads to the holding point.'];
    case 'lineUp': case 'takeoffRoll': return ['Take off', 'I check our speed before raising the nose.'];
    case 'goAround': return ['Go around', 'We climb away and make a new plan.', true];
    case 'climb': case 'cruise':
      if (F.diverted) return ['Diverting', /visib/.test(s.divertWhy) ? `Visibility is too low, so we return to ${to}.` : `We cannot land there, so we return to ${to}.`, true];
      if (F.goArounds) return ['New approach', `We fly around for a second approach to runway ${rwy}.`];
      if (ai.phase === 'climb' && (jet ? F.plan.i < 2 : !ai.nav)) return ['Climb out', jet ? `We climb above the ridge before turning ${R.to === 'VSVH' ? 'south' : 'north'}.` : 'We climb straight ahead and watch for other aircraft.'];
      return find || ['On course', jet ? `The magenta line guides us to ${p.id}.` : 'We follow the landmarks and compare the time.'];
    case 'descent':
      if (jet && c.arm) return ['ILS armed', `We turn to intercept the localiser for runway ${rwy}.`];
      if (jet && c.slow) return ['Slow down', 'We slow early to leave room for the turn.'];
      return find || ['Start descent', jet ? `I set ${ft(ai.clearedFt < R.cruiseFt ? ai.clearedFt : 7000)} feet after the clearance.` : `We descend slowly to ${ft(F.path.first[1])} feet.`];
    case 'crosswind': case 'downwind': case 'base': return ['Left circuit', 'We keep the runway in sight on our left.'];
    case 'final': case 'flare': return ['Final approach', jet && AIRPORT.runway.ends['09'].ilsId ? 'I follow the glide slope to the runway.' : 'I aim at the runway numbers and hold the speed.'];
    case 'rollout': case 'taxiIn': return ['Taxi in', AIRPORT.uncontrolled ? 'We leave the runway and taxi to the parking area.' : `Ground directs us to ${jet ? 'stand Romeo 1' : 'the parking area'}.`];
    default: return ['Shut down', `The parking brake is set. ${jet ? 'Both engines can stop.' : 'The engine can stop.'}`];
  }
}
function commentary(s, h) {
  s._cardT = (s._cardT ?? 9) + h / s.rate; const [title, line, now] = card(s);
  if (s.watch?.title === title && s.watch.line === line || s._cardT < 4 && !now) return;   // at least four real seconds
  s._cardT = 0; s.watch = { title, line }; s.coach.title = title; s.coach.hint = line;
}

// ---------------------------------------------------------------------------- swap duties, multiplayer, texts, the end
/** main.js moves the camera and the scenery; everything of the session that has a position in the old frame is here. */
export function swapSession(s, a, b) {
  const turn = a.off - b.off; s.ap.hdgSel = wrap360(s.ap.hdgSel + turn);
  for (const t of s.traffic) { rebaseThing(t, a, b); if (t.path) t.path = t.path.map(([x, z]) => { const [u, , w] = rebase(a, b, x, 0, z); return [u, w]; }); }
}
/** Multiplayer: [x, y, z, qx, qy, qz, qw, vx, vy, vz] from the frame a to b. The server speaks the frame of Skyhaven. */
export function moveState(q, a, b) {
  if (a.id === b.id) return q;
  const [x, y, z] = rebase(a, b, q[0], q[1], q[2]), [vx, vz] = rebaseVec(a, b, q[7], q[9]), t = (b.off - a.off) * DEG / 2, c = Math.cos(t), n = Math.sin(t), [i, j, k, w] = q.slice(3, 7);
  return [x, y, z, c * i + n * k, c * j + n * w, c * k - n * i, c * w - n * j, vx, q[8], vz];
}
export const netOut = (q) => moveState(q, frame, HOME);
export const netIn = (q) => moveState(q, HOME, frame);

/** The unit that speaks to an aircraft on the ground here. */
export const towerName = () => STATIONS[frame.id].tower[0];
/** The words of the tower after an accident. Far from the airport nobody sees you. */
export const stopCall = (s) => (Math.hypot(s.ac.x, s.ac.z) > 9000 && s.flight ? `${s.atc.cs}, ${(s.flight.route.vfr ? STATIONS.info : STATIONS.control)[0]}, we lost you on the radar. The rescue service is on its way.` : `${s.atc.cs}, ${towerName()}, I see your aircraft stopped. The fire service is on its way.`);

/** The record of the flight, one time, before the frame goes back to Skyhaven. null: no result (it did not end at the stand), or the demonstration pilot flew it. report: the outcome report. */
export function closeRoute(s, report) {
  if (!s.rules || s.end) return null;
  s.end = s.rules.close(report.class === 'accident');
  return routeRecord({ end: s.end, daily: s.daily, training: s.cfg.mode === 'watch', reason: s.divertWhy || '', report });
}
/** Turns the view of a camera that stands still in the world: the change of a three.js yaw angle. */
export const swapYaw = (a, b) => wrap180(b.off - a.off) * DEG;
