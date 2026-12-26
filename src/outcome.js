// What the flight did to the people on board: souls, injuries, fire, evacuation, the investigation report and the pilot record.
// Pure data and maths. No THREE, no DOM: the same code runs in the browser and in Node (test/outcome.mjs).
//
// Sources: REALISM = .work/scout2/REALISM.md. "model" = our own value, chosen so that known accidents come out about right.
// "from memory" = a real rule or study that was not opened again: check it. Never show a "model" number to the player as a fact.
import { bookResult } from './career.js';   // flights-ui: the record of a route flight
import { KT, FT, AIRCRAFT } from './aircraft-data.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const logistic = (x, mid, width) => 1 / (1 + Math.exp((mid - x) / width));
const r0 = (v) => Math.round(v).toLocaleString('en-US');
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// ---------------------------------------------------------------------------- the rules, in one table
export const RULES = {
  // Peak vertical g at which half of the belted people get this injury, and how wide the change is.
  // FAR 25.562 (from memory) tests seats at 14 g: below that a belted person is mostly not badly hurt. Under 4 g: nobody (model).
  g: { none: 4, minor: [8, 0.9], serious: [15, 1.5], fatal: [19, 1.8] },
  brace: 0.8,            // a braced person takes this share of the load (model)
  loose: 1.8,            // a person without a belt; standing: 2.2 (model)
  braceBest: [8, 90],    // seconds from the brace call to the impact: time to get into position, not too early (model; brief says about 30 s to 1 min)
  // Vertical g in the air that throws loose people and carts about (REALISM 6, item 35; about 80 % of the badly hurt are crew)
  nz: [-0.5, 2],
  unbeltedOff: 0.2, unbeltedOn: 0.02,   // share of the passengers without a belt, sign OFF / ON (model)
  // Fire: through thin skin in about 60 s (REALISM 1.2); the cabin is deadly some 40 s later and gets worse every second (model, fits Manchester 1985 and Aeroflot 1492)
  skin: 60, cabin: 40, ramp: 0.0008, worst: 0.05,
  engineFire: 240,       // a fire that stays in the engine: much slower (model)
  // Evacuation: 180 people in 90 s with half of the exits (REALISM 2.2). Real ones are slower.
  door: 1.1, overwing: 0.65, real: 0.8, slide: 10,   // people per second for one door, for the overwing exits of one side; real / test; seconds until the slide is ready
  crewStarts: 60,        // no order and clear danger: the senior cabin crew starts after this time (REALISM 2.1, 1.3; seconds: model)
  slideHurt: [0.03, 0.002],   // minor, serious injury of each person on a slide (model; an NTSB study of 2000 found more, from memory)
};

const DMG = ['none', 'minor', 'substantial', 'destroyed'];
const CLASS = ['normal', 'occurrence', 'incident', 'serious incident', 'accident'];
// ICAO Annex 13 (from memory): damage to wing tips, engines, propellers, tyres and small dents does not make an accident.
const IMPACT_DAMAGE = (e) => ({
  'hard-landing': e.severity > 0.47 ? 2 : 1, 'tail-strike': 2, 'wing-strike': e.severity > 0.5 ? 3 : 1, 'pod-strike': e.severity > 0.5 ? 2 : 1, 'nose-gear': e.severity >= 0.6 ? 2 : 1, 'gear-collapse': 2,
  belly: 2, 'tyre-burst': 1, 'brake-fire': 1, overrun: 0, 'veer-off': 0, 'taxi-contact': 1, collision: 3, ditching: e.severity > 0.9 ? 3 : 2, 'high-energy': 3,
}[e.kind] ?? 1);

// Monitor items that an investigator would call a serious incident or an incident. The rest are occurrences.
const SERIOUS = new Set(['incap', 'incursion', 'noTakeoffClr', 'offRw', 'terrain', 'stall', 'gearup', 'short', 'tcasWrong', 'redLight', 'msa', 'ban', 'reserve', 'wrongAirport', 'wrongRunway']);
const INCIDENT = new Set(['noLandClr', 'excursion', 'overspeed', 'g', 'gpws', 'stallWarn', 'vfe', 'vle', 'cabinTO', 'cabinLdg', 'evacNeedless', 'evacEng', 'low', 'dmg_flaps', 'dmg_scrape', 'tcasLate', 'dryTank', 'smokeCall', 'nordo', 'levelBust', 'offRoute', 'fuelMayday']);

const TITLES = {
  'hard-landing': 'Hard landing', 'tail-strike': 'Tail strike', 'wing-strike': 'Wing strike', 'pod-strike': 'Engine pod strike', 'nose-gear': 'Landing on the nose', 'gear-collapse': 'Landing gear collapse',
  belly: 'Landing with the gear up', 'tyre-burst': 'Burst tyres', 'brake-fire': 'Brake fire', overrun: 'Runway overrun', 'veer-off': 'Runway excursion', 'taxi-contact': 'Ground contact during taxi', collision: 'Collision on the ground', ditching: 'Landing on water', 'high-energy': 'Impact with the ground',
};
const RANK = ['tyre-burst', 'brake-fire', 'pod-strike', 'hard-landing', 'veer-off', 'overrun', 'wing-strike', 'tail-strike', 'nose-gear', 'taxi-contact', 'belly', 'gear-collapse', 'ditching', 'collision', 'high-energy'];

const TRAINED = {
  'brake-fire': ['After a rejected take-off at high speed the brakes are very hot. Stop, tell the tower, and ask for the fire service.', 'Do not set the parking brake on hot brakes if the aircraft can stand still without it. Keep people away from the wheels.', 'A wheel fire that grows: evacuate on the other side.'],
  'hard-landing': ['Go around when the approach is not stable. A go-around is a normal manoeuvre.', 'After a hard landing, write it in the technical log. Engineers inspect the gear before the next flight.'],
  'tail-strike': ['Raise the nose slowly, about 3 degrees each second, and stop at the target pitch.', 'After a tail strike: tell the cabin and the tower, return and land. The structure needs an inspection.'],
  'wing-strike': ['In a crosswind, keep the bank small near the ground. Go around if the wing goes down.', 'Stop, check for fuel and smoke, and ask for an inspection before you taxi.'],
  'pod-strike': ['Keep the wings level at touchdown.', 'Stop and ask for an inspection. Do not take off again.'],
  'nose-gear': ['Land on the main wheels, hold the nose up, and lower it before the elevator loses its power.', 'After the stop: engines OFF. If there is no fire and no smoke, people can stay on board or use stairs.'],
  'gear-collapse': ['Go around from a bounce or a high sink rate. Do not try to save the landing.', 'After the stop: parking brake, engine masters OFF, fire push-buttons, then order the evacuation on the side without fire.'],
  belly: ['Use the landing checklist: gear down, three greens, before 1,000 feet.', 'If the gear is broken: prepare the cabin, call brace, touch down softly with the wings level, engines OFF, evacuate.'],
  'tyre-burst': ['Check that the parking brake is OFF before landing.', 'Keep straight, brake softly, stop, and ask for the fire service.'],
  overrun: ['Touch down in the first 900 m, at the right speed. If not, go around.', 'Use maximum brakes and reverse until the stop.', 'After the stop: look for fire and smoke. Evacuate only if there is danger. If not: "Remain seated".'],
  'veer-off': ['Keep the centreline with the rudder from touchdown to taxi speed.', 'After the stop: look for fire and smoke, then decide: evacuate or remain seated.'],
  'taxi-contact': ['Taxi at walking speed near other aircraft. If you are not sure about the wing tip: stop.', 'After a contact: stop, engines OFF, tell Ground, keep the passengers seated.'],
  collision: ['Hold short until you have a clearance. Look at the runway and the approach before you enter.', 'After a collision with fire: stop, engines OFF, evacuate on the safe side.'],
  ditching: ['Gear UP, flaps out, about 11 degrees nose up, wings level, lowest possible sink rate.', 'Call "Brace for impact". After the stop: engines OFF and evacuate by the front doors and the wings. The rear doors stay closed.', 'Fill the life vest only when you leave the aircraft.'],
  'high-energy': ['Follow a ground proximity warning at once: full power, nose up, wings level.', 'Go around early. Keep flying speed near the ground: a stall there cannot be recovered.'],
  turbulence: ['Seat-belt sign ON before the rough air, and "Cabin crew, please be seated".', 'Ask the cabin about injured people. Plan a medical diversion if somebody is badly hurt.'],
  evacuation: ['Stop, parking brake, look for fire and smoke, ask the cabin.', 'No fire, no smoke, no damage: "Cabin crew and passengers, remain seated". Slides hurt people.'],
  fire: ['Stop, parking brake, engine master OFF, FIRE push-button, AGENT.', 'If the fire does not go out: evacuate on the other side.'],
  hypoxia: ['Oxygen masks ON first. Then start the emergency descent to 10,000 feet.', 'At 35,000 feet you can think clearly for only 15 to 30 seconds after a rapid loss of pressure.'],
  structure: ['Stay below the red speed line and pull gently. In a dive: power idle, wings level, then raise the nose slowly.'],
  incursion: ['Stop before the hold-short line. Enter a runway only with a clearance.'],
  general: ['Say what you see, fix it at once, or go around.'],
};

