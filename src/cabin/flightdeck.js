// The people in the front seats: the second pilot (or the instructor) seen from the pilot's seat, and both seen through the windows from outside.
import * as THREE from 'three';
import { createPeople } from './people.js'; import { uni } from './look.js'; import { HEADSET } from './headset.js';
const PI = Math.PI, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), V = (x, y, z) => new THREE.Vector3(x, y, z), EYE = { a320: V(-0.45, 1.282, -13.963), c172: V(-0.21, 0.465, 0.28) };
/** Place of the right seat in model space: floor point under the hips. */
export const SEAT2 = { a320: { x: 0.45, y: 0.05, z: -13.86, pose: 'pilot' }, c172: { x: 0.235, y: -0.86, z: 0.40, pose: 'lowLap' } };
export async function createFlightDeck(acGroup, type) {
  const root = new THREE.Group(), holder = new THREE.Group(), own = { uInv: { value: new THREE.Matrix4() }, uCam: { value: EYE[type] }, uNear: { value: 0 }, uLamp: { value: new THREE.Color(1.2, 1.1, 1.0) }, uEmer: { value: 0 }, uSunCol: { value: new THREE.Color(0, 0, 0) }, uRead: { value: 0 }, uSmoke: { value: new THREE.Vector4(0, 9, 0, 0) }, uMist: { value: 0 }, uFire: { value: new THREE.Vector4() }, uRoom: { value: new THREE.Vector4(1, 0.05, type === 'a320' ? 0.13 : 0.16, 0) } };
  root.name = 'second-pilot'; root.add(holder); const S = SEAT2[type], people = await createPeople(root, root, own), p = people.add(people.PILOT, type === 'a320' ? 802 : 811, { yaw: PI, flags: type === 'a320' ? 1 | 2 | 8 | 16 : 1, amt: 0, keep: true, scale: 1 }); p.pos.set(S.x, S.y, S.z); p.pose(S.pose, 0); people.build(); const set = HEADSET(people, p, root, 1100);
  const m = new THREE.Matrix4(), show = { in: true, out: false }; let deck = null, t = 0, next = 6;
  root.traverse((x) => { if (x.isMesh) { x.castShadow = x.receiveShadow = false; x.frustumCulled = false; } });
  return {
    people, person: p, on: false,
    update(dt, s) {
      if (!deck || !deck.parent) { deck = null; acGroup.traverse((n) => { if (n.scale.x > 4 && n.isGroup || n.scale.x > 4 && n.isObject3D && !n.isMesh) deck = n; }); if (!deck) return; deck.add(root); }
      let on = true; for (let n = deck; n && n !== acGroup; n = n.parent) on &&= n.visible; this.on = on; if (!on || p.gone) { root.visible = !p.gone; return; } root.updateWorldMatrix(true, false); own.uInv.value.copy(m.copy(root.matrixWorld)).invert(); t += dt; { const k = clamp((s.night - 0.3) / 0.4); own.uLamp.value.setRGB(1.6 + 2.6 * k, 1.6 + 1.9 * k, 1.6 + 1.2 * k); }
      const rough = s.turbulence || 0, g = s.g || { x: 0, y: 1, z: 0 }; p.roll += (-g.x * 0.05 + Math.sin(t * 7.1) * rough * 0.02 - p.roll) * Math.min(1, dt * 6); p.pitch += (g.z * 0.05 - p.pitch) * Math.min(1, dt * 6);
      if (s.masks && type === 'a320') p.mask = 1; else p.mask = 0; if (s.brace) { p.pose(type === 'a320' ? 'sitTense' : 'lowTense', 0.4); next = 2; } else if ((next -= dt) < 0) { next = 6 + Math.random() * 12; p.pose(type === 'a320' ? (Math.random() < 0.65 ? 'pilot' : 'sitTalkR') : ['lowLap', 'lowRest', 'lowTalkR', 'lowLookR', 'lowRest'][Math.floor(Math.random() * 5)], 1.1); }
      people.draw(dt, EYE[type], 1, null, show); set.update();
    },
    dispose() { root.removeFromParent(); set.dispose(); people.dispose(); },
  };
}

/** A320 seen from outside: the front windows become clear, with the dark inside of the nose and the two seats behind them. */
export function clearWindows(acGroup) {
  const made = [], swap = []; let paint = null; acGroup.traverse((m) => { if (m.name === 'airframepaint' || m.name === 'airframestatic') { if (m.name === 'airframepaint') paint = m; } if (m.name === 'airframeglass') swap.push([m, m.material]); }); if (!paint || !swap.length) return null;
  const dark = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.95, side: THREE.BackSide }), seat = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.9 }), G = new THREE.Group(), P = paint.geometry.attributes.position.array, I = paint.geometry.index.array, keep = []; made.push(dark, seat);
  for (let i = 0; i < I.length; i += 3) if (Math.max(P[I[i] * 3 + 2], P[I[i + 1] * 3 + 2], P[I[i + 2] * 3 + 2]) < -12.9) keep.push(I[i], I[i + 1], I[i + 2]); const g = new THREE.BufferGeometry(); g.setAttribute('position', paint.geometry.attributes.position.clone()); g.setAttribute('normal', paint.geometry.attributes.normal.clone()); g.setIndex(keep);   // own copies: then dispose() below is safe for the airframe g.computeBoundingSphere(); G.add(new THREE.Mesh(g, dark));
  const add = (geo, x, y, z, m = seat) => { const q = new THREE.Mesh(geo, m); q.position.set(x, y, z); G.add(q); made.push(geo); }; const back = new THREE.CapsuleGeometry(0.20, 0.34, 4, 14).scale(1.15, 1, 0.36), head = new THREE.CapsuleGeometry(0.09, 0.10, 4, 12).rotateZ(Math.PI / 2).scale(1, 1, 0.55); for (const s of [-1, 1]) { add(back, s * 0.45, 0.90, -13.62); add(head, s * 0.45, 1.40, -13.60); } add(new THREE.CircleGeometry(1.22, 32), 0, 0.72, -13.40, new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.95 })); add(new THREE.BoxGeometry(1.5, 0.08, 0.5), 0, 0.86, -14.80);
  const glass = swap[0][1].clone(); glass.transparent = true; glass.opacity = 0.42; glass.depthWrite = false; made.push(glass); for (const [m] of swap) m.material = glass; paint.parent.add(G); G.name = 'nose-inside';
  return { group: G, dispose() { G.removeFromParent(); for (const [m, a] of swap) m.material = a; g.dispose(); for (const x of made) x.dispose(); } };
}
