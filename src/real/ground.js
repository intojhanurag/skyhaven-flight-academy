// Ground height for physics at a real airport.
// On the airfield: exactly 0, like Skyhaven. Outside: rays into the loaded tiles on a 40 m grid, at most 4 per frame, never inside a
// physics step. Unknown cells use the last height measured near the aircraft. The values live in memory only.
// ponytail: the height includes trees and roofs, and water counts as land. Upgrade: a real terrain model with land use.
import * as THREE from 'three';

const CELL = 40;
export function createGround(getTiles, R) {
  const known = new Map(), ray = new THREE.Raycaster(), hits = [];
  ray.ray.direction.set(0, -1, 0); ray.firstHitOnly = true;
  let last = 0, turn = 0;
  const key = (i, j) => i * 100003 + j;
  /** The runway strip and its surroundings are flat (0). 200 m blend to the outside (1). */
  const wild = (x, z) => { const dx = Math.max(R.x1 - 400 - x, 0, x - R.x2 - 400), dz = Math.max(Math.abs(z) - 300, 0); return Math.min(1, Math.hypot(dx, dz) / 200); };
  function sample(i, j, near) {
    ray.ray.origin.set(i * CELL, 6000, j * CELL); hits.length = 0;
    getTiles().raycast(ray, hits);
    let y = -Infinity;
    for (const h of hits) y = Math.max(y, h.point.y);
    if (y < -1500) return;                       // nothing, or a coarse whole-earth tile that shows while the fine ones load
    known.set(key(i, j), y); if (near) last = y;
  }
  const at = (x, z, or) => {
    const fx = x / CELL, fz = z / CELL, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, g = (a, b) => known.get(key(a, b)) ?? or;
    return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
  };
  return {
    height(x, z) { const w = wild(x, z); return w && w * at(x, z, last); },
    /** Height ahead, or NaN where nothing is measured yet. */
    ahead(x, z) { const w = wild(x, z); return w && w * at(x, z, NaN); },
    /** Once per frame: measure the cells under the aircraft and the camera, then on the way ahead (22 s: the terrain warning looks that far). */
    refresh(ac, cam) {
      const cells = [], vx = ac.vel[1], vz = -ac.vel[0];
      const add = (x, z, near) => { const i = Math.floor(x / CELL), j = Math.floor(z / CELL); for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (wild((i + a) * CELL, (j + b) * CELL)) cells.push([i + a, j + b, near]); };
      add(ac.x, ac.z, true); add(ac.x + vx, ac.z + vz, true); add(cam.x, cam.z, false);
      for (const s of [2, 4, 11, 22]) add(ac.x + vx * s, ac.z + vz * s, false);
      // First the unknown cells, then the known ones again in turn: heights get better while finer tiles arrive.
      const fresh = cells.filter((c) => !known.has(key(c[0], c[1])));
      for (let n = 0; n < Math.min(cells.length, fresh.length ? 4 : 1); n++) sample(...(fresh[n] || cells[turn++ % cells.length]));
    },
  };
}
