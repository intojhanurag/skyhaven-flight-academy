// Impacts, injuries, evacuation, class of the event, captain duties and the pilot record. No graphics.
// Run: npm test   (or: node test/outcome.mjs -v  to print every report)
import assert from 'node:assert';
import { Aircraft, Weather } from '../src/physics.js';
import { KT, FT } from '../src/aircraft-data.js';
import { ATC, Monitor, Callouts, Cabin } from '../src/monitor.js';
import { createOutcome, recordFlight, licenceStatus } from '../src/outcome.js';

const verbose = process.argv.includes('-v'), rows = [];

/** The same session object that main.js builds, without the screen. */
function session(type, o = {}) {
  const ac = new Aircraft(type), wx = new Weather({ windKt: 0, windDir: 90, ...o.wx });
  const s = { ac, wx, mode: o.mode || 'free', cfg: { mode: o.mode || 'free' }, t: 0, dt: 0, flags: { flew: true }, mayday: false, ai: null, said: [], toast() {}, banner(t) { s.said.push(t); }, radio(t) { s.said.push(t); }, crew(t) { s.said.push(t); }, gpws() {}, say() {}, item: null };
  s.atc = new ATC(s); s.mon = new Monitor(s); s.callouts = new Callouts(s); s.cabin = new Cabin(s);
  s.out = createOutcome({ type, mode: s.mode, seed: o.seed ?? 7, pax: o.pax ?? (type === 'a320' ? 150 : 1) });
  return s;
}
function tick(s, h = 1 / 60) {
  s.dt = h; s.t += h; const ac = s.ac; s.cabin.update(h);
  ac.step(h, s.wx); const evs = ac.events.splice(0);
  for (const e of evs) { if (e.type === 'touchdown') { s.flags.landed = true; s.mon.onEvent(e); } else if (e.type === 'damage') s.mon.onEvent(e); if (e.type === 'impact') s.imp.push(e); }
  if (!ac.crashed) { s.atc.update(h); s.mon.update(); s.callouts.update(); }
  feed(s, h, evs);
}
function feed(s, h, evs) {
  s.out.feed(h, { t: s.t, ac: s.ac, events: evs, seatBelt: s.cabin.seatBelt, cabinSecure: s.cabin.secure, braceCalled: s.cabin.braceCalled, evac: s.cabin.evac, remainSeated: s.cabin.remainSeated, cabinStatus: null, wx: s.wx, items: s.mon.items, unstable: s.mon._unstable, mayday: s.mayday, pan: s.pan });
}
/** Puts the wheels (or the belly) just above the surface, flies on, and returns the session with its report. */
function hit(name, type, o) {
  const s = session(type, o), ac = s.ac; s.imp = [];
  if (o.ground !== undefined) { ac.placeOnGround(o.x ?? 0, o.z ?? 0, 90); ac.readyToFly(); ac.ctl.parkBrake = false; ac.vel = [0, o.ground * KT, 0]; }
  else {
    ac.placeInAir(o.x ?? -900, o.z ?? 0, 13, 90, o.kt, { flapIndex: o.flap ?? (type === 'a320' ? 4 : 3), gearDown: o.gear ?? true });
    const low = (o.gear ?? true) ? ac.spec.gear.left[2] : 2.6; ac.pos[2] = -((o.gy ?? 0) + low + 0.05 + (o.up || 0));
    ac.setEuler(o.roll || 0, o.pitch ?? 5, 90); ac.vel[2] = o.fpm * FT / 60; ac.ctl.throttle = 0;
    for (const e of ac.engines) e.n = 0.06;
  }
  if (type === 'a320') ac.sys.seatbelts = o.sign ?? true;
  s.atc.clear.land = s.atc.clear.enter = s.atc.clear.taxi = true; if (o.ground === undefined) ac.airTime = 60;
  if (type === 'a320' && !o.noArm) ac.ctl.spoilersArmed = true;
  if (o.brace) s.cabin.braceCalled = -o.brace;
  o.pre?.(s);
  s.cabin.update(0); feed(s, 0, []);
  let stop = null;
  while (s.t < (o.T ?? 400)) {
    tick(s); o.each?.(s);
    if (ac.dead) { tick(s); break; }
    if (stop === null && s.cabin.stopped) stop = s.t;
    if (stop !== null) {
      if (o.evac !== undefined && s.t > stop + o.evac && !s.cabin.evac.ordered) { ac.sys.engMaster = [false, false]; ac.sys.mixture = false; if (s.t > stop + o.evac + 8 || o.now) { s.cabin.evacuate(); if (!s.cabin.evac.ordered) s.cabin.evacuate(); } }
      if (o.remain && s.t > stop + 5) s.cabin.remain();
      if (s.t > stop + (o.after ?? 200)) break;
    }
  }
  const r = s.r = s.out.report(), i = r.injuries;
  s.k = s.imp.map((e) => e.kind); s.main = s.imp.find((e) => e.kind === o.main) || s.imp[0]; s.fire = s.imp.find((e) => e.fire)?.fire || null; s.hurt = i.minor + i.serious + i.fatal;
  rows.push(`${name.padEnd(34)} ${r.class.padEnd(17)} ${r.damage.padEnd(11)} minor ${String(i.minor).padStart(3)}  serious ${String(i.serious).padStart(3)}  fatal ${String(i.fatal).padStart(3)}  fire ${s.fire ? s.fire.kind : 'no'}  [${s.k.join(', ')}]`);
  if (verbose) console.log('\n## ' + name + '\n' + JSON.stringify(r, null, 1));
  assert.equal(r.souls.total, r.souls.pilots + r.souls.cabinCrew + r.souls.passengers);
  assert(s.hurt <= r.souls.total && i.fatal >= 0, name + ': more people hurt than on board');
  assert(r.title && r.summary && r.probableCause && r.licence.text && r.timeline.length, name + ': the report has an empty field');
  assert(!/undefined|NaN|null/.test(JSON.stringify([r.title, r.summary, r.probableCause, r.contributing, r.timeline, r.survival])), name + ': bad text ' + JSON.stringify(r));
  return s;
}
const brake = (s) => { s.ac.ctl.brake = 1; };
const is = (s, kind) => assert(s.k.includes(kind), `expected ${kind}, got ${s.k}`);
process.on("uncaughtException", (e) => { console.log(rows.join("\n")); console.error(e.stack.split("\n").slice(0, 12).join("\n")); process.exit(1); });
let s, q;

