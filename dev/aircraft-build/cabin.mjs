// A320 cabin: own geometry (three.js), light baked for each vertex -> assets/cabin/cabin.glb.   node dev/aircraft-build/cabin.mjs   (RAYS=8 for a fast test)
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { Worker, isMainThread, workerData } from 'node:worker_threads'; import { fileURLToPath } from 'node:url';
import * as THREE from '../../node_modules/three/build/three.module.js'; import { mergeGeometries, mergeVertices, toCreasedNormals } from '../../node_modules/three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROOT } from './fetch.mjs'; import { tree } from './bake.mjs';
import * as L from '../../src/cabin/layout.js';
const { F, wallX, skinW, WIN_Y, WINDOWS, HATCH, DOORS, DOOR, PART, table } = L, V = (x, y, z) => new THREE.Vector3(x, y, z), RAYS = +(process.env.RAYS || 56);

// ------------------------------------------------------------------ shapes
/** Box with round edges and n inner cuts for each axis. */
function rb(w, h, d, r, n = [1, 1, 1], a = 1) {
  const S = [w, h, d], ax = (k) => { const H = S[k] / 2, R = Math.min(r, H * 0.999), o = []; for (let i = 0; i < a; i++) o.push(-H + R - R * Math.tan((1 - i / a) * Math.PI / 4)); for (let i = 0; i <= n[k]; i++) o.push(-H + R + (2 * (H - R) * i) / n[k]); for (let i = 1; i <= a; i++) o.push(H - R + R * Math.tan((i / a) * Math.PI / 4)); return o; };
  const A = [0, 1, 2].map(ax), P = [], I = [];
  for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
    const u = (k + 1) % 3, v = (k + 2) % 3, b = P.length / 3, nu = A[u].length, nv = A[v].length;
    for (const x of A[u]) for (const y of A[v]) { const p = [0, 0, 0]; p[k] = s * S[k] / 2; p[u] = x; p[v] = y; const q = p.map((c, i) => { const H = S[i] / 2 - Math.min(r, S[i] / 2 * 0.999); return Math.max(-H, Math.min(H, c)); }), dl = Math.hypot(...p.map((c, i) => c - q[i])) || 1; P.push(...q.map((c, i) => c + (p[i] - c) / dl * Math.min(r, S[i] / 2 * 0.999))); }
    for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) { const q = b + i * nv + j; if (s > 0) I.push(q, q + nv, q + nv + 1, q, q + nv + 1, q + 1); else I.push(q, q + nv + 1, q + nv, q, q + 1, q + nv + 1); }
  }
  return smooth(raw(P, I));
}
const raw = (P, I) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); return g; };
const smooth = (g) => { const uv = g.attributes.uv; g.deleteAttribute('normal'); if (!uv) g = mergeVertices(g, 1e-5); g.computeVertexNormals(); return g; };
const crease = (g, a = 0.7) => toCreasedNormals(g, a);
/** Surface from f(u, v) -> [x, y, z], u and v 0..1 (or lists). to: point that the front side looks at (null = same as the surface), { away } the other way. */
function surf(f, nu, nv, to) {
  const U = Array.isArray(nu) ? nu : Array.from({ length: nu + 1 }, (_, i) => i / nu), W = Array.isArray(nv) ? nv : Array.from({ length: nv + 1 }, (_, i) => i / nv), P = [], I = [], T = [];
  for (const u of U) for (const v of W) { P.push(...f(u, v)); T.push(u, v); }
  for (let i = 0; i < U.length - 1; i++) for (let j = 0; j < W.length - 1; j++) { const q = i * W.length + j, n = W.length; I.push(q, q + n, q + n + 1, q, q + n + 1, q + 1); }
  if (to === true) for (let i = 0; i < I.length; i += 3) [I[i], I[i + 1]] = [I[i + 1], I[i]];
  if (to && to !== true) { const w = to.away || to; let s = 0; for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [0, 1, 2].map((k) => P.slice(I[i + k] * 3, I[i + k] * 3 + 3)), e = b.map((x, k) => x - a[k]), f2 = c.map((x, k) => x - a[k]), n = [e[1] * f2[2] - e[2] * f2[1], e[2] * f2[0] - e[0] * f2[2], e[0] * f2[1] - e[1] * f2[0]]; for (let k = 0; k < 3; k++) if (w[k] !== null) s += n[k] * (w[k] - (a[k] + b[k] + c[k]) / 3); } if (s * (to.away ? -1 : 1) < 0) for (let i = 0; i < I.length; i += 3) [I[i], I[i + 1]] = [I[i + 1], I[i]]; }
  const g = raw(P, I); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.computeVertexNormals(); return g;
}
const cyl = (r, l, s = 10, r2 = r) => crease(new THREE.CylinderGeometry(r2, r, l, s, 1), 0.9);
const tube = (pts, r, s = 6, n = pts.length * 3) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p)), false, 'centripetal'), n, r, s, false);
const at = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z)); return g; };
const bend = (g, f) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, ...f(p.getX(i), p.getY(i), p.getZ(i))); g.computeVertexNormals(); return g; };
const mirror = (g) => { g = g.clone(); g.scale(-1, 1, 1); if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i += 3) [a[i], a[i + 1]] = [a[i + 1], a[i]]; } else for (const at of Object.values(g.attributes)) for (let i = 0; i < at.count; i += 3) for (let k = 0; k < at.itemSize; k++) { const a = at.array, x = a[i * at.itemSize + k]; a[i * at.itemSize + k] = a[(i + 1) * at.itemSize + k]; a[(i + 1) * at.itemSize + k] = x; } return g; };
/** Flat shape (THREE.Shape points) pushed out by d, with a small bevel. */
const plate = (pts, d, b = 0.004) => { const s = new THREE.Shape(pts.map((p) => new THREE.Vector2(...p))); return crease(new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1, curveSegments: 6 }).translate(0, 0, b), 0.6); };
const rrect = (w, h, r, s = 5) => { const o = []; for (const [cx, cy, a0] of [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 1], [-w / 2 + r, -h / 2 + r, 2], [w / 2 - r, -h / 2 + r, 3]]) for (let i = 0; i <= s; i++) { const a = (a0 + i / s) * Math.PI / 2; o.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return o; };

