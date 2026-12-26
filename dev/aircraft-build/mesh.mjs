// Geometry helpers: triangulation, crease-angle normals, hidden-triangle removal, 4x4 maths. No dependencies.
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(...a), norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// ---- 4x4, column-major like three.js
export const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
export const mm = (a, b) => { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
export const mp = (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
export const trans = (v) => { const m = ident(); m[12] = v[0]; m[13] = v[1]; m[14] = v[2]; return m; };
export const rotAbout = (ax, c, deg) => { const a = (deg * Math.PI) / 180, s = Math.sin(a), k = Math.cos(a), t = 1 - k, [x, y, z] = norm(ax);
  const m = [t * x * x + k, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + k, t * y * z + s * x, 0, t * x * z + s * y, t * y * z - s * x, t * z * z + k, 0, 0, 0, 0, 1];
  const q = mp(m, c); m[12] = c[0] - q[0]; m[13] = c[1] - q[1]; m[14] = c[2] - q[2]; return m; };
// rigid transform that takes frame (o0, x0, n0) to (o1, x1, n1)
export const frameTo = (o0, x0, n0, o1, x1, n1) => { const B = (x, n) => { x = norm(x); const y = norm(cross(n, x)); return [x, y, cross(x, y)]; }, a = B(x0, n0), b = B(x1, n1), m = ident();
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[c * 4 + r] = b[0][r] * a[0][c] + b[1][r] * a[1][c] + b[2][r] * a[2][c];
  const q = mp(m, o0); m[12] = o1[0] - q[0]; m[13] = o1[1] - q[1]; m[14] = o1[2] - q[2]; return m; };
export const quat = (m) => { const t = m[0] + m[5] + m[10]; let q; if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(m[6] - m[9]) / s, (m[8] - m[2]) / s, (m[1] - m[4]) / s, s / 4]; }
  else if (m[0] > m[5] && m[0] > m[10]) { const s = Math.sqrt(1 + m[0] - m[5] - m[10]) * 2; q = [s / 4, (m[4] + m[1]) / s, (m[8] + m[2]) / s, (m[6] - m[9]) / s]; }
  else if (m[5] > m[10]) { const s = Math.sqrt(1 + m[5] - m[0] - m[10]) * 2; q = [(m[4] + m[1]) / s, s / 4, (m[9] + m[6]) / s, (m[8] - m[2]) / s]; }
  else { const s = Math.sqrt(1 + m[10] - m[0] - m[5]) * 2; q = [(m[8] + m[2]) / s, (m[9] + m[6]) / s, s / 4, (m[1] - m[4]) / s]; } return q; };

