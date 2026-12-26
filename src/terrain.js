// Ground height for physics, autopilot and the 3D world, in the LOCAL frame of the active airport.
// Local space: +X landing direction, +Y up, +Z right of it (Skyhaven: +X east, +Z south). Metres. The airport sits on flat ground at y = 0.
// Altimeter (MSL) altitude in metres = y + MSL_OFFSET.
// The real ground of the whole world is world-terrain.js. This file only looks at it from the active airport.
import { worldHeight } from './world-terrain.js';
import { SITES } from './airports.js';

/** The active airport frame (nav.js makeFrame). Skyhaven at the start. */
export let frame = SITES.VSKH.frame;
export let SEA_LEVEL = -4;   // the sea surface in this frame
export let MSL_OFFSET = 4;   // Skyhaven is 4 m (13 ft) above mean sea level
/** Another airport of the Skyhaven world becomes the active one. Call setAirport() and rebaseAircraft() in the same step (route-flight.js does it). */
export function setFrame(f) { frame = f || SITES.VSKH.frame; MSL_OFFSET = frame.msl; SEA_LEVEL = -frame.msl; }
/** Real airports: the height of y = 0 above mean sea level here (field elevation + the curve of the Earth). */
export function setMsl(v) { MSL_OFFSET = v; }

// Real-world scenery: another source of ground height, (x, z) => metres. null = the invented Skyhaven world.
let source = null;
export function setTerrainSource(fn) { source = fn; }

/** Raw terrain height (can be below the sea surface). */
export function terrainHeight(x, z) {
  if (source) return source(x, z);
  const f = frame;
  return f.off === 0 && f.x === 0 && f.z === 0 ? worldHeight(x, z) : worldHeight(f.x + x * f.c - z * f.s, f.z + x * f.s + z * f.c) - f.dy;
}

/** Height of the surface an aircraft can touch (land or water). */
export function groundHeight(x, z) {
  return source ? source(x, z) : Math.max(terrainHeight(x, z), SEA_LEVEL);
}

export function isWater(x, z) {
  return !source && terrainHeight(x, z) < SEA_LEVEL;
}
