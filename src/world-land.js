// The land of the whole world: ground patches, roads, towns, houses, trees and the lamps of the night. WORLD coordinates (nav.js), metres.
// Pure maths: no THREE, no DOM. The game uses it directly for Skyhaven; world-worker.js uses it for everything that follows the aircraft.
// All of it comes from fixed seeds, so each place is always the same, in each patch and on each computer.
import { worldHeight, HOME_BOX } from './world-terrain.js';
import { SITES } from './airports.js';
import { LANDMARKS } from './flightplan-data.js';
import { toLocal, toWorld } from './nav.js';
import { Geo, clamp, lerp, frac, sstep, rng, catmull } from './geo.js';

export const SEA = -4;           // the sea surface in world height
export const Y_GRASS = -0.10;    // the lawn of an airport lies a little below the pavements (which sit at field height, like the physics ground)
const TAU = Math.PI * 2;
const PADS = Object.values(SITES).filter((s) => s.pad);

// ---------------------------------------------------------------- the ground that is drawn
/** Height the mesh is drawn at: the true ground, with a sunk lawn on each airfield. */
export function visHeight(X, Z) {
  const h = worldHeight(X, Z); let ref = 0;
  if (Math.abs(X) > HOME_BOX || Math.abs(Z) > HOME_BOX) {
    ref = null; for (const s of PADS) if (Math.abs(X - s.frame.x) < 4500 && Math.abs(Z - s.frame.z) < 4500) ref = s.frame.dy;
    if (ref === null) return h;
  }
  return h + Y_GRASS * (1 - sstep(0, 1, Math.abs(h - ref)));
}

// A patch: a warped square mesh, 48 m cells to 8.4 km from its centre, then growing cells to 44 km, then 1.1 km cells to 80 km.
// Centres lie on whole cells of one world grid. So the fine part of two patches has the same corners: nothing moves when they change.
export const CELL = 48, PATCH = CELL * 167, TILES = 8, TILE_N = 80, TV = TILE_N + 1;
const N = TILES * TILE_N, INNER = 176, FAR = 32, W = N + 1;
export const AXIS = (() => {
  const half = N / 2, a = new Float64Array(W), on = half - INNER - FAR, r = INNER * CELL, c = (44000 - r - CELL * on) / (on * on);
  for (let i = 0; i < W; i++) {
    const k = Math.abs(i - half), o = k - INNER;
    a[i] = (i < half ? -1 : 1) * (o <= 0 ? k * CELL : o <= on ? r + CELL * o + c * o * o : 44000 + (o - on) * 1125);
  }
  return a;
})();
export const patchCentre = (X, Z) => [Math.round(X / PATCH) * PATCH || 0, Math.round(Z / PATCH) * PATCH || 0];

/** The 64 tiles of a patch: corners relative to the centre (height: world), normals, triangles above the sea. */
export function buildPatch(X0, Z0) {
  const H = new Float32Array(W * W), nrm = new Float32Array(W * W * 3), e = 12, out = [];
  for (let j = 0, k = 0; j < W; j++) for (let i = 0; i < W; i++, k++) {
    const x = X0 + AXIS[i], z = Z0 + AXIS[j];
    H[k] = visHeight(x, z);
    const nx = visHeight(x - e, z) - visHeight(x + e, z), nz = visHeight(x, z - e) - visHeight(x, z + e), l = Math.hypot(nx, 2 * e, nz);
    nrm[k * 3] = nx / l; nrm[k * 3 + 1] = 2 * e / l; nrm[k * 3 + 2] = nz / l;
  }
  for (let tj = 0; tj < TILES; tj++) for (let ti = 0; ti < TILES; ti++) {
    const p = new Float32Array(TV * TV * 3), n = new Float32Array(TV * TV * 3), ix = new Uint16Array(TILE_N * TILE_N * 6);
    let q = 0, lo = 1e9, hi = -1e9;
    for (let j = 0, k = 0; j < TV; j++) for (let i = 0; i < TV; i++, k++) {
      const g = (tj * TILE_N + j) * W + ti * TILE_N + i;
      p[k * 3] = AXIS[ti * TILE_N + i]; p[k * 3 + 1] = H[g]; p[k * 3 + 2] = AXIS[tj * TILE_N + j];
      n[k * 3] = nrm[g * 3]; n[k * 3 + 1] = nrm[g * 3 + 1]; n[k * 3 + 2] = nrm[g * 3 + 2];
      if (H[g] < lo) lo = H[g]; if (H[g] > hi) hi = H[g];
      if (i === TILE_N || j === TILE_N || Math.max(H[g], H[g + 1], H[g + W], H[g + W + 1]) < SEA - 0.1) continue;
      const a = k, b = k + 1, c = k + TV, d = c + 1;
      ix[q++] = a; ix[q++] = c; ix[q++] = b; ix[q++] = b; ix[q++] = c; ix[q++] = d;
    }
    const x1 = AXIS[ti * TILE_N], x2 = AXIS[ti * TILE_N + TILE_N], z1 = AXIS[tj * TILE_N], z2 = AXIS[tj * TILE_N + TILE_N];
    out.push({ p, n, i: ix, count: q, s: [(x1 + x2) / 2, (lo + hi) / 2, (z1 + z2) / 2, Math.hypot(x2 - x1, hi - lo, z2 - z1) / 2] });
  }
  return out;
}

// Corner heights of the 48 m grid, with a small memory: roads and streets ask for the same cells again and again.
const memK = new Float64Array(65536).fill(NaN), memH = new Float32Array(65536);
function corner(i, j) {
  const k = i * 1e6 + j, s = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) & 65535;
  if (memK[s] !== k) { memK[s] = k; memH[s] = visHeight(i * CELL, j * CELL); }
  return memH[s];
}
/** Exact height of the fine mesh (so that nothing on the ground floats or sinks). */
export function gridHeight(x, z) {
  const u = x / CELL, v = z / CELL, i = Math.floor(u), j = Math.floor(v), fx = u - i, fz = v - j, b = corner(i + 1, j), c = corner(i, j + 1);
  if (fx + fz <= 1) { const a = corner(i, j); return a + (b - a) * fx + (c - a) * fz; }
  const d = corner(i + 1, j + 1); return d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
}

export const DEPTH_N = 512;
/** Water depth for the colour of the shallows: 36 x 20 km, centred on the coast (z = 0) at x = X0. */
export function depthMap(X0) {
  const D = new Uint8Array(DEPTH_N * DEPTH_N);
  for (let j = 0; j < DEPTH_N; j++) for (let i = 0; i < DEPTH_N; i++) D[j * DEPTH_N + i] = clamp((SEA - worldHeight(X0 + ((i + 0.5) / DEPTH_N - 0.5) * 36000, ((j + 0.5) / DEPTH_N - 0.5) * 20000)) * 12, 0, 255);
  return D;
}

// ---------------------------------------------------------------- what grows and stands where
// Random numbers of the land: 256 x 256 cells of four bytes. The terrain shader reads the same table, so a wood on the ground and its trees are in one place.
// One smooth reading is noise that comes again only after 256 cells (1,700 km for the largest woods).
export const RAND_N = 256;
export const RAND = (() => { const r = rng(40961), a = new Uint8Array(RAND_N * RAND_N * 4); for (let k = 0; k < a.length; k++) a[k] = r() * 256; return a; })();
const cellRand = (i, j, c) => RAND[((j & 255) * RAND_N + (i & 255)) * 4 + c] / 255;
/** Smooth noise 0..1 at a point counted in cells. c: 0..3, four fields that have nothing in common. */
export function landNoise(u, v, c) {
  const i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j, x = fx * fx * (3 - 2 * fx), y = fy * fy * (3 - 2 * fy);
  return lerp(lerp(cellRand(i, j, c), cellRand(i + 1, j, c), x), lerp(cellRand(i, j + 1, c), cellRand(i + 1, j + 1, c), x), y);
}
/** Layers of the woods: cos and sin of the grid angle, size of a cell in metres, field, weight. The shader is made from this list too: the first three in the vertices, the last one is its `tiny`. */
export const WOODS = [[0.88, 0.475, 23000, 3, 1.2], [0.83, -0.558, 6700, 0, 2.3], [0.35, 0.937, 2300, 1, 1.7], [0.97, -0.243, 830, 2, 1.2], [0.94, 0.34, 410, 3, 0.8]];
// Round the airports there are fields and only small woods.
export const WOOD_BASE = -0.14, HOME_WOODS = [4500, 9500];      // the woods that everybody knows stay to 4.5 km from Skyhaven
/** The woods round Skyhaven. */
export const homeForestF = (x, z) => Math.sin(x * 0.0011 + 1.7) * Math.sin(z * 0.0013 + 0.4) + 0.6 * Math.sin(x * 0.0031 - z * 0.0027 + 2.1) + 0.35 * Math.sin(x * 0.0083 + z * 0.0071);
/** Forest density field. The same formula is in the terrain shader. */
export function forestF(x, z) {
  const out = sstep(HOME_WOODS[0], HOME_WOODS[1], Math.max(Math.abs(x), Math.abs(z)));
  let f = out < 1 ? (1 - out) * homeForestF(x, z) : 0;
  if (out > 0) { let w = WOOD_BASE; for (const s of PADS) w -= 1.6 * (1 - sstep(2200, 5200, Math.hypot(x - s.frame.x, z - s.frame.z))); for (const [c, s, m, k, a] of WOODS) w += a * (landNoise((c * x + s * z) / m, (c * z - s * x) / m, k) - 0.5); f += out * w; }
  return f;
}
/** Districts: cells of about 4.6 km. The fields of each one have their own direction, size and crops. The four by four cells round Skyhaven are one district (no numbers). Same formula in the shader. */
export const DISTRICT = 4600;
export function fieldTurn(x, z) {
  const bend = (v, c) => (v + (landNoise(x / 2600, z / 2600, c) - 0.5) * 1700 + (landNoise(x / 640, z / 640, c + 2) - 0.5) * 420) / DISTRICT, gx = bend(x, 0), gz = bend(z, 1), ci = Math.floor(gx), cj = Math.floor(gz);
  let best = 1e9, i = 0, j = 0;
  for (let b = cj - 1; b <= cj + 1; b++) for (let a = ci - 1; a <= ci + 1; a++) { const d = (a + 0.25 + 0.5 * cellRand(a, b, 0) - gx) ** 2 + (b + 0.25 + 0.5 * cellRand(a, b, 1) - gz) ** 2; if (d < best) { best = d; i = a; j = b; } }
  return i >= -2 && i < 2 && j >= -2 && j < 2 ? 0.349 : cellRand(i, j, 2) * Math.PI;
}
/** 0..1: the farmed high plain in the south. The same formula is in the terrain shader and in world-terrain.js. */
export const plainF = (x, z) => (Math.abs(x) <= HOME_BOX && Math.abs(z) <= HOME_BOX ? 0 : sstep(44000, 64000, z + 3000 * Math.sin(x * 0.00011)));