// ------------------------------------------------------------------ parts. Material numbers are the same as in src/cabin/look.js
async function main() {
  const M = { plastic: 0, seat: 1, carpet: 2, metal: 3, lamp: 4, print: 5, gloss: 6, rubber: 7, side: 8, cloth: 9, sign: 10, path: 11 };
  const C = { wall: '#e4e1d9', dado: '#b9b5ab', bin: '#e6e4de', ceil: '#edece7', seat: '#27364a', seat2: '#3a2f2b', head: '#8d99a8', shell: '#4a5058', alu: '#a9adb2', dark: '#1b1d20', carpet: '#39404d', part: '#cfc8bb', wood: '#6e5038', white: '#f0efec', steel: '#9ea2a6', yellow: '#e8b417', red: '#b3201b', curtain: '#31445e', lamp: '#fff3e2', grey: '#8a8d91', vinyl: '#5f646b' };
  const nodes = {}, AX = [0, F + 1.2, null]; let cur;
  const node = (n) => (cur = nodes[n] ??= []);
  const put = (g, color, mat = 'plastic', print) => {
    if (print) { const [x, y, w, h] = L.PRINT[print], u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, (x + u.getX(i) * w) / 1024, 1 - (y + (1 - u.getY(i)) * h) / 1024); }
    g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, c = new THREE.Color(C[color] || color), o = new THREE.BufferGeometry();
    o.setAttribute('position', g.attributes.position); o.setAttribute('normal', g.attributes.normal); o.setAttribute('uv', g.attributes.uv && print ? g.attributes.uv : new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    const k = new Float32Array(n * 4); for (let i = 0; i < n; i++) k.set([c.r, c.g, c.b, M[mat] / 16], i * 4); o.setAttribute('color', new THREE.BufferAttribute(k, 4)); cur.push(o); return o;
  };
  const both = (g, ...a) => { put(g.clone(), ...a); put(mirror(g), ...a); };
  const quad = (w, h) => new THREE.PlaneGeometry(w, h);

  shell(); fittings(); seat('seat3', 3); seat('seat2', 2); bins(); psu(); doors(); galleys(); lavs(); jump(); cart(); loose();
  await finish();

  // ---- walls, floor, ceiling
  function shell() {
    node('shell');
    const zs = []; for (let z = PART.cockpit; z < PART.aft; z += 0.42) zs.push(z); zs.push(PART.aft);
    // floor: carpet in the cabin, vinyl at the doors and galleys
    const floor = (z0, z1, mat, col) => put(surf((u, v) => { const z = z0 + (z1 - z0) * v, w = wallX(0, z); return [w * (u * 2 - 1), F, z]; }, 14, Math.ceil((z1 - z0) / 0.35), AX), col, mat);
    floor(PART.front, PART.lavAft, 'carpet', 'carpet'); floor(PART.cockpit, PART.front, 'side', 'vinyl'); floor(PART.lavAft, PART.aft, 'side', 'vinyl');
    // ceiling with side coves for the lamps
    const ceil = [[0, 2.25], [0.16, 2.247], [0.32, 2.232], [0.44, 2.200], [0.53, 2.155], [0.585, 2.112]], cove = [[0.585, 2.112], [0.600, 2.106], [0.640, 2.035]];
    const strip = (pr, z0, z1, col, mat, n = Math.ceil((z1 - z0) / 0.5)) => { const us = pr.map((_, i) => i / (pr.length - 1)); both(surf((u, v) => { const [x, h] = pr[Math.round(u * (pr.length - 1))], z = z0 + (z1 - z0) * v; return [x, F + h, z]; }, us, n, AX), col, mat); };
    strip(ceil, PART.cockpit, PART.aft, 'ceil', 'plastic'); strip(cove, PART.front, PART.rear, 'white', 'plastic');
    strip([[0.603, 2.098], [0.629, 2.052]], PART.front + 0.05, PART.rear - 0.05, 'lamp', 'lamp');
    // ceiling panel joints and speakers
    for (let z = PART.front + 0.6; z < PART.rear; z += 1.045) { put(at(rb(0.84, 0.004, 0.008, 0.002), 0, F + 2.246, z), 'grey', 'rubber'); }
    for (let z = PART.front + 1.1; z < PART.rear; z += 3.135) { put(at(cyl(0.075, 0.006, 20), 0, F + 2.247, z), 'dado'); for (let k = 0; k < 3; k++) put(at(new THREE.RingGeometry(0.018 + k * 0.018, 0.024 + k * 0.018, 18), 0, F + 2.2425, z, Math.PI / 2), 'dark', 'rubber'); }
    // the two entrance areas have a wide flat ceiling with lamps
    const flat = (z0, z1) => { both(surf((u, v) => { const z = z0 + (z1 - z0) * v, x = 0.585 + (table([[1.9, 1.42], [2.1, 1.2]], 2.0) * (skinW(z) - 0.12) / 1.86 - 0.585) * u; return [x, F + 2.112 - 0.082 * u * u, z]; }, 4, 5, AX), 'ceil'); };
    flat(PART.cockpit, PART.front); flat(PART.rear, PART.aft);
    for (const z of [-12.7, -11.55, 13.1, 13.65]) for (const x of [-0.72, 0.72]) { put(at(rb(0.16, 0.012, 0.50, 0.005), x, F + 2.104, z), 'white'); put(at(rb(0.12, 0.012, 0.46, 0.005), x, F + 2.096, z), 'lamp', 'lamp'); }
    // side walls: a moulded panel around each window
    const edge = WINDOWS.map((z, i) => (i ? (z + WINDOWS[i - 1]) / 2 : PART.front)); edge.push(PART.rear + 0.02);
    const H0 = 0.46, H1 = 1.42, yo = WIN_Y - F, NA = 36;
    WINDOWS.forEach((zc, i) => {
      const z0 = edge[i], z1 = edge[i + 1], sup = (a, w, h, e) => { const c = Math.cos(a), s = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** e * w, Math.sign(s) * Math.abs(s) ** e * h]; };
      const rings = [[0.107, 0.158, 0.082], [0.110, 0.161, 0.052], [0.128, 0.182, 0.020], [0.142, 0.200, 0.003], [0.153, 0.212, -0.004], [0.168, 0.228, -0.002], [0.185, 0.246, 0.003], 0.25, 0.5, 0.75, 0.97, 1];
      const ang = Array.from({ length: NA + 1 }, (_, k) => k / NA);
      const g = surf((u, v) => {
        const r = rings[Math.round(v * (rings.length - 1))], a = u * Math.PI * 2; let z, h, out;
        if (Array.isArray(r)) { const [dz, dh] = sup(a, r[0], r[1], 0.62); z = zc + dz; h = yo + dh; out = r[2]; }
        else { const [dz, dh] = sup(a, 0.185, 0.246, 0.62), c = Math.cos(a), s = Math.sin(a), Z = c > 0 ? z1 - zc : zc - z0, Hh = s > 0 ? H1 - yo : yo - H0, k = Math.min(Z / Math.max(1e-6, Math.abs(c)), Hh / Math.max(1e-6, Math.abs(s))); z = zc + dz + (c * k - dz) * r; h = yo + dh + (s * k - dh) * r; out = r === 1 ? 0.006 : 0.003 * (1 - r); }
        return [wallX(h, z) + out, F + h, z];
      }, ang, rings.map((_, k) => k / (rings.length - 1)), AX);
      // the corners of the panel: 32 rays do not end in them, so close them by moving the nearest ray
      both(g, 'wall', 'plastic');
      for (const sz of [-1, 1]) for (const top of [0, 1]) { // corner fillers
        const Z = sz > 0 ? z1 - zc : zc - z0, Hh = top ? H1 - yo : yo - H0, A = Math.atan2(Hh, Z), kA = (Math.floor(A / (2 * Math.PI) * NA)) * 2 * Math.PI / NA, kB = kA + 2 * Math.PI / NA, zA = zc + sz * Z, hA = yo + (top ? 1 : -1) * Z * Math.tan(kA), zB = zc + sz * Hh / Math.tan(kB), hB = yo + (top ? 1 : -1) * Hh, tri = [[zA, hA], [zA, hB], [zB, hB]].map(([z, h]) => [wallX(h, z) + 0.004, F + h, z]);
        const f = raw((sz > 0) === !!top ? [...tri[0], ...tri[2], ...tri[1]] : tri.flat(), [0, 1, 2]); f.computeVertexNormals(); if (f.attributes.normal.getX(0) > 0) { const p = f.attributes.position.array; for (let k = 0; k < 3; k++) [p[k], p[3 + k]] = [p[3 + k], p[k]]; f.computeVertexNormals(); } both(f, 'wall');
      }
      // rubber seal, and the pane frame outside it
      both(surf((u, v) => { const a = u * Math.PI * 2, t = v * Math.PI, [dz, dh] = sup(a, 0.108 - 0.007 * Math.sin(t), 0.159 - 0.007 * Math.sin(t), 0.62); return [wallX(yo + dh, zc + dz) + 0.082 - 0.006 * Math.cos(t) - 0.004, F + yo + dh, zc + dz]; }, ang, 2, AX), 'grey', 'rubber');
    });
    const wall = (pr, col, mat, z0 = PART.front, z1 = PART.rear + 0.02, n = 40) => both(surf((u, v) => { const h = pr[Math.round(u * (pr.length - 1))], z = z0 + (z1 - z0) * v; return [wallX(h[0], z) + (h[1] || 0), F + h[0], z]; }, pr.map((_, i) => i / (pr.length - 1)), n, AX), col, mat);
    wall([[0.02, 0], [0.12], [0.24], [0.36], [0.43], [0.446, 0.005], [0.46, 0.006]], 'dado', 'side');         // lower panel with the air grille
    for (let z = PART.front + 0.3; z < PART.rear - 0.2; z += 0.538) both(at(rb(0.006, 0.05, 0.40, 0.003), wallX(0.09, z) - 0.002, F + 0.09, z), 'dark', 'rubber');
    wall([[1.42, 0.006], [1.434, 0], [1.48, 0], [1.52, 0]], 'wall', 'plastic');
    // lamp between wall and bins
    wall([[1.52, 0], [1.55, -0.01], [1.575, -0.05]], 'white', 'plastic'); both(surf((u, v) => { const z = PART.front + 0.05 + (PART.rear - PART.front - 0.1) * v; return [1.60 - 0.05 * u, F + 1.572 + 0.004 * u, z]; }, 1, 40, AX), 'lamp', 'lamp');
    // plain walls in the entrance and galley areas, with a hole for each door
    for (const [z0, z1, d] of [[PART.cockpit, PART.front, DOORS['1L'].z], [PART.rear, PART.aft, DOORS['2L'].z]]) {
      const w = DOOR.w / 2 + 0.03, hs = [0, 0.2, 0.45, 0.7, 0.95, 1.2, 1.4, 1.6, 1.8, DOOR.h + 0.03, 2.05]; const seg = (a, b, hh) => both(surf((u, v) => { const h = hh[Math.round(u * (hh.length - 1))], z = a + (b - a) * v; return [wallX(h, z), F + h, z]; }, hh.map((_, i) => i / (hh.length - 1)), 4, AX), 'wall');
      seg(z0, d - w, hs); seg(d + w, z1, hs); seg(d - w, d + w, hs.slice(-2));
      // door frame: 10 cm deep to the skin
      const fr = [[-w, 0], [-w, DOOR.h * 0.35], [-w, DOOR.h * 0.7], [-w, DOOR.h - 0.05], [-w + 0.004, DOOR.h + 0.03], [w - 0.004, DOOR.h + 0.03], [w, DOOR.h - 0.05], [w, DOOR.h * 0.7], [w, DOOR.h * 0.35], [w, 0]];
      both(surf((u, v) => { const [dz, h] = fr[Math.round(u * 9)]; return [wallX(h, d + dz) + v * 0.115, F + h, d + dz]; }, fr.map((_, i) => i / 9), 1, [null, F + 1, d]), 'grey');
      both(at(rb(0.16, 0.008, 2 * w, 0.003), wallX(0, d) + 0.06, F + 0.002, d), 'alu', 'metal');
    }
  }
  // ---- things on the shell that do not move
  function fittings() {
    node('shell');
    // cockpit wall and door
    const wz = PART.cockpit; put(at(rb(3.5, 2.3, 0.03, 0.004), 0, F + 1.1, wz - 0.015), 'part');
    put(at(rb(0.64, 1.93, 0.035, 0.012, [2, 4, 1], 2), 0, F + 0.975, wz + 0.015), 'wall'); for (const x of [-0.35, 0.35]) put(at(rb(0.05, 2.0, 0.05, 0.012), x, F + 1.0, wz + 0.015), 'grey'); put(at(rb(0.75, 0.06, 0.05, 0.012), 0, F + 1.98, wz + 0.015), 'grey');
    put(at(cyl(0.014, 0.02, 14), 0, F + 1.55, wz + 0.035, Math.PI / 2), 'dark', 'gloss'); put(at(rb(0.10, 0.025, 0.03, 0.01), 0.23, F + 1.02, wz + 0.05), 'alu', 'metal'); put(at(rb(0.05, 0.16, 0.012, 0.005), 0.23, F + 1.0, wz + 0.035), 'alu', 'metal'); put(at(rb(0.42, 0.30, 0.01, 0.006), 0, F + 0.32, wz + 0.034), 'grey', 'side'); for (let k = 0; k < 6; k++) put(at(rb(0.38, 0.012, 0.01, 0.004), 0, F + 0.21 + k * 0.042, wz + 0.041), 'dark', 'rubber');
    put(at(rb(0.075, 0.10, 0.016, 0.005), 0.45, F + 1.32, wz + 0.012), 'dark', 'gloss'); put(at(quad(0.065, 0.09), 0.45, F + 1.32, wz + 0.021), 'white', 'print', 'keypad');
    // partitions: full height at the front, at the class change and the rear
    const wallTo = (s, x0, z, h1, t = 0.034, col = 'part') => { // follows the side wall
      const o = [[x0, 0], ...[0, 0.45, 0.95, 1.2, 1.4, 1.5].map((h) => [wallX(h, z) - 0.002, h])]; if (h1 > 1.6) o.push([wallX(1.7, z), 1.7], [wallX(1.9, z), 1.9], [wallX(2.03, z), 2.03], [0.585, 2.11], [0.44, 2.20]); else o.push([wallX(1.5, z) - 0.05, h1]); if (h1 > 1.6) o.push([x0, 2.21]); else o.push([x0 + 0.06, h1], [x0, h1 - 0.06]);
      const g = plate(o, t, 0.006); g.translate(0, F, z - t / 2); put(s > 0 ? g : mirror(g), col); };
    for (const s of [-1, 1]) {
      wallTo(s, 0.40, PART.front, 2.1); put(at(rb(0.05, 2.14, 0.06, 0.02), s * 0.40, F + 1.07, PART.front), 'grey');
      put(at(rb(1.05, 0.62, 0.012, 0.005), s * 1.05, F + 0.36, PART.front + 0.021), 'carpet', 'carpet'); put(at(rb(0.32, 0.20, 0.025, 0.008), s * 1.05, F + 0.86, PART.front + 0.028), 'shell'); put(at(quad(0.15, 0.225), s * 0.98, F + 0.95, PART.front + 0.024), 'white', 'print', 'card'); put(at(quad(0.15, 0.225), s * 1.13, F + 0.95, PART.front + 0.026), 'white', 'print', 'mag');
      put(at(quad(0.92, 0.66), s * 1.07, F + 1.24, PART.front + 0.0185), 'white', 'print', 'art');
      wallTo(s, 0.52, PART.class, 1.38, 0.030); put(at(rb(1.0, 0.62, 0.012, 0.005), s * 1.15, F + 0.36, PART.class + 0.019), 'carpet', 'carpet'); put(at(rb(0.9, 0.62, 0.012, 0.005), s * 1.15, F + 0.36, PART.class - 0.019), 'carpet', 'carpet'); put(at(rb(0.30, 0.19, 0.022, 0.008), s * 1.05, F + 0.84, PART.class + 0.024), 'shell'); put(at(quad(0.14, 0.21), s * 1.05, F + 0.93, PART.class + 0.022), 'white', 'print', 'card');
      // curtain, drawn back
      const cur2 = surf((u, v) => { const a = u * Math.PI * 9; return [s * (0.47 + 0.030 * Math.sin(a) * (0.6 + 0.4 * v)), F + 0.12 + v * 1.98, PART.class - 0.02 + (u - 0.5) * (0.22 + 0.05 * (1 - v)) + 0.012 * Math.cos(a * 2)]; }, 54, 5, s > 0); put(cur2, 'curtain', 'cloth'); const back = surf((u, v) => { const a = u * Math.PI * 9; return [s * (0.47 + 0.030 * Math.sin(a) * (0.6 + 0.4 * v)), F + 0.12 + v * 1.98, PART.class - 0.02 + (u - 0.5) * (0.22 + 0.05 * (1 - v)) + 0.012 * Math.cos(a * 2)]; }, 54, 5, s < 0); put(back, 'curtain', 'cloth');
      put(at(rb(0.02, 0.02, 0.42, 0.006), s * 0.47, F + 2.105, PART.class), 'alu', 'metal');
    }
    // hanging signs. EXIT over the aisle at the doors and at the wings, belt sign above each second row on the ceiling is in the PSU
    node('signs');
    const sign = (z, pic, face, w = 0.30, h = 0.10, y = 2.07) => { put(at(rb(w + 0.03, h + 0.03, 0.045, 0.012), 0, F + y, z), 'white'); for (const f of face) put(at(quad(w, h), 0, F + y, z + f * 0.0235, 0, f > 0 ? 0 : Math.PI), 'white', 'sign', pic); };
    sign(-10.90, 'exit', [-1, 1]); sign(12.40, 'exit', [-1, 1]); sign(-1.72, 'exitUp', [-1, 1], 0.27, 0.09, 2.10);
    for (const s of [-1, 1]) { for (const z of [DOORS['1L'].z, DOORS['2L'].z]) { const x = wallX(1.98, z) - 0.03; put(at(rb(0.03, 0.12, 0.36, 0.01), s * x, F + 1.98, z, 0, 0, s * 0.5), 'white'); put(at(quad(0.32, 0.106).translate(0, 0, 0.0165).rotateY(-s * Math.PI / 2).rotateZ(s * 0.5), s * x, F + 1.98, z), 'white', 'sign', 'exit'); }
      for (const z of HATCH) { const x = wallX(1.47, z) - 0.02; put(at(quad(0.24, 0.08), s * x, F + 1.475, z, 0, -s * Math.PI / 2), 'white', 'sign', 'exit'); } }
    // floor path light: a line on each side of the aisle; red at the exits
    node('path'); for (const s of [-1, 1]) { put(at(rb(0.018, 0.004, PART.rear - PART.front - 0.2, 0.0015, [1, 1, 60]), s * 0.232, F + 0.003, (PART.rear + PART.front) / 2), 'white', 'path'); for (const z of [...HATCH, DOORS['1L'].z, DOORS['2L'].z]) put(at(rb(0.02, 0.004, 0.5, 0.0015), s * 0.232, F + 0.005, z), 'red', 'path'); }
  }

  // ---- seats: one block of 3 or 2, origin on the floor below the hip points, looks to -z
  function seat(name, n) {
    node(name); const biz = n === 2, X = biz ? L.X2 : L.X3, mid = biz ? (X[0] + X[1]) / 2 : X[1], w = biz ? 0.52 : 0.445, col = 'seat', zb = L.backZ;
    for (const xx of X) {
      const x = xx - mid;
      // cushion: crown, front edge rolls down, seam line across
      put(at(bend(rb(w, 0.125, 0.50, 0.045, [4, 1, 5], 2), (a, b, c) => { const u = a / (w / 2), t = (c + 0.25) / 0.5; const top = b > 0 ? 1 : 0; return [a, b + top * (0.016 * (1 - u * u) - 0.018 * (t - 0.35) - 0.030 * Math.max(0, 0.16 - t) / 0.16 - 0.006 * Math.exp(-(((Math.abs(u) - 0.72) / 0.07) ** 2))), c]; }), x, 0.405, -0.185), col, 'seat');
      // back: side bolsters, lumbar, seam above the shoulders, then the head part
      const bh = biz ? 0.80 : 0.76, h0 = 0.42;
      put(bend(rb(w, bh, 0.085, 0.035, [6, 12, 1], 2), (a, b, c) => { const u = a / (w / 2), t = b / bh + 0.5, h = h0 + t * bh, front = c < 0 ? 1 : 0, head = Math.max(0, Math.min(1, (t - 0.77) / 0.05));
        const nar = 1 - 0.10 * head - 0.10 * Math.max(0, t - 0.93) / 0.07; const d = front * ((0.020 * Math.exp(-(((t - 0.24) / 0.17) ** 2)) + 0.012) * (1 - u ** 4) * (1 - head) + 0.026 * u * u * (1 - head) + head * (0.022 + 0.022 * u ** 4) - 0.014 * Math.exp(-(((t - 0.765) / 0.016) ** 2)) - 0.007 * Math.exp(-(((t - 0.42) / 0.014) ** 2)) - 0.006 * Math.exp(-(((Math.abs(u) - 0.70) / 0.06) ** 2)) * (1 - head));
        return [x + a * nar, h, zb(h) - 0.012 + c * (1 - 0.25 * t) - d]; }), col, 'seat');
      // headrest cover: a thin cloth over the top
      put(surf((u, v) => { const a = (u - 0.5) * (w - 0.13), s = v * 2 - 1, h = 0.42 + bh + 0.006 - Math.max(0, Math.abs(s) - 0.12) * 0.215; return [x + a, h - 0.004 * (2 * u - 1) ** 2, zb(h) - 0.012 + (s < 0 ? -1 : 1) * Math.min(1, Math.abs(s) / 0.12) * (s < 0 ? 0.0625 + 0.010 * (2 * u - 1) ** 4 : 0.040)]; }, 6, 14, { away: [x, 1.1, zb(1.1)] }), 'head', 'cloth');
      // hard shell behind, tray, pocket with card and magazine
      put(bend(rb(w - 0.01, bh - 0.06, 0.03, 0.012, [2, 4, 1]), (a, b, c) => { const t = b / (bh - 0.06) + 0.5, h = h0 + 0.02 + t * (bh - 0.06); return [x + a * (1 - 0.10 * Math.max(0, (t - 0.8) / 0.2)), h, zb(h) + 0.035 - 0.008 * t + c]; }), 'shell', 'side');
      put(bend(rb(w - 0.06, 0.245, 0.018, 0.008), (a, b, c) => { const h = 0.86 + b; return [x + a, h, zb(h) + 0.062 - 0.006 * (h - 0.42) + c]; }), 'grey', 'side'); put(at(rb(0.05, 0.022, 0.016, 0.006), x, 0.998, zb(0.998) + 0.063), 'shell');
      put(bend(rb(w - 0.05, 0.20, 0.022, 0.010, [3, 2, 1]), (a, b, c) => { const h = 0.575 + b, u = a / (w / 2); return [x + a, h, zb(h) + 0.058 + c + 0.016 * (1 - u * u) * (b > 0 ? 1 : 0.4)]; }), 'shell', 'seat');
      const cz = (h) => zb(h) + 0.056; put(surf((u, v) => [x - 0.165 + u * 0.15, 0.60 + v * 0.115, cz(0.60 + v * 0.115)], 1, 1, [null, null, 9]), 'white', 'print', 'card'); put(surf((u, v) => [x - 0.005 + u * 0.155, 0.60 + v * 0.105, cz(0.60 + v * 0.105) + 0.002], 1, 1, [null, null, 9]), 'white', 'print', 'mag');
      // belt halves on an empty seat are drawn at run time; the vest bag is below the cushion
      put(at(rb(0.24, 0.07, 0.20, 0.015), x, 0.30, -0.14), 'dark', 'cloth');
    }
    // arm rests
    const half = (X[X.length - 1] - X[0]) / 2, ax = biz ? [-half - 0.315, 0, half + 0.315] : [-1.5, -0.5, 0.5, 1.5].map((k) => k * 0.505);
    for (const a of ax) { const aw = biz ? (a === 0 ? 0.12 : 0.075) : 0.046; put(bend(rb(aw, 0.042, 0.40, 0.016, [1, 1, 3]), (p, q, r) => [a + p, 0.655 + q - 0.012 * Math.max(0, -r - 0.12) / 0.08, -0.075 + r]), 'shell', 'side'); put(at(plate([[-0.12, 0], [0.13, 0], [0.13, 0.20], [0.05, 0.235], [-0.10, 0.235]], aw * 0.55, 0.003), a - aw * 0.275, 0.42, 0, 0, Math.PI / 2), 'grey', 'side'); if (!biz) put(at(cyl(0.007, 0.004, 10), a + aw / 2, 0.66, -0.20, 0, 0, Math.PI / 2), 'dark', 'rubber'); }
    // frame: two beams, two leg sets, bar for bags
    const wd = 2 * half + w; for (const [y, z, r] of [[0.325, -0.27, 0.021], [0.325, 0.04, 0.021], [0.10, -0.40, 0.009]]) put(at(cyl(r, wd, 10), 0, y, z, 0, 0, Math.PI / 2), 'alu', 'metal');
    for (const lx of [-wd * 0.31, wd * 0.31]) { put(tube([[lx, 0.32, -0.27], [lx, 0.18, -0.285], [lx, 0.02, -0.30]], 0.016, 7, 4), 'alu', 'metal'); put(tube([[lx, 0.32, 0.04], [lx, 0.17, 0.10], [lx, 0.02, 0.17]], 0.018, 7, 4), 'alu', 'metal'); put(tube([[lx, 0.30, 0.02], [lx, 0.04, -0.27]], 0.011, 6, 2), 'alu', 'metal'); put(at(rb(0.045, 0.022, 0.56, 0.008), lx, 0.011, -0.07), 'grey', 'metal'); put(tube([[lx, 0.30, -0.27], [lx, 0.11, -0.40]], 0.008, 5, 2), 'alu', 'metal'); }
  }
  // ---- bins
  function bins() {
    const lip = [[0.655, 2.045], [0.70, 2.00], [0.745, 1.93], [0.785, 1.84], [0.812, 1.74], [0.828, 1.665], [0.834, 1.625], [0.850, 1.602], [0.885, 1.595]];
    node('bindoor');                                       // 1 m long, right side, turns about the top edge (0.655, 2.045)
    const len = 1.0, prof = lip.slice(0, 8); const f = (inset) => (u, v) => { const i = u * 7, a = prof[Math.floor(i)], b = prof[Math.min(7, Math.floor(i) + 1)], t = i % 1, e = Math.min(v, 1 - v) * len, r = Math.max(0, 0.014 - e) / 0.014; return [a[0] + (b[0] - a[0]) * t + inset + 0.006 * r * r, a[1] + (b[1] - a[1]) * t, (v - 0.5) * len * 0.992]; };
    const vs = [0, 0.004, 0.014, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.986, 0.996, 1]; put(surf(f(0), 14, vs, [0, 1.2, null]), 'bin'); put(surf(f(0.022), 7, [0, 0.33, 0.66, 1], [1.2, 1.9, null]), 'white');
    for (const e of [0, 1]) put(surf((u, v) => { const p = f(v * 0.022)(u, e); p[2] = (e - 0.5) * len * 0.992; return p; }, 7, 1, [null, null, e ? 9 : -9]), 'bin');
    put(at(rb(0.012, 0.030, 0.13, 0.005), 0.8275, 1.648, 0, 0, 0, 0.2), 'grey', 'metal'); put(at(rb(0.006, 0.016, 0.10, 0.003), 0.820, 1.648, 0, 0, 0, 0.2), 'dark', 'rubber');
    node('binbox');                                        // the shelf behind the door, 1 m long
    const box = [[0.885, 1.595], [0.88, 1.625], [1.36, 1.605], [1.50, 1.70], [1.40, 1.93], [1.16, 2.06], [0.70, 2.075]]; put(surf((u, v) => { const [x, h] = box[Math.round(u * 6)]; return [x, h, v - 0.5]; }, box.map((_, i) => i / 6), 2, [1.0, 1.85, null]), 'white');
    for (const e of [-1, 1]) { const g = crease(new THREE.ShapeGeometry(new THREE.Shape([...box, [0.70, 2.0], [0.83, 1.67]].map((p) => new THREE.Vector2(...p))))); put(at(g, 0, 0, e * 0.499), 'white'); const h = g.clone(); h.scale(1, 1, -1); h.translate(0, 0, 0); const nn = h.toNonIndexed(), a = nn.attributes.position.array; for (let i = 0; i < a.length; i += 9) for (let k = 0; k < 3; k++) [a[i + k], a[i + 3 + k]] = [a[i + 3 + k], a[i + k]]; nn.computeVertexNormals(); nn.translate(0, 0, 0); put(at(nn, 0, 0, 2 * e * 0.499), 'white'); }
    // under side, from the lip to the wall lamp: the PSU rail
    node('shell'); both(surf((u, v) => { const p = [[0.850, 1.602], [0.885, 1.592], [0.95, 1.588], [1.42, 1.572], [1.50, 1.575], [1.555, 1.60]][Math.round(u * 5)]; return [p[0], F + p[1], PART.front + (PART.rear - PART.front) * v]; }, [0, 0.2, 0.4, 0.6, 0.8, 1], 44, AX), 'bin');
    both(surf((u, v) => { const p = [[0.625, 2.06], [0.655, 2.05]][u]; return [p[0], F + p[1], PART.front + (PART.rear - PART.front) * v]; }, 1, 30, AX), 'bin');
  }
  // ---- service unit above each seat row: lamps, air, call button, signs, mask box
  function psu() {
    node('psu'); const y = (x) => 1.588 - (x - 0.95) * 0.034 - 0.006;   // right side, origin: floor, row hip point
    const tilt = -0.034, P2 = (g, x, z, d = 0) => at(g, x, y(x) - d, z, 0, 0, tilt);
    put(P2(rb(0.44, 0.012, 0.62, 0.005), 1.18, -0.30), 'wall');
    for (const x of [1.03, 1.18, 1.33]) { put(P2(cyl(0.024, 0.014, 14, 0.027), x, -0.11, 0.010), 'grey'); put(P2(cyl(0.016, 0.004, 12), x, -0.11, 0.018), 'lamp', 'sign', undefined); put(P2(cyl(0.021, 0.018, 12, 0.026), x, -0.20, 0.012), 'shell', 'gloss'); put(P2(cyl(0.010, 0.012, 10), x, -0.20, 0.024), 'grey', 'metal'); put(P2(rb(0.022, 0.006, 0.022, 0.003), x, -0.045, 0.008), 'dado'); }
    put(P2(rb(0.040, 0.006, 0.026, 0.003), 1.18, -0.255, 0.008), 'dado');
    node('psusign'); for (const [pic, x] of [['belt', 1.10], ['smoke', 1.26]]) put(at(quad(0.115, 0.080), x, F * 0 + y(x) - 0.013, -0.318, Math.PI / 2, 0, 0).rotateZ(0), 'white', 'sign', pic);
    node('maskdoor');                                      // turns about its outer edge; origin on the hinge
    put(at(rb(0.24, 0.007, 0.20, 0.003), -0.12, 0, 0), 'wall'); put(at(rb(0.02, 0.004, 0.05, 0.002), -0.225, -0.004, 0), 'dado');
    node('mask');                                          // yellow cup, clear bag, tube up to y = 0.52
    put(new THREE.LatheGeometry([[0.0, 0.050], [0.016, 0.049], [0.022, 0.040], [0.030, 0.022], [0.037, 0.0], [0.039, -0.006], [0.036, -0.006], [0.034, 0.0], [0.026, 0.024], [0.012, 0.042], [0, 0.044]].map((p) => new THREE.Vector2(...p)), 14), 'yellow', 'rubber');
    put(bend(new THREE.SphereGeometry(1, 8, 8), (a, b, c) => [a * 0.034, 0.105 + b * 0.055, c * 0.010]), '#e9e7da', 'gloss'); put(at(cyl(0.0032, 0.36, 5), 0, 0.34, 0), '#e9ece9', 'gloss'); put(new THREE.TorusGeometry(0.040, 0.0016, 4, 16, Math.PI * 1.2).rotateX(0.4), '#f3f1e8', 'cloth');
  }
  // ---- doors: inside lining (origin: floor, door centre, the wall line) and outside skin
  function doors() {
    const door = (name, z) => {
      node(name); const w = DOOR.w, H = DOOR.h, wx = (h, dz) => wallX(h, z + dz) - 0.004, hs = [0, 0.03, 0.2, 0.45, 0.7, 0.95, 1.2, 1.4, 1.6, 1.72, 1.80, H];
      put(surf((u, v) => { const h = hs[Math.round(u * 11)] * (H + 0.034) / H, dz = (v - 0.5) * (w + 0.058); const ed = Math.min(1, Math.min(Math.min(v, 1 - v) * w, h, H + 0.034 - h) / 0.03); return [wx(h, dz) + 0.03 * (1 - ed), h, dz]; }, hs.map((_, i) => i / 11), [0, 0.03, 0.12, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.88, 0.97, 1], [0, 1, null]), 'wall', 'side');
      // slide pack: the big box at the foot of the door
      put(bend(rb(0.20, 0.60, w - 0.08, 0.055, [1, 4, 2], 2), (a, b, c) => { const h = 0.34 + b; return [wx(h, c) - 0.10 + a - 0.02 * Math.sin((h / 0.62) * 3), h, c]; }), 'part', 'side'); put(at(quad(0.18, 0.18), wx(0.40, 0) - 0.224, 0.46, 0, 0, -Math.PI / 2), 'white', 'print', 'door');
      // window
      put(at(new THREE.TorusGeometry(0.095, 0.020, 8, 24).rotateY(Math.PI / 2).rotateZ(0.13), wx(1.18, 0) - 0.006, 1.18, 0), 'white'); put(at(new THREE.CircleGeometry(0.086, 24).rotateY(-Math.PI / 2).rotateZ(0.13), wx(1.18, 0) - 0.008, 1.18, 0), '#a9c3d6', 'lamp');
      // big lever, arm/disarm lever, assist handle
      put(tube([[wx(1.0, 0) - 0.03, 0.98, 0.27], [wx(1.0, 0) - 0.075, 0.99, 0.24], [wx(1.0, 0) - 0.080, 0.96, 0.05], [wx(0.95, 0) - 0.078, 0.90, -0.14]], 0.016, 8, 12), 'alu', 'metal'); put(at(cyl(0.055, 0.05, 18), wx(0.98, 0) - 0.01, 0.98, 0.27, 0, 0, Math.PI / 2), 'grey'); put(at(rb(0.05, 0.12, 0.10, 0.018), wx(1.40, 0) - 0.015, 1.42, -0.24), 'grey'); put(at(rb(0.03, 0.03, 0.11, 0.012), wx(1.40, 0) - 0.05, 1.41, -0.24, 0.5), 'red', 'gloss'); put(tube([[wx(1.3, 0), 1.30, 0.33], [wx(1.3, 0) - 0.05, 1.27, 0.33], [wx(1.1, 0) - 0.05, 1.10, 0.33], [wx(1.1, 0), 1.06, 0.33]], 0.011, 6, 10), 'grey', 'metal');
      node(name + 'out'); const out = (h, dz) => table([[0, 1.90], [0.25, 1.935], [0.65, 1.978], [0.95, 1.985], [1.25, 1.935], [1.45, 1.885], [1.65, 1.80], [1.85, 1.66]], h) * skinW(z + dz) / 1.98 - (name === 'door2' ? 0.02 : 0);
      put(surf((u, v) => { const h = -0.02 + u * (H + 0.06), e = Math.max(0, h - H + 0.10) / 0.14, dz = (v - 0.5) * (w - 0.10 * e * e); return [out(h, dz), h, dz]; }, 10, 5, [9, 1, null]), 'white', 'gloss'); put(at(rb(0.02, 0.05, 0.22, 0.008), out(0.95, 0) - 0.004, 0.95, 0.18), 'alu', 'metal'); put(at(new THREE.CircleGeometry(0.075, 20), out(1.18, 0) + 0.004, 1.18, 0, 0, Math.PI / 2), 'dark', 'gloss');
      put(surf((u, v) => { const h = -0.02 + u * (H + 0.06), dz = (v - 0.5) * w; return [wx(h, dz) + 0.03, h, dz]; }, 6, 2, [0, 1, null]), 'grey'); put(surf((u, v) => { const t = u * 4, k = Math.floor(t) % 4, r = t % 1, P = [[-w / 2, -0.02], [w / 2, -0.02], [w / 2, H + 0.02], [-w / 2, H + 0.02], [-w / 2, -0.02]], a = P[k], b = P[k + 1] || P[4], dz = a[0] + (b[0] - a[0]) * r, h = a[1] + (b[1] - a[1]) * r; return [u >= 1 ? (v ? out(-0.02, -w / 2) : wx(0, -w / 2) + 0.03) : v ? out(h, dz) : wx(h, dz) + 0.03, u >= 1 ? -0.02 : h, u >= 1 ? -w / 2 : dz]; }, 16, 1, { away: [null, 0.9, 0] }), 'grey');
      node(name + 'hole'); put(surf((u, v) => { const h = -0.01 + u * (H + 0.03), e = Math.max(0, h - H + 0.12) / 0.15, dz = (v - 0.5) * (w - 0.10 * e * e); return [out(h, dz) + 0.012, h, dz]; }, 10, 5, [9, 1, null]), 'dark');
    };
    door('door1', DOORS['1L'].z); door('door2', DOORS['2L'].z);
    // overwing hatch: lining around the window, red cover handle on top, arm grip below. origin: window centre height 0
    node('hatch'); const z = HATCH[0], y0 = WIN_Y - F, hx = (h, dz) => wallX(h, z + dz), ring = [[0.107, 0.158, 0.080], [0.128, 0.182, 0.018], [0.150, 0.208, -0.012], [0.165, 0.225, -0.014], [0.215, 0.36, -0.016], [0.232, 0.45, -0.016], [0.238, 0.462, 0.004]];
    put(surf((u, v) => { const r = ring[Math.round(v * 6)], a = u * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 0.62 - 0.3 * v, dz = Math.sign(c) * Math.abs(c) ** e * r[0], dh = Math.sign(s) * Math.abs(s) ** e * r[1]; return [hx(y0 + dh, dz) + r[2], y0 + dh, dz]; }, 36, 6, [0, 1, null]), 'wall', 'side');
    put(at(rb(0.03, 0.055, 0.20, 0.012), hx(y0 + 0.34, 0) - 0.024, y0 + 0.34, 0), 'grey'); put(at(quad(0.17, 0.040), hx(y0 + 0.34, 0) - 0.0405, y0 + 0.34, 0, 0, -Math.PI / 2), 'red', 'gloss'); put(at(quad(0.24, 0.10), hx(y0 - 0.32, 0) - 0.0185, y0 - 0.33, 0, 0, -Math.PI / 2), 'white', 'print', 'hatch');
    node('hatchout'); const so = (h) => table([[0.35, 1.955], [0.65, 1.978], [0.95, 1.985], [1.25, 1.935], [1.45, 1.885]], h); put(surf((u, v) => { const h = 0.42 + u * 1.0; return [so(h), h, (v - 0.5) * 0.46]; }, 8, 2, [9, 1, null]), 'white', 'gloss'); put(surf((u, v) => { const h = 0.42 + u * 1.0; return [so(h) - 0.09, h, (v - 0.5) * 0.46]; }, 4, 1, [0, 1, null]), 'grey');
    node('hatchhole'); put(surf((u, v) => { const h = 0.41 + u * 1.02; return [so(h) + 0.012, h, (v - 0.5) * 0.47]; }, 8, 2, [9, 1, null]), 'dark');
  }
  // ---- galleys
  function galleys() {
    node('shell');
    /** A wall of galley compartments in a w x h frame, front to +z, origin at the lower left. rows: [y0, y1, [kind...]] */
    const wallOf = (w, rows, place) => { const out = (g, ...a) => put(place(g), ...a); out(at(rb(w, 2.10, 0.06, 0.004), w / 2, 1.05, -0.075), 'steel', 'metal');
      for (const [y0, y1, list, d = 0] of rows) { const tot = list.reduce((s, k) => s + (k[1] || 1), 0); let x = 0; for (const [kind, wt = 1] of list) { const cw = w * wt / tot, cx = x + cw / 2, cy = (y0 + y1) / 2, ch = y1 - y0; x += cw;
        if (kind === 'gap') continue; const face = (c, m) => out(at(rb(cw - 0.014, ch - 0.014, 0.045, 0.007), cx, cy, d - 0.022), c, m);
        const latch = (yy, xx = cx) => { out(at(rb(0.05, 0.020, 0.012, 0.004), xx, yy, d + 0.006), 'red', 'gloss'); out(at(cyl(0.007, 0.02, 8), xx, yy, d + 0.008, Math.PI / 2), 'alu', 'metal'); };
        if (kind === 'box') { face('part', 'side'); latch(y1 - 0.045); out(at(rb(cw * 0.45, 0.016, 0.022, 0.006), cx, cy - ch * 0.12, d + 0.010), 'alu', 'metal'); }
        if (kind === 'trolley') { face('#d5d4cf', 'side'); out(at(rb(cw - 0.05, ch - 0.12, 0.012, 0.012), cx, cy - 0.01, d + 0.004), 'steel', 'metal'); latch(y1 - 0.03); out(at(rb(cw * 0.62, 0.030, 0.030, 0.012), cx, y1 - 0.12, d + 0.018), 'shell'); out(at(rb(cw * 0.5, 0.05, 0.012, 0.006), cx, y0 + 0.05, d + 0.008), 'red', 'gloss'); }
        if (kind === 'oven') { face('steel', 'metal'); out(at(rb(cw - 0.06, ch * 0.62, 0.016, 0.012), cx, cy - ch * 0.12, d + 0.004), 'dark', 'gloss'); out(at(rb(cw - 0.12, 0.018, 0.024, 0.008), cx, cy + ch * 0.23, d + 0.016), 'alu', 'metal'); for (let k = 0; k < 3; k++) out(at(cyl(0.013, 0.014, 12), cx - 0.05 + k * 0.05, y1 - 0.045, d + 0.008, Math.PI / 2), k ? 'dark' : 'red', 'gloss'); }
        if (kind === 'coffee') { face('dark', 'gloss'); out(at(rb(cw * 0.72, ch * 0.30, 0.05, 0.012), cx, y1 - ch * 0.20, d + 0.02), 'steel', 'metal'); out(at(cyl(0.060, 0.13, 16, 0.045), cx, y0 + 0.085, d + 0.035), 'steel', 'metal'); out(at(cyl(0.030, 0.02, 12), cx, y0 + 0.155, d + 0.035), 'dark'); out(tube([[cx + 0.055, y0 + 0.13, d + 0.04], [cx + 0.10, y0 + 0.12, d + 0.04], [cx + 0.10, y0 + 0.05, d + 0.04], [cx + 0.058, y0 + 0.04, d + 0.04]], 0.008, 6, 8), 'dark'); }
        if (kind === 'panel') { face('shell'); out(at(quad(cw - 0.05, ch - 0.04), cx, cy, d + 0.0025), 'white', 'print', 'galley'); }
        if (kind === 'counter') { out(at(rb(cw, 0.035, 0.16, 0.012, [3, 1, 1]), cx, y0 + 0.015, d + 0.03), 'alu', 'metal'); }
        if (kind === 'waste') { face('steel', 'metal'); out(at(rb(cw - 0.08, 0.15, 0.012, 0.012), cx, y1 - 0.13, d + 0.004), 'shell'); }
      } } };
    const g1 = PART.cockpit + 0.05; // front right: 1.2 m wide, looks to the left
    wallOf(1.16, [[0.03, 1.05, [['trolley'], ['trolley'], ['waste', 0.8], ['trolley']]], [1.05, 1.09, [['counter']]], [1.12, 1.44, [['coffee', 0.8], ['oven'], ['gap', 0.9]], -0.02], [1.46, 1.58, [['panel', 1], ['panel', 1]], -0.0], [1.60, 1.84, [['box'], ['box'], ['box']]], [1.85, 2.09, [['box', 1.5], ['box', 1.5]]]], (g) => at(g, 0.66, F, g1, 0, -Math.PI / 2, 0));
    const side = (s, x0, z, h = 2.12, f = 1) => { const o = [[x0, 0], ...[0, 0.45, 0.95, 1.2, 1.5, 1.8, 2.0].map((k) => [wallX(k, z) - 0.002, k]), [x0, h]]; const g = plate(o, 0.03, 0.004); g.translate(0, F, z - (f > 0 ? 0.03 : 0)); put(s > 0 ? g : mirror(g), 'part'); };
    side(1, 0.60, -12.12); put(at(quad(0.92, 0.66), 1.15, F + 1.28, -12.1185), 'white', 'print', 'art'); put(at(rb(0.06, 2.1, 0.05, 0.02), 0.62, F + 1.05, -12.14), 'grey');
    // rear galley: full width, looks forward
    const zg = 13.86, wg = 2 * wallX(0.9, 14.0) - 0.10; wallOf(wg, [[0.03, 1.05, [['trolley'], ['trolley'], ['waste', 0.7], ['trolley'], ['trolley'], ['waste', 0.7], ['trolley'], ['trolley']]], [1.05, 1.09, [['counter']]], [1.12, 1.44, [['gap', 0.8], ['oven'], ['oven'], ['coffee', 0.8], ['coffee', 0.8], ['oven'], ['gap', 0.8]], -0.02], [1.46, 1.58, [['gap'], ['panel', 1.6], ['panel', 1.6], ['gap']]], [1.60, 1.86, [['gap', 0.4], ['box'], ['box'], ['box'], ['box'], ['box'], ['box'], ['gap', 0.4]]], [1.87, 2.10, [['gap', 0.9], ['box', 1.4], ['box', 1.4], ['box', 1.4], ['gap', 0.9]]]], (g) => at(g, wg / 2, F, zg, 0, Math.PI, 0));
    for (const s of [-1, 1]) { const o = plate([[wg / 2 - 0.004, 0], ...[0, 0.45, 0.95, 1.2, 1.5, 1.8, 2.05].map((h) => [Math.max(wg / 2, wallX(h, zg)) + 0.01, h]), [wg / 2 - 0.004, 2.05]], 0.02, 0.003); o.translate(0, F, zg); put(s > 0 ? o : mirror(o), 'grey'); }
    // emergency equipment: extinguisher, torch, megaphone, oxygen bottle
    const ext = (x, z, ry) => { put(at(cyl(0.052, 0.34, 16), x, F + 0.48, z), 'red', 'gloss'); put(at(new THREE.SphereGeometry(0.052, 16, 6, 0, 7, 0, Math.PI / 2), x, F + 0.65, z), 'red', 'gloss'); put(at(rb(0.03, 0.05, 0.10, 0.01), x, F + 0.72, z, 0, ry), 'dark'); put(tube([[x, F + 0.72, z], [x + 0.05 * Math.cos(ry), F + 0.70, z + 0.05], [x + 0.055, F + 0.50, z + 0.045]], 0.008, 6, 8), 'dark', 'rubber'); };
    ext(-0.60, PART.lavAft + 0.10, 0); ext(1.42, -12.02, 0);
  }
  // ---- lavatories. Local: x from the aisle wall outward, z 0..d. Right side; left ones are mirrored
  function lavs() {
    for (const [name, b] of Object.entries(L.LAVS)) {
      node(name); const D = b.z1 - b.z0, zc = (b.z0 + b.z1) / 2, W = (h, z) => wallX(h, z) - 0.035, x0 = b.x0, add = (g, ...a) => put(b.s > 0 ? g : mirror(g), ...a), addP = (g, x, y, z, rx, ry, pic, w, h, kind = 'print') => put(at(quad(w, h), b.s * x, y, z, rx, b.s > 0 ? ry : -ry), 'white', kind, pic);
      const hs = [0, 0.4, 0.8, 1.1, 1.4, 1.7, 1.95, 2.09]; const MID = [(x0 + 1.5) / 2, F + 1, zc], wl = (z, f) => add(surf((u, v) => { const h = hs[Math.round(v * 7)]; return [x0 + 0.02 + (W(h, z) - x0 - 0.02) * u, F + h, z]; }, 6, hs.map((_, i) => i / 7), [null, null, zc]), 'wall'); wl(b.z0 + 0.02, false); wl(b.z1 - 0.02, true);
      add(surf((u, v) => { const h = hs[Math.round(v * 7)], z = b.z0 + D * u; return [W(h, z), F + h, z]; }, 6, hs.map((_, i) => i / 7), MID), 'wall');
      add(surf((u, v) => [x0 + (W(2.0, zc) - x0) * u, F + 2.09, b.z0 + D * v], 4, 4, MID), 'ceil'); add(at(rb(0.34, 0.014, 0.10, 0.006), x0 + 0.42, F + 2.085, zc), 'lamp', 'lamp'); add(surf((u, v) => [x0 + (W(0, zc) - x0) * u, F + 0.003, b.z0 + D * v], 4, 4, MID), 'vinyl', 'side');
      // outside of the box, seen from the aisle, with the door hole
      const dw = 0.56, d0 = zc - dw / 2, d1 = zc + dw / 2; const pan = (z0, z1, h0, h1) => { if (z1 - z0 < 0.01) return; add(at(rb(0.03, h1 - h0, z1 - z0, 0.004), x0 + 0.005, F + (h0 + h1) / 2, (z0 + z1) / 2), 'part'); }; pan(b.z0, d0, 0, 2.12); pan(d1, b.z1, 0, 2.12); pan(d0, d1, 1.93, 2.12);
      for (const z of [d0, d1]) add(at(rb(0.05, 1.96, 0.03, 0.008), x0 + 0.005, F + 0.97, z), 'grey'); add(at(rb(0.05, 0.03, dw + 0.03, 0.008), x0 + 0.005, F + 1.935, zc), 'grey');
      for (const [z, f] of [[b.z0 - 0.0, -1], [b.z1 + 0.0, 1]]) { const o = [[x0 - 0.01, 0], ...[0, 0.45, 0.95, 1.2, 1.4, 1.5].map((h) => [wallX(h, z) - 0.002, h]), [wallX(1.7, z), 1.7], [wallX(1.9, z), 1.9], [wallX(2.03, z), 2.03], [x0 - 0.01, 2.12]]; const g = plate(o, 0.024, 0.003); g.translate(0, F, z - (f < 0 ? 0.024 : 0)); add(g, 'part'); }
      // toilet at the skin side, looks to the aisle
      const tx = W(0.42, zc) - 0.33, tz = zc + 0.02;
      add(at(bend(rb(0.46, 0.40, D - 0.05, 0.03, [2, 2, 6], 2), (x, y, z) => [x - (x < 0 ? 0.10 * Math.cos(Math.min(1, Math.abs(z) / 0.26) * 1.57) * (0.6 + 0.4 * (y / 0.4 + 0.5)) : 0) + 0.14, y, z]), tx, F + 0.20, zc), 'white', 'side');
      const oval = (rx, rz, n = 26) => Array.from({ length: n }, (_, i) => { const a = i / n * 2 * Math.PI; return [Math.cos(a) * rx * (Math.cos(a) < 0 ? 1.12 : 0.95), Math.sin(a) * rz]; });
      const loop = (pr, col, mat) => { const n = 28; add(surf((u, v) => { const [rx, rz, y] = pr[Math.round(v * (pr.length - 1))], a = u * 2 * Math.PI, c = Math.cos(a); return [tx + c * rx * (c < 0 ? 1.12 : 0.95), F + y, tz + Math.sin(a) * rz]; }, n, pr.map((_, i) => i / (pr.length - 1)), [tx, 9, tz]), col, mat); };
      loop([[0.215, 0.185, 0.400], [0.222, 0.192, 0.412], [0.215, 0.186, 0.424], [0.185, 0.157, 0.428], [0.155, 0.128, 0.424], [0.150, 0.123, 0.412], [0.150, 0.123, 0.400]], '#dad8d2', 'gloss');               // seat ring
      loop([[0.152, 0.126, 0.405], [0.140, 0.114, 0.33], [0.110, 0.090, 0.24], [0.060, 0.050, 0.185], [0.030, 0.026, 0.17]], 'steel', 'metal'); loop([[0.030, 0.026, 0.17], [0.0, 0.0, 0.165]], 'dark', 'rubber');
      { const lid = new THREE.Shape(oval(0.215, 0.188).map((p) => new THREE.Vector2(...p))); const g = crease(new THREE.ExtrudeGeometry(lid, { depth: 0.010, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 }), 0.6); g.rotateX(Math.PI / 2); g.translate(-0.205, 0, 0); g.rotateZ(-1.38 - Math.PI * 0 + Math.PI); g.scale(1, 1, 1); g.computeBoundingBox(); add(at(g, tx + 0.205, F + 0.432 - 0, tz), '#dad8d2', 'gloss'); }
      add(at(cyl(0.018, 0.012, 14), W(0.95, zc + 0.3) - 0.008, F + 0.92, zc + 0.27, 0, 0, Math.PI / 2), '#3f7fc4', 'gloss'); addP(null, W(0.98, zc + 0.27) - 0.004, F + 0.99, zc + 0.27, 0, -Math.PI / 2, 'flush', 0.09, 0.045);
      // vanity along the front wall: counter, steel basin, tap, waste flap, mirror, towels
      const vz = b.z0 + 0.02, vx0 = x0 + 0.05, vw = tx - 0.30 - vx0 + 0.12, vd = 0.27, vc = vx0 + vw / 2; const front = (x) => vd - 0.05 * ((x - vc) / (vw / 2)) ** 2;
      { const top = new THREE.Shape(), hw = vw / 2, P2 = []; for (let i = 0; i <= 14; i++) { const x = -hw + vw * i / 14; P2.push([x, -front(vc + x)]); } top.moveTo(-hw, 0); for (const q of P2) top.lineTo(...q); top.lineTo(hw, 0); const hole = new THREE.Path(); hole.absellipse(0, -0.135, 0.134, 0.094, 0, 2 * Math.PI, true); top.holes.push(hole); const g = crease(new THREE.ExtrudeGeometry(top, { depth: 0.022, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.0065, bevelSegments: 3, curveSegments: 24 }), 0.6); g.rotateX(-Math.PI / 2); add(at(g, vc, F + 0.849, vz), 'dado', 'gloss'); }
      add(bend(rb(vw - 0.03, 0.80, vd - 0.05, 0.012, [4, 2, 1]), (x, y, z) => [vc + x, F + 0.42 + y, vz + (vd - 0.05) / 2 + z * (front(vc + x) / vd) - 0.02 * (0.5 - y / 0.8) * (z > 0 ? 1 : 0)]), 'wall', 'side');
      add(surf((u, v) => { const a = u * 2 * Math.PI, r = [1.06, 0.97, 0.86, 0.50, 0.1][Math.round(v * 4)], y = [0.8785, 0.872, 0.80, 0.765, 0.76][Math.round(v * 4)]; return [vc + Math.cos(a) * 0.135 * r, F + y, vz + 0.135 + Math.sin(a) * 0.095 * r]; }, 24, 4, [null, 9, null]), 'steel', 'metal'); add(at(cyl(0.012, 0.004, 12), vc, F + 0.764, vz + 0.135), 'dark', 'rubber');
      add(tube([[vc, F + 0.875, vz + 0.030], [vc, F + 0.965, vz + 0.034], [vc, F + 0.985, vz + 0.070], [vc, F + 0.955, vz + 0.105]], 0.010, 8, 12), 'alu', 'metal'); for (const k of [-0.06, 0.06]) add(at(cyl(0.014, 0.022, 12), vc + k, F + 0.888, vz + 0.035), 'alu', 'metal');
      add(at(rb(0.20, 0.11, 0.008, 0.006), vc, F + 0.70, vz + front(vc) - 0.043), 'grey', 'metal'); add(at(rb(0.12, 0.012, 0.012, 0.004), vc, F + 0.745, vz + front(vc) - 0.036), 'dark', 'rubber');
      add(at(rb(vw - 0.02, 0.62, 0.014, 0.004), vc, F + 1.40, vz + 0.006), 'grey', 'metal'); node(name + '-mirror'); add(at(quad(vw - 0.06, 0.58), vc, F + 1.40, vz + 0.0135), 'white', 'gloss'); node(name);
      add(at(rb(0.13, 0.16, 0.05, 0.010), vx0 + 0.10, F + 1.00, vz + 0.025), 'white', 'side'); add(at(rb(0.10, 0.012, 0.012, 0.003), vx0 + 0.10, F + 0.935, vz + 0.045), 'dark', 'rubber'); add(at(cyl(0.022, 0.10, 14), vc + 0.16, F + 0.93, vz + 0.04), '#c8d6cf', 'gloss');
      // paper roll, grip bar, changing table, smoke detector, signs
      add(at(cyl(0.052, 0.10, 16), tx - 0.02, F + 0.66, b.z1 - 0.085, 0, 0, Math.PI / 2), 'white', 'cloth'); add(at(rb(0.15, 0.15, 0.04, 0.02), tx - 0.02, F + 0.68, b.z1 - 0.030), 'dado'); add(tube([[tx - 0.14, F + 0.88, b.z1 - 0.022], [tx - 0.14, F + 0.88, b.z1 - 0.07], [tx + 0.16, F + 0.88, b.z1 - 0.07], [tx + 0.16, F + 0.88, b.z1 - 0.022]], 0.011, 8, 12), 'alu', 'metal');
      add(at(rb(0.66, 0.40, 0.045, 0.02), tx - 0.05, F + 1.32, b.z1 - 0.04), 'dado', 'side'); add(at(cyl(0.052, 0.028, 20, 0.060), tx - 0.12, F + 2.075, zc - 0.22), 'white'); for (let k = 0; k < 8; k++) add(at(rb(0.004, 0.016, 0.014, 0.001), tx - 0.12 + Math.cos(k * 0.785) * 0.054, F + 2.066, zc - 0.22 + Math.sin(k * 0.785) * 0.054, 0, -k * 0.785), 'dark', 'rubber'); add(at(cyl(0.005, 0.006, 8), tx - 0.12, F + 2.059, zc - 0.22), 'red', 'lamp');
      put(at(quad(0.21, 0.056), b.s * vc, F + 1.80, vz + 0.004), 'white', 'print', 'nosmoke'); node(name + '-sign'); put(at(quad(0.15, 0.054), b.s * (tx + 0.0), F + 1.78, b.z0 + 0.026), 'white', 'sign', 'return'); node(name);
    }
    // fold door: two leaves, 0.28 m wide each. origin: fold line of leaf 1 at the frame
    const leaf = (n, sgn) => { node('leaf' + n); put(at(bend(rb(0.024, 1.90, 0.268, 0.009, [1, 5, 2]), (x, y, z) => [x, y, z]), 0, 0.965, sgn * 0.137), 'wall', 'side'); for (const f of [-1, 1]) put(at(rb(0.004, 0.55, 0.20, 0.002), f * 0.0125, 1.45, sgn * 0.137), 'dado', 'side'); put(at(rb(0.030, 0.24, 0.17, 0.006), 0, 0.24, sgn * 0.137), 'grey'); for (let k = 0; k < 5; k++) for (const f of [-1, 1]) put(at(rb(0.006, 0.012, 0.15, 0.002), f * 0.0155, 0.16 + k * 0.040, sgn * 0.137), 'dark', 'rubber'); };
    leaf(1, 1); leaf(2, 1); node('leaf2'); for (const f of [-1, 1]) put(at(rb(0.012, 0.05, 0.09, 0.005), f * 0.016, 1.02, 0.20), 'alu', 'metal'); put(at(rb(0.018, 0.020, 0.035, 0.006), 0.026, 1.02, 0.20), 'dark', 'gloss');
  }
  // ---- crew fold-down seat: origin floor, on the wall; looks to +z
  function jump() {
    node('jump'); put(at(rb(0.40, 1.06, 0.05, 0.02, [1, 3, 1]), 0, 0.98, 0.03), 'grey'); put(at(bend(rb(0.36, 0.60, 0.055, 0.022, [3, 4, 1], 2), (x, y, z) => [x, y, z + (z > 0 ? 0.012 * (1 - (x / 0.18) ** 2) : 0)]), 0, 0.80, 0.075), 'seat', 'seat'); put(at(rb(0.27, 0.22, 0.05, 0.02, [2, 2, 1], 2), 0, 1.36, 0.075), 'seat', 'seat');
    for (const s of [-1, 1]) put(tube([[s * 0.075, 1.18, 0.115], [s * 0.085, 0.95, 0.118], [s * 0.10, 0.70, 0.118], [s * 0.13, 0.56, 0.13]], 0.011, 5, 8).scale(1, 1, 1), 'dark', 'cloth');
    node('jumppan'); put(at(bend(rb(0.38, 0.07, 0.36, 0.025, [3, 1, 3], 2), (x, y, z) => [x, y + (y > 0 ? 0.010 * (1 - (x / 0.19) ** 2) : 0), z]), 0, 0, 0.18), 'seat', 'seat'); put(at(rb(0.37, 0.018, 0.35, 0.006), 0, -0.036, 0.18), 'grey');   // turns about its rear edge, 0.46 m above the floor
    node('shell'); for (const j of L.JUMP) { put(at(rb(0.05, 0.20, 0.06, 0.02), j.x + (j.x > 0 ? 1 : -1) * 0.26, F + 1.45, j.z + 0.03), 'dado'); }
  }
  // ---- cart: 0.30 x 1.03 x 0.80, drinks on top. origin on the floor
  function cart() {
    node('cart'); put(at(rb(0.29, 0.86, 0.79, 0.012, [1, 3, 3]), 0, 0.52, 0), '#c9cbcc', 'metal'); for (const s of [-1, 1]) { put(at(rb(0.25, 0.70, 0.012, 0.012), 0, 0.54, s * 0.398), 'steel', 'metal'); put(at(rb(0.19, 0.030, 0.030, 0.012), 0, 0.84, s * 0.412), 'shell'); put(at(rb(0.12, 0.030, 0.012, 0.006), 0, 0.12, s * 0.402), 'red', 'gloss'); put(at(cyl(0.012, 0.27, 8), 0, 0.985, s * 0.375, 0, 0, Math.PI / 2), 'shell', 'side'); }
    put(at(rb(0.295, 0.022, 0.80, 0.008), 0, 0.962, 0), 'shell'); for (const x of [-0.11, 0.11]) for (const z of [-0.33, 0.33]) { put(at(cyl(0.042, 0.026, 12), x, 0.042, z, 0, 0, Math.PI / 2), 'dark', 'rubber'); put(at(rb(0.035, 0.03, 0.05, 0.008), x, 0.085, z), 'grey', 'metal'); }
    put(at(rb(0.27, 0.10, 0.34, 0.012), 0, 1.02, -0.18), 'dado', 'side'); const can = (x, z, c) => { put(at(cyl(0.030, 0.10, 12), x, 1.10, z), c, 'gloss'); put(at(cyl(0.026, 0.006, 12), x, 1.153, z), 'steel', 'metal'); }; can(-0.08, -0.30, 'red'); can(0, -0.29, '#2c6db3'); can(0.08, -0.31, '#c7cbd0'); can(-0.07, -0.21, '#3d8a4a'); can(0.03, -0.20, 'red'); can(0.09, -0.12, '#e2851f');
    const bottle = (x, z, c, h = 0.24) => put(at(new THREE.LatheGeometry([[0, 0], [0.036, 0.002], [0.038, 0.02], [0.038, h * 0.62], [0.016, h * 0.80], [0.014, h * 0.94], [0.017, h * 0.95], [0.017, h], [0, h]].map((p) => new THREE.Vector2(...p)), 12), x, 0.975, z), c, 'gloss'); bottle(-0.08, 0.06, '#bcd3dd', 0.27); bottle(0.0, 0.07, '#bcd3dd', 0.27); bottle(0.08, 0.05, '#e39a2c');
    for (let k = 0; k < 3; k++) put(at(new THREE.CylinderGeometry(0.034, 0.026, 0.16, 12, 1, true), -0.07 + k * 0.07, 1.055, 0.18), 'white', 'rubber'); put(at(new THREE.LatheGeometry([[0, 0], [0.060, 0.003], [0.062, 0.12], [0.045, 0.17], [0.030, 0.19], [0, 0.195]].map((p) => new THREE.Vector2(...p)), 14), 0.05, 0.975, 0.29), 'steel', 'metal'); put(at(rb(0.12, 0.07, 0.10, 0.01), -0.07, 1.01, 0.30), 'white', 'cloth');
  }
  // ---- loose things: bags in the bins and on the floor, blind, belt, extinguisher in the hand
  function loose() {
    const bag = (n, w, h, d, col, r) => { node(n); put(at(rb(w, h, d, r, [2, 2, 2], 2), 0, h / 2, 0), col, 'cloth'); put(at(rb(w + 0.004, 0.008, d * 0.92, 0.003), 0, h * 0.62, 0), 'dark', 'rubber'); put(tube([[-w * 0.2, h, 0], [-w * 0.18, h + 0.045, 0], [w * 0.18, h + 0.045, 0], [w * 0.2, h, 0]], 0.010, 6, 8), 'dark', 'cloth'); };
    bag('bag1', 0.36, 0.22, 0.54, '#5a6470', 0.035); bag('bag2', 0.30, 0.20, 0.42, '#7a3b33', 0.07);
    node('blind'); put(surf((u, v) => { const h = WIN_Y - F + 0.19 - 0.38 * u, dz = (v - 0.5) * 0.26; return [wallX(h, 0) + 0.024, h, dz]; }, 5, 2, [0, 1, null]), 'dado', 'side'); put(at(rb(0.010, 0.014, 0.20, 0.004), wallX(WIN_Y - F - 0.17, 0) + 0.018, WIN_Y - F - 0.175, 0), 'grey');
    node('belt'); for (const s of [-1, 1]) { put(surf((u, v) => { const t = u, x = s * (0.20 - 0.17 * t), z = 0.02 - 0.17 * Math.sin(t * 1.5) + (v - 0.5) * 0.045; return [x, 0.478 + 0.012 * (1 - t) + 0.004, z]; }, 6, 1, [null, 9, null]), 'dark', 'cloth'); } put(at(rb(0.055, 0.014, 0.048, 0.005), 0.03, 0.490, -0.15), 'alu', 'metal');
    node('extinguisher'); put(cyl(0.045, 0.30, 14), 'red', 'gloss'); put(at(new THREE.SphereGeometry(0.045, 14, 5, 0, 7, 0, Math.PI / 2), 0, 0.15, 0), 'red', 'gloss'); put(at(rb(0.03, 0.05, 0.11, 0.01), 0, 0.215, 0), 'dark');
  }

  // ------------------------------------------------------------------ light, size, file
  async function finish() {
    { const cut = [PART.front, -3, 4.5, PART.rear], all = nodes.shell; delete nodes.shell; for (const g of all) { const p = g.attributes.position; const by = {}; for (let i = 0; i < p.count; i += 3) { const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3, k = cut.filter((c) => z > c).length; (by[k] ??= []).push(i); } for (const [k, l] of Object.entries(by)) { const o = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(g.attributes)) { const q = new Float32Array(l.length * 3 * a.itemSize); l.forEach((i, j) => q.set(a.array.subarray(i * a.itemSize, (i + 3) * a.itemSize), j * 3 * a.itemSize)); o.setAttribute(n, new THREE.BufferAttribute(q, a.itemSize)); } (nodes['shell' + k] ??= []).push(o); } } }
    const T = {}; let total = 0; const geo = {}; for (const [n, l] of Object.entries(nodes)) { geo[n] = mergeGeometries(l); const t = geo[n].attributes.position.count / 3; T[n] = t; total += t; } console.log(Object.entries(T).map(([k, v]) => k + ':' + v).join(' '), 'total', total);
    // the full cabin, for the light: every part where it is used
    const inst = []; const use = (n, m, main) => inst.push({ n, m: m || new THREE.Matrix4(), main }), pos = (x, y, z, ry = 0) => new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z), mir = new THREE.Matrix4().makeScale(-1, 1, 1);
    for (const n of Object.keys(geo)) if (/^(shell\d|signs|path|lav-)/.test(n)) use(n, null, true);
    L.ECO.forEach((z, i) => { for (const s of [1, -1]) { use('seat3', pos(s * L.X3[1], F, z), i === 14 && s === 1); use('psu', s > 0 ? pos(0, F, z) : pos(0, F, z).multiply(mir), i === 14 && s === 1); } });
    L.BIZ.forEach((z, i) => { for (const s of [1, -1]) { use('seat2', pos(s * (L.X2[0] + L.X2[1]) / 2, F, z), i === 1 && s === 1); use('psu', s > 0 ? pos(0, F, z) : pos(0, F, z).multiply(mir)); } });
    L.BINS.forEach(([z, l], i) => { for (const s of [1, -1]) { const m = pos(0, F, z + l / 2).multiply(new THREE.Matrix4().makeScale(s, 1, l)); use('bindoor', m, i === 12 && s === 1); use('binbox', m, i === 12 && s === 1); } });
    for (const [n, a, b] of [['door1', '1R', '1L'], ['door2', '2R', '2L']]) { use(n, pos(0, F, DOORS[a].z), true); use(n, pos(0, F, DOORS[b].z).multiply(mir)); }
    HATCH.forEach((z, i) => { use('hatch', pos(0, F, z), i === 0); use('hatch', pos(0, F, z).multiply(mir)); });
    L.JUMP.forEach((j, i) => { use('jump', pos(j.x, F, j.z), i === 0); use('jumppan', pos(j.x, F + 0.46, j.z + 0.10).multiply(new THREE.Matrix4().makeRotationX(-1.5)), i === 0); });
    for (const b of Object.values(L.LAVS)) use('leaf1', pos(b.s * (b.x0 + 0.005), F, (b.z0 + b.z1) / 2 - 0.27)), use('leaf2', pos(b.s * (b.x0 + 0.005), F, (b.z0 + b.z1) / 2));
    const tris = [], v = V(), nrm = new THREE.Matrix3(), verts = [], own = [];
    for (const I of inst) { const g = geo[I.n], p = g.attributes.position, nn = g.attributes.normal, c = g.attributes.color, base = verts.length / 6; nrm.getNormalMatrix(I.m); const flip = I.m.determinant() < 0;
      for (let i = 0; i < p.count; i += 3) { const P = [0, 1, 2].map((k) => { v.fromBufferAttribute(p, i + k).applyMatrix4(I.m); return [v.x, v.y, v.z]; }); if (flip) [P[1], P[2]] = [P[2], P[1]]; const m = Math.round(c.getW(i) * 16); tris.push({ p: P, al: 0.3 * c.getX(i) + 0.55 * c.getY(i) + 0.15 * c.getZ(i), lamp: m === M.lamp && c.getX(i) > 0.9 ? 1 : 0 }); }
      if (I.main) { for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(I.m); verts.push(v.x, v.y, v.z); v.fromBufferAttribute(nn, i).applyMatrix3(nrm).normalize(); verts.push(v.x, v.y, v.z); } own.push([I.n, base, p.count]); } }
    // one light value for equal corners
    const key = new Map(), idx = new Int32Array(verts.length / 6), VV = []; for (let i = 0; i < idx.length; i++) { const k = [0, 1, 2].map((j) => Math.round(verts[i * 6 + j] * 400)).join() + '|' + [3, 4, 5].map((j) => Math.round(verts[i * 6 + j] * 5)).join(); let q = key.get(k); if (q === undefined) { key.set(k, (q = VV.length / 6)); VV.push(...verts.slice(i * 6, i * 6 + 6)); } idx[i] = q; }
    const N0 = VV.length / 6, bk = new Map(), BI = tris.map((t) => { const a = t.p[0], e = t.p[1].map((c, i) => c - a[i]), f = t.p[2].map((c, i) => c - a[i]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n) || 1, c = [0, 1, 2].map((k) => (t.p[0][k] + t.p[1][k] + t.p[2][k]) / 3), q = n.map((x) => x / l), k = c.map((x) => Math.round(x * 12)).join() + '|' + q.map((x) => Math.round(x * 2)).join(); let i = bk.get(k); if (i === undefined) { bk.set(k, (i = VV.length / 6)); VV.push(...c, ...q); } return i; });
    const N = VV.length / 6; console.log('light', tris.length, 'triangles', N0, '+', N - N0, 'points'); const sh = (n, T2) => new T2(new SharedArrayBuffer(n * 4)), H = sh(N * RAYS, Int32Array), next = sh(1, Int32Array), D0 = sh(N * 2, Float32Array), t0 = Date.now();
    // sample points on the lamps (12 cm grid) and in the window holes: x y z nx ny nz area group
    const LS = [], grid = new Map(); for (const t of tris) if (t.lamp) { const c = [0, 1, 2].map((k) => (t.p[0][k] + t.p[1][k] + t.p[2][k]) / 3), e = t.p[1].map((x, i) => x - t.p[0][i]), f = t.p[2].map((x, i) => x - t.p[0][i]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], A = Math.hypot(...n) / 2, m = Math.max(1, Math.ceil(Math.hypot(Math.max(...t.p.map((q) => q[2])) - Math.min(...t.p.map((q) => q[2]))) / 0.12)); for (let i = 0; i < m; i++) { const u = (i + 0.5) / m, a = Math.sqrt(u), q = [0, 1, 2].map((k) => t.p[0][k] * (1 - a) + t.p[1][k] * a * 0.5 + t.p[2][k] * a * 0.5), kk = q.map((x) => Math.round(x / 0.1)).join(), w = grid.get(kk) || [0, 0, 0, 0]; for (let k = 0; k < 3; k++) w[k] += q[k] * A / m; w[3] += A / m; grid.set(kk, w); } }
    for (const [x, y, z, A] of grid.values()) LS.push(x / A, y / A - 0.004, z / A, A); const WS = []; for (const z of WINDOWS) for (const s of [-1, 1]) for (const [dz, dy] of [[-0.05, 0.09], [0.05, 0.09], [-0.05, 0], [0.05, 0], [-0.05, -0.09], [0.05, -0.09]]) WS.push(s * 1.925 * skinW(z) / 1.98, WIN_Y + dy, z + dz, 0.0105);
    const samples = { LS: Float64Array.from(LS), WS: Float64Array.from(WS), lampId: Int32Array.from(tris.flatMap((t, i) => (t.lamp ? [i] : []))) }; console.log('lamp samples', LS.length / 4, 'window samples', WS.length / 4);
    await Promise.all(Array.from({ length: Math.max(1, Math.min(5, os.availableParallelism() - 3)) }, () => new Promise((ok, no) => new Worker(fileURLToPath(import.meta.url), { workerData: { VV: Float64Array.from(VV), tris: tris.map((t) => ({ p: t.p, lamp: t.lamp })), H, next, D0, N, N0, RAYS, ...samples } }).on('error', no).on('exit', ok))));
    const solve = (k) => { const own0 = Float32Array.from({ length: N }, (_, i) => D0[i * 2 + k]); let E = own0; for (let b = 0; b < 6; b++) { const G = new Float32Array(N); for (let i = 0; i < N; i++) { let s = 0; for (let r = 0; r < RAYS; r++) { const h = H[i * RAYS + r]; if (h >= 0) s += E[BI[h]] * tris[h].al; } G[i] = own0[i] + s / RAYS; } E = G; } return E; };
    const near = new Map(), cell = (x, y, z) => x * 73856093 ^ y * 19349663 ^ z * 83492791, R0 = 0.075; for (let i = 0; i < N0; i++) { const k = cell(...[0, 1, 2].map((j) => Math.floor(VV[i * 6 + j] / R0))); (near.get(k) || near.set(k, []).get(k)).push(i); }
    const soften = (E) => { const o = new Float32Array(E); for (let i = 0; i < N0; i++) { const c = [0, 1, 2].map((j) => Math.floor(VV[i * 6 + j] / R0)); let s = 0, w = 0; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let d = -1; d < 2; d++) for (const q of near.get(cell(c[0] + a, c[1] + b, c[2] + d)) || []) { const nn = VV[i * 6 + 3] * VV[q * 6 + 3] + VV[i * 6 + 4] * VV[q * 6 + 4] + VV[i * 6 + 5] * VV[q * 6 + 5]; if (nn < 0.93) continue; const l = Math.hypot(VV[i * 6] - VV[q * 6], VV[i * 6 + 1] - VV[q * 6 + 1], VV[i * 6 + 2] - VV[q * 6 + 2]); if (l > R0) continue; const g = (1 - l / R0) * (nn - 0.9); s += E[q] * g; w += g; } if (w) o[i] = s / w; } return o; };
    const lamp = soften(soften(solve(0))), sky = soften(soften(solve(1))), q = (E) => { const s = Float32Array.from(E.subarray(0, N0)).sort(); return [0.05, 0.25, 0.5, 0.75, 0.95, 0.995].map((x) => s[Math.floor(x * N0)].toFixed(4)).join(' '); }; console.log('light done', ((Date.now() - t0) / 1000).toFixed(0), 's  lamp', q(lamp), ' sky', q(sky));
    const B = {}; for (const [n, base, cnt] of own) { const a = (B[n] = new Uint8Array(cnt * 4)); for (let i = 0; i < cnt; i++) { const k = idx[base + i]; a[i * 4] = Math.min(255, Math.sqrt(lamp[k] / 0.3) * 255); a[i * 4 + 1] = Math.min(255, Math.sqrt(sky[k] / 0.6) * 255); a[i * 4 + 3] = 255; } }
    await write(geo, B);
  }
  // seats: a lighter near version and a light far version (meshoptimizer)
  async function lods(doc) {
    const { MeshoptSimplifier: S } = await import('meshoptimizer'); await S.ready; const { weldPrimitive } = await import('@gltf-transform/functions'); const buf = doc.getRoot().listBuffers()[0];
    const GOAL = { seat3: [0.30, 900], seat2: [0.30, 700], cart: [0.30, 700], psu: [0.55, 150], bindoor: [0.55, 110], blind: [0.6, 14], shell1: [0.75, 8500], shell2: [0.75, 6500], shell3: [0.75, 6500], shell4: [0.85, 4000], shell0: [0.9, 3500], 'lav-front': [0.8, 900], 'lav-left': [0.85, 900], 'lav-rear': [0.8, 900], path: [0.5, 300], leaf1: [0.35, 200], leaf2: [0.35, 200], maskdoor: [0.3, 24], jump: [0.5, 300], jumppan: [0.4, 100], door1: [0.7, 500], door2: [0.7, 500] };
    for (const n of Object.keys(GOAL)) { const nd = doc.getRoot().listNodes().find((x) => x.getName() === n), pr = nd.getMesh().listPrimitives()[0]; weldPrimitive(pr); const P = pr.getAttribute('POSITION').getArray(), I = Uint32Array.from(pr.getIndices().getArray()), N = pr.getAttribute('NORMAL').getArray(), C = pr.getAttribute('_BAKE').getArray(), K = pr.getAttribute('COLOR_0').getArray(), cnt = P.length / 3, A = new Float32Array(cnt * 6); for (let i = 0; i < cnt; i++) { A.set(N.subarray(i * 3, i * 3 + 3), i * 6); A[i * 6 + 3] = C[i * 4] / 255; A[i * 6 + 4] = C[i * 4 + 2] / 40; A[i * 6 + 5] = K[i * 4] / 90; }
      const mk = (goal, err) => S.simplifyWithAttributes(I, P, 3, A, 6, [0.25, 0.25, 0.25, 0.3, 2, 1], null, Math.round(goal) * 3, err, ['Prune'])[0]; const big = /^(shell|lav)/.test(n), hi = mk(I.length / 3 * GOAL[n][0], big ? 0.0006 : 0.02), lo = mk(GOAL[n][1], big ? 0.006 : 0.2); console.log(n, I.length / 3, '->', hi.length / 3, lo.length / 3);
      pr.setIndices(doc.createAccessor().setType('SCALAR').setArray(hi).setBuffer(buf)); if (/^(leaf|mask|jump|door|cart)/.test(n)) continue; const lp = doc.createPrimitive().setIndices(doc.createAccessor().setType('SCALAR').setArray(lo).setBuffer(buf)); for (const s of pr.listSemantics()) lp.setAttribute(s, pr.getAttribute(s).clone()); doc.getRoot().listScenes()[0].addChild(doc.createNode(n + 'lo').setMesh(doc.createMesh(n + 'lo').addPrimitive(lp))); }
  }
  async function write(geo, B) {
    const { Document, NodeIO } = await import('@gltf-transform/core'), { EXTMeshoptCompression, KHRMeshQuantization } = await import('@gltf-transform/extensions'), { reorder, quantize, weld } = await import('@gltf-transform/functions'), { MeshoptEncoder } = await import('meshoptimizer'); await MeshoptEncoder.ready;
    const doc = new Document(), buf = doc.createBuffer(), sc = doc.createScene(), acc = (t, a, n) => doc.createAccessor().setType(t).setArray(a).setNormalized(!!n).setBuffer(buf); let nt = 0;
    for (const [n, g] of Object.entries(geo)) { const c = g.attributes.color, k = new Uint8Array(c.count * 4), b = B[n] || new Uint8Array(c.count * 4).map((_, i) => [100, 75, 0, 255][i % 4]); for (let i = 0; i < c.count; i++) { for (let j = 0; j < 3; j++) k[i * 4 + j] = Math.round(Math.sqrt(c.array[i * 4 + j]) * 255); b[i * 4 + 2] = Math.round(c.array[i * 4 + 3] * 16) * 16; k[i * 4 + 3] = 255; } nt += c.count / 3;
      const pr = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', new Float32Array(g.attributes.position.array))).setAttribute('NORMAL', acc('VEC3', new Float32Array(g.attributes.normal.array))).setAttribute('COLOR_0', acc('VEC4', k, true)).setAttribute('_BAKE', acc('VEC4', b, true)); const uv = g.attributes.uv.array; if (uv.some((x) => x)) pr.setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv)));
      sc.addChild(doc.createNode(n).setMesh(doc.createMesh(n).addPrimitive(pr))); }
    doc.createExtension(KHRMeshQuantization).setRequired(true); await lods(doc); await doc.transform(weld(), reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 15, quantizeNormal: 8, quantizeTexcoord: 12, quantizationVolume: 'mesh' })); doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
    const out = path.join(ROOT, 'assets/cabin/cabin.glb'); fs.writeFileSync(out, await new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).writeBinary(doc)); console.log(out, fs.statSync(out).size, 'bytes', nt, 'triangles');
  }
}
function work() {
  const { VV, tris, H, next, D0, N, N0, RAYS: R, LS, WS } = workerData, solid = tris.filter((t) => !t.lamp), id = Int32Array.from(tris.flatMap((t, i) => (t.lamp ? [] : [i]))), hit = tree(solid);
  for (;;) { const from = Atomics.add(next, 0, 256); if (from >= N) break;
    for (let i = from; i < Math.min(N, from + 256); i++) { const [nx, ny, nz] = VV.subarray(i * 6 + 3, i * 6 + 6), px = VV[i * 6] + nx * 0.004, py = VV[i * 6 + 1] + ny * 0.004, pz = VV[i * 6 + 2] + nz * 0.004, s = nz >= 0 ? 1 : -1, a = -1 / (s + nz), b = nx * ny * a, t = [1 + s * nx * nx * a, s * b, -s * nx], u = [b, s + ny * ny * a, -ny], rot = (i * 0.754877) % 1;
      for (let r = 0; r < R; r++) { const k = (r + 0.5) / R, q = Math.sqrt(k), f = 2 * Math.PI * (r * 0.618034 + rot), x = q * Math.cos(f), y = q * Math.sin(f), z = Math.sqrt(1 - k), d0 = t[0] * x + u[0] * y + nx * z, d1 = t[1] * x + u[1] * y + ny * z, d2 = t[2] * x + u[2] * y + nz * z, h = hit(px, py, pz, d0, d1, d2); H[i * R + r] = h < 0 ? -1 : id[h]; }
      // direct light: near samples all, far samples each 4th; parts of the block list use fewer
      const rough = i >= N0 ? 3 : 1; for (let w = 0; w < 2; w++) { const S = w ? WS : LS, near = w ? 1.2 : 1.4, far = w ? 4.5 : 6; let sum = 0;
        for (let j = 0, c = i; j < S.length; j += 4) { const dz = S[j + 2] - pz, az = Math.abs(dz); if (az > far) continue; const step = az < near ? rough : 2 * rough; if (step > 1 && c++ % step) continue; const dx = S[j] - px, dy = S[j + 1] - py, L2 = dx * dx + dy * dy + dz * dz, l = Math.sqrt(L2), co = (dx * nx + dy * ny + dz * nz) / l; if (co <= 0.001) continue; const cl = w ? Math.abs(dx) / l : 0.55;
          if (hit(px, py, pz, dx / l, dy / l, dz / l, l - 0.012) >= 0) continue; sum += step * co * cl * S[j + 3] / (Math.PI * Math.max(L2, 0.0025)) * (w ? (dy / l > -0.05 ? 1 : 0.35) : 1); }
        D0[i * 2 + w] = Math.min(sum, 1.2); } } }
}
if (isMainThread) await main(); else work();