const newell = (P) => { let n = [0, 0, 0]; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; n = add(n, [(a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])]); } return n; };
function earcut(P, n) { // indices of triangles of a simple polygon with normal n
  if (P.length === 3) return [[0, 1, 2]];
  const I = P.map((_, i) => i), out = [], c = (a, b, d) => dot(cross(sub(P[b], P[a]), sub(P[d], P[a])), n);
  while (I.length > 3) {
    let k = -1, best = -Infinity;
    for (let i = 0; i < I.length; i++) {
      const a = I[(i + I.length - 1) % I.length], b = I[i], d = I[(i + 1) % I.length], ar = c(a, b, d);
      if (ar <= 1e-14) continue;
      if (I.some((q) => q !== a && q !== b && q !== d && c(a, b, q) > 0 && c(b, d, q) > 0 && c(d, a, q) > 0)) continue;
      const e = len(sub(P[d], P[a])), score = ar / (e * e + 1e-12); if (score > best) { best = score; k = i; }
    }
    if (k < 0) k = 0;
    out.push([I[(k + I.length - 1) % I.length], I[k], I[(k + 1) % I.length]]); I.splice(k, 1);
  }
  out.push(I); return out;
}
// AC3D objects -> triangles [{ p:[3], uv:[3], n:[3], obj, mat }]. xf maps file points to model space (a rotation + shift).
export function triangles(objs, xf, opt = {}) {
  const faces = [], at = new Map(), tris = [], key = (p) => Math.round(p[0] * 2e4) + ',' + Math.round(p[1] * 2e4) + ',' + Math.round(p[2] * 2e4);
  for (const o of objs) {
    const V = o.v.map(xf), K = V.map(key), crease = Math.cos((Math.min(opt.maxCrease ?? 60, opt.crease?.(o) ?? o.crease) * Math.PI) / 180);
    for (const s of o.s) {
      if ((s.flags & 15) !== 0 || s.refs.length < 3) continue;
      const R = s.refs.filter((r, i) => r[0] !== s.refs[(i + 1) % s.refs.length][0]); if (R.length < 3) continue;
      const P = R.map((r) => V[r[0]]), nn = newell(P), a = len(nn); if (a < 1e-10) continue;
      const f = { o, s, R, P, n: mul(nn, 1 / a), w: a, smooth: !!(s.flags & 16), crease }; faces.push(f);
      for (const r of R) { const k = (opt.pool?.(o) ?? o.name) + '|' + K[r[0]]; let l = at.get(k); if (!l) at.set(k, (l = [])); if (!l.includes(f)) l.push(f); }
      f.K = R.map((r) => (opt.pool?.(o) ?? o.name) + '|' + K[r[0]]);
    }
  }
  for (const f of faces) {
    const N = f.K.map((k) => { if (!f.smooth) return f.n; let n = [0, 0, 0]; for (const g of at.get(k)) if (g.smooth && (g === f || dot(g.n, f.n) > f.crease)) n = add(n, mul(g.n, Math.sqrt(g.w))); return norm(n); });
    const uv = f.R.map((r) => [r[1] * f.o.rep[0] + f.o.off[0], 1 - (r[2] * f.o.rep[1] + f.o.off[1])]);
    for (const [a, b, c] of earcut(f.P, f.n)) tris.push({ p: [f.P[a], f.P[b], f.P[c]], n: [N[a], N[b], N[c]], uv: [uv[a], uv[b], uv[c]], obj: f.o, mat: f.s.mat, two: !!(f.s.flags & 32), fn: f.n });
  }
  return tris;
}
// Software z-buffer: marks t.seen for every triangle that wins at least one pixel. cams: [{ m: (p)=>[x,y,depth] in 0..1 or null, persp }]
export function markSeen(tris, project, N, zb = new Float32Array(N * N), ib = new Int32Array(N * N)) {
  zb.fill(Infinity); ib.fill(-1);
  for (let i = 0; i < tris.length; i++) for (const poly of project(tris[i])) for (let k = 2; k < poly.length; k++) {
    const [a, b, c] = [poly[0], poly[k - 1], poly[k]], ax = a[0] * N, ay = a[1] * N, bx = b[0] * N, by = b[1] * N, cx = c[0] * N, cy = c[1] * N;
    const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (Math.abs(d) < 1e-9) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), x1 = Math.min(N - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)), y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), y1 = Math.min(N - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5, u = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / d, v = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / d, w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) continue;
      const z = u * a[2] + v * b[2] + w * c[2], q = y * N + x; if (z < zb[q]) { zb[q] = z; ib[q] = i; }
    }
  }
  for (let q = 0; q < N * N; q++) if (ib[q] >= 0) tris[ib[q]].seen = (tris[ib[q]].seen || 0) + 1;
}
export const orthoCam = (dir, mid, R) => { const f = norm(dir), r = norm(Math.abs(f[1]) > 0.95 ? cross(f, [1, 0, 0]) : cross(f, [0, 1, 0])), u = cross(r, f); return (t) => [t.p.map((p) => { const q = sub(p, mid); return [0.5 + dot(q, r) / (2 * R), 0.5 + dot(q, u) / (2 * R), dot(q, f)]; })]; };
// one 90 degree cube face seen from eye; depth is 1/z based so that it is linear on screen
export const cubeCam = (eye, f, up, near = 0.02) => { const r = cross(f, up); return (t) => {
  let P = t.p.map((p) => { const q = sub(p, eye); return [dot(q, r), dot(q, up), dot(q, f)]; }), out = [];
  for (let i = 0; i < 3; i++) { const a = P[i], b = P[(i + 1) % 3], A = a[2] > near, B = b[2] > near; if (A) out.push(a); if (A !== B) { const k = (near - a[2]) / (b[2] - a[2]); out.push(add(a, mul(sub(b, a), k))); } }
  return out.length < 3 ? [] : [out.map(([x, y, z]) => [0.5 + x / (2 * z), 0.5 + y / (2 * z), -1 / z])]; }; };