export const CITY = { x: -7200, z: 6500, r: 1100, pitch: 64 };

/** The strips at the other two airports that stay clear, in the local frame: the graded field and the first part of each approach. */
const CLEAR = { VSVH: [-5200, 4900, 330, -900, 1150], VSMY: [-3600, 1500, 170, -420, 620] };
/** True where scenery objects are allowed: not on a flat airport zone, not under the approach paths. */
export function sceneryAllowed(x, z) {
  if (Math.abs(x) < 9000 && Math.abs(z) < 3600) return worldHeight(x, z) !== 0 && Math.abs(z) >= 600;
  for (const s of PADS) {
    if (Math.abs(x - s.frame.x) > 6500 || Math.abs(z - s.frame.z) > 6500) continue;
    const [u, v] = toLocal(s.frame, x, z), P = s.pad, c = CLEAR[s.id];
    if (u > P.x1 - 60 && u < P.x2 + 60 && v > c[3] && v < c[4]) return false;
    if (u > c[0] && u < c[1] && Math.abs(v) < c[2]) return false;
  }
  return true;
}
export const landAllowed = (x, z) => sceneryAllowed(x, z) && worldHeight(x, z) > SEA + 1.2;

// Roads of the home area: drawn with the airport of Skyhaven.
export const ROADS = [
  { w: 8, lit: true, way: [[-330, 584], [300, 584], [362, 612], [366, 720], [366, 960], [380, 1250], [420, 1520]] },            // airport access
  { w: 11, lit: true, way: [[7900, 2300], [6000, 2050], [3300, 1600], [420, 1520], [-2400, 1750], [-4300, 3000], [-5600, 4900], [-6600, 6100], [-7200, 6500], [-8150, 7050]] },
  { w: 7, way: [[3300, 1600], [3700, 600], [3700, -800], [3500, -2000], [4000, -3000], [5200, -3300]] },
  { w: 7, way: [[-2400, 1750], [-3400, 1500], [-5000, 1300], [-6200, 200], [-6500, -1500], [-6000, -3000]] },
  { w: 7, way: [[-4300, 3000], [-2600, 4200], [-600, 4700], [2600, 4500]] },
];
export const VILLAGES = [[7900, 2300, 45], [5200, -3300, 40], [-6000, -3000, 40], [-4300, 3000, 30], [2600, 4500, 35], [3700, -800, 14], [-600, 4700, 14]];

export const BRIDGE = LANDMARKS.find((l) => l.kind === 'bridge');
const local = (id, x, z) => toWorld(SITES[id].frame, x, z);
// Main roads. Found on the real ground by dev/tools/roads.mjs (short, flat, dry, below the snow).
const MAIN = [
  { w: 10, big: true, way: [[7900, 2300], [9000, 1500], [10750, 1250], [11250, 1000], [12500, 1500], [13000, 1500], [16000, 750], [17750, 1500], [20000, 500], [20500, 500], [22000, 1250], [25000, 500], [26750, 1250], [29750, 500], [31500, 1250], [33750, 750], [35250, 1500], [38250, 750], [40000, 1500], [41600, 1150], [42250, 1200], [42510, 1200]] },
  { w: 10, big: true, way: [[44260, 1200], [44500, 1230], [45000, 1500], [45750, 1250], [46250, 1500], [46750, 2750], [47000, 4750], [47500, 6000], [47600, 7600]] },
  { w: 6, way: [[47600, 7600], [47950, 6700], [48250, 5950], local('VSMY', -1075, 420), local('VSMY', -1075, 405)] },
  { w: 8, big: true, way: [[20000, 500], [20500, 1250], [21500, 2000], [28500, 6000], [29250, 7500], [32250, 9250], [33000, 10750], [33750, 11250], [34500, 12500], [35250, 12750], [35750, 13000], [37000, 14000], [37500, 13750], [37750, 14250], [38250, 15500], [38750, 15750], [39250, 15750], [40000, 15750], [40500, 16250], [40500, 17000], [39500, 19000], [39000, 20500], [38500, 23250], [37000, 26750], [34500, 31750], [34000, 33500], [34250, 34000], [35250, 34000], [35500, 34500], [35250, 35000], [35250, 36250], [35500, 36750], [36600, 36500], [36250, 38750], [36750, 39750], [36250, 41500], [37000, 42500], [37250, 43500], [33750, 50750], [33500, 52000], [33750, 52500], [35250, 52000], [35500, 54000], [36000, 54250], [37250, 54250], [38000, 55000]] },
  { w: 8, big: true, way: [[38000, 55000], [38750, 55250], [38500, 56500], [38500, 57750], [38750, 58250], [39750, 58500], [40250, 59500], [41750, 60000], [42750, 61750], [43250, 62000], [44000, 63250], [45000, 64000], [45750, 65500], [46750, 66500], [55500, 83250], [56750, 84750], [57250, 85000], [58500, 86500], [66500, 101500]] },
  { w: 10, big: true, lit: true, way: [[66500, 101500], [69500, 99500], [71500, 97650], local('VSVH', -560, 742), local('VSVH', -415, 700), local('VSVH', -385, 612), local('VSVH', -330, 584), local('VSVH', 260, 584)] },
  { w: 8, big: true, way: [[66500, 101500], [65000, 102250], [62250, 103250], [60750, 104250], [58750, 106000], [56250, 107500], [54250, 109250], [50750, 111250], [48500, 112000], [42250, 116500], [40000, 118000]] },
  { w: 8, big: true, way: [[71500, 97650], [73600, 98300], [77000, 96900], [80250, 97250], [82500, 97500], [85250, 98750], [89250, 99750], [93750, 101250], [97000, 102000], [101500, 103250], [104000, 104000]] },
  { w: 8, big: true, way: [[47600, 7600], [50100, 7700], [53000, 5600], [53750, 4250], [55750, 5000], [58500, 4000], [60250, 4750], [64250, 5250], [67000, 4500], [68750, 5000], [71500, 4250], [73500, 5000], [76500, 4250], [79500, 4750], [81000, 4000], [84000, 4000]] },
];
const refOf = (x, z) => { for (const s of PADS) if (Math.abs(x - s.frame.x) < 4500 && Math.abs(z - s.frame.z) < 4500) return s.frame.dy; return 1e9; };
/** A low bank carries the road through wet ground. On the flat field of an airport it lies in the lawn. */
const roadY = (x, z) => Math.max(gridHeight(x, z), SEA + 1.9) + 0.06 + 0.36 * sstep(0, 1.5, Math.abs(worldHeight(x, z) - refOf(x, z)));

// ---------------------------------------------------------------- lamps
export const LAMP_HALF = 14336, LAMP_N = 2048, TOWNS = 10;       // the ground map covers +-14 km (14 m for each texel)
const SODIUM = [1, 0.60, 0.24], WARM = [1, 0.86, 0.66], COOL = [0.84, 0.92, 1];

function splat(map, x, z, k, v) {
  const u = (x / LAMP_HALF * 0.5 + 0.5) * LAMP_N - 0.5, t = (z / LAMP_HALF * 0.5 + 0.5) * LAMP_N - 0.5, i0 = Math.round(u), j0 = Math.round(t);
  if (i0 < 5 || j0 < 5 || i0 > LAMP_N - 6 || j0 > LAMP_N - 6) return;
  for (let j = j0 - 3; j <= j0 + 3; j++) for (let i = i0 - 3; i <= i0 + 3; i++) {
    const q = (j * LAMP_N + i) * 2 + k; map[q] = Math.min(255, map[q] + v * Math.exp(-((i - u) ** 2 + (j - t) ** 2) / 1.7));
  }
}

