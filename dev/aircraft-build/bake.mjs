// Light bake for the cockpits: how much sky light reaches each vertex through the windows, with two bounces off the trim.
import { Worker, isMainThread, workerData } from 'node:worker_threads'; import os from 'node:os'; import { fileURLToPath } from 'node:url';
import { sub, cross, dot, norm, add, mul } from './mesh.mjs';
// bounding volume tree over triangles; hit(o, d) -> index of the nearest triangle or -1
export function tree(tris) {
  const n = tris.length, id = Uint32Array.from({ length: n }, (_, i) => i), C = tris.map((t) => [0, 1, 2].map((k) => (t.p[0][k] + t.p[1][k] + t.p[2][k]) / 3)), box = [], kid = [], T = new Float64Array(n * 9);
  tris.forEach((t, i) => { const a = t.p[0], e = sub(t.p[1], a), f = sub(t.p[2], a); T.set([...a, ...e, ...f], i * 9); });
  const make = (lo, hi) => {
    const me = kid.length; kid.push(null); const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = lo; i < hi; i++) for (const p of tris[id[i]].p) for (let k = 0; k < 3; k++) { if (p[k] < b[k]) b[k] = p[k]; if (p[k] > b[k + 3]) b[k + 3] = p[k]; }
    box.push(b); if (hi - lo <= 6) { kid[me] = [lo, hi, 1]; return me; }
    const ax = [0, 1, 2].sort((x, y) => b[y + 3] - b[y] - (b[x + 3] - b[x]))[0], s = id.subarray(lo, hi).sort((x, y) => C[x][ax] - C[y][ax]); void s; const mid = (lo + hi) >> 1, l = make(lo, mid), r = make(mid, hi); kid[me] = [l, r, 0]; return me;
  };
  make(0, n); const B = Float64Array.from(box.flat()), K = Int32Array.from(kid.flat()), st = new Int32Array(96);
  return (ox, oy, oz, dx, dy, dz, max = 1e9) => {
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz; let sp = 1, best = max, hit = -1; st[0] = 0;
    while (sp) {
      const m = st[--sp], b = m * 6; let a = (B[b] - ox) * ix, c = (B[b + 3] - ox) * ix, lo = Math.min(a, c), hi = Math.max(a, c);
      a = (B[b + 1] - oy) * iy; c = (B[b + 4] - oy) * iy; lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c)); a = (B[b + 2] - oz) * iz; c = (B[b + 5] - oz) * iz; lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c));
      if (hi < 0 || lo > hi || lo > best) continue;
      if (!K[m * 3 + 2]) { st[sp++] = K[m * 3]; st[sp++] = K[m * 3 + 1]; continue; }
      for (let i = K[m * 3]; i < K[m * 3 + 1]; i++) {
        const q = id[i] * 9, e0 = T[q + 3], e1 = T[q + 4], e2 = T[q + 5], f0 = T[q + 6], f1 = T[q + 7], f2 = T[q + 8], px = dy * f2 - dz * f1, py = dz * f0 - dx * f2, pz = dx * f1 - dy * f0, det = e0 * px + e1 * py + e2 * pz; if (Math.abs(det) < 1e-14) continue;
        const k = 1 / det, tx = ox - T[q], ty = oy - T[q + 1], tz = oz - T[q + 2], u = (tx * px + ty * py + tz * pz) * k; if (u < 0 || u > 1) continue;
        const qx = ty * e2 - tz * e1, qy = tz * e0 - tx * e2, qz = tx * e1 - ty * e0, v = (dx * qx + dy * qy + dz * qz) * k; if (v < 0 || u + v > 1) continue;
        const t = (f0 * qx + f1 * qy + f2 * qz) * k; if (t > 0.0005 && t < best) { best = t; hit = id[i]; }
      }
    }
    return hit;
  };
}
// tris: what gets light (t.sky = [3]); block: everything that stops light; wins: quads the light comes through; albedo(t): brightness of a surface
export async function bakeSky(tris, block, wins, eye, albedo, rays = 72) {
  const W = wins.map((w) => { const n = cross(sub(w[1], w[0]), sub(w[2], w[0])); return dot(n, sub(w[0], eye)) < 0 ? [...w].reverse() : w; });
  const at = new Map(), V = [], key = (p, n, g) => g + p.map((v) => Math.round(v * g)).join() + '|' + n.map((v) => Math.round(v * 6)).join();
  const vert = (p, n, g = 1000) => { const k = key(p, n, g); let i = at.get(k); if (i === undefined) { at.set(k, (i = V.length)); V.push([p, n]); } return i; };
  for (const t of tris) t.vi = t.p.map((p, i) => vert(p, t.n[i]));
  const BI = block.map((t) => { const c = mul(add(add(t.p[0], t.p[1]), t.p[2]), 1 / 3); return vert(c, t.fn || t.n[0], 25); }), al = block.map(albedo);
  const N = V.length, own = new Float32Array(new SharedArrayBuffer(N * 4)), H = new Int32Array(new SharedArrayBuffer(N * rays * 4)).fill(-1), next = new Int32Array(new SharedArrayBuffer(4));
  const job = { V: Float64Array.from(V.flat(2)), block: block.map((t) => ({ p: t.p })), W, own, H, next, rays, N };
  await Promise.all(Array.from({ length: Math.max(1, os.availableParallelism() - 2) }, () => new Promise((ok, no) => new Worker(fileURLToPath(import.meta.url), { workerData: job }).on('error', no).on('exit', ok))));
  let E = own; for (let k = 0; k < 3; k++) { const F = new Float32Array(N); for (let i = 0; i < N; i++) { let s = 0; for (let r = 0; r < rays; r++) { const h = H[i * rays + r]; if (h >= 0) s += (E[BI[h]] + 0.035) * al[h]; } F[i] = own[i] + s / rays; } E = F; }
  for (const t of tris) t.sky = t.vi.map((i) => E[i]);
  const s = Float32Array.from(E).sort(); console.log('light bake', N, 'points; share', [0.1, 0.5, 0.9, 0.99].map((q) => s[Math.floor(q * N)].toFixed(3)).join(' '));
}