// ---- landings
s = hit('normal landing 150 fpm', 'a320', { kt: 135, fpm: 150, each: brake, after: 5 });
assert.deepEqual(s.k, []); assert.equal(s.hurt, 0); assert.equal(s.r.class, 'normal', JSON.stringify(s.mon.items)); assert.equal(s.r.licence.action, 'none');
s = hit('firm landing 450 fpm', 'a320', { kt: 135, fpm: 450, each: brake, after: 5 });
assert.deepEqual(s.k, []); assert.equal(s.hurt, 0); assert(s.mon.items.some((i) => i.key === 'firm')); assert(['normal', 'occurrence'].includes(s.r.class));
s = hit('hard landing 900 fpm', 'a320', { kt: 135, fpm: 900, each: brake, after: 5 });
is(s, 'hard-landing'); assert(!s.fire && !s.ac.crashed); assert.equal(s.r.injuries.fatal, 0); assert(s.r.injuries.serious <= 1 && s.hurt <= 15); assert(['minor', 'substantial'].includes(s.r.damage)); assert(['incident', 'serious incident', 'accident'].includes(s.r.class));

// ---- gear collapse through the tank: the order counts
const G = { kt: 135, fpm: 1200, each: brake, main: 'gear-collapse', brace: 30 };
s = hit('gear collapse, order after 10 s', 'a320', { ...G, evac: 2 });
is(s, 'gear-collapse'); assert(s.main.g > 5 && s.main.tankOpen && s.main.fire.kind === 'trail' && s.main.survivable); assert.equal(s.r.class, 'accident'); assert.equal(s.r.damage, 'destroyed'); assert(s.r.injuries.fatal <= 10, 'fast order: ' + s.r.injuries.fatal);
q = hit('gear collapse, no order', 'a320', G);
assert(q.r.injuries.fatal >= s.r.injuries.fatal + 15, `no order must cost lives: ${q.r.injuries.fatal} against ${s.r.injuries.fatal}`); assert.equal(q.r.licence.action, 'suspended'); assert(q.r.contributing.some((c) => /did not order/.test(c)));
q = hit('gear collapse, no brace, order 10 s', 'a320', { ...G, brace: 0, evac: 2 }); assert(q.r.survival.some((c) => /brace/i.test(c)));