export class LandLights {
  /** map: also draw the light on the ground, for the +-14 km round Skyhaven. */
  constructor(map) { this.p = []; this.c = []; this.to = []; this.m = []; this.q = []; this.towns = []; this.map = map ? new Uint8Array(LAMP_N * LAMP_N * 2) : null; }
  /** A lamp that does not move. late = 1: it belongs to a place without houses in the day scene, so it comes on only in the dark. pool: light on the ground. */
  add(x, y, z, r, g, b, size, kind = 0, late = 0, pool = size) {
    this.p.push(x, y, z); this.c.push(r, g, b); this.to.push(0, 0, 0); this.m.push(size, kind === 1 || kind === 2 ? kind : 0, frac(x * 0.137 + z * 0.311), late); this.q.push(pool <= 0 || r > b * 6 ? 0 : pool);
    if (!this.map || pool <= 0 || r > b * 6) return;
    splat(this.map, x, z, b > 0.75 ? 1 : 0, 75 * pool);
  }
  /** Traffic on one lane. Cars run from segment to segment without a gap: the shader moves them and picks which ones exist. */
  lane(pts, side, speed, density, cars, yFn) {
    const L = 150, q = [pts[0]]; let acc = 0;
    for (let k = 1; k < pts.length; k++) { acc += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); if (acc >= L) { q.push(pts[k]); acc = 0; } }
    for (let c = 0; c < cars; c++) for (let k = 0; k < q.length - 1; k++) {
      const [ax, az] = q[k], [bx, bz] = q[k + 1], l = Math.hypot(bx - ax, bz - az), ox = -(bz - az) / l * side, oz = (bx - ax) / l * side;
      if (!yFn && (!landAllowed(ax, az) || !landAllowed(bx, bz))) continue;
      const h = yFn || gridHeight, ya = h(ax + ox, az + oz) + 1.1, yb = h(bx + ox, bz + oz) + 1.1;
      this.p.push(ax + ox, ya, az + oz); this.to.push(bx - ax, yb - ya, bz - az); this.c.push(speed / L, density, k); this.m.push(0.8, 3, (c + 0.37) / cars + side * 0.061, 0); this.q.push(0);
    }
  }
}

/** Streets of a town need room for houses between them. This remembers the streets that are there. */
class StreetNet {
  constructor() { this.m = new Map(); }
  add(pts) { for (const p of pts) { const k = Math.round(p[0] / 60) * 1e5 + Math.round(p[1] / 60); (this.m.get(k) || this.m.set(k, []).get(k)).push(p); } }
  /** The street that is too near to this point, or null. from: start of the new street, where it leaves the old one. */
  hit(x, z, from) {
    const gone = Math.hypot(x - from[0], z - from[1]); if (gone < 20) return null;
    const i = Math.round(x / 60), j = Math.round(z / 60); let best = null, bd = Math.min(50, gone * 0.8);
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const p of this.m.get((i + a) * 1e5 + j + b) || []) { const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd && Math.hypot(p[0] - from[0], p[1] - from[1]) > 24) { bd = d; best = p; } }
    return best;
  }
}

/** Tools that put lamps (and, in `out`, the plan of the streets for the houses of the day) in the land. */
function grower(land, rnd, out, net = null) {       // net: streets stop where they meet another street
  const lamp = (x, z, h, col, size, late, pool) => {
    if (!landAllowed(x, z)) return;
    const v = 0.78 + rnd() * 0.3; size *= 0.75 + rnd() * 0.5;
    land.add(x, gridHeight(x, z) + h, z, col[0] * v, col[1] * v, col[2] * v, size, 0, late, pool);
  };
  const streetCol = () => { const r = rnd(); return r < 0.52 ? SODIUM : r < 0.85 ? WARM : COOL; };
  /** Streets that branch from streets, like a real old town. skip(x, z): do not put lamps there. */
  const town = (cx, cz, n, r, late, skip, seeds = []) => {       // seeds: main roads through the town: streets begin there
    const streets = seeds.slice(); let left = n;
    const run = (x, z, a, len, col, size, gap) => {
      const pts = [[x, z]], bend = (rnd() - 0.5) * 0.09;
      for (let s = 0; s < len && left > 0; s += gap) {
        x += Math.cos(a) * gap; z += Math.sin(a) * gap; a += bend + (rnd() - 0.5) * 0.06;
        if (Math.hypot(x - cx, z - cz) > r * 1.3 || worldHeight(x, z) < SEA + 1.2) break;
        const stop = net && net.hit(x, z, pts[0]); if (stop) { if (pts.length > 2) pts.push(stop); else pts.length = 0; break; }
        pts.push([x, z]);
        if (skip && skip(x, z)) continue;
        left--;
        if (rnd() < 0.93) lamp(x + (rnd() - 0.5) * 5, z + (rnd() - 0.5) * 5, 7.5, col, size, late);
        const o = (rnd() < 0.5 ? -1 : 1) * (14 + rnd() * 16);
        if (rnd() < 0.55) lamp(x - Math.sin(a) * o, z + Math.cos(a) * o, 3 + rnd() * 4, rnd() < 0.8 ? WARM : COOL, 0.22 + rnd() * 0.2, late, 0.12);      // a window or a porch
      }
      if (pts.length > 2) { streets.push(pts); net?.add(pts); out?.streets.push({ pts, cx, cz, r, n, net: !!net }); }
    };
    const arms = 3 + Math.floor(rnd() * 3), a0 = rnd() * TAU, mainCol = rnd() < 0.6 ? SODIUM : WARM;
    if (!seeds.length) for (let k = 0; k < arms; k++) run(cx, cz, a0 + k * TAU / arms + (rnd() - 0.5) * 0.6, r * (0.4 + 0.45 * rnd()), mainCol, 0.95, 36);
    for (let guard = 0; left > 0 && guard < n * (net ? 9 : 3) && streets.length; guard++) {
      const st = streets[Math.floor(rnd() * streets.length)], i = Math.floor(rnd() * (st.length - 1)), [x, z] = st[i];
      if (rnd() < 0.75 * Math.min(1, Math.hypot(x - cx, z - cz) / r)) continue;
      const a = Math.atan2(st[i + 1][1] - z, st[i + 1][0] - x) + (rnd() < 0.5 ? -1 : 1) * (Math.PI / 2 + (rnd() - 0.5) * 0.35);
      run(x, z, a, 80 + rnd() * rnd() * 520, streetCol(), 0.68, 32);
    }
    for (let k = 0; k < n / 60; k++) { const a = rnd() * TAU, d = rnd() * r * 0.4; lamp(cx + Math.cos(a) * d, cz + Math.sin(a) * d, 12, COOL, 1.5, late, 2); }      // squares and sports grounds
  };
  /** Halls and yards under white floodlights, a chimney with red lights. */
  const works = (cx, cz, n, w, late) => {
    const a = rnd() * TAU, c = Math.cos(a), s = Math.sin(a), col = rnd() < 0.5 ? COOL : SODIUM;
    for (let k = 0; k < n; k++) { const u = (rnd() * 2 - 1) * w, v = Math.round((rnd() * 2 - 1) * 3) / 3 * w * 0.45; lamp(cx + c * u - s * v, cz + s * u + c * v, 8 + rnd() * rnd() * 26, rnd() < 0.7 ? col : WARM, 0.8 + rnd() * 0.8, late, 1.3); }
    mast(cx, cz, 70, late);
    out?.works.push({ x: cx, z: cz, a, w });
  };
  const mast = (x, z, h, late) => {
    if (!landAllowed(x, z)) return;
    const y = gridHeight(x, z);
    land.add(x, y + h, z, 1, 0.07, 0.04, 1.3, 1, late, 0);
    land.add(x, y + h * 0.55, z, 1, 0.07, 0.04, 0.7, 0, late, 0);
  };
  return { lamp, town, works, mast, streetCol };
}

