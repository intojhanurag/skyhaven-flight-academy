// Aircraft models: Cessna 172 and Airbus A320-200.
// The player's aircraft are the FlightGear models (GPL-2.0, assets/aircraft/README.md), loaded in the background. Until a file
// arrives, when it is missing, and for distant traffic, the procedural models below are used. They need no external assets.
// Model space = three.js: nose to -Z, +X right wing, +Y up, metres. Group origin = CG.
// All geometry is authored in model space in the default pose (gear down, controls neutral);
// moving parts are re-based on their pivot by Ctx.part().
// The cockpit interiors (see "cabin") are separate meshes, drawn last, with their own light model:
// sunlight only enters through the window openings, skylight is baked per vertex.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { AIRCRAFT, bodyToThree } from './aircraft-data.js';

const DEG = Math.PI / 180;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (hex) => new THREE.Color(hex);
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
const UP = [0, 1, 0], RIGHT = [1, 0, 0];
const AX = V(1, 0, 0), AY = V(0, 1, 0), AZ = V(0, 0, 1);

const WHITE = C('#e9ebec'), GREY = C('#aeb3b8'), METAL = C('#8b9097'), DARK = C('#1b1d21'), BLACK = C('#0b0c0e'), TYRE = C('#1a1a1b'), TREAD = C('#101011'),
  HUB = C('#a9adb2'), LIP = C('#d5d8dc'), CORE = C('#6e6a66'), STRUT = C('#c3c7ca'), CHROME = C('#e6e8ea'), FAIR = C('#d3d6d8');

const DEFAULT_LIVERY = {
  c172: { primary: '#b3202a', accent: '#1d2b53' },
  a320: { primary: '#14407a', accent: '#f2a51a' },
};
// The paint scheme: the strongest livery colour carries the design. A white primary means "white aircraft, accent trim".
function scheme(liv) {
  const p = C(liv.primary), a = C(liv.accent), pale = (c) => Math.min(c.r, c.g, c.b) > 0.72;
  const main = pale(p) ? a : p;
  const second = pale(p) || pale(a) ? main.clone().lerp(C('#9fd0f2'), 0.62) : a;
  return { main, second, mainCss: '#' + main.getHexString(), secondCss: '#' + second.getHexString() };
}

// ------------------------------------------------------------------ shared materials / textures
const cache = new Map();          // textures, materials and low-detail geometry, by key
const memo = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const canvasTex = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

// Aircraft enamel: a diffuse base under a clear gloss coat.
const gloss = (o) => new THREE.MeshPhysicalMaterial({ roughness: 0.5, metalness: 0, clearcoat: 0.85, clearcoatRoughness: 0.09, ...o });
// Glass: only the reflection is added, the picture behind is dimmed by (1 - opacity).
const glassMat = (opacity, o) => new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.04, metalness: 0, transparent: true, opacity, depthWrite: false, fog: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, ...o });
const MAT = {
  paint: gloss({ vertexColors: true }),
  metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.78 }),
  matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 }),
  gear: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.15 }),
  dark: new THREE.MeshPhysicalMaterial({ color: 0x0a0e13, roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03 }),   // windows you cannot see through
  glass: glassMat(0.3),
};
MAT.frame = MAT.paint;
MAT.blade = MAT.matte.clone(); MAT.blade.side = THREE.DoubleSide; MAT.blade.roughness = 0.45; MAT.blade.metalness = 0.35;

const radial = (key, stops) => memo(key, () => {
  const [c, g] = canvas(128, 128), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [t, a] of stops) gr.addColorStop(t, `rgba(255,255,255,${a})`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return canvasTex(c);
});
const blobTex = () => radial('blob', [[0, 1], [0.05, 1], [0.1, 0.62], [0.2, 0.26], [0.42, 0.08], [0.7, 0.02], [1, 0]]);
const puffTex = () => radial('puff', [[0, 0.95], [0.55, 0.6], [1, 0]]);

// Small seeded noise for weathering, so every aircraft of a type looks the same on every run.
const rng = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
// Faint dirt streaks along the airflow. dir 'x' or 'y' = streak direction on the canvas.
function streaks(g, W, H, n, dir, alpha, seed = 7) {
  const r = rng(seed);
  for (let k = 0; k < n; k++) {
    const x = r() * W, y = r() * H, l = (0.04 + 0.16 * r()) * (dir === 'x' ? W : H), w = 1 + r() * 5;
    const gr = dir === 'x' ? g.createLinearGradient(x, 0, x + l, 0) : g.createLinearGradient(0, y, 0, y + l);
    const c = r() < 0.7 ? '60,58,52' : '255,255,255';
    gr.addColorStop(0, `rgba(${c},${alpha * r()})`); gr.addColorStop(1, `rgba(${c},0)`);
    g.fillStyle = gr; if (dir === 'x') g.fillRect(x, y, l, w); else g.fillRect(x, y, w, l);
  }
}
// ------------------------------------------------------------------ geometry helpers
// Skin a list of closed rings (arrays of [x,y,z], all the same length). Smooth normals from the grid.
// Two identical consecutive points (or rings) make a hard edge. Orientation (outward) is automatic.
// o: { capStart, capEnd, uv(i,j), color(i,j), cell(i,j) -> keep quad?, flip }
function skin(rings, o = {}) {
  const n = rings.length, m0 = rings[0].length, m = m0 + 1;
  const P = (i, j) => rings[i < 0 ? 0 : i >= n ? n - 1 : i][((j % m0) + m0) % m0];
  const cen = rings.map((r) => {
    if (r.length !== m0) throw new Error('skin: ring size mismatch');
    const c = [0, 0, 0];
    for (const p of r) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
    return [c[0] / m0, c[1] / m0, c[2] / m0];
  });
  const diff = (i, j, di, dj) => {
    for (let k = 1; k <= 3; k++) {
      const a = P(i - di * k, j - dj * k), b = P(i + di * k, j + dj * k);
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] > 1e-10) return d;
    }
    return [0, 0, 0];
  };
  const pos = [], nor = [], uv = [], col = [], idx = [];
  let orient = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const p = P(i, j), a = diff(i, j, 0, 1), b = diff(i, j, 1, 0), c = cen[i];
    let nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0];
    let l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) { nx = p[0] - c[0]; ny = p[1] - c[1]; nz = p[2] - c[2]; l = Math.hypot(nx, ny, nz) || 1; }
    nx /= l; ny /= l; nz /= l;
    orient += nx * (p[0] - c[0]) + ny * (p[1] - c[1]) + nz * (p[2] - c[2]);
    pos.push(p[0], p[1], p[2]); nor.push(nx, ny, nz);
    const t = o.uv ? o.uv(i, j) : [i / (n - 1), j / m0];
    uv.push(t[0], t[1]);
    if (o.color) { const k = o.color(i, j); col.push(k.r, k.g, k.b); }
  }
  const sgn = (orient >= 0 ? 1 : -1) * (o.flip ? -1 : 1);
  if (sgn < 0) for (let k = 0; k < nor.length; k++) nor[k] = -nor[k];
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < m0; j++) {
    if (o.cell && !o.cell(i, j)) continue;
    const a = i * m + j, b = a + 1, c = a + m, d = c + 1;
    if (sgn > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const cap = (i, step) => {
    const r = rings[i], c = cen[i];
    let nx = 0, ny = 0, nz = 0;                                   // Newell normal of the ring polygon
    for (let j = 0; j < m0; j++) {
      const a = r[j], b = r[(j + 1) % m0];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    let out = [0, 0, 0];                                          // away from the rest of the body
    for (let k = i + step; k >= 0 && k < n; k += step) {
      out = [c[0] - cen[k][0], c[1] - cen[k][1], c[2] - cen[k][2]];
      if (Math.hypot(out[0], out[1], out[2]) > 1e-6) break;
    }
    const f = nx * out[0] + ny * out[1] + nz * out[2] < 0 ? -1 : 1;
    const base = pos.length / 3, t = o.uv ? o.uv(i, 0) : [0, 0], k = o.color && o.color(i, 0);
    const put = (p) => { pos.push(p[0], p[1], p[2]); nor.push(nx * f, ny * f, nz * f); uv.push(t[0], t[1]); if (k) col.push(k.r, k.g, k.b); };
    put(c); r.forEach(put);
    for (let j = 0; j < m0; j++) {
      const a = base + 1 + j, b = base + 1 + ((j + 1) % m0);
      if (f > 0) idx.push(base, a, b); else idx.push(base, b, a);
    }
  };
  if (o.capStart) cap(0, 1);
  if (o.capEnd) cap(n - 1, -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (col.length) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// Solid of revolution. profile: [[a, r, color?], ...] along `axis` through point c (Vector3).
function lathe(profile, c, axis = 'z', seg = 20, o = {}) {
  const rings = profile.map(([a, r]) => {
    const ring = [];
    for (let j = 0; j < seg; j++) {
      const t = (j / seg) * Math.PI * 2, u = Math.max(r, 1e-3) * Math.cos(t), v = Math.max(r, 1e-3) * Math.sin(t);
      ring.push(axis === 'z' ? [c.x + u, c.y + v, c.z + a] : axis === 'x' ? [c.x + a, c.y + u, c.z + v] : [c.x + u, c.y + a, c.z + v]);
    }
    return ring;
  });
  return skin(rings, { ...o, color: profile[0][2] ? (i) => profile[i][2] : o.color });
}

// Tube between two points (Vector3). o: { ref, ru, rv } for an elliptical section (ru along ref),
// sq = squareness (1 = round, 0.4 = rounded box), n = length segments.
function tube(p0, p1, r0, r1 = r0, seg = 8, o = {}) {
  const ax = p1.clone().sub(p0).normalize(), n = o.n || 1, sq = o.sq || 1;
  const ref = o.ref || (Math.abs(ax.y) < 0.9 ? AY : AX);
  const u = ref.clone().addScaledVector(ax, -ref.dot(ax)).normalize(), v = ax.clone().cross(u);
  const pw = (k) => Math.sign(k) * Math.abs(k) ** sq;
  const ring = (p, r) => {
    const out = [];
    for (let j = 0; j < seg; j++) {
      const t = ((j + (sq < 1 ? 0.5 : 0)) / seg) * Math.PI * 2, a = r * (o.ru || 1) * pw(Math.cos(t)), b = r * (o.rv || 1) * pw(Math.sin(t));
      out.push([p.x + u.x * a + v.x * b, p.y + u.y * a + v.y * b, p.z + u.z * a + v.z * b]);
    }
    return out;
  };
  return skin(range(0, 1, n).map((t) => ring(p0.clone().lerp(p1, t), lerp(r0, r1, t))), { capStart: true, capEnd: true });
}
// Tube through several points (bent pipe).
const pipe = (pts, r, seg = 8, color) => merge(pts.slice(1).flatMap((p, i) => [tint(tube(pts[i], p, r, r, seg), color), ...(i ? [tint(ball(r, pts[i].x, pts[i].y, pts[i].z, 1, 1, 1, Math.max(8, seg)), color)] : [])]));

// Flat-sided prism: polygon (array of [x,y,z], convex or star-shaped) extruded by vector e.
function prism(poly, e) {
  const a = [], b = [];
  for (const p of poly) { a.push(p, p); const q = [p[0] + e[0], p[1] + e[1], p[2] + e[2]]; b.push(q, q); }
  return skin([a, b], { capStart: true, capEnd: true });
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const ball = (r, x, y, z, sx = 1, sy = 1, sz = 1, seg = 12) => new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1)).scale(sx, sy, sz).translate(x, y, z);

function mirrorX(src) {
  const g = src.clone(), p = g.attributes.position, nm = g.attributes.normal, ix = g.index;
  for (let i = 0; i < p.count; i++) { p.setX(i, -p.getX(i)); nm.setX(i, -nm.getX(i)); }
  for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 2)); ix.setX(i + 2, a); }
  return g;
}
const mx = (v) => V(-v.x, v.y, v.z);

// Give a geometry the attribute set every merged mesh uses: position, normal, uv, color.
function tint(g, color) {
  if (!g.attributes.color) {
    const k = color || WHITE, a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = k.r; a[i + 1] = k.g; a[i + 2] = k.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
  return g;
}
function merge(list) {
  if (list.length === 1) return list[0];
  const g = mergeGeometries(list, false);
  if (!g) throw new Error('models: geometry merge failed');
  return g;
}

// NACA 4-digit half thickness at chord fraction t.
const thick = (tc, t) => 5 * tc * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4);
// Airfoil ring from chord fraction f0 to f1. w = { O: leading-edge point, c: chord, tc }.
// Chord runs along +Z, thickness along unit vector T. Cut ends are blunt with hard edges.
function foil(w, T, f0 = 0, f1 = 1, o = {}) {
  const K = o.K || 7, camber = o.camber || 0, inflate = o.inflate || 1, { O, c } = w;
  const pt = (t, h) => [O[0] + T[0] * h * c, O[1] + T[1] * h * c, O[2] + t * c + T[2] * h * c];
  const up = [], lo = [];
  for (let k = 0; k < K; k++) {
    const s = k / (K - 1), t = f0 === 0 ? f1 * (1 - Math.cos((s * Math.PI) / 2)) : lerp(f0, f1, s);
    const yt = thick(w.tc, t) * inflate, yc = 4 * camber * t * (1 - t);
    up.push(pt(t, yc + yt)); lo.push(pt(t, yc - yt));
  }
  const ring = [up[K - 1]];
  for (let k = K - 1; k >= 0; k--) ring.push(up[k]);
  if (f0 > 0) ring.push(up[0], lo[0]);
  for (let k = f0 > 0 ? 0 : 1; k < K; k++) ring.push(lo[k]);
  ring.push(lo[K - 1]);
  return ring;
}
// Point on the mean line (or on the upper surface) of section w at chord fraction f, thickness along +Y.
const foilPt = (w, f, camber = 0, upper = false) =>
  V(w.O[0], w.O[1] + (4 * camber * f * (1 - f) + (upper ? thick(w.tc, f) : 0)) * w.c, w.O[2] + f * w.c);
// Thin plate lying on the upper surface between fa and fb (spoiler panel), lo/hi = offsets in metres.
function foilTop(w, fa, fb, lo, hi, camber) {
  const a = foilPt(w, fa, camber, true), b = foilPt(w, fb, camber, true);
  const Ta = [a.x, a.y + hi, a.z], Tb = [b.x, b.y + hi, b.z], Ba = [a.x, a.y + lo, a.z], Bb = [b.x, b.y + lo, b.z];
  return [Tb, Tb, Ta, Ta, Ba, Ba, Bb, Bb];
}

// Monotone cubic interpolation through (xs, ys).
function pchip(xs, ys) {
  const n = xs.length, h = [], d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i]; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  return (x) => {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const t = clamp((x - xs[i]) / h[i]), t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

// Tyre with three tread grooves on a dished alloy hub.
const wheelProfile = (R, w) => {
  const half = [[0.10, 0.02, HUB], [0.10, 0.2 * R, HUB], [0.2, 0.24 * R, METAL], [0.2, 0.46 * R, METAL], [0.36, 0.5 * R, HUB], [0.42, 0.56 * R, HUB], [0.42, 0.56 * R, TYRE], [0.485, 0.64 * R, TYRE], [0.5, 0.74 * R, TYRE],
    [0.475, 0.86 * R, TYRE], [0.41, 0.945 * R, TYRE], [0.33, 0.98 * R, TYRE], [0.25, 0.992 * R, TYRE], [0.25, 0.992 * R, TREAD], [0.245, 0.965 * R, TREAD], [0.215, 0.965 * R, TREAD], [0.21, 0.997 * R, TREAD], [0.21, 0.997 * R, TYRE],
    [0.03, R, TYRE], [0.03, R, TREAD], [0.025, 0.97 * R, TREAD]];
  return [...half.map(([a, r, c]) => [-a * w, r, c]), ...half.slice().reverse().map(([a, r, c]) => [a * w, r, c])];
};
// wheel + lightening holes, so that rotation is visible
function wheelGeo(R, w, c, seg, low) {
  const g = [[lathe(low ? wheelProfile(R, w).filter((_, i) => ![2, 3, 12, 13, 14, 15, 16, 17, 18].includes(i > 20 ? 41 - i : i)) : wheelProfile(R, w), c, 'x', seg)]];
  if (!low) for (let k = 0; k < 8; k++) for (const s of [1, -1]) {
    const a = (k / 8) * Math.PI * 2, r = 0.36 * R;
    g.push([new THREE.CircleGeometry(0.055 * R, 8).rotateY(s * Math.PI / 2).translate(c.x + s * (0.2 * w + 0.002), c.y + r * Math.cos(a), c.z + r * Math.sin(a)), BLACK]);
  }
  return g;
}
// Set uv from position (planar maps).
function planar(g, fn) {
  const p = g.attributes.position, a = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { const t = fn(p.getX(i), p.getY(i), p.getZ(i)); a[2 * i] = t[0]; a[2 * i + 1] = t[1]; }
  g.setAttribute('uv', new THREE.BufferAttribute(a, 2));
  return g;
}
// Open surface through a grid of points (rows of Vector3), normals facing the point `toward`. uv = [u0, v0, u1, v1].
function sheet(rows, toward, uv = [0, 0, 1, 1]) {
  const n = rows.length, m = rows[0].length, pos = [], nor = [], t = [], idx = [];
  const a = V(), b = V(), c = V(); let s = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const p = rows[i][j];
    a.copy(rows[i][Math.min(m - 1, j + 1)]).sub(rows[i][Math.max(0, j - 1)]);
    b.copy(rows[Math.min(n - 1, i + 1)][j]).sub(rows[Math.max(0, i - 1)][j]);
    c.crossVectors(a, b).normalize();
    s += c.dot(b.copy(toward).sub(p));
    pos.push(p.x, p.y, p.z); nor.push(c.x, c.y, c.z);
    t.push(lerp(uv[0], uv[2], j / (m - 1)), lerp(uv[1], uv[3], i / (n - 1)));
  }
  if (s < 0) for (let k = 0; k < nor.length; k++) nor[k] = -nor[k];
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < m - 1; j++) {
    const q = i * m + j;
    if (s > 0) idx.push(q, q + 1, q + m, q + 1, q + m + 1, q + m); else idx.push(q, q + m, q + 1, q + 1, q + m, q + m + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2));
  g.setIndex(idx);
  return g;
}
// Bilinear patch a-b (first row) to d-c (last row).
const quad = (a, b, c, d, nu, nv, toward, uv) => sheet(range(0, 1, nv).map((v) => range(0, 1, nu).map((u) => a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), v))), toward, uv);

// ------------------------------------------------------------------ build context
class Ctx {
  constructor(low) { this.low = low; this.root = new THREE.Group(); this.stat = {}; this.mat = { ...MAT }; }
  // static geometry, merged into one mesh per material
  add(kind, geom, color) {
    if (this.low) kind = { metal: 'paint', frame: 'paint', gear: 'matte' }[kind] || (this.mat[kind] === MAT.paint ? 'paint' : kind);      // far away: fewer materials, fewer draw calls
    (this.stat[kind] ??= []).push(tint(geom, color));
  }
  // pivot group. Low detail: no node, children become static.
  node(pivot, parent, axis, obj = new THREE.Group()) {
    if (this.low) return null;
    obj.position.copy(pivot);
    if (parent) obj.position.sub(parent.userData.origin);
    obj.userData.origin = pivot.clone(); obj.userData.p0 = obj.position.clone(); obj.userData.axis = axis || AX;
    (parent || this.root).add(obj);
    return obj;
  }
  // moving part: geoms = [[geometry, color], ...] in model space, rotating about `axis` through `pivot`
  part(kind, geoms, pivot, parent, axis) {
    if (this.low) { for (const [g, c] of geoms) this.add(kind, g, c); return null; }
    const list = geoms.map(([q, c]) => tint(q, c));
    const g = (list.length === 1 ? list[0].clone() : merge(list)).translate(-pivot.x, -pivot.y, -pivot.z);
    const mesh = new THREE.Mesh(g, this.mat[kind]);
    mesh.castShadow = mesh.receiveShadow = true;
    return this.node(pivot, parent, axis, mesh);
  }
  // the same hinged part on both wings: geometry given for the right side, axis pointing to +X-ish
  pair(kind, geoms, A, B, parent) {
    const ax = B.clone().sub(A).normalize();
    return [this.part(kind, geoms, A, parent, ax),
      this.part(kind, geoms.map(([g, c]) => [mirrorX(g), c]), mx(A), parent, V(ax.x, -ax.y, -ax.z))];
  }
  both(kind, geom, color) { this.add(kind, geom, color); this.add(kind, mirrorX(geom), color); }
  finish() {
    for (const kind of Object.keys(this.stat)) {
      const mesh = new THREE.Mesh(merge(this.stat[kind]), this.mat[kind]);
      if (kind === 'glass') mesh.renderOrder = 2; else mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = kind;
      this.root.add(mesh);
      this[kind + 'Mesh'] = mesh;
    }
  }
}
const turn = (obj, angle) => obj.quaternion.setFromAxisAngle(obj.userData.axis, angle);
const upAngle = (v, up, down) => (v > 0 ? v * up : v * down) * DEG;

// ------------------------------------------------------------------ lights
// defs: [{ k: 'beacon'|'nav'|'strobe'|'landing'|'taxi', p: Vector3, c: hex, size, gear? }]  (gear: lamp is on the gear leg)
// Each lamp is a lens (one merged mesh, vertex colours switched when a lamp changes) plus a glow sprite.
function makeLights(ctx, defs, lens, spotDef) {
  const lamps = defs.filter((d) => !d.gear);
  if (ctx.low) { for (const d of lamps) ctx.add('paint', ball(lens, d.p.x, d.p.y, d.p.z, 1, 1, 1, 6), C(d.c)); return () => {}; }
  const geos = lamps.map((d) => tint(ball(lens * (d.r || 1), d.p.x, d.p.y, d.p.z, ...(d.sc || [1, 1, 1]), 14), C(d.c)));
  const lensMesh = new THREE.Mesh(merge(geos), new THREE.MeshBasicMaterial({ vertexColors: true }));
  lensMesh.name = 'lenses'; ctx.root.add(lensMesh);
  const col = lensMesh.geometry.attributes.color, vn = geos[0].attributes.position.count, was = [];
  const back = V(), dir = V();
  const sprites = defs.map((d) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: blobTex(), color: C(d.c).multiplyScalar(1.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    s.position.copy(d.p); s.visible = false; s.renderOrder = 5;
    // forward lamps are beams: no glare for a viewer beside or behind them
    if (d.k === 'landing' || d.k === 'taxi') s.onBeforeRender = (r, sc, cam) => {
      back.set(0, 0, -1).transformDirection(ctx.root.matrixWorld);
      dir.setFromMatrixPosition(cam.matrixWorld).sub(s.getWorldPosition(s.userData.w ??= V())).normalize();
      s.material.opacity = smooth((back.dot(dir) + 0.05) / 0.85);
    };
    ctx.root.add(s);
    return s;
  });
  let spot = null;
  if (spotDef) {
    spot = new THREE.SpotLight(0xfff3dc, spotDef.intensity, spotDef.distance, spotDef.angle, 0.7, 1.5);
    spot.position.copy(spotDef.p); spot.target.position.copy(spotDef.p).add(spotDef.dir.clone().multiplyScalar(50));
    spot.intensity = 0;                              // night: never hidden. Another number of lights compiles every material again (a stop at the switch)
    ctx.root.add(spot, spot.target);
  }
  // night: the lamps light the airframe and the ground round it. Always four, so that both aircraft use the same shaders.
  const big = defs.some((d) => Math.abs(d.p.x) > 10), bc = defs.filter((d) => d.k === 'beacon'), nv = defs.filter((d) => d.k === 'nav' && Math.abs(d.p.x) > 1);
  const glow = [bc[0], bc[1] || bc[0], ...nv].map((d) => {
    const l = new THREE.PointLight(d.c, 0, d.k === 'beacon' ? (big ? 34 : 16) : (big ? 42 : 24), 2);
    l.position.copy(d.p); l.position.y += Math.sign(d.p.y) * 0.5; if (d.k === 'nav') l.position.x *= 1.03;
    l.userData.c = C(d.c); ctx.root.add(l); return l;
  });
  const k = C();
  return (L = {}, t = 0, night = false, gearDown = true) => {
    const ph = ((t % 1) + 1) % 1, ph2 = (ph + 0.5) % 1;
    const on = {
      beacon: !!L.beacon && ph < 0.16,
      strobe: !!L.strobe && (ph2 < 0.06 || (ph2 > 0.14 && ph2 < 0.2)),
      nav: !!L.nav, landing: !!L.landing, taxi: !!L.taxi,
    };
    defs.forEach((d, i) => {
      const s = sprites[i];
      s.visible = on[d.k] && (!d.gear || gearDown);
      if (s.visible) s.scale.setScalar(d.size * (night ? 2.6 : 1.4));
    });
    let dirty = false;
    lamps.forEach((d, i) => {
      const lit = on[d.k];
      if (was[i] === lit && was.night === night) return;
      k.set(d.c); if (lit) k.lerp(WHITE, 0.25).multiplyScalar(5); else if (d.k === 'landing' || d.k === 'taxi') k.set(night ? 0x08090a : 0x8a9096); else k.multiplyScalar(night ? 0.03 : 0.32);
      for (let v = i * vn; v < (i + 1) * vn; v++) col.setXYZ(v, k.r, k.g, k.b);
      was[i] = lit; dirty = true;
    });
    was.night = night;
    if (dirty) col.needsUpdate = true;
    if (spot) { const want = night ? spotDef.intensity * 6 * (on.landing ? 1 : on.taxi && gearDown ? 0.3 : 0) : on.landing ? spotDef.intensity : 0; spot.intensity += (want - spot.intensity) * 0.3; spot.angle = night ? 0.25 : spotDef.angle; spot.penumbra = night ? 1 : 0.7; spot.decay = night ? 0.8 : 1.5; }       // night: real beam strength in the dark, the old weak one by day
    const out = night && !ctx.inside ? (big ? 1 : 0.16) : 0;
    glow[0].intensity = glow[1].intensity = on.beacon ? 9 * out : 0; if (bc.length < 2) glow[1].intensity = 0;
    for (const l of [glow[2], glow[3]]) { l.color.copy(on.strobe ? WHITE : l.userData.c); l.intensity = on.strobe ? 70 * out : on.nav ? 3 * out : 0; }
  };
}