// ---- belly, nose, tail, wing, tyres
s = hit('belly landing done well', 'a320', { kt: 135, fpm: 180, gear: false, brace: 30, evac: 2, pre: (s) => { s.mon.allow.gearUp = true; } });
is(s, 'belly'); assert(!s.fire && !s.ac.crashed); assert.equal(s.r.injuries.fatal, 0); assert(s.r.injuries.serious <= 2);
s = hit('nose gear up', 'a320', { kt: 135, fpm: 150, brace: 30, remain: true, pre: (s) => { s.ac.fail.gearStuck = 'nose'; }, each: (s) => { const k = s.ac.gs / KT; s.ac.ctl.pitch = s.ac.onGround && k < 125 ? Math.min(0.5, 0.1 + (125 - k) * 0.01) : 0; s.ac.ctl.speedbrake = 1; s.ac.ctl.brake = k < 105 ? 0.5 : 0; }, after: 20 });
is(s, 'nose-gear'); assert(!s.fire && !s.ac.crashed); assert.equal(s.hurt, 0); assert.equal(s.r.licence.action, 'note');
s = hit('tail strike on rotation', 'a320', { ground: 105, x: -500, T: 25, pre: (s) => { const c = s.ac.ctl; c.flapIndex = 1; s.ac.surf.flapPos = 1; c.throttle = 1; s.atc.clear.takeoff = true; Object.assign(s.ac.sys.lights, { landing: true, strobe: true }); }, each: (s) => { s.ac.ctl.pitch = s.ac.ra < 60 ? 1 : 0; } });
is(s, 'tail-strike'); assert(!s.fire && !s.ac.crashed && s.ac.ra > 50, 'it flies on'); assert.equal(s.r.damage, 'substantial'); assert.equal(s.hurt, 0);
s = hit('wing tip, crosswind landing', 'a320', { kt: 135, fpm: 120, roll: 18, up: 0.9, pitch: 4, wx: { windKt: 12, windDir: 0 }, after: 5, each: (s) => { const a = s.ac, c = a.ctl, lim = (v) => Math.max(-1, Math.min(1, v)); c.roll = s.t < 1 ? 0.6 : lim(-a.roll * 0.06); c.yaw = lim((90 - a.hdg) * 0.1 - a.z * 0.01); c.brake = s.t > 3 ? 0.5 : 0; } });
is(s, 'wing-strike'); assert(!s.fire && !s.ac.crashed); assert.equal(s.hurt, 0); assert.equal(s.r.class, 'incident'); assert(/bank angle/i.test(s.r.probableCause));
s = hit('parking brake SET', 'a320', { kt: 135, fpm: 150, pre: (s) => { s.ac.ctl.parkBrake = true; }, after: 5 }); is(s, 'tyre-burst'); assert(!s.fire);

// ---- end of the runway
const O = { kt: 45, fpm: 60, pitch: 0, x: 1450, main: 'overrun' };
s = hit('overrun 40 kt, remain seated', 'a320', { ...O, remain: true, after: 30 });
is(s, 'overrun'); assert(!s.fire && !s.ac.crashed); assert.equal(s.hurt, 0); assert.equal(s.r.class, 'serious incident');
q = hit('overrun 40 kt, needless evacuation', 'a320', { ...O, evac: 3 });
assert(q.r.injuries.minor >= 1 && q.r.injuries.fatal === 0); assert(q.mon.items.some((i) => i.key === 'evacNeedless')); assert(!q.r.evacuation.needed);