/** Skyhaven: everything the day scene of the airport does not show. Street patterns, link roads, traffic, harbour, works, masts, ships. */
export function growLand(land, out) {
  const rnd = rng(7719), { lamp, town, works, mast, streetCol } = grower(land, rnd, out);
  // The scenery close to the airport is known from the day: no new places there. Farther out no eye can see that the houses are missing.
  const known = (x, z) => Math.abs(x) < 11500 && z > -2900 && z < 9500;
  // ---- the places of the day scene: more street lights where the houses are
  const places = [{ x: CITY.x, z: CITY.z, r: 1900, n: 1500 }];
  const downtown = (x, z) => Math.hypot(x - CITY.x, z - CITY.z) < CITY.r * 0.96;
  const P = CITY.pitch, nC = Math.ceil(CITY.r / P), ix = Math.round(CITY.x / P), iz = Math.round(CITY.z / P);
  for (let k = -nC; k <= nC; k++) for (const alongX of [0, 1]) {             // the terrain shader draws the streets half a block off the grid
    const col = streetCol(), big = rnd() < 0.2 ? 1.05 : 0.7;
    if (rnd() < 0.08) continue;
    for (let q = -nC * P; q <= nC * P; q += 36) {
      const x = alongX ? CITY.x + q : (ix + k + 0.5) * P, z = alongX ? (iz + k + 0.5) * P : CITY.z + q;
      if (!downtown(x, z)) continue;
      if (rnd() < 0.9 - 0.5 * sstep(0.55, 1, Math.hypot(x - CITY.x, z - CITY.z) / CITY.r)) lamp(x + (rnd() - 0.5) * 9, z + (rnd() - 0.5) * 9, 8, col, big, 0);
      if (rnd() < 0.5) lamp(x + (rnd() - 0.5) * 50, z + (rnd() - 0.5) * 50, 3 + rnd() * 12, rnd() < 0.7 ? WARM : COOL, 0.2 + rnd() * 0.25, 0, 0.1);
    }
  }
  town(CITY.x, CITY.z, 900, 2100, 1, downtown);
  works(CITY.x - 1900, CITY.z + 900, 60, 330, 1);
  for (const [x, z, n] of VILLAGES) { town(x, z, n * 3.2, 230 + n * 5, 0); places.push({ x, z, r: 300 + n * 4, n: n * 2 }); }

  // ---- new places, far from the airport: coast towns first, then towns and villages on flat land
  const free = (x, z, gap) => places.every((p) => Math.hypot(p.x - x, p.z - z) > gap + p.r);
  const level = (x, z, r) => { const h = worldHeight(x, z); return h > SEA + 3 && h < 420 && Math.abs(worldHeight(x + r, z) - h) < r * 0.09 && Math.abs(worldHeight(x, z + r) - h) < r * 0.09; };
  const found = (x, z, n, r) => { town(x, z, n, r, 1); places.push({ x, z, n: n * 1.4, r }); };
  for (const [x, n, r] of [[13800, 620, 1150], [-13600, 300, 750], [22500, 420, 900], [-24500, 520, 1050], [33000, 300, 800]]) {
    let z = -1500; while (worldHeight(x, z) > SEA && z > -6000) z -= 25;
    found(x, z + r * 0.5, n, r);
    for (let k = 0; k < 40; k++) lamp(x - r * 0.7 + k * r * 0.035, z + 70 + 40 * Math.sin(k * 0.3), 7, SODIUM, 0.9, 1);        // promenade
    if (n > 400) works(x + r * 0.95, z + 300, 70, 300, 1);                                                                      // harbour
  }
  { let z = -2000; while (worldHeight(-10200, z) > SEA && z > -6000) z -= 25; land.add(-10200, gridHeight(-10200, z + 60) + 34, z + 60, 1, 0.97, 0.9, 2.2, 2, 1, 0); }     // lighthouse
  for (let k = 0, made = 0; k < 4000 && made < 74; k++) {
    const x = (rnd() * 2 - 1) * 39000, z = -4000 + rnd() * 42000, big = made < 7, n = big ? 420 + rnd() * 620 : 16 + rnd() * rnd() * 150, r = big ? 900 + rnd() * 600 : 140 + n * 3.4;
    if (known(x, z) || (Math.abs(z) < 2200 + r && Math.abs(x) < 18000) || !level(x, z, big ? 300 : 120) || !free(x, z, big ? 5500 : 1700)) continue;
    found(x, z, n, r); made++;
    if (big && rnd() < 0.6) works(x + r * 1.1, z + (rnd() - 0.5) * r, 55, 260, 1);
  }
  for (let k = 0; k < 900; k++) {                 // single farms
    const x = (rnd() * 2 - 1) * 39000, z = -4500 + rnd() * 34000;
    if (known(x, z) || Math.abs(z) < 900 || worldHeight(x, z) > 500 || homeForestF(x, z) > 0.5) continue;      // homeForestF: the same farms, roads and ships as always
    lamp(x, z, 5, rnd() < 0.6 ? WARM : COOL, 0.5, 1); out?.farms.push([x, z]);
    if (rnd() < 0.5) lamp(x + 20, z + 25, 4, WARM, 0.3, 1);
  }

  // ---- roads: traffic on the roads of the day scene, then link roads between the new places
  ROADS.forEach((road, i) => {
    const pts = catmull(road.way, 12), main = i === 1;
    for (const s of [-1, 1]) land.lane(s > 0 ? pts : pts.slice().reverse(), road.w * 0.24, main ? 27 : 19, main ? 0.42 : 0.13, main ? 2 : 1);
    if (!main) return;
    let acc = 0;
    for (let k = 1; k < pts.length; k++) {
      acc += 12; if (acc < 48) continue; acc = 0;
      const [x, z] = pts[k];
      if (!downtown(x, z)) lamp(x - 6, z - 6, 9, SODIUM, 0.75, 0);
    }
  });
  const order = places.map((p, i) => i).sort((a, b) => places[b].n - places[a].n);
  order.forEach((i, rank) => {
    if (!rank) return;
    const a = places[i]; let b = null, best = 1e9;
    for (let k = 0; k < rank; k++) { const q = places[order[k]], d = Math.hypot(q.x - a.x, q.z - a.z) / (q.n > 400 ? 1.5 : 1); if (d < best) { best = d; b = q; } }
    const len = Math.hypot(b.x - a.x, b.z - a.z), m = Math.max(2, Math.round(len / 1800)), way = [], big = a.n > 400 && b.n > 400;
    for (let k = 0; k <= m; k++) { const t = k / m, o = k && k < m ? 330 : 0; way.push([lerp(a.x, b.x, t) + (rnd() - 0.5) * o, lerp(a.z, b.z, t) + (rnd() - 0.5) * o]); }
    const pts = catmull(way, 25).filter(([x, z]) => !known(x, z) && worldHeight(x, z) < 650), gap = big ? 50 : 42;
    if (pts.length < 8) return;
    out?.roads.push({ pts, w: big ? 8 : 6 });
    for (const s of [-1, 1]) land.lane(s > 0 ? pts : pts.slice().reverse(), 3, big ? 29 : 21, big ? 0.42 : 0.12, big ? 2 : 1);
    let acc = 0;
    for (let k = 1; k < pts.length; k++) {
      acc += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); if (acc < gap) continue; acc = 0;
      const [x, z] = pts[k], near = Math.min(Math.hypot(x - a.x, z - a.z) - a.r, Math.hypot(x - b.x, z - b.z) - b.r);
      if (big || near < 350) lamp(x + 5, z + 5, 9, SODIUM, 0.8, 1);
    }
  });

  // ---- masts on hills, ships at anchor and under way
  for (let k = 0; k < 11; k++) {
    let bx = 0, bz = 0, bh = -1e9; const x0 = (rnd() * 2 - 1) * 26000, z0 = 5000 + rnd() * 14000;
    for (let q = 0; q < 90; q++) { const x = x0 + (rnd() - 0.5) * 5000, z = z0 + (rnd() - 0.5) * 5000, h = worldHeight(x, z); if (h > bh && !(Math.abs(z) < 3500)) { bh = h; bx = x; bz = z; } }
    mast(bx, bz, 60 + rnd() * 50, 1);
  }
  for (let k = 0; k < 15; k++) {
    const x = (rnd() * 2 - 1) * 26000, z = -7500 - rnd() * 17000, a = rnd() * TAU, n = 3 + Math.floor(rnd() * 5);
    for (let q = 0; q < n; q++) land.add(x + Math.cos(a) * q * 24, SEA + 9 + (q % 3) * 6, z + Math.sin(a) * q * 24, 1, 0.9, 0.72, 1.6, 0, 1, 0);
  }
  places.sort((a, b) => b.n - a.n);
  if (out) out.places = places;
  land.towns = places.slice(0, TOWNS - 1).map((p) => ({ x: p.x, z: p.z, r: p.r, s: Math.pow(p.n / 1500, 0.65) }));
}