// engine fire glow + smoke trail. Built on first use.
function makeFx(root, pos, size) {
  let fire = null, smoke = null;
  const N = 8;
  const build = () => {
    fire = [0xff5a10, 0xffd27a].map((color) => {
      const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: blobTex(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      f.position.copy(pos); f.renderOrder = 6; root.add(f);
      return f;
    });
    smoke = [];
    for (let k = 0; k < N; k++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex(), color: 0x26262a, depthWrite: false, transparent: true }));
      s.renderOrder = 4; smoke.push(s); root.add(s);
    }
  };
  return (e, t) => {
    const f = !!(e && e.fire), sm = f || !!(e && e.smoke);
    if (!sm && !fire) return;
    if (!fire) build();
    const flick = 1 + 0.2 * Math.sin(t * 31) + 0.14 * Math.sin(t * 47 + 1);
    fire[0].visible = fire[1].visible = f;
    fire[0].scale.setScalar(size * 3.4 * flick); fire[1].scale.setScalar(size * 1.7 * (2 - flick));
    smoke.forEach((s, k) => {
      s.visible = sm;
      if (!sm) return;
      const age = (t * 0.5 + k / N) % 1;
      s.position.set(pos.x + Math.sin(k * 2.4 + t) * 0.3 * age * size, pos.y + (0.15 + 1.1 * age) * size, pos.z + (0.5 + 10 * age) * size);
      s.scale.setScalar(size * (1.2 + 5.5 * age));
      s.material.opacity = 0.8 * (1 - age) * Math.min(1, age * 8);
    });
  };
}

// ====================================================================== cabin: the inside of the aircraft
// Drawn after everything else (transparent queue, depth cleared first) and scaled about the pilot's eye, so the
// camera's near plane can never cut a wall that is 20 cm from the pilot's head. The picture is identical.
const CABIN_SCALE = 5;
const GLSL_SUN = `
  uniform vec3 uWin[ 24 ]; uniform mat4 modelViewMatrix;
  // 1 when the ray from this point towards the light leaves through a window (six quads), soft edge
  float cabSun( vec3 dirView ) {
    vec3 d = normalize( dirView * mat3( modelViewMatrix ) ); float s = 0.0;
    for ( int w = 0; w < 6; w ++ ) {
      vec3 a = uWin[ w * 4 ] - vCab, b = uWin[ w * 4 + 1 ] - vCab, c = uWin[ w * 4 + 2 ] - vCab, e = uWin[ w * 4 + 3 ] - vCab;
      float m = min( min( dot( d, normalize( cross( a, b ) ) ), dot( d, normalize( cross( b, c ) ) ) ), min( dot( d, normalize( cross( c, e ) ) ), dot( d, normalize( cross( e, a ) ) ) ) );
      s = max( s, smoothstep( -0.004, 0.022, m ) );
    }
    return s;
  }
  vec3 cabGrey( vec3 c ) { return mix( vec3( dot( c, vec3( 0.3, 0.55, 0.15 ) ) ), c, 0.35 ); }   // light bounced off grey trim loses the sky's blue
  float cabHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
  float cabNoise( vec3 x ) {
    vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( mix( cabHash( i ), cabHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( cabHash( i + vec3( 0, 1, 0 ) ), cabHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
      mix( mix( cabHash( i + vec3( 0, 0, 1 ) ), cabHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( cabHash( i + vec3( 0, 1, 1 ) ), cabHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
  }`;
const swap = (src, a, b) => { if (!src.includes(a)) throw new Error('models: shader chunk changed: ' + a); return src.replace(a, b); };

