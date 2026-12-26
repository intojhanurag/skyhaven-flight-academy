// Loads the cabin model and puts all fixed and moving parts in place. Everything is in aircraft space.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as L from './layout.js'; import { cabinMat, printTexture, tables, uni, MIRROR } from './look.js';
const { F } = L, M4 = (x, y, z, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z), MIR = new THREE.Matrix4().makeScale(-1, 1, 1);
export const rnd = (s) => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); let files;
export const load = (url) => loader.loadAsync(new URL(url, import.meta.url).href);

/** The file stores small integers: change them to normal numbers, so that a matrix can be applied. */
export function floats(g, n) { const a = g.attributes[n], o = new Float32Array(a.count * 3); for (let i = 0; i < a.count; i++) { o[i * 3] = a.getX(i); o[i * 3 + 1] = a.getY(i); o[i * 3 + 2] = a.getZ(i); } g.setAttribute(n, new THREE.BufferAttribute(o, 3)); }
export async function createShell() {
  const src = await (files ??= load('../../assets/cabin/cabin.glb')); const geo = {}; src.scene.traverse((m) => { if (m.isMesh) geo[m.name] = m.geometry; }); src.scene.updateMatrixWorld(true);
  if (!src.done) { src.done = true; src.scene.traverse((m) => { if (!m.isMesh) return; const g = m.geometry; for (const n of ['position', 'normal']) floats(g, n); g.applyMatrix4(m.matrixWorld); if (/^(cart|bag|ext|leaf)/.test(m.name)) { const b = g.attributes._bake; for (let i = 0; i < b.count; i++) { b.setX(i, 0.31 * (0.75 + 0.25 * g.attributes.normal.getY(i))); b.setY(i, m.name[0] === 'l' ? 0.08 : 0.2); } } if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); m.matrixWorld.identity(); m.matrix.identity(); m.position.set(0, 0, 0); m.scale.set(1, 1, 1); m.quaternion.identity(); m.matrixAutoUpdate = false; }); }
  uni.uPrint.value ??= printTexture(); const tab = tables(), mat = cabinMat(), matV = cabinMat({ vary: true }), g = new THREE.Group(), mine = [mat, matV, tab.tex, uni.uRows.value]; g.name = 'cabin';
  // mirrored copies need their own mesh: a mirrored instance would show its back faces
  const mir = (geom) => { const m = geom.clone(); m.applyMatrix4(MIR); const a = m.index.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } mine.push(m); return m; };
  const fixed = (n, geom = geo[n], mt = mat) => { const m = new THREE.Mesh(geom, mt); m.name = n; g.add(m); return m; };
  const many = (n, list, geom = geo[n], mt = mat) => { const m = new THREE.InstancedMesh(geom, mt, list.length); list.forEach((x, i) => m.setMatrixAt(i, x)); m.name = n; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(m); return m; };
  const P = {}; for (const n of Object.keys(geo)) if (/^(shell\d|signs|path|lav-)/.test(n)) P[n] = fixed(n);
  const RL = (n, zs, dx = 0, y = F, mt) => { P[n + 'R'] = many(n + 'R', zs.map((z) => M4(dx, y, z)), geo[n], mt); P[n + 'L'] = many(n + 'L', zs.map((z) => M4(-dx, y, z)), mir(geo[n]), mt); };
  // seats: near rows full, far rows light; rows behind the camera are not drawn
  const seats = [[L.ECO, 'seat3', L.X3[1]], [L.BIZ, 'seat2', (L.X2[0] + L.X2[1]) / 2]].flatMap(([zs, n, x]) => ['', 'lo'].map((q) => ({ zs, x, lo: !!q, m: (P[n + q] = many(n + q, zs.flatMap((z) => [M4(x, F, z), M4(-x, F, z)]), geo[n + q])) })));