// ---------------------------------------------------------------- the bridge over the Sarn: 1.7 km of road, two pylons
export const DECK = { x1: 42500, x2: 44270, p1: 43210, p2: 43810, z: BRIDGE.Z, w: 15, top: 96 };
const deckY1 = gridHeight(DECK.x1, DECK.z) + 0.4, deckY2 = gridHeight(DECK.x2, DECK.z) + 0.4;
/** Height of the road on the bridge. */
export const deckY = (x) => (x < 43510 ? lerp(deckY1, 29, sstep(DECK.x1, DECK.p1 + 60, x)) : lerp(29, deckY2, sstep(DECK.p2 - 60, DECK.x2, x))) + 3 * Math.max(0, 1 - ((x - 43510) / 330) ** 2);
function lightBridge(land) {
  const D = DECK, z = D.z;
  for (let x = D.x1 + 10, k = 0; x < D.x2; x += 38, k++) land.add(x, deckY(x) + 9, z + (k % 2 ? 6.6 : -6.6), 1, 0.74, 0.42, 0.95, 0, 1, worldHeight(x, z) > SEA + 1 && deckY(x) - worldHeight(x, z) < 6 ? 0.7 : 0);      // no light on the water far below
  for (const p of [D.p1, D.p2]) for (const s of [-1, 1]) {
    land.add(p, D.top + 1.5, z + s * 11, 1, 0.07, 0.04, 1.6, 1, 1, 0); land.add(p, 58, z + s * 13.5, 1, 0.07, 0.04, 0.8, 0, 1, 0);
    for (const y of [36, 50, 66, 82]) land.add(p, y, z + s * 12, 0.9, 0.95, 1, 0.8, 0, 1, 0);                  // floodlit pylons
  }
  for (let x = D.p1 + 20; x < D.p2; x += 40) for (const s of [-1, 1]) land.add(x, cableY(x) + 0.5, z + s * 9, 0.85, 0.93, 1, 0.42, 0, 1, 0);     // necklace on the main cable
  const lane = []; for (let x = D.x1; x <= D.x2; x += 15) lane.push([x, z]);
  for (const s of [-1, 1]) land.lane(s > 0 ? lane : lane.slice().reverse(), 2.6, 23, 0.4, 2, (x) => deckY(x));
}
const cableY = (x) => { const m = 43510, sag = deckY(m) + 5; return sag + (DECK.top - sag) * ((x - m) / 300) ** 2; };
function buildBridge() {
  const G = new Geo(), R = new Geo(), D = DECK, z = D.z, CON = [0.96, 0.95, 0.9], DK = [0.50, 0.51, 0.50], STEEL = [0.40, 0.47, 0.49], CAB = [0.95, 0.96, 0.96];
  const beam = (a, b, w, col) => {                 // four-sided bar between two points
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz), h = Math.hypot(dx, dz) || 1e-6;
    const s = [-dz / h * w / 2, 0, dx / h * w / 2], u = [-dy * dx / (h * l) * w / 2, h / l * w / 2, -dy * dz / (h * l) * w / 2];
    const c = [[1, 1], [-1, 1], [-1, -1], [1, -1]], P = (o, [p, q]) => [o[0] + s[0] * p + u[0] * q, o[1] + s[1] * p + u[1] * q, o[2] + s[2] * p + u[2] * q];
    for (let k = 0; k < 4; k++) G.quad(P(a, c[k]), P(b, c[k]), P(b, c[(k + 1) % 4]), P(a, c[(k + 1) % 4]), col);
  };
  const hw = D.w / 2;
  for (let x = D.x1; x < D.x2; x += 15) {          // box girder, road, railings
    const e = Math.min(x + 15, D.x2), y = deckY(x), f = deckY(e), P = (X, Y, Z) => [X, Y, z + Z];
    R.quad(P(x, y, hw - 1.4), P(e, f, hw - 1.4), P(e, f, -hw + 1.4), P(x, y, -hw + 1.4), [1, 1, 1], [x / 24, 0, e / 24, 1]);
    for (const s of [-1, 1]) {
      const a = s * hw, b = s * (hw - 1.4), up = (Y) => Y + 0.25;
      const q = (A, B, C, E, c) => (s > 0 ? G.quad(A, B, C, E, c) : G.quad(B, A, E, C, c));
      q(P(x, up(y), a), P(e, up(f), a), P(e, up(f), b), P(x, up(y), b), CON);                                         // walkway
      q(P(x, y - 2.6, a * 0.72), P(e, f - 2.6, a * 0.72), P(e, up(f), a), P(x, up(y), a), DK);                       // side of the girder
      for (const h of [0.75, 1.25]) beam(P(x, y + h, a), P(e, f + h, a), 0.12, STEEL);
      beam(P(x, y, a), P(x, y + 1.3, a), 0.14, STEEL);
    }
    G.quad(P(e, f - 2.6, hw * 0.72), P(x, y - 2.6, hw * 0.72), P(x, y - 2.6, -hw * 0.72), P(e, f - 2.6, -hw * 0.72), DK);
  }
  const pier = (x) => { const g = Math.min(gridHeight(x, z), 1e3) - 3, y = deckY(x) - 2.6; if (y - g < 4) return; for (const s of [-1, 1]) G.box(x, g, z + s * 3.4, 2.2, y - g, 2.4, CON); G.box(x, y - 1.6, z, 2.8, 1.6, 11, CON); };
  for (let x = D.x1 + 48; x < D.p1 - 20; x += 48) pier(x);
  for (let x = D.p2 + 48; x < D.x2 - 20; x += 48) pier(x);
  for (const p of [D.p1, D.p2]) {
    G.box(p, -22, z, 16, 24, 40, [0.56, 0.56, 0.53]);                                                                    // footing in the river
    for (const s of [-1, 1]) for (let k = 0; k < 6; k++) { const y0 = 2 + k * (D.top - 2) / 6, y1 = 2 + (k + 1) * (D.top - 2) / 6, o = (y) => s * (13.5 - 4.5 * (y / D.top)); beam([p, y0, z + o(y0)], [p, y1 + 0.05, z + o(y1)], 5.2 - k * 0.34, CON); }
    for (const y of [22.5, 60, 90]) G.box(p, y, z, 3.6, y > 80 ? 5 : 3.4, 22, CON);
  }
  for (const s of [-1, 1]) {
    const c = s * 9;
    for (let x = D.p1; x < D.p2 - 1; x += 20) { beam([x, cableY(x), z + c], [x + 20, cableY(x + 20), z + c], 1.3, CAB); if (x > D.p1) beam([x, deckY(x) + 0.2, z + s * hw], [x, cableY(x), z + c], 0.28, CAB); }
    for (const [p, a] of [[D.p1, D.p1 - 300], [D.p2, D.p2 + 300]]) {
      const n = 15, at = (k) => { const t = k / n; return [lerp(p, a, t), lerp(D.top, deckY(a) + 0.6, t) - 26 * t * (1 - t), z + lerp(c, s * hw, t)]; };
      for (let k = 0; k < n; k++) { beam(at(k), at(k + 1), 1.3, CAB); if (k) { const q = at(k); beam([q[0], deckY(q[0]) + 0.2, z + s * hw], q, 0.28, CAB); } }
      G.box(a, deckY(a) - 5, z + s * hw, 9, 6.5, 3, CON);
    }
  }
  return { g: G.arrays(), r: R.arrays() };
}

// ---------------------------------------------------------------- the land outside the home of Skyhaven
const outerPlace = (x, z) => x > -45000 && x < 120000 && z > -5000 && z < 140000 && (Math.abs(x) > 39500 || z > 38500);
const siteGap = (x, z) => Math.min(...PADS.map((s) => Math.hypot(s.frame.x - x, s.frame.z - z)));

/** Towns of the landmark list, main roads, and villages, farms and roads outside the old 40 km box. */
export function growOuter(land, out) {
  const rnd = rng(90211), net = new StreetNet(), { lamp, town, works, mast } = grower(land, rnd, out, net);
  const places = out.places, mine = [];
  const found = (x, z, n, r, o, seeds) => { town(x, z, n, r, 1, null, seeds); const p = { x, z, n, r, ...o }; places.push(p); mine.push(p); return p; };
  const main = MAIN.map((road) => ({ road, pts: catmull(road.way, 12) })); for (const m of main) net.add(m.pts.filter((p, k) => k % 3 === 0));
  for (const l of LANDMARKS) if (l.kind === 'town') found(l.X, l.Z, Math.round(0.0006 * l.r * l.r + 60), l.r, { name: l.name }, main.map((m) => m.pts.filter((p, k) => k % 3 === 0 && Math.hypot(p[0] - l.X, p[1] - l.Z) < l.r)).filter((q) => q.length > 3));
  works(21050, 1150, 60, 260, 1); works(67900, 103500, 90, 420, 1); works(64400, 100300, 70, 320, 1); works(48300, 8250, 26, 150, 1);
  for (const { road, pts } of main) {
    out.roads.push({ pts, w: road.w, big: road.big });
    for (const s of [-1, 1]) land.lane(s > 0 ? pts : pts.slice().reverse(), road.w * 0.24, road.big ? 25 : 16, road.big ? 0.3 : 0.1, road.big ? 2 : 1);
    let acc = 0;
    for (let k = 1; k < pts.length; k++) {
      acc += 12; if (acc < 48) continue; acc = 0;
      const [x, z] = pts[k]; if (road.lit || places.some((p) => p.n > 60 && Math.hypot(p.x - x, p.z - z) < p.r + 260)) lamp(x + 6, z + 6, 9, SODIUM, 0.8, 1);
    }
  }
  lightBridge(land);
  // the land side of Varnholt: access road, the light under the car park masts (the lamps themselves belong to the airport), multi-storey car park, hotel, offices
  const V = SITES.VSVH.frame, at = (x, z, h, size, pool, c = WARM) => { const [X, Z] = toWorld(V, x, z); land.add(X, gridHeight(X, Z) + h, Z, ...c, size, 0, 1, pool); };
  for (let x = -330; x < 356; x += 38) at(x, 577, 8, 0.85, 0.8); for (let z = 612; z < 1500; z += 42) at(z < 960 ? 373 : 373 + (z - 960) * 0.085, z, 8, 0.8, 0.7, SODIUM);
  for (let x = -185; x < 190; x += 84) for (const z of [621, 647, 673]) at(x, z, 9.2, 0, 1.1);
  for (let x = -330; x < -245; x += 21) for (const z of [609, 671]) for (const y of [2.6, 5.7, 8.8]) at(x, z, y, 0.42, y < 3 ? 0.6 : 0);
  for (const [x, z] of [[296, 646], [330, 646], [364, 646], [446, 572], [470, 572], [494, 572], [640, 560], [820, 560], [1000, 560]]) at(x, z, 4.5, 0.6, 0.7);
  const free = (x, z, gap) => places.every((p) => Math.hypot(p.x - x, p.z - z) > gap + p.r);
  const level = (x, z, r) => { const h = worldHeight(x, z); return h > SEA + 3 && h < 470 && Math.abs(worldHeight(x + r, z) - h) < r * 0.09 && Math.abs(worldHeight(x, z + r) - h) < r * 0.09; };
  for (let k = 0, made = 0; k < 9000 && made < 400; k++) {
    const x = -45000 + rnd() * 165000, z = -5000 + rnd() * 145000, big = made < 22, n = big ? 260 + rnd() * rnd() * 620 : 16 + rnd() * rnd() * 150, r = big ? 620 + rnd() * 620 : 140 + n * 3.2;
    if (!outerPlace(x, z) || siteGap(x, z) < (big ? 6500 : 3300) + r || !level(x, z, big ? 300 : 120) || !free(x, z, big ? 6500 : 1900)) continue;
    found(x, z, n, r); made++;
    if (big && rnd() < 0.7) works(x + r * 1.1, z + (rnd() - 0.5) * r, 45, 230, 1);
  }
  for (let k = 0; k < 3600; k++) {                 // farms
    const x = -45000 + rnd() * 165000, z = -5000 + rnd() * 145000, h = worldHeight(x, z);
    if (!outerPlace(x, z) || h > 520 || h < SEA + 2 || (h > 200 && plainF(x, z) < 0.6) || forestF(x, z) > 0.45 || !landAllowed(x, z)) continue;
    lamp(x, z, 5, rnd() < 0.6 ? WARM : COOL, 0.5, 1); out.farms.push([x, z]);
    if (rnd() < 0.5) lamp(x + 20, z + 25, 4, WARM, 0.3, 1);
  }
  // Roads: from each place to a bigger one near it, on dry land and not over an airport.
  mine.sort((a, b) => b.n - a.n);
  mine.forEach((a, rank) => {
    if (a.name) return;
    const near = mine.slice(0, rank).map((q) => [Math.hypot(q.x - a.x, q.z - a.z) / (q.n > 250 ? 1.4 : 1), q]).sort((p, q) => p[0] - q[0]).slice(0, 5);
    for (const [, b] of near) {
      const len = Math.hypot(b.x - a.x, b.z - a.z); if (len > 26000) continue;
      const m = Math.max(2, Math.round(len / 1500)), way = [], big = a.n > 250 && b.n > 250;
      for (let k = 0; k <= m; k++) { const t = k / m, o = k && k < m ? 300 : 0; way.push([lerp(a.x, b.x, t) + (rnd() - 0.5) * o, lerp(a.z, b.z, t) + (rnd() - 0.5) * o]); }
      const pts = catmull(way, 25); let bad = 0, last = worldHeight(...pts[0]);
      for (const [x, z] of pts) { const h = worldHeight(x, z); if (h < SEA + 1 || h > 620 || Math.abs(h - last) > 5.5 || !sceneryAllowed(x, z)) bad++; last = h; }
      if (bad > 2) continue;
      out.roads.push({ pts, w: big ? 8 : 6, big });
      for (const s of [-1, 1]) land.lane(s > 0 ? pts : pts.slice().reverse(), 2, big ? 26 : 19, big ? 0.3 : 0.08, big ? 2 : 1);
      let acc = 0;
      for (let k = 1; k < pts.length; k++) {
        acc += 25; if (acc < (big ? 50 : 42)) continue; acc = 0;
        const [x, z] = pts[k]; if (Math.min(Math.hypot(x - a.x, z - a.z) - a.r, Math.hypot(x - b.x, z - b.z) - b.r) < (big ? 700 : 260)) lamp(x + 5, z + 5, 9, SODIUM, 0.8, 1);
      }
      break;
    }
  });
  for (let k = 0; k < 26; k++) {                   // masts on hills
    let bx = 0, bz = 0, bh = -1e9; const x0 = -40000 + rnd() * 155000, z0 = rnd() * 135000;
    if (!outerPlace(x0, z0) || siteGap(x0, z0) < 9000) continue;
    for (let q = 0; q < 60; q++) { const x = x0 + (rnd() - 0.5) * 5000, z = z0 + (rnd() - 0.5) * 5000, h = worldHeight(x, z); if (h > bh) { bh = h; bx = x; bz = z; } }
    mast(bx, bz, 60 + rnd() * 50, 1); out.masts.push([bx, bz]);
  }
  out.towns = places.slice().sort((a, b) => b.n - a.n).filter((p) => p.n > 90).map((p) => ({ x: p.x, z: p.z, r: p.r, s: Math.pow(p.n / 1500, 0.65) }));
}