// labels: white legends on the panels glow at night (uLit). lift: < 1 brightens dark trim, black stays black.
function cabinMat({ labels, lift, ...o }, uni) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0, transparent: true, fog: false, ...o });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni);
    s.vertexShader = swap(swap(s.vertexShader, '#include <common>', '#include <common>\nattribute float aSky; varying float vSky; varying vec3 vCab;'),
      '#include <begin_vertex>', '#include <begin_vertex>\nvSky = aSky; vCab = position;');
    const B = THREE.ShaderChunk.lights_fragment_begin, dl = 'getDirectionalLightInfo( directionalLight, directLight );', sl = 'getSpotLightInfo( spotLight, geometryPosition, directLight );',
      pl = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
    let begin = swap(B, dl, dl + '\n cabBounce += directLight.color; directLight.color *= cabSun( directLight.direction );');
    begin = swap(swap(begin, sl, sl + '\n directLight.color = vec3( 0.0 );'), pl, pl + '\n directLight.color *= 0.1 * vSky;');
    let f = swap(s.fragmentShader, '#include <common>', '#include <common>\nvarying float vSky; varying vec3 vCab; uniform float uGlow; uniform vec3 uGlowC; uniform vec3 uGlowP; uniform float uLit; vec3 cabBounce = vec3( 0.0 );\n' + GLSL_SUN);
    f = swap(f, '#include <lights_fragment_begin>', begin + '\n irradiance = cabGrey( irradiance ) * vSky + cabBounce * 0.17 * vSky;');
    f = swap(f, '#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#ifdef USE_ENVMAP\n iblIrradiance = cabGrey( iblIrradiance ) * vSky; radiance *= vSky * 0.6;\n#endif');
    // grain of leather, fabric and moulded plastic; fades out before it can alias
    f = swap(f, '#include <color_fragment>', `#include <color_fragment>
      float px = max( length( dFdx( vCab ) ), length( dFdy( vCab ) ) );
      float g1 = cabNoise( vCab * 420.0 ) - 0.5, g2 = cabNoise( vCab * 38.0 ) - 0.5;
      ${lift ? `diffuseColor.rgb = min( pow( diffuseColor.rgb, vec3( ${lift.toFixed(3)} ) ), vec3( 0.8 ) );` : ''}
      diffuseColor.rgb *= 1.0 + g1 * 0.17 * smoothstep( 0.0030, 0.0008, px ) + g2 * 0.05;`);
    // instrument and flood lighting: strongest near the panel
    f = swap(f, '#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      vec3 gd = ( vCab - uGlowP ) * vec3( 0.45, 1.0, 1.0 );
      totalEmissiveRadiance += diffuseColor.rgb * uGlowC * uGlow * ( 0.25 + 0.75 * saturate( dot( normal, normalize( vViewPosition ) ) ) ) / ( 1.0 + dot( gd, gd ) * 7.0 );` + (labels ? `
      vec3 mean = texture2D( map, vMapUv, 5.0 ).rgb;                       // thin white text on dark trim glows, white parts do not
      totalEmissiveRadiance += vec3( 1.0, 0.80, 0.52 ) * uLit * smoothstep( 0.3, 0.6, min( sampledDiffuseColor.r, min( sampledDiffuseColor.g, sampledDiffuseColor.b ) ) ) * ( 1.0 - smoothstep( 0.22, 0.38, mean.g ) );` : ''));
    s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => 'cabin' + !!labels + lift;
  return m;
}

// seen from inside, a pane mirrors the dark cabin: only a trace of haze towards its edges and one faint streak
const paneMat = () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, fog: false, map: memo('pane', () => {
      const [c, g] = canvas(256, 256), im = g.createImageData(256, 256);
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        const u = x / 255, v = y / 255, e = Math.min(u, 1 - u, v, 1 - v), k = (y * 256 + x) * 4, st = Math.exp(-(((u * 0.9 + v * 0.45 - 0.95) / 0.07) ** 2)) + 0.6 * Math.exp(-(((u * 0.9 + v * 0.45 - 1.12) / 0.03) ** 2));
        im.data[k] = 226; im.data[k + 1] = 236; im.data[k + 2] = 244; im.data[k + 3] = 255 * (0.012 + 0.06 * Math.exp(-Math.max(0, e - 0.03) / 0.045) + 0.022 * st);
      }
      g.putImageData(im, 0, 0);
      return canvasTex(c);
    }) });

// wins: six quads of Vector3. eye: pilot's eye. build(b) fills b.trim / b.panel / b.glass (lists of geometry).
function makeCabin(key, eye, wins, atlas, glow, build) {
  const G = memo('cabin|' + key, () => {
    const mid = wins.flat().reduce((a, p) => a.add(p), V()).multiplyScalar(1 / 24);
    for (const w of wins) {                                          // consistent winding: the centre of a window is "inside"
      const c = w[0].clone().add(w[2]).multiplyScalar(0.5).sub(mid);
      if (w[0].clone().sub(mid).cross(w[1].clone().sub(mid)).dot(c) < 0) w.reverse();
    }
    const b = { trim: [], posts: [], panel: [], glass: [] };          // posts: window frame, drawn only from inside (the exterior has its own)
    build(b);
    const dirs = [];
    for (let i = 0; i < 40; i++) { const y = 1 - (2 * i + 1) / 40, r = Math.sqrt(1 - y * y), a = i * 2.39996; dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
    const W = wins.map((w) => w.map((p) => p.toArray()));
    const bake = (g) => {                                            // share of the sky each vertex sees through the windows
      const p = g.attributes.position, n = g.attributes.normal, out = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
        const planes = [];
        for (const w of W) for (let k = 0; k < 4; k++) {
          const a = w[k], c = w[(k + 1) & 3], ax = a[0] - x, ay = a[1] - y, az = a[2] - z, bx = c[0] - x, by = c[1] - y, bz = c[2] - z;
          planes.push(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
        }
        let s = 0, t = 0;
        for (const [dx, dy, dz] of dirs) {
          const c = nx * dx + ny * dy + nz * dz + 0.25;
          if (c <= 0) continue;
          t += c;
          for (let w = 0; w < 6; w++) {
            let ok = true;
            for (let k = 0; k < 4 && ok; k++) { const q = w * 12 + k * 3; ok = planes[q] * dx + planes[q + 1] * dy + planes[q + 2] * dz > 0; }
            if (ok) { s += c; break; }
          }
        }
        out[i] = 0.62 + 1.7 * (s / t);
      }
      g.setAttribute('aSky', new THREE.BufferAttribute(out, 1));
      return g;
    };
    const uni = { uWin: { value: wins.flat() }, uLit: { value: 0 }, uGlow: { value: 0 }, uGlowC: { value: C(glow.color) }, uGlowP: { value: glow.at } };
    const [map, emi] = [false, true].map((e) => { const [c, g] = canvas(1024, 1024); atlas(g, e); return canvasTex(c); });
    const pane = paneMat();
    const trimMat = cabinMat({ vertexColors: true }, uni);
    return { uni, geo: [bake(merge(b.trim)), bake(merge(b.posts)), bake(merge(b.panel)), merge(b.glass)],
      mat: [trimMat, trimMat, cabinMat({ map, emissiveMap: emi, emissive: 0xffffff, emissiveIntensity: 1, roughness: 0.6 }, uni), pane] };
  });
  const group = new THREE.Group(); let inside = false;
  const mesh = G.geo.map((g, i) => { const m = new THREE.Mesh(g, G.mat[i]); m.name = 'cabin'; group.add(m); return m; });
  mesh[0].onBeforeRender = (renderer) => {
    if (!inside) return;
    renderer.state.buffers.depth.setMask(true); renderer.clearDepth();
  };
  const setView = (on) => {
    inside = on; if (on) group.scale.setScalar(CABIN_SCALE); else group.scale.set(0.955, 0.985, 0.995);      // from outside: just inside the skin
    group.position.copy(eye).multiplyScalar(on ? 1 - CABIN_SCALE : 0);
    mesh.forEach((m, i) => { m.renderOrder = on ? 1000 + i : 1; m.frustumCulled = !on; });
    mesh[1].visible = mesh[3].visible = on;
  };
  setView(false);
  return { group, setView, light(night, power) { G.uni.uGlow.value = power ? (night ? glow.night : glow.day) : 0; G.mat[3].opacity = night ? 0.06 : 1; G.mat[2].emissiveIntensity = power ? (night ? 0.35 : 0.9) : 0; } };
}
// Padded post or frame member that faces the pilot: w across the line of sight, d along it, with a black rubber seal behind it.
function post(b, eye, p0, p1, w, d, color, o = {}) {
  const over = p1.clone().sub(p0).normalize().multiplyScalar(o.over ?? 0.012); p0 = p0.clone().sub(over); p1 = p1.clone().add(over);
  const mid = p0.clone().add(p1).multiplyScalar(0.5), to = eye.clone().sub(mid).normalize(), ax = p1.clone().sub(p0).normalize(), ref = ax.clone().cross(to).normalize();
  const n = Math.max(2, Math.round(p0.distanceTo(p1) / 0.12));
  (o.both ? b.trim : b.posts).push(tint(tube(p0, p1, 0.5, 0.5, 20, { ref, ru: w, rv: d, sq: 0.55, n }), color));
  if (o.seal === false) return;
  // o.up: +1 / -1 = the glass is only above / below this member, so the seal shows on that edge only
  const s = to.multiplyScalar(-d * 0.55), sw = o.sw ?? 0.02; let ru = w + sw;
  if (o.up) { s.addScaledVector(ref, (ref.y > 0 ? 1 : -1) * o.up * (w / 2)); ru = sw; }
  b.posts.push(tint(tube(p0.clone().add(s), p1.clone().add(s), 0.5, 0.5, 8, { ref, ru, rv: 0.014, sq: 0.4, n }), o.sealC || C('#0c0d0e')));
}
// Glass a little larger than its opening, so that its edge is always behind the frame.
const paneOf = (w, eye, k = 1.08) => { const c = w.reduce((a, p) => a.add(p), V()).multiplyScalar(0.25); return quad(...w.map((p) => c.clone().lerp(p, k)), 4, 4, eye); };
// Box with soft edges, indexed so that it can be merged.
function rbox(w, h, d, x, y, z, color, r = 0.02, rot) {
  const g = new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
  g.clearGroups(); g.setIndex(range(0, g.attributes.position.count - 1, g.attributes.position.count - 1).map(Math.round));
  if (rot) g.rotateX(rot);
  return tint(g.translate(x, y, z), color);
}

// ====================================================================== Cessna 172S
// Fuselage cross-section with fixed "roles" so the window band sits on grid rows:
// roles 5..7 = window sill .. window top on the right side (15..17 on the left). 22 roles, `sub` points per role.
function cabinRing(z, [yb, ys, yw, yt, wb, ws, ww], sub = 1) {
  const hL = ys - yb, hT = yt - yw;
  const half = [
    [0, yb], [0.5 * wb, yb], [0.82 * wb, yb + 0.04 * hL], [0.97 * wb, yb + 0.16 * hL], [wb, yb + 0.45 * hL],
    [ws, ys], [(ws + ww) / 2 + 0.006, (ys + yw) / 2], [ww, yw],
    [0.93 * ww, yw + 0.55 * hT], [0.7 * ww, yw + 0.94 * hT], [0.35 * ww, yt], [0, yt],
  ];
  const role = [...half, ...half.slice(1, 11).reverse().map(([x, y]) => [-x, y])];
  const P = (k) => role[(k + 22) % 22], ring = [];
  for (let j = 0; j < 22; j++) for (let k = 0; k < sub; k++) {
    const t = k / sub, a = P(j - 1), b = P(j), c = P(j + 1), d = P(j + 2);                // Catmull-Rom
    ring.push([0, 1].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t ** 3)));
    ring[ring.length - 1].push(z);
  }
  return ring;
}
// z, then belly, sill, window top, roof, half widths at body, sill, window top
const C172_ST = [
  [-1.950, -0.17, 0.03, 0.095, 0.120, 0.21, 0.20, 0.15], [-1.942, -0.235, 0.05, 0.145, 0.172, 0.29, 0.28, 0.215], [-1.915, -0.295, 0.065, 0.175, 0.208, 0.345, 0.332, 0.255],
  [-1.86, -0.35, 0.09, 0.195, 0.232, 0.395, 0.38, 0.285], [-1.72, -0.41, 0.13, 0.225, 0.262, 0.445, 0.43, 0.315], [-1.40, -0.475, 0.20, 0.278, 0.312, 0.492, 0.475, 0.345],
  [-1.05, -0.52, 0.25, 0.330, 0.360, 0.52, 0.50, 0.37],      // 6 firewall / windshield base
  [-0.40, -0.60, 0.28, 0.80, 0.93, 0.535, 0.53, 0.47],       // 7 windshield top / door front
  [0.44, -0.60, 0.28, 0.80, 0.97, 0.535, 0.53, 0.47], [0.52, -0.60, 0.28, 0.80, 0.97, 0.535, 0.53, 0.47],   // door post
  [1.20, -0.585, 0.30, 0.78, 0.945, 0.505, 0.495, 0.435], [1.28, -0.58, 0.30, 0.77, 0.915, 0.495, 0.485, 0.425],   // rear side window end, rear window top
  [1.95, -0.50, 0.29, 0.40, 0.43, 0.42, 0.40, 0.30],         // 12 rear window base
  [2.7, -0.42, 0.26, 0.37, 0.41, 0.345, 0.325, 0.25], [3.5, -0.33, 0.21, 0.33, 0.38, 0.27, 0.25, 0.20], [4.8, -0.16, 0.18, 0.30, 0.34, 0.14, 0.13, 0.10], [5.6, -0.04, 0.17, 0.27, 0.30, 0.05, 0.045, 0.035]];
const c172At = (() => {
  const seg = [[0, 6], [7, 11], [12, 16]].map(([a, b]) => { const s = C172_ST.slice(a, b + 1), z = s.map((r) => r[0]); return [z[0], z[z.length - 1], range(1, 7, 6).map((k) => pchip(z, s.map((r) => r[k])))]; });
  return (z) => {
    for (const [a, b, f] of seg) if (z >= a - 1e-6 && z <= b + 1e-6) return f.map((q) => q(z));
    const i = z < 0 ? 6 : 11, t = (z - C172_ST[i][0]) / (C172_ST[i + 1][0] - C172_ST[i][0]), bow = Math.sin(Math.PI * t);
    return range(1, 7, 6).map((k) => lerp(C172_ST[i][k], C172_ST[i + 1][k], t) + (k === 3 || k === 4 ? 0.035 * bow : k === 7 ? 0.02 * bow : 0));
  };
})();
const c172Row = (z, y) => {                                   // half width of the fuselage side at height y
  const r = cabinRing(z, c172At(z), 4).slice(8, 34);
  for (let k = 0; k < r.length - 1; k++) if (y >= r[k][1] && y <= r[k + 1][1]) return lerp(r[k][0], r[k + 1][0], (y - r[k][1]) / (r[k + 1][1] - r[k][1] || 1));
  return r[r.length - 1][0];
};
const C172_UV = (x, y, z) => [(z + 2.05) / 8.2, (y + 0.65) / 2.3];      // side projection, shared by fuselage and fin
const C172_WUV = (x, y, z) => (z < 3 ? [Math.abs(x) / 5.6, 1 - (z + 0.6) / 2.8] : [Math.abs(x) / 5.6, 0.27 - (z - 4.4) / 7]);   // plan projection: wing above, tailplane below

// draw(g, W, H, bump) on two canvases: colour and relief
function skinMat(W, H, draw, o = {}, bumpScale = 1.2) {
  const [c, g] = canvas(W, H); draw(g, W, H, false);
  const [b, h] = canvas(W >> 1, H >> 1); h.scale(0.5, 0.5); draw(h, W, H, true);
  return gloss({ map: canvasTex(c), bumpMap: canvasTex(b, false), bumpScale, ...o });
}
function c172Skin(o, low) {
  const S = scheme(o.livery);
  return memo(`c172|${S.mainCss}|${S.secondCss}|${low}`, () => {
    const draw = (g, W, H, bump) => {
      const X = (z) => ((z + 2.05) / 8.2) * W, Y = (y) => (1 - (y + 0.65) / 2.3) * H, px = W / 8.2;
      g.fillStyle = bump ? '#808080' : '#e9ebeb'; g.fillRect(0, 0, W, H);
      const shape = (top, bot, col) => {                       // area between two smooth curves [[z, y], ...]
        const T = pchip(top.map((p) => p[0]), top.map((p) => p[1])), B = pchip(bot.map((p) => p[0]), bot.map((p) => p[1]));
        const a = top[0][0], b = top[top.length - 1][0];
        g.fillStyle = col; g.beginPath();
        for (let k = 0; k <= 120; k++) { const z = lerp(a, b, k / 120); g.lineTo(X(z), Y(T(z))); }
        for (let k = 120; k >= 0; k--) { const z = lerp(a, b, k / 120); g.lineTo(X(z), Y(B(z))); }
        g.closePath(); g.fill();
      };
      if (!bump) {
        const gr = g.createLinearGradient(0, Y(-0.1), 0, Y(-0.65)); gr.addColorStop(0, 'rgba(70,72,74,0)'); gr.addColorStop(1, 'rgba(70,72,74,0.35)');
        g.fillStyle = gr; g.fillRect(0, 0, W, H);
        // sweep: full lower cowl, narrowing along the cabin, rising into the tail
        shape([[-2.05, -0.13], [-1.2, -0.06], [0.4, -0.07], [2.4, 0.0], [4.2, 0.17], [5.2, 0.47], [6.15, 0.98]], [[-2.05, -0.7], [-1.35, -0.62], [-0.4, -0.27], [1.2, -0.17], [3.2, -0.02], [4.6, 0.1], [6.15, 0.42]], S.mainCss);
        shape([[-2.05, -0.09], [-1.2, -0.015], [0.4, -0.02], [2.4, 0.045], [4.2, 0.215], [5.2, 0.55], [6.15, 1.1]], [[-2.05, -0.108], [-1.2, -0.035], [0.4, -0.04], [2.4, 0.025], [4.2, 0.195], [5.2, 0.5], [6.15, 1.03]], '#2a2e34');
        shape([[4.6, 1.75], [6.15, 1.75]], [[4.6, 1.28], [6.15, 1.42]], S.mainCss);
        streaks(g, W, H, low ? 60 : 260, 'x', 0.09);
      }
      const line = (pts, w = 0.006, a = 0.5) => { g.strokeStyle = bump ? '#000' : `rgba(40,44,48,${a})`; g.lineWidth = Math.max(1, w * px); g.beginPath(); pts.forEach(([z, y], k) => g[k ? 'lineTo' : 'moveTo'](X(z), Y(y))); g.stroke(); };
      if (low) { line([[-1.05, -0.6], [-1.05, 0.35]]); return; }
      // cowl: split line, firewall joint, oil door, fasteners
      line([[-1.94, 0.02], [-1.05, 0.10]]); line([[-1.05, -0.6], [-1.05, 0.36]], 0.009, 0.7);
      // door with rounded lower corners, baggage door on the same map (left side only on the aircraft, harmless on the right)
      line([[-0.4, 0.8], [-0.415, 0.1], [-0.36, -0.36], [-0.28, -0.44], [0.34, -0.44], [0.42, -0.36], [0.46, 0.0], [0.46, 0.8]], 0.009, 0.75);
      line([[1.0, 0.18], [1.0, -0.26], [1.04, -0.3], [1.44, -0.28], [1.47, -0.24], [1.47, 0.18], [1.0, 0.18]], 0.006, 0.55);
      for (const z of [0.5, 1.96, 2.55, 3.15, 3.8, 4.45]) line([[z, -0.65], [z, 0.45]], 0.004, 0.3);
      line([[1.95, 0.12], [4.8, 0.24]], 0.004, 0.28); line([[0.5, -0.33], [4.8, -0.07]], 0.004, 0.28);
      line([[4.3, 0.36], [5.75, 0.36]], 0.005, 0.4);
      // rivets
      g.fillStyle = bump ? '#d8d8d8' : 'rgba(60,64,68,0.34)';
      const rivets = (a, b, step) => { const n = Math.hypot(b[0] - a[0], b[1] - a[1]) / step; for (let k = 0; k <= n; k++) { g.beginPath(); g.arc(X(lerp(a[0], b[0], k / n)), Y(lerp(a[1], b[1], k / n)), 0.0042 * px, 0, 7); g.fill(); } };
      for (const z of [0.52, 1.94, 1.98, 2.53, 2.57, 3.13, 3.17, 3.78, 3.82, 4.43, 4.47]) rivets([z, -0.62], [z, 0.44], 0.035);
      for (const dy of [-0.018, 0.018]) { rivets([1.95, 0.12 + dy], [4.8, 0.24 + dy], 0.035); rivets([0.5, -0.33 + dy], [4.8, -0.07 + dy], 0.035); }
      for (const y of [0.62, 0.9, 1.18]) rivets([4.4 + (y - 0.3) * 0.8, y], [5.2 + (y - 0.3) * 0.62, y], 0.035);
      rivets([-1.07, -0.5], [-1.07, 0.32], 0.09); rivets([-1.88, 0.045], [-1.1, 0.125], 0.11);
      if (!bump) {
        g.fillStyle = '#7c8288'; g.beginPath(); g.roundRect(X(0.3), Y(0.17), 0.11 * px, 0.035 * px, 4); g.fill();                       // door handle
        g.fillStyle = '#2b2e32'; g.fillRect(X(0.31), Y(0.16), 0.09 * px, 0.006 * px);
        g.fillStyle = '#4a4e52'; g.beginPath(); g.arc(X(1.4), Y(-0.05), 0.012 * px, 0, 7); g.fill();
        g.font = `600 ${0.05 * px}px Helvetica, Arial, sans-serif`;
      }
    };
    return skinMat(low ? 1024 : 4096, low ? 256 : 1024, draw, {}, 1.0);
  });
}
function c172WingMat(o, low) {
  const S = scheme(o.livery);
  return memo(`c172w|${S.mainCss}|${low}`, () => {
    const draw = (g, W, H, bump) => {
      const X = (x) => (x / 5.6) * W, Y = (z) => ((z + 0.6) / 2.8) * H, YT = (z) => (0.73 + (z - 4.4) / 7) * H;
      g.fillStyle = bump ? '#808080' : '#e6e8e8'; g.fillRect(0, 0, W, H);
      const line = (pts, w = 2, a = 0.4, y = Y) => { g.strokeStyle = bump ? '#000' : `rgba(40,44,48,${a})`; g.lineWidth = w; g.beginPath(); pts.forEach(([x, z], k) => g[k ? 'lineTo' : 'moveTo'](X(x), y(z))); g.stroke(); };
      if (!bump) {
        g.fillStyle = S.mainCss; g.beginPath(); g.moveTo(X(5.02), 0); g.lineTo(X(5.6), 0); g.lineTo(X(5.6), 0.7 * H); g.lineTo(X(5.25), 0.7 * H); g.closePath(); g.fill();
        g.fillStyle = '#2a2e34'; g.beginPath(); g.moveTo(X(4.96), 0); g.lineTo(X(4.99), 0); g.lineTo(X(5.22), 0.7 * H); g.lineTo(X(5.19), 0.7 * H); g.closePath(); g.fill();
        streaks(g, W, H, low ? 40 : 240, 'y', 0.07, 11);
      }
      if (low) return;
      // pressed stiffening beads on flaps, ailerons and tailplane: the Cessna trade mark
      const bead = (x, a, b, y) => {
        const q = g.createLinearGradient(X(x) - 7, 0, X(x) + 7, 0);
        for (const [t, c] of bump ? [[0, '#808080'], [0.5, '#f0f0f0'], [1, '#808080']] : [[0, 'rgba(0,0,0,0)'], [0.3, 'rgba(255,255,255,0.35)'], [0.75, 'rgba(40,44,48,0.17)'], [1, 'rgba(0,0,0,0)']]) q.addColorStop(t, c);
        g.fillStyle = q; g.fillRect(X(x) - 7, y(a), 14, y(b) - y(a));
      };
      for (let x = 0.62; x < 2.58; x += 0.098) bead(x, 0.79, 1.13, Y);
      for (let x = 2.72; x < 5.08; x += 0.098) bead(x, lerp(0.8, 0.6, (x - 2.7) / 2.4), lerp(1.12, 0.78, (x - 2.7) / 2.4), Y);
      for (let x = 0.16; x < 1.66; x += 0.085) bead(x, 5.36, 5.68, YT);
      line([[0, -0.02], [5.35, 0.05]]); line([[0, 0.72], [2.6, 0.72], [5.1, 0.5]], 2, 0.5); line([[2.62, 0.7], [2.62, 1.2]], 3, 0.6); line([[5.1, 0.4], [5.1, 0.9]], 3, 0.6);
      for (const x of [0.62, 1.6, 2.6, 3.6, 4.5]) line([[x, -0.45], [x, 0.72]], 2, 0.3);
      line([[0, 5.3], [1.75, 5.3]], 3, 0.5, YT);
      g.fillStyle = bump ? '#c8c8c8' : 'rgba(60,64,68,0.3)';
      for (const z of [-0.05, 0.02, 0.7]) for (let x = 0.5; x < 5.3; x += 0.045) { g.beginPath(); g.arc(X(x), Y(z), 1.5, 0, 7); g.fill(); }
      for (const x of [0.6, 1.1, 1.6, 2.1, 2.6, 3.1, 3.6, 4.05, 4.5, 4.9]) for (let z = -0.4; z < 0.7; z += 0.045) { g.beginPath(); g.arc(X(x), Y(z), 1.5, 0, 7); g.fill(); }
      if (!bump) { g.fillStyle = '#c33'; g.beginPath(); g.arc(X(1.3), Y(0.12), 17, 0, 7); g.fill(); g.fillStyle = '#ddd'; g.beginPath(); g.arc(X(1.3), Y(0.12), 11, 0, 7); g.fill(); }
      line([[2.0, 0.24], [2.18, 0.24], [2.18, 0.4], [2.0, 0.4], [2.0, 0.24]], 2, 0.35);
    };
    return skinMat(low ? 512 : 2048, low ? 256 : 1024, draw, {}, 1.0);
  });
}
// Registration, laid on the fuselage side. z0..z1, base height at both ends, height h.
function regDecal(o, css, z0, z1, y0, y1, h, side) {
  const mat = memo(`reg|${o.reg}|${css}`, () => {
    const [c, g] = canvas(1024, 256);
    g.font = 'bold 236px "Barlow Condensed", Helvetica, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = css; g.fillText(o.reg, 512, 138, 1000);
    return new THREE.MeshStandardMaterial({ map: canvasTex(c), transparent: true, roughness: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  });
  const rows = (s) => range(0, 1, 6).map((v) => range(0, 1, 14).map((u) => { const z = lerp(z0, z1, s > 0 ? 1 - u : u), y = lerp(y0, y1, (z - z0) / (z1 - z0)) + v * h; return V(s * (side(z, y) + 0.004), y, z); }));
  const m = new THREE.Mesh(merge([1, -1].map((s) => tint(sheet(rows(s), V(s * 50, 0, z0))))), mat);
  m.receiveShadow = true; m.renderOrder = 1;
  return m;
}

// blurred propeller disc
const propBlurTex = () => memo('propBlur', () => {
    const [c, g] = canvas(512, 512), im = g.createImageData(512, 512);
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) {
    const dx = (x - 255.5) / 255.5, dy = (y - 255.5) / 255.5, r = Math.hypot(dx, dy), k = (y * 512 + x) * 4;
    const lobe = 0.62 + 0.38 * Math.abs(Math.cos(Math.atan2(dy, dx))) ** 3, tip = smooth((r - 0.84) / 0.04) * smooth((0.95 - r) / 0.03);
    im.data[k] = lerp(58, 150, tip); im.data[k + 1] = lerp(58, 132, tip); im.data[k + 2] = lerp(61, 70, tip);
    im.data[k + 3] = 255 * lobe * (r < 0.13 ? 0 : 1) * smooth((1 - r) / 0.03) * lerp(lerp(0.42, 0.2, r), 0.15, tip);
  }
  g.putImageData(im, 0, 0);
  return canvasTex(c);
});

function buildC172(ctx, o) {
  const low = ctx.low, S = scheme(o.livery), K = low ? 5 : 14, SEG = low ? 10 : 28;
  ctx.mat.skin = c172Skin(o, low); ctx.mat.wing = c172WingMat(o, low);
  if (low) ctx.mat.glass = MAT.dark;

  // ---- fuselage
  const sub = low ? 1 : 3;
  const zs = low ? C172_ST.map((s) => s[0]) : [-1.95, -1.947, -1.942, -1.93, -1.915, -1.89, -1.86, -1.8, -1.72, -1.6, -1.5, -1.4, -1.28, -1.16, -1.05, -1.05, -0.95, -0.85, -0.75, -0.65, -0.55, -0.47, -0.4, -0.25, 0, 0.22, 0.44, 0.52, 0.7, 0.95, 1.2, 1.28,
    1.4, 1.55, 1.7, 1.85, 1.95, 1.95, 2.2, 2.45, 2.7, 3.1, 3.5, 3.9, 4.35, 4.8, 5.2, 5.6];
  const rings = zs.map((z) => cabinRing(z, c172At(z), sub));
  const side = (j) => { const r = Math.floor(j / sub); return r === 5 || r === 6 || r === 15 || r === 16; };
  const isGlass = (i, j) => {
    const z = (zs[i] + zs[Math.min(i + 1, zs.length - 1)]) / 2, r = Math.floor(j / sub);
    return (z > -1.05 && z < -0.4 && r >= 5 && r <= 16) || (((z > -0.4 && z < 0.44) || (z > 0.52 && z < 1.2)) && side(j)) || (z > 1.28 && z < 1.95 && r >= 7 && r <= 14);
  };
  ctx.add('skin', planar(skin(rings, { capStart: true, capEnd: true, cell: (i, j) => !isGlass(i, j) }), C172_UV));
  ctx.add('glass', skin(rings, { cell: isGlass }));
  if (!low) {
    // window frames, following the skin. Hidden in cockpit view: they are closer than the camera's near plane there
    const at = (z, role) => V(...cabinRing(z, c172At(z), sub)[role * sub]);
    const rim = (list, r = 0.0135, c = WHITE) => { for (let k = 0; k < list.length - 1; k++) ctx.both('frame', tube(list[k], list[k + 1], r, r, 8), c); };
    rim(range(-0.4, 0.44, 4).map((z) => at(z, 5))); rim(range(-0.4, 0.44, 4).map((z) => at(z, 7))); rim(range(0.52, 1.2, 4).map((z) => at(z, 5))); rim(range(0.52, 1.2, 4).map((z) => at(z, 7)));
    for (const z of [0.44, 0.52, 1.2]) rim([5, 6, 7].map((r) => at(z, r)));
    rim(range(-1.05, -0.4, 6).map((z) => at(z, 5)));
    rim([5, 6, 7, 8, 9, 10, 11].map((r) => at(-1.045, r)), 0.009, C('#33373a')); rim([7, 8, 9, 10, 11].map((r) => at(-0.4, r)));
    rim([7, 8, 9, 10, 11].map((r) => at(1.28, r))); rim([7, 8, 9, 10, 11].map((r) => at(1.95, r))); rim(range(1.28, 1.95, 4).map((z) => at(z, 7)));
    const A = [0, 0.33, 0.66, 1].map((t) => at(lerp(-0.86, -0.4, t), 5).lerp(at(lerp(-0.86, -0.4, t), 7), smooth(t)));      // door front post
    for (let k = 0; k < 3; k++) ctx.both('frame', tube(A[k], A[k + 1], 0.017, 0.017, 12), WHITE);
  }
  // cowl: air inlets with lips, landing-gear strut hole, exhaust, spinner, cooling exit
  // cooling inlets: rounded-rectangle ducts beside the spinner, dark inside, lip in body colour
  const sqr = (cx, cy, w, h, z, n = 32) => range(0, 1, n).slice(0, -1).map((t) => { const a = t * Math.PI * 2, p = (k) => Math.sign(k) * Math.abs(k) ** 0.5, x = cx + w * p(Math.cos(a)), q = clamp((Math.abs(x) - 0.17) / 0.15); return [x, cy + h * p(Math.sin(a)), z + 0.018 * q * q]; });
  for (const s of [1, -1]) {
    const cx = s * 0.215, cy = 0.022;
    if (low) { ctx.add('matte', ball(1, cx, cy, -1.945, 0.095, 0.05, 0.02, 8), BLACK); continue; }
    ctx.add('paint', skin([[0.114, 0.072, -1.938], [0.111, 0.069, -1.967], [0.105, 0.063, -1.977], [0.097, 0.055, -1.977], [0.092, 0.050, -1.969], [0.091, 0.049, -1.963]].map(([w, h, z]) => sqr(cx, cy, w, h, z))), WHITE);
    ctx.add('matte', skin([-1.966, -1.95].map((z) => sqr(cx, cy, 0.094, 0.053, z)), { capStart: true }), BLACK);
  }
  if (!low) {
    ctx.add('matte', skin([-1.9535, -1.945].map((z) => sqr(0, -0.128, 0.085, 0.026, z)), { capStart: true }), BLACK);   // carburettor air filter
    ctx.add('matte', box(0.5, 0.01, 0.1, 0, -0.528, -1.0), BLACK);
    ctx.add('paint', tube(V(0.16, 0.302, -1.36), V(0.24, 0.29, -1.36), 0.012, 0.012, 8), S.main);
  }
  ctx.add('metal', lathe([[-0.25, 0.004], [-0.243, 0.03], [-0.22, 0.06], [-0.18, 0.092], [-0.13, 0.116], [-0.07, 0.134], [-0.01, 0.141], [0.03, 0.141], [0.03, 0.05]], V(0, 0, -1.95), 'z', SEG), LIP);
  ctx.add('gear', pipe([V(0.2, -0.40, -1.5), V(0.2, -0.56, -1.42), V(0.205, -0.63, -1.30)], 0.027, low ? 6 : 14, C('#5b4f46')));
  ctx.add('matte', ball(0.024, 0.205, -0.632, -1.296, 1, 1, 0.3, 8), BLACK);
  ctx.add('gear', tube(V(0, -0.14, 4.8), V(0, -0.2, 4.8), 0.012, 0.012, 6), METAL);

  // ---- wing
  const CAM = 0.02, put = (g) => planar(g, C172_WUV);
  const WG = (x) => { const t = clamp((x - 2.6) / 2.75); return { O: [x, 0.87 + 0.0302 * x, lerp(-0.45, -0.33, t)], c: lerp(1.63, 1.12, t), tc: 0.12 }; };
  const TH = { inflate: 0.88, K: low ? 4 : 8 };              // control surfaces: slightly thinner than the fixed part
  const wr = (x, f0, f1, extra) => foil(WG(x), UP, f0, f1, { camber: CAM, K, ...extra });
  const tipW = WG(5.35);
  const tipRing = (x, cs, tc, dy = 0) => foil({ O: [x, WG(x).O[1] + dy, tipW.O[2] + ((1 - cs) * 0.42) * tipW.c], c: tipW.c * cs, tc }, UP, 0, 1, { camber: CAM, K });
  const boxSt = [[0.45, 0.72], [1.5, 0.72], [2.6, 0.72], [2.601, 1], [2.65, 1], [2.651, 0.74], [3.9, 0.74], [5.1, 0.74], [5.101, 1], [5.35, 1]];
  const wingRings = [...boxSt.map(([x, f]) => wr(x, 0, f)), tipRing(5.40, 0.985, 0.108, -0.002), tipRing(5.45, 0.94, 0.085, -0.006), tipRing(5.48, 0.88, 0.055, -0.012), tipRing(5.5, 0.78, 0.015, -0.02)];
  ctx.both('wing', put(skin(wingRings, { capStart: true, capEnd: true })));
  ctx.both('paint', tube(V(0.5, -0.47, -0.02), V(2.5, 0.87, 0.0), 0.058, 0.05, low ? 6 : 18, { ref: AZ, ru: 1, rv: 0.36 }), WHITE);   // wing strut
  if (!low) {
    ctx.both('paint', ball(1, 2.47, 0.875, 0.0, 0.13, 0.05, 0.1, 16), WHITE); ctx.both('paint', ball(1, 0.53, -0.45, -0.02, 0.05, 0.08, 0.09, 16), WHITE);
    ctx.both('metal', tube(V(1.3, 1.005, 0.12), V(1.3, 1.018, 0.12), 0.045, 0.042, 16), LIP);                                    // fuel caps
    ctx.add('dark', mirrorX(skin([2.62, 3.08].map((x) => foil({ ...WG(x), O: [x, WG(x).O[1], WG(x).O[2] - 0.004] }, UP, 0, 0.045, { camber: CAM, K: 8, inflate: 1.05 })), { capStart: true, capEnd: true })));                // landing light window
    for (const x of [0.9, 2.3]) ctx.both('gear', box(0.02, 0.05, 0.16, x, WG(x).O[1] - 0.03, 0.76), WHITE);                     // flap tracks
    for (const x of [2.95, 3.85, 4.85]) ctx.both('gear', box(0.018, 0.03, 0.09, x, WG(x).O[1] - 0.02, WG(x).O[2] + 0.74 * WG(x).c), METAL);
    ctx.add('gear', pipe([V(-3.6, 0.93, 0.0), V(-3.6, 0.86, 0.0), V(-3.6, 0.85, -0.14)], 0.007, 8, METAL));                        // pitot tube
    ctx.add('gear', tube(V(-0.85, 0.82, -0.02), V(-0.85, 0.76, 0.03), 0.008, 0.008, 8), METAL);                                   // fuel vent
    for (const s of [1, -1]) ctx.add('gear', pipe([V(s * 0.14, 0.97, 0.75), V(s * 0.2, 1.24, 0.98), V(s * 0.23, 1.30, 1.22)], 0.005, 6, WHITE));   // VHF whips
    ctx.add('paint', prism([[-0.012, 0.93, 1.02], [-0.012, 1.03, 1.12], [-0.012, 1.03, 1.2], [-0.012, 0.93, 1.24]], [0.024, 0, 0]), WHITE);
    ctx.both('gear', tube(V(0, 1.38, 5.25), V(0.42, 1.42, 5.6), 0.005, 0.004, 6), WHITE);                                         // VOR antenna
    ctx.both('gear', box(0.1, 0.016, 0.1, 0.555, -0.50, -0.38), DARK); ctx.both('gear', tube(V(0.5, -0.42, -0.38), V(0.58, -0.5, -0.38), 0.009, 0.009, 6), METAL);   // step
    for (const x of [4.2, 4.7, 5.0]) ctx.both('matte', tube(V(x, WG(x).O[1], WG(x).O[2] + WG(x).c), V(x, WG(x).O[1], WG(x).O[2] + WG(x).c + 0.1), 0.0025, 0.0012, 4), DARK);   // static wicks
  }
  const fl = [0.56, 2.59], al = [2.66, 5.09];
  const flap = ctx.pair('wing', [[put(skin(fl.map((x) => wr(x, 0.72, 1, TH)), { capStart: true, capEnd: true }))]], foilPt(WG(0.56), 0.72, CAM), foilPt(WG(2.59), 0.72, CAM));
  const ail = ctx.pair('wing', [[put(skin(al.map((x) => wr(x, 0.74, 1, TH)), { capStart: true, capEnd: true }))]], foilPt(WG(2.66), 0.74, CAM), foilPt(WG(5.09), 0.74, CAM));

  // ---- tail. Elevator hinge line is straight at z = 5.30 so both halves are one mesh.
  const HS = (x) => { const zle = 4.5 + 0.22 * x, c = lerp(1.25, 0.8, x / 1.72); return { O: [x, 0.3, zle], c, tc: 0.09 }; };
  const hf = (x) => (5.3 - HS(x).O[2]) / HS(x).c;
  const squash = (ring, k, y) => ring.map((p) => [p[0], y + (p[1] - y) * k, p[2]]);
  ctx.both('wing', put(skin([foil(HS(0), UP, 0, hf(0), { K }), foil(HS(1.66), UP, 0, hf(1.66), { K }), squash(foil(HS(1.70), UP, 0, hf(1.7), { K }), 0.7, 0.3), squash(foil(HS(1.72), UP, 0, hf(1.72), { K }), 0.2, 0.3)], { capEnd: true })));
  const elevG = put(skin([0.1, 1.71].map((x) => foil(HS(x), UP, hf(x), 1, TH)), { capStart: true, capEnd: true }));
  const elev = ctx.part('wing', [[elevG], [mirrorX(elevG)]], V(0, 0.3, 5.3), null, AX);
  const FN = (y) => { const t = (y - 0.3) / 1.3; return { O: [0, y, lerp(4.25, 5.3, t)], c: lerp(1.45, 0.78, t), tc: 0.08 }; };
  const finR = (y, f0, f1, e, k = 1) => foil(FN(Math.min(y, 1.6)), RIGHT, f0, f1, e).map((p) => [p[0] * k, y, p[2]]);
  ctx.add('skin', planar(skin([[0.25, 1], [0.9, 1], [1.56, 1], [1.6, 0.8], [1.62, 0.3]].map(([y, k]) => finR(y, 0, 0.64, { K }, k)), { capEnd: true }), C172_UV));
  const rudHinge = (y) => V(0, y, FN(y).O[2] + 0.64 * FN(y).c);
  const rud = ctx.part('skin', [[planar(skin([[0.36, 1], [1.56, 1], [1.6, 0.8], [1.62, 0.3]].map(([y, k]) => finR(y, 0.64, 1, TH, k)), { capStart: true, capEnd: true }), C172_UV)]],
    rudHinge(0.36), null, rudHinge(1.6).sub(rudHinge(0.36)).normalize());
  // dorsal fin: thin, blended into the fin root
  ctx.add('skin', planar(skin(range(0, 1, low ? 2 : 6).map((t) => { const z = lerp(2.75, 4.62, t), h = 0.30 * t * t + 0.03, w = lerp(0.012, 0.04, t); return [[w, 0.3, z], [w * 0.8, 0.36 + h * 0.6, z], [0, 0.38 + h, z], [-w * 0.8, 0.36 + h * 0.6, z], [-w, 0.3, z]]; }), { capEnd: true }), C172_UV));

  // ---- landing gear (wheel bottoms exactly at the physics gear points)
  const legs = [], wheels = [];
  // wheel fairing: a teardrop, open at the bottom where the tyre comes out
  const pant = (c, L, w, h, fwd) => skin(range(0, 1, low ? 5 : 16).map((t) => {
    const k = Math.sin(Math.PI * t ** 0.62) ** 0.62, z = c.z - fwd + L * t, r = [], n = low ? 8 : 20;
    for (let j = 0; j < n; j++) { const a = (j / n) * Math.PI * 2, y = Math.sin(a); r.push([c.x + w * Math.max(k, 0.02) * Math.cos(a), c.y + 0.03 + 0.05 * t + (y > 0 ? h : h * 0.62) * Math.max(k, 0.02) * y, z]); }
    return r;
  }), { capStart: true, capEnd: true, color: (i, j) => (j > (low ? 4 : 10) ? S.main : WHITE) });
  for (const s of [1, -1]) {
    const top = V(s * 0.5, -0.5, 0.38), hub = V(s * 1.27, -0.98, 0.4);
    const leg = ctx.part('paint', [
      [tube(top, V(s * 1.19, -0.97, 0.4), 0.045, 0.032, low ? 6 : 16, { ref: AZ, ru: 1.5, rv: 0.5 }), WHITE],
      [ball(1, s * 0.52, -0.5, 0.38, 0.09, 0.05, 0.12, low ? 6 : 16), WHITE],
      [pant(hub, 0.92, 0.115, 0.205, 0.33)],
      [tube(V(s * 1.12, -0.98, 0.4), V(s * 1.2, -0.98, 0.4), 0.035, 0.035, 8), METAL]], top, null, AZ);
    legs.push(leg);
    wheels.push(ctx.part('matte', wheelGeo(0.2, 0.15, hub, SEG, low), hub, leg, AX));
  }
  ctx.add('gear', tube(V(0, -0.40, -1.22), V(0, -0.8, -1.25), 0.036, 0.036, low ? 6 : 16), WHITE);
  const nosePivot = V(0, -0.8, -1.25), noseHub = V(0, -1.0, -1.25);
  const noseCar = ctx.part('paint', [
    [tube(V(0, -0.62, -1.236), V(0, -0.88, -1.25), 0.024, 0.024, low ? 6 : 14), CHROME],
    [pant(noseHub, 0.82, 0.105, 0.185, 0.29)],
    ...(low ? [] : [[tube(V(0, -0.66, -1.19), V(0, -0.78, -1.13), 0.012, 0.012, 8), METAL], [tube(V(0, -0.78, -1.13), V(0, -0.87, -1.2), 0.012, 0.012, 8), METAL], [tube(V(-0.05, -0.66, -1.2), V(0.05, -0.66, -1.2), 0.012, 0.012, 8), METAL]])], nosePivot, null, AY);
  wheels.push(ctx.part('matte', wheelGeo(0.18, 0.13, noseHub, SEG, low), noseHub, noseCar, AX));

  // ---- propeller: McCauley two-blade, twisted, tips striped
  const hubP = V(0, 0, -1.99), YEL = C('#d8b02a');
  const rs = low ? [0.1, 0.25, 0.5, 0.75, 0.93, 0.965] : [0.06, 0.12, 0.18, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.83, 0.83, 0.90, 0.90, 0.935, 0.955, 0.965];
  const chord = pchip([0.05, 0.12, 0.25, 0.5, 0.75, 0.9, 0.95, 0.967], [0.055, 0.075, 0.135, 0.16, 0.142, 0.115, 0.075, 0.02]), tk = pchip([0.05, 0.12, 0.25, 0.5, 0.97], [0.052, 0.05, 0.034, 0.021, 0.006]), tw = pchip([0.05, 0.2, 0.5, 0.75, 0.97], [58, 48, 30, 22, 17]);
  const N = low ? 6 : 16;
  const blade = skin(rs.map((r) => {
    const c = chord(r), t = tk(r), b = tw(r) * DEG, cb = Math.cos(b), sb = Math.sin(b), ring = [];
    for (let j = 0; j < N; j++) { const a = (j / N) * Math.PI * 2, u = (Math.cos(a) * c) / 2, v = (Math.sin(a) * t) / 2 * (0.75 + 0.25 * Math.cos(a)); ring.push([hubP.x + u * cb + v * sb, hubP.y + r, hubP.z - u * sb + v * cb]); }
    return ring;
  }), { capStart: true, capEnd: true, color: (i, j) => (!low && i >= 10 && i <= 11 ? YEL : j > 0 && j < N / 2 ? C('#17181a') : C('#5b5f64')) });
  const prop = ctx.part('gear', [[blade], [blade.clone().translate(0, 0, -hubP.z).rotateZ(Math.PI).translate(0, 0, hubP.z)]], hubP, null, AZ);

  // ---- registration, lights
  if (low) ctx.regMesh = regDecal(o, '#23272c', 2.35, 3.75, 0.075, 0.125, 0.17, c172Row);
  else ctx.root.add(regDecal(o, '#23272c', 2.35, 3.75, 0.075, 0.125, 0.17, c172Row));
  const lights = makeLights(ctx, [
    { k: 'beacon', p: V(0, 1.64, 5.72), c: 0xff2a1a, size: 0.55, r: 0.85, sc: [1, 1.2, 1] },
    { k: 'nav', p: V(-5.5, 1.03, -0.13), c: 0xff2a1a, size: 0.32, sc: [0.8, 0.8, 1.6] },
    { k: 'nav', p: V(5.5, 1.03, -0.13), c: 0x22ff55, size: 0.32, sc: [0.8, 0.8, 1.6] },
    { k: 'nav', p: V(0, 0.14, 5.64), c: 0xffffff, size: 0.3 },
    { k: 'strobe', p: V(-5.5, 1.03, -0.03), c: 0xffffff, size: 0.9 },
    { k: 'strobe', p: V(5.5, 1.03, -0.03), c: 0xffffff, size: 0.9 },
    { k: 'landing', p: V(-2.95, 0.957, -0.438), c: 0xfff3dc, size: 0.8, r: 1.5, sc: [1.2, 1, 0.45] },
    { k: 'taxi', p: V(-2.75, 0.951, -0.447), c: 0xfff3dc, size: 0.6, r: 1.5, sc: [1.2, 1, 0.45] },
  ], 0.028, { p: V(-2.9, 0.95, -0.6), dir: V(0.03, -0.07, -1).normalize(), intensity: 260, distance: 260, angle: 0.3 });
  if (low) return {};

  // ---- cabin: visible through the glass from outside, and all around the pilot in cockpit view
  const eye = V(...bodyToThree(AIRCRAFT.c172.eye)), cabin = c172Cabin(eye);
  ctx.root.add(cabin.group);
  const crew = (x, shirt) => {                                    // white shirt, headset, sunglasses; hands on the yoke side
    const at = (g, dx, dy, dz) => g.translate(x + dx, 0.53 + dy, -0.19 + dz), SKINC = C('#a87c5f'), HAIR = C('#231b16'), CUP = C('#23272b');
    const hair = new THREE.SphereGeometry(0.098, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.56).rotateX(0.5).scale(0.92, 1.08, 1.06);
    return [
      tint(ball(0.09, x, 0.525, -0.19, 0.88, 1.2, 1.02, 24), SKINC), tint(at(hair, 0, 0.012, 0.008), HAIR),
      tint(ball(0.036, x, 0.452, -0.222, 1.25, 0.95, 1.05, 18), SKINC), tint(ball(0.011, x, 0.512, -0.285, 0.9, 1.7, 1.2, 10), SKINC),              // jaw, nose
      ...[-1, 1].flatMap((h) => [
        tint(ball(0.026, x + h * 0.031, 0.536, -0.263, 1.12, 0.82, 0.6, 16), C('#0d0f11')), tint(tube(V(x + h * 0.05, 0.542, -0.265), V(x + h * 0.08, 0.542, -0.2), 0.0025, 0.0025, 6), CUP),
        tint(tube(V(x + h * 0.070, 0.522, -0.182), V(x + h * 0.106, 0.522, -0.182), 0.036, 0.029, 18), CUP),
        tint(ball(0.066, x + h * 0.135, 0.335, -0.12, 1.15, 0.85, 1.0, 18), shirt), tint(tube(V(x + h * 0.175, 0.33, -0.13), V(x + h * 0.19, 0.12, -0.24), 0.05, 0.042, 14), shirt),
        tint(tube(V(x + h * 0.19, 0.12, -0.24), V(x + h * 0.13, 0.13, -0.50), 0.040, 0.028, 14), SKINC), tint(ball(0.034, x + h * 0.13, 0.135, -0.53, 0.8, 1, 1.1, 12), SKINC)]),
      tint(new THREE.TorusGeometry(0.104, 0.0055, 8, 28, Math.PI).scale(0.93, 1.13, 1).translate(x, 0.532, -0.182), CUP),
      tint(pipe([V(x - 0.095, 0.51, -0.2), V(x - 0.085, 0.475, -0.26), V(x - 0.03, 0.47, -0.29)], 0.003, 6, CUP)), tint(ball(0.009, x - 0.025, 0.47, -0.292, 1.3, 1, 1, 8), CUP),
      tint(tube(V(x, 0.34, -0.15), V(x, 0.47, -0.185), 0.05, 0.043, 16), SKINC), tint(rbox(0.33, 0.42, 0.19, x, 0.185, -0.11, shirt, 0.085)),
    ];
  };
  const pilots = new THREE.Mesh(merge([...crew(-0.28, C('#d9dde1')), ...crew(0.28, C('#8fa3b8'))]), MAT.matte);
  ctx.root.add(pilots);

  const blurMat = new THREE.MeshBasicMaterial({ map: propBlurTex(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
  const blur = new THREE.Mesh(new THREE.CircleGeometry(0.97, 48), blurMat);
  blur.position.copy(hubP); blur.renderOrder = 3;
  ctx.root.add(blur);
  const fx = makeFx(ctx.root, V(0, 0.05, -1.5), 0.6);
  let clock = 0, cockpitView = false;

  return {
    update(s = {}, dt = 0) {
      const t = s.time ?? (clock += dt);
      turn(elev, -upAngle(clamp(s.elevator || 0, -1, 1), 28, 23));
      const a = clamp(s.aileron || 0, -1, 1);
      turn(ail[0], -upAngle(a, 20, 15)); turn(ail[1], -upAngle(-a, 20, 15));
      turn(rud, clamp(s.rudder || 0, -1, 1) * 17 * DEG);
      const f = clamp(s.flaps || 0);
      for (const fl of flap) { turn(fl, f * 30 * DEG); fl.position.copy(fl.userData.p0).add(V(0, -0.045 * f, 0.2 * f)); }
      const rpm = s.propRpm || 0;
      prop.rotation.z = -(s.propAngle || 0); prop.visible = rpm < 420;
      blur.visible = rpm > 250; blurMat.opacity = (0.3 + 0.7 * clamp((rpm - 250) / 500)) * (cockpitView ? 0.26 : 0.6); blurMat.color.setScalar(s.night ? 0.08 : 1);
      blur.rotation.z = -(s.propAngle || 0) * 0.13;
      const comp = s.gearComp || [];
      legs[0].rotation.z = clamp(comp[2] || 0, 0, 0.25) / 0.77; legs[1].rotation.z = -clamp(comp[1] || 0, 0, 0.25) / 0.77;
      noseCar.position.y = noseCar.userData.p0.y + clamp(comp[0] || 0, 0, 0.2); noseCar.rotation.y = -(s.steer || 0);
      for (const w of wheels) w.rotation.x = -(s.wheelRot || 0);
      lights(s.lights, t, s.night);
      cabin.light(s.night, s.lights?.cabin);
      fx(s.engines && s.engines[0], t);
    },
    setCockpitView(on) { cockpitView = !!on; pilots.visible = !on; ctx.glassMesh.visible = ctx.frameMesh.visible = !on; cabin.setView(!!on); },
  };
}

// ---------------------------------------------------------------------- Cessna cabin
function c172Cabin(eye) {
  // window openings (right side)
  const wins = [
    [V(-0.5, 0.34, -1.0), V(0.5, 0.34, -1.0), V(0.455, 0.84, -0.45), V(-0.455, 0.84, -0.45)],
    ...[1, -1].flatMap((s) => [[V(s * 0.53, 0.28, -0.86), V(s * 0.53, 0.28, 0.43), V(s * 0.47, 0.8, 0.43), V(s * 0.47, 0.8, -0.42)], [V(s * 0.525, 0.29, 0.53), V(s * 0.495, 0.3, 1.18), V(s * 0.435, 0.78, 1.18), V(s * 0.47, 0.8, 0.53)]]),
    [V(-0.36, 0.42, 1.92), V(0.36, 0.42, 1.92), V(0.4, 0.79, 1.3), V(-0.4, 0.79, 1.3)],
  ];
  const LINER = C('#c2beb4'), TRIM = C('#a7a398'), DASH = C('#474b4f'), PANEL = C('#43474b'), LEATHER = C('#6b655c'), LEATHER2 = C('#827b70'), CARPET = C('#3a3937'), SKIN = C('#96928a');
  const atlas = (g, e) => {                                   // 1024 x 1024: top half = instrument panel, below: compass, placards
    g.fillStyle = e ? '#000' : '#3d4145'; g.fillRect(0, 0, 1024, 1024);
    const screen = (x, y, w, h, mfd) => {
      if (!e) { g.fillStyle = '#17191b'; g.beginPath(); g.roundRect(x - 22, y - 16, w + 44, h + 34, 10); g.fill(); g.fillStyle = '#3c4045'; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(x - 11, y + 14 + k * (h - 20) / 5, 6, 0, 7); g.arc(x + w + 11, y + 14 + k * (h - 20) / 5, 6, 0, 7); g.fill(); } }
      g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
      if (mfd) {
        g.fillStyle = '#06110c'; g.fillRect(x, y, w, h); g.strokeStyle = '#d8dde0'; g.lineWidth = 2; g.beginPath(); g.arc(x + w * 0.62, y + h * 0.55, h * 0.36, 0, 7); g.stroke();
        g.strokeStyle = '#c840c8'; g.beginPath(); g.moveTo(x + w * 0.62, y + h * 0.9); g.lineTo(x + w * 0.62, y + h * 0.15); g.stroke();
        for (let k = 0; k < 6; k++) { g.fillStyle = k % 3 ? '#1fae4a' : '#c8ccd0'; g.fillRect(x + 10, y + 26 + k * 34, w * 0.2, 5); }
      } else {
        g.fillStyle = '#1f6fd0'; g.fillRect(x, y, w, h * 0.45); g.fillStyle = '#6b4a22'; g.fillRect(x, y + h * 0.45, w, h); g.fillStyle = '#fff'; g.fillRect(x, y + h * 0.45, w, 2);
        g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x + 30, y + 24, 44, h * 0.6); g.fillRect(x + w - 80, y + 24, 50, h * 0.6);
        g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x + w / 2, y + h * 0.82, h * 0.16, 0, 7); g.stroke();
      }
      g.fillStyle = '#000'; g.fillRect(x, y, w, 18); g.fillRect(x, y + h - 16, w, 16); g.fillStyle = '#25c05a'; g.fillRect(x + 8, y + 6, 60, 6); g.fillRect(x + w - 70, y + 6, 60, 6);
      g.restore();
    };
    screen(110, 60, 300, 232, false); screen(560, 60, 300, 232, true);
    if (!e) {
      g.strokeStyle = '#1a1c1e'; g.lineWidth = 3; g.strokeRect(445, 46, 84, 262); g.strokeRect(6, 6, 1012, 500);
      for (const [x, y] of [[487, 90], [487, 160], [487, 230]]) { g.fillStyle = '#0b0c0d'; g.beginPath(); g.arc(x, y, 30, 0, 7); g.fill(); g.strokeStyle = '#c9ccce'; g.lineWidth = 2; g.stroke(); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 14, y - 17); g.stroke(); }
      for (let k = 0; k < 11; k++) { g.fillStyle = '#0d0e0f'; g.fillRect(70 + k * 34, 372, 24, 40); g.fillStyle = k < 2 ? '#b02a20' : '#d9dcde'; g.fillRect(74 + k * 34, 378, 16, 14); }
      for (let k = 0; k < 16; k++) { g.fillStyle = '#0b0c0d'; g.beginPath(); g.arc(560 + (k % 8) * 48, 380 + (k >> 3) * 48, 13, 0, 7); g.fill(); g.strokeStyle = '#8c9094'; g.lineWidth = 2; g.stroke(); }
      g.fillStyle = '#1c1e20'; g.fillRect(900, 40, 104, 280); g.fillStyle = '#24272a'; for (let k = 0; k < 9; k++) g.fillRect(908, 52 + k * 30, 88, 14);
    }
    // compass card, 256 x 64 at (0, 640)
    g.fillStyle = e ? '#1a1206' : '#0a0b0c'; g.fillRect(0, 640, 512, 128);
    g.fillStyle = e ? '#6a4a1c' : '#e9ecee'; g.font = 'bold 54px "B612 Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
    ['6', '9', '12'].forEach((s, k) => g.fillText(s, 96 + k * 160, 692)); for (let k = 0; k < 33; k++) g.fillRect(6 + k * 16, 728, 4, k % 5 === 0 ? 34 : 20);
    if (!e) { g.fillStyle = '#e0483a'; g.fillRect(254, 640, 5, 128); }
  };
  return makeCabin('c172', eye, wins, atlas, { color: '#ffd8b4', at: V(0, 0.26, -0.8), night: 0.13, day: 0.05 }, (b) => {
    const add = (g, c) => b.trim.push(tint(g, c)), in0 = V(0, 0.2, -0.1);
    const both = (fn) => { fn(1); fn(-1); };
    const P = (p0, p1, w, d, c, o) => post(b, eye, p0, p1, w, d, c, { sealC: C('#aaa79e'), sw: 0.012, over: 0.02, ...o });

    // glareshield: x across, profile from the windshield base over the padded lip and under it
    const prof = [[-1.045, 0.352], [-0.99, 0.372], [-0.92, 0.392], [-0.86, 0.408], [-0.81, 0.4185], [-0.785, 0.421], [-0.772, 0.4185], [-0.765, 0.411], [-0.763, 0.40], [-0.768, 0.385], [-0.80, 0.37]];
    const xs = range(-0.5, 0.5, 40);
    add(sheet(prof.map(([z, y], i) => xs.map((x) => { const e = Math.max(0, (Math.abs(x) - 0.36) / 0.14); return V(x, y - 0.055 * e * e * (i > 1 ? 1 : 0.4), Math.max(z, z + (i < 3 ? 0.11 * (x / 0.5) ** 2 : 0)) - (i > 3 ? 0.03 * e * e : 0)); })), V(0, 0.7, -0.3)), DASH);
    // stitched seam along the lip
    for (let k = 0; k < 66; k++) { const x = lerp(-0.365, 0.365, k / 65), e = Math.max(0, (Math.abs(x) - 0.36) / 0.14); add(box(0.0075, 0.0022, 0.0022, x, 0.4205 - 0.055 * e * e, -0.806), C('#767a7e')); }

    // windshield frame: door posts, top rail, base; thin centre strip with the compass
    both((s) => {
      const A = V(s * 0.503, 0.315, -0.955), T = V(s * 0.462, 0.815, -0.44);
      P(A, T, 0.033, 0.03, TRIM);
      P(V(s * 0.515, 0.292, -0.93), V(s * 0.525, 0.285, 0.47), 0.042, 0.04, TRIM);                                // sill
      P(V(s * 0.462, 0.815, -0.44), V(s * 0.462, 0.815, 0.5), 0.045, 0.04, LINER);                                // door top
      P(V(s * 0.525, 0.27, 0.482), V(s * 0.462, 0.83, 0.482), 0.095, 0.045, TRIM);                                // door post
      P(V(s * 0.52, 0.285, 0.5), V(s * 0.488, 0.292, 1.24), 0.042, 0.04, TRIM); P(V(s * 0.462, 0.815, 0.5), V(s * 0.425, 0.792, 1.26), 0.045, 0.04, LINER);
      P(V(s * 0.49, 0.28, 1.23), V(s * 0.425, 0.8, 1.23), 0.1, 0.05, LINER);
    });
    P(V(-0.47, 0.835, -0.445), V(0.47, 0.835, -0.445), 0.06, 0.045, LINER);
    P(V(0, 0.36, -1.035), V(0, 0.700, -0.758), 0.013, 0.012, TRIM, { seal: false, both: true }); P(V(0, 0.700, -0.758), V(0, 0.85, -0.46), 0.013, 0.012, TRIM, { seal: false, both: true });
    // compass
    add(rbox(0.056, 0.047, 0.040, 0, 0.622, -0.738, C('#26282a'), 0.007), BLACK); add(rbox(0.038, 0.015, 0.040, 0, 0.651, -0.734, C('#26282a'), 0.006), BLACK);
    b.panel.push(tint(quad(V(-0.0215, 0.6105, -0.7172), V(0.0215, 0.6105, -0.7172), V(0.0215, 0.6340, -0.7172), V(-0.0215, 0.6340, -0.7172), 6, 2, eye, [0.02, 0.25, 0.48, 0.375])));
    // sun visors, folded up: the front edge just enters the picture
    both((s) => {
      add(rbox(0.31, 0.009, 0.19, s * 0.25, 0.775, -0.586, C('#8f8d86'), 0.004, -0.3)); add(tube(V(s * 0.075, 0.803, -0.495), V(s * 0.43, 0.803, -0.495), 0.006, 0.006, 10), C('#9a9c9e'));
      for (const x of [0.1, 0.4]) add(tube(V(s * x, 0.803, -0.495), V(s * x, 0.835, -0.45), 0.007, 0.007, 10), C('#9a9c9e'));
    });

    // headliner
    const zr = [-0.45, -0.25, 0, 0.25, 0.5, 0.75, 1.0, 1.27], hx = range(-0.46, 0.46, 16);
    add(sheet(zr.map((z) => hx.map((x) => V(x * lerp(1, 0.92, clamp(z / 1.27)), 0.872 - 0.055 * Math.abs(x / 0.46) ** 3 - 0.03 * clamp((z - 0.8) / 0.47), z))), in0), LINER);
    for (const z of [0.0, 0.5, 0.98]) P(V(-0.44, 0.842, z), V(0.44, 0.842, z), 0.02, 0.012, TRIM, { seal: false });
    add(rbox(0.13, 0.03, 0.2, 0, 0.862, -0.27, C('#7d7b75'), 0.012)); add(tube(V(0, 0.846, -0.3), V(0, 0.842, -0.3), 0.026, 0.024, 16), C('#e8e6de'));       // overhead light and speaker
    both((s) => { add(tube(V(s * 0.40, 0.815, -0.43), V(s * 0.40, 0.80, -0.405), 0.024, 0.026, 16), C('#d5d2ca')); add(tube(V(s * 0.40, 0.805, -0.41), V(s * 0.40, 0.797, -0.40), 0.018, 0.016, 16), DARK); });    // fresh-air outlets at the wing root

    // doors and side walls below the windows
    both((s) => {
      const w = (z) => s * (z < -0.5 ? 0.505 : z < 0.6 ? 0.52 : lerp(0.52, 0.466, (z - 0.6) / 0.7)), zz = [-1.02, -0.9, -0.7, -0.5, -0.3, -0.1, 0.1, 0.3, 0.45, 0.6, 0.85, 1.1, 1.3];
      add(sheet([0.30, 0.25, 0.17, 0.05, -0.1, -0.25, -0.4, -0.52].map((y, i) => zz.map((z) => V(w(z) * (1 - 0.05 * clamp((-y - 0.3) / 0.25)) - s * (i === 1 ? 0.004 : 0), y, z))), in0), SKIN);
      add(rbox(0.055, 0.035, 0.42, s * 0.488, 0.10, -0.06, LEATHER, 0.016)); add(rbox(0.02, 0.2, 0.55, s * 0.508, -0.2, -0.05, C('#5f5c56'), 0.01));                                  // arm rest, map pocket
      add(rbox(0.02, 0.05, 0.16, s * 0.503, 0.195, 0.2, C('#3b3d40'), 0.008)); add(rbox(0.018, 0.02, 0.12, s * 0.488, 0.20, 0.2, C('#b9bcbe'), 0.008));                                // door handle
      add(rbox(0.016, 0.03, 0.055, s * 0.498, 0.335, -0.02, C('#b9bcbe'), 0.006));                                                                                                // window latch
    });
    // rear: bulkhead round the rear window, baggage bay
    P(V(-0.42, 0.80, 1.29), V(0.42, 0.80, 1.29), 0.05, 0.04, LINER); P(V(-0.40, 0.41, 1.93), V(0.40, 0.41, 1.93), 0.05, 0.04, LINER);
    both((s) => { P(V(s * 0.41, 0.80, 1.29), V(s * 0.37, 0.41, 1.94), 0.05, 0.04, LINER); add(sheet([[1.25, 0.8, 0.41], [1.6, 0.6, 0.38], [1.95, 0.4, 0.35]].map(([z, y, x]) => range(0, 1, 5).map((t) => V(s * lerp(x, 0.50 - 0.14 * (z - 1.25), t ** 0.5), lerp(y, -0.35, t), z))), in0), LINER); });
    add(quad(V(-0.352, 0.405, 1.93), V(0.352, 0.405, 1.93), V(0.40, -0.4, 1.9), V(-0.40, -0.4, 1.9), 8, 6, in0), LINER);
    add(quad(V(-0.51, -0.50, -1.03), V(0.51, -0.50, -1.03), V(0.45, -0.42, 1.93), V(-0.45, -0.42, 1.93), 10, 20, V(0, 5, 0)), CARPET);

    // instrument panel, yokes, controls
    b.panel.push(tint(quad(V(-0.485, 0.372, -0.811), V(0.485, 0.372, -0.811), V(0.485, -0.06, -0.79), V(-0.485, -0.06, -0.79), 16, 8, eye, [0, 1, 1, 0.5])));
    add(quad(V(-0.49, -0.06, -0.79), V(0.49, -0.06, -0.79), V(0.49, -0.5, -1.0), V(-0.49, -0.5, -1.0), 8, 6, in0), PANEL);
    both((s) => {
      const x = s * 0.28;
      add(tube(V(x, 0.08, -0.80), V(x, 0.08, -0.62), 0.013, 0.013, 14), C('#c5c8ca')); add(rbox(0.09, 0.06, 0.045, x, 0.08, -0.60, C('#1a1c1e'), 0.018));
      both((h) => { add(pipe([V(x, 0.075, -0.60), V(x + h * 0.10, 0.07, -0.60), V(x + h * 0.135, 0.10, -0.60), V(x + h * 0.14, 0.19, -0.585)], 0.013, 12, C('#1a1c1e'))); });
      both((h) => add(rbox(0.07, 0.1, 0.015, x + h * 0.07, -0.36, -0.90, C('#4a4d50'), 0.006, -0.35)));                                              // pedals
    });
    add(rbox(0.2, 0.42, 0.10, 0, -0.27, -0.80, PANEL, 0.02));
    for (const [x, c, l] of [[-0.05, '#111214', 0.07], [0.05, '#a3261c', 0.045]]) { add(tube(V(x, 0.02, -0.79), V(x, 0.02, -0.79 + l + 0.03), 0.006, 0.006, 10), C('#c5c8ca')); add(ball(0.021, x, 0.02, -0.79 + l + 0.035, 1, 1, 0.7, 16), C(c)); }
    add(tube(V(-0.0, -0.17, -0.755), V(-0.0, -0.17, -0.72), 0.075, 0.075, 24), C('#17181a'));                                                         // trim wheel

    // seats
    const seat = (x, head) => {
      add(rbox(0.43, 0.13, 0.46, x, -0.15, -0.22, LEATHER, 0.05)); add(rbox(0.30, 0.03, 0.36, x, -0.085, -0.23, LEATHER2, 0.015)); add(rbox(0.34, 0.2, 0.4, x, -0.33, -0.2, C('#3b3a38'), 0.02));
      add(rbox(0.43, 0.56, 0.115, x, 0.12, 0.07, LEATHER, 0.05, 0.17)); add(rbox(0.29, 0.46, 0.03, x, 0.125, 0.012, LEATHER2, 0.015, 0.17));
      if (head) { add(rbox(0.25, 0.15, 0.08, x, 0.485, 0.135, LEATHER, 0.035, 0.12)); both((h) => add(tube(V(x + h * 0.06, 0.38, 0.12), V(x + h * 0.06, 0.45, 0.13), 0.006, 0.006, 8), C('#c5c8ca'))); }
    };
    seat(0.265, true); seat(-0.265, false);
    add(rbox(0.88, 0.14, 0.46, 0, -0.14, 0.86, LEATHER, 0.05)); add(rbox(0.86, 0.52, 0.12, 0, 0.13, 1.16, LEATHER, 0.05, 0.2));
    both((s) => { add(rbox(0.32, 0.03, 0.36, s * 0.21, -0.07, 0.85, LEATHER2, 0.012)); add(rbox(0.32, 0.4, 0.03, s * 0.21, 0.135, 1.095, LEATHER2, 0.012, 0.2)); });
    both((s) => { add(pipe([V(s * 0.455, 0.76, 0.40), V(s * 0.46, 0.35, 0.36), V(s * 0.44, -0.08, 0.05)], 0.014, 8, C('#22252a'))); add(rbox(0.05, 0.06, 0.02, s * 0.458, 0.755, 0.40, C('#1c1e20'), 0.008)); });   // shoulder belts
    // glass: windshield and side panes, only a trace of reflection
    wins.slice(0, 5).forEach((w) => b.glass.push(paneOf(w, eye, 1.12)));
  });
}

// ---------------------------------------------------------------------- Airbus flight deck
// Authored in (x, F, Y): F = metres ahead of the pilot's eye, Y = metres above it.
function a320Cabin(eye) {
  const W = (x, F, Y) => V(x, eye.y + Y, eye.z - F);
  // windshield, sliding window, rear window (right side): bottom inner/front, bottom outer/rear, top outer/rear, top inner/front
  const PANES = (s) => [
    [W(s * 0.045, 1.22, -0.30), W(s * 0.99, 0.83, -0.275), W(s * 0.86, 0.60, 0.26), W(s * 0.045, 0.83, 0.285)],
    [W(s * 1.06, 0.74, -0.27), W(s * 1.33, -0.02, -0.235), W(s * 1.17, -0.06, 0.29), W(s * 0.92, 0.53, 0.265)],
    [W(s * 1.36, -0.13, -0.23), W(s * 1.42, -0.62, -0.11), W(s * 1.29, -0.60, 0.20), W(s * 1.19, -0.17, 0.285)],
  ];
  const wins = [...PANES(-1), ...PANES(1)];
  const TRIM = C('#87929a'), LINER = C('#a9b0b4'), WALL = C('#76818a'), SHIELD = C('#4b525a'), PANEL = C('#5f6c76'), CONSOLE = C('#55606a'), SEAT = C('#3a4654'), WOOL = C('#8a857c'), CARPET = C('#2b2f33'), KNOB = C('#15171a');
  const atlas = (g, e) => {                                   // overhead (0..512 x 0..1024), main panel (512.. x 0..512), pedestal (512..768 x 512..), door (768.. x 512..)
    const r = rng(5);
    g.fillStyle = e ? '#000' : '#5f6c76'; g.fillRect(0, 0, 1024, 1024);
    const pb = (x, y, w, h, on) => {                         // Airbus push button with two legend halves
      if (!e) { g.fillStyle = '#101214'; g.fillRect(x - 2, y - 2, w + 4, h + 4); g.fillStyle = '#23272b'; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(230,235,238,.55)'; g.fillRect(x + w * 0.1, y - 7, w * 0.8, 2); }
      if (on) { g.fillStyle = on; g.fillRect(x + w * 0.18, y + h * 0.58, w * 0.64, h * 0.2); }
    };
    const knob = (x, y, q) => { if (e) return; g.fillStyle = '#0e1012'; g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); g.fillStyle = '#2d3237'; g.beginPath(); g.arc(x, y, q * 0.72, 0, 7); g.fill(); g.fillStyle = '#e4e8ea'; g.fillRect(x - 1, y - q, 2, q * 0.7); };
    for (let j = 0; j < 7; j++) {
      const y0 = 8 + j * 145;
      for (let i = 0; i < 3; i++) {
        const x0 = 8 + i * 168, w = i === 1 ? 160 : 160;
        if (!e) { g.strokeStyle = '#2a3036'; g.lineWidth = 3; g.strokeRect(x0, y0, w, 137); g.fillStyle = '#d8dde0'; for (const [a, b2] of [[8, 8], [w - 8, 8], [8, 129], [w - 8, 129]]) { g.beginPath(); g.arc(x0 + a, y0 + b2, 2.5, 0, 7); g.fill(); } g.fillStyle = 'rgba(230,235,238,.7)'; g.fillRect(x0 + w / 2 - 22, y0 + 7, 44, 3); }
        for (let b2 = 0; b2 < 2; b2++) for (let a = 0; a < 4; a++) { const q = r(); if (q < 0.2) knob(x0 + 26 + a * 36, y0 + 46 + b2 * 54, 13); else if (q < 0.86) pb(x0 + 14 + a * 36, y0 + 34 + b2 * 54, 25, 23, q > 0.7 ? '#2fae57' : q > 0.64 ? '#c9d2d6' : ''); }
      }
    }
    // main panel: captain PFD/ND, ECAM, FO ND/PFD
    const X = 512;
    if (!e) { g.strokeStyle = '#333c44'; g.lineWidth = 3; for (const x of [214, 298]) { g.beginPath(); g.moveTo(X + x, 0); g.lineTo(X + x, 512); g.stroke(); } }
    const du = (x, y, s, kind) => {
      if (!e) { g.fillStyle = '#15181b'; g.beginPath(); g.roundRect(X + x - 7, y - 9, s + 14, s + 18, 6); g.fill(); }
      g.fillStyle = '#020304'; g.fillRect(X + x, y, s, s);
      if (kind === 'pfd') { g.fillStyle = '#2f8fd8'; g.fillRect(X + x + s * 0.22, y + s * 0.18, s * 0.5, s * 0.3); g.fillStyle = '#7a4a1e'; g.fillRect(X + x + s * 0.22, y + s * 0.48, s * 0.5, s * 0.28); g.fillStyle = '#3d444b'; g.fillRect(X + x + s * 0.05, y + s * 0.18, s * 0.11, s * 0.58); g.fillRect(X + x + s * 0.8, y + s * 0.18, s * 0.11, s * 0.58); }
      if (kind === 'nd') { g.strokeStyle = '#dfe5e8'; g.lineWidth = 1.5; g.beginPath(); g.arc(X + x + s / 2, y + s * 0.55, s * 0.36, 0, 7); g.stroke(); g.strokeStyle = '#2fd45a'; g.beginPath(); g.moveTo(X + x + s / 2, y + s * 0.55); g.lineTo(X + x + s / 2, y + s * 0.18); g.stroke(); }
      if (kind === 'ew') { g.strokeStyle = '#dfe5e8'; g.lineWidth = 1.5; for (const [a, b2] of [[0.25, 0.25], [0.6, 0.25], [0.25, 0.55], [0.6, 0.55]]) { g.beginPath(); g.arc(X + x + s * a, y + s * b2, s * 0.11, 2.6, 6.4); g.stroke(); } g.fillStyle = '#2fd45a'; for (let k = 0; k < 4; k++) g.fillRect(X + x + s * 0.08, y + s * (0.76 + k * 0.05), s * (0.3 + 0.1 * (k % 2)), 2); }
    };
    du(14, 60, 88, 'pfd'); du(118, 60, 88, 'nd'); du(212, 40, 88, 'ew'); du(212, 160, 88, 'ew'); du(308, 60, 88, 'nd'); du(410, 60, 88, 'pfd');
    for (const x of [30, 60, 430, 460]) knob(X + x, 200, 9);
    for (let k = 0; k < 6; k++) pb(X + 214 + (k % 3) * 28, 290 + (k > 2 ? 40 : 0), 20, 18, k === 1 ? '#2fae57' : '');
    // pedestal
    if (!e) { g.fillStyle = '#5a6670'; g.fillRect(512, 512, 256, 512); g.strokeStyle = '#2a3036'; g.lineWidth = 3; for (const y of [512, 640, 800, 900]) g.strokeRect(516, y + 4, 248, 120); }
    for (const x of [524, 664]) { if (!e) { g.fillStyle = '#17191c'; g.fillRect(x, 520, 80, 112); } g.fillStyle = '#04120a'; g.fillRect(x + 12, 526, 56, 36); g.fillStyle = '#2fd45a'; for (let k = 0; k < 4; k++) g.fillRect(x + 16, 531 + k * 8, 20 + 26 * r(), 2); if (!e) { g.fillStyle = '#4b5158'; for (let k = 0; k < 30; k++) g.fillRect(x + 6 + (k % 6) * 12, 570 + Math.floor(k / 6) * 12, 8, 8); } }
    for (let k = 0; k < 12; k++) knob(536 + (k % 6) * 42, 830 + (k > 5 ? 44 : 0), 11);
    for (let k = 0; k < 10; k++) pb(530 + (k % 5) * 46, 920 + (k > 4 ? 44 : 0), 26, 20, k === 3 ? '#c9d2d6' : '');
    // flight-deck door
    if (!e) { g.fillStyle = '#737d84'; g.fillRect(768, 512, 256, 512); g.strokeStyle = '#3c444b'; g.lineWidth = 5; g.strokeRect(782, 520, 228, 500); g.fillStyle = '#5f6970'; g.fillRect(800, 900, 192, 100); g.fillStyle = '#c9ccce'; g.fillRect(968, 760, 26, 10); g.fillStyle = '#15181b'; g.beginPath(); g.arc(896, 640, 7, 0, 7); g.fill(); }
  };
  return makeCabin('a320', eye, wins, atlas, { color: '#ffd2a8', at: W(0, 0.62, -0.32), night: 0.25, day: 0.22 }, (b) => {
    const add = (g, c) => b.trim.push(tint(g, c)), mid = W(0, 0.1, -0.3);
    const both = (fn) => { fn(1); fn(-1); };
    const P = (p0, p1, w, d, c, o) => post(b, eye, p0, p1, w, d, c, o);

    // glareshield. Lip at F 0.655, its top edge a little above the 2D panel; raised middle part = flight control unit housing
    const xs = range(-1.0, 1.0, 72), hump = (x) => smooth((0.335 - Math.abs(x)) / 0.075);
    const lipF = (x) => 0.655 - 0.09 * smooth((Math.abs(x) - 0.66) / 0.36) - 0.02 * hump(x);
    const base = (x) => lerp(1.25, 0.86, Math.abs(x) ** 1.3);
    const prof = [[1, -0.286], [0.75, -0.250], [0.5, -0.219], [0.28, -0.195], [0.13, -0.180], [0.05, -0.1735], [0, -0.172], [-0.03, -0.1745], [-0.048, -0.181], [-0.056, -0.191], [-0.056, -0.222], [-0.045, -0.236], [0.0, -0.246]];
    const yG = (x, i) => prof[i][1] + 0.034 * hump(x) * (i > 0 && i < 10 ? 1 : i === 0 ? 0.3 : 0) - 0.02 * smooth((Math.abs(x) - 0.8) / 0.2);
    add(sheet(prof.map(([k], i) => xs.map((x) => W(x, k > 0 ? lerp(lipF(x), base(x), k) : lipF(x) + k * 0.55, yG(x, i)))), W(0, 0.3, 0.4)), SHIELD);
    // two rows of stitching on the padded lip
    for (let k = 0; k < 132; k++) { const x = lerp(-0.73, 0.73, k / 131); if (Math.abs(Math.abs(x) - 0.3) < 0.045) continue; add(box(0.0072, 0.002, 0.002, x, eye.y + yG(x, 5) + 0.0012, eye.z - lipF(x) - 0.028), C('#6d757c')); }
    // sun-shield seam, air outlets at the windshield base
    both((s) => { for (let k = 0; k < 14; k++) add(box(0.022, 0.004, 0.02, s * (0.2 + k * 0.042), eye.y - 0.262 - 0.003 * k * 0.2, eye.z - lerp(1.05, 0.93, k / 13)), C('#0d0f11')); });

    // window frame
    both((s) => {
      const p = PANES(s), up = (v, y) => v.clone().add(V(0, y, 0));
      P(W(s * 1.03, 0.80, -0.36), W(s * 0.885, 0.562, 0.31), 0.062, 0.055, TRIM);                          // between windshield and sliding window
      P(W(s * 1.352, -0.075, -0.30), W(s * 1.182, -0.115, 0.34), 0.085, 0.05, TRIM);                      // behind the sliding window
      P(W(s * 1.435, -0.67, -0.16), W(s * 1.30, -0.65, 0.25), 0.09, 0.05, TRIM);
      P(up(p[1][0], -0.03), up(p[1][1], -0.03), 0.06, 0.05, TRIM, { up: 1, over: 0.04 }); P(up(p[2][0], -0.03), up(p[2][1], -0.03), 0.06, 0.05, TRIM, { up: 1, over: 0.04 });    // sills
      P(up(p[1][3], 0.035), up(p[1][2], 0.035), 0.07, 0.05, TRIM, { up: -1, over: 0.05 }); P(up(p[2][3], 0.035), up(p[2][2], 0.035), 0.07, 0.05, TRIM, { up: -1, over: 0.05 });    // heads
      P(W(s * 0.02, 0.835, 0.322), W(s * 0.89, 0.565, 0.302), 0.082, 0.06, TRIM, { up: -1, over: 0.03 });                          // brow
      P(W(s * 0.02, 1.235, -0.345), W(s * 1.02, 0.82, -0.325), 0.06, 0.05, TRIM, { up: 1 });
      // grab handle on the side post, window crank
      add(pipe([W(s * 0.93, 0.565, 0.17), W(s * 0.895, 0.53, 0.16), W(s * 0.925, 0.575, 0.03), W(s * 0.955, 0.61, 0.03)], 0.0085, 10, KNOB));
      add(rbox(0.03, 0.05, 0.12, s * 1.31, eye.y - 0.31, eye.z - 0.2, KNOB, 0.01));
    });
    P(W(0, 1.245, -0.345), W(0, 0.815, 0.33), 0.082, 0.07, TRIM);                                             // centre post
    for (const t of [0.2, 0.5, 0.8]) both((h) => add(ball(0.0045, h * 0.026, eye.y + lerp(-0.345, 0.33, t) - 0.012, eye.z - lerp(1.245, 0.815, t) + 0.034, 1, 1, 0.5, 8), C('#39424a')));
    // wipers at rest, outside the glass
    both((s) => { add(tube(W(s * 0.13, 1.275, -0.270), W(s * 0.86, 0.945, -0.215), 0.0065, 0.0045, 8), KNOB); add(tube(W(s * 0.22, 1.24, -0.254), W(s * 0.9, 0.93, -0.207), 0.003, 0.0035, 6), BLACK); });

    // ceiling: from the brow over the pilots to the rear wall
    const cr = [[0.835, 0.345, 0.9, 0.575, 0.325], [0.62, 0.41, 0.95, 0.45, 0.325], [0.35, 0.49, 1.05, 0.25, 0.32], [0.05, 0.56, 1.16, -0.02, 0.315], [-0.3, 0.6, 1.24, -0.35, 0.30], [-0.7, 0.6, 1.31, -0.7, 0.24], [-1.1, 0.59, 1.35, -1.1, 0.2], [-1.45, 0.58, 1.36, -1.45, 0.2]];
    add(sheet(cr.map(([F, Y, x, Fs, Ys]) => range(-1, 1, 24).map((t) => { const q = Math.abs(t) ** 2.6; return W(x * t, lerp(F, Fs, q), lerp(Y, Ys, q)); })), mid), LINER);
    // overhead panel
    const oh = [W(-0.31, 0.60, 0.385), W(0.31, 0.60, 0.385), W(0.31, -0.12, 0.555), W(-0.31, -0.12, 0.555)];
    b.panel.push(tint(quad(...oh, 6, 12, mid, [0, 0, 0.5, 1])));
    both((s) => P(W(s * 0.325, 0.62, 0.385), W(s * 0.325, -0.14, 0.555), 0.03, 0.05, PANEL, { seal: false }));
    P(W(-0.335, 0.62, 0.385), W(0.335, 0.62, 0.385), 0.035, 0.05, PANEL, { seal: false });
    both((s) => { add(tube(W(s * 0.62, 0.1, 0.50), W(s * 0.62, 0.115, 0.47), 0.04, 0.035, 18), C('#c4c9cc')); add(rbox(0.30, 0.012, 0.12, s * 0.6, eye.y + 0.33, eye.z - 0.55, C('#525c64'), 0.005, 0.3)); });   // reading lamps, sun visors

    // side walls and consoles
    both((s) => {
      const Fz = [0.9, 0.7, 0.45, 0.2, -0.05, -0.35, -0.65, -0.95, -1.2, -1.45], x0 = (F) => (F > 0 ? lerp(1.345, 0.95, clamp(F / 0.9) ** 1.2) : lerp(1.345, 1.44, clamp(-F / 0.7)));
      add(sheet([-0.28, -0.36, -0.5, -0.7, -0.9, -1.18].map((Y, i) => Fz.map((F) => W(s * (x0(F) + 0.01 - (i > 3 ? 0.05 * (i - 3) : 0)), F, Y + (i === 0 && F < -0.1 ? 0.1 * clamp((-F - 0.1) / 0.5) : 0)))), mid), WALL);
      add(sheet([-0.28, -0.1, 0.1, 0.3].map((Y) => [-0.62, -0.9, -1.2, -1.45].map((F) => W(s * (1.45 - 0.12 * clamp((Y + 0.1) / 0.4)), F, Y))), mid), WALL);
      add(rbox(0.36, 0.55, 1.25, s * 1.15, eye.y - 0.83, eye.z + 0.02, CONSOLE, 0.03));
      add(rbox(0.32, 0.02, 0.5, s * 1.14, eye.y - 0.552, eye.z + 0.33, C('#353d44'), 0.008));
      // sidestick, tiller, arm rest
      const X = s * 1.06; add(tube(W(X, 0.36, -0.55), W(X, 0.36, -0.50), 0.05, 0.032, 18), KNOB); add(tube(W(X, 0.36, -0.52), W(X - s * 0.01, 0.375, -0.40), 0.017, 0.021, 14), KNOB); add(rbox(0.05, 0.055, 0.045, X - s * 0.01, eye.y - 0.385, eye.z - 0.38, KNOB, 0.018)); add(ball(0.008, X - s * 0.02, eye.y - 0.362, eye.z - 0.355, 1, 1, 1, 10), C('#b3261e'));
      add(tube(W(s * 1.2, 0.18, -0.55), W(s * 1.2, 0.18, -0.525), 0.035, 0.03, 18), KNOB); add(rbox(0.018, 0.05, 0.07, s * 1.2, eye.y - 0.50, eye.z - 0.18, KNOB, 0.008));
      add(rbox(0.16, 0.12, 0.2, s * 1.2, eye.y - 0.49, eye.z + 0.5, C('#6b757c'), 0.02));                                                                    // oxygen mask box
      add(rbox(0.012, 0.1, 0.2, s * 1.385, eye.y - 0.42, eye.z + 0.1, C('#4b545b'), 0.004)); add(rbox(0.012, 0.13, 0.13, s * 1.3, eye.y - 0.44, eye.z - 0.28, KNOB, 0.02));                     // speaker, vent
    });
    // main panel and pedestal
    b.panel.push(tint(quad(W(-0.96, 0.667, -0.236), W(0.96, 0.667, -0.236), W(0.93, 0.60, -0.70), W(-0.93, 0.60, -0.70), 20, 6, mid, [0.5, 1, 1, 0.5])));
    add(quad(W(-1.0, 0.62, -0.69), W(1.0, 0.62, -0.69), W(1.0, 0.95, -1.18), W(-1.0, 0.95, -1.18), 8, 4, mid), CONSOLE);
    // flight control unit face in the raised part
    add(rbox(0.56, 0.05, 0.03, 0, eye.y - 0.186, eye.z - 0.628, C('#2c3238'), 0.006)); for (const x of [-0.2, -0.08, 0.07, 0.2]) add(tube(W(x, 0.612, -0.19), W(x, 0.590, -0.19), 0.011, 0.009, 14), KNOB);
    add(rbox(0.36, 0.55, 1.1, 0, eye.y - 0.86, eye.z + 0.02, CONSOLE, 0.02));
    b.panel.push(tint(quad(W(-0.165, 0.55, -0.578), W(0.165, 0.55, -0.578), W(0.165, -0.52, -0.578), W(-0.165, -0.52, -0.578), 4, 10, W(0, 0, 1), [0.5, 0.5, 0.75, 0])));
    both((s) => { add(rbox(0.014, 0.1, 0.05, s * 0.035, eye.y - 0.53, eye.z - 0.15, C('#a9aeb2'), 0.005, 0.25)); add(rbox(0.05, 0.03, 0.045, s * 0.035, eye.y - 0.478, eye.z - 0.163, C('#c9cdd0'), 0.012, 0.25)); add(tube(W(s * 0.12, 0.12, -0.55), W(s * 0.135, 0.12, -0.55), 0.09, 0.09, 26), KNOB); });
    add(rbox(0.03, 0.05, 0.03, 0.11, eye.y - 0.55, eye.z + 0.1, C('#c9cdd0'), 0.01)); add(rbox(0.03, 0.05, 0.03, -0.11, eye.y - 0.55, eye.z + 0.1, C('#c9cdd0'), 0.01));
    // floor, rear wall, door, cupboards, jump seat
    add(quad(W(-1.4, 1.0, -1.16), W(1.4, 1.0, -1.16), W(1.4, -1.45, -1.16), W(-1.4, -1.45, -1.16), 10, 10, W(0, 0, 3)), CARPET);
    add(quad(W(-1.6, -1.44, 0.72), W(1.6, -1.44, 0.72), W(1.6, -1.44, -1.18), W(-1.6, -1.44, -1.18), 14, 10, mid), WALL);
    b.panel.push(tint(quad(W(-0.36, -1.425, 0.5), W(0.36, -1.425, 0.5), W(0.36, -1.425, -1.16), W(-0.36, -1.425, -1.16), 6, 8, mid, [0.75, 0.5, 1, 0])));
    both((s) => { add(rbox(0.72, 1.55, 0.22, s * 0.92, eye.y - 0.35, eye.z + 1.36, C('#6d777e'), 0.03)); for (const y of [0.2, -0.3, -0.78]) add(rbox(0.6, 0.42, 0.02, s * 0.92, eye.y + y - 0.02, eye.z + 1.25, C('#7a848b'), 0.01)); add(rbox(0.02, 0.09, 0.03, s * 0.66, eye.y - 0.05, eye.z + 1.235, C('#c9cdd0'), 0.006)); });
    // pilots' seats: blue-grey covers, lambswool, five-point belts
    const seat = (x, head) => {
      add(rbox(0.50, 0.13, 0.50, x, eye.y - 0.78, eye.z + 0.02, SEAT, 0.05)); add(rbox(0.40, 0.03, 0.42, x, eye.y - 0.71, eye.z + 0.01, WOOL, 0.014)); add(rbox(0.30, 0.34, 0.40, x, eye.y - 1.0, eye.z + 0.04, CONSOLE, 0.03));
      add(rbox(0.50, 0.70, 0.12, x, eye.y - 0.40, eye.z + 0.34, SEAT, 0.05, 0.16)); add(rbox(0.38, 0.60, 0.03, x, eye.y - 0.40, eye.z + 0.275, WOOL, 0.014, 0.16));
      if (head) add(rbox(0.28, 0.20, 0.09, x, eye.y + 0.06, eye.z + 0.42, SEAT, 0.04, 0.08));
      both((h) => { add(rbox(0.07, 0.05, 0.30, x + h * 0.30, eye.y - 0.50, eye.z + 0.12, C('#20262c'), 0.022));
        const belt = [[0.063, -0.425, -0.11], [0.065, -0.40, -0.040], [0.067, -0.345, -0.036], [0.070, -0.322, -0.085], [0.076, -0.278, -0.33], [0.055, -0.232, -0.60], [0.03, -0.15, -0.672]].map(([a, F, Y]) => W(x + h * a, F, Y));   // flat shoulder strap over the seat back
        for (let k = 0; k < 6; k++) add(tube(belt[k], belt[k + 1], 0.5, 0.5, 8, { ref: AX, ru: 0.046, rv: 0.005, sq: 0.35 }), C('#262b31')); });
      add(rbox(0.07, 0.025, 0.07, x, eye.y - 0.688, eye.z + 0.13, C('#8d949a'), 0.01));
    };
    seat(0.53, true); seat(-0.53, false);
    wins.forEach((w) => b.glass.push(paneOf(w, eye)));
  });
}

// ====================================================================== Airbus A320-200
const A320_L = 37.57, A320_NOSE = -16.57;          // fuselage length, z of the nose tip
// fuselage profile by distance d from the nose tip: crown, keel, half width
const A320_PROF = (() => {
  const d = [0, 0.05, 0.2, 0.5, 1.0, 1.6, 2.2, 2.9, 3.6, 4.4, 5.4, 26.5, 29, 31.5, 33.57, 35.5, 37.0, 37.57];
  const top = pchip(d, [0.08, 0.26, 0.45, 0.70, 0.99, 1.30, 1.76, 2.22, 2.50, 2.68, 2.77, 2.77, 2.77, 2.70, 2.58, 2.38, 2.12, 1.98]);
  const bot = pchip(d, [0.02, -0.14, -0.36, -0.63, -0.90, -1.10, -1.22, -1.30, -1.34, -1.37, -1.37, -1.37, -1.05, -0.42, 0.25, 0.85, 1.28, 1.45]);
  const hw = pchip(d, [0.03, 0.20, 0.42, 0.70, 1.00, 1.27, 1.48, 1.67, 1.81, 1.92, 1.975, 1.975, 1.90, 1.62, 1.25, 0.80, 0.40, 0.22]);
  return (x) => { const t = top(x), b = bot(x); return { c: (t + b) / 2, hh: (t - b) / 2, hw: hw(x) }; };
})();
// point on the fuselage: d from the nose, th degrees above horizontal, side s, off metres outside the skin
const a320Pt = (d, th, s, off = 0) => { const p = A320_PROF(d), a = th * DEG; return V(s * (p.hw + off) * Math.cos(a), p.c + (p.hh + off) * Math.sin(a), A320_NOSE + d); };
// cockpit panes as [bottom edge points], [top edge points], in (d, th)
const A320_PANES = [
  [[[1.50, 86.8], [1.57, 66], [1.72, 49.5], [2.38, 33.5]], [[2.46, 86.8], [2.49, 78], [2.55, 70], [2.66, 62]]],
  [[[2.50, 31.5], [3.20, 22.5]], [[2.80, 58.5], [3.20, 49.5]]],
  [[[3.31, 21.5], [3.95, 19.5]], [[3.31, 48], [3.66, 45]]],
];

// Fuselage texture: u = distance from the nose / length, v = angle round the section
// (0 = keel, 0.25 = right side, 0.5 = crown, 0.75 = left side). `th` below = degrees above horizontal.
function a320Skin(o, low) {
  const S = scheme(o.livery);
  return memo(`a320|${S.mainCss}|${S.secondCss}|${o.reg}|${o.title}|${low}`, () => {
    const L = A320_L;
    const draw = (g, W, H, mode) => {                          // mode: 'map' | 'emis' | 'rough'
      const map = mode === 'map', emis = mode === 'emis';
      const X = (d) => (d / L) * W, Y = (s, th) => (s > 0 ? 1 - (th + 90) / 360 : (th + 90) / 360) * H;
      const pxX = W / L, pxY = H / 12.7;
      const poly = (s, pts) => { g.beginPath(); pts.forEach(([d, th], k) => (k ? g.lineTo(X(d), Y(s, th)) : g.moveTo(X(d), Y(s, th)))); g.closePath(); };
      const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
      const text = (str, d, th, s, hM, color, font = '700', align = 'center') => {      // reads correctly from outside on both sides
        g.save(); g.translate(X(d), Y(s, th)); g.scale(((s > 0 ? -1 : 1) * pxX) / pxY, s > 0 ? 1 : -1);
        g.font = `${font} ${Math.round(hM * pxY * 1.35)}px "Barlow Condensed", "Helvetica Neue", Arial, sans-serif`; g.textAlign = align; g.textBaseline = 'middle'; g.letterSpacing = `${Math.round(hM * pxY * 0.05)}px`;
        g.fillStyle = color; g.fillText(str, 0, 0); g.restore();
      };
      g.fillStyle = emis ? '#000' : map ? '#e9ebec' : 'rgb(0,128,0)'; g.fillRect(0, 0, W, H);
      // the tail sweep: band between two curves d(th)
      const sweep = (s, d0, d1, col) => { g.fillStyle = col; const e = (a, t) => a + 5.4 * ((90 - t) / 180) ** 1.55; const pts = []; for (let t = 90; t >= -90; t -= 4) pts.push([e(d0, t), t]); for (let t = -90; t <= 90; t += 4) pts.push([d1 > L ? L + 1 : e(d1, t), t]); poly(s, pts); g.fill(); };
      for (const s of [1, -1]) {
        if (map) {
          g.fillStyle = '#c3c8cc'; poly(s, [[0, -90], [L, -90], [L, -52], [6, -52], [3, -58], [0, -70]]); g.fill();                    // grey belly
          sweep(s, 27.0, L + 1, S.mainCss); sweep(s, 26.45, 26.8, S.secondCss); sweep(s, 25.9, 26.15, S.mainCss); sweep(s, 28.6, 29.5, S.secondCss + '55');
          g.fillStyle = '#4a4d50'; poly(s, [[37.25, 90], [L + 1, 90], [L + 1, -90], [37.25, -90]]); g.fill();                          // APU exhaust
        }
        // cabin windows
        const w = 0.235 * pxX, h = 0.335 * pxY, r = rng(77 + s);
        for (let d = 6.9; d < 29.4; d += 0.533) {
          const x = X(d), y = Y(s, 11.7), shut = r() < 0.12;
          if (map) {
            g.fillStyle = '#9ea4a9'; rr(x - w * 0.66, y - h * 0.62, w * 1.32, h * 1.24, w * 0.6); g.fill();
            g.fillStyle = d > 28.6 ? '#dfe3e6' : '#dfe2e4'; rr(x - w * 0.6, y - h * 0.575, w * 1.2, h * 1.15, w * 0.55); g.fill();
          }
          if (shut && map) { g.fillStyle = '#c9ccce'; rr(x - w / 2, y - h / 2, w, h, w * 0.46); g.fill(); continue; }
          if (shut) continue;
          if (map) { const gr = g.createLinearGradient(0, y - h / 2, 0, y + h / 2); gr.addColorStop(s > 0 ? 0 : 1, '#0b0f14'); gr.addColorStop(s > 0 ? 1 : 0, '#2b333c'); g.fillStyle = gr; } else g.fillStyle = emis ? (r() < 0.8 ? '#ffdca6' : '#8f7a58') : 'rgb(0,20,0)';
          rr(x - w / 2, y - h / 2, w, h, w * 0.46); g.fill();
        }
        // cockpit window surround (the panes are separate geometry)
        if (map || mode === 'rough') for (const [bot, top] of A320_PANES) {
          const pts = [...bot, ...top.slice().reverse()];
          poly(s, pts); g.lineJoin = 'round'; g.strokeStyle = map ? '#33383d' : 'rgb(0,170,0)'; g.lineWidth = 0.075 * pxX; g.stroke(); g.fillStyle = map ? '#0c1015' : 'rgb(0,30,0)'; g.fill();
        }
        if (!map) continue;
        const line = (pts, w = 0.014, a = 0.42) => { g.strokeStyle = `rgba(52,58,64,${a})`; g.lineWidth = Math.max(1, w * pxX); g.beginPath(); pts.forEach(([d, t], k) => g[k ? 'lineTo' : 'moveTo'](X(d), Y(s, t))); g.stroke(); };
        if (!low) {                                            // skin joints: frames and stringer laps
          for (const d of [1.32, 3.05, 4.5, 6.4, 9.9, 13.4, 14.9, 19.8, 23.3, 26.6, 29.7, 32.0, 34.2, 35.9]) line([[d, -90], [d, 90]], 0.01, d === 1.32 ? 0.6 : 0.24);
          for (const t of [-52, -24, 27, 58]) line([[4.5, t], [30, t]], 0.01, 0.2);
        }
        // doors, overwing exits, cargo doors (right side)
        const door = (d0, d1, t0, t1, main) => {
          const x0 = X(d0), x1 = X(d1), y0 = Math.min(Y(s, t0), Y(s, t1)), y1 = Math.max(Y(s, t0), Y(s, t1));
          g.strokeStyle = 'rgba(38,42,47,.85)'; g.lineWidth = Math.max(1, 0.02 * pxX); rr(x0, y0, x1 - x0, y1 - y0, 0.1 * pxX); g.stroke();
          g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = Math.max(1, 0.012 * pxX); rr(x0 + 0.022 * pxX, y0 + 0.02 * pxY, x1 - x0 - 0.044 * pxX, y1 - y0 - 0.04 * pxY, 0.09 * pxX); g.stroke();
          if (main && !low) {
            g.strokeStyle = 'rgba(120,126,132,.9)'; g.lineWidth = Math.max(1, 0.02 * pxX); rr(x0 - 0.07 * pxX, y0 - 0.07 * pxY, x1 - x0 + 0.14 * pxX, y1 - y0 + 0.14 * pxY, 0.14 * pxX); g.stroke();
            const xm = (x0 + x1) / 2; g.fillStyle = '#14191f'; rr(xm - 0.07 * pxX, Y(s, 12) - 0.11 * pxY, 0.14 * pxX, 0.22 * pxY, 0.06 * pxX); g.fill();
            g.fillStyle = '#6b7177'; g.fillRect(xm - 0.13 * pxX, Y(s, -2) - 0.02 * pxY, 0.26 * pxX, 0.04 * pxY);
          }
        };
        door(4.72, 5.54, -17, 37, true); door(30.55, 31.33, -12, 41, true); door(16.25, 16.76, -4, 27); door(17.1, 17.61, -4, 27);
        if (s > 0) { door(8.3, 10.1, -58, -24); door(23.4, 25.2, -58, -24); door(26.2, 26.95, -50, -26); }
        if (!low) {
          g.fillStyle = 'rgba(70,76,82,.85)';
          for (const [d, t, r2] of [[3.0, -8, 0.045], [3.35, -8, 0.045], [2.2, 4, 0.03], [6.1, -38, 0.06], [7.2, -44, 0.05], [22.2, -40, 0.06]]) { g.beginPath(); g.ellipse(X(d), Y(s, t), r2 * pxX, r2 * pxY, 0, 0, 7); g.fill(); }
          text('EXIT', 16.93, 33, s, 0.07, '#a22', '600');
        }
        if (o.title) text(o.title, 11.0, 38, s, 1.02, S.mainCss, '700');
        text(o.reg, 25.0, -20, s, 0.42, '#20252b', '600');
      }
      if (map && !low) streaks(g, W, H, 420, 'x', 0.05, 3);
    };
    const [c, g] = canvas(low ? 1024 : 4096, low ? 512 : 2048); draw(g, c.width, c.height, 'map');
    if (low) return new THREE.MeshStandardMaterial({ map: canvasTex(c), roughness: 0.35 });
    const [e, ge] = canvas(2048, 512), [q, gq] = canvas(2048, 1024);
    draw(ge, 2048, 512, 'emis'); draw(gq, 2048, 1024, 'rough');
    return gloss({ map: canvasTex(c), roughness: 1, roughnessMap: canvasTex(q, false), emissiveMap: canvasTex(e), emissive: 0xffffff, emissiveIntensity: 0 });
  });
}
// Wing plan projection: u = |x| / 17.2, v along z. The tailplane uses the empty corner ahead of the outer wing.
const A320_WUV = (x, y, z) => { x = Math.abs(x); return z < 10 ? [x / 17.2, 1 - (z + 5.4) / 11] : [(8.3 + x * 1.35) / 17.2, 1 - (z - 15.1) * 0.74 / 11]; };
const a320WG = (x) => {                                       // wing section at span x. Curved dihedral = wing under flight load
  const zLE = 3.8 - (16.9 - x) * 0.5095, zTE = x <= 6.4 ? 2.27 : lerp(2.27, 5.3, (x - 6.4) / 10.5), s = Math.max(0, x - 1.975);
  return { O: [x, -0.92 + 0.105 * s + 0.00473 * s * s, zLE], c: zTE - zLE, tc: x < 6.4 ? lerp(0.15, 0.118, clamp((x - 1.975) / 4.425)) : lerp(0.118, 0.108, (x - 6.4) / 10.5) };
};
const a320Cut = (x) => { const w = a320WG(x); return x < 6.4 ? (lerp(0.97, 1.32, clamp((x - 1.975) / 4.425)) - w.O[2]) / w.c : 0.75; };   // flap leading edge
const a320WingMat = () => memo('a320w', () => skinMat(2048, 1024, (g, W, H, bump) => {
  const X = (x) => (x / 17.2) * W, Y = (z) => ((z + 5.4) / 11) * H, F = (x, f) => { const w = a320WG(x); return Y(w.O[2] + f * w.c); };
  g.fillStyle = bump ? '#808080' : '#a9aeb3'; g.fillRect(0, 0, W, H);
  const line = (pts, w = 2, a = 0.35) => { g.strokeStyle = bump ? '#202020' : `rgba(38,42,47,${a})`; g.lineWidth = w; g.beginPath(); pts.forEach(([x, y], k) => g[k ? 'lineTo' : 'moveTo'](x, y)); g.stroke(); };
  const span = (f, a, b, w, al) => line(range(a, b, 20).map((x) => [X(x), F(x, f)]), w, al);
  if (!bump) {
    const r = rng(21);
    for (let i = 0; i < 26; i++) { const x = 2 + i * 0.58; g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '30,34,40'},${0.05 * r()})`; g.beginPath(); g.moveTo(X(x), F(x, 0.14)); g.lineTo(X(x + 0.58), F(x + 0.58, 0.14)); g.lineTo(X(x + 0.58), F(x + 0.58, 0.62)); g.lineTo(X(x), F(x, 0.62)); g.fill(); }
    g.fillStyle = '#c0c5ca'; g.beginPath(); for (const x of range(1.9, 17.1, 20)) g.lineTo(X(x), F(x, -0.05)); for (const x of range(17.1, 1.9, 20)) g.lineTo(X(x), F(x, 0.14)); g.fill();     // bright slats
    streaks(g, W, H, 420, 'y', 0.13, 13);
  }
  span(0.14, 1.9, 17, 2, 0.6); span(0.4, 1.9, 16.8, 1.5, 0.22); span(0.62, 1.9, 16.8, 2, 0.35);
  for (let x = 2.4; x < 16.9; x += 0.72) line([[X(x), F(x, 0.14)], [X(x), F(x, 0.62)]], 1, 0.2);
  for (const x of [2.7, 5.0, 6.45, 9, 11.5, 14, 16.2]) line([[X(x), F(x, 0)], [X(x), F(x, 0.14)]], 2, 0.6);
  for (const x of [6.42, 12.62, 16.13]) line([[X(x), F(x, 0.66)], [X(x), F(x, 1)]], 3, 0.6);
  span(a320Cut(4) - 0.004, 2, 6.38, 3, 0.55); span(0.745, 6.45, 16.1, 3, 0.55);
  for (let x = 2.8; x < 16.4; x += 0.72) { g.strokeStyle = bump ? '#505050' : 'rgba(38,42,47,.26)'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(X(x + 0.36), F(x + 0.36, 0.3), X(0.2), 9, 0, 0, 7); g.stroke(); }     // tank access panels
  if (!bump) {
    line([[X(2.0), F(2.0, 0.66)], [X(5.9), F(5.9, 0.60)]], 3, 0.8); line([[X(2.5), F(2.5, 0.2)], [X(2.5), F(2.5, 0.64)]], 3, 0.8);                                                  // walkway limit
  }
  // tailplane: joints and elevator hinge
  const T = (x, f) => { const z = 15.25 + 0.65 * x + f * lerp(4.1, 1.25, x / 6.22); return [((8.3 + x * 1.35) / 17.2) * W, ((z - 15.1) * 0.74 / 11) * H]; };
  line(range(0, 6.2, 8).map((x) => T(x, 0.09)), 2, 0.4); line(range(0, 6.2, 8).map((x) => T(x, 0.7)), 3, 0.55); line(range(0, 6.2, 8).map((x) => T(x, 0.45)), 1.5, 0.22);
  for (const x of [1.0, 2.2, 3.4, 4.6, 5.6]) line([T(x, 0.09), T(x, 0.7)], 1.5, 0.22);
}, {}, 1.5));
// Fin and rudder: side projection, z 13.4..21.4, y 2.2..8.7
const A320_FUV = (x, y, z) => [(z - 13.4) / 8, (y - 2.2) / 6.5];
function a320FinMat(o, low) {
  const S = scheme(o.livery);
  return memo(`a320f|${S.mainCss}|${S.secondCss}|${low}`, () => {
    const N = low ? 256 : 1024;
    return skinMat(N, N, (g, W, H, bump) => {
      const X = (z) => ((z - 13.4) / 8) * W, Y = (y) => (1 - (y - 2.2) / 6.5) * H, q = W / 1024;
      g.fillStyle = bump ? '#808080' : S.mainCss; g.fillRect(0, 0, W, H);
      if (!bump) {
        const wave = (a, b, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, Y(2.2 + a)); g.bezierCurveTo(X(16), Y(2.3 + a), X(18.4), Y(3.6 + a), X(21.4), Y(7.6 + a)); g.lineTo(X(21.4), Y(7.6 + b)); g.bezierCurveTo(X(18.6), Y(3.4 + b), X(16), Y(2.2 + b), 0, Y(2.2 + b)); g.closePath(); g.fill(); };
        wave(-0.1, -1.0, S.secondCss + '66'); wave(0.45, 0.15, S.secondCss);
        // emblem: a sun over a horizon line
        const cx = X(18.15), cy = Y(6.05), R = 118 * q;
        g.strokeStyle = '#ffffff'; g.lineWidth = 13 * q; g.beginPath(); g.arc(cx, cy, R * 0.52, Math.PI, 0); g.stroke();
        g.fillStyle = '#ffffff'; g.fillRect(cx - R, cy + 8 * q, R * 2, 13 * q); g.fillRect(cx - R * 0.7, cy + 38 * q, R * 1.4, 10 * q); g.fillRect(cx - R * 0.38, cy + 63 * q, R * 0.76, 8 * q);
        for (let k = 0; k < 7; k++) { const a = Math.PI + (k / 6) * Math.PI; g.save(); g.translate(cx, cy); g.rotate(a); g.fillRect(R * 0.68, -5 * q, R * 0.26, 10 * q); g.restore(); }
        if (!low) streaks(g, W, H, 60, 'x', 0.06, 5);
      }
      if (low) return;
      const line = (a, b, w = 2, al = 0.35) => { g.strokeStyle = bump ? '#202020' : `rgba(20,24,30,${al})`; g.lineWidth = w; g.beginPath(); g.moveTo(X(a[0]), Y(a[1])); g.lineTo(X(b[0]), Y(b[1])); g.stroke(); };
      const Z = (y, f) => { const t = (y - 2.3) / 6.2; return [lerp(13.9, 18.9, t) + f * lerp(6.0, 1.75, t), y]; };
      line(Z(2.3, 0.09), Z(8.5, 0.09)); line(Z(2.3, 0.68), Z(8.5, 0.68), 4, 0.6); for (const y of [3.6, 5.0, 6.4, 7.6]) line(Z(y, 0.09), Z(y, 0.68), 1.5, 0.25);
    }, {}, 1.2);
  });
}