function rng(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/**
 * One flight. pax: number of passengers (A320 default 150; free flight 96..150; C172 0..3). crew: { pilots, cabinCrew } to change the crew.
 * feed(dt, q) every step. q = { t, ac, events, seatBelt, cabinSecure, braceCalled, evac: { ordered, t }, cabinStatus, wx } and, when they exist:
 *   items (monitor items), unstable (text or null), mayday, pan, remainSeated, clear (atc clearances), cabinWork ('takeoff' | 'landing' | 'seated' | null).
 *   route: RouteRules.result (route flights): the report gives it back as report.route.
 *   cabinStatus: { out: people outside, done: bool } from the cabin view. Then our own evacuation clock is not used.
 */
export function createOutcome({ type = 'a320', mode = 'free', pax, crew, seed = 1 } = {}) {
  const rnd = rng(seed), jet = type === 'a320', spec = AIRCRAFT[type], G = RULES.g;
  const pilots = crew?.pilots ?? (jet ? 2 : mode === 'lesson' || mode === 'emergency' || mode === 'watch' ? 2 : 1);   // C172: with the instructor in lessons, alone in the checkride and in free flight
  const cabinCrew = crew?.cabinCrew ?? (jet ? 4 : 0);
  const passengers = Math.round(pax ?? (jet ? (['free', 'multi', 'route'].includes(mode) ? 96 + rnd() * 54 : 150) : ['free', 'multi', 'route'].includes(mode) ? Math.floor(rnd() * 4) : 0));
  const souls = { pilots, cabinCrew, passengers, total: pilots + cabinCrew + passengers };

  // hurt: 0 no, 1 minor, 2 serious, 3 fatal
  const people = [];
  const put = (n, role, zone) => { for (let i = 0; i < n; i++) people.push({ role, zone: typeof zone === 'function' ? zone(i) : zone, hurt: 0, out: false, loose: rnd() }); };
  put(pilots, 'pilot', 'front'); put(cabinCrew, 'crew', (i) => (i < cabinCrew / 2 ? 'front' : 'rear')); put(passengers, 'pax', (i) => (!jet ? 'front' : ['front', 'mid', 'rear'][Math.floor(i * 3 / Math.max(1, passengers))]));

  const timeline = [], notes = {}, hist = [], impacts = [], seen = {}, warnT = {};
  const evac = { needed: false, ordered: false, t: null, seconds: 0, done: false };
  const state = { phase: 'ground', unbelted: jet ? RULES.unbeltedOff : 0, crewStanding: jet, injuries: { minor: 0, serious: 0, fatal: 0 }, damage: 'none', fire: false, evac, class: 'normal' };
  let dmg = 0, t = 0, clock0 = 12, last = null, first = true, beltT = 0, ep = null, flew = false, air0 = false, gs0 = 0, ax = 0, td = null, lost = null;
  let stop = null, fireT = null, fireKind = null, evacStart = null, queue = null, flow = 0, evacBy = null, engRun = false, arrivalT = 150, projected = false, sync = 0, crashReason = '', tAcc = null, turb = null, failures = [], slideFrom = null, tilt = false;

  const o = { souls, state, feed, report, get arrivalT() { return arrivalT; }, get people() { return people; } };
  const stamp = (at) => { const s = Math.floor(clock0 * 3600 + at) % 86400, p = (n) => String(n).padStart(2, '0'); return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`; };
  const log = (text, at = t) => { if (timeline.at(-1)?.text !== text) timeline.push({ t: at, clock: stamp(at), text }); };
  const hurt = (p, lvl) => { if (lvl > p.hurt) { p.hurt = lvl; return true; } return false; };
  const count = () => { const c = [0, 0, 0, 0]; for (const p of people) c[p.hurt]++; Object.assign(state.injuries, { minor: c[1], serious: c[2], fatal: c[3] }); state.alive = people.length - c[3]; };   // alive: the most people that can still leave the cabin
  const alive = () => people.filter((p) => p.hurt < 3);
  const damage = (n) => { if (n > dmg) { dmg = n; state.damage = DMG[n]; } };
  const isLoose = (p) => (p.role === 'crew' ? state.crewStanding : p.role === 'pax' && p.loose < state.unbelted);

  // ------------------------------------------------------------ injuries of an impact
  function brace() {
    const b = last?.braceCalled; if (b == null) return 0;
    const lead = t - b, [a, z] = RULES.braceBest;
    return lead >= a && lead <= z ? 1 : lead > 2 && lead < 300 ? 0.5 : 0;
  }
  function hit(e, ac) {
    const br = brace(), braced = 1 - (1 - RULES.brace) * br, v = Math.max(0, e.vsFpm) * FT / 60, tail = e.kind === 'tail-strike';
    if (!e.survivable) { for (const p of people) hurt(p, 3); count(); return; }
    if (e.kind === 'ditching') {
      // US Airways 1549: 3.8 m/s, 100 of 155 hurt, 5 badly, most at the rear (REALISM 3). The certification value is 1.07 m/s.
      const k = clamp((v - 1.2) / 2.6, 0, 2), bad = e.severity > 0.9;
      for (const p of people) {
        const z = p.zone === 'rear' ? 2.2 : 0.5, no = isLoose(p) ? 3 : 1, nb = 1 + 0.6 * (1 - br);
        const x = rnd();
        if (x < (bad ? 0.2 * nb : 0.004 * Math.max(0, k - 1.1)) * no) hurt(p, 3);
        else if (x < (bad ? 0.5 : 0.03 * k * k * z) * nb * no) hurt(p, 2);
        else if (x < (bad ? 0.95 : 0.55 * k * (p.zone === 'rear' ? 1.3 : 0.8)) * nb * no) hurt(p, 1);
      }
      count(); return;
    }
    if (['overrun', 'veer-off', 'tyre-burst', 'taxi-contact', 'brake-fire'].includes(e.kind)) {
      for (const p of people) if (isLoose(p) && rnd() < (0.15 + e.severity * 0.4) * (p.role === 'crew' ? 1 : 0.2)) hurt(p, rnd() < 0.1 ? 2 : 1);   // only people who stand or have no belt
      count(); return;
    }
    // a scrape of a tip or a pod gives a sharp peak in the structure that the cabin does not feel (model): limited by the severity
    const broken = e.kind === 'high-energy' ? 5 : 0, nose = ac.pitch < -4 || e.parts.includes('noseGear');
    for (const p of people) {
      const z = p.zone === 'rear' ? (nose ? 1 : 1.15) : p.zone === 'front' ? (nose ? 1.25 : 1) : 0.95;
      const g = (Math.min(e.g, e.severity < 0.5 ? 1 + 9 * e.severity : 99) + broken) * z * (tail && p.zone !== 'rear' ? 0.8 : 1) * (p.role === 'pax' ? braced : 1) * (isLoose(p) ? (p.role === 'crew' ? 2.2 : RULES.loose) : 1);
      if (g < G.none) continue;
      const x = rnd();
      hurt(p, x < logistic(g, ...G.fatal) ? 3 : x < logistic(g, ...G.serious) ? 2 : x < logistic(g, ...G.minor) ? 1 : 0);
    }
    count();
  }

  // ------------------------------------------------------------ loads in the air and during hard braking
  function loads(dt, ac) {
    if (!jet || ac.crashed) return;   // C172: everybody wears belts
    const [lo, hi] = RULES.nz, out = !ac.onGround && ac.airTime > 2 ? Math.max(lo - ac.nz, ac.nz - hi) : -1;
    if (out > 0) { ep ??= { d: 0, nz: 1, t }; if (out > ep.d) { ep.d = out; ep.nz = ac.nz; } }
    if (ep && (out <= 0 || t - ep.t > 1.5)) {
      const e = ep; ep = null; const before = { ...state.injuries };
      const loose = people.filter(isLoose);
      for (const p of loose) {
        const [m, s] = p.role === 'crew' ? [0.35 + 0.6 * e.d, 0.12 + 0.35 * e.d] : [0.03 + 0.15 * e.d, 0.003 + 0.02 * e.d], x = rnd();
        hurt(p, x < s ? 2 : x < s + m ? 1 : 0);
      }
      count();
      const n = state.injuries.minor + state.injuries.serious - before.minor - before.serious;
      if (!turb || Math.abs(e.nz - 1) > Math.abs(turb.nz - 1)) turb = { nz: e.nz, t: e.t, sign: !!last.seatBelt, hurt: (turb?.hurt || 0) + n }; else turb.hurt += n;
      log(`Vertical load ${e.nz.toFixed(1)} g, seat-belt sign ${last.seatBelt ? 'ON' : 'OFF'}${n ? `: ${plural(n, 'person', 'people')} hurt` : ''}`);
    }
    // hard braking or rotation while people stand
    ax += ((ac.gs - gs0) / Math.max(dt, 1e-3) - ax) * Math.min(1, dt * 3);
    if (ac.onGround && ac.gs > 5 && ax < -3.5 && !seen.brake) { seen.brake = 1; let n = 0; for (const p of people) if (isLoose(p) && rnd() < (p.role === 'crew' ? 0.2 : 0.02)) { hurt(p, rnd() < 0.1 ? 2 : 1); n++; } if (n) { count(); log(`Hard braking with people not seated: ${n} hurt`); } }
    if (air0 && !ac.onGround && !seen.rot && !flew) { seen.rot = 1; let n = 0; for (const p of people) if (p.role === 'crew' && state.crewStanding && rnd() < 0.3) { hurt(p, rnd() < 0.1 ? 2 : 1); n++; } if (n) { count(); log(`Take-off with the cabin crew not seated: ${n} hurt`); } }
  }

  // ------------------------------------------------------------ fire, water and evacuation after the stop
  const fireNow = (ac) => (ac.wreck?.fire ? ac.wreck.fire.kind : ac.engines.some((e) => e.fire) ? 'engine' : null);
  function after(dt, ac, q) {
    const w = ac.wreck, onG = ac.onGround || ac.ditched, fk = w && !w.survivable ? null : fireNow(ac), water = !!ac.ditched;
    state.fire = !!fk || (!!w && !w.survivable && !!w.fire);
    if (fk && !fireT) { fireT = t; fireKind = fk; if (onG) log(`Fire, ${w?.fire ? { left: 'left wing', right: 'right wing', nose: 'nose', both: 'both wings', all: 'whole aircraft' }[w.fire.where] : `engine ${ac.engines.findIndex((e) => e.fire) + 1}`}`); }
    if (fk) fireKind = fk;
    if (!onG || (w && !w.survivable)) return;
    const abnormal = !!w || !!fireT || q.evac?.ordered;
    if (stop === null) {
      if (ac.gs > 0.6 || !abnormal || (!w && !fk && !q.evac?.ordered)) return;
      stop = t; const far = Math.abs(ac.x) > 3500 || Math.abs(ac.z) > 1500 || water;
      arrivalT = far ? 600 : 120 + Math.round(rnd() * 60);   // fire service: 2 min target, 3 min limit (REALISM 1.3). Away from the airport: 10 min (model)
      if (w) log('The aircraft stopped');
      tilt = Math.abs(ac.roll) > 5 || Math.abs(ac.pitch) > 5;
    }
    const danger = (fk && fk !== 'brake') || water || (w && w.kind === 'high-energy') || q.smoke > 0.12;
    evac.needed = evac.needed || !!danger;
    // ---- who starts it
    if (evacStart === null) {
      const wait = !jet ? 8 : water ? 25 : RULES.crewStarts + (q.remainSeated ? 45 : 0);
      if (q.evac?.ordered) { evac.ordered = true; evac.t = Math.max(0, (q.evac.t ?? t) - stop); evacStart = t; evacBy = 'captain'; log(`Evacuation ordered after ${Math.round(evac.t)} s`); }
      else if (evac.needed && danger && t - stop > wait) { evacStart = t; evacBy = 'crew'; log(jet ? `No order from the cockpit. The cabin crew started the evacuation after ${Math.round(t - stop)} s` : 'The people on board got out by themselves'); }
      if (evacStart !== null) queue = alive().sort((a, b) => (a.role === 'pax' ? 0 : a.role === 'crew' ? 1 : 2) - (b.role === 'pax' ? 0 : b.role === 'crew' ? 1 : 2) || (a.hurt === 2 ? 1 : 0) - (b.hurt === 2 ? 1 : 0) || a.loose - b.loose);
    }
    // ---- people leave
    if (evacStart !== null && !evac.done) {
      const run = ac.engines.map((e) => e.running && e.n > 0.02), where = w?.fire?.where ?? (ac.engines[0].fire ? 'left' : ac.engines[1]?.fire ? 'right' : null);
      if (run.some(Boolean)) engRun = true;
      let rate = 0; const S = ['left', 'right'];
      if (!jet) rate = 0.3;
      else for (let i = 0; i < 2; i++) {
        const burn = fk && (where === S[i] || where === 'both' || where === 'all');
        rate += RULES.door * (burn && where === S[i] ? 0 : burn ? 0.85 : 1);                 // front door
        if (!burn && !water) rate += RULES.door * (run[i] ? 0.3 : 1);                       // rear door: closed in the water (REALISM 3.4)
        if (!burn) rate += RULES.overwing * (run[i] ? 0 : 1);                               // over the wing
      }
      rate = Math.min(rate, 2 * (2 * RULES.door + RULES.overwing) * 0.75) * RULES.real * (tilt ? 0.9 : 1) * (water ? 0.6 : 1);   // the aisle is the limit when all exits are open (model)
      const st = q.cabinStatus;
      if (t - evacStart > (jet ? RULES.slide : 3)) flow += rate * dt;
      const target = st?.out != null ? Math.max(0, st.out - people.filter((p) => p.out).length) : flow;
      for (let n = Math.floor(target); n > 0 && queue.length; n--) {
        const p = queue.shift(); if (st?.out == null) flow -= 1;
        if (p.hurt === 3) { n++; if (st?.out == null) flow += 1; continue; }
        p.out = true;
        if (jet) { const k = (tilt ? 1.6 : 1) * (water ? 0.4 : 1), x = rnd(); if (x < RULES.slideHurt[1] * k + (run.some(Boolean) ? 0.03 : 0)) hurt(p, 2); else if (x < (RULES.slideHurt[0] + RULES.slideHurt[1]) * k + (run.some(Boolean) ? 0.08 : 0)) hurt(p, 1); }
      }
      evac.seconds = Math.round(t - evacStart);
      if (!queue.some((p) => p.hurt < 3 && !p.out) || st?.done) { evac.done = true; log(`Evacuation complete after ${evac.seconds} s`); }
    }
    // ---- those who are still inside
    const inside = people.filter((p) => !p.out && p.hurt < 3);
    if (inside.length && (fk || water)) {
      const big = fk && fk !== 'engine' && fk !== 'brake', from = water ? (w.severity > 0.9 || !jet || ac.crashed ? 90 : 900) : big ? RULES.skin + RULES.cabin : RULES.engineFire + RULES.cabin;
      const tau = t - stop - from, foam = Math.max(0, 1 - Math.max(0, t - stop - arrivalT - 30) / 60);   // the fire service has the fire down 90 % in about 1 min (REALISM 1.5)
      if (tau > 0) {
        if (!seen.burn) { seen.burn = 1; log(water ? `Water filled the cabin with ${plural(inside.length, 'person', 'people')} still inside` : `Smoke and fire inside the cabin with ${plural(inside.length, 'person', 'people')} still inside`); }
        const h = Math.min(RULES.worst, RULES.ramp * tau) * (water ? 1 : foam) * dt;
        for (const p of inside) { const x = rnd(); if (x < h) hurt(p, 3); else if (x < 1.6 * h) hurt(p, 2); else if (x < 4 * h) hurt(p, 1); }
      }
    }
    sync += dt; if (sync > 0.25 || evac.done) { sync = 0; count(); }
  }

  // ------------------------------------------------------------ one step
  function feed(dt, q) {
    const ac = q.ac; t = q.t; last = q; clock0 = q.wx?.hour ?? clock0;
    const inAir = !ac.onGround && !ac.ditched;
    if (first) {
      first = false; o.start = t; gs0 = ac.gs; flew = inAir; air0 = false;
      if (jet) { state.unbelted = q.seatBelt ? RULES.unbeltedOn : RULES.unbeltedOff; state.crewStanding = !(q.cabinSecure || (q.seatBelt && inAir)); beltT = q.seatBelt ? 60 : 0; }
      Object.assign(seen, { gear: ac.ctl.gearDown, flap: ac.ctl.flapIndex, belt: q.seatBelt, brakeSet: ac.ctl.parkBrake });
    }
    // ---- belts and cabin crew
    if (jet) {
      const target = q.seatBelt ? RULES.unbeltedOn : RULES.unbeltedOff;
      state.unbelted += (target - state.unbelted) * Math.min(1, dt / (q.seatBelt ? 10 : 60));
      beltT = q.seatBelt ? beltT + dt : 0;
      state.crewStanding = !(q.cabinSecure || (inAir && beltT > 30));   // the crew puts the carts away and sits down in about 30 s (model)
    }
    loads(dt, ac); gs0 = ac.gs;
    if (inAir && ac.airTime > 3 && !flew) { flew = true; log(`Take-off, ${Math.round(ac.ias)} kt`); }
    air0 = ac.onGround;
    // ---- state changes for the timeline
    if (!ac.crashed) {
      if (ac.spec.gear.retractable && ac.ctl.gearDown !== seen.gear) { seen.gear = ac.ctl.gearDown; log(`Gear lever ${seen.gear ? 'down' : 'up'}`); }
      if (ac.ctl.flapIndex !== seen.flap) { seen.flap = ac.ctl.flapIndex; if (jet || inAir) log(`Flaps ${spec.flaps[seen.flap].label}`); }
      if (jet && !!q.seatBelt !== !!seen.belt) { seen.belt = q.seatBelt; log(`Seat-belt sign ${q.seatBelt ? 'ON' : 'OFF'}`); }
      if (jet && !!q.cabinSecure !== !!seen.secure) { seen.secure = q.cabinSecure; if (seen.secure && t > o.start + 1) log('Cabin crew reported "Cabin secure"'); }
      ac.engines.forEach((e, i) => { const n = jet ? `Engine ${i + 1}` : 'Engine'; if (e.failed && !seen['f' + i]) { seen['f' + i] = 1; failures.push(n.toLowerCase() + ' failure'); log(n + ' failed'); } if (e.fire && !seen['b' + i]) { seen['b' + i] = 1; failures.push(n.toLowerCase() + ' fire'); log(n + ' fire warning'); } if (e.extinguished && !e.fire && seen['b' + i] && !seen['x' + i]) { seen['x' + i] = 1; log(n + ' fire out'); } });
      for (const [k, text] of [['hydraulics', 'hydraulic failure'], ['flapsJam', 'flaps jammed'], ['gearStuck', 'landing gear fault'], ['pitotBlocked', 'blocked airspeed sensor'], ['alternator', 'electrical generator failure'], ['magneto', 'magneto failure'], ['static', 'blocked static port'], ['gyro', 'gyro failure'], ['door', 'door open'], ['radio', 'radio failure']]) if (ac.fail[k] && !seen[k]) { seen[k] = 1; failures.push(text); log(cap(text)); }
      if (ac.fuelKg <= 0 && !seen.fuel) { seen.fuel = 1; log('Fuel tanks empty'); }
      if (q.mayday && !seen.mayday) { seen.mayday = 1; log('MAYDAY call'); }
      if (q.pan && !seen.pan) { seen.pan = 1; log('PAN PAN call'); }
      if (q.depress && !seen.depress) { seen.depress = 1; failures.push('loss of cabin pressure'); log('Loss of cabin pressure'); }
      if (q.incap && !seen.incap) { seen.incap = q.incap; log('Both pilots lost consciousness'); }
    }
    if (q.braceCalled != null && seen.brace !== q.braceCalled) { seen.brace = q.braceCalled; log('"Brace for impact"'); }
    if (q.remainSeated && !seen.remain) { seen.remain = 1; notes.remainT = t; log('"Cabin crew and passengers, remain seated"'); }
    if (ac.stalled) notes.stallT = t;
    if (ac.stalled && !seen.stall) { seen.stall = 1; notes.stallFt = ac.ra; }
    if (!ac.stalled && t - (notes.stallT ?? -99) > 15) seen.stall = 0;
    if (inAir && (!hist.length || t - hist.at(-1).t >= 1)) { hist.push({ t, ra: ac.ra, vs: ac.vs, ias: ac.ias, pitch: ac.pitch, roll: ac.roll }); if (hist.length > 90) hist.shift(); }
    if (inAir && !ac.crashed && ac.airTime > 5) for (const h of [1000, 200]) { const p = hist.at(-2); if (p && p.ra > h && ac.ra <= h && !(t - notes['h' + h] < 40)) { notes['h' + h] = t; if (-ac.vs > (jet ? 1100 : 900)) log(`Sink rate ${r0(-ac.vs)} fpm at ${h} ft`); else if (h === 200) log(`200 ft, ${Math.round(ac.ias)} kt, sink rate ${r0(-ac.vs)} fpm`); } }
    if (q.unstable) notes.unstable = q.unstable; else if (inAir && ac.vs > 300) notes.unstable = null;
    // ---- events of this step
    for (const e of q.events || []) {
      if (e.type === 'touchdown') { if (!td || t - td.t > 7) { td = { ...e, t, wasAir: flew }; if (flew) log(`Touchdown ${(e.fpm / 60).toFixed(1)} ft/s, ${Math.round(e.kt)} kt${e.belly ? ', gear up' : ''}`); } }
      else if (e.type === 'impact') { impacts.push({ ...e, t, pitch: ac.pitch, roll: ac.roll }); slideFrom ??= t; damage(IMPACT_DAMAGE(e)); if (e.fire && e.fire.kind !== 'brake') damage(3); hit(e, ac); log(say(e)); if (e.severity >= 0.5 || !e.survivable) tAcc ??= t; }
      else if (e.type === 'crash') { crashReason = e.reason; tAcc ??= t; notes.airborneCrash = !!(ac.wreck && !ac.wreck.survivable && !ac.dead && inAir); if (notes.airborneCrash || (ac.dead && !impacts.length)) { lost = e.reason; for (const p of people) hurt(p, 3); damage(3); count(); log(e.reason); } }
      else if (e.type === 'damage' && e.what === 'flaps') { damage(1); log('Flaps damaged by overspeed'); }
    }
    // ---- monitor items. Two main wheels that touch in the same moment give two touchdown events, and the examiner calls that a bounce: it is not one, so it is not in the report
    if (q.items) for (let n = seen.items || 0; n < q.items.length; n++) { const i = q.items[n]; seen.items = n + 1; if (falseBounce(i)) continue; warnT[i.key] = i.t; if (!/^(dmg_|firm|centre)/.test(i.key)) log(i.text.replace(/\s*$/, ''), i.t); }
    if (ac.wreck?.fire) damage(3);
    after(dt, ac, q);
    state.phase = !ac.crashed && !stop ? (ac.onGround ? (td && flew ? 'landing' : ac.gs > 20 && !flew ? 'takeoff' : 'ground') : ac.vs > 300 ? 'climb' : ac.vs < -300 ? 'descent' : 'cruise') : evacStart !== null ? 'evacuation' : stop !== null ? 'stopped' : ac.dead ? 'ended' : 'sliding';
    state.class = classify(q);
  }

  const say = (e) => {
    const sideOf = (ps) => ps.map((p) => ({ noseGear: 'nose gear', leftGear: 'left main gear', rightGear: 'right main gear', leftWing: 'left wing', rightWing: 'right wing', leftEngine: 'left engine', rightEngine: 'right engine', tail: 'tail', fuselage: 'body' }[p] || p)).join(', ');
    switch (e.kind) {
      case 'hard-landing': return `Hard landing: ${(e.vsFpm / 60).toFixed(1)} ft/s, ${e.g.toFixed(1)} g`;
      case 'gear-collapse': return `${cap(sideOf(e.parts))} collapsed${e.vsFpm ? ` (${(e.vsFpm / 60).toFixed(1)} ft/s, ${e.g.toFixed(1)} g)` : ` at ${Math.round(e.speedKt)} kt on soft ground`}`;
      case 'belly': return `Touchdown with the gear up, ${Math.round(e.speedKt)} kt`;
      case 'nose-gear': return 'The nose touched the runway';
      case 'tail-strike': return `The tail struck the ground, pitch ${last.ac.pitch.toFixed(0)} degrees`;
      case 'wing-strike': return `The ${sideOf(e.parts)} struck the ground, bank ${Math.abs(last.ac.roll).toFixed(0)} degrees`;
      case 'pod-strike': return `The ${sideOf(e.parts)} touched the ground`;
      case 'tyre-burst': return 'Main tyres burst';
      case 'brake-fire': return 'Fire at the wheel brakes';
      case 'overrun': return `Left the end of the runway at ${Math.round(e.speedKt)} kt`;
      case 'veer-off': return `Left the pavement at ${Math.round(e.speedKt)} kt`;
      case 'taxi-contact': return `The ${sideOf(e.parts)} hit ${e.surface === 'building' ? 'a building' : 'another aircraft'} at ${Math.round(e.speedKt)} kt`;
      case 'collision': return `Collision with ${e.surface === 'building' ? 'a building' : 'another aircraft'} at ${Math.round(e.speedKt)} kt`;
      case 'ditching': return `Touched the water at ${(e.vsFpm / 60).toFixed(1)} ft/s, ${Math.round(e.speedKt)} kt`;
      default: return `Hit the ${e.surface === 'water' ? 'water' : 'ground'}: ${r0(e.vsFpm)} fpm, ${Math.round(e.speedKt)} kt`;
    }
  };

  const falseBounce = (i) => i.key === 'bounce' && !!td && i.t - td.t < 0.2;
  // ------------------------------------------------------------ class of the event (ICAO Annex 13 in plain words)
  function classify(q) {
    const i = state.injuries, items = q?.items || [], has = (S) => items.some((x) => S.has(x.key));
    if (i.fatal || i.serious || dmg >= 2 || lost) return 'accident';
    if (['nose-gear', 'overrun', 'collision'].some((k) => impacts.some((e) => e.kind === k)) || impacts.some((e) => e.kind === 'veer-off' && e.speedKt > 30) || seen.b0 || seen.b1 || seen.depress || seen.fuel || has(SERIOUS)
      || (impacts.some((e) => e.kind === 'hard-landing') && notes.unstable)) return 'serious incident';
    if (dmg === 1 || i.minor || impacts.length || failures.length || q?.mayday || q?.pan || q?.evac?.ordered || has(INCIDENT)) return 'incident';
    return turb || items.some((x) => x.pts >= 4 && !falseBounce(x)) ? 'occurrence' : 'normal';
  }

  // ------------------------------------------------------------ the report
  function report() {
    const q = last; if (!q) return null;
    const ac = q.ac, w = ac.wreck;
    // The session ended before the evacuation did: run the same model to its end. Nothing more is ordered.
    if (!projected && stop !== null && evac.needed && !evac.done && (!w || w.survivable)) {
      const t1 = t; for (let k = 0; k < 900 && !evac.done && people.some((p) => !p.out && p.hurt < 3); k++) { t += 0.5; after(0.5, ac, q); }
      if (t > t1 + 1) notes.projected = true;
    }
    projected = true; count(); state.class = classify(q);
    const inj = { ...state.injuries }, cls = state.class, A = analyse(q);
    const people2 = inj.fatal === souls.total ? (souls.total === 1 ? 'The pilot died.' : `All ${souls.total} people on board died.`) : inj.fatal || inj.serious || inj.minor ? `Of ${plural(souls.total, 'person', 'people')} on board, ${[inj.fatal && `${inj.fatal} died`, inj.serious && `${inj.serious} ${inj.serious === 1 ? 'was' : 'were'} badly hurt`, inj.minor && `${inj.minor} had small injuries`].filter(Boolean).join(', ')}.` : `Nobody of the ${plural(souls.total, 'person', 'people')} on board was hurt.`;
    const dText = { none: 'The aircraft has no damage.', minor: 'The aircraft has minor damage.', substantial: 'The aircraft has substantial damage.', destroyed: 'The aircraft was destroyed.' }[state.damage];
    const duties = captain(q, A);
    const lic = licence(cls, inj, A);
    return {
      class: cls, title: A.title, aircraft: type, mode, souls: { ...souls }, injuries: inj, damage: state.damage, fire: !!fireT || !!(w && w.fire),
      summary: `${A.what} ${people2.replace(/\.$/, '')}${dmg || cls !== 'normal' ? `; ${dText.charAt(0).toLowerCase()}${dText.slice(1)}` : '.'}`,
      timeline: timeline.slice().sort((a, b) => a.t - b.t), probableCause: A.cause, contributing: A.contributing, survival: saved(q, inj), trainedCrew: A.trained, captainDuties: duties,
      evacuation: { ...evac, by: evacBy, estimated: !!notes.projected }, licence: { ...lic, need: needOf(lic, type) }, flew, crewError: A.fault, route: q.route || null,
      // captain-ui: the plain facts that the report screen draws and words (no text parsing for these)
      facts: { kind: A.kind || null, landed: flew && !!td && !lost && ac.onGround, lost: !!lost, incap: seen.incap || null, water: !!ac.ditched, touchdown: td && { kt: Math.round(td.kt), fpm: Math.round(td.fpm) },
        impacts: impacts.map((e) => ({ kind: e.kind, t: e.t, parts: [...(e.parts || [])], tank: e.tankOpen || null, fire: !!e.fire, fpm: Math.round(e.vsFpm || 0), g: +(e.g || 0).toFixed(1), kt: Math.round(e.speedKt || 0), pitch: Math.round(e.pitch || 0), roll: Math.round(e.roll || 0), surface: e.surface, severity: e.severity, survivable: e.survivable !== false })) },
    };
  }

  function analyse(q) {
    const ac = q.ac, items = q.items || [], at = (k) => warnT[k], main = impacts.slice().sort((a, b) => (b.severity >= 0.9) - (a.severity >= 0.9) || RANK.indexOf(b.kind) - RANK.indexOf(a.kind) || b.severity - a.severity)[0];
    const T = tAcc ?? main?.t ?? t, near = (k, s = 120) => warnT[k] !== undefined && T - warnT[k] < s && T >= warnT[k] - 0.5, C = [];
    const add = (text, pilot = true) => { if (text && !C.some((c) => c.text === text)) C.push({ text, pilot }); };
    const stalled = notes.stallT !== undefined && T - notes.stallT < 12, allOut = ac.engines.every((e) => e.failed || (!e.running && seen.fuel)) && (failures.some((f) => /engine/.test(f)) || seen.fuel);
    const g1 = main?.g?.toFixed(1), fpm = main && r0(main.vsFpm), kt = main && Math.round(main.speedKt), kind = main?.kind;
    let title = 'Flight without events', what = 'The flight ended normally.', cause = '', key = kind || 'general', fault = false;
    const P = (c, f = true) => { cause = c; fault = f; };
    if (lost) {
      const hyp = /hypoxia/i.test(lost), fire = /fire/i.test(lost), v = /speed/i.test(lost);
      key = hyp ? 'hypoxia' : fire ? 'fire' : 'structure'; title = hyp ? 'Loss of consciousness of the crew' : fire ? 'Fire in flight, loss of the wing' : /structur/i.test(lost) ? 'Break-up in flight' : 'Loss of control'; what = lost.endsWith('.') ? lost : lost + '.';
      P(hyp ? 'The crew did not put the oxygen masks on in time after the loss of cabin pressure. Both pilots lost consciousness.' : fire ? 'The engine fire was not put out. It weakened the wing until the wing failed.' : v ? 'The aircraft was flown far above its maximum speed until the structure failed.' : /structur/i.test(lost) ? 'The pilot loaded the wings above their limit until the structure failed.' : lost);
    } else if (main) {
      title = TITLES[kind] + (fireT || main.fire ? ' and fire' : '');
      const by = main.vsFpm && main.vsFpm > 0;
      switch (kind) {
        case 'hard-landing': what = `The aircraft touched down at ${fpm} feet per minute (${g1} g).`; P(`The sink rate was not reduced enough before touchdown. The aircraft touched down at ${(main.vsFpm / 60).toFixed(1)} ft/s.`); break;
        case 'gear-collapse':
          if (main.vsFpm) { what = `The aircraft touched down at ${fpm} feet per minute (${g1} g) and the landing gear broke${main.tankOpen ? ' through the wing fuel tank' : ''}.`; P(`The sink rate was not reduced before touchdown. The load was more than the landing gear can take.`); }
          else { const ex = impacts.find((e) => e.kind === 'overrun' || e.kind === 'veer-off'); what = `The aircraft ${ex?.kind === 'overrun' ? 'ran off the end of the runway' : 'left the paved surface'} at ${kt} knots and the landing gear broke in the soft ground.`; P(ex?.kind === 'overrun' ? 'The aircraft could not stop on the runway that was left.' : ex ? 'The pilot did not keep the aircraft on the runway.' : 'The aircraft landed on soft ground.', !allOut); }
          break;
        case 'belly': what = `The aircraft landed with the gear up and slid on its body.`; seen.gearStuck ? P('The landing gear could not be lowered because of a fault.', false) : P('The landing gear was not lowered before landing.'); break;
        case 'nose-gear': what = seen.gearStuck ? 'The nose gear did not come down. The aircraft landed on the main wheels and then on its nose.' : 'The nose of the aircraft hit the ground.'; seen.gearStuck ? P('The nose gear did not extend because of a fault.', false) : P('The nose was too low during the landing.'); break;
        case 'tail-strike': what = `The tail touched the ground during ${td && T - td.t < 30 && td.wasAir ? 'the landing' : 'the take-off'}.`; P(`The nose was raised too high near the ground (${main.pitch.toFixed(0)} degrees).`); break;
        case 'wing-strike': what = `A wing touched the ground at ${kt} knots.`; P(`The bank angle was ${Math.abs(main.roll).toFixed(0)} degrees close to the ground.`); break;
        case 'pod-strike': what = 'An engine touched the ground.'; P(`The wings were not level at touchdown (${Math.abs(main.roll).toFixed(0)} degrees).`); break;
        case 'tyre-burst': what = 'The main tyres burst at touchdown.'; P('The parking brake was SET during the landing.'); break;
        case 'overrun': what = `The aircraft ran off the end of the runway at ${kt} knots.`; P('The aircraft could not stop on the runway that was left.'); break;
        case 'veer-off': what = `The aircraft left the paved surface at ${kt} knots.`; P('The pilot did not keep the aircraft on the paved surface.'); break;
        case 'taxi-contact': what = `During taxi the aircraft hit ${main.surface === 'building' ? 'a building' : 'another aircraft'} at ${kt} knots.`; P('The aircraft taxied too close to an obstacle and did not stop.'); break;
        case 'collision': what = `The aircraft hit ${main.surface === 'building' ? 'a building' : 'another aircraft'} at ${kt} knots.`; P(main.surface === 'building' ? 'The aircraft was not kept clear of a building.' : 'Two aircraft were on the same runway or taxiway, and the pilot did not stop or go around.'); break;
        case 'ditching': what = `The aircraft landed on water at ${(main.vsFpm / 60).toFixed(1)} ft/s.`; allOut ? P(`${seen.fuel ? 'The fuel was used up' : jet ? 'Both engines failed' : 'The engine failed'}. ${main.severity > 0.9 ? 'The aircraft hit the water too fast, too steep or with the gear down, and it broke.' : 'The crew chose the water because no runway was sure.'}`, !!seen.fuel || main.severity > 0.9) : P('The aircraft was flown onto the water without a failure that made it necessary.'); break;
        default:
          what = `The aircraft hit the ${main.surface === 'water' ? 'water' : 'ground'}${by ? ` at ${fpm} feet per minute` : ''} and ${kt} knots.`;
          if (stalled) { title = 'Stall close to the ground'; P(`The aircraft stalled${notes.stallFt > 5 ? ` at about ${r0(notes.stallFt / 10) * 10 || r0(notes.stallFt)} feet` : ''}. There was not enough height to recover.`); }
          else if (main.pitch < -12 || Math.abs(main.roll) > 60) { title = 'Loss of control'; P(`The aircraft ${Math.abs(main.roll) > 60 ? `rolled to ${Math.abs(main.roll).toFixed(0)} degrees` : `was in a dive (${(-main.pitch).toFixed(0)} degrees nose down)`} close to the ground. The normal attitude was not recovered in time.`); }
          else if (/terrain/i.test(crashReason) || near('terrain', 90)) { title = 'Flight into terrain'; P('The aircraft was under control and was flown into the ground. The height was not checked against the terrain.'); }
          else P(`The descent was not stopped before the ground.`);
      }
    } else if (seen.incap) { key = 'hypoxia'; title = 'Loss of consciousness of the crew'; what = 'Both pilots lost consciousness in flight. The exercise stopped there, with the aircraft still in the air.'; P(seen.incap === 'smoke' ? 'The crew did not put the oxygen masks on in the smoke. Both pilots lost consciousness.' : 'The crew did not put the oxygen masks on in time after the loss of cabin pressure. Both pilots lost consciousness.'); }
    else if (seen.depress) { key = 'hypoxia'; title = 'Loss of cabin pressure'; what = 'The cabin lost its pressure and the crew descended.'; P('Technical failure of the cabin pressure.', false); if (turb?.hurt) add(`A vertical load of ${turb.nz.toFixed(1)} g threw people who were not in their belts.`, !turb.sign); }   // e11: the pressure is always the main cause
    else if (turb && turb.hurt) { key = 'turbulence'; title = 'Injuries in the cabin'; what = `In the air a vertical load of ${turb.nz.toFixed(1)} g threw people who were not in their belts.`; P(turb.sign ? 'Strong vertical load in rough air or in a manoeuvre.' : 'The seat-belt sign was OFF during a strong vertical load. People in the cabin were not in their seats.', !turb.sign); }
    else if (q.evac?.ordered && !evac.needed) { key = 'evacuation'; title = 'Evacuation without need'; what = 'The captain ordered an evacuation after a normal stop.'; P('An evacuation was ordered. There was no fire, no smoke and no damage.'); }
    else if (seen.b0 || seen.b1) { key = 'fire'; title = 'Engine fire'; what = `The aircraft had an engine fire${ac.engines.some((e) => e.fire) ? ' that was not put out' : ' and the crew put it out'}.`; P(ac.engines.some((e) => e.fire) ? 'The engine caught fire. The fire procedure was not completed.' : 'The engine caught fire because of a technical failure.', ac.engines.some((e) => e.fire)); }
    else {
      const worst = items.slice().sort((a, b) => SERIOUS.has(b.key) - SERIOUS.has(a.key) || b.pts - a.pts)[0];
      if (failures.length) { title = cap(failures[0]); what = `The aircraft had a technical failure: ${failures.join(', ')}.`; P(`Technical failure: ${failures.join(', ')}.`, false); key = 'general'; }
      else if (worst && state.class !== 'normal') { title = { incursion: 'Runway incursion', noTakeoffClr: 'Take-off without clearance', offRw: 'Landing off the runway', terrain: 'Terrain warning', stall: 'Stall in flight', cabinTO: 'Take-off before the cabin was secure', msa: 'Below the safe altitude', ban: 'Approach below the weather minimum', reserve: 'Landing below the final fuel reserve', wrongAirport: 'Landing at the wrong airport', wrongRunway: 'Landing in the wrong direction', levelBust: 'Cleared altitude not kept', offRoute: 'Away from the route', fuelMayday: 'Low fuel, no emergency call' }[worst.key] || (state.class === 'occurrence' ? 'Small deviations' : 'Safety event'); what = `${worst.text.replace(/\.?$/, '.')}`; P(worst.text.replace(/\.?$/, '.')); key = /incursion|noTakeoff/.test(worst.key) ? 'incursion' : worst.key === 'stall' ? 'high-energy' : 'general'; }
      else if (!flew) { title = 'No flight'; what = 'The aircraft did not leave the ground.'; }
    }
    // ---- what came before
    if (seen.incap && (main || lost)) add('Both pilots were unconscious before the impact.');
    const landing = main && ['hard-landing', 'gear-collapse', 'tail-strike', 'wing-strike', 'pod-strike', 'overrun', 'veer-off', 'belly', 'high-energy', 'nose-gear'].includes(kind);
    if (landing && (notes.unstable || at('unstable') !== undefined) && td) add(`The approach was not stable (${notes.unstable || 'see the timeline'}). No go-around was flown.`);
    for (const k of ['gpws', 'terrain']) if (near(k, 60) && kind !== 'taxi-contact') add(`The ground proximity warning sounded ${Math.max(1, Math.round(T - at(k)))} s before the impact. The flight path was not corrected.`);
    if (kind === 'nose-gear' && main.severity >= 0.6 && seen.gearStuck) add('The nose was not held up during the landing roll. It hit the runway hard.');
    if (near('stallWarn', 60) && (stalled || kind === 'high-energy')) add(`The stall warning sounded ${Math.max(1, Math.round(T - at('stallWarn')))} s before the impact.`);
    if (landing && td?.wasAir) {
      if (td.kt > spec.speeds.vapp + 15) add(`The touchdown speed was ${Math.round(td.kt)} knots. The approach speed is ${spec.speeds.vapp} knots.`, !seen.flapsJam && !seen.hydraulics);
      if (['overrun', 'gear-collapse'].includes(kind) && at('long') !== undefined) add('The touchdown was too far down the runway.');
      if (kind === 'overrun' && last.wx?.wet) add('The runway was wet, so the brakes were weaker.', false);
      if (at('bounce') !== undefined) add('The aircraft bounced. The landing was continued.');
      if (at('ldgSpl') !== undefined) add('The ground spoilers were not armed.');
    }
    if (['wing-strike', 'veer-off', 'gear-collapse'].includes(kind) && last.wx && last.wx.windKt + (last.wx.gustKt || 0) > (jet ? 25 : 12)) add(`The wind was ${Math.round(last.wx.windKt)} knots${last.wx.gustKt > 4 ? ` with gusts to ${Math.round(last.wx.windKt + last.wx.gustKt)}` : ''}.`, false);
    if (last.wx?.shear && kind === 'high-energy') add('There was windshear on the approach.', false);
    for (const [k, text] of [['incursion', 'The aircraft was on the runway without a clearance.'], ['noTakeoffClr', 'The take-off was started without a clearance.'], ['noLandClr', 'There was no landing clearance.'], ['config', 'The aircraft was not in the correct configuration for take-off.'], ['vfe', 'The flaps were used above their speed limit.'], ['cabinTO', 'The cabin crew had not reported "Cabin secure" before the take-off.'], ['cabinLdg', 'The cabin was not prepared for the landing.']]) if (at(k) !== undefined && cause.indexOf(text) < 0 && (main || turb || q.evac?.ordered || state.class !== 'normal') && text !== what && !(k === 'incursion' && /incursion/i.test(cause)) && !(k === 'noTakeoffClr' && /without a clearance/i.test(cause)) && !(k === 'cabinTO' && /Cabin secure/.test(cause)) && !(k === 'cabinLdg' && /cabin was not prepared/.test(cause))) add(text);
    for (const f of failures) if (main && !/fault/.test(cause)) add(`Technical failure before the event: ${f}.`, false);
    if (main && main.severity >= 0.5 && jet && kind !== 'collision' && last.braceCalled == null && (failures.length || seen.mayday) && !lost) add('The command "Brace for impact" was not given.');
    if (evac.needed && !evac.ordered && jet && stop !== null && !lost && mode !== 'emergency') add('The captain did not order the evacuation.');
    if (engRun) add('An engine was still running during the evacuation.');
    if (q.evac?.ordered && !evac.needed && !['belly', 'gear-collapse', 'collision', 'wing-strike'].includes(kind)) add('An evacuation was ordered without fire, smoke or danger.');
    if (!cause) cause = state.class === 'normal' ? 'None. The flight was normal.' : 'See the timeline.';
    fault = fault || C.some((c) => c.pilot);
    const trained = [...(TRAINED[key] || TRAINED.general), ...(fireT && key !== 'fire' && key !== 'gear-collapse' ? TRAINED.fire.slice(1) : [])];
    return { title, what, cause, contributing: C.map((c) => c.text), fault: state.class === 'normal' ? false : fault, trained: state.class === 'normal' ? [] : trained, kind, why: kind || (at('incursion') !== undefined ? 'incursion' : at('noTakeoffClr') !== undefined || at('cabinTO') !== undefined ? 'takeoff' : /stall/i.test(cause) ? 'stall' : key) };
  }

  function saved(q, inj) {
    const S = [], ac = q.ac, w = ac.wreck;
    if (w && !w.survivable) { S.push('The energy of the impact was too high. Nobody could live through it.'); return S; }
    const m = impacts.find((e) => e.severity >= 0.5 || e.kind === 'ditching');
    if (m && q.braceCalled != null) S.push(m.t - q.braceCalled > 5 && m.t - q.braceCalled < 90 ? `"Brace" was called ${Math.round(m.t - q.braceCalled)} s before the impact. This lowered the number of injuries.` : `"Brace" was called ${Math.round(Math.max(0, m.t - q.braceCalled))} s before the impact: not the right time.`);
    else if (m && jet) S.push('No brace command. People were not ready for the impact.');
    if (evacStart !== null && evac.needed) {
      S.push(evacBy === 'captain' ? `The evacuation was ordered ${Math.round(evac.t)} s after the stop and took ${evac.seconds} s.` : `The captain gave no order. The ${jet ? 'cabin crew' : 'people on board'} started ${jet ? 'by themselves' : 'to get out'} ${Math.round(evacStart - stop)} s after the stop.`);
      if (fireT && fireKind !== 'engine') S.push(inj.fatal ? 'An outside fuel fire can go through the cabin wall in about 60 s. The people who were still inside then were in smoke and fire.' : 'Everybody was out before the smoke in the cabin became deadly.');
    }
    if (fireT && !w && ac.engines.every((e) => !e.fire)) S.push('The fire was put out before it could spread.');
    if (engRun) S.push('A running engine blocked exits and hurt people.');
    if (q.evac?.ordered && !evac.needed && inj.minor + inj.serious > 0) S.push(`${plural(inj.minor + inj.serious, 'person', 'people')} got hurt on the slides.`);
    if (notes.remainT !== undefined && !evac.needed) S.push('The passengers stayed in their seats. Nobody was hurt on a slide.');
    if (notes.remainT !== undefined && evac.needed) S.push('The order "remain seated" cost time while there was danger.');
    if (turb) S.push(turb.sign ? 'The seat-belt sign was ON. Most people were in their belts.' : 'The seat-belt sign was OFF. People without belts were thrown about.');
    if (notes.projected && evac.needed) S.push('The flight ended before the evacuation was complete. The numbers show how it would have continued.');
    return S;
  }

  function captain(q, A) {
    const D = [], add = (text, done) => D.push({ text, done: !!done }), ac = q.ac, m = impacts.find((e) => e.severity >= 0.5 || e.kind === 'ditching'), known = failures.length > 0 && !!m;
    if (jet) {
      add('Seat-belt sign ON when it is needed', !['belts', 'beltsTurb'].some((k) => warnT[k] !== undefined) && !(turb && !turb.sign));
      if (flew && warnT.cabinTO !== undefined) add('Wait for "Cabin secure" before the take-off', false); else if (flew && seen.secure) add('Cabin secure for take-off and landing', warnT.cabinLdg === undefined);
    }
    if (failures.length || m) add('Emergency call (MAYDAY or PAN PAN)', q.mayday || q.pan);
    if (known && jet) add('"Brace for impact" before the touchdown', q.braceCalled != null && q.braceCalled <= m.t);
    if (stop !== null && (!ac.wreck || ac.wreck.survivable)) {
      const y = ac.sys;
      if (!ac.ditched) add('Parking brake SET', ac.ctl.parkBrake);
      add(jet ? 'Engine masters OFF' : 'Mixture CUT-OFF', jet ? !y.engMaster[0] && !y.engMaster[1] : !y.mixture);
      if (jet && fireT) add('FIRE push-buttons', y.fireBtn[0] || y.fireBtn[1]);
      if (jet) {
        if (evac.needed) add('Order the evacuation', evac.ordered);
        else if (['belly', 'gear-collapse', 'collision', 'wing-strike'].includes(A.kind)) add('Decide: evacuate or remain seated', q.evac?.ordered || q.remainSeated);
        else add('"Remain seated": no danger, so no evacuation', q.remainSeated && !q.evac?.ordered);
      }
    }
    return D;
  }

  function licence(cls, inj, A) {
    const bad = cls === 'accident' && (inj.serious || inj.fatal || state.damage === 'destroyed'), exam = jet ? 'A320 type rating checkride' : 'private pilot checkride';
    if (cls === 'normal' || cls === 'occurrence') return { action: 'none', text: 'No action.' };
    if (!A.fault) return { action: 'note', text: 'The investigation found no error of the crew. The event goes into the record.' };
    if (bad) return { action: 'suspended', text: `The licence for this aircraft is suspended. Pass the ${exam} to get it back.` };
    if (cls === 'incident') return { action: 'note', text: 'The event goes into the record.' };
    return { action: 'recheck', text: `The event goes into the record. Fly this lesson again: ${LESSON_NAME[recheckLesson(type, A.why)]}.` };
  }
  return o;
}

// ---------------------------------------------------------------------------- pilot record (inside the logbook object: store.data.safety)
const LESSON_NAME = { l2: 'Engine start and taxi', l3: 'Take-off and climb', l5: 'Stall and recovery', l6: 'Approach and landing', l9: 'Jet conversion', l10: 'A320 take-off', l11: 'A320 ILS approach and landing' };
function recheckLesson(type, kind) {
  const taxi = kind === 'taxi-contact' || kind === 'collision' || kind === 'incursion', up = kind === 'takeoff' || kind === 'tail-strike';
  if (type === 'a320') return taxi ? 'l9' : up ? 'l10' : 'l11';
  return taxi ? 'l2' : up ? 'l3' : kind === 'stall' ? 'l5' : 'l6';
}
const blankSafety = () => ({ flights: 0, passengersSafe: 0, events: [], reports: [], licence: { c172: { state: 'valid' }, a320: { state: 'valid' } } });

// captain-ui: from here to the end of the file: stable report ids, the last 30 full reports, and old or damaged saves that still load.
const KEEP = 30, KEEP_EVENTS = 200;
/** What gives the licence back: a checkride after a suspension, one lesson for a re-check. */
function needOf(lic, ac) {
  if (lic.action === 'suspended') return { kind: 'exam', id: ac === 'a320' ? 'x2' : 'x1' };
  if (lic.action === 'recheck') return { kind: 'lesson', id: Object.keys(LESSON_NAME).find((k) => lic.text.includes(LESSON_NAME[k] + '.')) || recheckLesson(ac) };
  return null;
}
/** The record of a logbook in one sure shape, whatever the browser had saved. */
export function safetyOf(data) {
  const o = data?.safety && typeof data.safety === 'object' ? data.safety : {}, num = (v) => (Number.isFinite(+v) && +v > 0 ? Math.floor(+v) : 0), list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const licence = {};
  for (const ac of ['c172', 'a320']) {
    const l = o.licence?.[ac], st = ['recheck', 'suspended'].includes(l?.state) ? l.state : 'valid';
    licence[ac] = st === 'valid' ? { state: st, ...(l?.since && { since: l.since }) } : { ...l, reason: l.reason || 'Safety event', need: l.need?.id && l.need.kind ? l.need : needOf({ action: st, text: '' }, ac) };
  }
  return { ...o, flights: num(o.flights), passengersSafe: num(o.passengersSafe), events: list(o.events), reports: list(o.reports), licence };
}

/**
 * Adds one flight to the record. report.session = { mode, id, pass, date } comes from main.js. The report gets its id here.
 * data.safety = { flights, passengersSafe, seq, reports: [the last 30 full reports, each with id], events: [{ id, date, title, class, injuries, damage, cause, aircraft, action }], licence: { c172, a320 } }
 * route (only for a completed route flight): the routeRecord() of career.js.
 * licence entry = { state: 'valid' | 'recheck' | 'suspended', since, reason, need: { kind: 'exam' | 'lesson', id } }
 */
export function recordFlight(data, report, route) {
  if (!report) return data;
  const S = data.safety = safetyOf(data), ses = report.session || {}, ac = report.aircraft, date = ses.date || new Date().toISOString().slice(0, 16).replace('T', ' ');
  S.seq = Math.max(S.seq || 0, S.flights) + 1; report.id = 'f' + S.seq;
  const cur = S.licence[ac];
  // a pass gives the licence back
  if (ses.pass && cur.need && cur.need.kind === ses.mode && cur.need.id === ses.id) S.licence[ac] = { state: 'valid', since: date };
  else if (ses.pass && ses.mode === 'exam' && cur.state === 'recheck') S.licence[ac] = { state: 'valid', since: date };
  // flights-ui: a flight that the player took over from the demonstration pilot is training. It adds no safe passengers.
  // "carried safely" is a flight that landed: an accident or a flight that ended in the air adds nobody
  if (report.flew && ses.mode !== 'watch') { S.flights++; const i = report.injuries; if (report.class !== 'accident' && report.facts?.landed !== false) S.passengersSafe += Math.max(0, report.souls.passengers - i.minor - i.serious - i.fatal); }
  if (!['normal', 'occurrence'].includes(report.class)) S.events.unshift({ id: report.id, date, title: report.title, class: report.class, injuries: { ...report.injuries }, damage: report.damage, cause: report.probableCause, aircraft: ac, action: report.licence.action });
  S.events.length = Math.min(S.events.length, KEEP_EVENTS);
  S.reports.unshift(report);
  while (S.reports.length > KEEP) { const quiet = S.reports.findLastIndex((r) => !S.events.some((e) => e.id === r.id)); S.reports.splice(quiet > 0 ? quiet : -1, 1); }   // flights without an event go first
  const a = report.licence.action;
  if (a === 'note' && S.licence[ac].state !== 'valid') report.licence.held = S.licence[ac].state;   // the report must not say "remains valid"
  if (a === 'suspended') S.licence[ac] = { state: 'suspended', since: date, reason: report.title, need: needOf(report.licence, ac) };
  else if (a === 'recheck' && S.licence[ac].state === 'valid') S.licence[ac] = { state: 'recheck', since: date, reason: report.title, need: needOf(report.licence, ac) };
  if (route) bookResult(data, Object.assign(route, { id: report.id }));   // flights-ui: route = routeRecord() of career.js. Counted once, here
  return data;
}

/** { state: the worst of both, c172, a320, text } for the logbook. */
export function licenceStatus(data) {
  const L = safetyOf(data).licence, worst = ['suspended', 'recheck', 'valid'].find((s) => L.c172.state === s || L.a320.state === s);
  const line = (k) => (L[k].state === 'suspended' ? `${k === 'a320' ? 'A320' : 'Cessna 172'} licence suspended (${L[k].reason}): pass the checkride again.` : L[k].state === 'recheck' ? `${k === 'a320' ? 'A320' : 'Cessna 172'}: one re-check lesson is required (${LESSON_NAME[L[k].need.id] || 'see the logbook'}).` : '');
  return { state: worst, c172: L.c172, a320: L.a320, text: [line('c172'), line('a320')].filter(Boolean).join(' ') || 'Licence valid.' };
}
