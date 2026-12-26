// The 20 situations (e15 to e34), the systems that they need, and the captain's order in e6 / e13. No graphics: a scripted pilot moves the real controls.
// Run: npm test   (or: node test/situations.mjs -v  to see every task, ONLY=e18,e20 for some of them)
import assert from 'node:assert';
import { Aircraft, Weather, wrap180 } from '../src/physics.js';
import { KT, FT, AIRCRAFT } from '../src/aircraft-data.js';
import { groundHeight } from '../src/terrain.js';
import { ATC, Monitor, Callouts, Cabin, Tcas, flyTraffic, buildWarnings } from '../src/monitor.js';
import { Autopilot, AIPilot } from '../src/autopilot.js';
import { createOutcome } from '../src/outcome.js';
import { WEATHER, EMERGENCIES, switchList, byId, freeFailure, FREE_FAIL_COUNT } from '../src/scenarios.js';
import { onRunway, insideRunwayArea } from '../src/airport.js';
import { Pilot, GOOD, BAD, ditch, nose, stop } from './pilots.mjs';


let seed = +(process.env.SEED || 1); Math.random = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };   // the same gusts every time
const verbose = process.argv.includes('-v'), only = process.env.ONLY?.split(','), rows = [];
const near = (a, b, tol, what) => assert(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(1)} is not near ${b.toFixed(1)}`);

// ---------------------------------------------------------------------------- systems, one by one
const cruise = (type, o = {}) => { const ac = new Aircraft(type), wx = new Weather({ windKt: 0 }), ap = new Autopilot(ac); ac.placeInAir(-9000, 3000, o.alt ?? 3000, 90, o.ias ?? 100); ap.engage(); ap.altSel = o.alt ?? 3000; return { ac, wx, ap, run(secs, fn) { for (let t = 0; t < secs; t += 1 / 60) { fn?.(ac); if (ap.on) ap.update(1 / 60); else { ac.external = false; } ac.step(1 / 60, wx); } return ac; } }; };
if (!only) {
  let q = cruise('c172'), a = q.ac;
  // two tanks: the total is what it was, BOTH burns both, LEFT burns left only
  assert.equal(a.fuelKg, AIRCRAFT.c172.fuelStartKg); q.run(60); assert(a.tanks[0] < 55 && Math.abs(a.tanks[0] - a.tanks[1]) < 0.01);
  a.sys.fuelSel = 'L'; a.tanks = [0.5, 50]; q.run(25); assert(a.engines[0].running && a.engines[0].rough > 0.5, 'a nearly dry tank: the engine is rough first');
  for (let i = 0; i < 80 && a.engines[0].running; i++) q.run(1); assert(!a.engines[0].running && a.engines[0].thrust <= 0 && a.tanks[1] === 50 && !a.engines[0].failed, 'dry tank: engine stops, the other tank is untouched');
  q.ap.vert = 'VS'; q.ap.altSel = 0; q.ap.vsSel = -700; q.run(15);   // glide: the propeller turns in the wind
  a.sys.fuelSel = 'BOTH'; a.sys.fuelPump = false; let t = 0; while (!a.engines[0].running && t < 40) { q.run(0.5); t += 0.5; } assert(t > 8 && t < 16, 'restart without the pump ' + t);
  a.sys.fuelShutoff = true; q.run(1); assert(!a.engines[0].running); a.sys.fuelShutoff = false; a.sys.fuelPump = true; t = 0; while (!a.engines[0].running && t < 40) { q.run(0.25); t += 0.25; } assert(t < 5, 'restart with the pump ' + t);
  // magneto: less power and rough on BOTH, smooth on the good one, worst on the bad one
  q = cruise('c172'); a = q.ac; a.ctl.throttle = 0.8; q.run(20); const rpm = a.engines[0].rpm; a.fail.magneto = 'R'; q.run(5); const both = a.engines[0].rpm; a.sys.magSel = 'R'; q.run(5); const bad = a.engines[0].rpm; a.sys.magSel = 'L'; q.run(5);
  assert(both < rpm - 80 && bad < both - 80 && a.engines[0].rough === 0 && a.engines[0].rpm > both + 80, `magneto rpm ${rpm} ${both} ${bad} ${a.engines[0].rpm}`);
  a.ctl.throttle = 0.5; a.sys.magSel = 'BOTH'; a.fail.magneto = null;
  // alternator: the battery lasts longer when the load goes off
  const drain = (shed) => { const p = cruise('c172'); p.ac.fail.alternator = true; if (shed) { Object.assign(p.ac.sys.lights, { landing: false, strobe: false }); p.ac.sys.pitotHeat = false; } p.run(60); return 1 - p.ac.batteryCharge; };
  near(drain(false), 60 / 420, 0.005, 'battery, full load'); assert(drain(true) < drain(false) * 0.6);
  q = cruise('c172'); q.ac.fail.alternator = true; q.run(430); assert(!q.ac.powered && !q.ac.radioOK, 'flat battery: no screens, no radio');
  // static port: altitude frozen, vertical speed zero, airspeed low in the climb and high in the descent; the alternate source brings it back
  q = cruise('c172'); a = q.ac; a.fail.static = true; q.run(2); q.ap.on = false; const alt0 = a.altInd; q.ap.on = true; q.ap.altSel = 3000; q.ap.vert = 'VS'; q.ap.altSel = 9000; q.ap.vsSel = 500; q.run(60);
  assert(a.altFt > alt0 + 250 && a.altInd === alt0 && a.vsInd === 0 && a.iasInd < a.ias - 5, `static climb: real ${a.altFt} shown ${a.altInd} ias ${a.ias} shown ${a.iasInd}`);
  a.sys.altStatic = true; q.run(1); near(a.altInd, a.altFt, 60, 'alternate static'); near(a.iasInd, a.ias, 5, 'alternate static airspeed');
  // gyros: attitude and heading wander, turn rate and altitude do not
  q = cruise('c172'); a = q.ac; a.fail.gyro = true; q.run(60); assert(Math.abs(a.rollInd - a.roll) > 20 && Math.abs(a.pitchInd - a.pitch) > 6 && Math.abs(wrap180(a.hdgInd - a.hdg)) > 30 && Math.abs(a.turnRate) < 0.5 && a.altInd === a.altFt, [a.rollInd - a.roll, a.pitchInd - a.pitch, wrap180(a.hdgInd - a.hdg), a.turnRate, a.altInd - a.altFt].join());
  a.fail.gyro = false; q.run(0.1); assert.equal(a.rollInd, a.roll);
  // oil: the pressure falls long before the engine stops
  for (const type of ['c172', 'a320']) { q = cruise(type, { ias: type === 'a320' ? 230 : 100 }); a = q.ac; q.run(5); a.fail.oil = 0; const p0 = a.engines[0].oilP; q.run(45); assert(a.engines[0].running && a.engines[0].oilP < p0 * 0.55); q.run(18); assert(buildWarnings({ ac: a, callouts: { warn: {} }, flags: {} }).list.some((w) => /OIL/.test(w.text)), type + ': oil warning before the stop'); q.run(15); assert(a.engines[0].failed && !a.engines[0].running); }
  // door: it opens, shuts only when slow and level
  q = cruise('c172', { ias: 110 }); a = q.ac; const door = switchList(a).find((w) => w.id === 'door'); a.fail.door = true; q.run(1); door.set(true); assert(a.fail.door, 'too fast to shut the door'); q.ap.athr = true; q.ap.spdSel = 75; q.run(60); door.set(true); assert(!a.fail.door);
  // gravity extension
  q = cruise('a320', { ias: 200 }); a = q.ac; a.fail.hydraulics = true; a.sys.gravityGear = true; q.run(25); assert.equal(a.surf.gearPos, 1);
  // blocked probes: the speed on the screen grows in the climb, and the autothrust believes it
  q = cruise('a320', { ias: 250, alt: 5000 }); a = q.ac; q.ap.athr = true; q.ap.spdSel = 250; q.run(5); a.fail.pitotBlocked = true; q.ap.altSel = 9000; q.run(90); assert(a.iasInd > a.ias + 40, `unreliable speed: real ${a.ias} shown ${a.iasInd}`);
}

// ---------------------------------------------------------------------------- belly slide, floating, hot brakes
if (!only) {
  const low = (a) => Math.min(...a.spec.contact.map(({ p, tip }) => (tip ? 9 : -(a.pos[2] + a.R[6] * p[0] + a.R[7] * p[1] + a.R[8] * p[2])))) - groundHeight(a.x, a.z), calm = new Weather({ windKt: 0 });
  /** Flies down to the surface with a given sink rate. Returns the aircraft at the first contact. */
  const down = (type, x, z, kt, fpm) => { const a = new Aircraft(type); a.placeInAir(x, z, 60, 90, kt); a.ctl.gearDown = false; if (type === 'a320') a.surf.gearPos = 0; a.ctl.flapIndex = a.surf.flapPos = type === 'a320' ? 4 : 3; a.ctl.throttle = 0; a.sys.engMaster = [false, false]; a.sys.mixture = false;
    for (let t = 0; t < 90 && !a.wreck && !a.ditched && !a.damage.scrape; t += 1 / 60) { a.ctl.pitch = Math.max(-1, Math.min(1, (6 - a.pitch) * 0.1)); if (a.ra < 60) a.vel[2] = Math.min(a.vel[2], fpm * 0.00508); a.step(1 / 60, calm); } a.ctl.pitch = 0; return a; };
  for (const [kt, fpm, stick] of [[150, 200, 0], [150, 600, 0], [150, 900, 0], [145, 350, 0.3], [135, 300, -0.3]]) {
    const a = down('a320', -900, 0, kt, fpm), x0 = a.x; a.ctl.pitch = stick; let gap = -9, slow = 0;
    for (let t = 0; t < 40; t += 1 / 60) { a.step(1 / 60, calm); if (t > 1.5) gap = Math.max(gap, low(a)); if (a.gs > 1) slow = t; }
    assert(gap < 0.02 && a.pitch > 3 && a.pitch < 6.5 && a.crashed === (fpm > 630) && !/Aft/.test(a.crashReason) && a.wreck?.kind === 'belly', `belly slide ${kt} kt ${fpm} fpm: gap ${gap.toFixed(2)} m, pitch ${a.pitch.toFixed(1)} ${a.crashReason}`); assert(slow > 7 && slow < 25 && a.x - x0 > 200, `belly slide: ${slow.toFixed(0)} s, ${(a.x - x0).toFixed(0)} m`);
  }
  for (const [type, kt, fpm, lo, hi, tilt] of [['a320', 125, 200, 0.7, 1.3, [-0.5, 3]], ['a320', 125, 700, 0.7, 1.3, [-0.5, 3]], ['c172', 50, 150, 0.2, 0.9, [-12, 0]]]) {   // lo, hi: metres of the body under water after 30 s
    const a = down(type, 0, -9000, kt, fpm), under = () => a.spec.contact.find((c) => c.name === 'belly').p[2] - (a.y + 4), run = (s) => { let p = 0, n = 0; for (let t = 0; t < s; t += 1 / 60) { a.step(1 / 60, calm); if (t > s - 9) { p += a.pitch; n++; } } return p / n; };
    assert(a.ditched && !a.crashed, type + ': a controlled ditching'); const p1 = run(30), d1 = under(); assert(d1 > lo && d1 < hi && p1 > tilt[0] && p1 < tilt[1] && Math.abs(a.roll) < 3 && a.gs < 1, `${type} floats: ${d1.toFixed(2)} m under water, pitch ${p1.toFixed(1)}`);
    run(240); const d2 = under(); assert(d2 > d1 + 0.15 && d2 < d1 + 1.6 && Math.abs(a.roll) < 5, `${type} sinks slowly: ${d1.toFixed(2)} to ${d2.toFixed(2)} m`);
  }
  const brake = (kt, force, rev, secs) => { const a = new Aircraft('a320'), ev = []; a.pos[1] = -1400; a.pos[0] = 0; a.engines.forEach((e) => { e.running = true; }); a.sys.engMaster = [true, true]; a.vel[1] = kt * KT; a.ctl.flapIndex = a.surf.flapPos = 2; a.ctl.spoilersArmed = true; a.ctl.parkBrake = false;
    for (let t = 0; t < secs; t += 1 / 60) { a.ctl.brake = force; a.ctl.reverse = rev && a.gs > 15 ? 1 : 0; a.ctl.yaw = Math.max(-1, Math.min(1, -a.z * 0.03 + (90 - a.hdg) * 0.1)); a.step(1 / 60, calm); ev.push(...a.events.splice(0)); } return { a, ev, has: (k) => ev.some((e) => e.type === k || e.kind === k) }; };
  let b = brake(130, 0.28, 1, 40); assert(!b.has('brakeHot'), 'a normal landing does not make the brakes hot ' + b.a.brakeT); b = brake(132, 1, 1, 260); assert(b.has('brakeHot') && !b.has('tyresFlat') && !b.has('brake-fire'), 'stop from V1: hot, no fire');
  b = brake(155, 1, 0, 60); assert(b.has('brake-fire') && b.ev.find((e) => e.kind === 'brake-fire').fire.kind === 'brake' && !b.a.damage.tyre && !b.a.wreck, 'stop from 155 knots without reverse: a wheel fire'); b = brake(155, 1, 0, 260); assert(b.has('tyresFlat') && b.a.damage.tyre && b.a.brakeT[0] < 800, 'the fuse plugs melt some minutes after the stop, and the brakes cool');
}

// ---------------------------------------------------------------------------- the session of main.js, without the screen
function start(id, cfg = {}) {
  const item = byId(id), ac = new Aircraft(item.aircraft), wx = new Weather({ ...WEATHER[item.wx || 'clear'], hour: 13 });
  const s = { ac, wx, item, mode: 'emergency', cfg: { mode: 'emergency', ...cfg }, t: 0, dt: 0, flags: {}, st: {}, taskDone: [], mayday: false, td: null, ai: null, endRes: null, traffic: [], later: [], said: [], log: [],
    toast() {}, banner(t) { s.said.push(t); }, radio(t, k) { s.said.push(t); if (k === 'atc') s.atc.last = { text: t }; }, crew(t) { s.said.push(t); }, gpws(t) { s.said.push(t); }, say(t) { s.said.push(t); }, event() {},
    addTraffic(o) { const t = { ...o, i: 0, y: o.y ?? 3, altFt: 13, r: 19, update(dt) { if (t.air) return flyTraffic(t, dt); const p = t.path?.[t.i + 1]; if (!p) return; const dx = p[0] - t.x, dz = p[1] - t.z, d = Math.hypot(dx, dz); if (d < 1) t.i++; else { t.x += dx / d * t.speed * dt; t.z += dz / d * t.speed * dt; } } }; s.traffic.push(t); return t; } };
  s.ap = new Autopilot(ac); s.atc = new ATC(s); s.mon = new Monitor(s); s.callouts = new Callouts(s); s.cabin = new Cabin(s); s.tcas = new Tcas(s);
  s.out = createOutcome({ type: ac.type, mode: 'emergency', seed: cfg.seed ?? 5 });
  item.setup(s); s.flags.flew = s.flags.flew || !ac.onGround; s.cabin.update(0); s.sw = switchList(ac);
  const keys = { KeyM: () => s.atc.mayday(), Backslash: () => s.atc.pan(), Enter: () => s.atc.request(), Digit7: () => s.cabin.call(), Digit8: () => s.cabin.brace(), Digit9: () => s.cabin.evacuate(), Digit0: () => s.cabin.remain(), KeyZ: () => keyZ(s) }; s.press = (k) => keys[k]();
  return s;
}
function step(s, h) {
  const ac = s.ac, f = s.flags; s.dt = h; s.t += h;
  if (s.ap.on) s.ap.update(h); else { ac.external = false; ac.autotrim = false; }
  for (const t of s.traffic) t.update(h);
  ac.step(h, s.wx); const evs = ac.events.splice(0); for (const e of evs) if (verbose && process.env.DBG && /damage|impact/.test(e.type)) console.log('     event', s.t.toFixed(1), e.type, e.kind || e.what || '', e.text || '');
  for (const t of s.traffic) s.sep = Math.min(s.sep ?? 1e9, Math.hypot(ac.x - t.x, ac.z - t.z, ac.y - t.y));
  for (const e of evs) { if (e.type === 'touchdown' && f.flew) { if (!f.landed) s.td = e; f.landed = true; s.mon.onEvent(e); } else if (e.type === 'damage') s.mon.onEvent(e); else if (e.type === 'ditched') f.landed = true; }
  s.cabin.update(h);
  s.out.feed(h, { t: s.t, ac, events: evs, seatBelt: s.cabin.seatBelt, cabinSecure: s.cabin.secure, braceCalled: s.cabin.braceCalled, evac: s.cabin.evac, remainSeated: s.cabin.remainSeated, cabinStatus: null, wx: s.wx, items: s.mon.items, unstable: s.mon._unstable, mayday: s.mayday, pan: s.pan });
  if (ac.crashed) return;
  if (!ac.onGround && ac.airTime > 3 && ac.ra > 30) { if (f.landed && ac.ra > 150) { f.landed = false; s.atc.clear.land = false; s.td = null; } f.flew = true; }
  f.rollout = f.landed && onRunway(ac.x, ac.z); f.vacated = f.landed && ac.onGround && !insideRunwayArea(ac.x, ac.z);
  if (s.ap.on && (ac.onGround || (ac.ra < 200 && ac.vs < -100 && (s.ap.vert === 'GS' || ac.ra < 150)) || ac.stallWarn || Math.abs(ac.roll) > 50 || ac.fail.gyro)) apOff(s);
  for (const t of s.traffic) if (Math.hypot(ac.x - t.x, ac.z - t.z) < 37 * 0.8 && Math.abs(ac.y - t.y) < 10) ac.collide({ what: 'aircraft', reason: 'Collision with another aircraft.', id: t, x: t.x, z: t.z, mass: 62000, vx: t.vx || 0, vz: t.vz || 0 });
  s.atc.update(h); s.mon.update(); s.tcas.update(); s.callouts.update();
  for (let i = s.later.length - 1; i >= 0; i--) if (s.t >= s.later[i][0]) s.later.splice(i, 1)[0][1]();
  if (s.endRes) return;
  s.item.update(s, s.st, h);
  if (s.st.active) s.item.tasks.forEach((t, i) => { const d = !!t.done(s, s.st); s.taskDone[i] = t.live ? d : (s.taskDone[i] || d); });
  if (process.env.TRACE && Math.floor(s.t) % +process.env.TRACE === 0 && Math.floor(s.t) !== s.tr) { s.tr = Math.floor(s.t); console.log(`   ${s.tr}s x ${ac.x.toFixed(0)} z ${ac.z.toFixed(0)} ra ${ac.ra.toFixed(0)} ias ${ac.ias.toFixed(0)} vs ${ac.vs.toFixed(0)} hdg ${ac.hdg.toFixed(0)} p ${ac.pitch.toFixed(1)} b ${ac.roll.toFixed(0)} thr ${ac.ctl.throttle.toFixed(2)} fl ${ac.ctl.flapIndex} light ${s.atc.light} ap ${s.ap.on} ${s.ap.lat}/${s.ap.vert} ${s.ap.apprArmed} sel ${s.ap.hdgSel} ${s.ap.altSel} smoke ${(s.cabin.smoke||0).toFixed(2)}`); }
  s.endRes = s.item.end(s, s.st) || null;
}
const apOff = (s) => { s.ap.disengage(); s.ac._loop.thetaT = s.ac.pitch; s.ac._loop.phiT = s.ac.roll; };
/** Key Z. */
const keyZ = (s) => { const ac = s.ac; if (ac.copilot) { ac.copilot = null; ac._loop.thetaT = ac.pitch; ac._loop.phiT = ac.roll; return; } if (s.ap.on) return apOff(s); s.ap.engage(); s.ap.lat = 'HDG'; s.ap.hdgSel = ac.hdg; s.ap.vert = 'ALT'; s.ap.altSel = Math.round(ac.altFt / 100) * 100; s.ap.spdSel = Math.round(ac.ias / 5) * 5; };

function play(id, fn, o = {}) {
  const s = start(id, o.cfg), p = new Pilot(s), h = 1 / 60, T = o.T ?? 1500;
  while (s.t < T && !s.endRes) { if (!s.ac.crashed) fn(p, s, s.ac, s.st); step(s, h); if (s.ac.crashed && (s.dead = (s.dead || 0) + h) > (o.after ?? 3)) break; }
  s.hits = s.out.impacts?.length;
  const n = s.item.tasks.filter((t, i) => s.taskDone[i]).length; s.score = Math.round(n / s.item.tasks.length * 100);
  s.pass = !!s.endRes?.ok && !s.ac.crashed && s.score >= 60; s.r = s.out.report();
  s.line = `${id} ${s.pass ? 'PASS' : 'fail'} ${String(s.score).padStart(3)} t ${Math.round(s.t)} [${s.item.tasks.map((t, i) => (s.taskDone[i] ? 1 : 0)).join('')}] ${s.r.class}${s.ac.crashed ? ' CRASH ' + s.ac.crashReason : ''} | ${s.endRes?.text || 'NO END'}`;
  if (verbose) { console.log(s.line); if (process.env.DBG) { s.item.tasks.forEach((t, i) => { if (!s.taskDone[i]) console.log('     not done:', t.text); }); if (s.td) console.log('     nearest traffic m', s.sep?.toFixed(0)); if (s.td) console.log('     touchdown fpm', s.td.fpm?.toFixed(0), 'x', s.td.x?.toFixed(0), 'kt', s.td.kt?.toFixed(0), 'pitch', s.td.pitch?.toFixed(1)); console.log('    ', s.r.class, JSON.stringify(s.r.injuries), (s.r.findings || s.r.causes || []).map?.((c) => c.text || c).join(' / ')?.slice(0, 400)); console.log('     items', s.mon.items.map((i) => i.key).join(' ')); } }
  return s;
}

for (const id of Object.keys(GOOD)) {
  if (only && !only.includes(id)) continue;
  if (id === 'e31') { const n = play(id, GOOD[id], { cfg: { variant: 'none' } }); assert(n.pass && n.cabin.remainSeated && !n.cabin.evac.ordered, 'overrun without a fire: ' + n.line); }
  const g = play(id, GOOD[id], { cfg: { variant: 'fire' } }), [name, fn, check, o] = BAD[id], b = play(id, fn, o);
  rows.push([id, g, name, b]);
  try { assert(g.pass, 'the good pilot must pass'); assert(g.score >= 80, 'score ' + g.score); assert(!b.pass && check(b), 'the wrong way must have its consequence: ' + name); }
  catch (e) { console.log(g.line); console.log(b.line); if (!verbose) { console.error(`\n${id} ${byId(id).title}: ${e.message}`); process.exitCode = 1; } }
}

// ---------------------------------------------------------------------------- e6 and e13: the exercise waits for the order of the captain
{
  for (const [id, fly, order, wrong] of [['e6', ditch, 'Digit9', 'Digit0'], ['e13', nose, 'Digit0', 'Digit9']]) {
    if (only && !only.includes(id)) continue;
    let held = 0;
    const g = play(id, (p, s, a) => { fly(p, s, a); if (stop(s) && (id === 'e6' || !a.anyEngine)) p.after('o', 10, () => { held = s.endRes ? 0 : 1; s.press(order); }); });
    assert(held && g.pass, `${id}: waits for the order, then passes: ${g.line}`);
    const n = play(id, fly); assert(!n.pass && !n.ac.crashed && n.endRes, `${id}: no order, no pass: ${n.line}`);
    const w = play(id, (p, s, a) => { fly(p, s, a); if (stop(s) && (id === 'e6' || !a.anyEngine)) p.after('o', 4, () => { s.press(wrong); s.press(wrong); }); }); assert(!w.taskDone.at(-1) && w.endRes, `${id}: the wrong order is not "right": ${w.line}`);
  }
}

// ---------------------------------------------------------------------------- free flight: each failure gives a sign before it can hurt you
if (!only) for (const type of ['c172', 'a320']) {
  const usual = new Set(), jet = type === 'a320';
  const fly = (n) => {   // n = -1: the same flight without a failure. Its texts are not a sign.
    const s = start(jet ? 'e21' : 'e19'); s.item = { ...s.item, update() {}, end: () => null, tasks: [] }; s.said.length = 0; s.ac.sys.fuelSel = 'BOTH'; if (!jet) s.ac.fuelKg = 100; s.ac.placeInAir(-9000, -3000, 4000, 90, jet ? 250 : 100); if (s.ap.on) s.ap.disengage(); keyZ(s); s.ap.athr = true; s.ap.spdSel = jet ? 250 : 100;
    if (n >= 0) freeFailure(s, n);
    let sign = null, what = '', hurt = null;
    while (s.t < 300 && !s.ac.crashed) {
      if (s.t > 40 && s.t < 41) s.ap.altSel = 5500; if (s.t > 150 && s.t < 151) { s.ap.altSel = 5500; s.ap.spdSel = jet ? 210 : 80; } if (s.t > 230 && s.t < 230.02) { s.ac.ctl.flapIndex = 1; s.atc.request(); }   // normal work: climb, slow down, flaps, a radio call
      step(s, 1 / 60); const a = s.ac, texts = [...s.said.splice(0), ...buildWarnings(s).list.map((w) => w.text)]; assert(Number.isFinite(a.altFt + a.ias), `${type} ${n}: numbers`);
      if (n < 0) texts.forEach((t) => usual.add(t));
      const seen = texts.find((t) => !usual.has(t)) || (a.engines.some((e) => e.rough) && 'rough engine') || (Math.abs(a.rollInd - a.roll) > 5 && 'attitude drifts') || (Math.abs(a.altInd - a.altFt) > 100 && 'altitude is frozen') || (Math.abs(a.iasInd - a.ias) > 12 && 'the speed does not agree with pitch and power') || (s.t > 260 && a.surf.flapPos < 0.5 && 'the flaps do not move');
      if (sign === null && seen) { sign = s.t; what = seen; } if (hurt === null && (a.engines.some((e) => e.failed || !e.running) || a.crashed)) hurt = s.t;
    }
    return { sign, what, hurt, end: s.ac.crashReason || '' };
  };
  fly(-1);
  for (let n = 0; n < FREE_FAIL_COUNT[type]; n++) { const r = fly(n); if (verbose) console.log('free', type, n, 'sign', r.sign?.toFixed(1), r.what, '| hurt', r.hurt?.toFixed(1), r.end); assert(!r.end || (jet && n === 6), `${type} ${n}: ${r.end}`); assert(r.sign !== null, `${type} free failure ${n}: no sign for the pilot`); }
}
if (!process.exitCode) console.log(only ? 'partial run OK' : `SITUATIONS CHECK OK   ${rows.length} situations: ${rows.length} good flights pass, ${rows.length} wrong ways fail`);