function buildA320(ctx, o) {
  const low = ctx.low, S = scheme(o.livery), K = low ? 5 : 14, SEG = low ? 14 : 48, CAM = 0.015;
  const zOf = (d) => A320_NOSE + d, WG = a320WG, fcut = a320Cut;
  const fusMat = low ? a320Skin(o, true) : a320Skin(o, false).clone();
  Object.assign(ctx.mat, { fus: fusMat, wing: low ? MAT.paint : a320WingMat(), fin: a320FinMat(o, low) });

  // ---- fuselage
  const dS = low ? [0, 0.12, 0.35, 0.75, 1.3, 1.9, 2.55, 3.25, 4.0, 5.4, 26.5, 29, 31.5, 33.57, 35.5, 37.0, 37.57]
    : [0, 0.015, 0.05, 0.1, 0.16, 0.24, 0.34, ...range(0.45, 5.4, 33), ...range(7, 26.5, 9), ...range(27.2, 37.0, 18), 37.35, 37.57];
  const RS = low ? 18 : 72;
  ctx.add('fus', skin(dS.map((d) => range(0, 1 - 1 / RS, RS - 1).map((t) => a320Pt(d, t * 360 - 90, 1).toArray())), { capStart: true, capEnd: true, uv: (i, j) => [dS[i] / A320_L, j / RS] }));
  if (!low) {
    // cockpit panes: flat-looking glass (normals pulled to the pane's average), 5 mm proud of the skin
    const at = (edge, t) => { const k = t * (edge.length - 1), i = Math.min(edge.length - 2, Math.floor(k)); return [0, 1].map((q) => lerp(edge[i][q], edge[i + 1][q], k - i)); };
    for (const [bot, top] of A320_PANES) for (const s of [1, -1]) {
      const g = sheet(range(0, 1, 8).map((v) => range(0, 1, 9).map((u) => { const a = at(bot, u), b = at(top, u); return a320Pt(lerp(a[0], b[0], v), lerp(a[1], b[1], v), s, 0.006); })), V(s * 30, 8, -40));
      const n = g.attributes.normal, m = V(); for (let i = 0; i < n.count; i++) m.add(V().fromBufferAttribute(n, i)); m.normalize();
      for (let i = 0; i < n.count; i++) { const k = V().fromBufferAttribute(n, i).lerp(m, 0.8).normalize(); n.setXYZ(i, k.x, k.y, k.z); }
      ctx.add('dark', g);
    }
    for (const s of [1, -1]) { const a = a320Pt(1.53, 83, s, 0.03), b = a320Pt(1.66, 50, s, 0.03); ctx.add('dark', tube(a, b, 0.018, 0.012, 6)); }                              // wipers
  }
  // wing-body fairing: superellipse loft, faded into the belly at both ends
  const FC = -0.68, fz = pchip([-7.9, -6.6, -4.8, -2.5, 2.2, 4.4, 6.2, 7.4], [0.02, 0.5, 0.82, 1.0, 1.0, 0.86, 0.5, 0.02]);
  const FH = (z) => lerp(0.62, 1.0, fz(z)), FW = (z) => lerp(1.0, 2.16, fz(z) ** 0.8), FE = 2.5;
  const fairY = (x, z) => FC - FH(z) * Math.max(0, 1 - Math.abs(x / FW(z)) ** FE) ** (1 / FE);
  ctx.add('paint', skin(range(-7.9, 7.4, low ? 8 : 34).map((z) => range(0, 1, low ? 13 : 47).slice(0, -1).map((t) => { const a = t * Math.PI * 2, p = (k) => Math.sign(k) * Math.abs(k) ** (2 / FE); return [FW(z) * p(Math.cos(a)), FC + (Math.sin(a) > 0 ? 0.5 : FH(z)) * p(Math.sin(a)), z]; }))), C('#c0c5c9'));

  // ---- wing (right side; mirrored)
  const put = (g) => planar(g, A320_WUV);
  const wr = (x, f0, f1, extra) => foil(WG(x), UP, f0, f1, { camber: CAM, K, ...extra });
  const caps = { capStart: true, capEnd: true }, TH = { inflate: 0.88, K: low ? 4 : 8 };
  const boxSt = [[0, 0], [1.975, 0], [3.5, 0], [5, 0], [6.4, 0], [8, 0], [9.5, 0], [11, 0], [12.6, 0], [12.601, 1], [12.7, 1], [12.701, 0.73], [14.4, 0.73], [16.15, 0.73], [16.151, 1], [16.97, 1]];
  ctx.both('wing', put(skin(boxSt.filter((_, i) => !low || ![2, 5, 7].includes(i)).map(([x, f]) => wr(x, 0, f || fcut(x))), { capEnd: true })), GREY);
  // wingtip fence: two thin sections, up and down
  const tip = WG(16.97), tz = tip.O[2], ty = tip.O[1];
  const fence = (dy, z0, z1, c0, c1) => skin(range(0, 1, low ? 1 : 6).map((t) => { const q = t ** 0.9; return foil({ O: [16.99, ty + 0.02 + dy * t, tz + lerp(z0, z1, q)], c: lerp(c0, c1, t), tc: 0.05 }, RIGHT, 0, 1, { K: low ? 4 : 10 }); }), { capEnd: true });
  ctx.both('paint', fence(0.86, 0.0, 1.30, 1.52, 0.42), S.main); ctx.both('paint', fence(-0.42, 0.12, 1.22, 1.4, 0.5), S.main);
  for (const x of [6.7, 9.6, 12.3]) {                                                           // flap track fairings
    const w = WG(x), c = V(x, w.O[1] - 0.17, w.O[2] + 0.75 * w.c - 0.1), k = x > 12 ? 0.8 : 1;
    const g = lathe(low ? [[-1.7, 0.01], [-1.25, 0.13], [-0.4, 0.21], [0.5, 0.21], [1.2, 0.13], [1.75, 0.01]] : [[-1.7, 0.005], [-1.62, 0.05], [-1.45, 0.095], [-1.2, 0.137], [-0.8, 0.18], [-0.3, 0.208], [0.2, 0.213], [0.7, 0.19], [1.15, 0.143], [1.5, 0.08], [1.7, 0.03], [1.78, 0.005]], V(), 'z', low ? 6 : 20);
    ctx.both('paint', g.scale(0.8 * k, 1.12 * k, k).translate(c.x, c.y, c.z), C('#b4b9be'));
  }
  const hp = (x, f) => foilPt(WG(x), f, CAM);
  const flapIn = ctx.pair('wing', [[put(skin([2.0, 4.2, 6.38].map((x) => wr(x, fcut(x), 1, TH)), caps)), GREY]], hp(2.0, fcut(2.0)), hp(6.38, fcut(6.38)));
  const flapOut = ctx.pair('wing', [[put(skin([6.46, 8.5, 10.5, 12.55].map((x) => wr(x, 0.75, 1, TH)), caps)), GREY]], hp(6.46, 0.75), hp(12.55, 0.75));
  const ail = ctx.pair('wing', [[put(skin([12.75, 14.4, 16.1].map((x) => wr(x, 0.73, 1, TH)), caps)), GREY]], hp(12.75, 0.73), hp(16.1, 0.73));
  let slat = [null, null], spIn = [null, null], spOut = [null, null];
  if (!low) {
    const sr = (x) => { const w = WG(x); return foil({ O: [w.O[0], w.O[1], w.O[2] - 0.02], c: w.c, tc: w.tc }, UP, 0, 0.13, { camber: CAM, K: 10, inflate: 1.12 }); };
    slat = ctx.pair('metal', [[skin([2.7, 5.0].map(sr), caps), C('#c9cdd1')], ...[[6.5, 8.97], [9.03, 11.47], [11.53, 13.97], [14.03, 16.2]].map((q) => [skin(q.map(sr), caps), C('#c9cdd1')])], hp(2.7, 0), hp(16.2, 0));
    const sp = (x, chord) => { const w = WG(x), fb = fcut(x) - 0.004; return foilTop(w, fb - chord / w.c, fb, 0.006, 0.026, CAM); };
    const spHinge = (x, chord) => { const w = WG(x); return foilPt(w, fcut(x) - 0.004 - chord / w.c, CAM, true); };
    const SPC = C('#b3b8bd');
    spIn = ctx.pair('paint', [[skin([sp(4.6, 0.75), sp(6.3, 0.75)], caps), SPC]], spHinge(4.6, 0.75), spHinge(6.3, 0.75));
    spOut = ctx.pair('paint', [[6.55, 7.98], [8.02, 9.45], [9.49, 10.92], [10.96, 12.4]].map(([a, b]) => [skin([sp(a, 0.62), sp(b, 0.62)], caps), SPC]), spHinge(6.55, 0.62), spHinge(12.4, 0.62));
    for (const x of [13.2, 14.2, 15.2, 16.0, 16.6]) { const w = WG(x); ctx.both('matte', tube(V(x, w.O[1], w.O[2] + w.c - 0.02), V(x, w.O[1], w.O[2] + w.c + 0.16), 0.006, 0.003, 4), BLACK); }        // static wicks
    // main gear bay seen past the leg
    ctx.both('matte', sheet([0.72, 1.56].map((z) => [2.05, 2.7, 3.4, 4.05].map((x) => { const w = WG(x), f = (z - w.O[2]) / w.c; return V(x, w.O[1] - (thick(w.tc, f) - 4 * CAM * f * (1 - f)) * w.c - 0.012, z); })), V(3, -30, 1)), BLACK);
  }

  // ---- engines (CFM56-5B), pylons
  const EC = V(5.75, -1.42, -4.95);                    // centre of the inlet plane
  const cowl = pchip([0.0, 0.05, 0.14, 0.28, 0.55, 0.95, 1.45, 2.0, 2.6, 3.25], [0.93, 0.993, 1.04, 1.082, 1.128, 1.163, 1.18, 1.17, 1.112, 0.99]);
  const P = low ? [0, 0.05, 0.14, 0.28] : [0, 0.015, 0.05, 0.09, 0.14, 0.2, 0.28], Q = low ? [] : [0.4, 0.55, 0.75, 0.95, 1.2, 1.45, 1.72, 2.0];
  ctx.both('metal', lathe([[0.32, 0.842, LIP], ...(low ? [] : [[0.2, 0.838, LIP], [0.1, 0.85, LIP]]), [0.03, 0.885, LIP], ...P.map((a) => [a, cowl(a), LIP])], EC, 'z', SEG));
  ctx.both('paint', lathe([...(low ? [0.28, 0.95, 2.0] : [0.28, ...Q]).map((a) => [a, cowl(a), S.main]), [2.0, 1.17, DARK], [2.0, 1.02, DARK]], EC, 'z', SEG));
  ctx.both('matte', lathe([[0.32, 0.842, C('#6d7277')], [0.6, 0.856, C('#4a4e52')], [0.95, 0.865, DARK], [1.25, 0.865, BLACK], [1.25, 0.1, BLACK]], EC, 'z', SEG));
  ctx.both('matte', lathe([[2.0, 1.02, DARK], [2.62, 0.985, BLACK], [2.62, 0.68, BLACK]], EC, 'z', SEG));
  ctx.both('metal', lathe([[2.62, 0.70, CORE], [2.9, 0.675, CORE], [3.2, 0.62, CORE], [3.6, 0.535, CORE], [4.0, 0.44, CORE], [4.0, 0.44, DARK], [3.9, 0.415, DARK], [3.75, 0.38, BLACK], [3.75, 0.3, C('#544b44')], [4.0, 0.25, C('#544b44')], [4.3, 0.13, C('#544b44')], [4.55, 0.012, C('#544b44')]], EC, 'z', SEG));
  const sleeveG = lathe([[2.0, 1.05, DARK], [2.0, 1.17, DARK], [2.0, 1.17, S.main], ...(low ? [2.6] : [2.2, 2.4, 2.6, 2.8, 3.0]).map((a) => [a, cowl(a), S.main]), [3.17, cowl(3.17), S.main], [3.17, cowl(3.17), LIP], [3.25, 0.99, LIP], [3.25, 0.965, DARK], [2.6, 1.03, DARK], [2.0, 1.05, DARK]], EC, 'z', SEG);
  const sleeves = [ctx.part('paint', [[sleeveG]], EC, null, AZ), ctx.part('paint', [[mirrorX(sleeveG)]], mx(EC), null, AZ)];
  // pylon: thin streamlined slab from the nacelle crown to the wing
  const py = [[-4.35, -0.42, -0.30, 0.03], [-4.0, -0.50, -0.20, 0.13], [-3.3, -0.62, -0.10, 0.18], [-2.6, -0.72, -0.10, 0.19], [-1.8, -0.82, -0.26, 0.19], [-0.9, -0.95, -0.42, 0.17], [-0.1, -0.86, -0.5, 0.12], [0.75, -0.72, -0.55, 0.02]];
  const pyz = pchip(py.map((p) => p[0]), py.map((p) => p[1])), pyt = pchip(py.map((p) => p[0]), py.map((p) => p[2])), pyw = pchip(py.map((p) => p[0]), py.map((p) => p[3]));
  ctx.both('paint', skin(range(-4.35, 0.75, low ? 5 : 20).map((z) => { const a = pyz(z), b = pyt(z), w = pyw(z), x = 5.75; return [[x, a, z], [x + w, a + 0.05, z], [x + w, lerp(a, b, 0.5), z], [x + w * 0.85, b - 0.05, z], [x, b, z], [x - w * 0.85, b - 0.05, z], [x - w, lerp(a, b, 0.5), z], [x - w, a + 0.05, z]]; }), caps), C('#c9cdd1'));
  if (!low) {
    const strake = prism([[0, 0, 0.75], [0.26, 0, 1.15], [0.28, 0, 1.75], [0, 0, 1.85]], [0, 0.018, 0]).rotateZ(0.72).translate(EC.x - 1.14 * 0 + 0.86, EC.y + 0.76, EC.z);
    ctx.both('paint', mirrorX(strake.translate(-EC.x, 0, 0)).translate(EC.x, 0, 0), S.main);                                                // inboard nacelle chine
    for (const a of [1.95, 1.0]) ctx.both('matte', lathe([[a, cowl(a) + 0.0015, C('#20242a')], [a + 0.014, cowl(a + 0.014) + 0.0015, C('#20242a')]], EC, 'z', SEG));   // cowl joints
  }
  const fans = [], blurs = [];
  for (const s of [1, -1]) {
    const fc = V(s * EC.x, EC.y, EC.z + 0.95);
    if (low) { ctx.add('matte', new THREE.CircleGeometry(0.865, SEG).rotateY(Math.PI).translate(fc.x, fc.y, fc.z), C('#3a3d42')); continue; }
    // 36 twisted blades and a spinner with the white swirl
    const list = [], B1 = C('#8f959b'), B2 = C('#5d6268');
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2, rows = [0.27, 0.4, 0.55, 0.7, 0.852].map((r, i) => [-0.5, -0.17, 0.17, 0.5].map((u) => { const tw = lerp(0.55, 1.12, i / 4), c = lerp(0.16, 0.24, i / 4), t = u * c * Math.sin(tw) / r + a + 0.10 * (i / 4) ** 2; return V(r * Math.cos(t), r * Math.sin(t), u * c * Math.cos(tw) + 0.03 * Math.cos(u * 3)); }));
      const g = sheet(rows, V(0, 0, -20)), cc = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < 20; i++) B2.clone().lerp(B1, (i % 4) / 3).toArray(cc, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(cc, 3)); list.push(g);
    }
    list.push(tint(lathe([[-0.50, 0.004], [-0.47, 0.045], [-0.40, 0.10], [-0.28, 0.168], [-0.12, 0.238], [0.0, 0.275], [0.12, 0.28]], V(), 'z', 32), C('#33373c')));
    const swirl = range(0, 1, 26).map((t) => { const a = t * 4.4, z = lerp(-0.42, -0.06, t), r = pchip([-0.50, -0.40, -0.28, -0.12, 0], [0.01, 0.10, 0.168, 0.238, 0.275])(z) + 0.004; return [V(r * Math.cos(a), r * Math.sin(a), z), V((r + 0.012) * Math.cos(a + 0.16), (r + 0.012) * Math.sin(a + 0.16), z + 0.035)]; });
    list.push(tint(sheet(swirl, V(0, 0, -20)), C('#e8eaec')));
    const fan = new THREE.Mesh(merge(list.map((g) => tint(g))), MAT.blade);
    fan.position.copy(fc); fan.receiveShadow = true;
    const blur = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.86, 40, 1).rotateY(Math.PI), new THREE.MeshStandardMaterial({ color: 0x33373c, roughness: 0.5, metalness: 0.3, transparent: true, opacity: 0, depthWrite: false }));
    blur.position.set(fc.x, fc.y, fc.z - 0.1); blur.renderOrder = 3;
    ctx.root.add(fan, blur); fans.push(fan); blurs.push(blur);
  }

  // ---- tail
  const HS = (x) => ({ O: [x, 1.55 + 0.105 * x, 15.25 + 0.65 * x], c: lerp(4.1, 1.25, x / 6.22), tc: 0.09 });
  const squash = (ring, k, y) => ring.map((p) => [p[0], y + (p[1] - y) * k, p[2]]);
  ctx.both('wing', put(skin([...[[0, 0.7], [3, 0.7], [6.06, 0.7], [6.061, 1], [6.15, 1]].map(([x, f]) => foil(HS(x), UP, 0, f, { K })), squash(foil(HS(6.22), UP, 0, 1, { K }), 0.35, HS(6.22).O[1])], { capEnd: true })), GREY);
  const elev = ctx.pair('wing', [[put(skin([1.0, 3.5, 6.04].map((x) => foil(HS(x), UP, 0.7, 1, TH)), caps)), GREY]], foilPt(HS(1.0), 0.7), foilPt(HS(6.04), 0.7));
  const FN = (y) => { const t = (y - 2.3) / 6.2; return { O: [0, y, lerp(13.9, 18.9, t)], c: lerp(6.0, 1.75, t), tc: 0.095 }; };
  const finRing = (y, f0, f1, k, inflate = 1) => foil(FN(Math.min(y, 8.5)), RIGHT, f0, f1, { K: k, inflate }).map((p) => [p[0] * (y > 8.5 ? 0.3 : 1), y, p[2]]);
  const pf = (g) => planar(g, A320_FUV);
  ctx.add('fin', pf(skin([[2.3, 0.68], [4.5, 0.68], [6.5, 0.68], [8.40, 0.68], [8.401, 1], [8.5, 1], [8.56, 1]].map(([y, f]) => finRing(y, 0, f, K)), { capEnd: true })));
  const rh = (y) => V(0, y, FN(y).O[2] + 0.68 * FN(y).c);
  const rud = ctx.part('fin', [[pf(skin([2.72, 4.5, 6.5, 8.38].map((y) => finRing(y, 0.68, 1, TH.K, 0.88)), caps))]], rh(2.75), null, rh(8.44).sub(rh(2.75)).normalize());
  if (!low) {
    // dorsal fillet, antennas, probes, APU, drain masts, wicks
    ctx.add('fin', pf(skin(range(0, 1, 8).map((t) => { const z = lerp(12.4, 14.9, t), h = 0.62 * t ** 2.2, w = 0.03 + 0.11 * t, y = 2.70; return [[w * 1.6, y - 0.12, z], [w, y + 0.06 + h * 0.4, z], [w * 0.4, y + 0.06 + h * 0.85, z], [0, y + 0.06 + h, z], [-w * 0.4, y + 0.06 + h * 0.85, z], [-w, y + 0.06 + h * 0.4, z], [-w * 1.6, y - 0.12, z]]; }), caps)));
    const blade = (x, y, z, h, c, up) => ctx.add('paint', skin([0, 0.5, 1].map((t) => foil({ O: [x, y + up * h * t, z + 0.45 * c * t], c: c * (1 - 0.45 * t), tc: 0.12 }, RIGHT, 0, 1, { K: 7 })), { capEnd: true }), C('#d9dcde'));
    blade(0, 2.74, -9.6, 0.32, 0.36, 1); blade(0, 2.74, 5.2, 0.32, 0.36, 1); blade(0, -1.35, -8.6, 0.30, 0.34, -1); blade(0, -1.33, -10.1, 0.12, 0.2, -1); blade(0.5, -0.98, 12.2, 0.2, 0.18, -1); blade(-0.35, -1.28, 9.2, 0.2, 0.18, -1);
    ctx.add('paint', ball(1, 0, 2.75, -4.2, 0.13, 0.07, 0.42, 18), C('#d9dcde')); ctx.add('paint', ball(1, 0, 2.75, 1.6, 0.13, 0.07, 0.42, 18), C('#d9dcde'));
    for (const s of [1, -1]) for (const [d, t] of [[2.05, -14], [2.35, -22], ...(s > 0 ? [[2.35, 2]] : [])]) { const a = a320Pt(d, t, s, -0.01), b = a320Pt(d, t, s, 0.10); ctx.add('metal', tube(a, b, 0.013, 0.011, 8), C('#b9bdc1')); ctx.add('metal', tube(b, b.clone().add(V(0, 0, -0.17)), 0.013, 0.008, 8), C('#b9bdc1')); }   // pitot tubes
    ctx.add('metal', lathe([[0, 0.205, CORE], [0.10, 0.185, CORE], [0.10, 0.165, DARK], [-0.05, 0.16, DARK]], V(0, 1.715, 20.97), 'z', 28)); ctx.add('matte', new THREE.CircleGeometry(0.17, 24).translate(0, 1.715, 21.02), BLACK);
    for (const y of [4, 5.4, 6.8, 8.1]) { const f = FN(y); ctx.add('matte', tube(V(0, y, f.O[2] + f.c - 0.02), V(0, y, f.O[2] + f.c + 0.14), 0.006, 0.003, 4), BLACK); }
    for (const x of [3.6, 4.6, 5.6]) { const f = HS(x); ctx.both('matte', tube(V(x, f.O[1], f.O[2] + f.c - 0.02), V(x, f.O[1], f.O[2] + f.c + 0.14), 0.006, 0.003, 4), BLACK); }
  }

  // ---- landing gear. Wheel bottoms at the physics gear points (struts fully extended).
  const n1 = low ? 6 : 20, n2 = low ? 5 : 12;
  const only = (list) => (low ? [] : list);
  const link = (a, b, c, x) => only([-1, 1].flatMap((h) => [[tube(V(a.x + h * x, a.y, a.z), b, 0.022, 0.026, 8), METAL], [tube(b, V(c.x + h * x, c.y, c.z), 0.026, 0.022, 8), METAL]]));    // torque link
  const NP = V(0, -1.15, -11.5), NAXLE = V(0, -3.07, -11.5);
  const nLeg = ctx.node(NP, null, AX);
  ctx.part('gear', [[tube(NP, V(0, -2.35, -11.5), 0.095, 0.095, n1), STRUT], [tube(V(0, -1.3, -10.75), V(0, -2.15, -11.45), 0.045, 0.045, n2), STRUT],
    ...only([[lathe([[0, 0.095, STRUT], [0.02, 0.12, STRUT], [0.10, 0.12, STRUT], [0.12, 0.095, STRUT]], V(0, -2.32, -11.5), 'y', 20)], [tube(V(-0.22, -1.62, -11.5), V(0.22, -1.62, -11.5), 0.05, 0.05, 12), STRUT],
      [tube(V(0.11, -1.2, -11.42), V(0.11, -2.4, -11.42), 0.011, 0.011, 6), BLACK], [tube(V(-0.11, -1.2, -11.42), V(-0.11, -2.4, -11.42), 0.009, 0.009, 6), BLACK],
      ...[1, -1].flatMap((s) => [[tube(V(s * 0.2, -1.97, -11.63), V(s * 0.2, -1.97, -11.54), 0.105, 0.075, 18), METAL], [new THREE.CircleGeometry(0.095, 18).rotateY(Math.PI).translate(s * 0.2, -1.97, -11.632), C('#f3efe4')], [tube(V(0, -1.99, -11.52), V(s * 0.2, -1.97, -11.56), 0.025, 0.025, 8), STRUT]])]),
    ...[1, -1].map((s) => [box(0.03, 0.42, 0.85, s * 0.42, -1.57, -11.55), WHITE]),
    [ball(0.07, 0, -2.0, -11.6, 1, 1, 1, 10), C('#fff3dc')]], NP, nLeg);
  const nCar = ctx.part('gear', [[tube(V(0, -2.2, -11.5), V(0, -3.05, -11.5), 0.062, 0.062, n1), CHROME], [tube(V(-0.36, -3.07, -11.5), V(0.36, -3.07, -11.5), 0.055, 0.055, n2), METAL], ...link(V(0, -2.42, -11.42), V(0, -2.72, -11.2), V(0, -2.98, -11.42), 0.05)], V(0, -2.3, -11.5), nLeg, AY);
  const nWheels = ctx.part('matte', [-0.26, 0.26].flatMap((x) => wheelGeo(0.38, 0.22, V(x, -3.07, -11.5), low ? 12 : 40, low)), NAXLE, nCar, AX);
  const nDoors = [1, -1].map((s) => ctx.part('paint', [[skin(range(-13.7, -12, 5).map((z) => {                             // follows the curve of the belly
    const p = A320_PROF(z - A320_NOSE), y = (x) => p.c - p.hh * Math.sqrt(1 - (x / p.hw) ** 2), xs = [0.012, 0.15, 0.29, 0.42];
    return [...xs.map((x) => [s * x, y(x) - 0.008, z]), ...xs.reverse().map((x) => [s * x, y(x) + 0.018, z])];
  }), caps), C('#c3c8cc')]], V(s * 0.42, -1.35, -12.85), null, AZ));
  const nBay = low ? null : ctx.part('matte', [[sheet([-11.98, -11.1].map((z) => [-0.4, 0, 0.4].map((x) => V(x, -1.374 + 0.18 * x * x, z))), V(0, -30, -11.5)), BLACK]], NP, null, AX);
  const mains = [1, -1].map((s) => {
    const x = s * 3.8, Pm = V(x, -0.8, 1.14), A = V(x, -2.88, 1.14);
    const leg = ctx.node(Pm, null, AZ);
    ctx.part('gear', [[tube(Pm, V(x, -2.25, 1.14), 0.14, 0.14, n1), STRUT],
      [skin(range(0, 1, low ? 1 : 6).map((t) => { const y = lerp(-0.9, -2.32, t), w = lerp(0.50, 0.40, t); return [[s * 4.115, y, 1.14 - w], [s * (4.15 + 0.03 * Math.sin(Math.PI * t)), y, 1.14], [s * 4.115, y, 1.14 + w], [s * 4.09, y, 1.14 + w], [s * 4.09, y, 1.14 - w]]; }), caps), WHITE],
      [tube(V(x, -1.6, 1.14), V(s * 4.1, -1.35, 1.14), 0.04, 0.04, n2), STRUT], [tube(V(x, -1.95, 1.14), V(s * 2.35, -0.95, 1.14), 0.055, 0.055, n2), STRUT],
      ...only([[lathe([[0, 0.14, STRUT], [0.03, 0.175, STRUT], [0.14, 0.175, STRUT], [0.17, 0.14, STRUT]], V(x, -2.26, 1.14), 'y', 24)], [lathe([[0, 0.14, STRUT], [0.02, 0.165, STRUT], [0.08, 0.165, STRUT], [0.10, 0.14, STRUT]], V(x, -1.62, 1.14), 'y', 24)],
        [tube(V(x, -1.05, 1.0), V(x, -1.6, 1.05), 0.05, 0.05, 12), METAL], [tube(V(x, -1.75, 1.18), V(s * 3.0, -1.38, 1.35), 0.03, 0.03, 10), METAL], [tube(V(x + 0.05 * s, -1.0, 1.30), V(x + 0.05 * s, -2.55, 1.30), 0.014, 0.014, 6), BLACK], [tube(V(x - 0.05 * s, -1.0, 1.30), V(x - 0.05 * s, -2.55, 1.30), 0.011, 0.011, 6), BLACK]])], Pm, leg);
    const car = ctx.part('gear', [[tube(V(x, -2.1, 1.14), V(x, -2.86, 1.14), 0.092, 0.092, n1), CHROME], [tube(V(x - 0.62, -2.88, 1.14), V(x + 0.62, -2.88, 1.14), 0.08, 0.08, n2), METAL], [tube(V(x - 0.3, -2.88, 1.14), V(x + 0.3, -2.88, 1.14), 0.2, 0.2, n1), C('#54585c')], ...link(V(x, -2.36, 1.02), V(x, -2.6, 0.72), V(x, -2.84, 0.98), 0.07)], V(x, -2.2, 1.14), leg);
    const wheels = ctx.part('matte', [-0.465, 0.465].flatMap((dx) => wheelGeo(0.57, 0.42, V(x + dx, -2.88, 1.14), low ? 12 : 44, low)), A, car, AX);
    // inner door: a strip of the belly fairing, hinged near the centreline
    const xs = range(0.3, 1.85, low ? 3 : 8), n = xs.length - 1;
    const door = ctx.part('paint', [[skin([0.3, 0.72, 1.14, 1.57, 2.0].map((z) => {
      const out = xs.map((q) => [s * q, fairY(q, z) - 0.014, z]), inn = xs.map((q) => [s * q, fairY(q, z) + 0.02, z]).reverse();
      return [out[0], ...out, out[n], inn[0], ...inn, inn[n]];
    }), caps), C('#b9bec2')]], V(s * 0.3, fairY(0.3, 1.14), 1.14), null, AZ);
    return { s, leg, car, wheels, door };
  });

  // ---- lights
  const lights = makeLights(ctx, [
    { k: 'beacon', p: V(0, 2.80, -1.0), c: 0xff2a1a, size: 1.3, r: 1.2 },
    { k: 'beacon', p: V(0, -1.70, -0.6), c: 0xff2a1a, size: 1.3, r: 1.2 },
    { k: 'nav', p: V(-16.98, ty + 0.03, tz + 0.03), c: 0xff2a1a, size: 0.8, sc: [0.7, 0.7, 1.7] },
    { k: 'nav', p: V(16.98, ty + 0.03, tz + 0.03), c: 0x22ff55, size: 0.8, sc: [0.7, 0.7, 1.7] },
    { k: 'nav', p: V(0, 1.94, 20.99), c: 0xffffff, size: 0.8 },
    { k: 'strobe', p: V(-16.97, ty - 0.01, tz + 0.25), c: 0xffffff, size: 2.2, sc: [0.6, 0.6, 1.5] },
    { k: 'strobe', p: V(16.97, ty - 0.01, tz + 0.25), c: 0xffffff, size: 2.2, sc: [0.6, 0.6, 1.5] },
    { k: 'strobe', p: V(0, 1.50, 20.93), c: 0xffffff, size: 1.8 },
    { k: 'landing', p: V(-2.45, -0.88, -3.58), c: 0xfff3dc, size: 1.9, r: 2.0, sc: [1, 1, 0.6] },
    { k: 'landing', p: V(2.45, -0.88, -3.58), c: 0xfff3dc, size: 1.9, r: 2.0, sc: [1, 1, 0.6] },
    { k: 'taxi', p: V(-0.2, -1.97, -11.66), c: 0xfff3dc, size: 0.8, gear: true },
    { k: 'taxi', p: V(0.2, -1.97, -11.66), c: 0xfff3dc, size: 0.8, gear: true },
  ], 0.07, { p: V(0, -2.0, -12.2), dir: V(0, -0.045, -1).normalize(), intensity: 420, distance: 600, angle: 0.3 });
  if (low) return {};

  // ---- flight deck: only shown in cockpit view (from outside the cockpit glass is opaque)
  const cabin = a320Cabin(V(...bodyToThree(AIRCRAFT.a320.eye)));
  cabin.group.visible = false;
  ctx.root.add(cabin.group);

  const fx = [1, -1].map((s) => makeFx(ctx.root, V(s * 5.75, -1.3, -2.2), 1.6));
  const fanAngle = [0, 0];
  let clock = 0;
  const slatFwd = slat.map((m) => m.userData.axis.clone().cross(AY).normalize().multiplyScalar(-1));

  return {
    update(s = {}, dt = 0) {
      const t = s.time ?? (clock += dt);
      const e = -upAngle(clamp(s.elevator || 0, -1, 1), 30, 17);
      turn(elev[0], e); turn(elev[1], e);
      const a = clamp(s.aileron || 0, -1, 1);
      turn(ail[0], -upAngle(a, 25, 25)); turn(ail[1], -upAngle(-a, 25, 25));
      turn(rud, clamp(s.rudder || 0, -1, 1) * 25 * DEG);
      const f = clamp(s.flaps || 0), sl = smooth(f / 0.28);
      for (const m of flapIn) { turn(m, f * 35 * DEG); m.position.copy(m.userData.p0).add(V(0, -0.24 * f, 0.8 * f)); }
      for (const m of flapOut) { turn(m, f * 35 * DEG); m.position.copy(m.userData.p0).add(V(0, -0.2 * f, 0.6 * f)); }
      slat.forEach((m, i) => { turn(m, -sl * 24 * DEG); m.position.copy(m.userData.p0).addScaledVector(slatFwd[i], 0.32 * sl).add(V(0, -0.2 * sl, 0)); });
      const sp = clamp(s.spoilers || 0) * 45 * DEG;
      for (const m of [...spIn, ...spOut]) turn(m, -sp);
      const rev = clamp(s.reverse || 0);
      for (const m of sleeves) m.position.z = m.userData.p0.z + 0.6 * rev;
      fans.forEach((fan, i) => {
        const n = clamp((s.engines && s.engines[i] && s.engines[i].n) || 0);
        fanAngle[i] = (fanAngle[i] + n * 45 * dt) % (Math.PI * 2);
        fan.rotation.z = -fanAngle[i];
        blurs[i].material.opacity = 0.85 * smooth((n - 0.04) / 0.3); blurs[i].visible = n > 0.04;
        fx[i](s.engines && s.engines[i], t);
      });
      // gear: doors open first, then the legs swing (nose forward, mains inboard)
      const g = clamp(s.gear ?? 1), ext = smooth((g - 0.12) / 0.8), comp = s.gearComp || [], rot = -(s.wheelRot || 0);
      const gN = clamp(s.gearNose ?? g), extN = smooth((gN - 0.12) / 0.8);
      nLeg.visible = nBay.visible = gN > 0.02; nLeg.rotation.x = (1 - extN) * 100 * DEG;
      nCar.position.y = nCar.userData.p0.y + clamp(comp[0] || 0, 0, 0.45); nCar.rotation.y = -(s.steer || 0);
      nWheels.rotation.x = rot;
      const open = smooth(g / 0.12) * smooth((1 - g) / 0.12) * 78 * DEG, openN = smooth(gN / 0.12) * smooth((1 - gN) / 0.12) * 78 * DEG;
      nDoors[0].rotation.z = openN * 1.1; nDoors[1].rotation.z = -openN * 1.1;
      for (const m of mains) {
        m.leg.visible = g > 0.02; m.leg.rotation.z = -m.s * (1 - ext) * 80 * DEG;
        m.car.position.y = m.car.userData.p0.y + clamp(comp[m.s > 0 ? 2 : 1] || 0, 0, 0.5);
        m.wheels.rotation.x = rot;
        m.door.rotation.z = -m.s * open;
      }
      const L = s.lights || {};
      lights(L, t, s.night, g > 0.9);
      cabin.light(s.night, L.cabin);
      fusMat.emissiveIntensity = L.cabin ? (s.night ? 0.85 : 0.04) : 0;
    },
    setCockpitView(on) { cabin.group.visible = !!on; cabin.setView(!!on); ctx.darkMesh.visible = !on; },
  };
}


