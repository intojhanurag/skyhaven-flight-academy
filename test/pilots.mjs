// The scripted pilots of the 20 situations. One set of hands for both checks: test/situations.mjs (Node) and dev/check/situations.mjs (the real game in a browser).
// They move the yoke, the throttle and the switches, and press the same keys as a player: s.press('KeyM').
import { wrap180 } from '../src/physics.js';
import { approachGeometry } from '../src/airport.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------------------- the pilot: hands on yoke, throttle and switches
export class Pilot {
  constructor(s) { this.s = s; this.did = {}; this.i = 0; }
  once(k, fn) { if (!this.did[k]) { this.did[k] = this.s.t || 1e-3; fn(); } }
  /** Does it once, `after` seconds after the first call with this key. */
  after(k, secs, fn) { this.did['w' + k] ??= this.s.t; if (this.s.t - this.did['w' + k] >= secs) this.once(k, fn); }
  sw(id, v = true) { this.s.sw.find((w) => w.id === id).set(v); }
  /** Hold a pitch and a bank with the yoke or the side-stick. */
  fly(p, b) {
    const ac = this.s.ac, c = ac.ctl;
    if (ac.type === 'a320') { c.pitch = clamp((p - ac._loop.thetaT) * 0.5, -1, 1); if (ac.onGround) c.pitch = clamp((p - ac.pitch) * 0.1, -0.5, 0.6); c.roll = clamp((b - ac._loop.phiT) * 0.2, -1, 1); return; }
    const e = p - ac.pitch; this.i = clamp(this.i + e * 0.0012, -0.6, 0.6); c.pitch = clamp(e * 0.06 - ac.w[1] * 1.2 + this.i, -1, 1); c.roll = clamp((b - ac.roll) * 0.03 - ac.w[0] * 0.4, -1, 1);
  }
  hdg(h, max = 20) { return clamp(wrap180(h - this.s.ac.hdg) * 1.2, -max, max); }
  alt(ft) { const a = this.s.ac; return clamp((ft - a.altFt) * 0.02 - a.vs * 0.005 + 2.5, -7, 9); }
  speed(kt) { const c = this.s.ac.ctl, a = this.s.ac; c.throttle = clamp(c.throttle + clamp((kt - a.ias) * 0.0025 - a.accelKt * 0.006, -0.008, 0.008), 0, 1); }
  thr(v) { const c = this.s.ac.ctl; c.throttle = clamp(c.throttle + clamp(v - c.throttle, -0.0075, 0.0075), 0, 1); }   // the speed of the key: 0.42 per second
  /** Feet: keep the runway. */
  steer() { const a = this.s.ac, k = 1 / (1 + a.qbar / (a.type === 'a320' ? 2500 : 500)); a.ctl.yaw = clamp((-0.035 * a.z + 0.09 * wrap180(90 - a.hdg) - 2.5 * a.w[2]) * (0.35 + 0.65 * k), -1, 1); a.ctl.roll = 0; }
  /** Final approach by hand, flare, brake. */
  land(kt, o = {}) {
    const s = this.s, a = s.ac, jet = a.type === 'a320', g = approachGeometry('09', a.x, a.y - a.spec.cgHeight, a.z), c = a.ctl;
    if (a.onGround) { c.throttle = 0; this.steer(); c.pitch = o.nose ? o.nose(a) : jet ? 0 : 0.1; if (jet && !o.noReverse) c.reverse = a.gs > 30 ? 1 : 0; c.brake = a.gearWow[0] || o.nose ? (o.brake ?? (jet ? 0.6 : a.gs < 26 ? 0.6 : 0)) : 0; return; }
    const bank = clamp(-g.xtk * (jet ? 0.2 : 0.25) - wrap180(a.track - 90) * (jet ? 1.5 : 1.2), -12, 12), fl = jet ? 60 : 20;
const err = a.y - a.spec.cgHeight - Math.max(0, g.dist) * Math.tan(3 * Math.PI / 180), vT = clamp(-a.gs * 5.31 - err * (jet ? 40 : 25), jet ? -1100 : -900, 0);   // 3 degree path: feet per minute = knots x 5.3
    if (a.ra > fl) { this.fly(clamp(a.pitch + clamp((vT - a.vs) * (jet ? 0.005 : 0.01), -2, 2), -7, 7), bank); this.speed(kt); return; }
    const v = Math.max(-(jet ? 90 + a.ra * 12 : 50 + a.ra * 22), -900), want = a.pitch + clamp((v - a.vs) * (jet ? 0.006 : 0.012), -1.5, jet ? 3 : 1.5);   // sink rate that gets smaller with the height
    this.fly(clamp(want, 0, o.maxPitch ?? (jet ? 8 : 10)), clamp(bank, -3, 3)); this.thr(jet ? (a.ra < 22 ? 0 : c.throttle) : 0); a.ctl.yaw = clamp(0.05 * wrap180(90 - a.hdg), -0.4, 0.4);
  }
  /** A320: autopilot to the ILS of runway 09 from the north-west or on the final, then by hand. */
  ils(o = {}) {
    const s = this.s, a = s.ac, ap = s.ap, c = a.ctl, kt = o.kt ?? 137;
    if (this.did.hand) return this.land(kt, o);
    if (!ap.on) { if (this.did.appr) { this.did.hand = true; return this.land(kt, o); } s.press('KeyZ'); ap.athr = true; }
    ap.altSel = Math.min(ap.altSel, o.alt ?? 3000); if (ap.vert !== 'GS') ap.vert = 'ALT';
    if (!ap.locCaptured) {
      if (a.x > -20500) { ap.hdgSel = 270; ap.spdSel = c.flapIndex ? 185 : o.fast ?? 240; }
      else if (a.z < -5200) { ap.hdgSel = 180; ap.spdSel = 200; } else { ap.hdgSel = 120; ap.spdSel = 180; this.once('appr', () => ap.armApproach('09')); }
      if (Math.abs(a.z) < 600) { ap.hdgSel = 90; this.once('appr', () => ap.armApproach('09')); }
    }
    c.speedbrake = !ap.gsCaptured || a.ra > 1200 ? clamp((a.ias - ap.spdSel - 8) / 15, 0, 1) : 0;
    const f = (n, v) => { if (c.flapIndex < n && a.ias < v) c.flapIndex++; };
    if (a.z > -7000 && a.x < -9000 || ap.locCaptured) { f(1, 225); f(2, 195); }
    if (ap.locCaptured) { ap.spdSel = ap.gsCaptured ? kt : 165; if (ap.gsCaptured || a.x > -17500) { if (!o.noGear) c.gearDown = true; f(3, 180); f(4, 172); } if (!o.noArm) c.spoilersArmed = true; }
  }
  /** Overhead panel after the stop. */
  shut() { this.after('off', 2, () => { this.sw('eng1', false); this.sw('eng2', false); this.s.ac.ctl.parkBrake = true; }); }
}
export const stop = (s) => s.cabin.stopped;
/** The C172 circuit: downwind to final. */
function circuit(p, s, a) { const g = approachGeometry('09', a.x, a.y - 1.1, a.z); if (!p.did.base) { p.fly(p.alt(1013), p.hdg(270 - clamp((a.z + 1900) * -0.05, -15, 15))); p.speed(85); if (a.x < -3700) p.did.base = s.t; return; }
  if (!p.did.fin) { p.fly(p.alt(850), p.hdg(180)); p.speed(75); a.ctl.flapIndex = 1; if (a.z > -330) p.did.fin = s.t; return; } if (Math.abs(wrap180(a.hdg - 90)) > 25) { p.fly(p.alt(780), p.hdg(90, 25)); p.speed(72); return; } a.ctl.flapIndex = 3; p.land(65); }