// ---------------------------------------------------------------- one square of day scenery (6 km): roads, houses, trees
export const TILE = 6000, CHUNK = 16000;
const WHITE = [1, 1, 1], BCELL = 4, BN = TILE / BCELL;
const WALLS = [[1, 0.98, 0.9], [0.95, 0.86, 0.7], [0.78, 0.45, 0.34], [1.05, 1.05, 1.05], [0.9, 0.8, 0.64], [0.86, 0.9, 0.92]];
const ROOFS = [[0.42, 0.16, 0.1], [0.22, 0.2, 0.2], [0.35, 0.22, 0.14], [0.3, 0.12, 0.1], [0.38, 0.19, 0.12]];
const nameOf = (i, j) => i + ',' + j;

/** Woods and hedges round the fields of the two airports (local frame): tidy rows, not the wild forest. */
function siteTrees() {
  const out = [], rnd = rng(3141);
  const belt = (f, x, z, len, deep, n) => { for (let k = 0; k < n; k++) out.push([...toWorld(f, x + rnd() * len, z + rnd() * deep), rnd() < 0.7 ? 1 : 0, 0.55 + rnd() * 0.9]); };
  const B = SITES.VSVH.frame, C = SITES.VSMY.frame;
  for (let k = 0; k < 74; k++) belt(B, -3600 + rnd() * 7000, rnd() < 0.5 ? -960 - rnd() * 420 : 1180 + rnd() * 380, 120 + rnd() * 220, 14 + rnd() * 50, 46);
  for (let x = -900; x < 900; x += 13) if (x > -380) out.push([...toWorld(B, x + rnd() * 3, 742 + rnd() * 3), 1, 0.62 + rnd() * 0.22]);     // row of limes on the access road
  for (let k = 0; k < 40; k++) belt(C, -2500 + rnd() * 2700, rnd() < 0.5 ? -440 - rnd() * 200 : 640 + rnd() * 160, 60 + rnd() * 150, 8 + rnd() * 40, 24);
  for (let x = -1700; x < -300; x += 5.5) if (rnd() < 0.86) out.push([...toWorld(C, x + rnd() * 3, -300 + rnd() * 3), 1, 0.26 + rnd() * 0.2]);           // hedge along the north side of the field
  for (let x = -1700; x < -300; x += 5.5) if (rnd() < 0.86 && Math.abs(x + 1075) > 14) out.push([...toWorld(C, x + rnd() * 3, 446 + rnd() * 3), 1, 0.28 + rnd() * 0.22]);
  for (const [x, z, s] of [[-1262, 392, 1.6], [-1284, 372, 1.4], [-1246, 414, 1.3], [-955, 398, 1.5], [-930, 385, 1.2], [-905, 402, 1.5], [-880, 380, 1.1], [-1012, 424, 1.2]]) out.push([...toWorld(C, x, z), 1, s]);     // old oaks near the club
  return out;
}

export class Land {
  constructor() {
    const out = { streets: [], works: [], farms: [], roads: [], masts: [], places: [], towns: [] };
    const outer = new LandLights(false);
    this.home = new LandLights(false);
    growLand(this.home, out); growOuter(outer, out);
    this.outer = outer; this.out = out;
    // streets and roads as short pieces with common edges, in the squares that they cross
    this.segs = new Map(); this.near = new Map();
    const put = (map, x, z, v) => { const k = nameOf(Math.floor(x / TILE), Math.floor(z / TILE)); (map.get(k) || map.set(k, []).get(k)).push(v); };
    const line = (pts, w, main, town) => {
      const n = pts.length, N = pts.map((p, k) => { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(n - 1, k + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l * w / 2, -(b[0] - a[0]) / l * w / 2]; });
      for (let k = 1, u = 0; k < n; k++) {
        const a = pts[k - 1], b = pts[k], l = Math.hypot(b[0] - a[0], b[1] - a[1]), mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, s = { a, b, na: N[k - 1], nb: N[k], u, l, w, main, town };
        u += l; put(this.segs, mx, mz, s);
        for (const ox of [-80, 80]) for (const oz of [-80, 80]) { const i = Math.floor((mx + ox) / TILE), j = Math.floor((mz + oz) / TILE); if (i !== Math.floor(mx / TILE) || j !== Math.floor(mz / TILE)) put(this.near, i * TILE + 1, j * TILE + 1, s); }
      }
    };
    for (const r of out.roads) line(r.pts, r.w, 1, null);
    const net = new StreetNet();                    // the streets of the old lamp patterns: only those with room for houses exist by day
    for (const s of out.streets) {
      let pts = s.pts;
      if (!s.net) { const k = pts.findIndex((p, q) => q && net.hit(p[0], p[1], pts[0])); if (k > 0) pts = k > 1 ? [...pts.slice(0, k), net.hit(pts[k][0], pts[k][1], pts[0])] : []; if (pts.length < 3) continue; net.add(pts); }
      line(catmull(pts, 12), s.r > 700 ? 7 : 5.4, 0, s);
    }
    this.things = new Map();
    for (const w of out.works) put(this.things, w.x, w.z, { t: 'works', ...w });
    for (const [x, z] of out.farms) put(this.things, x, z, { t: 'farm', x, z });
    for (const [x, z] of out.masts) put(this.things, x, z, { t: 'mast', x, z });
    for (const p of out.places) put(this.things, p.x, p.z, { t: 'place', ...p });
    for (const t of siteTrees()) put(this.things, t[0], t[1], { t: 'tree', v: t });
  }