// ====================================================================== artist-made models (assets/aircraft, GPL-2.0, see README.md there)
// dev/aircraft-build turns the FlightGear A320-family and c172p sources into GLB files. Every moving part is a node with
// userData.steps: the hinges, axes and motion tables of the FlightGear animation files, in model space:
//   { d: driver, t: 'r' rotate | 't' translate | 'b' baked poses, a: axis, c: centre, k: factor, o: offset, tb: [[in, out], ...] }
const glb = {};
const loadGLB = (name) => (glb[name] ??= { p: new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL(`../assets/aircraft/${name}.glb`, import.meta.url).href).then((g) => {
  g.scene.traverse((m) => {                                   // quantised positions -> metres in model space (the livery shader reads them)
    if (!m.isMesh) return;
    const a = m.geometry.attributes.position, out = new Float32Array(a.count * 3), v = V(); m.updateMatrix();
    for (let i = 0; i < a.count; i++) v.fromBufferAttribute(a, i).applyMatrix4(m.matrix).toArray(out, i * 3);
    m.geometry.setAttribute('position', new THREE.BufferAttribute(out, 3)); m.geometry.computeBoundingSphere(); m.geometry.computeBoundingBox();
    m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1); m.updateMatrix();
  });
  glb[name].g = g; return g;
}) });

