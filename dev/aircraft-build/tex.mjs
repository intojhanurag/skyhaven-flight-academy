// Texture work: takes real airline paint, registrations and trademarks out of the FlightGear textures and leaves neutral white / grey paint.
// The Skyhaven livery itself is painted by the shader in src/models.js, in model space, so it stays sharp and can change colour.
import sharp from 'sharp';
export const load = async (f, size) => { let s = sharp(f).ensureAlpha(); if (size) s = s.resize(size, size, { kernel: 'lanczos3' }); const { data, info } = await s.raw().toBuffer({ resolveWithObject: true }); return { d: data, w: info.width, h: info.height }; };
export const webp = (t, size, o = {}) => { let s = sharp(t.d, { raw: { width: t.w, height: t.h, channels: 4 } }); if (size && size !== t.w) s = s.resize(size, Math.round((size * t.h) / t.w), { kernel: 'lanczos3' }); if (!o.alpha) s = s.removeAlpha(); return s.webp({ quality: o.q ?? 82, alphaQuality: 90, effort: 6, smartSubsample: true, ...(o.lossless ? { lossless: true } : {}) }).toBuffer(); };
export const png = (t, f, size = 1400) => sharp(t.d, { raw: { width: t.w, height: t.h, channels: 4 } }).resize(size).png().toFile(f);
// fill rectangles given in a 1400 px wide picture of the texture
export const fill = (t, rects, c) => { const k = t.w / 1400; for (const [x0, y0, x1, y1] of rects) for (let y = Math.floor(y0 * k); y < y1 * k; y++) for (let x = Math.floor(x0 * k); x < x1 * k; x++) { const i = (y * t.w + x) * 4; t.d[i] = c[0]; t.d[i + 1] = c[1]; t.d[i + 2] = c[2]; t.d[i + 3] = c[3] ?? 255; } };
// class map: which kind of part uses each texel (0 = none). groups: [[triangles], ...]
export function classMap(groups, w, h, grow = 8) {
  const m = new Uint8Array(w * h);
  groups.forEach((tris, g) => { for (const t of tris) {
    const [a, b, c] = t.uv.map(([u, v]) => [(((u % 1) + 1) % 1) * w, (((v % 1) + 1) % 1) * h]); const d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    if (Math.abs(d) < 1e-6 || x1 - x0 > w * 0.98) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const u = ((b[0] - x) * (c[1] - y) - (b[1] - y) * (c[0] - x)) / d, v = ((c[0] - x) * (a[1] - y) - (c[1] - y) * (a[0] - x)) / d; if (u >= -0.02 && v >= -0.02 && u + v <= 1.02) m[y * w + x] = g + 1; }
  } });
  for (let k = 0; k < grow; k++) { const s = m.slice(); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (!s[i]) m[i] = s[i - 1] || s[i + 1] || s[i - w] || s[i + w]; } }
  return m;
}
// A320 primer (olive, tan, blue) -> paint. target[class] = [r,g,b] for primer, scale[class] multiplies neutral texels.
const PRIMER = [[172, 175, 122], [168, 170, 119], [152, 154, 108], [141, 144, 101], [130, 132, 93], [106, 108, 76], [169, 157, 117], [157, 143, 105], [138, 129, 92], [99, 136, 160], [200, 175, 124], [177, 154, 110]];
export function deprimer(t, cls, target, neutral, black) {
  const { d, w, h } = t, T = 16, tw = Math.ceil(w / T), th = Math.ceil(h / T), mode = new Int8Array(tw * th).fill(-1), k = w / 1400;
  const fam = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx < 14 || mx - mn < mx * 0.1) return 0; if (b >= g && g > r) return 2; if (r > 1.4 * g || b < 0.45 * r) return 0; return g > b ? 1 : 0; };
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) { const c = new Int32Array(PRIMER.length); let any = 0;
    for (let y = ty * T; y < Math.min(h, ty * T + T); y++) for (let x = tx * T; x < Math.min(w, tx * T + T); x++) { const i = (y * w + x) * 4; for (let q = 0; q < PRIMER.length; q++) if (Math.abs(d[i] - PRIMER[q][0]) < 3 && Math.abs(d[i + 1] - PRIMER[q][1]) < 3 && Math.abs(d[i + 2] - PRIMER[q][2]) < 3) { c[q]++; any = 1; break; } }
    if (any) mode[ty * tw + tx] = c.indexOf(Math.max(...c)); }
  const isBlack = (x, y) => black.some(([a, b, c, e]) => x >= a * k && x < c * k && y >= b * k && y < e * k);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, i = p * 4, c = cls[p]; if (!c) { d[i] = d[i + 1] = d[i + 2] = 215; continue; }
    const r = d[i], g = d[i + 1], b = d[i + 2], tg = target[c - 1], nt = neutral[c - 1];
    if (isBlack(x, y)) { const f = fam(r, g, b) ? 1 : r < 90 ? 1 : 1; d[i] = tg[0] * f; d[i + 1] = tg[1] * f; d[i + 2] = tg[2] * f; continue; }
    if (fam(r, g, b)) {
      const tx = (x / T) | 0, ty = (y / T) | 0, L = 0.3 * r + 0.6 * g + 0.1 * b; let best = 9, det = 1;
      for (let yy = Math.max(0, ty - 1); yy <= Math.min(th - 1, ty + 1); yy++) for (let xx = Math.max(0, tx - 1); xx <= Math.min(tw - 1, tx + 1); xx++) { const m = mode[yy * tw + xx]; if (m < 0) continue; const P = PRIMER[m], q = L / (0.3 * P[0] + 0.6 * P[1] + 0.1 * P[2]), e = Math.abs(q - 1) + (xx === tx && yy === ty ? 0 : 0.02); if (e < best) { best = e; det = q; } }
      if (best < 0.015) det = 1; if (best === 9) det = L / 165; det = Math.min(1.03, det);
      d[i] = Math.min(255, tg[0] * det); d[i + 1] = Math.min(255, tg[1] * det); d[i + 2] = Math.min(255, tg[2] * det);
    } else if (nt) { d[i] = Math.min(255, r * nt[0]); d[i + 1] = Math.min(255, g * nt[1]); d[i + 2] = Math.min(255, b * nt[2]); }
  }
  return t;
}
// morphological closing: fills dark features narrower than 2r+1 texels, so image / closed keeps thin lines and drops wide stripes
const maxF = (L, w, h, r, sg) => { let s = L; for (const [dx, n, m] of [[1, w, h], [w, h, w]]) { const o = new Float32Array(w * h), st = dx === 1 ? w : 1; for (let a = 0; a < m; a++) for (let b = 0; b < n; b++) { let v = -9; for (let q = Math.max(0, b - r); q <= Math.min(n - 1, b + r); q++) { const e = sg * s[a * st + q * dx]; if (e > v) v = e; } o[a * st + b * dx] = sg * v; } s = o; } return s; };
const closing = (L, w, h, r) => maxF(maxF(L, w, h, r, 1), w, h, r, -1);
// C172: blue stripes and grey flourishes -> white paint; keeps panel lines and some dirt, drops the baked soft shading
export function whitePaint(t, cls, keep, o = {}) {
  const { d, w, h } = t, L = new Float32Array(w * h), k = w / 1400, white = o.white ?? 246, kept = new Uint8Array(w * h);
  for (const [x0, y0, x1, y1] of keep) for (let y = Math.floor(y0 * k); y < y1 * k; y++) for (let x = Math.floor(x0 * k); x < x1 * k; x++) kept[y * w + x] = 1;
  for (let p = 0; p < w * h; p++) { const i = p * 4, r = d[i], b = d[i + 2], tb = Math.min(1, Math.max(0, (b - r) / 98)); L[p] = tb > 0.93 ? Math.min(1.05, b / 100) : tb > 0.05 ? 2 : r / 250; }
  for (let p = w + 1; p < w * h - w - 1; p++) if (L[p] === 2) for (const q of [p - 1, p + 1, p - w, p + w]) if (L[q] !== 2) L[q] = 3;
  for (let p = 0; p < w * h; p++) if (L[p] >= 2) L[p] = 1;                                  // stripe edges
  for (const [x0, y0, x1, y1] of o.flat ?? []) for (let y = Math.floor(y0 * k); y < y1 * k; y++) for (let x = Math.floor(x0 * k); x < x1 * k; x++) { const p = y * w + x; if (L[p] > 0.6 && L[p] < 0.71) L[p] = 1; }     // grey flourishes
  { let c = cls; for (let n = 0; n < 5; n++) { const e = c.slice(); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const p = y * w + x; if (!c[p - 1] || !c[p + 1] || !c[p - w] || !c[p + w]) e[p] = 0; } c = e; } for (let p = 0; p < w * h; p++) if (!c[p]) L[p] = 1; }     // dashed template lines at the edge of each patch
  for (const [x0, y0, x1, y1] of o.lines ?? []) {                                       // in these areas only long dark lines (doors, hatches) stay
    const X0 = Math.floor(x0 * k), X1 = Math.floor(x1 * k), Y0 = Math.floor(y0 * k), Y1 = Math.floor(y1 * k), near = new Uint8Array(w * h), done = new Uint8Array(w * h);
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const s = y * w + x; if (done[s] || L[s] > 0.62) continue; const st = [s], all = []; done[s] = 1; let a = x, b = x, c = y, e = y; while (st.length) { const p = st.pop(); all.push(p); const px = p % w, py = (p / w) | 0; a = Math.min(a, px); b = Math.max(b, px); c = Math.min(c, py); e = Math.max(e, py); for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) { const q = p + dy * w + dx, qx = px + dx, qy = py + dy; if (qx < X0 || qx >= X1 || qy < Y0 || qy >= Y1 || done[q] || L[q] > 0.62) continue; done[q] = 1; st.push(q); } }
      const span = Math.max(b - a, e - c); if (span > 40 && all.length / span < 9) for (const p of all) for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) near[p + dy * w + dx] = 1; }
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) if (!near[y * w + x]) L[y * w + x] = 1; }
  for (const [x0, y0, x1, y1] of o.clean ?? []) for (let y = Math.floor(y0 * k); y < y1 * k; y++) L.fill(1, y * w + Math.floor(x0 * k), y * w + Math.floor(x1 * k));
  const B = closing(L, w, h, o.r ?? 4);
  for (let p = 0; p < w * h; p++) { if (kept[p]) continue; const i = p * 4; const v = cls[p] ? white * Math.min(1.02, Math.max(o.floor ?? 0.55, L[p] / Math.max(0.05, B[p]))) : white; d[i] = d[i + 1] = v; d[i + 2] = v * 0.995; d[i + 3] = 255; }
  return t;
}
// takes colour out of a picture: mix 0 = as it was, 1 = grey
export const grey = (t, mix, k = 1) => { for (let i = 0; i < t.d.length; i += 4) { const l = t.d[i] * 0.3 + t.d[i + 1] * 0.55 + t.d[i + 2] * 0.15; for (let c = 0; c < 3; c++) t.d[i + c] = (t.d[i + c] + (l - t.d[i + c]) * mix) * k; } return t; };