  /** Lamps outside the home set, in squares of 16 km (each with its own origin: small numbers, and the camera can cull them). */
  lampChunks() {
    const L = this.outer, map = new Map(), n = L.p.length / 3;
    for (let k = 0; k < n; k++) { const key = nameOf(Math.floor(L.p[k * 3] / CHUNK), Math.floor(L.p[k * 3 + 2] / CHUNK)); (map.get(key) || map.set(key, []).get(key)).push(k); }
    return [...map].map(([key, ids]) => {
      const [i, j] = key.split(',').map(Number), o = [(i + 0.5) * CHUNK, 0, (j + 0.5) * CHUNK], m = ids.length, p = new Float32Array(m * 3), c = new Float32Array(m * 3), t = new Float32Array(m * 3), q = new Float32Array(m * 4);
      ids.forEach((k, v) => { for (let a = 0; a < 3; a++) { p[v * 3 + a] = L.p[k * 3 + a] - o[a]; c[v * 3 + a] = L.c[k * 3 + a]; t[v * 3 + a] = L.to[k * 3 + a]; } for (let a = 0; a < 4; a++) q[v * 4 + a] = L.m[k * 4 + a]; });
      return { o, p, c, t, m: q };
    });
  }

  /** The light of all street lamps on the ground, +-14 km round a patch centre. */
  lampMap(X0, Z0) {
    const map = new Uint8Array(LAMP_N * LAMP_N * 2);
    for (const L of [this.home, this.outer]) for (let k = 0, n = L.q.length; k < n; k++) {
      if (!L.q[k]) continue;
      const x = L.p[k * 3] - X0, z = L.p[k * 3 + 2] - Z0;
      if (Math.abs(x) < LAMP_HALF && Math.abs(z) < LAMP_HALF) splat(map, x, z, L.c[k * 3 + 2] > 0.75 ? 1 : 0, 75 * L.q[k]);
    }
    return map;
  }