const stepV = V(), stepC = V(), stepQ = new THREE.Quaternion(), stepQ2 = new THREE.Quaternion(), stepM = new THREE.Matrix4(), ONE = V(1, 1, 1);
const lookup = (tb, x) => { if (x <= tb[0][0]) return tb[0][1]; for (let i = 1; i < tb.length; i++) if (x <= tb[i][0]) return lerp(tb[i - 1][1], tb[i][1], (x - tb[i - 1][0]) / (tb[i][0] - tb[i - 1][0])); return tb[tb.length - 1][1]; };
function applyStep(m, s, x) {
  if (s.t === 'b') {
    const n = s.u.length; let i = 0; while (i < n - 2 && x > s.u[i + 1]) i++;
    const f = clamp((x - s.u[i]) / (s.u[i + 1] - s.u[i]));
    stepQ.fromArray(s.q, i * 4).slerp(stepQ2.fromArray(s.q, i * 4 + 4), f); stepV.fromArray(s.p, i * 3).lerp(stepC.fromArray(s.p, i * 3 + 3), f);
    return m.multiply(stepM.compose(stepV, stepQ, ONE));
  }
  const v = (s.tb ? lookup(s.tb, x) : x * s.k) + (s.o || 0);
  if (s.t === 't') return m.multiply(stepM.makeTranslation(s.a[0] * v, s.a[1] * v, s.a[2] * v));
  stepQ.setFromAxisAngle(stepV.fromArray(s.a), v * DEG);
  stepC.fromArray(s.c); stepV.copy(stepC).applyQuaternion(stepQ);
  return m.multiply(stepM.compose(stepC.sub(stepV), stepQ, ONE));
}
// Moves every node of a model from the driver values S. Only nodes with a changed driver are touched.
function rig(root) {
  const nodes = [], was = {};
  // the nose gear has its own channels (gearN, doorN): it can stay up when the main gear is down
  const key = (n, d) => (/^NLG/.test(n.name) && (d === 'gear' || d === 'door') ? d + 'N' : d);
  root.traverse((n) => { if (n.userData.steps) { n.matrixAutoUpdate = false; const k = n.userData.steps.map((s) => key(n, s.d)); nodes.push({ n, st: n.userData.steps, k, d: [...new Set(k)] }); } });
  return (S) => {
    const ch = new Set(); for (const k in S) if (S[k] !== was[k]) { ch.add(k); was[k] = S[k]; }
    if (ch.size) for (const { n, st, k, d } of nodes) if (d.some((q) => ch.has(q))) { n.matrix.identity(); st.forEach((s, i) => applyStep(n.matrix, s, S[k[i]] || 0)); n.matrixWorldNeedsUpdate = true; }
  };
}

