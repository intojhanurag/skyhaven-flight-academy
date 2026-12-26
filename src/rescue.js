// The airport fire service: two crash tenders (6x6), an ambulance and the operations car. They drive on the pavement, stop on the upwind side, and put foam on the fire.
// Times (REALISM.md 1.5): the first vehicle is there in 2 to 3 minutes; the fire goes down by 90 % in the first minute of foam.
// All shapes and pictures are made here, no files. Vehicle axes: nose -Z, right +X, up +Y, metres, y = 0 on the ground.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIRPORT } from './airport.js';
import { groundHeight, isWater } from './terrain.js';

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;

// ------------------------------------------------------------------ one picture for all vehicles: 32 paint cells on top, signs below
// name: [colour, roughness, metalness, own light]
const PAINT = {
  lime: ['#a8c400', 0.34, 0, 0], white: ['#e9ebea', 0.36, 0, 0], red: ['#b3140f', 0.36, 0, 0], yellow: ['#e8a800', 0.36, 0, 0], black: ['#0c0d0e', 0.55, 0, 0], plastic: ['#1b1d1f', 0.78, 0, 0], tyre: ['#141414', 0.93, 0, 0], glass: ['#0a0f12', 0.06, 0.25, 0],
  alu: ['#a9adb0', 0.42, 0.8, 0], steel: ['#5f6467', 0.5, 0.7, 0], chrome: ['#cfd3d5', 0.18, 1, 0], grey: ['#3b3f42', 0.7, 0.1, 0], blueL: ['#0a2ec0', 0.15, 0, 0.35], amberL: ['#d87400', 0.15, 0, 0.35], redL: ['#8a0806', 0.2, 0, 0.5], headL: ['#fff6e0', 0.15, 0, 2.2],
  brass: ['#a8792c', 0.35, 0.85, 0], refl: ['#f4f4ee', 0.25, 0.1, 0.05], hose: ['#5c1712', 0.85, 0, 0], floor: ['#4c5052', 0.85, 0.4, 0],
};
const NAMES = Object.keys(PAINT), AW = 1024, AH = 1024, CELL = 64;
const SIGN = { chevron: [0, 256, 512, 256], shutter: [512, 256, 256, 256], fire: [0, 512, 512, 128], service: [0, 640, 768, 96], ambulance: [0, 736, 768, 128], ops: [0, 864, 768, 128], grille: [768, 256, 256, 256], check: [512, 512, 512, 64], num1: [768, 640, 128, 128], num2: [896, 640, 128, 128], doors: [768, 768, 256, 256] };
function atlas() {
  const mk = (draw) => { const c = document.createElement('canvas'); c.width = AW; c.height = AH; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, AW, AH); draw(g); const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t; };
  const cells = (g, f) => NAMES.forEach((n, i) => { g.fillStyle = f(PAINT[n]); g.fillRect((i % 16) * CELL, Math.floor(i / 16) * CELL, CELL, CELL); });
  const text = (g, r, bg, fg, s, size, sp = 0) => { g.fillStyle = bg; g.fillRect(...r); g.fillStyle = fg; g.font = `800 ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.letterSpacing = sp + 'px'; g.fillText(s, r[0] + r[2] / 2 + sp / 2, r[1] + r[3] / 2 + size * 0.05); };
  const col = mk((g) => {
    cells(g, (p) => p[0]); const L = PAINT.lime[0];
    { const [x, y, w, h] = SIGN.chevron; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = '#d9d40a'; g.fillRect(x, y, w, h); g.fillStyle = '#a81410'; for (let i = -6; i < 7; i++) for (const s of [-1, 1]) { const cx = x + w / 2, a = i * 74; g.beginPath(); g.moveTo(cx, y + a); g.lineTo(cx + s * w / 2, y + a + w / 2); g.lineTo(cx + s * w / 2, y + a + w / 2 + 37); g.lineTo(cx, y + a + 37); g.fill(); } g.restore(); }
    { const [x, y, w, h] = SIGN.shutter; for (let i = 0; i < 32; i++) { const gr = g.createLinearGradient(0, y + i * 8, 0, y + i * 8 + 8); gr.addColorStop(0, '#d2d5d7'); gr.addColorStop(0.55, '#a5a9ac'); gr.addColorStop(0.9, '#6b6f72'); gr.addColorStop(1, '#3e4143'); g.fillStyle = gr; g.fillRect(x, y + i * 8, w, 8); } g.fillStyle = '#2a2c2e'; g.fillRect(x, y, 5, h); g.fillRect(x + w - 5, y, 5, h); g.fillRect(x + w * 0.4, y + h - 20, w * 0.2, 8); }
    { const [x, y, w, h] = SIGN.grille; g.fillStyle = '#101112'; g.fillRect(x, y, w, h); g.fillStyle = '#2e3133'; for (let i = 0; i < 12; i++) g.fillRect(x + 8, y + 8 + i * 21, w - 16, 9); }
    text(g, SIGN.fire, L, '#a3110d', 'FIRE', 124, 22); text(g, SIGN.service, L, '#15181a', 'AIRPORT RESCUE SERVICE', 52, 5);
    text(g, SIGN.ambulance, '#b3140f', '#f4f4f0', 'AMBULANCE', 104, 18); text(g, SIGN.ops, '#15181a', '#f2b400', 'AIRPORT OPERATIONS', 62, 5);
    { const [x, y, w, h] = SIGN.check; for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#e8a800' : '#111'; g.fillRect(x + i * 32, y + j * 32, 32, 32); } }
    text(g, SIGN.num1, L, '#15181a', '1', 112); text(g, SIGN.num2, L, '#15181a', '2', 112);
    { const [x, y, w, h] = SIGN.doors; g.fillStyle = '#e9ebea'; g.fillRect(x, y, w, h); g.fillStyle = '#0d1215'; g.fillRect(x + 26, y + 34, 84, 78); g.fillRect(x + 146, y + 34, 84, 78); g.fillStyle = '#8d9193'; g.fillRect(x + 126, y + 4, 4, h - 8); g.fillStyle = '#b3140f'; g.fillRect(x, y + 140, w, 34); g.fillStyle = '#25282a'; g.fillRect(x + 108, y + 124, 10, 40); g.fillRect(x + 138, y + 124, 10, 40); }
  });
  const hex = (r, m) => `rgb(0,${Math.round(r * 255)},${Math.round(m * 255)})`;
  const rm = mk((g) => { g.fillStyle = hex(0.4, 0); g.fillRect(0, 0, AW, AH); cells(g, (p) => hex(p[1], p[2])); g.fillStyle = hex(0.45, 0.75); g.fillRect(...SIGN.shutter); g.fillStyle = hex(0.6, 0.2); g.fillRect(...SIGN.grille); });
  const em = mk((g) => { NAMES.forEach((n, i) => { const [c, , , e] = PAINT[n]; if (!e) return; const k = new THREE.Color(c); g.fillStyle = `rgb(${[k.r, k.g, k.b].map((v) => Math.round(255 * Math.min(1, Math.sqrt(v) * Math.min(1, e))))})`; g.fillRect((i % 16) * CELL, Math.floor(i / 16) * CELL, CELL, CELL); }); });
  col.colorSpace = em.colorSpace = THREE.SRGBColorSpace; return { col, rm, em };
}

// ------------------------------------------------------------------ small builder
function builder() {
  const L = [], M = new THREE.Matrix4();
  const paint = (g, cell) => { const i = NAMES.indexOf(cell), n = g.attributes.position.count, uv = new Float32Array(n * 2), u = ((i % 16) + 0.5) * CELL / AW, v = 1 - (Math.floor(i / 16) + 0.5) * CELL / AH; for (let k = 0; k < n; k++) { uv[k * 2] = u; uv[k * 2 + 1] = v; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g; };
  const put = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k in g.attributes) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); L.push(g); return b; };
  const b = {
    /** Side view (z, y) pulled to a width, with rounded edges. An entry [z, y, r] is a wheel arch in the bottom line. */
    ex(pts, w, cell, bevel = 0.05, x = 0) {
      const s = new THREE.Shape(); let first = true, low = pts[0][1];
      for (const [z, y, r] of pts) { if (r) { const a = Math.asin(clamp((low - y) / r, -1, 1)); s.lineTo(z - r * Math.cos(a), low); s.absarc(z, y, r, Math.PI - a, a, true); } else if (first) { s.moveTo(z, y); first = false; } else s.lineTo(z, y); }
      const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, w - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 10 });
      g.translate(0, 0, -(w - 2 * bevel) / 2); g.applyMatrix4(M.set(0, 0, -1, x, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1)); return put(paint(g, cell));
    },
    box(w, h, d, x, y, z, cell, rx = 0, ry = 0, rz = 0) { const g = new THREE.BoxGeometry(w, h, d); if (rx || ry || rz) g.applyMatrix4(M.makeRotationFromEuler(new THREE.Euler(rx, ry, rz))); g.translate(x, y, z); return put(paint(g, cell)); },
    /** the same on the left and on the right */
    pair(w, h, d, x, y, z, cell, rx = 0, rz = 0) { b.box(w, h, d, x, y, z, cell, rx, 0, rz); return b.box(w, h, d, -x, y, z, cell, rx, 0, -rz); },
    /** cylinder along an axis: 'x' | 'y' | 'z' */
    cyl(r1, r2, h, x, y, z, cell, axis = 'y', seg = 16) { const g = new THREE.CylinderGeometry(r1, r2, h, seg); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); g.translate(x, y, z); return put(paint(g, cell)); },
    /** tube through points */
    tube(pts, r, cell) { const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.05); return put(paint(new THREE.TubeGeometry(c, pts.length * 5, r, 6), cell)); },
    arch(z, y, r, x, cell = 'plastic') { for (const s of [-1, 1]) { const g = new THREE.TorusGeometry(r, 0.045, 6, 18, Math.PI * 0.94); g.rotateZ(Math.PI * 0.03); g.applyMatrix4(M.set(0, 0, 1, s * x, 0, 1, 0, y, 1, 0, 0, z, 0, 0, 0, 1)); if (true) g.scale(1, 1, 1); put(paint(g, cell)); } return b; },
    /** a glass (or other) panel in the side view, on both sides */
    side(pts, x, cell, t = 0.02) { b.ex(pts, t, cell, 0, x); return b.ex(pts, t, cell, 0, -x); },
    /** a sign on the left and the right side; the text reads from nose... to tail on each side */
    sign(name, x, y, z, w, h) { for (const s of [-1, 1]) { const g = new THREE.PlaneGeometry(w, h); g.rotateY(s * Math.PI / 2); g.translate(s * x, y, z); b.uv(g, name); put(g); } return b; },
    back(name, x, y, z, w, h) { const g = new THREE.PlaneGeometry(w, h); g.translate(x, y, z); b.uv(g, name); return put(g); },
    front(name, x, y, z, w, h) { const g = new THREE.PlaneGeometry(w, h); g.rotateY(Math.PI); g.translate(x, y, z); b.uv(g, name); return put(g); },
    uv(g, name) { const [x, y, w, h] = SIGN[name], a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, (x + 2 + a.getX(i) * (w - 4)) / AW, 1 - (y + 2 + (1 - a.getY(i)) * (h - 4)) / AH); },
    done(dirtTo = 1.1) {   // road dirt: darker and browner near the ground
      const g = mergeGeometries(L), p = g.attributes.position, c = new Float32Array(p.count * 3); g.computeBoundingSphere();
      for (let i = 0; i < p.count; i++) { const k = clamp(1 - p.getY(i) / dirtTo) * 0.42 + 0.05 * (0.5 + 0.5 * Math.sin(p.getX(i) * 7 + p.getZ(i) * 3)); c[i * 3] = 1 - k * 0.8; c[i * 3 + 1] = 1 - k * 0.88; c[i * 3 + 2] = 1 - k; }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
    },
  };
  return b;
}

/** Airport crash tender 6x6: 11.6 m long, 3 m wide, 3.6 m high, about 36 t. */
function tenderGeo() {
  const b = builder(), F = -3.35, R1 = 2.05, R2 = 3.75, wy = 0.68;
  b.box(1.1, 0.34, 10.6, 0, 0.92, 0, 'black').box(2.3, 0.18, 0.5, 0, 0.68, F, 'steel').box(2.3, 0.18, 0.5, 0, 0.68, R1, 'steel').box(2.3, 0.18, 0.5, 0, 0.68, R2, 'steel').cyl(0.3, 0.3, 0.5, 0, 0.68, R1, 'steel', 'z').cyl(0.3, 0.3, 0.5, 0, 0.68, R2, 'steel', 'z');
  // cab: large raked windscreen, floor over the front axle
  b.ex([[-5.62, 0.98], [F, wy, 0.96], [-1.96, 0.98], [-1.96, 3.26], [-4.72, 3.26], [-5.0, 3.12], [-5.82, 1.62], [-5.8, 1.25]], 3.0, 'lime', 0.07);
  b.ex([[-5.09, 3.0], [-5.795, 1.71], [-5.835, 1.73], [-5.13, 3.02]], 2.72, 'glass', 0).ex([[-5.10, 3.0], [-5.81, 1.71], [-5.85, 1.73], [-5.14, 3.02]], 0.07, 'black', 0);
  b.side([[-5.52, 1.72], [-4.42, 1.72], [-4.42, 2.98], [-4.93, 2.98]], 1.505, 'glass').side([[-4.22, 1.72], [-3.22, 1.72], [-3.22, 2.98], [-4.22, 2.98]], 1.505, 'glass').side([[-3.02, 1.95], [-2.2, 1.95], [-2.2, 2.98], [-3.02, 2.98]], 1.505, 'glass');
  for (const z of [-4.33, -3.12]) b.pair(0.012, 1.95, 0.02, 1.503, 2.06, z, 'black'); b.pair(0.012, 0.02, 1.2, 1.503, 3.05, -3.72, 'black'); b.pair(0.04, 0.05, 0.2, 1.52, 1.6, -3.32, 'black');
  b.tube([[1.5, 2.95, -5.05], [1.75, 2.95, -5.35], [1.78, 2.5, -5.4]], 0.025, 'black').tube([[-1.5, 2.95, -5.05], [-1.75, 2.95, -5.35], [-1.78, 2.5, -5.4]], 0.025, 'black').pair(0.24, 0.5, 0.12, 1.78, 2.4, -5.4, 'black').pair(0.2, 0.44, 0.01, 1.78, 2.4, -5.335, 'chrome');
  b.box(0.035, 0.95, 0.03, 0.62, 2.12, -5.68, 'black', -0.5, 0, 0.5).box(0.035, 0.95, 0.03, -0.5, 2.12, -5.68, 'black', -0.5, 0, 0.5);
  // bumper with the low turret, lamps
  b.ex([[-6.12, 0.62], [-5.4, 0.62], [-5.4, 1.22], [-6.02, 1.22], [-6.14, 1.05]], 2.96, 'plastic', 0.05).box(2.2, 0.1, 0.02, 0, 1.12, -6.13, 'refl').front('grille', 0, 1.42, -5.835, 1.5, 0.3);
  b.pair(0.34, 0.2, 0.06, 1.15, 0.92, -6.13, 'headL').pair(0.16, 0.16, 0.05, 0.82, 0.92, -6.13, 'headL').pair(0.12, 0.14, 0.05, 1.4, 0.92, -6.12, 'amberL').cyl(0.17, 0.2, 0.2, 0, 1.32, -5.95, 'steel').cyl(0.14, 0.14, 0.18, 0, 1.48, -5.95, 'red').cyl(0.055, 0.085, 0.8, 0, 1.52, -6.35, 'steel', 'z').cyl(0.08, 0.06, 0.14, 0, 1.52, -6.78, 'black', 'z');
  // body: water tank and lockers
  b.ex([[-1.86, 0.98], [R1, wy, 0.92], [R2, wy, 0.92], [5.45, 0.98], [5.62, 1.15], [5.62, 3.02], [5.45, 3.14], [-1.86, 3.14]], 3.0, 'lime', 0.06);
  b.box(2.86, 2.0, 0.12, 0, 2.05, -1.91, 'plastic');
  b.sign('shutter', 1.507, 2.28, -0.72, 2.0, 1.12).sign('shutter', 1.507, 2.28, 1.42, 2.0, 1.12).sign('shutter', 1.507, 2.28, 4.05, 2.7, 1.12);
  for (const [z, w] of [[-0.72, 2.06], [1.42, 2.06], [4.05, 2.76]]) { b.pair(0.03, 0.05, w, 1.51, 2.87, z, 'alu').pair(0.03, 0.04, w, 1.51, 1.7, z, 'alu'); }
  b.side([[-1.8, 1.42], [5.5, 1.42], [5.5, 1.62], [-1.8, 1.62]], 1.503, 'red', 0.012).side([[-1.8, 1.385], [5.5, 1.385], [5.5, 1.42], [-1.8, 1.42]], 1.503, 'refl', 0.012).side([[-5.6, 1.42], [-2.05, 1.42], [-2.05, 1.62], [-5.72, 1.62]], 1.503, 'red', 0.012);
  b.sign('service', 1.508, 2.995, 1.85, 5.2, 0.24);
  b.box(2.5, 0.2, 6.2, 0, 3.2, 1.6, 'floor').cyl(0.42, 0.42, 0.14, 0, 3.36, 0.2, 'alu').cyl(0.36, 0.36, 0.14, 0, 3.36, 2.6, 'alu').box(0.7, 0.4, 1.5, 0.75, 3.42, 4.2, 'grey').box(0.5, 0.34, 1.9, -0.85, 3.4, 3.9, 'hose');
  for (const s of [-1, 1]) { b.tube([[s * 1.4, 3.12, -1.6], [s * 1.4, 3.5, -1.55], [s * 1.4, 3.5, 5.2], [s * 1.4, 3.12, 5.3]], 0.024, 'alu'); for (const z of [0.2, 2.0, 3.7]) b.cyl(0.018, 0.018, 0.4, s * 1.4, 3.3, z, 'alu', 'y', 6); }
  // rear
  b.back('chevron', 0, 1.75, 5.628, 2.8, 1.2).back('grille', 0, 2.72, 5.628, 2.3, 0.5).box(2.96, 0.24, 0.34, 0, 0.82, 5.62, 'plastic').pair(0.2, 0.32, 0.05, 1.3, 2.62, 5.64, 'redL').pair(0.3, 0.12, 0.05, 1.2, 0.98, 5.79, 'redL').pair(0.12, 0.12, 0.05, 0.95, 0.98, 5.79, 'amberL');
  for (const s of [-1, 1]) b.tube([[1.05 + s * 0.2, 0.95, 5.72], [1.05 + s * 0.2, 3.3, 5.72], [1.05 + s * 0.2, 3.5, 5.4]], 0.022, 'alu'); for (let i = 0; i < 8; i++) b.cyl(0.016, 0.016, 0.4, 1.05, 1.1 + i * 0.29, 5.72, 'alu', 'x', 6);
  // arches, steps, flaps, tank ends, exhaust
  b.arch(F, wy, 0.97, 1.49).arch(R1, wy, 0.93, 1.49).arch(R2, wy, 0.93, 1.49).pair(0.34, 0.06, 0.9, 1.36, 0.62, -4.72, 'alu').pair(0.3, 0.05, 0.8, 1.4, 0.9, -2.06, 'alu').pair(0.5, 0.5, 0.03, 1.22, 0.62, 4.9, 'black').pair(0.5, 0.45, 0.03, 1.22, 0.64, -2.18, 'black').pair(0.5, 0.42, 1.7, 1.18, 0.88, 0.1, 'grey').cyl(0.09, 0.09, 1.0, 1.32, 3.35, -1.76, 'steel');
  // light bars and corner beacons
  b.box(1.9, 0.07, 0.34, 0, 3.33, -4.45, 'plastic').pair(0.62, 0.15, 0.3, 0.62, 3.43, -4.45, 'blueL').box(0.5, 0.13, 0.28, 0, 3.42, -4.45, 'plastic').cyl(0.1, 0.11, 0.17, 1.28, 3.26, 5.4, 'blueL').cyl(0.1, 0.11, 0.17, -1.28, 3.26, 5.4, 'blueL').pair(0.12, 0.09, 0.03, 0.55, 1.38, -5.86, 'blueL').pair(0.03, 0.1, 0.2, 1.52, 3.08, -2.4, 'blueL').pair(0.02, 0.06, 0.12, 1.505, 1.1, 0.6, 'amberL').pair(0.02, 0.06, 0.12, 1.505, 1.1, 5.1, 'amberL');
  b.cyl(0.3, 0.36, 0.16, 0, 3.32, -3.2, 'steel'); return b.done(1.15);
}
/** The roof turret (monitor). Pivot at 0, barrel to -Z. */
function monitorGeo() { const b = builder(); b.cyl(0.17, 0.2, 0.26, 0, 0, 0, 'red').cyl(0.12, 0.12, 0.5, 0, 0.2, 0, 'steel', 'x').cyl(0.11, 0.13, 1.3, 0, 0.22, -0.65, 'red', 'z').cyl(0.15, 0.11, 0.35, 0, 0.22, -1.42, 'black', 'z').cyl(0.16, 0.15, 0.08, 0, 0.22, -1.62, 'chrome', 'z').pair(0.05, 0.3, 0.5, 0.2, 0.18, -0.1, 'steel').box(0.12, 0.12, 0.2, 0.16, 0.42, -0.5, 'headL'); return b.done(-1); }
/** Ambulance: 3.5 t van chassis with a box body, 6.2 m. */
function ambulanceGeo() {
  const b = builder(), F = -2.02, R = 1.72, y = 0.36;
  b.box(1.5, 0.2, 5.6, 0, 0.45, 0.1, 'black').ex([[-2.98, 0.42], [F, y, 0.47], [-0.72, 0.42], [-0.72, 2.12], [-1.15, 2.16], [-1.42, 2.08], [-2.16, 1.28], [-2.9, 1.08], [-3.04, 0.86]], 2.0, 'white', 0.06);
  b.ex([[-1.46, 2.02], [-2.16, 1.3], [-2.19, 1.33], [-1.49, 2.05]], 1.76, 'glass', 0).side([[-1.92, 1.32], [-0.86, 1.3], [-0.86, 1.98], [-1.36, 1.98]], 1.003, 'glass').pair(0.01, 1.4, 0.016, 1.002, 1.2, -0.8, 'black').pair(0.03, 0.04, 0.16, 1.01, 1.15, -0.95, 'black').pair(0.16, 0.28, 0.1, 1.14, 1.42, -1.8, 'black');
  b.ex([[-0.78, 0.46], [R, y, 0.46], [3.1, 0.46], [3.12, 2.66], [3.0, 2.78], [-0.55, 2.78], [-0.85, 2.55]], 2.16, 'white', 0.05);
  b.sign('ambulance', 1.086, 1.3, 1.15, 3.7, 0.44).side([[-0.3, 1.7], [1.0, 1.7], [1.0, 2.2], [-0.3, 2.2]], 1.083, 'glass', 0.012).side([[-0.75, 1.02], [3.05, 1.02], [3.05, 1.07], [-0.75, 1.07]], 1.083, 'refl', 0.01).pair(0.01, 1.7, 0.016, 1.084, 1.5, 1.3, 'grey');
  b.back('doors', 0, 1.62, 3.13, 2.0, 2.0).pair(0.14, 0.34, 0.03, 0.96, 0.78, 3.13, 'redL').box(2.05, 0.16, 0.3, 0, 0.5, 3.2, 'plastic').ex([[-3.04, 0.34], [-2.6, 0.34], [-2.6, 0.5], [-3.09, 0.62]], 1.94, 'plastic', 0.05).front('grille', 0, 0.88, -3.045, 0.9, 0.18).pair(0.34, 0.17, 0.06, 0.74, 0.92, -2.98, 'headL', 0.25);
  b.box(1.5, 0.05, 0.28, 0, 2.62, -0.92, 'plastic').pair(0.52, 0.13, 0.24, 0.45, 2.7, -0.92, 'blueL').pair(0.24, 0.12, 0.05, 0.86, 2.62, 3.13, 'blueL').pair(0.1, 0.07, 0.03, 0.3, 0.8, -3.07, 'blueL').arch(F, y, 0.48, 0.99).arch(R, y, 0.47, 1.07); return b.done(0.8);
}
/** Operations car: 4.9 m off-road car, yellow. */
function opsGeo() {
  const b = builder(), F = -1.5, R = 1.45, y = 0.38;
  b.ex([[-2.36, 0.42], [F, y, 0.49], [R, y, 0.49], [2.36, 0.42], [2.42, 0.72], [2.36, 1.06], [-1.05, 1.08], [-2.25, 0.98], [-2.42, 0.78]], 1.92, 'yellow', 0.08).ex([[-1.08, 1.06], [2.3, 1.05], [2.02, 1.7], [-0.3, 1.72]], 1.66, 'glass', 0.05).ex([[-0.34, 1.69], [2.06, 1.67], [1.95, 1.78], [-0.2, 1.8]], 1.62, 'yellow', 0.04);
  for (const [z, l, a] of [[-0.68, 0.96, 0.86], [0.5, 0.66, 0], [1.45, 0.66, 0], [2.14, 0.68, -0.4]]) b.pair(0.05, l, 0.08, 0.815, 1.38, z, 'yellow', a);
  b.pair(0.01, 0.9, 0.014, 0.965, 0.75, 0.5, 'black').pair(0.01, 0.8, 0.014, 0.965, 0.8, -0.62, 'black').pair(0.03, 0.035, 0.18, 0.97, 0.93, 0.32, 'black').pair(0.03, 0.035, 0.18, 0.97, 0.93, 1.25, 'black').sign('ops', 0.968, 0.79, -0.02, 1.86, 0.2).side([[-0.96, 0.4], [0.92, 0.4], [0.92, 0.5], [-0.96, 0.5]], 0.965, 'plastic', 0.03);
  b.ex([[-2.44, 0.34], [-2.05, 0.34], [-2.05, 0.5], [-2.46, 0.58]], 1.88, 'plastic', 0.05).ex([[2.05, 0.36], [2.42, 0.36], [2.47, 0.6], [2.05, 0.6]], 1.88, 'plastic', 0.05).front('grille', 0, 0.82, -2.43, 1.0, 0.2).pair(0.36, 0.15, 0.08, 0.72, 0.84, -2.36, 'headL').pair(0.16, 0.34, 0.06, 0.84, 0.9, 2.38, 'redL').back('check', 0, 0.86, 2.425, 1.35, 0.17).pair(0.2, 0.17, 0.12, 1.04, 1.14, -0.72, 'black');
  b.box(1.3, 0.05, 0.26, 0, 1.83, 0.3, 'plastic').pair(0.5, 0.11, 0.22, 0.38, 1.9, 0.3, 'amberL').box(0.2, 0.1, 0.2, 0, 1.9, 0.3, 'white').pair(0.03, 0.03, 1.7, 0.72, 1.82, 0.95, 'black').arch(F, y, 0.5, 0.94).arch(R, y, 0.5, 0.94); return b.done(0.8);
}
/** A wheel of radius 1, half width 0.36: tyre with blocks, dished rim, bolts. Outside = +X. */
function wheelGeo() {
  const b = builder(), L = new THREE.LatheGeometry([[0.56, -0.3], [0.7, -0.36], [0.9, -0.35], [0.965, -0.28], [0.975, 0], [0.965, 0.28], [0.9, 0.35], [0.7, 0.36], [0.56, 0.3]].map(([r, h]) => new THREE.Vector2(r, h)), 28); L.rotateZ(-Math.PI / 2);
  const all = [L.toNonIndexed()], cell = (g, n) => { const i = NAMES.indexOf(n), uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, ((i % 16) + 0.5) * CELL / AW, 1 - (Math.floor(i / 16) + 0.5) * CELL / AH); return g; }; cell(all[0], 'tyre');
  for (let i = 0; i < 22; i++) for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(0.3, 0.06, 0.13); g.rotateY(s * 0.35); g.translate(s * 0.17, 0.985, 0); g.rotateX((i + (s > 0 ? 0.5 : 0)) / 22 * TAU); all.push(cell(g.toNonIndexed(), 'tyre')); }
  b.cyl(0.57, 0.57, 0.5, -0.02, 0, 0, 'black', 'x', 24).cyl(0.52, 0.57, 0.06, 0.24, 0, 0, 'alu', 'x', 24).cyl(0.3, 0.44, 0.1, 0.2, 0, 0, 'steel', 'x', 20).cyl(0.17, 0.2, 0.24, 0.3, 0, 0, 'grey', 'x', 14); for (let i = 0; i < 10; i++) b.cyl(0.028, 0.028, 0.08, 0.28, Math.cos(i / 10 * TAU) * 0.36, Math.sin(i / 10 * TAU) * 0.36, 'chrome', 'x', 6);
  const r = b.done(-9); r.deleteAttribute('color'); const g = mergeGeometries([r, ...all]), c = new Float32Array(g.attributes.position.count * 3).fill(0.92); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
}

// ------------------------------------------------------------------ the way: a net of the taxiways and the runway
let net = null, netOf = '';
function graph() {
  const key = AIRPORT.icao + AIRPORT.taxiways.length; if (net && netOf === key) return net; netOf = key;
  const R = AIRPORT.runway, S = [...AIRPORT.taxiways.map((t) => [t.pts[0], t.pts[1]]), [[R.x1 + 15, R.z], [R.x2 - 15, R.z]]].map(([a, b]) => ({ a, b, on: [] })), N = [];
  const node = (x, z) => { let i = N.findIndex((n) => Math.hypot(n.x - x, n.z - z) < 6); if (i < 0) { i = N.length; N.push({ x, z, to: [] }); } return i; };
  const at = (s, x, z) => { const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], t = clamp(((x - s.a[0]) * dx + (z - s.a[1]) * dz) / (dx * dx + dz * dz || 1)); return [t, s.a[0] + dx * t, s.a[1] + dz * t]; };
  for (const s of S) { s.on.push([0, node(...s.a)], [1, node(...s.b)]); }
  for (const s of S) for (const o of S) { if (s === o) continue;
    for (const e of [o.a, o.b]) { const [t, x, z] = at(s, ...e); if (Math.hypot(x - e[0], z - e[1]) < 14) { const i = node(x, z), j = node(...e); s.on.push([t, i]); if (i !== j) link(N, i, j); } }
    const d1 = [s.b[0] - s.a[0], s.b[1] - s.a[1]], d2 = [o.b[0] - o.a[0], o.b[1] - o.a[1]], c = d1[0] * d2[1] - d1[1] * d2[0]; if (Math.abs(c) < 1e-6) continue;
    const t = ((o.a[0] - s.a[0]) * d2[1] - (o.a[1] - s.a[1]) * d2[0]) / c, u = ((o.a[0] - s.a[0]) * d1[1] - (o.a[1] - s.a[1]) * d1[0]) / c; if (t > 0 && t < 1 && u > 0 && u < 1) s.on.push([t, node(s.a[0] + d1[0] * t, s.a[1] + d1[1] * t)]); }
  for (const s of S) { s.on.sort((p, q) => p[0] - q[0]); for (let i = 1; i < s.on.length; i++) link(N, s.on[i - 1][1], s.on[i][1]); }
  return (net = { N, S, at });
}
function link(N, i, j) { if (i === j) return; const l = Math.hypot(N[i].x - N[j].x, N[i].z - N[j].z); if (!N[i].to.some((e) => e[0] === j)) { N[i].to.push([j, l]); N[j].to.push([i, l]); } }
/** Points [x, z] from a to b: to the nearest pavement, along the net, then straight to b. */
function route(a, b) {
  const { N, S, at } = graph(), near = (p) => { let m = 1e9, r = null; for (const s of S) { const [t, x, z] = at(s, ...p), d = Math.hypot(x - p[0], z - p[1]); if (d < m) { m = d; r = { s, t, x, z, d }; } } return r; };
  const A = near(a), B = near(b), D = N.map(() => 1e9), P = N.map(() => -1), open = new Set(), ends = (Q) => { let lo = null, hi = null; for (const o of Q.s.on) { if (o[0] <= Q.t) lo = o; if (o[0] >= Q.t && !hi) hi = o; } return [...new Set([lo, hi])].filter(Boolean).map((o) => [o[1], Math.hypot(N[o[1]].x - Q.x, N[o[1]].z - Q.z)]); };
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 120) return [a, b];
  if (A.s === B.s) { return [a, [A.x, A.z], [B.x, B.z], b]; }
  for (const [i, l] of ends(A)) { D[i] = l; open.add(i); }
  while (open.size) { let u = -1; for (const i of open) if (u < 0 || D[i] < D[u]) u = i; open.delete(u); for (const [j, l] of N[u].to) if (D[u] + l < D[j]) { D[j] = D[u] + l; P[j] = u; open.add(j); } }
  let best = -1, m = 1e9; for (const [i, l] of ends(B)) if (D[i] + l < m) { m = D[i] + l; best = i; }
  const W = []; for (let i = best; i >= 0; i = P[i]) W.unshift([N[i].x, N[i].z]); return [a, [A.x, A.z], ...W, [B.x, B.z], b];
}
/** Goes round circles [x, z, r]. */
function around(a, b, C, n = 0) {
  if (n > 4) return [b]; const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.5) return [b]; let hit = null, m = 1e9;
  for (const c of C) { const t = clamp(((c[0] - a[0]) * dx + (c[1] - a[1]) * dz) / (l * l)); if (t <= 0.001 || t >= 0.999) continue; const px = a[0] + dx * t - c[0], pz = a[1] + dz * t - c[1], d = Math.hypot(px, pz); if (d < c[2] - 0.5 && t < m) { m = t; hit = { c, px, pz, d }; } }
  if (!hit) return [b]; let nx = -dz / l, nz = dx / l; if (hit.px * nx + hit.pz * nz < 0) { nx = -nx; nz = -nz; } const w = [hit.c[0] + nx * (hit.c[2] + 7), hit.c[1] + nz * (hit.c[2] + 7)];
  return [...around(a, w, C, n + 1), ...around(w, b, C, n + 1)];
}
/** A path that a heavy vehicle can drive: rounded corners, a speed for each point, a time for each point. */
function drive(pts, vmax, v0 = 0) {
  const P = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1.5), X = [], Z = [];
  const seg = (x1, z1, x2, z2) => { const l = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(l / 2)); for (let i = 0; i < n; i++) { X.push(lerp(x1, x2, i / n)); Z.push(lerp(z1, z2, i / n)); } };
  let x = P[0][0], z = P[0][1];
  for (let i = 1; i < P.length - 1; i++) { const [cx, cz] = P[i], a = Math.hypot(cx - x, cz - z), [nx, nz] = P[i + 1], b = Math.hypot(nx - cx, nz - cz), r = Math.min(26, a * 0.9, b * 0.48), ax = cx + (x - cx) / a * r, az = cz + (z - cz) / a * r, bx = cx + (nx - cx) / b * r, bz = cz + (nz - cz) / b * r;
    seg(x, z, ax, az); const n = Math.max(3, Math.round(r)); for (let k = 0; k < n; k++) { const t = k / n, u = 1 - t; X.push(u * u * ax + 2 * u * t * cx + t * t * bx); Z.push(u * u * az + 2 * u * t * cz + t * t * bz); } x = bx; z = bz; }
  const E = P[P.length - 1]; seg(x, z, E[0], E[1]); X.push(E[0]); Z.push(E[1]);
  const n = X.length, S = [0], V = new Array(n).fill(vmax), T = [0]; for (let i = 1; i < n; i++) S.push(S[i - 1] + Math.max(0.01, Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1])));
  for (let i = 1; i < n - 1; i++) { const a = Math.atan2(Z[i] - Z[i - 1], X[i] - X[i - 1]), b = Math.atan2(Z[i + 1] - Z[i], X[i + 1] - X[i]), d = Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))), k = d / ((S[i + 1] - S[i - 1]) / 2); V[i] = Math.min(vmax, Math.sqrt(2.6 / Math.max(k, 1e-5))); }   // 2.6 m/s2 sideways: fast, but it does not roll over
  V[0] = Math.max(v0, 0.6); V[n - 1] = 0.4; for (let i = 1; i < n; i++) V[i] = Math.min(V[i], Math.sqrt(V[i - 1] ** 2 + 2 * 1.35 * (S[i] - S[i - 1]))); for (let i = n - 2; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[i + 1] ** 2 + 2 * 1.9 * (S[i + 1] - S[i])));
  for (let i = 1; i < n; i++) T.push(T[i - 1] + 2 * (S[i] - S[i - 1]) / (V[i] + V[i - 1])); return { X, Z, S, V, T, n, len: S[n - 1], time: T[n - 1], i: 0 };
}

// ------------------------------------------------------------------ the foam jet: a ribbon along the throw, always turned to the camera
const JSEG = 34;
function jetMesh(scene, count) {
  const g = new THREE.BufferGeometry(), n = count * (JSEG + 1) * 2, pos = new Float32Array(n * 3), dir = new Float32Array(n * 3), inf = new Float32Array(n * 4), ix = [];
  for (let c = 0; c < count; c++) for (let i = 0; i < JSEG; i++) { const a = (c * (JSEG + 1) + i) * 2; ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const A = [['position', pos, 3], ['iDir', dir, 3], ['iInf', inf, 4]].map(([k, a, s]) => { const b = new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, b); return b; }); g.setIndex(ix);
  const U = { uT: { value: 0 }, uL: { value: new THREE.Color(1, 1, 1) } };
  const m = new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 iDir; attribute vec4 iInf; varying vec4 vI;
      void main() { vI = iInf; vec3 s = normalize( cross( iDir, cameraPosition - position ) ); gl_Position = projectionMatrix * viewMatrix * vec4( position + s * iInf.x * iInf.y, 1.0 );
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uT; uniform vec3 uL; varying vec4 vI;
      float h( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5 ); }
      float n( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h( i ), h( i + vec2( 1, 0 ) ), f.x ), mix( h( i + vec2( 0, 1 ) ), h( i + vec2( 1, 1 ) ), f.x ), f.y ); }
      void main() {
        #include <logdepthbuf_fragment>
        float k = vI.z, x = vI.x, t = vI.w - uT * 27.0;                                  // k = 0 at the nozzle, 1 at the ground
        float a = n( vec2( x * 1.6 + 7.0, t * 0.34 ) ) * 0.5 + n( vec2( x * 4.0, t * 1.1 ) ) * 0.32 + n( vec2( x * 9.0, t * 3.2 ) ) * 0.18;
        float core = 1.0 - smoothstep( 0.12, 0.98, abs( x ) + ( a - 0.5 ) * 0.9 * k );
        float al = core * mix( 0.96, smoothstep( 0.24, 0.66, a ) * 0.9, smoothstep( 0.08, 0.85, k ) );
        if ( al < 0.01 ) discard;
        gl_FragColor = vec4( vec3( 0.80, 0.83, 0.85 ) * uL * ( 0.72 + 0.5 * a ), al );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.visible = false; scene.add(mesh);
  return { mesh, U,
    /** jet c from P with speed V (m/s) for `T` seconds of flight; on 0..1 = how far the front has come */
    set(c, P, V, T, on) { for (let i = 0; i <= JSEG; i++) { const k = i / JSEG, t = T * k * on, a = (c * (JSEG + 1) + i) * 2, x = P.x + V.x * t, y = P.y + V.y * t - 4.905 * t * t, z = P.z + V.z * t, w = on > 0.01 ? 0.09 + 1.75 * (k * on) ** 1.35 : 0; for (const s of [0, 1]) { const j = a + s; pos[j * 3] = x; pos[j * 3 + 1] = y; pos[j * 3 + 2] = z; dir[j * 3] = V.x; dir[j * 3 + 1] = V.y - 9.81 * t; dir[j * 3 + 2] = V.z; inf[j * 4] = s ? 1 : -1; inf[j * 4 + 1] = w; inf[j * 4 + 2] = k * on; inf[j * 4 + 3] = t * 27; } } for (const b of A) b.needsUpdate = true; },
    dispose() { scene.remove(mesh); g.dispose(); m.dispose(); } };
}

// ================================================================== public
// type: geometry, wheels [x, z], wheel radius, lamps [x, y, z, colour], head lamps, top speed (m/s), lag (s) after the first one
const BLUE = [0.015, 0.09, 1], AMBER = [1, 0.36, 0.02];
const KIND = {
  tender: { r: 0.68, wx: [[1.24, -3.35, 1], [1.24, 2.05, 0], [1.24, 3.75, 0]], lamps: [[0.62, 3.5, -4.5], [-0.62, 3.5, -4.5], [1.28, 3.35, 5.45], [-1.28, 3.35, 5.45]], head: [1.15, 0.92, -6.25], base: [-3.35, 2.9], v: 31, c: BLUE },
  ambulance: { r: 0.36, wx: [[0.86, -2.02, 1], [0.92, 1.72, 0]], lamps: [[0.45, 2.76, -1], [-0.45, 2.76, -1]], head: [0.74, 0.92, -3.1], base: [-2.02, 1.72], v: 33, c: BLUE },
  ops: { r: 0.38, wx: [[0.84, -1.5, 1], [0.84, 1.45, 0]], lamps: [[0.38, 1.97, 0.25], [-0.38, 1.97, 0.25]], head: [0.72, 0.84, -2.5], base: [-1.5, 1.45], v: 34, c: AMBER },
};
const FLEET = [['ops', 0], ['tender', 1.6], ['tender', 5], ['ambulance', 8.5]];

export function createRescue({ scene, getWorld, fx, hooks = {} }) {
  const tex = atlas(), mat = new THREE.MeshStandardMaterial({ map: tex.col, roughnessMap: tex.rm, metalnessMap: tex.rm, roughness: 1, metalness: 1, emissiveMap: tex.em, emissive: 0xffffff, emissiveIntensity: 1, vertexColors: true }), spill = { value: 0 };
  // the work lamps along the sides light the vehicle itself at night
  mat.onBeforeCompile = (h) => { h.uniforms.uSpill = spill; h.fragmentShader = h.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSpill;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uSpill;'); };
  const geo = { tender: tenderGeo(), ambulance: ambulanceGeo(), ops: opsGeo(), monitor: monitorGeo(), wheel: wheelGeo() }, nWheels = FLEET.reduce((n, [k]) => n + KIND[k].wx.length * 2, 0);
  const wheels = new THREE.InstancedMesh(geo.wheel, mat, nWheels); wheels.castShadow = wheels.receiveShadow = true; wheels.frustumCulled = false; wheels.visible = false; scene.add(wheels);
  // light of the head lamps on the ground at night
  const beamC = document.createElement('canvas'); beamC.width = 64; beamC.height = 128; { const g = beamC.getContext('2d'), im = g.createImageData(64, 128); for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) { const v = 1 - y / 127, u = (x - 31.5) / 31.5, w = 0.22 + 0.75 * v, a = clamp(1 - (u / w) ** 2) * clamp(v * 9) * (1 - v) ** 1.3; im.data.set([255, 244, 220, 255 * a], (y * 64 + x) * 4); } g.putImageData(im, 0, 0); }
  const beamT = new THREE.CanvasTexture(beamC), beams = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: beamT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.32, fog: false }), FLEET.length); beams.frustumCulled = false; beams.renderOrder = 2; beams.visible = false; scene.add(beams);
  // work lamps and beacon flashes on the ground around a vehicle at night
  const poolC = document.createElement('canvas'); poolC.width = poolC.height = 64; { const g = poolC.getContext('2d'), im = g.createImageData(64, 64); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const a = clamp(1 - Math.hypot(x - 31.5, y - 31.5) / 31.5); im.data.set([255, 255, 255, 255 * a * a], (y * 64 + x) * 4); } g.putImageData(im, 0, 0); }
  const poolT = new THREE.CanvasTexture(poolC), pools = new THREE.InstancedMesh(beams.geometry, new THREE.MeshBasicMaterial({ map: poolT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), FLEET.length), tint = new THREE.Color(); pools.setColorAt(0, tint); pools.frustumCulled = false; pools.renderOrder = 2; pools.visible = false; scene.add(pools);
  // dark soft area under a vehicle: the sky does not reach there, and the sun shadow alone lets it look as if it floats
  const shadeC = document.createElement('canvas'); shadeC.width = shadeC.height = 64; { const g = shadeC.getContext('2d'), im = g.createImageData(64, 64); for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const f = (n) => clamp((1 - Math.abs(n - 31.5) / 31.5) * 3.2), a = f(x) * f(y); im.data[(y * 64 + x) * 4 + 3] = 235 * a * a * (3 - 2 * a); } g.putImageData(im, 0, 0); }
  const shadeT = new THREE.CanvasTexture(shadeC), shades = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: shadeT, color: 0, transparent: true, depthWrite: false, opacity: 0.72, fog: false }), FLEET.length); shades.frustumCulled = false; shades.renderOrder = 2; shades.visible = false; scene.add(shades);
  const jet = jetMesh(scene, 2), v = new THREE.Vector3(), v2 = new THREE.Vector3(), M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), S1 = new THREE.Vector3(), B = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
  const fleet = FLEET.map(([k, lag], i) => {
    const m = new THREE.Mesh(geo[k], mat); m.castShadow = m.receiveShadow = true; m.visible = false; m.matrixAutoUpdate = false; m.frustumCulled = true; scene.add(m); let gun = null; if (k === 'tender') { gun = new THREE.Mesh(geo.monitor, mat); gun.castShadow = true; gun.position.set(0, 3.5, -3.2); gun.rotation.order = 'YXZ'; m.add(gun); }
    return { k, K: KIND[k], lag, m, gun, path: null, t0: 0, rate: 1, s: 0, v: 0, x: 0, z: 0, h: 0, steer: 0, out: false, there: false, lamps: [], spray: 0, on: 0, ph: i * 1.7, stop: null, flash: 0, drip: 0 };
  });
  const status = { rolling: false, arrived: false, foam: 0, etaS: 0 };
  let water = false, mode = 'idle', clk = 0, foamT = 0, dryT = 0, need = false, stood = 0, stillT = 0, acc = 0, fires0 = false, puffAcc = 0, night = false, warm = 0;

  /** Where the vehicles come from: the doors of the fire station; at an airport without one, the largest apron. */
  function home(i) {
    const f = AIRPORT.buildings?.find((b) => b.kind === 'fire'); if (f) return [f.x + 9 + (i % 2) * 8.5, f.z - f.d / 2 + 9 + (i > 1 ? 7 : 0)];
    let a = null, m = 0; for (const p of AIRPORT.aprons || []) { const s = (p.x2 - p.x1) * (p.z2 - p.z1), c = [(p.x1 + p.x2) / 2, (p.z1 + p.z2) / 2]; if (s > m) { m = s; a = c; } }
    const n = a || [AIRPORT.runway.x1 + 300, AIRPORT.runway.z + 120], { S, at } = graph(); let b = n, d = 1e9; for (const s of S.slice(0, -1)) { const [, x, z] = at(s, ...n), l = Math.hypot(x - n[0], z - n[1]); if (l < d && Math.abs(z - AIRPORT.runway.z) > 60) { d = l; b = [x, z]; } } return [b[0] + i * 13, b[1]];
  }
  const outNow = (u) => (u.out ? [u.x, u.z] : home(fleet.indexOf(u)));

  /** Each vehicle gets a place on the upwind side, and a way to it that keeps clear of the aircraft. false = nobody can drive there. */
  function plan(ac, arriveAt, soon) {
    const J = ac.type === 'a320', F = fx.fires.filter((f) => f.heat > 0.05).sort((a, b) => b.r * b.heat - a.r * a.heat)[0], hd = ac.hdg * Math.PI / 180, fx0 = Math.sin(hd), fz0 = -Math.cos(hd), W = fx.wind, wl = Math.hypot(W.x, W.z);
    const C = []; if (fx.wreck.on) for (const b of fx.wreck.parts) C.push([b.group.position.x, b.group.position.z, J ? 17 : 8]); else for (const d of J ? [-14, 0, 14] : [0]) C.push([ac.x + fx0 * d, ac.z + fz0 * d, J ? (d ? 11 : 20) : 9]);
    const c = F ? [F.pos.x, F.pos.z] : fx.wreck.on && fx.wreck.parts[1] ? [fx.wreck.parts[1].group.position.x, fx.wreck.parts[1].group.position.z] : [ac.x, ac.z]; for (const f of fx.fires) if (f.kind === 'pool') C.push([f.pos.x, f.pos.z, f.r + 12]);
    let ux = wl > 0.4 ? -W.x / wl : -fz0, uz = wl > 0.4 ? -W.z / wl : fx0; const s0 = F?.local ? Math.sign(F.local.x) : 0;                              // upwind; with a fire on one wing: never from behind the body
    if (s0) { const rx = -fz0 * s0, rz = fx0 * s0, k = ux * rx + uz * rz; if (k < 0.45) { ux += rx * (0.9 - k); uz += rz * (0.9 - k); const l = Math.hypot(ux, uz); ux /= l; uz /= l; } }
    const place = (deg, d) => { const a = deg * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a), dx = ux * cs - uz * sn, dz = ux * sn + uz * cs; let r = d; for (let n = 0; n < 40; n++) { const x = c[0] + dx * r, z = c[1] + dz * r; if (!C.some((o) => Math.hypot(x - o[0], z - o[1]) < o[2] + 5)) return [x, z]; r += 2.5; } return [c[0] + dx * r, c[1] + dz * r]; };
    const near = J ? 28 : 21, spots = { ops: [place(-78, near + 26)], tender: [place(-34, near), place(36, near)], ambulance: [place(84, near + 24)] }, n = { ops: 0, tender: 0, ambulance: 0 };
    if (spots.tender.some((p) => isWater(...p))) return false;
    for (const u of fleet) {
      const p = spots[u.k][n[u.k]++], from = outNow(u), w = route(from, p).filter((q, i, L) => !i || i === L.length - 1 || !C.some((o) => Math.hypot(q[0] - o[0], q[1] - o[1]) < o[2] + 2)), way = [w[0]], last = w[w.length - 2]; if (Math.hypot(last[0] - p[0], last[1] - p[1]) > 1400) return false;
      for (let i = 1; i < w.length; i++) way.push(...around(way[way.length - 1], w[i], C)); const e1 = way[way.length - 1], l = Math.hypot(c[0] - e1[0], c[1] - e1[1]); way.splice(way.length - 1, 0, [e1[0] - (c[0] - e1[0]) / l * 12, e1[1] - (c[1] - e1[1]) / l * 12]);   // the last metres go straight to the fire
      u.path = drive(way, u.K.v); u.aim = c; let at = soon ? clk + u.path.time + 1.5 + u.lag : arriveAt + u.lag; if (arriveAt !== null) at = Math.min(at, arriveAt + u.lag);
      const have = Math.max(6, at - clk - 1); u.rate = clamp(u.path.time / have, 1, 1.25); u.t0 = Math.max(clk + 1, at - u.path.time / u.rate); u.there = false; u.s = 0;
    }
    return true;
  }
  /** "Local standby": near the runway, behind the hold line, before an aircraft in trouble lands. */
  function planStandby() {
    const R = AIRPORT.runway;
    fleet.forEach((u, i) => { const x = i === 2 ? lerp(R.x1, R.x2, 0.33) : lerp(R.x1, R.x2, 0.67), w = route(home(i), [x, R.z]), p = drive(w, 25); let n = p.n - 1; for (let j = 0; j < p.n; j++) if (Math.abs(p.Z[j] - R.z) < 88 + (i === 2 ? 0 : i * 15)) { n = j; break; } u.path = n > 2 ? drive(cutPath(p, n), 25) : null; u.t0 = clk + 6 + u.lag; u.rate = 1; u.there = false; u.s = 0; u.aim = null; if (!u.path) { [u.x, u.z] = home(i); } });
  }
  const cutPath = (p, n) => { const L = []; for (let j = 0; j < n; j += 4) L.push([p.X[j], p.Z[j]]); L.push([p.X[n], p.Z[n]]); return L; };

  const api = {
    status,
    /** An accident, or MAYDAY / PAN in the air. In the air the vehicles go to the runway and wait there. */
    alarm(ac) { if (mode === 'idle' || mode === 'alarm') { need = true; if (!ac.onGround && !ac.crashed && !ac.ditched) { mode = 'standby'; clk = 0; planStandby(); } else mode = 'alarm'; } else if (mode === 'standby') need = true; },
    update(dt, { ac, s }) {
      if (mode === 'idle' && warm < 2) first(warm++ === 0); if (!ac || mode === 'idle' || dt <= 0) return; const A = s?.aftermath, At = A?.stopT ?? A?.t, still = ac.crashed && (ac.dead ?? !ac.contact) || (ac.onGround || ac.ditched) && ac.gs < 0.6 && !(mode === 'standby' && !ac.airTime && !A && ac.t < 5);
      if (mode === 'alarm' || mode === 'standby') {
        clk += dt; stillT = still ? stillT + dt : 0; const bad = ac.wreck || ac.crashed || mode === 'standby' || ac.ditched || fx.state.burning;
        if (bad && stillT > (fx.wreck.on ? 5 : 1.2)) { const was = mode; if (A) clk = At; const own = 150; mode = plan(ac, A ? A.arrivalT ?? own : was === 'standby' ? null : clk + own, was === 'standby') ? 'go' : 'far'; if (was === 'standby' && mode === 'go') for (const u of fleet) { if (!u.there && u.out) u.t0 = clk; } }
      } else if (A) { if (At < clk - 0.5) clk = At; clk = Math.max(clk + (At > clk ? 0 : dt), At); } else clk += dt;
      if (mode === 'far') { status.rolling = status.arrived = false; status.etaS = Infinity; fleet.forEach((u) => { if (u.out) show(u, dt); }); return; }
      const w = getWorld(); night = !!w?.world?.isNight; let roll = 0, eta = 0, near = 1e9; const cam = hooks.camera;
      for (const u of fleet) {
        if (!u.path) { if (mode === 'standby') continue; else continue; }
        const P = u.path, tau = (clk - u.t0) * u.rate; if (tau <= 0) { eta = Math.max(eta, u.t0 + P.time / u.rate - clk); if (!u.out) continue; }
        u.out = true; const t = clamp(tau, 0, P.time); if (P.T[P.i] > t) P.i = 0; while (P.i < P.n - 2 && P.T[P.i + 1] < t) P.i++;
        const i = P.i, f = clamp((t - P.T[i]) / (P.T[i + 1] - P.T[i] || 1)), was = u.s; u.s = lerp(P.S[i], P.S[i + 1], f); u.there = tau >= P.time; u.v = u.there ? 0 : (u.s - was) / dt; if (u.v > 60) u.v = 0; u.roll = (u.roll || 0) + (u.s - was) / u.K.r;
        u.x = lerp(P.X[i], P.X[i + 1], f); u.z = lerp(P.Z[i], P.Z[i + 1], f);
        const a = pick(P, u.s - 3), b = pick(P, u.s + 3), c = pick(P, u.s + 9), h = Math.atan2(b[0] - a[0], -(b[1] - a[1])); let d = Math.atan2(c[0] - b[0], -(c[1] - b[1])) - h; d = Math.atan2(Math.sin(d), Math.cos(d)); u.h = h; u.steer += (clamp(d * 0.9, -0.55, 0.55) - u.steer) * Math.min(1, dt * 5);
        if (!u.there) { roll++; eta = Math.max(eta, (P.time - tau) / u.rate); if (cam) near = Math.min(near, Math.hypot(cam.position.x - u.x, cam.position.y, cam.position.z - u.z)); }
        show(u, dt);
      }
      status.rolling = roll > 0; status.arrived = mode === 'go' && fleet.every((u) => u.k !== 'tender' || u.there); status.etaS = status.arrived ? 0 : Math.max(0, eta);
      hooks.audio?.loop?.('siren', roll && mode !== 'idle' ? 1 : 0, { dist: near });
      foamWork(dt, ac); instances();
    },
    reset() { mode = 'idle'; warm = clk = foamT = dryT = stood = stillT = acc = puffAcc = 0; need = fires0 = water = false; Object.assign(status, { rolling: false, arrived: false, foam: 0, etaS: 0 }); for (const u of fleet) { u.m.visible = u.out = u.there = false; u.path = null; u.lamps.length = 0; u.s = u.v = u.spray = u.on = u.steer = 0; if (u.gun) u.gun.rotation.set(0, 0, 0); } wheels.visible = beams.visible = pools.visible = shades.visible = jet.mesh.visible = false; hooks.audio?.loop?.('siren', 0); },
    dispose() { api.reset(); for (const u of fleet) scene.remove(u.m); scene.remove(wheels, beams, shades, pools); pools.dispose(); pools.material.dispose(); poolT.dispose(); shades.dispose(); shades.geometry.dispose(); shades.material.dispose(); shadeT.dispose(); wheels.dispose(); beams.dispose(); beams.geometry.dispose(); beams.material.dispose(); beamT.dispose(); jet.dispose(); for (const k in geo) geo[k].dispose(); mat.dispose(); for (const k in tex) tex[k].dispose(); },
    fleet, get mode() { return mode; },
  };
  /** The first picture of a flight draws everything once, as small as a point: a shader stops the picture at its first use, and that must not be when the trucks come. */
  function first(on) {
    const c = hooks.camera?.position; if (!c) return; M.makeScale(1e-5, 1e-5, 1e-5).setPosition(c.x, c.y, c.z);
    for (const o of [wheels, beams, pools, shades]) { o.setMatrixAt(0, M); o.instanceMatrix.needsUpdate = true; o.count = 1; o.visible = on; } jet.mesh.visible = on; const m = fleet[0].m; m.matrix.copy(M); m.matrixWorldNeedsUpdate = true; m.frustumCulled = !on; m.visible = on;
  }
  function pick(P, s) { if (s <= 0) { const dx = P.X[1] - P.X[0], dz = P.Z[1] - P.Z[0], l = Math.hypot(dx, dz) || 1; return [P.X[0] + dx / l * s, P.Z[0] + dz / l * s]; } if (s >= P.len) { const n = P.n - 1, dx = P.X[n] - P.X[n - 2], dz = P.Z[n] - P.Z[n - 2], l = Math.hypot(dx, dz) || 1; return [P.X[n] + dx / l * (s - P.len), P.Z[n] + dz / l * (s - P.len)]; } let i = P.i; while (i > 0 && P.S[i] > s) i--; while (i < P.n - 2 && P.S[i + 1] < s) i++; const f = clamp((s - P.S[i]) / (P.S[i + 1] - P.S[i])); return [lerp(P.X[i], P.X[i + 1], f), lerp(P.Z[i], P.Z[i + 1], f)]; }

  /** Puts a vehicle on the ground: four points under the wheels give height, pitch and roll. */
  function show(u, dt) {
    const s = Math.sin(u.h), c = -Math.cos(u.h), [zf, zr] = u.K.base, w = u.K.wx[0][0], gy = (z, x) => groundHeight(u.x - s * z - c * x, u.z - c * z + s * x);
    const fl = gy(zf, -w), fr = gy(zf, w), rl = gy(zr, -w), rr = gy(zr, w), br = clamp((u.pv ?? 0) - u.v, -1, 1) / Math.max(dt, 1e-3) * 0.0035; u.pv = u.v; u.nod = (u.nod || 0) + ((u.v > 0.5 ? clamp(br, -0.02, 0.02) : 0) - (u.nod || 0)) * Math.min(1, dt * 4);
    Z.set(-s * (zr - zf), (rl + rr - fl - fr) / 2, -c * (zr - zf)).normalize(); X.set(-c * 2 * w, (fr + rr - fl - rl) / 2, s * 2 * w).normalize(); Y.crossVectors(Z, X).normalize(); X.crossVectors(Y, Z); B.makeBasis(X, Y, Z);
    const y0 = (fl + fr) / 2 + ((rl + rr - fl - fr) / 2) * (-zf / (zr - zf)); u.m.matrix.copy(B).multiply(M.makeRotationX(-u.nod)); u.m.matrix.setPosition(u.x, y0 + 0.01, u.z); u.m.matrixWorldNeedsUpdate = true; u.m.visible = true; u.y = y0; u.m.updateMatrixWorld(true);
    // beacons: double flash, left and right in turn. Lamps are light cards in front of the lens
    if (!u.lamps.length || !u.lamps[0].on) { u.lamps = u.K.lamps.map(() => fx.lamp(u.K.c === BLUE ? 2.6 : 2.0, ...u.K.c, 1.9)); u.lamps.push(fx.lamp(1.5, 1, 0.93, 0.8, 2.4), fx.lamp(1.5, 1, 0.93, 0.8, 2.4)); }
    u.flash += dt; const cam = hooks.camera, lift = night ? 1.5 : 0.8;
    const at = (p, x, y, z, a, size) => { if (!p) return; v.set(x, y, z).applyMatrix4(u.m.matrix); if (cam) { v2.copy(cam.position).sub(v); v.addScaledVector(v2, 0.7 / Math.max(1, v2.length())); } p.x = v.x; p.y = v.y; p.z = v.z; p.fade = a; p.size = size; };
    const face = cam ? clamp(-(v2.copy(cam.position).sub(v.setFromMatrixPosition(u.m.matrix)).normalize().dot(Z)) * 1.6 - 0.1) : 0;
    u.lit = 0; u.K.lamps.forEach((L, i) => { const t = (u.flash * 1.9 + u.ph + (i % 2) * 0.5) % 1, on = (t < 0.07 || (t > 0.13 && t < 0.2)) ? 1 : 0; at(u.lamps[i], L[0], L[1], L[2], on, 2.4 * lift); u.lit = Math.max(u.lit, on); });
    if (night && u.lit && fx.light.intensity < 260 && (u.k === 'tender' || !u.there)) { fx.light.intensity = 260; fx.light.color.setRGB(...u.K.c); fx.light.position.set(u.x, u.y + 4.4, u.z); }   // no large fire: its light is free for the flash on the aircraft and the ground
    const H = u.K.head, n = u.K.lamps.length; at(u.lamps[n], H[0], H[1], H[2], face * (night ? 0.9 : 0.4), 1.2 * lift); at(u.lamps[n + 1], -H[0], H[1], H[2], face * (night ? 0.9 : 0.4), 1.2 * lift);
    if (u.v > 8 && Math.random() < dt * 5 && !night) fx.puff(u.x - s * 4, u.y + 0.3, u.z - c * 4, { s0: 1, s1: 5, life: 2.5, a: 0.07, r: 0.4, g: 0.36, b: 0.3, up: 0.3 });
  }
  function instances() {
    let n = 0, b = 0, d = 0; wheels.visible = false;
    for (const u of fleet) { if (!u.m.visible) continue;
      for (const [x, z, st] of u.K.wx) for (const s of [-1, 1]) { e.set(0, (st ? -u.steer : 0) + (s < 0 ? Math.PI : 0), 0); M.compose(v.set(s * x, u.K.r, z), q.setFromEuler(e), S1.setScalar(u.K.r)); M.multiply(M2.makeRotationX((s < 0 ? 1 : -1) * (u.roll || 0))); if (u.k === 'tender') M.scale(S1.set(1.05, 1, 1)); wheels.setMatrixAt(n++, M.premultiply(u.m.matrix)); }
      const Q = u.k === 'tender' ? [3.5, 11.6, 0] : u.k === 'ops' ? [2.3, 5, 0] : [2.4, 6.3, 0.1]; M.makeScale(Q[0], 1, Q[1]).setPosition(0, 0.05, Q[2]); shades.setMatrixAt(d++, M.premultiply(u.m.matrix));
      if (night) { M.makeScale(9, 1, 26).setPosition(0, 0.07, u.K.head[2] - 13); beams.setMatrixAt(b++, M.premultiply(u.m.matrix)); M.makeScale(24, 1, 30).setPosition(0, 0.06, 0); pools.setMatrixAt(b - 1, M.premultiply(u.m.matrix)); const w = u.there ? 0.075 : 0.025, k = 0.16 * u.lit; pools.setColorAt(b - 1, tint.setRGB(w + k * u.K.c[0], w * 0.95 + k * u.K.c[1], w * 0.84 + k * u.K.c[2])); } }
    spill.value = night ? 0.05 : 0; pools.count = b; pools.visible = b > 0; if (b) pools.instanceMatrix.needsUpdate = pools.instanceColor.needsUpdate = true;
    wheels.count = n; wheels.visible = n > 0; wheels.instanceMatrix.needsUpdate = true; shades.count = d; shades.visible = d > 0; shades.instanceMatrix.needsUpdate = true; beams.count = b; beams.visible = b > 0; if (b) beams.instanceMatrix.needsUpdate = true;
  }

  /** The roof turret aims at the fire, the jet sweeps over it, the foam lies down and grows. Hot wheels get a spray of water: no foam, but steam, and the metal cools. */
  function foamWork(dt, ac) {
    const hot = fx.state.heat > 0.04, alive = fx.fires.filter((f) => f.heat > 0.03); if (hot) { fires0 = true; water = alive.length > 0 && alive.every((f) => f.kind === 'brake') && !ac.wreck?.tankOpen; } let spraying = false; jet.U.uT.value += dt; const hl = Math.min(0.5, fx.state.heat); jet.U.uL.value.copy(fx.lit); jet.U.uL.value.r += 0.55 * hl + 0.06; jet.U.uL.value.g += 0.3 * hl + 0.06; jet.U.uL.value.b += 0.14 * hl + 0.05; if (water) jet.U.uL.value.multiplyScalar(0.72);   // light of the fire and of the vehicles; water is less white than foam
    if (hot) dryT = 0; else dryT += dt; const open = !fires0 && ac.wreck?.tankOpen, want = mode === 'go' && (hot || (fires0 && dryT < (water ? 30 : 14) && foamT > 0) || (open && status.foam < 0.35));   // it goes on for a while after the last flame; an open tank gets foam as well
    let c = 0;
    for (const u of fleet) {
      if (!u.gun) continue; const id = c++; const go = want && u.there; u.spray = clamp(u.spray + (go ? dt / 2.2 : -dt / 1.5)); u.on = clamp(u.on + (go && u.spray > 0.5 ? dt / 1.1 : -dt / 0.6)); if (!u.there || !u.aim) { jet.set(id, v.set(0, -99, 0), v2.set(0, 1, 0), 1, 0); continue; }
      const L = fx.fires.filter((f) => f.heat > 0.03 && Math.hypot(f.pos.x - u.x, f.pos.z - u.z) < 75), f = L.length ? L[Math.floor(clk / 9 + id) % L.length] : null; if (f) u.last = [f.pos.x, f.pos.y, f.pos.z, f.r]; const T = u.last || [u.aim[0], groundHeight(...u.aim), u.aim[1], 6], sw = clk * 0.55 + id * 2.3;
      const nd = Math.hypot(T[0] - u.x, T[2] - u.z) || 1, nr = Math.min(T[3] * 0.8, 6), tx = T[0] - (T[0] - u.x) / nd * nr + Math.sin(sw) * T[3] * 0.5, tz = T[2] - (T[2] - u.z) / nd * nr + Math.sin(sw * 1.7 + 1) * T[3] * 0.4, ty = Math.max(groundHeight(tx, tz), T[1] - 1) + 0.4; u.tx = lerp(u.tx ?? tx, tx, Math.min(1, dt * 1.6)); u.tz = lerp(u.tz ?? tz, tz, Math.min(1, dt * 1.6)); u.ty = lerp(u.ty ?? ty, ty, Math.min(1, dt * 1.6));
      v.set(0, 3.72, -3.2).applyMatrix4(u.m.matrix); const dx = u.tx - v.x, dz = u.tz - v.z, D = Math.hypot(dx, dz), F = clamp(0.75 + D / 36, 0.9, 2.8); v2.set(dx / F, (u.ty - v.y) / F + 4.905 * F, dz / F);
      const yaw = Math.atan2(v2.x, -v2.z) - u.h, el = Math.atan2(v2.y, Math.hypot(v2.x, v2.z)), k = u.spray; u.gun.rotation.y = -Math.atan2(Math.sin(yaw), Math.cos(yaw)) * k; u.gun.rotation.x = el * k; u.gun.updateMatrixWorld(true);
      const S0 = X.set(0, 0.22, -1.7).applyMatrix4(u.gun.matrixWorld); const D2 = Math.hypot(u.tx - S0.x, u.tz - S0.z), F2 = clamp(0.68 + D2 / 36, 0.8, 2.8); v2.set((u.tx - S0.x) / F2, (u.ty - S0.y) / F2 + 4.905 * F2, (u.tz - S0.z) / F2); jet.set(id, S0, v2, F2, u.on);
      if (u.on > 0.9) {
        spraying = true; acc += dt; puffAcc += dt * 9;
        while (puffAcc > 1) { puffAcc -= 1; const r = () => Math.random() - 0.5; fx.puff(u.tx + r() * 4, u.ty + 0.6, u.tz + r() * 4, { s0: 1.6, s1: 5.5, life: water ? 3 : 1.8, a: water ? 0.26 : 0.42, r: 0.8, g: 0.83, b: 0.85, vx: v2.x * 0.12, vz: v2.z * 0.12, vy: 1.6, up: 0.2, wind: 0.8, fin: 0.12, fout: 0.7 }); }
        if (acc > 0.42) { acc = 0; const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * 5; fx[water ? 'wetAt' : 'foamAt'](u.tx + Math.cos(a) * d, u.tz + Math.sin(a) * d, 1.5 + Math.random() * 2.1); }
      }
    }
    jet.mesh.visible = fleet.some((u) => u.on > 0.01); hooks.audio?.loop?.('foam', spraying ? 0.8 : 0, {}); if (!spraying) return; foamT += dt; fx.extinguish('all', water ? 0.09 : 0.042, water);
    if (!water) status.foam = clamp(foamT / 60); else if (ac.brakeT) for (const i of [0, 1]) ac.brakeT[i] += (Math.min(ac.brakeT[i], 90) - ac.brakeT[i]) * dt * 0.035;
  }
  return api;
}