if (!isMainThread && workerData?.own) {
  const { V, block, W, own, H, next, rays, N } = workerData, hit = tree(block);
  const through = (p, d) => W.some((w) => { let s = 0; for (let k = 0; k < 4; k++) { const v = dot(cross(sub(w[k], p), sub(w[(k + 1) & 3], p)), d); if (v > 0) s++; else if (v < 0) s--; } return Math.abs(s) === 4 && dot(sub(w[0], p), d) > 0; });
  for (;;) {
    const from = Atomics.add(next, 0, 512); if (from >= N) break;
    for (let i = from; i < Math.min(N, from + 512); i++) {
      const p0 = [V[i * 6], V[i * 6 + 1], V[i * 6 + 2]], n = [V[i * 6 + 3], V[i * 6 + 4], V[i * 6 + 5]], a = norm(Math.abs(n[1]) > 0.9 ? cross(n, [1, 0, 0]) : cross(n, [0, 1, 0])), b = cross(n, a), rot = (i * 0.754877) % 1, p = add(p0, mul(n, 0.004)); let s = 0;
      for (let r = 0; r < rays; r++) {
        const u = (r + 0.5) / rays, q = Math.sqrt(u), f = 2 * Math.PI * (r * 0.618034 + rot), x = q * Math.cos(f), y = q * Math.sin(f), z = Math.sqrt(1 - u), d = [a[0] * x + b[0] * y + n[0] * z, a[1] * x + b[1] * y + n[1] * z, a[2] * x + b[2] * y + n[2] * z];
        const h = hit(p[0], p[1], p[2], d[0], d[1], d[2]); if (h >= 0) H[i * rays + r] = h; else if (through(p, d)) s += d[1] > -0.02 ? 1 : 0.4;            // ground through the window is darker than sky
      }
      own[i] = s / rays;
    }
  }
}