  /** Everything that stands in one square. Coordinates relative to its centre. */
  tile(ti, tj) {
    const X0 = (ti + 0.5) * TILE, Z0 = (tj + 0.5) * TILE, key = nameOf(ti, tj), rnd = rng(ti * 7349 + tj * 91193 + 77), G = new Geo(), W = new Geo(), R = new Geo();
    const used = new Uint8Array(BN * BN), pick = (a) => a[Math.floor(rnd() * a.length)], gh = gridHeight;
    const cell = (x, z) => { const i = Math.floor((x - X0) / BCELL + BN / 2), j = Math.floor((z - Z0) / BCELL + BN / 2); return i < 0 || j < 0 || i >= BN || j >= BN ? -1 : j * BN + i; };
    const segs = this.segs.get(key) || [], things = this.things.get(key) || [];
    for (const s of segs.concat(this.near.get(key) || [])) for (let d = 0; d <= s.l; d += 3) for (let o = -s.w / 2; o <= s.w / 2 + 0.1; o += s.w / 3) {
      const t = d / (s.l || 1), c = cell(lerp(s.a[0], s.b[0], t) + s.na[0] / s.w * 2 * o, lerp(s.a[1], s.b[1], t) + s.na[1] / s.w * 2 * o); if (c >= 0) used[c] = 1;
    }
    for (const s of segs) {
      const P = (p, n, q) => { const x = p[0] + n[0] * q, z = p[1] + n[1] * q; return [x - X0, roadY(x, z) - (s.main ? 0 : 0.05), z - Z0]; };
      if (!s.main && !landAllowed((s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2)) continue;
      if (s.main && (worldHeight(...s.a) < SEA - 0.5 || worldHeight(...s.b) < SEA - 0.5)) continue;
      R.quad(P(s.a, s.na, -1), P(s.b, s.nb, -1), P(s.b, s.nb, 1), P(s.a, s.na, 1), WHITE, s.main ? [s.u / 24, 0, (s.u + s.l) / 24, 1] : [s.u / 24, 0.12, (s.u + s.l) / 24, 0.42]);
    }
    /** A free, level place for a building? Then it is taken. */
    const take = (x, z, w, d, rot, pad = 1.5) => {
      const c = Math.cos(rot), s = Math.sin(rot), ids = []; let lo = 1e9, hi = -1e9;
      for (let u = -w / 2 - pad; ; u = Math.min(u + 3, w / 2 + pad)) {
        for (let v = -d / 2 - pad; ; v = Math.min(v + 3, d / 2 + pad)) {
          const px = x + u * c + v * s, pz = z - u * s + v * c, q = cell(px, pz); if (q < 0 || used[q]) return null; ids.push(q);
          if (v >= d / 2 + pad) break;
        }
        if (u >= w / 2 + pad) break;
      }
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) { const h = gh(x + (u * c * w + v * s * d) / 2, z + (-u * s * w + v * c * d) / 2); lo = Math.min(lo, h); hi = Math.max(hi, h); }
      if (lo < SEA + 1.6 || hi - lo > 1.5 + 0.09 * (w + d) || !sceneryAllowed(x, z)) return null;
      for (const q of ids) used[q] = 1;
      return { lo, hi };
    };
    const small = (x, z, rot, big) => {            // rot: along the street
      const w = big ? 15 + rnd() * 9 : 8 + rnd() * 5, d = big ? 8.5 + rnd() * 3 : 7 + rnd() * 2.6, f = take(x, z, w, d, rot, 0.5); if (!f) return false;
      const wh = big ? 4.6 : rnd() < 0.6 ? 5.3 : 3, X = x - X0, Z = z - Z0, col = pick(WALLS), roof = pick(ROOFS), rise = d * (0.3 + rnd() * 0.16);
      if (big) G.box(X, f.lo - 1, Z, w, f.hi - f.lo + wh + 1, d, rnd() < 0.5 ? [0.48, 0.17, 0.12] : [0.5, 0.46, 0.4], rot, null);
      else W.winBox(X, f.lo - 1, Z, w, f.hi - f.lo + wh + 1, d, col, rnd, 4.2, wh > 4 ? 3.1 : 4.2, rot);
      G.gable(X, f.hi + wh, Z, w + 0.8, d + 0.9, rise, big ? [0.36, 0.33, 0.31] : roof, true, big ? [0.48, 0.2, 0.15] : [col[0] * 0.72, col[1] * 0.71, col[2] * 0.68], rot);
      if (!big && rnd() < 0.5) { const c = Math.cos(rot), s = Math.sin(rot); G.box(X + c * w * 0.28, f.hi + wh + rise * 0.55, Z - s * w * 0.28, 0.9, rise * 0.45 + 1, 0.7, [0.4, 0.2, 0.15], rot); }
      return true;
    };
    const block = (x, z, rot, floors) => {
      const w = 16 + rnd() * 14, d = 11 + rnd() * 3, f = take(x, z, w, d, rot, 0.6); if (!f) return false;
      const h = floors * 3.3, X = x - X0, Z = z - Z0, y = f.hi + h, flat = rnd() < 0.35;
      W.winBox(X, f.lo - 1, Z, w, y - f.lo + 1, d, pick(WALLS), rnd, 3.1, 3.3, rot);
      if (flat) { G.box(X, y - 0.1, Z, w + 0.3, 0.9, d + 0.3, [0.5, 0.49, 0.47], rot, [0.27, 0.27, 0.28]); G.box(X + rnd() * 3, y + 0.8, Z, 4, 1.8, 3.4, [0.5, 0.5, 0.5], rot); }
      else G.gable(X, y, Z, w + 0.5, d + 0.9, 3.4 + rnd() * 1.4, pick(ROOFS), true, [0.66, 0.62, 0.55], rot);
      return true;
    };
    const spire = (X, y, Z, w, h, top, col, roof, rot) => { G.box(X, y, Z, w, h, w, col, rot, null); const c = Math.cos(rot + Math.PI / 4), s = Math.sin(rot + Math.PI / 4), r = w * 0.76, q = [0, 1, 2, 3].map((k) => { const a = k * Math.PI / 2; return [X + r * (Math.cos(a) * c + Math.sin(a) * s), y + h, Z + r * (Math.sin(a) * c - Math.cos(a) * s)]; }); for (let k = 0; k < 4; k++) G.tri(q[(k + 1) % 4], q[k], [X, y + h + top, Z], roof); };
    const tank = (X, y, Z, r, h, col) => { G.cyl(X, y, Z, r, r, h, col, 16, null); G.cyl(X, y + h, Z, r, 0.5, r * 0.35, [col[0] * 0.85, col[1] * 0.86, col[2] * 0.88], 16); };

    for (const o of things) if (o.t === 'place') {
      // the church first: it needs the best place
      for (let k = 0; k < 40; k++) {
        const a = rnd() * TAU, d = 22 + k * 3, x = o.x + Math.cos(a) * d, z = o.z + Math.sin(a) * d, rot = rnd() * 0.5 - 0.25, big = o.r > 550, L = big ? 38 : 20, B = big ? 15 : 9, f = take(x, z, L + B, B + 3, rot, 2); if (!f) continue;
        const X = x - X0, Z = z - Z0, c = Math.cos(rot), s = Math.sin(rot), at = (u, v) => [X + u * c + v * s, Z - u * s + v * c], st = o.name === 'Ostwick' ? [0.8, 0.78, 0.72] : [0.62, 0.58, 0.5], nh = big ? 11 : 6.5, [nx, nz] = at(4, 0), sl = [0.25, 0.27, 0.29];
        G.box(nx, f.lo - 1, nz, L, nh + 1 + f.hi - f.lo, B, st, rot, null); G.gable(nx, f.hi + nh, nz, L + 0.6, B + 0.9, B * 0.62, sl, true, st, rot);
        const cop = o.name === 'Ostwick' ? [0.33, 0.52, 0.45] : sl;
        if (o.name === 'Ostwick') for (const q of [-1, 1]) { const [tx, tz] = at(-L / 2 + 1, q * 5.4); spire(tx, f.lo - 1, tz, 6.4, 33, 21, st, cop, rot); }     // two green copper spires: the mark of the town
        else { const [tx, tz] = at(-L / 2 + 1, 0); spire(tx, f.lo - 1, tz, big ? 7.5 : 4.6, big ? 32 : 15, big ? 20 : 9, st, cop, rot); }
        break;
      }
      if (o.name === 'Ostwick') {                 // white water tower on the south side, visible from far away
        for (let k = 0; k < 30; k++) { const x = o.x - 260 + rnd() * 120, z = o.z + 420 + rnd() * 120, f = take(x, z, 16, 16, 0); if (!f) continue; const X = x - X0, Z = z - Z0, w = [0.93, 0.93, 0.9]; G.cyl(X, f.lo - 1, Z, 3.4, 2.7, 30, w, 14, null); G.cyl(X, f.lo + 29, Z, 2.7, 9.5, 7, w, 18, null); G.cyl(X, f.lo + 36, Z, 9.5, 9.5, 4, [0.2, 0.42, 0.6], 18, null); G.cyl(X, f.lo + 40, Z, 9.5, 1, 2.6, w, 18, w); break; }
      }
      if (o.name === 'Varnholt') for (let k = 0, made = 0; k < 60 && made < 7; k++) {      // a small group of tall blocks
        const x = o.x - 520 + rnd() * 330, z = o.z - 420 + rnd() * 300, w = 24 + rnd() * 8, d = 17 + rnd() * 5, f = take(x, z, w, d, 0.3, 5); if (!f) continue; made++;
        const h = 31 + Math.floor(rnd() * 8) * 3.3, t = 0.82 + rnd() * 0.3; W.winBox(x - X0, f.lo - 1, z - Z0, w, h + 1 + f.hi - f.lo, d, [t, t * 0.97, t * 0.9], rnd, 3.4, 3.3, 0.3);
        G.box(x - X0, f.hi + h - 0.1, z - Z0, w + 0.3, 1, d + 0.3, [0.55, 0.55, 0.53], 0.3, [0.3, 0.3, 0.31]); G.box(x - X0, f.hi + h + 0.9, z - Z0, 7, 3, 6, [0.5, 0.5, 0.52], 0.3);
      }
    } else if (o.t === 'works') {
      const c = Math.cos(o.a), s = Math.sin(o.a), at = (u, v) => [o.x + c * u - s * v, o.z + s * u + c * v], rot = -o.a, n = 4 + Math.floor(o.w / 42);
      for (let k = 0; k < n * 4; k++) {
        const [x, z] = at((rnd() * 2 - 1) * o.w, (rnd() * 2 - 1) * o.w * 0.55), w = 34 + rnd() * 62, d = 22 + rnd() * 26, f = take(x, z, w, d, rot, 5); if (!f) continue;
        const h = 7 + rnd() * 6, X = x - X0, Z = z - Z0, col = pick([[0.72, 0.74, 0.76], [0.56, 0.62, 0.68], [0.76, 0.73, 0.64], [0.44, 0.5, 0.47]]), roof = [0.25 + rnd() * 0.14, 0.26 + rnd() * 0.13, 0.27 + rnd() * 0.13];
        G.box(X, f.lo - 1, Z, w, h + 1 + f.hi - f.lo, d, col, rot, null); G.gable(X, f.hi + h, Z, w + 0.4, d + 0.4, d * 0.1, roof, true, col, rot);
        if (rnd() < 0.3) for (let q = 0; q < 3; q++) { const u = w / 2 + 9, v = (q - 1) * 10.5, x2 = x + u * c - v * s, z2 = z + u * s + v * c, g = take(x2, z2, 9, 9, 0, 0); if (g) tank(x2 - X0, g.lo - 1, z2 - Z0, 4.3, 13, [0.82, 0.82, 0.8]); }
      }
      G.cyl(o.x - X0, gh(o.x, o.z) - 1, o.z - Z0, 2.4, 1.5, 70, [0.66, 0.6, 0.55], 12, [0.1, 0.1, 0.1]);
      G.cyl(o.x - X0, gh(o.x, o.z) + 60, o.z - Z0, 1.72, 1.6, 4, [0.6, 0.08, 0.06], 12, null);
    } else if (o.t === 'farm') {
      const rot = rnd() * Math.PI, c = Math.cos(rot), s = Math.sin(rot);
      small(o.x, o.z, rot, false); small(o.x + c * 26, o.z - s * 26, rot, true); if (rnd() < 0.6) small(o.x + s * 24, o.z + c * 24, rot + Math.PI / 2, true);
      if (rnd() < 0.3) { const x = o.x + c * 44, z = o.z - s * 44, f = take(x, z, 6, 6, 0, 0); if (f) tank(x - X0, f.lo - 1, z - Z0, 2.6, 11, [0.7, 0.72, 0.74]); }
    } else if (o.t === 'mast') {
      const y = gh(o.x, o.z), h = 62; for (let k = 0; k < 8; k++) G.cyl(o.x - X0, y + k * h / 8, o.z - Z0, 0.9 - k * 0.07, 0.83 - k * 0.07, h / 8, k % 2 ? [0.9, 0.9, 0.9] : [0.72, 0.1, 0.06], 4, null);
    }
    // houses along the streets
    for (const s of segs) {
      const t = s.town; if (!t) continue;
      const mx = (s.a[0] + s.b[0]) / 2, mz = (s.a[1] + s.b[1]) / 2, dx = (s.b[0] - s.a[0]) / s.l, dz = (s.b[1] - s.a[1]) / s.l, rot = Math.atan2(-dz, dx), d = Math.hypot(mx - t.cx, mz - t.cz) / t.r;
      for (const q of [-1, 1]) {
        if (rnd() > 1 - 0.3 * d) continue;
        const city = t.r > 850 && d < 0.34, old = t.r > 500 && d < 0.5, o = q * (s.w / 2 + (city ? 9.5 : old ? 10.5 + rnd() * 2 : 11 + rnd() * 6)), x = mx - dz * o, z = mz + dx * o;
        if (city ? block(x, z, rot, 3 + Math.floor(rnd() * 3)) : old && rnd() < 0.55 ? block(x, z, rot, 2 + Math.floor(rnd() * 1.6)) : small(x, z, rot + (rnd() < 0.25 ? Math.PI / 2 : 0), rnd() < 0.04)) continue;
      }
    }

    // ---- trees
    const T = [[], []];
    const tree = (x, z, type, s, force) => {
      const c = cell(x, z); if (c < 0 || used[c] || (!force && !sceneryAllowed(x, z))) return;
      const h = worldHeight(x, z); if (h < SEA + 1.5 || h > 820) return;
      T[type].push(x - X0, gh(x, z) - 0.3, z - Z0, s, rnd());
    };
    const area = Math.round(322 * (TILE / 1000) ** 2);
    for (let k = 0; k < area; k++) {
      const x = X0 + (rnd() - 0.5) * TILE, z = Z0 + (rnd() - 0.5) * TILE, h = worldHeight(x, z), fo = forestF(x, z) + sstep(100, 350, h) * 0.9 * (1 - plainF(x, z));
      if (fo < 0.62) { if (rnd() > 0.02) continue; } else if (rnd() > 0.55) continue;
      tree(x, z, rnd() < sstep(20, 200, h) * 0.8 + 0.2 ? 0 : 1, 0.9 + rnd());
    }
    for (let k = 0; k < 150; k++) {               // hedges and rows of trees between the fields
      const x = X0 + (rnd() - 0.5) * TILE, z = Z0 + (rnd() - 0.5) * TILE, a = fieldTurn(x, z) + (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.12, n = 6 + Math.floor(rnd() * 22), sp = 9 + rnd() * 8, bush = rnd() < 0.35, h = worldHeight(x, z);
      if (h > 150 && plainF(x, z) < 0.5) continue;
      for (let s = 0; s < n; s++) tree(x + Math.cos(a) * s * sp + (rnd() - 0.5) * 4, z + Math.sin(a) * s * sp + (rnd() - 0.5) * 4, bush ? 1 : rnd() < 0.3 ? 0 : 1, bush ? 0.3 + rnd() * 0.25 : 0.8 + rnd() * 0.9);
    }
    for (const s of segs) if (s.town && rnd() < 0.7) for (const q of [-1, 1]) { const o = q * (15 + rnd() * 22), l = s.l || 1; tree(s.a[0] - (s.b[1] - s.a[1]) / l * o, s.a[1] + (s.b[0] - s.a[0]) / l * o, 1, 0.45 + rnd() * 0.6); }      // gardens
    for (const o of things) if (o.t === 'tree') tree(o.v[0], o.v[1], o.v[2], o.v[3], true);
    const trees = T.map((b) => {
      const n = b.length / 5, m = new Float32Array(n * 16), c = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) {
        const s = b[k * 5 + 3], r = b[k * 5 + 4], a = r * 6.283, w = s * (0.85 + r * 0.3), ca = Math.cos(a) * w, sa = Math.sin(a) * w;
        m.set([ca, 0, -sa, 0, 0, s, 0, 0, sa, 0, ca, 0, b[k * 5], b[k * 5 + 1], b[k * 5 + 2], 1], k * 16);
        c.set([0.75 + r * 0.5, 0.8 + ((r * 7) % 1) * 0.4, 0.7 + ((r * 13) % 1) * 0.4], k * 3);
      }
      return { n, m, c };
    });
    return { G: G.arrays(), W: W.arrays(), R: R.arrays(), trees, y: gh(X0, Z0) };
  }
  bridge() { return buildBridge(); }
}
