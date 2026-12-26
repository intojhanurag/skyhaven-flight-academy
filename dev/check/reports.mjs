// Real flights without the screen, for the checks of the report screens: the same runs as test/outcome.mjs. No graphics.
import { Aircraft, Weather } from '../../src/physics.js';
import { KT, FT } from '../../src/aircraft-data.js';
import { ATC, Monitor, Callouts, Cabin } from '../../src/monitor.js';
import { createOutcome } from '../../src/outcome.js';

function session(type, o) {
  const s = { ac: new Aircraft(type), wx: new Weather({ windKt: 0, windDir: 90, ...o.wx }), mode: 'free', cfg: { mode: 'free' }, t: 0, dt: 0, flags: { flew: true }, mayday: false, ai: null, toast() {}, banner() {}, radio() {}, crew() {}, gpws() {}, say() {}, item: null };
  s.atc = new ATC(s); s.mon = new Monitor(s); s.callouts = new Callouts(s); s.cabin = new Cabin(s);
  s.out = createOutcome({ type, mode: 'free', seed: o.seed ?? 7, pax: o.pax ?? (type === 'a320' ? 150 : 1) });
  return s;
}
function tick(s, h = 1 / 60) {
  s.dt = h; s.t += h; const ac = s.ac; s.cabin.update(h); ac.step(h, s.wx);
  const evs = ac.events.splice(0);
  for (const e of evs) { if (e.type === 'touchdown') { s.flags.landed = true; s.mon.onEvent(e); } else if (e.type === 'damage') s.mon.onEvent(e); }
  if (!ac.crashed) { s.atc.update(h); s.mon.update(); s.callouts.update(); }
  feed(s, h, evs);
}
const feed = (s, h, evs) => s.out.feed(h, { t: s.t, ac: s.ac, events: evs, seatBelt: s.cabin.seatBelt, cabinSecure: s.cabin.secure, braceCalled: s.cabin.braceCalled, evac: s.cabin.evac, remainSeated: s.cabin.remainSeated, cabinStatus: null, wx: s.wx, items: s.mon.items, unstable: s.mon._unstable, mayday: s.mayday, pan: s.pan });
function fly(type, o) {
  const s = session(type, o), ac = s.ac;
  if (o.ground !== undefined) { ac.placeOnGround(o.x ?? 0, o.z ?? 0, 90); ac.readyToFly(); ac.ctl.parkBrake = false; ac.vel = [0, o.ground * KT, 0]; }
  else {
    ac.placeInAir(o.x ?? -900, o.z ?? 0, 13, 90, o.kt, { flapIndex: o.flap ?? (type === 'a320' ? 4 : 3), gearDown: o.gear ?? true });
    const low = (o.gear ?? true) ? ac.spec.gear.left[2] : 2.6; ac.pos[2] = -((o.gy ?? 0) + low + 0.05 + (o.up || 0));
    ac.setEuler(o.roll || 0, o.pitch ?? 5, 90); ac.vel[2] = o.fpm * FT / 60; ac.ctl.throttle = 0; for (const e of ac.engines) e.n = 0.06;
  }
  if (type === 'a320') ac.sys.seatbelts = true;
  s.atc.clear.land = s.atc.clear.enter = s.atc.clear.taxi = true; if (o.ground === undefined) ac.airTime = 60;
  if (type === 'a320') ac.ctl.spoilersArmed = true;
  if (o.brace) s.cabin.braceCalled = -o.brace;
  o.pre?.(s); s.cabin.update(0); feed(s, 0, []);
  let stop = null;
  while (s.t < 400) {
    tick(s); o.each?.(s);
    if (ac.dead) { tick(s); break; }
    if (stop === null && s.cabin.stopped) stop = s.t;
    if (stop === null) continue;
    if (o.evac !== undefined && s.t > stop + o.evac && !s.cabin.evac.ordered) { ac.sys.engMaster = [false, false]; ac.sys.mixture = false; if (s.t > stop + o.evac + 8) { s.cabin.evacuate(); if (!s.cabin.evac.ordered) s.cabin.evacuate(); } }
    if (o.remain && s.t > stop + 5) s.cabin.remain();
    if (s.t > stop + (o.after ?? 200)) break;
  }
  return { report: s.out.report(), score: s.mon.score, result: s.mon.result(75) };
}
const each = (s) => { s.ac.ctl.brake = 1; }, dead = (s) => { for (const e of s.ac.engines) { e.failed = true; e.running = false; } s.mayday = true; };
const near = (s) => { if (s.t > 0.5) s.ac.collide({ what: 'aircraft', reason: 'Collision with a parked aircraft.', id: 'p1', x: s.ac.x + 15, z: s.ac.z + 15, mass: 60000 }); };
const G = { kt: 135, fpm: 1200, each, brace: 30 }, O = { kt: 45, fpm: 60, pitch: 0, x: 1450 }, W = { kt: 120, gear: false, pitch: 11, x: 0, z: -9000, gy: -4, brace: 30, evac: 2, pre: dead };
export const CASES = {   // the first five are the flights of the design pictures
  normal: ['a320', { kt: 135, fpm: 150, each, after: 5 }], incident: ['a320', { kt: 135, fpm: 840, seed: 10, each, after: 5 }], collapse: ['a320', { ...G, evac: 2 }], fatal: ['a320', { kt: 250, fpm: 6000, pitch: -20, up: 5 }], overrun: ['a320', { ...O, remain: true, after: 10 }],
  occurrence: ['a320', { kt: 135, fpm: 450, each, after: 5 }], noorder: ['a320', G], belly: ['a320', { kt: 135, fpm: 180, gear: false, brace: 30, evac: 2, pre: (s) => { s.mon.allow.gearUp = true; } }],
  nose: ['a320', { kt: 135, fpm: 150, brace: 30, remain: true, pre: (s) => { s.ac.fail.gearStuck = 'nose'; }, each: (s) => { const k = s.ac.gs / KT; s.ac.ctl.pitch = s.ac.onGround && k < 125 ? Math.min(0.5, 0.1 + (125 - k) * 0.01) : 0; s.ac.ctl.brake = k < 105 ? 0.5 : 0; }, after: 20 }],
  wing: ['a320', { kt: 135, fpm: 120, roll: 18, up: 0.9, pitch: 4, wx: { windKt: 12, windDir: 0 }, after: 5, each: (s) => { const a = s.ac, c = a.ctl, lim = (v) => Math.max(-1, Math.min(1, v)); c.roll = s.t < 1 ? 0.6 : lim(-a.roll * 0.06); c.yaw = lim((90 - a.hdg) * 0.1 - a.z * 0.01); c.brake = s.t > 3 ? 0.5 : 0; } }],
  tyres: ['a320', { kt: 135, fpm: 150, pre: (s) => { s.ac.ctl.parkBrake = true; }, after: 5 }], needless: ['a320', { ...O, evac: 3 }], ditch: ['a320', { ...W, fpm: 780 }], taxi: ['a320', { ground: 10, z: 190, each: near, remain: true, after: 20 }], collision: ['a320', { ground: 120, each: near }],
  c172normal: ['c172', { kt: 60, fpm: 120, each, after: 5 }], c172field: ['c172', { kt: 45, fpm: 250, x: 0, z: -600, each, after: 5, pre: dead }], c172hard: ['c172', { kt: 60, fpm: 700, each, after: 5 }], c172gear: ['c172', { kt: 60, fpm: 1100, each, after: 60, pax: 2 }], c172stall: ['c172', { kt: 50, fpm: 0, pitch: 18, up: 61, flap: 0, x: 0, z: -600, each: (s) => { s.ac.ctl.pitch = 1; } }],
};
const done = {};
export const run = (name) => structuredClone(done[name] ??= fly(...CASES[name]));