// ---- high energy, water
s = hit('high energy', 'a320', { kt: 250, fpm: 6000, pitch: -20, up: 5 });
is(s, 'high-energy'); assert(!s.imp.at(-1).survivable && s.fire.kind === 'fireball'); assert.equal(s.r.injuries.fatal, s.r.souls.total);
const W = { kt: 120, gear: false, pitch: 11, x: 0, z: -9000, gy: -4, brace: 30, evac: 2, pre: (s) => { for (const e of s.ac.engines) { e.failed = true; e.running = false; } s.mayday = true; } };
s = hit('ditching 3 ft/s', 'a320', { ...W, fpm: 180 });
is(s, 'ditching'); assert(!s.fire); assert.equal(s.r.injuries.fatal, 0); assert(s.r.injuries.serious <= 2); assert.equal(s.r.class, 'accident');
q = hit('ditching 13 ft/s', 'a320', { ...W, fpm: 780 });
assert(q.hurt > s.hurt * 2 && q.r.injuries.minor >= 25 && q.r.injuries.serious >= 2 && q.r.injuries.fatal <= 5, 'US Airways 1549: 100 hurt, 5 badly, 0 dead; model ' + JSON.stringify(q.r.injuries));

// ---- Cessna
s = hit('C172 field landing 45 kt', 'c172', { kt: 45, fpm: 250, x: 0, z: -600, each: brake, after: 5, pre: (s) => { s.ac.engines[0].failed = true; s.ac.engines[0].running = false; s.mayday = true; } });
assert.equal(s.r.injuries.fatal + s.r.injuries.serious, 0); assert.notEqual(s.r.class, 'accident');
s = hit('C172 stall from 200 ft', 'c172', { kt: 50, fpm: 0, pitch: 18, up: 61, flap: 0, x: 0, z: -600, each: (s) => { s.ac.ctl.pitch = 1; } });
is(s, 'high-energy'); assert.equal(s.r.injuries.fatal, s.r.souls.total); assert(/stall/i.test(s.r.probableCause), s.r.probableCause);

// ---- taxi
const near = (s) => { if (s.t > 0.5) s.ac.collide({ what: 'aircraft', reason: 'Collision with a parked aircraft.', id: 'p1', x: s.ac.x + 15, z: s.ac.z + 15, mass: 60000 }); };
s = hit('taxi contact 10 kt', 'a320', { ground: 10, z: 190, each: near, remain: true, after: 20 });
is(s, 'taxi-contact'); assert(!s.fire); assert.equal(s.r.class, 'incident'); assert.equal(s.r.damage, 'minor'); assert.equal(s.r.injuries.serious + s.r.injuries.fatal, 0);
s = hit('runway collision 120 kt', 'a320', { ground: 120, each: near }); is(s, 'collision'); assert(s.r.injuries.fatal > 100);

// ---- turbulence: -0.8 g for one second, sign OFF and ON (the loads are given to the outcome engine directly)
function bump(sign, depress = false, seed = 3) {
  const s = session('a320', { seed }), ac = s.ac; ac.placeInAir(0, 0, 30000, 90, 280, { flapIndex: 0, gearDown: false }); ac.airTime = 60;
  for (let i = 0; i < 90 * 20; i++) { s.t += 0.05; ac.nz = i > 1700 && i < 1720 ? -0.8 : 1; s.out.feed(0.05, { t: s.t, ac, events: [], seatBelt: sign, cabinSecure: false, braceCalled: null, evac: { ordered: false, t: null }, cabinStatus: null, wx: s.wx, items: [], depress }); }
  const r = s.out.report(), i = r.injuries; rows.push(`${('turbulence -0.8 g, sign ' + (sign ? 'ON' : 'OFF')).padEnd(34)} ${r.class.padEnd(17)} ${r.damage.padEnd(11)} minor ${String(i.minor).padStart(3)}  serious ${String(i.serious).padStart(3)}  fatal ${String(i.fatal).padStart(3)}`); return r;
}
s = bump(false); q = bump(true);
assert(s.injuries.minor + s.injuries.serious >= 3 && s.injuries.fatal === 0, JSON.stringify(s.injuries)); assert(q.injuries.minor + q.injuries.serious <= 1); assert.equal(q.injuries.serious, 0); assert(/sign was OFF/.test(s.probableCause));
// e11: the pressure is the main cause for every seed, also when the dive hurts people; the sign that was OFF is still a mistake
for (let k = 1; k < 9; k++) { const r = bump(false, true, k); assert.equal(r.title, 'Loss of cabin pressure'); assert(/cabin pressure/.test(r.probableCause), r.probableCause); assert(r.contributing.some((c) => /not in their belts/.test(c)), JSON.stringify(r.contributing)); }

