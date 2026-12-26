// A pilot's headset: band, two ear cups, microphone arm. Follows the head of one person.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
let geo, mat;
function shape() {
  if (geo) return geo; const l = [], put = (g, x, y, z, rx = 0, ry = 0, rz = 0) => l.push(g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z)));
  put(new THREE.TorusGeometry(0.094, 0.0075, 6, 22, Math.PI), 0, 0.075, 0.0); for (const s of [-1, 1]) { put(new THREE.CylinderGeometry(0.036, 0.040, 0.030, 18), s * 0.088, 0.062, 0.004, 0, 0, Math.PI / 2); put(new THREE.TorusGeometry(0.031, 0.011, 8, 18), s * 0.075, 0.062, 0.004, 0, Math.PI / 2, 0); }
  put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.098, 0.050, 0.015], [0.092, 0.018, 0.075], [0.060, -0.004, 0.118], [0.026, -0.006, 0.134]].map((p) => new THREE.Vector3(...p))), 12, 0.0026, 5), 0, 0, 0); put(new THREE.SphereGeometry(0.0105, 10, 8), 0.022, -0.006, 0.135);
  return (geo = mergeGeometries(l.map((g) => g.toNonIndexed())));
}
export function HEADSET(people, p, parent, order = 0) {
  mat ??= new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.55 }); const m = new THREE.Mesh(shape(), mat), H = people.K.B.Head, b = new THREE.Matrix4(), at = p.body.p[H], k = p.body.k; m.matrixAutoUpdate = false; m.frustumCulled = false; m.name = 'headset'; let M = mat; if (order) { m.renderOrder = order + 150; M = m.material = mat.clone(); M.transparent = true; } parent.add(m);
  return { mesh: m, update() { p.bone(H, b); m.matrix.copy(b).multiply(new THREE.Matrix4().makeScale(k, k, k).setPosition(at.x, at.y + 0.02 * k, at.z)); m.matrixWorldNeedsUpdate = true; m.visible = !p.hidden; }, dispose() { m.removeFromParent(); if (order) M.dispose(); } };
}
