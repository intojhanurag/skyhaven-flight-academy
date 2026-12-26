// One continuous ground for the whole Skyhaven world, in WORLD coordinates (see nav.js). Pure maths, no THREE.
// Inside |X| <= 40 km and |Z| <= 40 km this is the old terrainHeight(), bit for bit (old mesh: exact to 40 km, then a rim that sinks into the sea).
// Outside it: the mountains end in the south at a high plain, a tidal river cuts the coast plain in the east, and each airport has a flat pad.
import { toLocal } from './nav.js';
import { SITES } from './airports.js';

export const HOME_BOX = 40000;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const FLAT = { x1: -2700, x2: 2700, z1: -700, z2: 950 };

/** The terrain of Skyhaven: the formula of terrain.js, not changed. */
function homeHeight(x, z) {
  const dx = Math.max(FLAT.x1 - x, 0, x - FLAT.x2);
  const dz = Math.max(FLAT.z1 - z, 0, z - FLAT.z2);
  const d = Math.hypot(dx, dz);
  if (d <= 200) return 0;
  const mask = smooth(200, 3500, d);
  const hills =
    60 * Math.sin(x * 0.0007 + 1.3) * Math.cos(z * 0.0009 + 0.5) +
    30 * Math.sin(x * 0.0021 + z * 0.0017) +
    12 * Math.sin(x * 0.006 - z * 0.005 + 2.0);
  const m = smooth(9000, 22000, z);
  const mountains =
    m * (600 + 500 * Math.sin(x * 0.00023 + 1.0) * Math.sin(z * 0.00031) +
      250 * Math.abs(Math.sin(x * 0.0011 + z * 0.0007)));
  const sea = -smooth(3000, 6500, -z) * 140;
  return mask * (hills * 0.6 + 25 + mountains + sea);
}

/** Centre line and half width of the tidal river (the "Sarn"): x at a given z. It is open to the sea in the north and ends at the hills. */
export const riverX = (z) => 43200 + 500 * Math.sin(z * 0.0006);
export const riverHalf = (z) => (190 + 170 * smooth(6000, -5000, z)) * (1 - 0.94 * smooth(3500, 12500, z));      // route-world: the river gets narrow inland (before: one width, then a square end)

/** Ground height at a world point, metres above y = 0 of Skyhaven. It can be below the sea surface (-4). */
export function worldHeight(X, Z) {
  let h = homeHeight(X, Z);
  if (Math.abs(X) <= HOME_BOX && Math.abs(Z) <= HOME_BOX) return h;
  // the high plain in the south, about 1,130 ft: gentle hills
  const p = smooth(44000, 64000, Z + 3000 * Math.sin(X * 0.00011));
  if (p > 0) h = lerp(h, 345 + 26 * Math.sin(X * 0.0004 + 0.6) * Math.cos(Z * 0.00035) + 14 * Math.sin(X * 0.0013 - Z * 0.0011) + 5 * Math.sin(X * 0.005 + Z * 0.004), p);
  // the river
  if (X > HOME_BOX && X < 47000 && Z < 15000) {
    const w = riverHalf(Z), k = (1 - smooth(w, w + 420, Math.abs(X - riverX(Z)))) * (1 - smooth(11000, 15000, Z));
    if (k > 0) h = Math.min(h, lerp(h, -14, k));
  }
  for (const s of PADS) {
    const f = s.frame, dX = X - f.x, dZ = Z - f.z;
    if (dX * dX + dZ * dZ > 1e8) continue;
    const [x, z] = toLocal(f, X, Z), P = s.pad;
    const d = Math.hypot(Math.max(P.x1 - x, 0, x - P.x2), Math.max(P.z1 - z, 0, z - P.z2));
    if (d <= P.near) return f.dy;
    h = f.dy + smooth(P.near, P.far, d) * (h - f.dy);
  }
  return h;
}
const PADS = Object.values(SITES).filter((s) => s.pad);

// ---------------------------------------------------------------------------- mesh of the ground that follows the aircraft
/** Grid lines of a warped square mesh: `inner` cells of `cell` metres each way from the centre, then growing cells to `half`. n = cells on one side. */
export function patchAxis({ n = 576, inner = 96, cell = 96, half = 80000 } = {}) {
  const mid = n / 2, on = mid - inner, r = inner * cell, c = (half - r - cell * on) / (on * on), a = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) { const k = Math.abs(i - mid), o = k - inner; a[i] = (i < mid ? -1 : 1) * (o <= 0 ? k * cell : r + cell * o + c * o * o); }
  return a;
}
/**
 * Fills pos and nrm (Float32Array, 3 for each vertex) row by row: a generator, so that the caller can stop after 2 ms and go on in the next frame.
 * Positions are relative to the centre (X0, Z0): small numbers, no shaking vertices. The group of the mesh stands at the centre.
 */
export function* patchRows(X0, Z0, axis, pos, nrm) {
  const W = axis.length, e = 24;
  for (let j = 0; j < W; j++) {
    for (let i = 0; i < W; i++) {
      const X = X0 + axis[i], Z = Z0 + axis[j], k = (j * W + i) * 3;
      const nx = worldHeight(X - e, Z) - worldHeight(X + e, Z), nz = worldHeight(X, Z - e) - worldHeight(X, Z + e), l = Math.hypot(nx, 2 * e, nz);
      pos[k] = axis[i]; pos[k + 1] = worldHeight(X, Z); pos[k + 2] = axis[j];
      nrm[k] = nx / l; nrm[k + 1] = 2 * e / l; nrm[k + 2] = nz / l;
    }
    yield j;
  }
}
/** Where the centre of the patch should be: on a grid of 8 km. A new patch is built when this changes. */
export const patchCentre = (X, Z) => [Math.round(X / 8000) * 8000, Math.round(Z / 8000) * 8000];