export const sphere = (n) => Array.from({ length: n }, (_, i) => { const y = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [Math.cos(a) * r, y, Math.sin(a) * r]; });

// Rounds off coarse curves (Phong tessellation): an edge is split only where the smooth surface leaves it by more than tol metres.
// The choice and the new point belong to the edge, not to the triangle, so no cracks open.
// With edge every edge longer than that is cut in half instead (used before the light bake).
export function smoothOut(tris, tol, use = () => true, passes = 2, edge = 0) {
  const K = (p) => Math.round(p[0] * 2e4) + ',' + Math.round(p[1] * 2e4) + ',' + Math.round(p[2] * 2e4);
  for (let pass = 0; pass < passes; pass++) {
    const E = new Map(), ek = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
    for (const t of tris) { t.K = t.p.map(K); const ok = use(t); for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, a = t.p[i], b = t.p[j], m = mul(add(a, b), 0.5), pa = sub(m, mul(t.n[i], dot(sub(m, a), t.n[i]))), pb = sub(m, mul(t.n[j], dot(sub(m, b), t.n[j]))), d = mul(sub(mul(add(pa, pb), 0.5), m), 0.75), k = ek(t.K[i], t.K[j]);
      let e = E.get(k); if (!e) E.set(k, (e = { m, l: len(sub(a, b)), d: [0, 0, 0], n: 0, ok: true })); e.d = add(e.d, d); e.n++; e.ok &&= ok; } }
    for (const e of E.values()) { e.d = mul(e.d, 1 / e.n); e.cut = edge ? e.ok && e.l > edge : e.ok && len(e.d) > tol && len(e.d) < 0.3; e.p = edge ? e.m : add(e.m, e.d); }
    const out = [];
    for (const t of tris) {
      const e = [0, 1, 2].map((i) => E.get(ek(t.K[i], t.K[(i + 1) % 3]))), n = e.filter((x) => x.cut).length;
      if (!n) { out.push(t); continue; }
      const V = [0, 1, 2].map((i) => ({ p: t.p[i], n: t.n[i], uv: t.uv[i] })), M = e.map((x, i) => x.cut && { p: x.p, n: norm(add(V[i].n, V[(i + 1) % 3].n)), uv: [(V[i].uv[0] + V[(i + 1) % 3].uv[0]) / 2, (V[i].uv[1] + V[(i + 1) % 3].uv[1]) / 2] });
      const put = (a, b, c) => out.push({ ...t, p: [a.p, b.p, c.p], n: [a.n, b.n, c.n], uv: [a.uv, b.uv, c.uv] });
      if (n === 3) { put(V[0], M[0], M[2]); put(M[0], V[1], M[1]); put(M[2], M[1], V[2]); put(M[0], M[1], M[2]); }
      else if (n === 1) { const i = e.findIndex((x) => x.cut), a = V[i], b = V[(i + 1) % 3], c = V[(i + 2) % 3]; put(a, M[i], c); put(M[i], b, c); }
      else { const i = e.findIndex((x) => !x.cut), a = V[i], b = V[(i + 1) % 3], c = V[(i + 2) % 3], m1 = M[(i + 1) % 3], m2 = M[(i + 2) % 3]; put(m1, c, m2); put(a, b, m1); put(a, m1, m2); }
    }
    tris = out;
  }
  return tris;
}
