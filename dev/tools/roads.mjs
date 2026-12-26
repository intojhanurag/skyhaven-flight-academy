// Finds the main roads of the world on the real ground (short, flat, dry, below the snow) and prints them for src/world-land.js. Run: node roads.mjs
import { worldHeight, riverX, riverHalf } from '../../src/world-terrain.js';
import { SITES } from '../../src/airports.js';
import { toWorld, toLocal } from '../../src/nav.js';
const at = (id, x, z) => toWorld(SITES[id].frame, x, z);
const S = 250;
const blocked = (X, Z) => { for (const [id, x1, x2, z1, z2] of [['VSKH', -3400, 3400, -900, 600], ['VSVH', -4200, 3600, -700, 560], ['VSMY', -2600, 100, -400, 330]]) { const [x, z] = toLocal(SITES[id].frame, X, Z); if (x > x1 && x < x2 && z > z1 && z < z2) return true; } return false; };
const H = new Map(), h = (i, j) => { const k = i * 100003 + j; let v = H.get(k); if (v === undefined) H.set(k, v = worldHeight(i * S, j * S)); return v; };
function route(a, b) {
  const si = Math.round(a[0] / S), sj = Math.round(a[1] / S), ti = Math.round(b[0] / S), tj = Math.round(b[1] / S), K = (i, j) => i * 100003 + j;
  const g = new Map([[K(si, sj), 0]]), from = new Map(), done = new Set(), heap = [[0, si, sj]];
  const push = (e) => { heap.push(e); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const r = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[k][0] <= heap[c][0]) break; [heap[c], heap[k]] = [heap[k], heap[c]]; k = c; } } return r; };
  const D = []; for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) if ((x || y) && !(Math.abs(x) === 2 && Math.abs(y) !== 1) && !(Math.abs(y) === 2 && Math.abs(x) !== 1)) D.push([x, y]);
  while (heap.length) {
    const [, i, j] = pop(), k = K(i, j); if (done.has(k)) continue; done.add(k);
    if (i === ti && j === tj) { const out = []; let q = k, P = [i, j]; while (P) { out.push([P[0] * S, P[1] * S]); P = from.get(K(...P)); } return out.reverse(); }
    for (const [x, y] of D) {
      const u = i + x, v = j + y, n = K(u, v); if (done.has(n)) continue;
      const hh = h(u, v), hm = worldHeight((i + x / 2) * S, (j + y / 2) * S), l = Math.hypot(x, y) * S; if (blocked(u * S, v * S)) continue;
      const wet = Math.min(hh, hm) < 1.5 ? 25 : 0, sl = Math.max(Math.abs(hh - h(i, j)), 2 * Math.abs(hm - h(i, j))) / l;
      const c = g.get(k) + l * (1 + wet + (sl * 14) ** 2 + Math.max(0, hh - 750) / 120);
      if (c < (g.get(n) ?? Infinity)) { g.set(n, c); from.set(n, [i, j]); push([c + Math.hypot(ti - u, tj - v) * S, u, v]); }
    }
  }
}
const simplify = (p, e) => { if (p.length < 3) return p; const [a, b] = [p[0], p.at(-1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let m = 0, k = 0; p.forEach((q, i) => { const d = Math.abs((b[0] - a[0]) * (a[1] - q[1]) - (a[0] - q[0]) * (b[1] - a[1])) / l; if (d > m) { m = d; k = i; } }); return m < e ? [a, b] : [...simplify(p.slice(0, k + 1), e).slice(0, -1), ...simplify(p.slice(k), e)]; };
const R = [
  ['coast', [7900, 2300], [20000, 500]], ['coast', [20000, 500], [42250, 1200]], ['coast', [44250, 1200], [47600, 7600]],
  ['field', [47600, 7600], at('VSMY', -1040, 420)], ['ridge', [20000, 500], [38000, 55000]], ['ridge', [38000, 55000], [66500, 101500]], ['apt', [66500, 101500], at('VSVH', -50, 700)],
  ['south', [66500, 101500], [40000, 118000]], ['east', at('VSVH', -50, 700), [104000, 104000]], ['east2', [47600, 7600], [84000, 4000]],
];
for (const [n, a, b] of R) {
  const p = route(a, b), s = simplify(p, 130); s[0] = a.map(Math.round); s[s.length - 1] = b.map(Math.round);
  let top = 0, wet = 0, len = 0; p.forEach(([x, z], i) => { const y = worldHeight(x, z); top = Math.max(top, y); if (y < 1) wet++; if (i) len += Math.hypot(x - p[i - 1][0], z - p[i - 1][1]); });
  console.log(`  // ${n}: ${(len / 1000).toFixed(1)} km, highest ${top.toFixed(0)} m, wet ${wet}\n  ${JSON.stringify(s)},`);
}
console.log(riverHalf(1200), riverX(1200), [42200, 42500, 42700, 43000, 43260, 43500, 43800, 44000, 44200].map((x) => x + ':' + worldHeight(x, 1200).toFixed(1)).join(' '));