const rows = [...L.BIZ, ...L.ECO], ZONE = { shell0: [-13.4, -10.7], shell1: [-10.9, -2.6], shell2: [-3.4, 4.8], shell3: [4.1, 11.6], shell4: [11.5, 14.6], 'lav-front': [-13.3, -12.1], 'lav-left': [11.5, 12.5], 'lav-rear': [11.5, 12.5] }; let was = '';
  for (const n of Object.keys(ZONE)) if (P[n + 'lo']) P[n + 'lo'].visible = false; if (P.pathlo) P.path.geometry = geo.pathlo, P.pathlo.removeFromParent(), delete P.pathlo;
  /** z: camera, dir: -1 looks forward, +1 looks aft, wide: looks to the side. Near parts full, far parts light, rows behind the camera not drawn. */
  const lod = (z, dir, wide, only) => { z = Math.round(z * 2.5) / 2.5; const key = z + '|' + dir + '|' + wide + '|' + only; if (key === was) return; was = key; const out = (rz, m = 0.9) => (!wide && (rz - z) * dir < -m) || (wide && Math.abs(rz - z) > (only ? 1.2 : 5));
    const put = (m, zs, f) => { let k = 0; for (const rz of zs) for (const x of f(rz)) m.setMatrixAt(k++, x); m.count = k; m.visible = k > 0; m.instanceMatrix.needsUpdate = true; };
    for (const q of seats) put(q.m, q.zs.filter((rz) => !out(rz) && (Math.abs(rz - z) > 1.7) === q.lo && !only), (rz) => [M4(q.x, F, rz), M4(-q.x, F, rz)]);
    for (const [k, sx] of [['R', 1], ['L', -1]]) for (const lo of [false, true]) put(P['psu' + k + (lo ? 'lo' : '')], rows.filter((rz) => !out(rz, 0.2) && (Math.abs(rz - z) > 1.9) === lo && !only), (rz) => [M4(0, F, rz)]);
    for (const k of [0, 1]) for (const lo of [false, true]) { const m = P['blind' + k + (lo ? 'lo' : '')]; let n = 0; if (!only) for (const [w, , bz, v] of bl) if (w === k && !out(bz, 0.3) && (Math.abs(bz - z) > 2) === lo) m.setMatrixAt(n++, M4(0, F + 0.38 * (1 - v), bz)); m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; }
    for (const [n, [a, b]] of Object.entries(ZONE)) { const d = Math.max(a - z, z - b), gone = only ? n !== 'lav-left' : wide ? d > (only ? 0.02 : 5) : dir < 0 ? a > z + 1.5 : b < z - 1.5; if (P[n + 'lo']) { P[n].visible = !gone && d < 0.6; P[n + 'lo'].visible = !gone && d >= 0.6; } } api.cell = key; };
  RL('psu', rows); P.psuRlo = many('psuRlo', rows.map(() => M4(0, 0, 0)), geo.psulo); P.psuLlo = many('psuLlo', rows.map(() => M4(0, 0, 0)), mir(geo.psulo));
  P.psusignR = many('psusignR', rows.map((z) => M4(0, F, z)), geo.psusign); P.psusignL = many('psusignL', rows.map((z) => M4(-2.36, F, z)), geo.psusign);   // same picture, not mirrored
   RL('hatch', L.HATCH);
  for (const [s, side] of [['R', 1], ['L', -1]]) { const set = (n) => many(n + s, L.BINS.map(([z, l]) => M4(0, F, z + l / 2).multiply(new THREE.Matrix4().makeScale(1, 1, l))), side > 0 ? geo[n] : mir(geo[n])); P['bindoor' + s] = set('bindoor'); P['bindoor' + s + 'lo'] = many('bindoor' + s + 'lo', L.BINS.map(() => M4(0, 0, 0)), side > 0 ? geo.bindoorlo : mir(geo.bindoorlo)); P['binbox' + s] = set('binbox'); }
  for (const [n, d] of Object.entries(L.DOORS)) { const k = n[0] === '1' ? 'door1' : 'door2', grp = new THREE.Group(); grp.position.set(0, F, d.z); grp.name = 'door-' + n; const m = new THREE.Mesh(d.x > 0 ? geo[k] : mir(geo[k]), mat); grp.add(m); g.add(grp); P[grp.name] = grp; }
  // the lavatory mirror: the same room again, mirrored, seen through the frame
  const mm = cabinMat({ own: { uMir: { value: 2 } } }), room = new THREE.Mesh(geo['lav-left'], mm), MZ = new THREE.Matrix4().makeScale(1, 1, -1).setPosition(0, 0, 2 * MIRROR.z); mine.push(mm); room.matrixAutoUpdate = false; room.matrix.copy(MZ); room.name = 'mirror-room'; room.visible = false; g.add(room);
  // mask boxes: angle for each one, 0 = shut
  P.maskdoorR = many('maskdoorR', rows.map(() => M4(0, 0, 0)), geo.maskdoor); P.maskdoorL = many('maskdoorL', rows.map(() => M4(0, 0, 0)), mir(geo.maskdoor)); const MD = { x: 1.40, y: F + 1.588 - 0.45 * 0.034 - 0.017, dz: -0.47 }; const flap = (a) => { for (const [k, s] of [['R', 1], ['L', -1]]) { const m = P['maskdoor' + k]; rows.forEach((z, i) => { const w = typeof a === 'function' ? a(i, s) : a; m.setMatrixAt(i, new THREE.Matrix4().makeRotationZ(s * (-0.034 + w)).setPosition(s * MD.x, MD.y, z + MD.dz)); }); m.instanceMatrix.needsUpdate = true; } }; flap(0);
  P.jump = many('jump', L.JUMP.map((j) => M4(j.x, F, j.z))); P.jumppan = many('jumppan', L.JUMP.map((j) => M4(j.x, F + 0.46, j.z + 0.10)));
  // blinds: most are up, some are half down
  const bl = []; L.WINDOWS.forEach((z, i) => { for (const s of [0, 1]) { const r = rnd(i * 2 + s + 5), v = L.HATCH.includes(z) ? 0 : r < 0.68 ? 0.05 : r < 0.86 ? 0.2 + r * 0.4 : 0.97; tab.blind[s * 64 + i] = v; bl.push([s, i, z, v]); } }); for (const q of L.SEATS) if (rnd(q.x * 7 + q.z * 3) < 0.24) tab.blind[(2 + q.col + (q.x > 0 ? 3 : 0)) * 64 + q.row] = 1; tab.tex.needsUpdate = true;      // and who has the reading lamp on at night
  for (const s of [0, 1]) P['blind' + s] = many('blind' + s, bl.filter((b) => b[0] === s).map(([, , z, v]) => M4(0, 0, z).multiply(M4(0, F + 0.38 * (1 - v) + 0.0, 0))), s ? geo.blind : mir(geo.blind)), P[`blind${s}lo`] = many(`blind${s}lo`, bl.filter((b) => b[0] === s).map(() => M4(0, 0, 0)), s ? geo.blindlo : mir(geo.blindlo));
  const api = { cell: '', mirror: MZ, inLav(on) { room.visible = on; uni.uMir.value = on ? 1 : 0; P['lav-left-mirror'].visible = !on; }, reset() { was = ''; }, flap, MD, lod, group: g, parts: P, geo, mat, matV, mir, tab, rows, dispose() { for (const m of mine) m.dispose(); g.traverse((m) => m.isInstancedMesh && m.dispose()); } }; return api;
}
