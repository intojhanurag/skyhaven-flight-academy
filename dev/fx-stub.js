// Stand-in for the impact physics: makes the events and the slide that src/physics.js will give, for the harness page and the browser checks.
// stage(kind, type) => { ac, s, step(dt) }: the aircraft moves, ac.events fills, ac.contact / ac.wreck / s.aftermath follow the contract.
import { Aircraft, Weather } from '/src/physics.js';
import { groundHeight } from '/src/terrain.js';
import { surfaceAt } from '/src/airport.js';
import { AIRCRAFT, KT, bodyToThree } from '/src/aircraft-data.js';
import * as THREE from 'three';

const J = { noseGear: [11.5, 0, 3.2], leftGear: [-1.1, -3.8, 3.2], rightGear: [-1.1, 3.8, 3.2], fuselage: [-4, 0, 1.9], tail: [-14, 0, 0.6], leftEngine: [2.5, -5.75, 2.6], rightEngine: [2.5, 5.75, 2.6], leftWing: [-4, -17, -1.6], rightWing: [-4, 17, -1.6], nose: [13, 0, 1.6] };
const C = { noseGear: [1.25, 0, 1.1], leftGear: [-0.4, -1.27, 1.1], rightGear: [-0.4, 1.27, 1.1], fuselage: [0, 0, 0.6], tail: [-4.8, 0, 0.2], leftWing: [0.1, -5.5, -1], rightWing: [0.1, 5.5, -1], leftEngine: [1.9, 0, 0.5], rightEngine: [1.9, 0, 0.5], nose: [2, 0, 0.35] };
// kt, brake (m/s2), attitude, height of the CG [A320, C172], touching parts, extras of the event
export const KINDS = {
  'hard-landing': { kt: 130, dec: 3, y: [3.2, 1.1], sev: 0.6, on: [], parts: ['leftGear', 'rightGear'] },
  'tail-strike': { kt: 135, dec: 2.4, y: [3.5, 1.1], pitch: [8.6, 9], sev: 0.5, on: ['tail'], parts: ['tail'], short: 1.6 },
  'wing-strike': { kt: 110, dec: 3, y: [3.4, 1.4], roll: 9, sev: 0.5, on: ['rightWing'], parts: ['rightWing'], short: 2 },
  'pod-strike': { kt: 115, dec: 3, y: [3.1, 1.1], roll: -4, sev: 0.4, on: ['leftEngine'], parts: ['leftEngine'], short: 2.4 },
  'nose-gear': { kt: 110, dec: 2.9, y: [3.05, 1.0], pitch: [-6, -6], sev: 0.35, on: ['nose'], parts: ['noseGear'], fire: { where: 'nose', kind: 'pool' } },
  'gear-collapse': { kt: 120, dec: 3.6, y: [2.95, 0.95], roll: -3.7, sev: 0.75, on: ['leftGear', 'leftEngine'], parts: ['leftGear', 'leftEngine'], tank: 'left', fire: { where: 'left', kind: 'trail' } },
  belly: { kt: 125, dec: 3.3, y: [2.58, 0.6], pitch: [1.5, 0], gearUp: true, sev: 0.4, on: ['leftEngine', 'rightEngine', 'fuselage'], parts: ['fuselage'] },
  'tyre-burst': { kt: 125, dec: 3, y: [3.2, 1.1], sev: 0.3, on: [], parts: ['rightGear'] },
  overrun: { kt: 70, dec: 3.4, y: [3.05, 1.05], sev: 0.4, x: 1545, on: [], parts: [], surface: 'grass' },
  'veer-off': { kt: 80, dec: 3.2, y: [3.05, 1.05], sev: 0.4, z: -34, hdg: 82, on: [], parts: [], surface: 'grass' },
  'taxi-contact': { kt: 12, dec: 6, y: [3.2, 1.1], x: 20, z: 190, sev: 0.2, on: [], parts: ['rightWing'], surface: 'taxiway' },
  collision: { kt: 118, dec: 4.2, y: [2.7, 0.8], sev: 0.8, on: ['fuselage', 'rightEngine'], parts: ['nose', 'rightWing'], tank: 'right', fire: { where: 'right', kind: 'fireball' }, surface: 'aircraft' },
  ditching: { kt: 125, dec: 7, y: [1.7, 0.6], x: 700, z: -9000, pitch: [6, 3], gearUp: true, sev: 0.35, on: ['fuselage'], parts: ['fuselage'], surface: 'water' },
  'ditching-hard': { kind: 'ditching', kt: 140, dec: 9, y: [1.7, 0.6], x: 700, z: -9000, pitch: [7, 3], gearUp: true, sev: 0.8, on: ['fuselage'], parts: ['fuselage', 'tail'], surface: 'water' },
  'high-energy': { kt: 190, dec: 0, y: [4, 2], pitch: [-14, -14], roll: 12, vs: 4200, z: -70, sev: 0.9, on: [], parts: ['fuselage'], tank: 'both', fire: { where: 'all', kind: 'fireball' }, dead: true, surface: 'grass' },
  brakes: { kind: 'tyre-burst', kt: 60, dec: 4, y: [3.2, 1.1], sev: 0.3, on: [], parts: ['leftGear'], fire: { where: 'left', kind: 'brake' } },
};
export function stage(name, type, o = {}) {
  const K = { ...KINDS[name], ...o }, kind = K.kind || name, jet = type === 'a320', i = jet ? 0 : 1, ac = new Aircraft(type), sp = (jet ? 1 : 0.5) * K.kt * KT, hdg = K.hdg ?? 90, P = jet ? J : C;
  ac.placeOnGround(K.x ?? -500, K.z ?? 0, hdg); ac.readyToFly(); ac.ctl.parkBrake = false; ac.fuelKg = jet ? 6000 : 110;
  if (K.gearUp && jet) { ac.surf.gearPos = 0; ac.ctl.gearDown = false; }
  const s = { ac, wx: new Weather(), aftermath: null, t: 0 }, eu = new THREE.Euler(), v = new THREE.Vector3(), out = { ac, s, t: 0, hit: false, name, kind };
  const h = hdg * Math.PI / 180; let speed = sp, y = K.y[i], pitch = K.pitch?.[i] || 0, roll = K.roll || 0, t0 = 0.35;
  const place = () => { ac.pos[2] = -(groundHeight(ac.pos[1], -ac.pos[0]) + y); ac.setEuler(roll, pitch, hdg); ac.vel[0] = Math.cos(h) * speed; ac.vel[1] = Math.sin(h) * speed; ac.vel[2] = 0; ac._derive(null); ac.ias = speed / KT; for (let k = 0; k < 3; k++) ac.gearWow[k] = !(K.gearUp && jet) && (k ? kind !== 'belly' : pitch < 3) && !(kind === 'gear-collapse' && k === 1) && !(kind === 'nose-gear' && !k); ac.surface = surfaceAt(ac.x, ac.z); ac.onGround = true; };
  place();
  out.step = (dt) => {
    out.t += dt; s.t += dt; ac.t += dt;
    if (!out.hit && out.t >= t0) {
      out.hit = true;
      if (K.dead) ac.vel[2] = K.vs * 0.00508;
      if (K.dead) ac._derive(null);
      const e = { type: 'impact', kind, severity: K.sev, speedKt: speed / KT, vsFpm: K.vs || 300, g: 1.8, pos: { x: ac.x, y: ac.y, z: ac.z }, hdg, surface: K.surface || surfaceAt(ac.x, ac.z), parts: K.parts, tankOpen: K.tank || null, fire: K.fire || null, survivable: !K.dead, sliding: speed > 1 };
      ac.wreck = { kind, fire: e.fire, tankOpen: e.tankOpen, survivable: !K.dead, t0: ac.t, stoppedAt: K.dead ? ac.t : 0 }; ac.events.push(e);
      if (K.dead) { ac.crashed = true; ac.crashReason = 'Flight into terrain.'; ac.events.push({ type: 'crash', reason: ac.crashReason }); s.aftermath = { t: 0, arrivalT: 150, skip() { this.t = Math.max(this.t, this.arrivalT); } }; }
    }
    if (s.aftermath) s.aftermath.t += dt;
    if (ac.crashed) return;
    if (out.hit || K.kt) { speed = Math.max(0, speed - (out.hit ? K.dec : 0) * dt); ac.pos[0] += Math.cos(h) * speed * dt; ac.pos[1] += Math.sin(h) * speed * dt; }
    if (K.short && out.hit && out.t > t0 + K.short) { const k = 1 - Math.exp(-dt * 1.6); pitch -= pitch * k; roll -= roll * k; y += (AIRCRAFT[type].cgHeight - y) * k; }
    place();
    const on = out.hit && !(K.short && out.t > t0 + K.short) ? K.on : [];
    ac.contact ??= { points: [], slideKt: 0, stopped: false }; ac.contact.slideKt = speed / KT; ac.contact.stopped = speed < 0.05;
    eu.set(pitch * Math.PI / 180, -hdg * Math.PI / 180, -roll * Math.PI / 180, 'YXZ');
    ac.contact.points = on.map((p) => { v.set(...bodyToThree(P[p])).applyEuler(eu); const x = ac.x + v.x, z = ac.z + v.z; return { part: p === 'nose' ? 'fuselage' : p, x, y: ac.y + v.y, z, load: 0.8, surface: K.surface === 'water' ? 'water' : surfaceAt(x, z) }; });
    if (out.hit && speed <= 0.05 && !s.aftermath) { ac.wreck.stoppedAt = ac.t; s.aftermath = { t: 0, arrivalT: 150, skip() { this.t = Math.max(this.t, this.arrivalT); } }; }
  };
  return out;
}
