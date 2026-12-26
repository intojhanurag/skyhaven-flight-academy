// The terrain formula of the game before the route world (three airports) existed. test/route.mjs compares Skyhaven with it, bit for bit. Do not change.
// Pure terrain maths. No THREE. Used by physics, autopilot and the 3D world.
// World space everywhere: +X east, +Y up, +Z south. Metres.
// The airport sits on flat ground at y = 0. The sea surface is at y = SEA_LEVEL.
// Altimeter (MSL) altitude in metres = y + MSL_OFFSET.

export const SEA_LEVEL = -4;
export let MSL_OFFSET = 4; // airport elevation is 4 m (13 ft) above mean sea level
/** Real airports: the height of y = 0 above mean sea level here (field elevation + the curve of the Earth). */
export function setMsl(v) { MSL_OFFSET = v; }

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Flat rectangle that holds the whole airport (runway, approach lights, buildings).
const FLAT = { x1: -2700, x2: 2700, z1: -700, z2: 950 };

// Real-world scenery: another source of ground height, (x, z) => metres. null = the invented Skyhaven terrain.
let source = null;
export function setTerrainSource(fn) { source = fn; }

/** Raw terrain height (can be below the sea surface). */
export function terrainHeight(x, z) {
  if (source) return source(x, z);
  const dx = Math.max(FLAT.x1 - x, 0, x - FLAT.x2);
  const dz = Math.max(FLAT.z1 - z, 0, z - FLAT.z2);
  const d = Math.hypot(dx, dz);
  if (d <= 200) return 0;
  const mask = smooth(200, 3500, d);

  const hills =
    60 * Math.sin(x * 0.0007 + 1.3) * Math.cos(z * 0.0009 + 0.5) +
    30 * Math.sin(x * 0.0021 + z * 0.0017) +
    12 * Math.sin(x * 0.006 - z * 0.005 + 2.0);

  // Mountain range far to the south (controlled-flight-into-terrain danger area).
  const m = smooth(9000, 22000, z);
  const mountains =
    m * (600 + 500 * Math.sin(x * 0.00023 + 1.0) * Math.sin(z * 0.00031) +
      250 * Math.abs(Math.sin(x * 0.0011 + z * 0.0007)));

  // The land slopes down into the sea to the north.
  const sea = -smooth(3000, 6500, -z) * 140;

  return mask * (hills * 0.6 + 25 + mountains + sea);
}

/** Height of the surface an aircraft can touch (land or water). */
export function groundHeight(x, z) {
  return source ? source(x, z) : Math.max(terrainHeight(x, z), SEA_LEVEL);
}

export function isWater(x, z) {
  return !source && terrainHeight(x, z) < SEA_LEVEL;
}
