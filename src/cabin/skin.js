// The outside skin at the exits: cuts a hole in the aircraft body where a door is open, and gives the piece of skin that moves away with the door.
import * as THREE from 'three';
import { F, DOORS, DOOR, HATCH, WIN_Y } from './layout.js';
const HY = WIN_Y - F;                      // all heights above the floor
/** Exits as boxes on the skin: [side, z min, z max, y min, y max]. */
export const BOX = { ...Object.fromEntries(Object.entries(DOORS).map(([k, d]) => [k, [d.x, d.z - DOOR.w / 2, d.z + DOOR.w / 2, F - 0.02, F + DOOR.h]])) };
for (const [s, n] of [[-1, 'L'], [1, 'R']]) HATCH.forEach((z, i) => { BOX['W' + n + i] = [s, z - 0.235, z + 0.235, F + HY - 0.55, F + HY + 0.465]; });
const IDS = Object.keys(BOX);

export function createSkin(acGroup) {
  const src = [], made = [], panels = {}, on = { value: IDS.map(() => 0) }, A = { value: IDS.map((k) => new THREE.Vector4(...BOX[k].slice(1))) }, S = { value: IDS.map((k) => BOX[k][0]) };
  acGroup.traverse((m) => { if (m.isMesh && /^airframe(paint|static|placard|glass)$/.test(m.name)) src.push({ m, mat: m.material }); });
  // only: number of the one box to keep. Otherwise: leave out all boxes that are open
  const wrap = (mat, only) => { const c = mat.clone(); c.onBeforeCompile = (s, r) => { mat.onBeforeCompile(s, r); Object.assign(s.uniforms, { uCutOn: on, uCutBox: A, uCutSide: S, uCutOnly: { value: only } });
    s.vertexShader = 'varying vec3 vCut;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCut = position;');
    s.fragmentShader = `varying vec3 vCut; uniform float uCutOn[${IDS.length}], uCutSide[${IDS.length}]; uniform vec4 uCutBox[${IDS.length}]; uniform int uCutOnly;\n` + s.fragmentShader.replace('void main() {', `void main() { bool hit = false; for (int i = 0; i < ${IDS.length}; i++) { vec4 b = uCutBox[i]; if (vCut.x * uCutSide[i] < 1.2 || vCut.z < b.x || vCut.z > b.y || vCut.y < b.z || vCut.y > b.w) continue; if (i == uCutOnly || (uCutOnly < 0 && uCutOn[i] > 0.5)) hit = true; } if (hit == (uCutOnly < 0)) discard;`); };
    c.customProgramCacheKey = () => mat.customProgramCacheKey() + '|cut'; made.push(c); return c; };
  let cut = false;
  return {
    set(id, open) { if (!cut && open) { cut = true; for (const s of src) s.m.material = wrap(s.mat, -1); } on.value[IDS.indexOf(id)] = open ? 1 : 0; },
    /** The painted skin of one exit as a mesh of its own (all triangles that touch the box). */
    panel(id) {
      if (panels[id]) return panels[id]; const g = new THREE.Group(), [side, z0, z1, y0, y1] = BOX[id], e = 0.01; g.matrixAutoUpdate = false; g.name = 'skin-' + id;
      for (const { m, mat } of src) { const p = m.geometry.attributes.position.array, I = m.geometry.index.array, keep = []; for (let i = 0; i < I.length; i += 3) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9, x = -1e9; for (let k = 0; k < 3; k++) { const q = I[i + k] * 3; a = Math.min(a, p[q + 2]); b = Math.max(b, p[q + 2]); c = Math.min(c, p[q + 1]); d = Math.max(d, p[q + 1]); x = Math.max(x, p[q] * side); } if (x > 1.2 && b > z0 - e && a < z1 + e && d > y0 - e && c < y1 + e) keep.push(I[i], I[i + 1], I[i + 2]); }
        if (!keep.length) continue; const geo = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(m.geometry.attributes)) geo.setAttribute(n, a); geo.setIndex(keep); const q = new THREE.Mesh(geo, wrap(mat, IDS.indexOf(id))); q.renderOrder = m.renderOrder; q.frustumCulled = false; q.castShadow = m.castShadow; q.receiveShadow = m.receiveShadow; g.add(q); }
      (src[0]?.m.parent || acGroup).add(g); return (panels[id] = g);
    },
    dispose() { for (const s of src) s.m.material = s.mat; for (const g of Object.values(panels)) { g.removeFromParent(); g.traverse((m) => m.geometry?.setIndex(null)); } for (const m of made) m.dispose(); },
  };
}