// ---- captain duties
s = session('a320'); s.imp = []; s.ac.placeOnGround(-1440, 98, 0); s.ac.readyToFly(); s.ac.ctl.parkBrake = true; s.flags.flew = false; s.atc.reset('taxi');
for (let i = 0; i < 60; i++) tick(s);
assert(!s.cabin.secure); assert.equal(s.cabin.prompt()?.key, '7'); s.cabin.call();
let t0 = s.t; while (!s.cabin.secure && s.t < 200) tick(s); assert(s.t - t0 > 20 && s.t - t0 < 60, 'cabin secure after ' + (s.t - t0)); assert(s.said.includes('Cabin secure.'));
s.ac.sys.seatbelts = false; for (let i = 0; i < 60 * 8; i++) tick(s); assert(!s.cabin.secure, 'sign OFF: people stand up'); assert.equal(s.cabin.prompt()?.key, ';');
s.cabin.evacuate(); assert(!s.cabin.evac.ordered, 'no reason: the first press asks again'); s.cabin.evacuate(); assert(s.cabin.evac.ordered);
s = session('a320'); s.imp = []; s.ac.placeOnGround(-1200, 98, 90); s.ac.readyToFly(); s.flags.flew = false; s.atc.reset('lineup'); s.atc.clear.takeoff = true; tick(s);
s.ac.placeOnGround(-1300, 0, 90); s.ac.ctl.parkBrake = false; s.ac.ctl.spoilersArmed = true; s.ac.ctl.flapIndex = 1; s.ac.ctl.throttle = 1; Object.assign(s.ac.sys.lights, { landing: true, strobe: true });
while (s.t < 60 && s.ac.ias < 60) tick(s);
assert(s.mon.items.some((i) => i.key === 'cabinTO'), 'take-off before cabin secure: ' + JSON.stringify(s.mon.items)); assert(s.out.state.crewStanding);
s.atc.pan(); assert(s.pan && !s.mayday);

// ---- pilot record
const data = { flights: [], hours: {} }, rep = (r, mode, id, pass) => ({ ...r, session: { mode, id, pass, date: '2026-01-01 10:00' } });
const bad = hit('gear collapse, no order (record)', 'a320', G).r, ok = hit('normal landing (record)', 'a320', { kt: 135, fpm: 150, each: brake, after: 3 }).r;
recordFlight(data, rep(ok, 'free')); assert.equal(data.safety.flights, 1); assert.equal(data.safety.passengersSafe, 150); assert.equal(licenceStatus(data).state, 'valid');
recordFlight(data, rep(bad, 'free')); assert.equal(licenceStatus(data).a320.state, 'suspended'); assert.equal(licenceStatus(data).c172.state, 'valid'); assert.equal(data.safety.events.length, 1); assert.equal(data.safety.passengersSafe, 150);
recordFlight(data, rep(ok, 'free')); recordFlight(data, rep(ok, 'lesson', 'l11', true)); assert.equal(licenceStatus(data).state, 'suspended', 'normal flights do not give it back');
recordFlight(data, rep(ok, 'exam', 'x2', true)); assert.equal(licenceStatus(data).state, 'valid'); assert.equal(data.safety.events.length, 1, 'the event stays in the record'); assert.deepEqual(data.flights, []);
const inc = hit('hard, then recheck', 'a320', { ...O, remain: true, after: 10 }).r; recordFlight(data, rep(inc, 'free')); assert.equal(licenceStatus(data).state, 'recheck'); assert.deepEqual(licenceStatus(data).a320.need, { kind: 'lesson', id: 'l11' }); recordFlight(data, rep(ok, 'lesson', 'l11', true)); assert.equal(licenceStatus(data).state, 'valid');

console.log(rows.join('\n')); console.log('\nOUTCOME CHECK OK');