// ---------------------------------------------------------------------------- how a good pilot does it, and how a bad one does
const climb = (p, a, kt = 70) => p.fly(clamp(8 + (a.ias - kt) * 0.6, 0, 11), p.hdg(90, 10));
const roll = (p, a, vr, up) => { a.ctl.parkBrake = false; if (a.onGround) { p.thr(1); p.steer(); if (a.ias > vr) p.fly(up, 0); else a.ctl.pitch = 0; return true; } a.ctl.yaw = 0; return false; };
export const GOOD = {
  e15(p, s, a, st) { if (st.togaRa === undefined && !(a.ra < 380)) { p.land(66); return; } p.thr(1); climb(p, a, 66); if (a.vs > 300) p.after('f', 1, () => { a.ctl.flapIndex = 2; }); if (s.atc.goingAround) p.once('ga', () => s.press('Enter')); },
  e16(p, s, a, st) { if (st.active) p.did.t ??= s.t; const w = p.did.t && s.t > p.did.t + 3; p.fly(p.alt(1800), w ? (st.back || Math.abs(wrap180(90 - a.hdg)) < 60 ? p.hdg(90, 20) : -20) : p.hdg(270)); p.speed(95); },
  e17(p, s, a, st) { if (roll(p, a, 55, 8)) return; if (a.altFt < 1150) { climb(p, a, 74); p.thr(1); return; } p.fly(p.alt(1200), p.hdg(90)); p.speed(76); if (st.trimmed) p.after('d', 2, () => p.sw('door', true)); },
  e18(p, s, a, st) {
    if (!st.active) { p.fly(p.alt(2100), p.hdg(90)); p.speed(100); return; } p.after('m', 6, () => s.press('KeyM'));
    if (a.onGround) { p.steerless = true; a.ctl.yaw = 0; a.ctl.pitch = 0.4; a.ctl.roll = 0; a.ctl.brake = a.gearWow[0] ? 0.7 : 0; if (stop(s)) p.sw('battery', false); return; }
    p.after('s', 14, () => { p.sw('mixture', false); p.sw('magnetos', false); p.sw('fuelShutoff', true); }); if (a.ra < 600) p.once('d', () => p.sw('door', false)); if (a.ra < 450) a.ctl.flapIndex = 3;
    a.ctl.throttle = 0; const kt = a.ctl.flapIndex ? 64 : 68, b = a.z < 5400 && a.x < 7600 ? p.hdg(125) : p.hdg(90, 15);
    if (a.ra > 28) p.fly(clamp(-4 + (a.ias - kt) * 0.7, -9, 5), b); else p.fly(clamp(a.pitch + (-(40 + a.ra * 22) - a.vs) * 0.012, 0, 11), 0);
  },
  e19(p, s, a, st) { if (!a.engines[0].running) p.fly(clamp(-3 + (a.ias - 68) * 0.5, -8, 6), 0); else { p.fly(p.alt(2800), 0); p.speed(95); } if (!a.engines[0].running) p.after('x', 5, () => { p.sw('fuelSel'); p.sw('fuelSel'); p.sw('fuelPump', true); }); },
  e20(p, s, a, st) { if (!st.active) return p.land(65); p.did.a ??= s.t; if (s.t > p.did.a + 0.8) p.thr(1); p.fly(clamp(6 + (a.ias - 60) * 0.5, 2, 9), 0); if (a.onGround) p.steer(); if (a.vs > 300 && a.ra > 60) { p.once('f', () => { a.ctl.flapIndex = 2; }); if (s.atc.goingAround) p.once('g', () => s.press('Enter')); } },
  e21(p, s, a, st) { if (!st.active) return; p.after('p', 5, () => s.press('Backslash')); p.after('b', 8, () => { a.sys.seatbelts = true; }); p.after('c', 12, () => s.press('Digit7')); p.ils(); },
  e22(p, s, a, st) { if (!st.active) return; p.after('k', 4, () => p.sw('masks')); p.after('m', 8, () => s.press('KeyM')); p.after('c', 25, () => s.press('Digit7')); if (s.t < st.t0 + 10) return; p.ils(); if (stop(s) && s.flags.landed) { p.shut(); p.after('e', 6, () => s.press('Digit9')); } },
  e23(p, s, a, st) { if (!st.active) return; if (s.t < st.t0 + 4) return; p.once('z', () => { s.press('KeyZ'); s.ap.athr = false; }); p.after('p', 20, () => s.press('Backslash')); if (s.t < st.t0 + 30) { p.fly(10, 0); p.thr(0.84); } else { p.fly(clamp(3 - a.vs * 0.004, 0, 6), 0); p.thr(0.5); } },
  e24(p, s, a, st) { if (a.onGround && !s.flags.flew) { roll(p, a, 138, 12); return; } if (!p.did.up) { a.ctl.yaw = 0; p.fly(a.altFt < 2200 ? 13 : 8, 0); p.thr(a.altFt < 1500 ? 1 : 0.8); if (a.vs > 500) a.ctl.gearDown = false; if (a.ias > 195) a.ctl.flapIndex = 0; if (a.altFt > 2600) { p.did.up = s.t; s.press('KeyZ'); s.ap.athr = true; s.ap.altSel = 3000; s.ap.spdSel = 220; s.ap.hdgSel = 90; } return; }
    p.after('p', 5, () => s.press('Backslash')); if (!p.did.dw) { if (a.z > -7000) s.ap.hdgSel = 0; else { s.ap.hdgSel = 270; p.did.dw = 1; } return; } p.ils({ maxPitch: 6.5 }); },
  e25(p, s, a, st) { const R = s.tcas.ra; if (R) { if (s.t > R.t0 + 1.5 && s.ap.on) s.press('KeyZ'); if (!s.ap.on) { p.fly(clamp(a.pitch + (R.vsT + 150 - a.vs) * 0.004, -5, 10), 0); p.speed(250); } p.after('r', 6, () => s.press('Enter')); } else if (s.tcas.done) { p.after('c', 3, () => s.press('Enter')); if (!s.ap.on) { s.press('KeyZ'); s.ap.athr = true; s.ap.altSel = 4000; s.ap.spdSel = 250; } } },
  e26(p, s, a, st) { if (!st.active) { a.ctl.parkBrake = false; p.thr(1); p.steer(); return; } p.did.r ??= s.t; if (s.t > p.did.r + 0.8) { p.thr(0); if (a.ctl.throttle < 0.03) a.ctl.reverse = a.gs > 5 ? 1 : 0; a.ctl.brake = 1; } p.steer(); if (stop(s)) p.after('b', 2, () => { a.ctl.parkBrake = true; s.press('Digit0'); }); },
  e27(p, s, a, st) { circuit(p, s, a); if (st.active) { p.after('e', 3, () => s.press('Enter')); p.after('2', 10, () => p.sw('com2')); p.after('7', 14, () => p.sw('xpdr76')); } },
  e28(p, s, a, st) { const h = 90; if (st.on && st.n === 4) { p.fly(p.alt(3200), p.hdg(h)); } else p.fly(p.alt(3000), p.hdg(h)); p.speed(100); if (!st.on) return;
    if (st.n === 1) p.after('a1', 5, () => p.sw('alternator', false)), p.after('a2', 7, () => p.sw('alternator', true)), p.after('a3', 11, () => { p.sw('alternator', false); p.sw('landing', false); p.sw('pitotHeat', false); p.sw('strobe', false); });
    if (st.n === 2) p.after('m', 8, () => p.sw('magSel')); if (st.n === 4) p.after('s', 20, () => p.sw('altStatic')); },
  e29(p, s, a, st) { if (!st.active) return; p.after('k', 4, () => p.sw('masks')); p.after('m', 8, () => s.press('KeyM')); p.after('c', 25, () => s.press('Digit7')); if (s.t < st.t0 + 12) return; p.ils(); if (stop(s) && s.flags.landed) { p.shut(); p.after('e', 8, () => { if (s.cabin.smoke > 0.12) s.press('Digit9'); else s.press('Digit0'); }); } },
  e30(p, s, a, st) { if (!st.active) return; p.after('b', 3, () => { a.sys.seatbelts = true; }); p.after('c', 6, () => s.press('Digit7')); s.ap.spdSel = 250; if (st.hit && s.t > st.hit + 12 && s.cabin.prompt()?.key === '7') s.press('Digit7'); },
  e31(p, s, a, st) { a.ctl.brake = 1; a.ctl.reverse = 1; p.steer(); if (a.x > 1450) a.ctl.pitch = 0.3; if (stop(s)) { p.shut(); p.after('m', 4, () => s.press('KeyM')); p.after('e', 12, () => { if (s.cabin.fire) s.press('Digit9'); else s.press('Digit0'); }); } },
  e32(p, s, a, st) { const c = a.ctl; p.after('g1', 2, () => { c.gearDown = true; }); p.after('g2', 9, () => { c.gearDown = false; }); p.after('g3', 12, () => { c.gearDown = true; }); if (st.active) { p.after('gg', 6, () => p.sw('gravityGear')); p.after('m', 9, () => s.press('KeyM')); p.after('c', 12, () => s.press('Digit7')); }
    if (a.ra < 800 && a.ra > 100) p.once('br', () => s.press('Digit8')); if (a.ias < 172) c.flapIndex = Math.max(c.flapIndex, 3); if (a.ias < 160) c.flapIndex = 4; c.spoilersArmed = false; if (a.onGround) { c.throttle = 0; p.steer(); c.pitch = 0; } else p.land(135, { noReverse: true }); if (stop(s)) { p.shut(); p.after('e', 5, () => s.press('Digit9')); } },
  e33(p, s, a, st) { if (!st.active) return; if (a.copilot) { p.after('z', 4, () => s.press('KeyZ')); return; } if (!p.did.ap) { p.fly(clamp(2.5 + (3000 - a.altFt) * 0.01, 0, 6), 0); p.after('apw', 5, () => { p.did.ap = 1; }); return; } p.after('c', 4, () => s.press('Digit7')); p.after('m', 10, () => s.press('KeyM')); p.ils(); },
  e34(p, s, a, st) { if (!st.gate) { p.land(150); return; } p.thr(1); p.fly(15, p.hdg(90, 8)); p.after('f', 2, () => { a.ctl.flapIndex = 3; }); if (a.vs > 500 && a.pitch > 8) p.after('g', 1, () => { a.ctl.gearDown = false; }); if (s.atc.goingAround) p.once('t', () => s.press('Enter')); },
};
const crashLike = (s) => s.ac.crashed || s.endRes?.ok === false || s.score < 60;
/** Wrong ways: [name, pilot, check(s), options]. */
export const BAD = {
  e15: ['lands from the unstable approach', (p, s, a) => { p.land(66); }, (s) => !s.pass && (s.ac.crashed || /unstable/.test(s.endRes?.text)), ],
  e16: ['flies on into the cloud', (p, s, a) => { p.fly(p.alt(1800), p.hdg(270)); p.speed(95); }, (s) => !s.pass && /cloud/.test(s.endRes?.text)],
  e17: ['reaches for the door and forgets to fly', (p, s, a, st) => { if (!st.active) return GOOD.e17(p, s, a, st); p.sw('door', true); p.fly(16, 25); }, (s) => !s.pass && (s.ac.crashed || s.st.slow)],
  e18: ['stretches the glide', (p, s, a, st) => { GOOD.e18(p, s, a, st); if (st.active && a.ra < 700 && a.ra > 25) p.fly(16, 0); }, (s) => !s.pass && (s.ac.crashed || s.st.stall)],
  e19: ['never looks at the fuel', (p, s, a, st) => { if (a.onGround) { a.ctl.pitch = 0.3; a.ctl.brake = 1; return; } if (a.engines[0].running) { p.fly(p.alt(3000), 0); p.speed(95); } else p.fly(a.ra > 30 ? clamp(-3 + (a.ias - 68) * 0.5, -8, 6) : 8, 0); }, (s) => !s.pass && s.ac.tanks[1] > 50 && !s.ac.anyEngine],
  e20: ['pushes the nose down after the gust', (p, s, a, st) => { if (!st.active) return p.land(65); a.ctl.throttle = 0; p.fly(a.ra > 3 ? -7 : 2, 0); if (a.onGround) { p.steer(); a.ctl.brake = 0.5; } }, (s) => !s.pass && (s.st.nose || s.st.push || s.ac.crashed)],
  e21: ['no call, cabin not ready, too fast', (p, s, a, st) => { if (st.active) { p.ils({ fast: 300 }); } }, (s) => s.score < 100 && !s.taskDone[0] && !s.taskDone[2]],
  e22: ['flies on with the checklist', (p, s, a, st) => { if (st.active) p.after('k', 4, () => p.sw('masks')); }, (s) => s.ac.crashed && s.r.injuries.fatal > 100, { T: 1100 }],
  e23: ['follows the speed on the screen', (p, s, a, st) => { if (!st.active) return; p.once('z', () => { s.press('KeyZ'); s.ap.athr = false; }); p.thr(0.1); p.fly(clamp(8 + (a.iasInd - 250) * 0.3, 6, 24), 0); }, (s) => !s.pass && (s.st.stall || s.ac.crashed)],
  e24: ['climbs to cruise with the damaged tail', (p, s, a, st) => { if (a.onGround) { roll(p, a, 138, 12); return; } a.ctl.yaw = 0; if (a.ra > 60) a.ctl.gearDown = false; if (a.ias > 195) a.ctl.flapIndex = 0; p.fly(clamp(9 + (a.ias - 250) * 0.1, 7, 11), 0); p.thr(0.9); }, (s) => s.flags.cabin && !s.taskDone[1], { T: 420 }],
  e25: ['follows the controller', (p, s, a, st) => { if (st.say) { if (s.ap.on) s.press('KeyZ'); p.fly(a.altFt > 3100 ? clamp(a.pitch + (-1800 - a.vs) * 0.004, -6, 6) : p.alt(3000), 0); p.speed(250); } }, (s) => !s.pass && (s.ac.crashed || s.tcas.done?.wrong || s.tcas.ra?.wrong) && s.mon.items.some((i) => i.key === 'tcasWrong')],
  e26: ['does not stop', (p, s, a, st) => { a.ctl.parkBrake = false; p.thr(1); p.steer(); if (a.ias > 150) p.fly(8, 0); }, (s) => !s.pass && (s.ac.crashed || s.st.flew)],
  e27: ['forgets 7600 and lands against the red light', (p, s, a, st) => circuit(p, s, a), (s) => !s.pass && s.st.light === 'red' && s.mon.items.some((i) => i.key === 'redLight')],
  e28: ['does nothing', (p, s, a, st) => { p.fly(p.alt(3000), p.hdg(90)); p.speed(100); if (st.n === 3 && st.on) p.fly(p.alt(3000), 25); }, (s) => !s.pass && /[01] of 4/.test(s.endRes.text)],
  e29: ['wears no mask and waits', (p, s, a, st) => { if (!st.active) return; if (s.cabin.burn.out) { p.once('m', () => s.press('KeyM')); p.ils(); } if (stop(s) && s.flags.landed) { p.shut(); p.after('e', 200, () => { s.press('Digit9'); s.press('Digit9'); }); } }, (s) => !s.pass],
  e30: ['leaves the sign OFF', (p, s, a, st) => { if (st.hit && s.t > st.hit + 12 && s.cabin.prompt()?.key === '7') s.press('Digit7'); }, (s) => !s.pass && s.r.injuries.serious + s.r.injuries.minor > 0],
  e31: ['evacuates without looking', (p, s, a, st) => { GOOD.e31(p, s, a, st); if (stop(s)) p.after('q', 1, () => { p.shut(); s.press('Digit9'); s.press('Digit9'); }); }, (s) => !s.pass && s.cabin.evac.ordered, { cfg: { variant: 'none' } }],
  e32: ['hits hard and gives no order', (p, s, a, st) => { const c = a.ctl; p.after('g1', 2, () => { c.gearDown = true; }); if (a.ias < 170) c.flapIndex = 4; if (!a.onGround) { if (a.ra > 70) p.land(135); else { p.fly(-1, 0); c.throttle = 0; } } else c.throttle = 0; }, (s) => !s.pass, { after: 30 }],
  e33: ['does not take control', () => {}, (s) => s.ac.crashed, { T: 200 }],
  e34: ['forces it onto the runway', (p, s, a, st) => { const c = a.ctl; if (a.onGround) { c.throttle = 0; p.steer(); c.brake = 1; return; } if (a.ra > 90) p.land(158); else { p.fly(-3, 0); p.thr(0.3); } }, (s) => s.ac.crashed && s.r.class === 'accident', { after: 200 }],
};

// e6 and e13: fly them to the stop. The order is given by the check.
export const ditch = (p, s, a) => { if (!s.st.active) return p.fly(3, 0); p.once('a', () => { a.sys.apu = true; }); p.after('m', 4, () => s.press('KeyM')); a.ctl.flapIndex = a.ra < 1500 ? 3 : a.ctl.flapIndex; const kt = a.ra < 1500 ? 160 : 205;
    if (a.ra > 110) p.fly(clamp(-1 + (a.ias - kt) * 0.25, -7, 8), p.hdg(0)); else p.fly(clamp(a.pitch + (-(120 + a.ra * 9) - a.vs) * 0.008, 0, 10.5), 0); };
export const nose = (p, s, a) => { a.ctl.spoilersArmed = false; if (!p.did.m) p.once('m', () => s.press('KeyM')); a.ctl.gearDown = true; if (a.ias < 170) a.ctl.flapIndex = 4; p.land(135, { noReverse: true, brake: 0.25, nose: (k) => (k.ias > 90 ? clamp((6 - k.pitch) * 0.2, 0, 1) : clamp((-6 - k.pitch) * 0.1 + 0.3, -0.2, 0.5)) }); if (stop(s)) p.shut(); };