// ---- paint: the livery is drawn by the shader in model space, so edges are sharp at any distance and any colour works
const liveryMat = (mat, uni, glsl) => {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uni);
    s.vertexShader = swap(swap(s.vertexShader, '#include <common>', '#include <common>\nvarying vec3 vLiv;'), '#include <begin_vertex>', '#include <begin_vertex>\nvLiv = position;');
    let f = swap(s.fragmentShader, '#include <common>', `#include <common>
      varying vec3 vLiv; uniform vec3 uMain, uSecond; uniform sampler2D uDecal; uniform float uCabin, uLogo; // night: uLogo
      float band( float d, float a, float b ) { float w = fwidth( d ) * 0.75 + 1e-5; return smoothstep( a - w, a + w, d ) * ( 1.0 - smoothstep( b - w, b + w, d ) ); }
      vec3 livery( vec3 c, vec3 p ) { ${glsl} }`);
    f = swap(f, '#include <map_fragment>', '#include <map_fragment>\n float litWin = 0.0;\n' + (uni.windows ? `{ float l = dot( diffuseColor.rgb, vec3( 0.333 ) ), k = floor( vLiv.z / 0.532 ); litWin = ( 1.0 - smoothstep( 0.16, 0.36, l ) ) * step( 1.7, abs( vLiv.x ) ) * step( abs( vLiv.y - ${uni.windows.toFixed(2)} ), 0.17 ) * step( -11.0, vLiv.z ) * step( vLiv.z, 11.6 ) * step( 0.2, fract( sin( k * 12.9898 + sign( vLiv.x ) * 7.0 ) * 43758.5453 ) ); }\n` : '') + ' diffuseColor.rgb = livery( diffuseColor.rgb, vLiv );');
    f = swap(f, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3( 1.0, 0.72, 0.4 ) * litWin * uCabin;'
      + '\n if ( uLogo > 0.0 && vLiv.y > 2.3 && vLiv.z > 11.0 ) { vec3 q = vec3( 3.4, 2.5, 18.6 ) - vec3( abs( vLiv.x ), vLiv.yz ); float r2 = dot( q, q ); totalEmissiveRadiance += diffuseColor.rgb * vec3( 1.0, 0.95, 0.86 ) * uLogo * ( q.x / sqrt( r2 ) ) / ( 1.0 + r2 * 0.09 ) * smoothstep( 2.3, 3.6, vLiv.y ); }');   // night: logo light on the fin
    s.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => glsl.length + '|' + !!uni.windows;
  return mat;
};
const SKY_FONT = '"Barlow Condensed", "Helvetica Neue", Arial, sans-serif';
// atlas: title (top half), registration (third quarter, left), tail emblem (right)
const a320Decals = (o) => { const [c, g] = canvas(2048, 1024); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
  g.letterSpacing = '14px'; g.font = `700 420px ${SKY_FONT}`; g.fillText(o.title || '', 1024, 268, 2000); g.letterSpacing = '6px'; g.font = `600 230px ${SKY_FONT}`; g.fillText(o.reg, 640, 700, 1240);
  const x = 1664, y = 800, R = 200; g.strokeStyle = '#fff'; g.lineWidth = 0.11 * R; g.beginPath(); g.arc(x, y, R * 0.52, Math.PI, 0); g.stroke();       // a sun over a horizon line
  g.fillRect(x - R, y + 0.07 * R, R * 2, 0.11 * R); g.fillRect(x - R * 0.7, y + 0.32 * R, R * 1.4, 0.085 * R); g.fillRect(x - R * 0.38, y + 0.53 * R, R * 0.76, 0.07 * R);
  for (let k = 0; k < 7; k++) { g.save(); g.translate(x, y); g.rotate(Math.PI + (k / 6) * Math.PI); g.fillRect(R * 0.68, -0.045 * R, R * 0.26, 0.09 * R); g.restore(); }
  const t = canvasTex(c, false); t.anisotropy = 16; return t; };
const A320_LIVERY = `
  float d = p.z + 16.57, s = p.x > 0.0 ? 1.0 : -1.0, ax = abs( p.x ), t = clamp( ( 2.62 - p.y ) / 4.1, 0.0, 1.0 );
  { float l = dot( c, vec3( 0.333 ) ); if ( ax > 1.6 && abs( p.y - 1.03 ) < 0.2 && p.z > -11.5 && p.z < 11.7 ) c *= mix( 0.16, 1.0, smoothstep( 0.16, 0.36, l ) ); }        // cabin glass is dark by day
  if ( ax > 16.3 ) return c * mix( uMain, vec3( 1.0 ), 0.0 );                                          // wing tip fences
  float arc = atan( p.y - 0.60, max( ax, 0.02 ) ) * 2.02;
  float e = 5.4 * pow( t, 1.55 );
  c = mix( c, c * vec3( 0.66, 0.70, 0.73 ), 1.0 - smoothstep( -0.006, 0.006, p.y - mix( -1.9, -1.02, smoothstep( 0.0, 7.0, d ) ) ) );       // grey belly
  float dd = d - e;
  c = mix( c, c * uSecond, band( dd, 26.45, 26.8 ) ); c = mix( c, c * uMain, band( dd, 25.9, 26.15 ) ); c = mix( c, c * uMain, band( dd, 27.0, 99.0 ) );
  c = mix( c, uSecond, 0.34 * band( dd, 28.6, 29.5 ) * step( p.y, 2.62 ) );
  if ( p.y > 2.6 && d > 28.0 ) {                                                                       // fin: two rising waves and the emblem
    float w = p.y - 2.2 - 5.2 * pow( clamp( ( p.z - 13.2 ) / 7.6, 0.0, 2.0 ), 2.4 );
    c = mix( c, uSecond * 0.92, band( w, 0.15, 0.47 ) ); c = mix( c, uSecond, 0.38 * band( w, -1.05, -0.12 ) );
    vec2 q = vec2( - s * ( p.z - 18.05 ), p.y - 6.35 ) / 0.98;
    if ( max( abs( q.x ), abs( q.y ) ) < 1.1 ) c = mix( c, vec3( 0.93 ), texture2D( uDecal, vec2( 1664.0 + q.x * 200.0, 1024.0 - 800.0 + q.y * 200.0 ) / vec2( 2048.0, 1024.0 ) ).a );
  }
  vec2 q = vec2( ( - s * ( p.z + 5.35 ) ) / 5.6 + 0.5, ( arc - 1.36 ) / 1.4 + 0.5 );
  if ( q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && d < 20.0 ) c = mix( c, uMain, texture2D( uDecal, vec2( q.x, 0.5 + q.y * 0.5 ) ).a );
  q = vec2( ( - s * ( p.z - 8.3 ) ) / 2.5 + 0.5, ( arc + 0.62 ) / 0.72 + 0.5 );
  if ( q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 ) c = mix( c, vec3( 0.02, 0.025, 0.03 ), texture2D( uDecal, vec2( q.x * 0.625, 0.18 + q.y * 0.27 ) ).a );
  return c;`;
// C172: one side view for each side (upper half = left side), z -2.25..6.15, y -1.0..1.3
const C172_BOX = { z0: -2.25, w: 8.4, y0: -1.0, h: 2.3 };
function c172Decals(o) {
  const S = scheme(o.livery), W = 4096, H = 1024, [c, g] = canvas(W, H * 2), B = C172_BOX;
  for (const side of [0, 1]) {
    const X = (z) => (side ? 1 - (z - B.z0) / B.w : (z - B.z0) / B.w) * W, Y = (y) => side * H + (1 - (y - B.y0) / B.h) * H;
    const shape = (top, bot, col) => { const T = pchip(top.map((p) => p[0]), top.map((p) => p[1])), K = pchip(bot.map((p) => p[0]), bot.map((p) => p[1])), a = top[0][0], b = top[top.length - 1][0]; g.fillStyle = col; g.beginPath();
      for (const z of range(a, b, 160)) g.lineTo(X(z), Y(T(z))); for (const z of range(b, a, 160)) g.lineTo(X(z), Y(K(z))); g.closePath(); g.fill(); };
    shape([[-2.25, -0.03], [-1.2, 0.02], [0.4, -0.02], [2.4, 0.045], [4.0, 0.19], [5.0, 0.42], [6.15, 0.80]], [[-2.25, -1], [-1.5, -0.86], [-0.6, -0.33], [1.2, -0.17], [3.2, -0.01], [4.6, 0.13], [6.15, 0.36]], S.mainCss);
    shape([[-2.25, 0.02], [-1.2, 0.07], [0.4, 0.035], [2.4, 0.095], [4.0, 0.24], [5.0, 0.48], [6.15, 0.88]], [[-2.25, -0.005], [-1.2, 0.045], [0.4, 0.01], [2.4, 0.07], [4.0, 0.215], [5.0, 0.45], [6.15, 0.84]], '#2a2e34');
    g.fillStyle = S.mainCss; g.beginPath(); g.moveTo(X(4.9), Y(1.02)); g.lineTo(X(6.15), Y(1.10)); g.lineTo(X(6.15), Y(1.3)); g.lineTo(X(4.9), Y(1.3)); g.fill();                              // fin cap
    g.save(); g.translate(X(3.05), Y(-0.17)); g.scale(1, (H / B.h) / (W / B.w)); g.rotate(side ? 0.06 : -0.06); g.font = `700 ${0.27 * W / B.w}px ${SKY_FONT}`; g.letterSpacing = '6px'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#23272c'; g.fillText(o.reg, 0, 0); g.restore();
  }
  const t = canvasTex(c); t.anisotropy = 16; return t;
}
const C172_LIVERY = `
  float ax = abs( p.x );
  if ( ax > 1.9 ) {                                                                                     // wing tips
    float k = ax - 4.92 - 0.17 * ( p.z + 0.2 );
    if ( p.z < 3.0 ) { c = mix( c, c * uMain, band( k, 0.0, 9.0 ) ); c = mix( c, vec3( 0.025 ), band( k, -0.07, -0.035 ) ); }
    return c;
  }
  if ( p.z < 3.0 && ( p.y > 0.46 || ax > 0.56 || p.y < - 0.76 ) ) return c;                             // roof, struts, wheel fairings
  vec2 q = vec2( ( p.z + 2.25 ) / 8.4, ( p.y + 1.0 ) / 2.3 );
  vec4 m = textureGrad( uDecal, p.x > 0.0 ? vec2( 1.0 - q.x, q.y * 0.5 ) : vec2( q.x, 0.5 + q.y * 0.5 ), dFdx( q ) * vec2( 1.0, 0.5 ), dFdy( q ) * vec2( 1.0, 0.5 ) );     // no mip jump on the centre line
  return mix( c, m.rgb / max( m.a, 0.001 ) * mix( 1.0, c.g, 0.7 ), m.a );`;

const std = (o) => new THREE.MeshStandardMaterial(o);
// PBR values for each material of the GLB files. src carries the textures.
function hdMats(type, o) {
  const S = scheme(o.livery);
  return memo(`hd|${type}|${S.mainCss}|${S.secondCss}|${o.reg}|${o.title}`, () => {
    const jet = type === 'a320', uni = { uMain: { value: S.main }, uSecond: { value: S.second }, uDecal: { value: jet ? a320Decals(o) : c172Decals(o) }, uCabin: { value: 0 }, uLogo: { value: 0 } };   // night: uLogo
    const liv = (m, windows) => { const u = { ...uni }; if (windows) Object.defineProperty(u, 'windows', { value: windows, enumerable: false }); return liveryMat(m, u, jet ? A320_LIVERY : C172_LIVERY); };
    const N = new THREE.Vector2(0.8, 0.8), out = {}, make = {
      paint: (t) => liv(gloss({ ...t, normalScale: N, roughness: 0.42 }), jet && 1.03), tail: (t) => liv(gloss({ ...t, normalScale: N, roughness: 0.42 })),
      wing: (t) => (jet ? std({ ...t, normalScale: N, roughness: 0.42, metalness: 0.08 }) : liv(gloss({ ...t, normalScale: N, roughness: 0.45 }))),
      slat: (t) => std({ ...t, normalScale: N, roughness: 0.34, metalness: 0.45 }), pylon: (t) => std({ ...t, roughness: 0.45 }),
      engine: (t) => { const m = gloss({ ...t, normalScale: N, roughness: 0.4 }); m.color.copy(S.main); return m; },
      lip: () => std({ color: 0xd9dbde, roughness: 0.2, metalness: 1 }), hot: (t) => std({ ...t, roughness: 0.42, metalness: 0.55 }), fan: (t) => std({ ...t, color: C('#ffffff').multiplyScalar(3), roughness: 0.36, metalness: 0.65 }),
      blur: (t) => std({ ...t, color: C('#ffffff').multiplyScalar(2.2), roughness: 0.5, metalness: 0.4, transparent: true, depthWrite: false }),
      static: (t) => std({ ...t, roughness: 0.8 }), gear: (t) => std({ ...t, roughness: 0.5, metalness: 0.08 }), placard: (t) => std({ ...t, roughness: 0.5, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      glass: () => (jet ? new THREE.MeshPhysicalMaterial({ color: 0x0b0f14, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03 }) : glassMat(0.3, { side: THREE.DoubleSide })),
      lens: () => std({ color: 0x9aa4aa, roughness: 0.08, metalness: 0.1 }), metal: () => std({ color: 0x9a9da1, roughness: 0.38, metalness: 0.8 }),
      parts: (t) => std({ ...t, roughness: 0.5, metalness: 0.05 }), tyre: (t) => std({ ...t, roughness: 0.78 }), prop: (t) => std({ ...t, color: C('#ffffff').multiplyScalar(5), roughness: 0.42, metalness: 0.2 }), chrome: () => std({ color: 0xc9ccd0, roughness: 0.25, metalness: 0.9 }), black: () => std({ color: 0x050505, roughness: 0.9 }),
      cabin: (t) => std({ ...t, roughness: 0.85, color: 0xb9b9b9 }), cabinPanel: (t) => std({ ...t, roughness: 0.7, color: 0x909090 }),
    };
    return Object.assign((src) => (out[src.name] ??= (() => { const t = {}; for (const k of ['map', 'normalMap']) if (src[k]) { t[k] = src[k]; src[k].anisotropy = 8; } if (!make[src.name]) return src; const m = make[src.name](t); if (!jet) m.side = THREE.DoubleSide; m.name = src.name; return m; })()), { uni });
  });
}

const HD_EYE = { a320: V(-0.45, 1.282, -13.963), c172: V(-0.21, 0.465, 0.28) };     // pilot's eye of the source model, in the GLB's space
const HD_LAMPS = {
  a320: [[['beacon', 0, 2.71, -1.35, 0xff2a1a, 1.3], ['beacon', 0, -1.85, -1.75, 0xff2a1a, 1.3], ['nav', -16.72, 1.0, 4.14, 0xff2a1a, 0.8], ['nav', 16.72, 1.0, 4.14, 0x22ff55, 0.8], ['nav', 0, 1.60, 21.0, 0xffffff, 0.8], ['strobe', -16.74, 1.0, 4.36, 0xffffff, 2.2], ['strobe', 16.74, 1.0, 4.36, 0xffffff, 2.2], ['strobe', 0, 1.80, 20.98, 0xffffff, 1.8],
    ['landing', -2.24, -0.98, 0.12, 0xfff3dc, 1.9], ['landing', 2.24, -0.98, 0.12, 0xfff3dc, 1.9], ['taxi', -0.13, -1.55, -11.75, 0xfff3dc, 0.8, 1], ['taxi', 0.13, -1.55, -11.75, 0xfff3dc, 0.8, 1]], 0.035, { p: V(0, -2, -12.4), dir: V(0, -0.045, -1).normalize(), intensity: 420, distance: 600, angle: 0.3 }],
  c172: [[['beacon', 0, 1.215, 5.45, 0xff2a1a, 0.55], ['nav', -5.462, 0.675, 0.09, 0xff2a1a, 0.32], ['nav', 5.462, 0.685, 0.09, 0x22ff55, 0.32], ['nav', 0, 1.125, 6.03, 0xffffff, 0.3], ['strobe', -5.462, 0.675, 0.16, 0xffffff, 0.9], ['strobe', 5.462, 0.685, 0.16, 0xffffff, 0.9], ['landing', -2.876, 0.66, -0.115, 0xfff3dc, 0.8], ['taxi', -2.771, 0.65, -0.115, 0xfff3dc, 0.6]], 0.016, { p: V(-2.9, 0.6, -0.5), dir: V(0.03, -0.07, -1).normalize(), intensity: 160, distance: 260, angle: 0.3 }],
};
function hdExterior(type, g, o) {
  const jet = type === 'a320', root = g.scene.clone(true), mats = hdMats(type, o), info = g.scene.children[0].userData, base = info.base, byMat = {}, cabinMeshes = [];
  root.traverse((m) => {
    if (!m.isMesh) return;
    const k = m.material.name; m.material = mats(m.material); (byMat[k] ??= []).push(m);
    const see = ['placard', 'blur', 'glass', 'lens'].includes(k); m.castShadow = !see && m.geometry.boundingSphere.radius > (jet ? 0.62 : 0.2); /* links and rods are too thin for the shadow map */ m.receiveShadow = !see || k === 'placard'; if (k === 'placard') m.renderOrder = 1; if (k === 'glass') m.renderOrder = 2;
    if (k === 'cabin' || k === 'cabinPanel' || (k === 'glass' && !jet)) { m.castShadow = false; cabinMeshes.push(m); }      // from inside, the flight deck file takes over
  });
  const move = rig(root), [defs, lens, spot] = HD_LAMPS[type], ctx = new Ctx(false); ctx.root = root;
  const lights = makeLights(ctx, defs.map(([k, x, y, z, c, size, gear]) => ({ k, p: V(x, y, z), c, size, gear: !!gear })), lens, spot);
  const inBay = [], acts = []; root.traverse((n) => { const st = n.userData.steps; if (!st) return; if (st.some((s) => s.d === 'gear' || s.d === 'door') && n.children.every((m) => !['paint', 'static'].includes(m.material.name))) inBay.push(n); if (/^SpoilerActuator/.test(n.name)) acts.push(n); });
  const fx = (jet ? [V(-5.63, -1.5, -2.2), V(5.63, -1.5, -2.2)] : [V(0, 0.05, -1.5)]).map((p) => makeFx(root, p, jet ? 1.6 : 0.6)), fans = [0, 0]; let clock = 0, llt = null, inside = false;
  let disc = null; const prop = byMat.prop?.[0];
  if (!jet) { disc = new THREE.Mesh(new THREE.CircleGeometry(0.95, 64), new THREE.MeshBasicMaterial({ map: propBlurTex(), transparent: true, depthWrite: false, side: THREE.DoubleSide })); disc.position.set(0, 0.098, -1.87); disc.renderOrder = 3; root.add(disc); }
  const blurs = (byMat.blur || []).sort((a, b) => a.geometry.boundingSphere.center.x - b.geometry.boundingSphere.center.x); blurs.forEach((m) => { m.material = m.material.clone(); m.renderOrder = 3; });
  const S = {};
  return {
    root, cabin: null,
    setInside(on) { inside = ctx.inside = on; /* night: the lamps outside do not light the cockpit */ root.position.copy(on ? eyeShift[type] : ORIGIN); for (const m of cabinMeshes) m.visible = !on; this.cabin?.setView(on); },
    update(s, dt) {
      const t = s.time ?? (clock += dt), a = clamp(s.aileron || 0, -1, 1), e = clamp(s.elevator || 0, -1, 1), comp = s.gearComp || [], max = jet ? 0.5 : 0.22;
      for (let i = 0; i < 3; i++) S['comp' + i] = base[i] + clamp(comp[i] || 0, 0, max);
      S.steer = s.steer || 0; S.wheel = s.wheelRot || 0; S.flaps = clamp(s.flaps || 0);
      if (jet) {
        const g = clamp(s.gear ?? 1);
        S.gear = g; S.door = smooth(g / 0.16) * smooth((1 - g) / 0.16);                       // doors open first, the legs travel, the doors close
        const gN = clamp(s.gearNose ?? g); S.gearN = gN; S.doorN = smooth(gN / 0.16) * smooth((1 - gN) / 0.16);
        S.elev = -(e > 0 ? e * 30 : e * 17); S.stab = -(s.trim || 0) * 6; S.rudder = clamp(s.rudder || 0, -1, 1) * 25; S.ailL = a * 25; S.ailR = -a * 25;
        S.slats = lookup([[0, 0], [0.286, 0.667], [0.43, 0.815], [0.6, 0.815], [1, 1]], S.flaps);
        const sp = clamp(s.spoilers || 0) * 45; for (let i = 1; i < 6; i++) { S['sp_l' + i] = Math.max(sp, i > 1 ? clamp((-a - 0.15) / 0.85) * 30 : 0); S['sp_r' + i] = Math.max(sp, i > 1 ? clamp((a - 0.15) / 0.85) * 30 : 0); }        // spoilers 2-5 help the ailerons
        S.rev = clamp(s.reverse || 0);
        const L = s.lights?.landing ? 1 : 0; llt = llt === null ? L : clamp(llt + Math.sign(L - llt) * Math.min(dt / 4, Math.abs(L - llt))); S.llt = llt;                 // the lamps swing out of the wing
        for (let i = 0; i < 2; i++) { const n = clamp(s.engines?.[i]?.n || 0); fans[i] = (fans[i] + n * 45 * dt) % (Math.PI * 2); S['fan' + i] = fans[i]; if (blurs[i]) { blurs[i].material.opacity = 0.9 * smooth((n - 0.05) / 0.3); blurs[i].visible = n > 0.05; } }
        for (const n of inBay) n.visible = (/^NLG/.test(n.name) ? S.gearN : g) > 0.01; for (const n of acts) n.visible = S.sp_l2 + S.sp_r2 > 0.1;
      } else {
        S.ail = a; S.elev = -e; S.rudder = clamp(s.rudder || 0, -1, 1); S.prop = s.propAngle || 0;
        const rpm = s.propRpm || 0; prop.visible = rpm < 420; disc.visible = rpm > 250; disc.material.opacity = (0.3 + 0.7 * clamp((rpm - 250) / 500)) * (inside ? 0.26 : 0.6); disc.material.color.setScalar(s.night ? 0.08 : 1); disc.rotation.z = -S.prop * 0.13;
      }
      move(S); lights(s.lights, t, s.night, (s.gearNose ?? s.gear ?? 1) > 0.9);   // the lamps on the gear are on the nose leg
      mats.uni.uCabin.value = s.lights?.cabin ? (s.night ? 0.85 : 0.02) : 0;
      mats.uni.uLogo.value = jet && s.night && s.lights?.nav ? 0.62 : 0;      // night: logo lights in the tailplane shine on the fin (NAV & LOGO switch)
      fx.forEach((f, i) => f(s.engines && s.engines[i], t)); if (inside) this.cabin?.update(s);
    },
  };
}
const ORIGIN = V(), eyeShift = Object.fromEntries(Object.keys(HD_EYE).map((k) => [k, V(...bodyToThree(AIRCRAFT[k].eye)).sub(HD_EYE[k])]));

// ---- flight deck of the artist-made model. Same drawing method as the procedural cabin; the share of window light in each
// vertex (_SKY) was traced by dev/aircraft-build/bake.mjs with two bounces.
const HD_CABIN = {
  a320: { glow: { color: '#ffd2a8', at: V(0, 1.2, -14.45), night: 1.3, day: 0.1 }, lit: 0.8, sky: [0.3, 6.5],
    mats: { main: { labels: true, lift: 0.72, roughness: 0.72 }, other: { labels: true, lift: 0.62, roughness: 0.78 }, buttons: { lift: 0.85, roughness: 0.5 }, leather: { lift: 0.82, roughness: 0.8 }, fabric: { roughness: 0.95, color: 0x9a9da8 }, black: { color: 0x0c0d10, roughness: 0.25 } } },
  c172: { glow: { color: '#ffd8b4', at: V(0, 0.15, -0.35), night: 0.7, day: 0.03 }, lit: 0.8, sky: [0.2, 3.2],
    mats: { trim: { roughness: 0.88, color: 0xfff3e8 }, panel: { labels: true, roughness: 0.62 }, yoke: { roughness: 0.55 }, yokeB: { roughness: 0.4 }, pedal: { roughness: 0.6 }, black: { color: 0x191a1c, roughness: 0.75 } } },
};
function hdCockpit(type, g, hd) {
  const D = HD_CABIN[type], { group: src, mats, uni, pane } = memo('hdcabin|' + type, () => {
    const info = g.scene.children[0].userData, wins = info.wins.map((w) => w.map((p) => V(...p))), eye = V(...info.eye), uni = { uWin: { value: null }, uLit: { value: 0 }, uGlow: { value: 0 }, uGlowC: { value: C(D.glow.color) }, uGlowP: { value: D.glow.at } };
    const mid = wins.flat().reduce((a, p) => a.add(p), V()).multiplyScalar(1 / 24);
    for (const w of wins) if (w[0].clone().sub(mid).cross(w[1].clone().sub(mid)).dot(w[0].clone().add(w[2]).multiplyScalar(0.5).sub(mid)) < 0) w.reverse();
    uni.uWin.value = wins.flat();
    const mats = {}; g.scene.traverse((m) => {
      if (!m.isMesh) return;
      const a = m.geometry.attributes._sky, out = new Float32Array(a.count); for (let i = 0; i < a.count; i++) { const e = a.getX(i); out[i] = D.sky[0] + D.sky[1] * e * e * 0.7; }
      m.geometry.deleteAttribute('_sky'); m.geometry.setAttribute('aSky', new THREE.BufferAttribute(out, 1));
      const s = m.material; mats[s.name] ??= cabinMat({ map: s.map, normalMap: s.normalMap, ...D.mats[s.name] }, uni); if (s.map) { s.map.anisotropy = 8; if (s.name === 'fabric') s.map.repeat.set(3, 3); }
    });
    return { group: g.scene, mats, uni, pane: new THREE.Mesh(merge(wins.map((w) => paneOf(w, eye, 1.03))), paneMat()) };
  });
  const group = src.clone(true), glass = pane.clone(), eye = HD_EYE[type], list = []; group.traverse((m) => { if (m.isMesh) { m.material = mats[m.material.name]; list.push(m); } });
  group.visible = false;      // it draws over everything (depth clear): never before setView says that the camera is inside
  group.add(glass); list.push(glass); hd.root.add(group);
  list.forEach((m, i) => { m.renderOrder = 1000 + i; m.frustumCulled = false; m.castShadow = m.receiveShadow = false; });
  list[0].onBeforeRender = (renderer) => { renderer.state.buffers.depth.setMask(true); renderer.clearDepth(); };
  group.scale.setScalar(CABIN_SCALE); group.position.copy(eye).multiplyScalar(1 - CABIN_SCALE);
  const move = rig(group), S = {};
  return hd.cabin = {
    setView(on) { group.visible = on; },
    update(s) {
      const power = s.lights?.cabin !== false; S.elevator = clamp(s.elevator || 0, -1, 1); S.aileron = clamp(s.aileron || 0, -1, 1); move(S);
      uni.uGlow.value = power ? (s.night ? D.glow.night : D.glow.day) : 0; uni.uLit.value = power && s.night ? D.lit : 0; glass.material.opacity = s.night ? 0.06 : 1;
    },
  };
}

// ====================================================================== public API
// Resolves to true when the artist-made model of this type is loaded, to false when it is not available. Nothing has to wait for it.
export const aircraftReady = (type) => loadGLB(type).p.then(() => true, () => false);
if (typeof document !== 'undefined') for (const t of Object.keys(HD_EYE)) aircraftReady(t).then((ok) => ok && loadGLB(t + '-cockpit').p.catch(() => {}));          // start at once, in the background: the outside, then the flight deck

// type: 'c172' | 'a320'. opts: { livery: { primary, accent }, reg, lowDetail, title (a320 fuselage name) }
// Returns a THREE.Group with userData.update(s, dt), userData.eye, userData.setCockpitView(bool).
export function createAircraftModel(type, opts = {}) {
  const D = AIRCRAFT[type];
  if (!D) throw new Error(`createAircraftModel: unknown aircraft type "${type}"`);
  const o = { livery: { ...DEFAULT_LIVERY[type], ...(opts.livery || {}) }, reg: opts.reg || D.reg, title: opts.title ?? 'SKYHAVEN' };
  const group = new THREE.Group();
  group.name = `aircraft-${type}`;
  Object.assign(group.userData, { type, eye: V(...bodyToThree(D.eye)), update() {}, setCockpitView() {} });
  const procedural = (low) => { const ctx = new Ctx(low), anim = (type === 'c172' ? buildC172 : buildA320)(ctx, o); ctx.finish(); if (ctx.regMesh) ctx.root.add(ctx.regMesh); return { root: ctx.root, update: anim.update, setInside: anim.setCockpitView }; };
  if (opts.lowDetail) {                              // parked aircraft / traffic share geometry and materials
    const list = memo(`low|${type}|${o.livery.primary}|${o.livery.accent}|${o.reg}|${o.title}`, () => procedural(true).root.children.map((m) => [m.geometry, m.material, m.renderOrder]));
    for (const [g, m, ro] of list) { const mesh = new THREE.Mesh(g, m); mesh.renderOrder = ro; mesh.castShadow = mesh.receiveShadow = !m.transparent; group.add(mesh); }
    return group;
  }
  let stand = null, hd = null, cabin = null, inside = false, now = null, last = {};
  // stand-in (procedural) until the GLB is there; inside the cockpit until the flight deck GLB is there too
  const pick = () => {
    const use = hd && (!inside || cabin) ? hd : (stand ??= procedural(false));
    if (use !== now) { if (now) group.remove(now.root); group.add(use.root); now = use; if (hd && cabin && stand) { stand.root.traverse((m) => m.isMesh && m.geometry.dispose()); stand = null; } }
    now.setInside(inside); now.update(last, 0);
  };
  const ready = () => { hd = hdExterior(type, glb[type].g, o); };
  // a file that comes while the player sits inside changes nothing on the screen: the next view change shows it
  const late = () => { if (!inside) pick(); };
  if (glb[type]?.g) ready(); else loadGLB(type).p.then(() => { ready(); if (inside) needCabin(); late(); }, () => {});
  const needCabin = () => { if (!hd || cabin) return; const name = type + '-cockpit', fit = () => { cabin = hdCockpit(type, glb[name].g, hd); }; if (glb[name]?.g) fit(); else loadGLB(name).p.then(() => { if (!cabin) { fit(); late(); } }, () => {}); };
  group.userData.update = (s = {}, dt = 0) => { last = s; now.update(s, dt); };
  group.userData.setCockpitView = (on) => { inside = !!on; if (inside) needCabin(); pick(); };
  pick();
  return group;
}
