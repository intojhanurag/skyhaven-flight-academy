// The 3D world: sky, terrain, airport, lights, weather.
// World space: +X east, +Y up, +Z south, metres. Heading 0 = north (-Z).
// The procedural base remains playable while the optional local scans load.
import * as THREE from 'three';
import { terrainHeight, SEA_LEVEL, frame as activeFrame } from './terrain.js';
import { AIRPORT, GLIDE_DEG } from './airport.js';
import { SITES } from './airports.js';
import { placeOf, toLocal, toWorld } from './nav.js';
import { Geo, clamp, lerp, frac, sstep, rng, arcPts, turnPts, catmull } from './geo.js';
import { LOOK } from './world-sites.js';
import { worldHeight } from './world-terrain.js';
import { LandLights, growLand, buildPatch, patchCentre, depthMap, gridHeight, sceneryAllowed, forestF, homeForestF, RAND, RAND_N, WOODS, WOOD_BASE, HOME_WOODS, DISTRICT, CITY, ROADS, VILLAGES, TILE, TILES, DEPTH_N, LAMP_HALF, LAMP_N, TOWNS, SEA, Y_GRASS } from './world-land.js';

const DEG = Math.PI / 180;
const HOME_DEF = structuredClone(AIRPORT);       // Skyhaven, as it is when the game loads
/** One airport to build: its data, and what the builder needs from it again and again. Local frame: runway on the X axis. */
function siteInfo(id, def) {
  // Runway ends ordered west to east (object key order is not reliable for names like '09' and '27').
  const RW = def.runway, ends = Object.values(RW.ends).sort((a, b) => a.thr[0] - b.thr[0]);
  return { id, def, RW, half: RW.width / 2, across: RW.width + 2 * RW.shoulder, ends, name: ends.map((e) => e.name).join('-'), look: LOOK[id] || LOOK.VSKH };
}
// The aircraft carries five lamps that are often off or far away. three.js computes the full material for each of them: skip those.
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replaceAll('RE_Direct( directLight,', 'if ( directLight.visible ) RE_Direct( directLight,');

const Y_MARK = 0.02;     // paint. The physics ground is y = 0 = runway top; the lawn is at Y_GRASS

Geo.prototype.build = function () {
  const a = this.arrays(), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(a.n, 3));
  g.setAttribute('color', new THREE.BufferAttribute(a.c, 3)); g.setAttribute('uv', new THREE.BufferAttribute(a.u, 2)); g.setIndex(new THREE.BufferAttribute(a.i, 1));
  return g;
};
export { Geo };

// World coordinates in the shaders. The game runs in the frame of one airport (nav.js); the land, the clouds and the sky belong to the world.
const FRAME_GLSL = /* glsl */`
uniform vec4 wFrame; uniform float wDy;      // place of the active airport in the world, cos and sin of its angle, height of its field
vec2 turnW(vec2 d) { return vec2(d.x * wFrame.z - d.y * wFrame.w, d.x * wFrame.w + d.y * wFrame.z); }
vec2 turnL(vec2 d) { return vec2(d.x * wFrame.z + d.y * wFrame.w, d.y * wFrame.z - d.x * wFrame.w); }
vec2 toWorld(vec2 p) { return wFrame.xy + turnW(p); }
`;
// The light of the street lamps on the ground: a map round the patch, and the map of the patch before it while one changes into the other.
const LAMPS_GLSL = /* glsl */`
uniform sampler2D wLamps, wLampsB; uniform vec4 wMap; uniform float wMix;
vec2 lampsAt(vec2 p, float bias) {
  vec2 a = texture2D(wLamps, (p - wMap.xy) / ${(LAMP_HALF * 2).toFixed(1)} + 0.5, bias).rg;
  return wMix < 1.0 ? mix(texture2D(wLampsB, (p - wMap.zw) / ${(LAMP_HALF * 2).toFixed(1)} + 0.5, bias).rg, a, wMix) : a;
}
`;

// The random numbers of the land (world-land.js): one cell, or smooth noise between the cells, as four fields.
const LAND_GLSL = /* glsl */`
uniform sampler2D wRand;
vec4 landCell(vec2 c) { return texelFetch(wRand, ivec2(c) & ${RAND_N - 1}, 0); }
vec4 landNoise(vec2 q) { vec2 i = floor(q), f = q - i; return textureLod(wRand, (i + f * f * (3.0 - 2.0 * f) + 0.5) / ${RAND_N}.0, 0.0); }
`;

// ---------------------------------------------------------------- textures
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function canvasTex(c, aniso, repeat = false, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

/** Tileable value noise, size x size, `cells` lattice cells per side. Returns Float32Array 0..1. */
function valueNoise(size, cells, rnd) {
  const lat = new Float32Array(cells * cells);
  for (let k = 0; k < lat.length; k++) lat[k] = rnd();
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty), y1 = (y0 + 1) % cells;
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % cells;
      const a = lat[y0 * cells + x0], b = lat[y0 * cells + x1], c = lat[y1 * cells + x0], d = lat[y1 * cells + x1];
      out[y * size + x] = lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
    }
  }
  return out;
}

/** RGBA noise: R = smooth fBm, G = fine fBm, B = white noise, A = very smooth. Mean 0.5. */
function makeNoiseTexture() {
  const S = 256, rnd = rng(1234);
  const mix = (list) => {
    const out = new Float32Array(S * S); let wsum = 0;
    for (const [cells, w] of list) { const n = valueNoise(S, cells, rnd); wsum += w; for (let k = 0; k < out.length; k++) out[k] += n[k] * w; }
    for (let k = 0; k < out.length; k++) out[k] = clamp((out[k] / wsum - 0.5) * 2.1 + 0.5, 0, 1);
    return out;
  };
  const r = mix([[4, 1], [8, 0.5], [16, 0.25], [32, 0.13], [64, 0.07]]);
  const g = mix([[16, 0.5], [32, 0.5], [64, 0.4], [128, 0.3]]);
  const a = mix([[2, 1], [4, 0.6], [8, 0.3]]);
  const data = new Uint8Array(S * S * 4);
  for (let k = 0; k < S * S; k++) {
    data[k * 4] = r[k] * 255; data[k * 4 + 1] = g[k] * 255; data[k * 4 + 2] = rnd() * 255; data[k * 4 + 3] = a[k] * 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

function speckle(ctx, w, h, rnd, n, lo, hi, alpha, size = 1.5) {
  for (let k = 0; k < n; k++) {
    const v = Math.floor(lerp(lo, hi, rnd()));
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha})`;
    ctx.fillRect(rnd() * w, rnd() * h, rnd() * size + 0.5, rnd() * size + 0.5);
  }
}

function makeAsphaltTexture(aniso, base, joints) {
  const c = canvas(256, 256), ctx = c.getContext('2d'), rnd = rng(base * 7 + 3);
  ctx.fillStyle = `rgb(${base},${base},${base + 2})`; ctx.fillRect(0, 0, 256, 256);
  speckle(ctx, 256, 256, rnd, 9000, base - 35, base + 40, 0.35);
  for (let k = 0; k < 14; k++) {   // soft stains
    const v = rnd() < 0.5 ? base - 30 : base + 25;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 40);
    g.addColorStop(0, `rgba(${v},${v},${v},0.25)`); g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.save(); ctx.translate(rnd() * 256, rnd() * 256); ctx.scale(1 + rnd() * 2, 0.6 + rnd()); ctx.fillStyle = g; ctx.fillRect(-40, -40, 80, 80); ctx.restore();
  }
  if (joints) { ctx.fillStyle = 'rgba(60,60,60,0.55)'; ctx.fillRect(0, 0, 256, 2); ctx.fillRect(0, 0, 2, 256); }
  return canvasTex(c, aniso, true);
}

const WHITE_PAINT = 'rgba(236,236,230,0.94)';

function runwayBase(ctx, s, lenM, rnd) {
  // metres: x along, y across 0..60 at a 45 m runway (7.5 m shoulder each side)
  const { RW, across } = s;
  ctx.fillStyle = '#686764'; ctx.fillRect(0, 0, lenM, across);
  ctx.fillStyle = s.look.small ? '#4b4b4b' : '#515154'; ctx.fillRect(0, RW.shoulder, lenM, RW.width);
  if (s.look.full) for (let k = 0; k < lenM * 60; k++) {
    const v = 55 + Math.floor(rnd() * 40);
    ctx.fillStyle = `rgba(${v},${v},${v},0.3)`;
    ctx.fillRect(rnd() * lenM, rnd() * 60, 0.25 + rnd() * 0.5, 0.2 + rnd() * 0.3);
  } else {                                           // the same grain from one small sheet: a new airport must not stop the picture in flight
    const c = canvas(256, 256), g = c.getContext('2d'); for (let k = 0; k < 5200; k++) { const v = 55 + Math.floor(rnd() * 40); g.fillStyle = `rgba(${v},${v},${v},0.3)`; g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 2, 1 + rnd() * 2); }
    ctx.save(); ctx.scale(0.25, 0.117); ctx.fillStyle = ctx.createPattern(c, 'repeat'); ctx.fillRect(0, 0, lenM * 4, across / 0.117); ctx.restore();
  }
  // grooving / paving lanes
  ctx.fillStyle = 'rgba(20,20,20,0.18)';
  for (let y = RW.shoulder; y <= across - RW.shoulder; y += s.look.small ? 4.5 : 7.5) ctx.fillRect(0, y - 0.08, lenM, 0.16);
  ctx.fillStyle = WHITE_PAINT;   // side stripes
  if (s.look.small) return;
  ctx.fillRect(0, RW.shoulder + 0.3, lenM, 0.9); ctx.fillRect(0, across - RW.shoulder - 1.2, lenM, 0.9);
}

/** One runway end: a strip of L metres (1024 at the big airports) that starts 60 m before the threshold. Drawn in metres. */
function makeRunwayEndTexture(aniso, s, name, L) {
  const W = s.look.full ? 8192 : 4096, H = s.look.small ? 256 : 512, c = canvas(W, H), ctx = c.getContext('2d'), rnd = rng(name === '09' ? 9 : name === '27' ? 27 : +name.slice(0, 2) * 31), w = s.across, mid = w / 2, small = s.look.small;
  ctx.scale(W / L, H / w);
  runwayBase(ctx, s, L, rnd);
  const T = 60;   // threshold position along the strip
  if (!small) {
    // blast pad: cover side stripes, yellow chevrons
    ctx.fillStyle = '#434445'; ctx.fillRect(0, 0, T, w);
    ctx.strokeStyle = 'rgba(214,176,40,0.9)'; ctx.lineWidth = 0.9;
    for (let x = 4; x < T - 8; x += 15) { ctx.beginPath(); ctx.moveTo(x, s.RW.shoulder); ctx.lineTo(x + 14, mid); ctx.lineTo(x, w - s.RW.shoulder); ctx.stroke(); }
  }
  ctx.fillStyle = WHITE_PAINT;
  ctx.fillRect(T - 0.9, s.RW.shoulder, small ? 1.2 : 1.8, s.RW.width);                       // threshold bar
  // threshold stripes ("piano keys"), 30 m long: 12 on a 45 m runway, 4 on an 18 m one
  for (let k = 0; k < (small ? 2 : 6); k++) {
    const off = small ? 1.5 + k * 3 : 1.7 + k * 3.4, wd = small ? 1.5 : 1.7;
    ctx.fillRect(T + 6, mid + off, 30, wd); ctx.fillRect(T + 6, mid - off - wd, 30, wd);
  }
  // designation number, readable from the approach (text up = +x, text right = +y)
  ctx.save(); ctx.translate(T + 48, mid); ctx.rotate(Math.PI / 2); if (small) ctx.scale(0.52, 0.72);
  ctx.font = 'bold 22px Arial, Helvetica, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
  if (name[2]) { ctx.fillText(name[2], 0, 1.5); ctx.translate(0, -24); }   // 28R: letter first, then the number
  ctx.fillText(name[0], -7.2, 1.5); ctx.fillText(name[1], 7.2, 1.5);
  ctx.restore();
  // centreline dashes: 30 m on a 50 m period, centred on x = k*50
  const cl = small ? 0.5 : 0.9;
  for (let x = T + 100 - 15 + (name[2] ? 50 : 0); x < L; x += 50) ctx.fillRect(x, mid - cl / 2, Math.min(30, L - x), cl);
  if (!small) {
    // aiming point at 300 m
    ctx.fillRect(T + 300, mid + 9, 50, 9); ctx.fillRect(T + 300, mid - 18, 50, 9);
    // touchdown zone marks (300 m pair is replaced by the aiming point)
    for (const [d, n] of [[150, 3], [450, 2], [600, 2], [750, 1], [900, 1]]) {
      for (let k = 0; k < n; k++) {
        ctx.fillRect(T + d, mid + 9 + k * 3.3, 22.5, 1.8); ctx.fillRect(T + d, mid - 9 - k * 3.3 - 1.8, 22.5, 1.8);
      }
    }
  }
  // rubber deposits around the touchdown zone
  for (let k = 0; k < (small ? 130 : 1400); k++) {
    const x = T + (small ? 70 : 120) + Math.pow(rnd(), 1.6) * (small ? 200 : 680), side = rnd() < 0.5 ? -1 : 1;
    const y = mid + side * (small ? 1.2 + (rnd() + rnd() - 1) * 0.9 : 3.8 + (rnd() + rnd() - 1) * 2.6), len = small ? 3 + rnd() * 16 : 8 + rnd() * 60;
    ctx.fillStyle = `rgba(8,8,9,${0.014 + rnd() * 0.032})`;
    ctx.fillRect(x, y, len, 0.18 + rnd() * 0.32);
  }
  const t = canvasTex(c, aniso);
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** Repeating middle part: one 50 m period with a 30 m centreline dash in the middle. */
function makeRunwayMidTexture(aniso, s) {
  const c = canvas(512, 512), ctx = c.getContext('2d');
  ctx.scale(512 / 50, 512 / s.across);
  runwayBase(ctx, s, 50, rng(5));
  ctx.fillStyle = WHITE_PAINT; ctx.fillRect(10, s.across / 2 - 0.45, 30, 0.9);
  const t = canvasTex(c, aniso, true);
  t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/** 16 x 16 windows. Returns [day map, night emissive map]. */
function makeWindowTextures(aniso) {
  const S = 512, N = 16, cs = S / N, a = canvas(S, S), b = canvas(S, S), ca = a.getContext('2d'), cb = b.getContext('2d'), rnd = rng(77);
  ca.fillStyle = '#c9c6bd'; ca.fillRect(0, 0, S, S);
  cb.fillStyle = '#000'; cb.fillRect(0, 0, S, S);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = x * cs + 6, py = y * cs + 7, w = cs - 12, h = cs - 13;
    const v = 40 + Math.floor(rnd() * 40);
    ca.fillStyle = `rgb(${v - 10},${v + 5},${v + 28})`; ca.fillRect(px, py, w, h);
    ca.fillStyle = 'rgba(255,255,255,0.12)'; ca.fillRect(px, py, w, 3);
    if (rnd() < 0.42) {
      const warm = rnd(), br = 0.45 + rnd() * 0.55;
      cb.fillStyle = `rgb(${Math.floor(255 * br)},${Math.floor((190 + warm * 50) * br)},${Math.floor((110 + warm * 110) * br)})`;
      cb.fillRect(px, py, w, h);
    }
  }
  const lit = canvasTex(b, aniso, true);
  lit.repeat.set(1 / N, 1 / N);          // the walls count uv in windows: one lit window for each 3.5 m, not a full sheet of 256
  return [canvasTex(a, aniso, true), lit];
}

/** Glass curtain wall, 8 x 8 panels. Returns [day map, night emissive map]. */
function makeGlassTextures(aniso) {
  const S = 256, N = 8, cs = S / N, a = canvas(S, S), b = canvas(S, S), ca = a.getContext('2d'), cb = b.getContext('2d'), rnd = rng(31);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = rnd();
    ca.fillStyle = `rgb(${42 + v * 27},${74 + v * 24},${97 + v * 35})`; ca.fillRect(x * cs, y * cs, cs, cs);
    const br = rnd() < 0.17 ? 0.16 : 0.38 + rnd() * 0.62;
    cb.fillStyle = `rgb(${255 * br},${228 * br},${178 * br})`; cb.fillRect(x * cs, y * cs, cs, cs);
  }
  for (const ctx of [ca, cb]) {
    ctx.fillStyle = ctx === ca ? '#9aa3a8' : '#000';
    for (let k = 0; k <= N; k++) { ctx.fillRect(k * cs - 1.5, 0, 3, S); ctx.fillRect(0, k * cs - 1.5, S, 3); }
  }
  return [canvasTex(a, aniso, true), canvasTex(b, aniso, true)];
}

/** Text atlas: 4 x 8 cells of 256 x 128. Returns { tex, uv(name) }. */
function makeLabelAtlas(aniso, labels) {
  const c = canvas(1024, 1024), ctx = c.getContext('2d'), map = {};
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  labels.forEach(([text, style], k) => {
    const col = k % 4, row = Math.floor(k / 4), x = col * 256, y = row * 128;
    const bg = { red: '#b3141c', loc: '#111111', dir: '#e8b800', ground: null }[style];
    const fg = { red: '#ffffff', loc: '#f2c200', dir: '#111111', ground: '#e0b000' }[style];
    if (bg) { ctx.fillStyle = bg; ctx.fillRect(x, y, 256, 128); }
    if (style === 'loc') { ctx.strokeStyle = fg; ctx.lineWidth = 6; ctx.strokeRect(x + 10, y + 10, 236, 108); }
    ctx.fillStyle = fg;
    let size = 96; ctx.font = `bold ${size}px Arial, Helvetica, sans-serif`;
    const w = ctx.measureText(text).width;
    if (w > 226) { size = Math.floor(size * 226 / w); ctx.font = `bold ${size}px Arial, Helvetica, sans-serif`; }
    ctx.fillText(text, x + 128, y + 68);
    map[text] = [col / 4 + 0.002, 1 - (row + 1) / 8 + 0.002, (col + 1) / 4 - 0.002, 1 - row / 8 - 0.002];
  });
  return { tex: canvasTex(c, aniso), uv: (name) => map[name] };
}

function makeRoadTexture(aniso) {
  const c = canvas(256, 64), ctx = c.getContext('2d'), rnd = rng(8);
  ctx.fillStyle = '#3d3e40'; ctx.fillRect(0, 0, 256, 64);
  speckle(ctx, 256, 64, rnd, 1500, 40, 85, 0.35);
  ctx.fillStyle = '#d8d8d0'; ctx.fillRect(0, 3, 256, 2); ctx.fillRect(0, 59, 256, 2);
  ctx.fillRect(0, 31, 128, 2);
  return canvasTex(c, aniso, true);
}

/** Tileable wave normals from fBm noise (irregular, so sun glitter does not show a grid). */
function makeWaterNormals() {
  const S = 256, rnd = rng(71), h = new Float32Array(S * S), data = new Uint8Array(S * S * 4);
  for (const [cells, w] of [[6, 1], [13, 0.55], [29, 0.3], [61, 0.16]]) { const n = valueNoise(S, cells, rnd); for (let k = 0; k < h.length; k++) h[k] += n[k] * w; }
  const at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 6, dy = (at(x, y + 1) - at(x, y - 1)) * 6;
    const l = Math.hypot(dx, dy, 1), k = (y * S + x) * 4;
    data[k] = (-dx / l * 0.5 + 0.5) * 255; data[k + 1] = (-dy / l * 0.5 + 0.5) * 255; data[k + 2] = (1 / l * 0.5 + 0.5) * 255; data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- terrain
/** The material of one ground patch. It stands at `at` (world x, z). Fine textures count from there: a world number of 100 km has no millimetres left. */
function terrainMaterial(noiseTex) {
  const own = { uPatch: { value: new THREE.Vector2() }, uPh: { value: Array.from({ length: 4 }, () => new THREE.Vector2()) }, uFade: { value: 1 } };
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  mat.userData.land = true;
  mat.userData.own = own;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, mat.userData.own);
    sh.uniforms.uNoise = { value: noiseTex };
    sh.uniforms.uCity = { value: new THREE.Vector4(CITY.x, CITY.z, CITY.r, CITY.pitch) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uPatch;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nvarying vec2 vNear;\n' + LAND_GLSL + SLOW_GLSL)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = position + vec3(uPatch.x, 0.0, uPatch.y);\nvWNrm = normal;\nvNear = position.xz;\nslowNoise(vWPos.xz);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TERRAIN_GLSL)
      .replace('#include <clipping_planes_fragment>', `
        if (uFade < 1.0) {                                    // one patch changes into the next one, dot by dot
          float dots = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
          if (uFade > 0.0 ? dots > uFade : dots < -uFade) discard;
        }
        #include <clipping_planes_fragment>`)
      .replace('#include <map_fragment>', 'diffuseColor.rgb = terrainColor();')
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        if (turfAmount > 0.0) {
        vec2 tuft = texture2D(turf_nor_gl, vec2(vNear.x,-vNear.y) / 2.15 + uPh[1]).rg * 2.0 - 1.0;
        tuft = turnL(vec2(tuft.x, -tuft.y));
        normal = normalize(normal + mat3(viewMatrix) * vec3(tuft.x, 0.0, tuft.y) * turfAmount * 0.65);
        }`);
  };
  mat.userData.at = (X, Z) => {
    own.uPatch.value.set(X, Z);
    const ph = (k, a, b, c, d, div) => own.uPh.value[k].set(frac((a * X + b * Z) / div) || 0, frac((c * X + d * Z) / div) || 0);
    ph(0, 0.96, 0.28, -0.28, 0.96, 7.3); ph(1, 1, 0, 0, -1, 2.15); ph(2, 0.6, -0.8, -0.8, -0.6, 4.36); ph(3, 1, 0, 0, -1, 2.7);
  };
  return mat;
}

/** The 64 meshes of one patch. fill() puts the data of another patch in the same buffers. */
class Patch {
  constructor(noise, finish) { this.finish = finish; this.mat = terrainMaterial(noise); this.group = new THREE.Group(); this.x = this.z = NaN; this.up = 0; }
  fill(X, Z, tiles) {
    this.x = X; this.z = Z; this.mat.userData.at(X, Z); this.group.position.set(X, 0, Z); this.data = tiles; this.up = 0;
    return this;
  }
  /** Sends n more tiles to the graphics card, not yet visible. True when all are there. */
  upload(n) {
    for (; n > 0 && this.up < TILES * TILES; n--, this.up++) {
      const t = this.data[this.up]; let m = this.group.children[this.up];
      if (!m) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(t.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(t.n, 3)); g.setIndex(new THREE.BufferAttribute(t.i, 1));
        g.boundingSphere = new THREE.Sphere();
        this.group.add(m = new THREE.Mesh(g, this.mat)); m.receiveShadow = true; this.finish(m);
      } else {
        const g = m.geometry, a = g.attributes;
        a.position.array = t.p; a.normal.array = t.n; g.index.array = t.i; a.position.needsUpdate = a.normal.needsUpdate = g.index.needsUpdate = true;
      }
      m.userData.count = t.count; m.geometry.boundingSphere.center.set(t.s[0], t.s[1], t.s[2]); m.geometry.boundingSphere.radius = t.s[3];
      m.geometry.setDrawRange(0, 0); m.frustumCulled = false; m.visible = true;
    }
    return this.up >= TILES * TILES;
  }
  show(on) {
    this.group.visible = on; this.data = null;
    if (on) for (const m of this.group.children) { m.geometry.setDrawRange(0, m.userData.count); m.frustumCulled = true; m.visible = m.userData.count > 0; }
  }
}

// Shapes of 600 m and more: one reading for each corner of the mesh is enough, and it costs much less than one for each pixel.
const SITE_GLSL = /* glsl */`#define SITE_N ${Object.keys(SITES).length}
const vec4 SITE_AT[SITE_N] = vec4[SITE_N](${Object.values(SITES).map((q) => `vec4(${[q.frame.x, q.frame.z, q.frame.c, q.frame.s].map((v) => v.toFixed(8)).join(', ')})`).join(', ')});
`;
const woodSum = (list) => list.map(([c, s, m, k, a]) => ` + ${a.toFixed(3)} * (landNoise(vec2(${c.toFixed(4)} * p.x + ${s.toFixed(4)} * p.y, ${c.toFixed(4)} * p.y - ${s.toFixed(4)} * p.x) / ${m.toFixed(1)}).${'rgba'[k]} - 0.5)`).join('');
const SLOW_GLSL = SITE_GLSL + /* glsl */`
uniform sampler2D uNoise;
varying vec4 vBig, vMid, vFine, vSlow, vSoft;      // vSlow: xy = place in the grid of districts, z = large woods, w = steps of the textures. vSoft: xy = bend of the fields, z = light and dark grass, w = 1 in the fields round the airports of the routes
void slowNoise(vec2 p) {
  vMid = landNoise(mat2(0.87, 0.5, -0.5, 0.87) * p / 6100.0); vBig = landNoise(mat2(0.31, -0.95, 0.95, 0.31) * p / 26000.0); vFine = landNoise(mat2(0.64, 0.77, -0.77, 0.64) * p / 1700.0);
  float open = 0.0; for (int i = 1; i < SITE_N; i++) open += 1.0 - smoothstep(2200.0, 5200.0, distance(p, SITE_AT[i].xy));
  vSlow = vec4((p + (landNoise(p / 2600.0).rg - 0.5) * 1700.0 + (landNoise(p / 640.0).ba - 0.5) * 420.0) / ${DISTRICT.toFixed(1)}, ${WOOD_BASE.toFixed(3)} - 1.6 * open${woodSum(WOODS.slice(0, 3))}, landNoise(p / 1150.0).a);
  float grey = textureLod(uNoise, p / 4100.0, 1.0).r, wild = smoothstep(${HOME_WOODS[0]}.0, ${HOME_WOODS[1]}.0, max(abs(p.x), abs(p.y)));
  vSoft = vec4(textureLod(uNoise, p / 11400.0, 0.0).ra - 0.5, mix(grey, 0.65 * vFine.a + 0.35 * vMid.g, wild), open);
}
`;
const TERRAIN_GLSL = SITE_GLSL + /* glsl */`
varying vec4 vBig, vMid, vFine, vSlow, vSoft;
uniform sampler2D turf_diff, turf_nor_gl, pasture_diff, soil_diff, meadow_diff, earth_diff;
uniform float turfReady, pastureReady, soilReady, meadowReady, earthReady;
float turfAmount;
uniform sampler2D uNoise;
uniform vec4 uCity;
uniform vec2 uPh[4];
uniform float uFade;
varying vec3 vWPos;
varying vec3 vWNrm;
varying vec2 vNear;
// mown fields: place and angle of each airport in the world, then the centre and half size of its lawn and half the width of its runway strip
SITE_CONSTS
float hash21(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
/** 0 near Skyhaven, 1 in the land of the routes. */
float farLand(vec2 p, float r) { return smoothstep(r, r + 14000.0, length(p)); }
float forestF(vec2 p, float wild, vec4 tiny) {                           // same formula in world-land.js
  float f = 0.0;
  if (wild < 1.0) f = (1.0 - wild) * (sin(p.x * 0.0011 + 1.7) * sin(p.y * 0.0013 + 0.4) + 0.6 * sin(p.x * 0.0031 - p.y * 0.0027 + 2.1) + 0.35 * sin(p.x * 0.0083 + p.y * 0.0071));
  if (wild > 0.0) f += wild * (vSlow.z + WOOD_SUM);
  return f;
}
/** The district of a place: x, y = its cell, z = metres to the next district. */
vec3 districtAt(vec2 g) {
  vec2 c = floor(g - 0.5), o = c + 0.25 - g;       // the centres stay inside the middle half of their cells: the nearest one is always one of these four
  vec2 a0 = o + 0.5 * landCell(c).rg, a1 = o + vec2(1.0, 0.0) + 0.5 * landCell(c + vec2(1.0, 0.0)).rg, a2 = o + vec2(0.0, 1.0) + 0.5 * landCell(c + vec2(0.0, 1.0)).rg, a3 = o + 1.0 + 0.5 * landCell(c + 1.0).rg;
  vec4 d = vec4(dot(a0, a0), dot(a1, a1), dot(a2, a2), dot(a3, a3));
  vec3 l = d.x < d.y ? vec3(a0, 0.0) : vec3(a1, 1.0), u = d.z < d.w ? vec3(a2, 2.0) : vec3(a3, 3.0), n = dot(l.xy, l.xy) < dot(u.xy, u.xy) ? l : u;      // the nearest one
  vec4 far = vec4(length(a0 - n.xy), length(a1 - n.xy), length(a2 - n.xy), length(a3 - n.xy)), gap = (d - dot(n.xy, n.xy)) / max(2.0 * far, 0.02) + step(far, vec4(0.001)) * 9.0;      // to the line in the middle between it and each other one
  return vec3(c + vec2(mod(n.z, 2.0), step(1.5, n.z)), min(min(gap.x, gap.y), min(gap.z, gap.w)) * DISTRICT);
}
/** A tiled texture without tiles: two readings, each moved by a step that changes from place to place. apart: xy, zw = the steps, noTile = share of the second one. */
vec4 apart; float noTile;
vec4 loose(sampler2D t, vec2 uv) { vec4 a = texture2D(t, uv + apart.xy); if (noTile > 0.0) a = mix(a, texture2D(t, uv + apart.zw), noTile); return a; }
vec3 terrainColor() {
  vec2 p = vWPos.xz;
  float h = vWPos.y;
  float dist = length(vSurface - cameraPosition);
  float slope = 1.0 - normalize(vWNrm).y;
  float wild = smoothstep(${HOME_WOODS[0]}.0, ${HOME_WOODS[1]}.0, max(abs(p.x), abs(p.y)));      // 0: the land round Skyhaven, as it always was
  float px = max(length(dFdx(p)), length(dFdy(p)));                         // metres of ground in one pixel
  // step k of the textures: the even steps move one reading, the odd steps the other one, and each moves while its share is 0
  float step1 = vSlow.w * 11.0 * wild, even = 2.0 * floor(step1 * 0.5 + 0.5), odd = 2.0 * floor(step1 * 0.5) + 1.0;
  noTile = smoothstep(0.68, 0.95, 1.0 - abs(step1 - odd)); apart = vec4(even * vec2(0.6180, 0.2451), odd * vec2(0.6180, 0.2451));
  float nL = vSoft.z;
  float nM = mix(loose(uNoise, mat2(0.8, -0.6, 0.6, 0.8) * p / 530.0).r, loose(uNoise, mat2(0.28, 0.96, -0.96, 0.28) * p / 1370.0).a, 0.45);
  float nS = mix(texture2D(uNoise, mat2(0.6, 0.8, -0.8, 0.6) * p / 61.0).g, texture2D(uNoise, mat2(0.92, -0.39, 0.39, 0.92) * p / 197.0).r, 0.4);
  // what the land is like, from 5 km to 50 km: wet or dry, crops or cattle, which trees
  vec4 mid = vMid, big = vBig, fine = vFine, tiny = wild > 0.0 ? landNoise(vec2(0.94 * p.x + 0.34 * p.y, 0.94 * p.y - 0.34 * p.x) / 410.0) : vec4(0.5);
  float dry = wild * max((mid.r - 0.5) * 0.7 + big.r - 0.5, -0.22 + 0.08 * mid.r), open = vSoft.w;
  vec3 closeUp = px > 30.0 ? textureLod(uNoise, vec2(0.5), 20.0).rgb : texture2D(uNoise, mat2(0.96, -0.28, 0.28, 0.96) * vNear / 7.3 + uPh[0]).rgb;      // over 30 m only the mean value of a tile is left
  float nF = closeUp.g + (closeUp.b - 0.5) * 1.25;

  vec3 grass = mix(vec3(0.10, 0.17, 0.04), vec3(0.19, 0.23, 0.07), nL);

  // the high plain in the south has fields too (same formula in world-terrain.js)
  float plain = max(abs(p.x), abs(p.y)) <= 40000.0 ? 0.0 : smoothstep(44000.0, 64000.0, p.y + 3000.0 * sin(p.x * 0.00011));
  // patchwork of fields
  vec3 field = vec3(0.0); vec2 id = vec2(0.0); float r = 0.3, own = 0.0;
  vec2 bend = vSoft.xy;
  float rise = length(vWNrm.xz) / max(vWNrm.y, 0.2);
  float level = (1.0 - smoothstep(5600.0, 7600.0, abs(p.x))) * smoothstep(-2700.0, -2200.0, p.y) * (1.0 - smoothstep(2600.0, 3600.0, p.y));
  float shore = (h + 4.0) / max(rise, 0.012) + level * 1e4;
  float fo = forestF(p, wild, tiny) + (nM - 0.5) * 0.5 + smoothstep(100.0, 350.0, h) * 0.9 * (1.0 - plain);
  if ((plain > 0.0 || h < 195.0) && !(wild == 1.0 && fo > 0.76 && h < 500.0 && shore > 220.0)) {      // no need to draw the fields under a closed wood
  vec3 district = districtAt(vSlow.xy);
  float home = max(abs(district.x + 0.5), abs(district.y + 0.5)) < 2.0 ? 1.0 : 0.0;
  vec4 d1 = landCell(district.xy), d2 = landCell(district.xy + 91.0);
  float turn = d1.b * PI, key = home > 0.0 ? 0.0 : 7.0 + floor(d2.b * 200.0), size = home > 0.0 ? 240.0 : mix(150.0, 400.0, d1.a * d1.a);
  mat2 along = home > 0.0 ? mat2(0.94, -0.342, 0.342, 0.94) : mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
  vec2 q = along * (p + bend * 380.0 + 65.0 * sin(p.yx * 0.0013)) / size;
  q.x += sin(q.x * 0.91) * 0.4;
  float colId = floor(q.x);
  float len = home > 0.0 ? 0.7 + 1.3 * hash21(vec2(colId, 3.7)) : mix(0.6, 1.5, d2.r) * (0.6 + 1.1 * hash21(vec2(colId + key, 3.7)));      // some districts have long strips, some have square fields
  float qy = q.y / len + hash21(vec2(colId + key, 9.1));
  id = vec2(colId, floor(qy));
  vec2 f = vec2(fract(q.x), fract(qy));
  vec2 cut = vec2(1.0);
  if (home < 0.5) {
    id += key * vec2(1.0, 0.37);
    float halves = hash21(id + 21.7);                                       // many fields are cut in two parts
    if (halves > 0.72) { cut.y = 0.5; f.y *= 2.0; id.y += 0.5 * floor(f.y); f.y = fract(f.y); }
    else if (halves < 0.26) { cut.x = 0.5; f.x *= 2.0; id.x += 0.5 * floor(f.x); f.x = fract(f.x); }
  }
  r = hash21(id + 0.5); own = hash21(id + 11.3) - 0.5;
  if (home < 0.5 && hash21(id + 31.7) > 0.42 + 0.75 * smoothstep(0.28, 0.62, 0.55 * big.g + 0.25 * mid.g + 0.2 * d2.g)) r = r < 0.4 ? 0.1 : 0.9;      // cattle land: mostly grass
  field = r < 0.22 ? vec3(0.107, 0.128, 0.062) : r < 0.42 ? vec3(0.18, 0.18, 0.093) : r < 0.60 ? vec3(0.235, 0.192, 0.099)
             : r < 0.76 ? vec3(0.14, 0.098, 0.071) : vec3(0.078, 0.114, 0.049);
  field *= 0.74 + 0.3 * hash21(id + 7.3) + 0.16 * nL;
  if (home < 0.5) field *= 1.0 + (vec3(d1.a, d2.g, d2.a) - 0.5) * vec3(0.34, 0.16, 0.36) + 0.3 * own;                 // the soil and the farmers of the district
  vec2 crop = (r > 0.5 ? q : q.yx) * vec2(0.96, 0.047) + (home > 0.0 ? vec2(0.0) : vec2(own * 7.0, r * 5.0));
  field *= 0.8 + 0.39 * texture2D(uNoise, crop).g;
  float edge = min(min(f.x, 1.0 - f.x) * size * cut.x, min(f.y, 1.0 - f.y) * size * len * cut.y);
  if (home < 0.5) edge = min(edge, district.z);
  float furrow = sin((r > 0.5 ? f.x * cut.x : f.y * len * cut.y) * size * 1.2083);
  field *= 1.0 + 0.09 * furrow * (1.0 - smoothstep(100.0, 450.0, dist));
  float hedge = (1.0 - smoothstep(2.0, 7.0, edge + (nS - 0.5) * 4.0)) * (home > 0.0 ? 1.0 : 0.3 + 0.7 * d2.r) * (1.0 - 0.75 * smoothstep(5.0, 18.0, px));      // thinner than a pixel: it must not flicker
  field = mix(field, vec3(0.045, 0.062, 0.024), hedge);

  }
  float lowland = max(plain, 1.0 - smoothstep(70.0, 150.0, h + (nM - 0.5) * 40.0));
  vec3 hill = mix(grass, vec3(0.22, 0.21, 0.10), smoothstep(500.0, 950.0, h));
  float heath = 0.0, coast = 0.0;
  if (wild > 0.0) {
    // hill land: grass, bracken and heather, loose stones below the snow
    vec3 moor = mix(vec3(0.098, 0.122, 0.047), vec3(0.168, 0.152, 0.074), smoothstep(0.25, 0.75, fine.g * 0.6 + tiny.g * 0.4 + dry * 0.5));
    moor = mix(moor, vec3(0.112, 0.082, 0.062), 0.8 * smoothstep(0.5, 0.66, mid.b * 0.45 + fine.b * 0.35 + tiny.b * 0.2));
    moor = mix(moor, vec3(0.205, 0.19, 0.17) * (0.8 + 0.4 * nS), 0.85 * smoothstep(560.0, 900.0, h + (fine.r - 0.5) * 300.0 + (tiny.r - 0.5) * 220.0 + rise * 500.0));
    hill = mix(hill, moor, wild);
    // fields end field by field at the foot of the hills, at a heath and at the shore
    lowland = mix(lowland, max(plain, 1.0 - smoothstep(96.0, 110.0, h + (nM - 0.5) * 34.0 + (fine.a - 0.5) * 70.0 + own * 56.0)), wild);
    heath = wild * smoothstep(0.585, 0.605, mid.b * 0.5 + fine.b * 0.36 + tiny.b * 0.14 + own * 0.07 - 0.3 * open);
    lowland *= 1.0 - heath;
    vec3 scrub = mix(moor, mix(vec3(0.122, 0.094, 0.058), vec3(0.152, 0.146, 0.068), smoothstep(0.35, 0.65, nM)), 0.55);              // heather and dead grass, with gorse and birch
    hill = mix(hill, mix(scrub, vec3(0.046, 0.062, 0.027), 0.8 * smoothstep(0.55, 0.64, nM * 0.45 + nS * 0.2 + tiny.r * 0.35)), heath);
  }
  vec3 col = mix(hill, field, lowland);

  // The shore: sand, dune grass, marsh and rough grass, then the fields. Not at the flat field of Skyhaven.
  float sea = 1.0 - smoothstep(-2600.0, -600.0, p.y), river = 1.0 - smoothstep(900.0, 2600.0, abs(p.x - 43200.0)), sandTop = -0.8 * wild * (1.0 - sea);
  if (shore < 900.0 && h < 60.0) {
    float width = (60.0 + 420.0 * fine.r * fine.r + 210.0 * (tiny.b - 0.5)) * mix(0.5, 1.0, max(sea, river)) + (own + 0.2) * 190.0;
    coast = 1.0 - smoothstep(width * 0.9, width + 6.0, shore + (nS - 0.5) * 40.0);
    float marsh = max((1.0 - smoothstep(0.028, 0.05, rise)) * smoothstep(0.42, 0.56, fine.g * 0.7 + tiny.g * 0.3), river * (1.0 - sea) * smoothstep(0.3, 0.45, fine.g)) * (1.0 - smoothstep(6.0, 12.0, h + 4.0 + 8.0 * (tiny.r - 0.5)));
    vec3 rough = mix(vec3(0.098, 0.122, 0.052), vec3(0.178, 0.166, 0.092), smoothstep(0.3, 0.7, nM * 0.6 + tiny.r * 0.4));
    rough = mix(rough, vec3(0.05, 0.068, 0.03), 0.75 * smoothstep(0.6, 0.68, nM * 0.5 + tiny.a * 0.5));                          // gorse and thorn
    vec3 wet = mix(vec3(0.078, 0.094, 0.045), vec3(0.128, 0.112, 0.062), nS);
    wet = mix(vec3(0.07, 0.066, 0.052), wet, smoothstep(0.012, 0.035, abs(nM - 0.5)));                                          // creeks
    col = mix(col, mix(rough, wet, marsh), coast);
    float dune = smoothstep(0.38, 0.75, fine.a) * sea * (1.0 - marsh);
    col = mix(col, vec3(0.235, 0.205, 0.135), coast * dune * (1.0 - smoothstep(30.0, 170.0, shore + (nM - 0.5) * 160.0)));
    col = mix(col, mix(vec3(0.17, 0.155, 0.13), vec3(0.27, 0.25, 0.21), nS), sea * smoothstep(0.085, 0.12, rise) * (1.0 - smoothstep(60.0, 150.0, shore)));     // low cliffs
    sandTop += 2.6 * dune;
  }

  if (wild > 0.0) fo = mix(fo, 0.61 + (fo - (nM - 0.5) * 0.2 + own * 0.22 * lowland - 0.6) * 3.2, wild);      // the edge of a wood is sharp and often follows a field
  float forest = smoothstep(0.5, 0.72, fo) * (1.0 - smoothstep(650.0, 850.0, h + nM * 120.0));
  vec3 trees = mix(vec3(0.016, 0.031, 0.016), vec3(0.056, 0.085, 0.033), nM);
  if (wild > 0.0) trees = mix(trees, mix(vec3(0.019, 0.035, 0.02), vec3(0.062, 0.084, 0.031), smoothstep(0.42, 0.58, mid.a * 0.5 + fine.r * 0.3 + tiny.a * 0.2 - smoothstep(150.0, 500.0, h) * 0.2)) * (0.72 + 0.56 * nM), wild);      // spruce or oak
  if (forest * wild > 0.0) {                                               // the tops of the trees: light crowns and dark gaps
    float lod = log2(max(px, 0.01) * 0.86), crowns = textureLod(uNoise, p / 297.0 + apart.xy, lod).g;
    if (noTile > 0.0) crowns = mix(crowns, textureLod(uNoise, p / 297.0 + apart.zw, lod).g, noTile);
    trees *= 1.0 + wild * 2.3 * (crowns - 0.5);
    forest *= 1.0 - wild * (1.0 - smoothstep(50.0, 130.0, shore + (nM - 0.5) * 160.0));      // the wind of the sea keeps the first metres open
  }
  col = mix(col, trees, forest);
  // the sun side of a hill is dry and light, the north side is dark; wet and dry country; so two equal hills do not look equal
  float sunny = clamp(vWNrm.z * 7.0, -1.0, 1.0) * wild;
  col *= (vec3(1.0) + dry * vec3(0.56, 0.16, -0.24)) * (vec3(1.0) + sunny * vec3(0.15, 0.10, 0.02)) * (1.0 + wild * (0.34 * (mid.g - 0.5) + 0.3 * (big.b - 0.5)));

  float rock = smoothstep(0.10, 0.26, slope + (nM - 0.5) * 0.08) * smoothstep(60.0, 250.0, h);
  col = mix(col, mix(vec3(0.19, 0.17, 0.155), vec3(0.32, 0.30, 0.27), nS), rock);
  // from far away the small pattern repeats: large shapes too, so that the snow line does not look like a row of tiles
  float drift = nM, away = farLand(p, 16000.0);
  if (away > 0.0) drift = mix(nM, 0.5 + 0.35 * (nM - 0.5) + 1.2 * (fine.a - 0.5) + 1.6 * (mid.a - 0.5) + 0.6 * (tiny.g - 0.5), away);
  float snow = smoothstep(880.0, 1020.0, h + (drift - 0.5) * 260.0) * (1.0 - smoothstep(0.30, 0.5, slope));
  col = mix(col, vec3(0.88, 0.90, 0.95), snow);
  col = mix(col, mix(vec3(0.31, 0.253, 0.17), vec3(0.135, 0.125, 0.075), wild * (1.0 - sea) * 0.9), 1.0 - smoothstep(-3.6, -2.2, h + (nS - 0.5) * 0.8 - sandTop));      // sand, or the mud of a lake

  // small city: streets and blocks
  float city = 1.0 - smoothstep(uCity.z * 0.9, uCity.z * 1.08, length(p - uCity.xy) + (nM - 0.5) * 300.0);
  vec2 cg = abs(fract(p / uCity.w) - 0.5) * uCity.w;
  vec3 cityCol = min(cg.x, cg.y) < 6.5 ? vec3(0.075) : mix(vec3(0.20, 0.20, 0.19), vec3(0.11, 0.17, 0.06), step(0.6, hash21(floor(p / uCity.w + 0.5))));
  col = mix(col, cityCol, city);

  // towns away from Skyhaven: gardens, yards and asphalt where the street lamps stand
  float town = 0.0;
  if (max(abs(p.x), abs(p.y)) > 12000.0) {
    vec2 lampsHere = lampsAt(p, 3.2);
    town = smoothstep(0.02, 0.085, lampsHere.r + lampsHere.g);
    vec3 yard = mix(vec3(0.085, 0.115, 0.045), vec3(0.16, 0.152, 0.138), smoothstep(0.42, 0.62, nS * 0.34 + nM * 0.38 + closeUp.r * 0.28));
    col = mix(col, yard, town * 0.8);
  }

  // mown airfield lawn
  vec2 s = p; float edgeD = 1e6, strip = 30.0;
  for (int i = 0; i < SITE_N; i++) {
    vec2 o = p - SITE_AT[i].xy; o = vec2(o.x * SITE_AT[i].z + o.y * SITE_AT[i].w, o.y * SITE_AT[i].z - o.x * SITE_AT[i].w);
    vec2 bounds = abs(o - SITE_LAWN[i].xy) - SITE_LAWN[i].zw; float d = max(bounds.x, bounds.y);
    if (d < edgeD) { edgeD = d; s = o; strip = SITE_STRIP[i]; }
  }
  float lawn = 1.0 - smoothstep(-45.0, 160.0, edgeD + nM * 100.0);
  float verge = 1.0 - smoothstep(strip - 1.0, strip + 4.0, abs(s.y) + nS * 1.8);
  if (lawn > 0.0) {
  vec3 mown = mix(vec3(0.048, 0.081, 0.032), vec3(0.153, 0.135, 0.068), smoothstep(0.18, 1.1, nM * 0.65 + nS * 0.42 + nL * 0.19));
  float stripe = sin(s.y * 0.393 + 0.1 * nS);
  mown *= 0.86 + 0.28 * texture2D(uNoise, s * vec2(0.003, 0.049)).g;
  mown *= (1.0 + 0.096 * stripe * (1.0 - smoothstep(650.0, 1400.0, dist))) * (0.85 + 0.30 * nL);
  mown = mix(mown, vec3(0.14, 0.108, 0.064), verge);
  col = mix(col, mown, lawn);
  }

  // Preserve the field boundaries and their albedo. Break up the surface
  // within each parcel using aerial captures at two unrelated ground scales.
  vec2 warp = p + 39.0 * (bend + nM * 0.21);
  vec2 rotated = mat2(0.8, -0.6, 0.6, 0.8) * warp;
  float earthMix = smoothstep(0.38,0.72,r) * (1.0 - forest) * (1.0 - lawn);
  vec2 patchUV = warp / 173.0 + id * 0.387 * (1.0 - step(0.01, lawn));
  float meadow = loose(meadow_diff, rotated / 327.0).g / 0.122;
  float dirt = texture2D(earth_diff, patchUV).r / 0.205, high = 1.0 - 0.6 * wild * smoothstep(250.0, 1400.0, dist);      // high up only their marks are left, and those look the same in each field
  float region = loose(earth_diff, rotated / 1397.0).r / 0.205;
  float altitude = smoothstep(60.0, 800.0, dist);
  float variation = (meadow - 1.0) * meadowReady * (0.41 - 0.17 * earthMix) * high
                  + (dirt - 1.0) * earthReady * (0.19 + 0.27 * earthMix) * high
                  + (region - 1.0) * earthReady * 0.26 * altitude;
  col *= 1.0 + clamp(variation, -0.46, 0.48) * (1.0 - max(snow, max(city, town * 0.7)));

  // Resolve blades and soil in the last few metres. Low-frequency colour is
  // supplied by the underlying terrain so distant mips don't shift the palette.
  float nearMix = (1.0 - smoothstep(70.0,350.0,dist)) * (1.0 - max(snow, city));
  turfAmount = 0.0;
  if (dist < 350.0) {
  vec2 st = vec2(vNear.x, -vNear.y);
  vec3 closeGrass = texture2D(turf_diff, st / 2.15 + uPh[1]).rgb / vec3(0.119,0.153,0.031);
  vec3 wild = texture2D(pasture_diff, mat2(0.6,-0.8,0.8,0.6) * st / 4.36 + uPh[2]).rgb / vec3(0.31,0.229,0.102);
  vec3 mud = texture2D(soil_diff, st / 2.7 + uPh[3]).rgb / vec3(0.174,0.106,0.049);
  float bare = max(earthMix, verge * lawn * 0.78);
  float cut = lawn * (1.0 - bare) * clamp(0.66 + nS * 0.5,0.0,1.0);
  vec3 blades = mix((wild - 1.0) * pastureReady, (closeGrass - 1.0) * turfReady, cut);
  vec3 micro = mix(blades, (mud - 1.0) * soilReady, bare);
  col *= 1.0 + nearMix * clamp(micro * 0.69, -0.78, 1.4);
  turfAmount = nearMix * turfReady * cut;
  }
  return col * (0.49 + 0.41 * nS + 0.42 * nF + 0.19 * nM);
}
`.replace(' + WOOD_SUM', () => `${woodSum(WOODS.slice(3, 4))} + ${WOODS[4][4].toFixed(3)} * (tiny.${'rgba'[WOODS[4][3]]} - 0.5)`).replaceAll('DISTRICT', DISTRICT.toFixed(1)).replace('SITE_CONSTS', () => {
  const f = (v) => { const t = String(v); return /[.e]/.test(t) ? t : t + '.0'; }, L = Object.values(SITES), vec = (a) => `vec4(${a.map(f).join(', ')})`;
  return `const vec4 SITE_LAWN[SITE_N] = vec4[SITE_N](${L.map((q) => vec(LOOK[q.id].lawn)).join(', ')});
const float SITE_STRIP[SITE_N] = float[SITE_N](${L.map((q) => { const w = (q.def || HOME_DEF).runway; return f(w.width / 2 + w.shoulder); }).join(', ')});`;
});

// All groups are optional. Keep the procedural layers until a complete set has
// decoded, including its matching normal and roughness. Shader programs stay hot.
function loadSurfaceMaps(aniso) {
  const uniforms = {}, owned = [];
  let disposed = false;
  const pbr = ['diff', 'nor_gl', 'arm'];
  const sets = [
    ['pavement', 'clean_asphalt', pbr],
    ['concrete', 'concrete_floor_worn_001', pbr],
    ['rubber', 'aerial_asphalt_01'],
    ['turf', 'Grass004', ['diff', 'nor_gl']],
    ['pasture', 'leafy_grass'],
    ['soil', 'brown_mud_dry'],
    ['meadow', 'aerial_grass_rock'],
    ['earth', 'dirt_aerial_02'],
    ['siding', 'corrugated_iron', pbr],
  ];
  const loader = new THREE.TextureLoader();
  for (const [key, set, maps = ['diff']] of sets) {
    const ready = uniforms[key + 'Ready'] = { value: 0 };
    let pending = maps.length;
    for (const map of maps) {
      const slot = uniforms[key + '_' + map] = { value: null };
      const url = new URL(`../assets/textures/${set}/${map}.jpg`, import.meta.url);
      loader.load(url.href, texture => {
        if (disposed) { texture.dispose(); return; }
        texture.colorSpace = map === 'diff' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = Math.min(aniso, map === 'diff' && key !== 'meadow' && key !== 'earth' ? 8 : 4);
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.generateMipmaps = true;
        owned.push(texture);
        slot.value = texture;
        if (--pending === 0) ready.value = 1;
      }, undefined, () => { /* A missing set leaves its procedural layer active. */ });
    }
  }
  return {
    uniforms,
    dispose() { disposed = true; for (const t of owned) t.dispose(); },
  };
}

// A shallow mirror for rain on the level airfield. Only draw nearby vertical
// objects. The shader supplies sky colour where the reflection is transparent.
function wetReflection(renderer, scene, hidden, uniforms) {
  const target = new THREE.WebGLRenderTarget(512, 320, {
    minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true,
  });
  const reflected = new THREE.PerspectiveCamera();
  const clip = new THREE.Matrix4();
  const level = uniforms.mirrorLevel = { value: 0 };
  uniforms.mirrorClip = { value: clip };
  uniforms.mirrorMap = { value: target.texture };
  return {
    /** box: half length, half depth and z of the airport that the eye is at (null: none). */
    update(camera, wet, box) {
      const p = camera.position;
      level.value = !box ? 0 : wet * (1 - sstep(36, 95, p.y)) * (1 - sstep(box[0], box[0] + 280, Math.abs(p.x)))
        * (1 - sstep(box[1], box[1] + 320, Math.abs(p.z - box[2])));
      if (level.value <= 0 || renderer.getRenderTarget()) { level.value = 0; return; }
      reflected.position.copy(p); reflected.position.y *= -1;
      const q = camera.quaternion;
      reflected.quaternion.set(-q.x, q.y, -q.z, q.w);
      reflected.near = camera.near; reflected.far = camera.far;
      reflected.projectionMatrix.copy(camera.projectionMatrix);
      reflected.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      reflected.updateMatrixWorld();
      clip.multiplyMatrices(reflected.projectionMatrix, reflected.matrixWorldInverse);
      const alpha = renderer.getClearAlpha(), shadows = renderer.shadowMap.autoUpdate;
      const skip = hidden(), visible = skip.map((o) => o.visible); for (const o of skip) o.visible = false;
      try {
        renderer.shadowMap.autoUpdate = false;
        renderer.setClearAlpha(0);
        renderer.setRenderTarget(target);
        renderer.render(scene, reflected);
      } finally {
        renderer.setRenderTarget(null);
        renderer.setClearAlpha(alpha);
        renderer.shadowMap.autoUpdate = shadows;
        skip.forEach((o, i) => { o.visible = visible[i]; });
      }
    },
    dispose() { target.dispose(); },
  };
}

// Small clumps along the shoulder. Wrap them in world space, reducing the
// blade height to zero before each clump crosses the edge of the patch.
function buildVerge(root) {
  const rnd = rng(187), n = 3300, tuft = new Geo();
  const blades = canvas(256,128), ctx = blades.getContext('2d');
  for (let k = 0; k < 160; k++) {
    const x = rnd() * 162 + 47, tip = x + (rnd() - 0.5) * 72 + (x - 128) * 0.13;
    const top = 126 - (0.15 + 0.85 * rnd()) * Math.sin((x - 28) * Math.PI / 200) * 120;
    const tone = 160 + Math.floor(rnd() * 95);
    ctx.fillStyle = 'rgb(' + tone + ',' + tone + ',' + tone + ')';
    ctx.beginPath(); ctx.moveTo(x - 2,128); ctx.quadraticCurveTo(x,110,tip,top);
    ctx.quadraticCurveTo(x + 3,110,x + 2,128); ctx.fill();
  }
  tuft.wall(-1,0,1,0,0,1,[1,1,1]); tuft.wall(0,-1,0,1,0,1,[1,1,1]);
  const g = tuft.build(), normal = g.attributes.normal;
  for (let i = 0; i < normal.count; i++) {
    normal.setXYZ(i, 0, 1, 0);
    const v = i % 4 >= 2 ? 2.0 : 0.76;
    g.attributes.color.setXYZ(i,v,v,v);
  }
  const mat = new THREE.MeshLambertMaterial({
    map: canvasTex(blades, 2), side: THREE.DoubleSide, vertexColors: true, alphaTest: 0.44, alphaToCoverage: true,
  });
  const strip = mat.userData.strip = { uEdge: { value: 30 }, uEnds: { value: new THREE.Vector2(-1540, 1540) }, uGaps: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector2(1e6, 0)) } };     // of the airport that the eye is at
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, strip);
    sh.vertexShader = 'uniform float uEdge; uniform vec2 uEnds, uGaps[6];\n' + sh.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 origin = instanceMatrix[3].xyz;
      float x = floor((cameraPosition.x - origin.x + 45.0) / 90.0) * 90.0;
      float out30 = sign(origin.z) * (uEdge - 30.0);
      vec3 anchor = origin + vec3(x,0,out30);
      float fade = 1.0 - smoothstep(12.0,29.0,distance(anchor,cameraPosition));
      fade *= 1.0 - smoothstep(6.0,14.0,cameraPosition.y);
      fade *= smoothstep(-10.0, 10.0, min(anchor.x - uEnds.x, uEnds.y - anchor.x));
      if (anchor.z > 0.0) for (int i = 0; i < 6; i++) if (abs(anchor.x - uGaps[i].x) < uGaps[i].y) fade = 0.0;
      transformed.y *= fade;
      // Rotate the crossed cards while keeping the wrap offset on world X.
      vec2 axis = instanceMatrix[0].xz;
      transformed.xz += (x * vec2(axis.x, -axis.y) + out30 * vec2(axis.y, axis.x)) / dot(axis, axis);
    `);
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n normal *= faceDirection;');
  };
  const mesh = new THREE.InstancedMesh(g,mat,n), m = new THREE.Matrix4(), tint = new THREE.Color();
  const scale = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const x = rnd() * 90, z = 30.05 + rnd() ** 2.7 * 6, s = 0.10 + 0.14 * rnd();
    m.makeRotationY(rnd() * Math.PI);
    m.scale(scale.set(s * 1.45, s * (0.52 + rnd() * 0.47), s * 1.45)).setPosition(x,Y_GRASS,i % 2 ? z : -z);
    mesh.setMatrixAt(i,m);
    const v = 0.89 + 0.46 * rnd();
    mesh.setColorAt(i,tint.setRGB(0.142 * v, 0.148 * v, 0.052 * v));
  }
  mesh.frustumCulled = false;
  root.add(mesh);
  return mesh;
}

// The runway canvas contains the threshold, designation, stripes and rubber.
// Treat it as the reflectance mask of the top coat over the aggregate scan.
function finishPavement(shader, apron, runway, paint) {
  const set = apron ? 'concrete' : 'pavement';
  shader.fragmentShader = `
    uniform sampler2D ${set}_diff, ${set}_nor_gl, ${set}_arm;
    uniform float ${set}Ready;
    uniform float mirrorLevel;
    uniform sampler2D mirrorMap;
    uniform mat4 mirrorClip;
    uniform sampler2D rubber_diff;
    uniform float rubberReady;
  ` + shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    vec2 ground = vSite.xz;
    vec2 st = vec2(ground.x, -ground.y);
    vec4 gravel = texture2D(wNoise, ground / 6.5);
    vec4 stain = texture2D(wNoise, ground / 72.0);
    vec4 patina = texture2D(wNoise, ground / 265.0);
    float scan = ${set}Ready;
    float wear = smoothstep(0.34, 0.76, max(diffuseColor.r, diffuseColor.g));
    vec2 uvA = st / ${apron ? '3.8' : '1.76'};
    mat2 turn = mat2(0.8,-0.6,0.6,0.8);
    vec2 uvB = turn * uvA * 0.654 + 0.38;
    float split = smoothstep(0.24,0.79,gravel.r * 0.55 + stain.g * 0.45);
    vec3 albedo = mix(texture2D(${set}_diff,uvA).rgb, texture2D(${set}_diff,uvB).rgb, split);
    vec2 arm = mix(texture2D(${set}_arm,uvA).rg, texture2D(${set}_arm,uvB).rg, split);
    vec2 bump = mix(texture2D(${set}_nor_gl,uvA).xy * 2.0 - 1.0,
                    (texture2D(${set}_nor_gl,uvB).xy * 2.0 - 1.0) * turn, split);
    float rough = mix(0.68, arm.g, scan);
    float pits = clamp((0.94 - arm.r) * 3.0, 0.0, 1.0) * scan;
    float grain = dot(albedo, vec3(0.3,0.55,0.15)) / ${apron ? '0.094' : '0.061'};
    vec3 baseCoat = diffuseColor.rgb;
    ${apron ? `
      vec2 seams = abs(fract(ground / 7.5 + 0.5) - 0.5) * 7.5;
      float joint = min(seams.x, seams.y);
      vec2 footprint = max(fwidth(ground),vec2(0.001));
      vec2 groove = clamp((0.018 - seams) / footprint + 0.5,0.0,1.0);
      groove = min(groove, 0.036 / footprint);
      float cut = max(groove.x,groove.y) * (0.84 + 0.16 * gravel.g);
      baseCoat = vec3(0.251,0.238,0.221) * (1.0 - 0.83 * cut);
      baseCoat *= 1.0 - 0.23 * exp(-9.0 * joint) * gravel.r;
      baseCoat *= 1.0 - 0.14 * smoothstep(0.6,0.83,gravel.r * 0.22 + stain.g * 0.42 + patina.r * 0.36);
    ` : `
      vec2 uvR = st / 35.0;
      float old = mix(texture2D(rubber_diff,uvR).g, texture2D(rubber_diff,turn * uvR * 0.57 + 0.45).g,
                      smoothstep(0.24, 0.7, patina.r));
      float variation = clamp(1.0 + (old / 0.124 - 1.0) * 0.66, 0.56, 1.32);
      ${runway ? '' : paint ? '' : 'baseCoat = vec3(0.086, 0.083, 0.08) * diffuse;'}
      baseCoat *= mix(1.0, variation, rubberReady * (1.0 - 0.68 * wear));
    `}
    baseCoat *= clamp(1.0 + (grain - 1.0) * (${apron ? '1.35' : '0.83'} - 0.47 * wear), 0.46, 1.87);
    baseCoat *= (1.0 - pits * (0.10 + 0.145 * wear));
    diffuseColor.rgb = mix(diffuseColor.rgb, baseCoat, scan);
    float puddles = wWet * smoothstep(0.25, 0.84, stain.r * 0.45 + patina.r * 0.52 + gravel.r * 0.23 + 0.31 * (0.63 - rough));
    bump *= scan * 0.73 * (1.0 - puddles * 0.84);
    vec3 asphaltNormal = normalize(vec3(bump.x, 1.0, -bump.y));
  `).replace('#include <normal_fragment_maps>', `
    #include <normal_fragment_maps>
    normal = normalize(mat3(viewMatrix) * siteTurn(asphaltNormal));
  `);
}

// Run the ribs down the slope of each roof and vertically on its walls.
function finishSiding(shader) {
  shader.vertexShader = 'varying vec3 vFace;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    vFace = normal;`);
  shader.fragmentShader = `
    varying vec3 vFace;
    uniform sampler2D siding_diff, siding_nor_gl, siding_arm;
    uniform float sidingReady;
  ` + shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    vec3 axisU = abs(vFace.y) > 0.1 ? vec3(0,0,1) : vec3(vFace.z,0,-vFace.x);
    vec3 axisV = cross(vFace, axisU);
    vec2 panel = vec2(dot(axisU, vSite),dot(axisV, vSite)) / vec2(1.88,7.0);
    float seam = abs(fract(panel.x * 12.0) - 0.5);
    float ridge = smoothstep(0.27,0.46,seam) * (1.0 - smoothstep(0.15,1.0,fwidth(panel.x) * 12.0));
    vec3 steel = mix(vec3(1.0),texture2D(siding_diff,panel).rgb / vec3(0.398,0.447,0.425),0.6);
    steel *= 1.0 - 0.23 * ridge;
    vec3 arm = texture2D(siding_arm,panel).rgb;
    float dirt = exp(-0.78 * max(vSite.y,0.0)) * (0.28 + 0.46 * texture2D(wNoise, panel * 0.03).r);
    diffuseColor.rgb *= mix(vec3(1.0), steel * arm.r * (1.0 - dirt), sidingReady);
  `).replace('#include <normal_fragment_maps>', `
    #include <normal_fragment_maps>
    vec2 groove = (texture2D(siding_nor_gl,panel).xy * 2.0 - 1.0) * sidingReady;
    groove.x += 0.21 * sidingReady * sin(panel.x * 75.398) * (1.0 - smoothstep(0.15,1.0,fwidth(panel.x) * 12.0));
    normal = mat3(viewMatrix) * siteTurn(normalize(vFace + (axisU * groove.x + axisV * groove.y) * 0.78));
  `).replace('#include <roughnessmap_fragment>', `
    #include <roughnessmap_fragment>
    roughnessFactor = mix(roughnessFactor,arm.g * 0.83,sidingReady);
  `);
}

/** Uniforms of the pavements and metal walls of one airport. HERE: a pavement that is built in the active frame (real airports). */
const siteUniforms = (half = 30) => ({ uTurn: { value: new THREE.Vector2(1, 0) }, uHalf: { value: half }, uPools: { value: Array.from({ length: 6 }, () => new THREE.Vector4(1e6, 0, 1, 1)) } });
const HERE = siteUniforms();

// Shared world-space material finish. Three normally uses axial depth squared
// for fog. Use slant range and an exponential boundary layer for scenery.
function finishSurfaces(root, tex, weather, scans) {
  root.traverse(o => {
    const mat = o.material;
    if (!mat?.isMeshLambertMaterial && !mat?.isMeshStandardMaterial) return;
    if (mat.userData.finished) return;
    mat.userData.finished = true;
    const apron = mat.map === tex.concrete;
    const runway = !!mat.userData.runway;
    const paved = runway || apron || mat.map === tex.asphalt || mat.userData.paint;
    if (paved || mat.userData.siding) mat.userData.site ||= HERE;
    const terrain = mat.userData.land, ownFrame = !!(paved || mat.userData.siding), siding = mat.userData.siding, rooms = mat.emissiveMap && mat.emissiveMap === tex.windows[1];
    const key = mat.onBeforeCompile.toString() + [!!terrain, !!paved, runway, apron, !!mat.userData.paint, !!siding, !!rooms].join('/');
    const previous = mat.onBeforeCompile;
    mat.customProgramCacheKey = () => key;
    mat.onBeforeCompile = shader => {
      previous.call(mat, shader);
      Object.assign(shader.uniforms, weather, mat.userData.site);
      if (terrain || paved || siding) Object.assign(shader.uniforms, scans);
      if (siding) finishSiding(shader);
      if (paved) finishPavement(shader, apron, runway, mat.userData.paint);
      shader.vertexShader = `varying vec3 vSurface${ownFrame ? ', vSite' : ''};\n` + shader.vertexShader.replace('#include <worldpos_vertex>', `
        #include <worldpos_vertex>
        #ifdef USE_INSTANCING
          vSurface = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #else
          vSurface = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #endif
        ${ownFrame ? 'vSite = transformed;' : ''}`);
      shader.fragmentShader = `
        varying vec3 vSurface;
        ${ownFrame ? 'varying vec3 vSite; uniform vec2 uTurn; vec3 siteTurn(vec3 v) { return vec3(v.x * uTurn.x - v.z * uTurn.y, v.y, v.x * uTurn.y + v.z * uTurn.x); }     // from the frame of its airport to the active one' : ''}
        uniform vec3 wSun, wFog, wLight;
        uniform sampler2D wNoise, wCloud;
        uniform vec2 wDrift;
        uniform float wWet, wCover, wBase, wDusk, wMoon, wKey, wLampLv;
        uniform vec4 wSiteAt, wSiteLit;              // the nearest airport: place and angle in the active frame, area under its lamps
        ${paved ? 'uniform vec4 uPools[6]; uniform float uHalf;' : ''}
        ${FRAME_GLSL}${LAMPS_GLSL}${terrain ? LAND_GLSL : ''}
      ` + shader.fragmentShader.replace('#include <fog_fragment>', `
        float path = length(vSurface - cameraPosition);
        float airDepth = path * fogDensity * mix(0.78, 1.0, exp(-max(vSurface.y + wDy, 0.0) / 420.0)) * (0.38 + 0.62 * exp(-max(cameraPosition.y + wDy, 0.0) / 2800.0));
        float transmission = exp(-1.0 * airDepth - 0.77 * airDepth * airDepth);
        gl_FragColor.rgb = mix(fogColor, gl_FragColor.rgb, transmission);`);
      if (terrain || paved) shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec2 projected = (toWorld(vSurface.xz + wSun.xz * (wBase + wDy) / max(0.18, wSun.y)) - wDrift) / 18600.0;
        float shadow = smoothstep(0.64 - 0.27 * wCover, 0.94 - 0.27 * wCover, texture2D(wCloud, projected).r);
        outgoingLight *= 1.0 - 0.38 * shadow * smoothstep(0.0, 0.35, wSun.y) * (1.0 - step(0.75, wCover)) * wKey;
        ${paved ? `
          vec3 viewRay = normalize(cameraPosition - vSurface);
          vec3 rough3 = siteTurn(asphaltNormal);
          float grazing = pow(1.0 - clamp(dot(rough3,viewRay),0.0,1.0), 4.0);
          float fleck = (gravel.b - 0.5) * 0.52 + (gravel.g - 0.5) * 0.35 + (stain.g - 0.5) * 0.27;
          outgoingLight *= 0.89 + (0.66 - 0.41 * scan) * fleck + 0.2 * (stain.r - 0.5) + 0.18 * (patina.r - 0.5)
                         - wear * (0.12 + 0.29 * smoothstep(0.61, 0.91, gravel.g + stain.g * 0.18));
          ${runway ? `
            float fringe = abs(ground.y) + gravel.r * 0.48 + stain.g * 0.33 + gravel.b * 0.24;
            float edge = smoothstep(uHalf - 0.02, uHalf + 0.52, fringe);
            vec3 aggregate = vec3(0.148, 0.133, 0.079) * mix(wLight, wFog, 0.3);
            aggregate *= (0.68 + 0.7 * fleck) * clamp(grain + 1.0 - scan,0.45,1.48);
            outgoingLight = mix(outgoingLight, aggregate, edge);
            float paving = texture2D(wNoise, ground * vec2(0.0025, 0.029)).g;
            outgoingLight *= 0.83 + 0.35 * paving;
          ` : ''}
          ${apron ? `
            vec2 slab = floor(ground / 7.5);
            outgoingLight *= 0.85 + texture2D(wNoise, slab / 87.0).b * 0.29;
            float pools = 0.0;                    // under the masts of this apron; the last one is the service area
            for (int i = 0; i < 6; i++) { vec2 pool = (ground - uPools[i].xy) / uPools[i].zw; float lit = exp(-dot(pool, pool)); pools = i < 5 ? max(pools, lit) : pools + 0.32 * lit; }
            outgoingLight += vec3(0.26, 0.18, 0.1) * wDusk * pools * (0.96 + fleck);
          ` : ''}
          float smoothness = clamp(1.0 - rough + puddles * 0.54,0.0,1.0);
          outgoingLight *= 1.0 - 0.42 * wWet;
          vec3 reflected = reflect(-viewRay, rough3);
          float highlight = clamp(dot(reflected,wSun),0.0,1.0);
          float power = mix(22.0, 520.0, smoothness * smoothness);
          float reflectance = (0.018 + 0.063 * wWet + 0.66 * puddles) * (0.09 + grazing);
          vec3 skyLight = wFog * (0.87 + 0.42 * smoothness);
          if (mirrorLevel > 0.0) {
            vec4 clip = mirrorClip * vec4(vSurface.x,0.0,vSurface.z,1.0);
            vec2 projectedUV = clip.xy / clip.w * 0.5 + 0.5;
            vec2 ripple = bump * 0.13 + (stain.rg - 0.5) * vec2(0.004,0.016);
            vec4 reflectedObject = textureLod(mirrorMap,projectedUV + ripple, 0.65 + rough * 3.8 - puddles);
            skyLight = mix(skyLight, reflectedObject.rgb + (1.0 - reflectedObject.a) * skyLight, mirrorLevel);
          }
          outgoingLight += skyLight * reflectance;
          outgoingLight += wLight * pow(highlight, power) * (0.24 + 2.3 * puddles)
                         * smoothstep(-0.03,0.14,wSun.y) * (1.0 - 0.91 * wCover);
        ` : ''}
        #include <opaque_fragment>`);
      if (rooms) shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        vec2 room = floor(vEmissiveMapUv * 16.0);           // late evening: many rooms are dark, some have only a small lamp
        float use = fract(sin(dot(room, vec2(12.9898, 78.233)) + dot(floor(vColor.rgb * 97.0), vec3(3.1, 7.7, 5.3))) * 43758.5453);
        float sharp = 1.0 - smoothstep(0.25, 0.9, max(fwidth(vEmissiveMapUv.x), fwidth(vEmissiveMapUv.y)) * 16.0);
        totalEmissiveRadiance *= mix(0.3, step(0.52, use) * (0.12 + 2.6 * (use - 0.52)), sharp);`);
      // Night. The eye sees little colour in moonlight. Street lamps light the ground, the roads and the houses below them.
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        if (wMoon > 0.0) {
          ${paved || terrain ? '' : 'vec2 atSite = vSurface.xz - wSiteAt.xy; atSite = vec2(atSite.x * wSiteAt.z - atSite.y * wSiteAt.w, atSite.x * wSiteAt.w + atSite.y * wSiteAt.z);'}
          float dim = dot(outgoingLight, vec3(0.27, 0.6, 0.13)), lit = ${paved ? '1.0' : terrain ? '0.0' : '1.0 - smoothstep(0.0, 120.0, max(abs(atSite.x - wSiteLit.x) - wSiteLit.z, abs(atSite.y - wSiteLit.y) - wSiteLit.w))'},     // under the airport lamps the eye sees colour
            dark = wMoon * (1.0 - smoothstep(mix(0.04, 0.012, lit), mix(0.2, 0.05, lit), dim));
          ${terrain ? 'dim = mix(dim, 0.0125, 0.35);' : ''}
          outgoingLight = mix(outgoingLight, dim * vec3(0.84, 0.96, 1.26), 0.8 * dark);
        }
        ${paved || siding ? '' : `if (wLampLv > 0.0) {
          vec2 here = toWorld(vSurface.xz), lamps = lampsAt(here, 0.0) * wLampLv;
          // between the lamps lies asphalt, stone and garden, not the field that the day terrain shows there
          vec3 floorCol = ${terrain ? "mix(diffuseColor.rgb, vec3(0.115, 0.108, 0.098) * (0.55 + 0.9 * texture2D(wNoise, here / 83.0).g), 0.8)" : 'diffuseColor.rgb'};
          outgoingLight += floorCol * (lamps.r * vec3(1.0, 0.56, 0.22) + lamps.g * vec3(0.78, 0.9, 1.0)) * ${terrain ? '1.25' : rooms ? '0.28' : '0.6'};
        }`}
        #include <opaque_fragment>`);
    };
  });
}

const depthTexture = (data) => { const t = new THREE.DataTexture(data, DEPTH_N, DEPTH_N, THREE.RedFormat); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
function randTexture() { const t = new THREE.DataTexture(RAND, RAND_N, RAND_N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; }
function lampTexture(data) {
  const t = new THREE.DataTexture(data, LAMP_N, LAMP_N, THREE.RGFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

function buildWater(normTex, weather) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...weather, waves: { value: normTex }, clock: { value: 0 } },
    fog: false,
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 ocean;
      void main(){
        ocean = (modelMatrix * vec4(position,1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(ocean,1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 ocean;
      uniform vec3 wFog, wSun, wLight, wGround, wZen;
      uniform float clock, wDensity, wWet, wLampLv, wMoon;
      uniform sampler2D waves, wDepth, wDepthB, wNoise;
      ${FRAME_GLSL}${LAMPS_GLSL}${LAND_GLSL}
      float deepAt(sampler2D t, vec2 p, float x0) { return max(texture2D(t, (p - vec2(x0, 0.0)) / vec2(36000,20000) + 0.5).r, smoothstep(16000.0,18000.0,abs(p.x - x0))); }
      void main(){
        #include <logdepthbuf_fragment>
        vec2 p = toWorld(ocean.xz);                             // waves, shore and lamps count in the world, so the rays turn too
        // Depth of the lakes: homeHeight() in world-terrain.js without the hills in the south (they only make the ground higher).
        float down = -29.0 - 36.0 * sin(p.x * 0.0007 + 1.3) * cos(p.y * 0.0009 + 0.5) - 18.0 * sin(p.x * 0.0021 + p.y * 0.0017) - 7.2 * sin(p.x * 0.006 - p.y * 0.005 + 2.0);
        // The plane of the sea goes on under the land, and with this depth buffer the card does not see that it is hidden. Stop early where the ground is surely higher (more spare metres far away: the mesh is coarse there).
        vec4 out4 = abs(p.xyxy - wMap);                         // the land mesh ends 80 km from the centre of its patch, the sea goes on
        if (max(max(out4.x, out4.y), max(out4.z, out4.w)) < 78000.0 && p.y > -2990.0 && abs(p.x - 43200.0) > 1500.0 && down < -8.0 - 0.0016 * length(cameraPosition - ocean)) discard;
        vec3 v = normalize(cameraPosition - ocean); v.xz = turnW(v.xz);
        vec3 sunW = wSun; sunW.xz = turnW(sunW.xz);
        vec2 shift = clock * vec2(0.024, 0.011);
        vec2 a = texture2D(waves, p / 44.0 + shift).rg;
        vec2 b = texture2D(waves, mat2(0.6,-0.8,0.8,0.6) * p / 157.0 - shift * 0.25).rg;
        vec2 c = texture2D(waves, mat2(0.39,0.92,-0.92,0.39) * p / 704.0 + shift * 0.07).rg;
        vec2 n = (a + b + 0.65 * c - 1.325) * (0.132 + wWet * 0.115);
        vec3 normal = normalize(vec3(n.x,1.0,n.y));
        vec3 r = reflect(-v, normal);
        float f = 0.026 + 0.65 * pow(1.0 - clamp(dot(normal,v), 0.0, 1.0), 4.0);
        vec3 reflected = mix(wZen, wFog, exp(-abs(r.y) * 7.0));
        float deep = deepAt(wDepth, p, wMap.x);
        if (wMix < 1.0) deep = mix(deepAt(wDepthB, p, wMap.z), deep, wMix);
        vec3 water = mix(vec3(0.022, 0.11, 0.101), vec3(0.009, 0.049, 0.069), deep);
        float reeds = 0.0; vec3 reedCol = vec3(0.0);
        float lake = smoothstep(-3400.0, -1800.0, p.y) * smoothstep(1500.0, 3500.0, abs(p.x - 43200.0));
        if (lake > 0.0) { vec4 k = landNoise(p / 3700.0); water = mix(water, mix(vec3(0.052, 0.056, 0.03), vec3(0.026, 0.094, 0.062), smoothstep(0.35, 0.65, k.r)) * (0.6 + 0.8 * k.g), 0.75 * lake * smoothstep(0.25, 0.6, k.b));     // peat, algae or clear water
          // Reeds stand in the shallow parts. All lakes come from the waves of the height formula, so their shapes come again; the reeds do not.
          vec4 k2 = landNoise(p / 620.0), k3 = landNoise(mat2(0.8, 0.6, -0.6, 0.8) * p / 130.0);
          float bed = lake * smoothstep(3600.0, 6200.0, max(abs(p.x), abs(p.y) + 900.0)) * (16.0 * smoothstep(0.42, 0.66, 0.6 * landNoise(p / 1500.0).a + 0.4 * k2.r) + 3.0 * (k2.g - 0.45));
          reeds = smoothstep(-0.25, 0.35, bed + 2.6 * (k3.r - 0.5) - down); reedCol = mix(vec3(0.06, 0.1, 0.03), vec3(0.155, 0.146, 0.056), 0.5 * k2.b + 0.5 * texture2D(wNoise, p / 910.0).r) * (0.45 + 1.1 * texture2D(wNoise, mat2(0.8, 0.6, -0.6, 0.8) * p / 370.0).g); }
        vec3 col = mix(water * wLight, reflected, f);
        float glint = clamp(dot(sunW,r), 0.0, 1.0);
        col += wLight * (pow(glint, 300.0) * 1.8 + pow(glint, 2400.0) * 14.0) * smoothstep(-0.02,0.13,wSun.y);
        if (wLampLv > 0.0) {                                  // lamps on the shore: follow the mirrored ray to four lamp heights (waves stretch the picture of a lamp)
          vec2 way = r.xz / max(r.y, 0.008);
          vec2 l = 1.2 * lampsAt(p + way * 7.0, 0.5) + 0.9 * lampsAt(p + way * 18.0, 1.0) + 0.7 * lampsAt(p + way * 40.0, 1.5) + 0.5 * lampsAt(p + way * 80.0, 2.0);
          col += (l.r * vec3(1.0, 0.56, 0.22) + l.g * vec3(0.78, 0.9, 1.0)) * f * 1.1 * wLampLv;
        }
        float air = length(cameraPosition - ocean) * wDensity;
        air *= 0.36 + 0.64 * exp(-max(cameraPosition.y + wDy,0.0) / 2900.0);
        gl_FragColor = vec4(mix(wFog, col, exp(-air * 0.85 - air * air * 0.65)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        if (reeds > 0.0) {                                    // the light and the haze of the land (finishSurfaces), not of the water
          vec3 haze = wFog; reedCol *= wGround; reedCol = mix(reedCol, dot(reedCol, vec3(0.27, 0.6, 0.13)) * vec3(0.84, 0.96, 1.26), 0.8 * wMoon);
          #ifdef TONE_MAPPING
            reedCol = toneMapping(reedCol); haze = toneMapping(haze);
          #endif
          float thick = length(cameraPosition - ocean) * wDensity * (0.38 + 0.62 * exp(-max(cameraPosition.y + wDy, 0.0) / 2800.0));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(linearToOutputTexel(vec4(haze, 1.0)).rgb, linearToOutputTexel(vec4(reedCol, 1.0)).rgb, exp(-thick - 0.77 * thick * thick)), reeds);      // the haze has the same colour as over open water
        }
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(180000, 180000), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.frustumCulled = false;
  return mesh;
}

// ---------------------------------------------------------------- scenery: trees, roads, houses, city
// Crossed, alpha-tested crowns. Bake branch structure and the occlusion under
// foliage into a single atlas so a grove needs four triangles per tree.
function crownAtlas() {
  const c = canvas(1024, 256), ctx = c.getContext('2d'), rnd = rng(529);
  for (let i = 0; i < 4; i++) {
    ctx.save(); ctx.translate(i * 256 + 128, 254);
    ctx.strokeStyle = '#392d21'; ctx.lineWidth = 8;
    ctx.beginPath(); ctx.moveTo(0, 1); ctx.lineTo(1, -166); ctx.stroke();
    const evergreen = i < 2;
    for (let k = 0; k < 95; k++) {
      const level = rnd(), spread = evergreen ? (1.0 - level) * 82 : 85 * Math.sqrt(1 - (level * 2 - 1) ** 2);
      const x = (rnd() * 2 - 1) * spread, y = -49 - level * 172;
      ctx.lineWidth = 2.8;
      ctx.beginPath(); ctx.moveTo(0, y + (evergreen ? -13 : 35)); ctx.lineTo(x, y); ctx.stroke();
      const tone = 0.46 + level * 0.3 + rnd() * 0.22;
      for (let j = 0; j < 90; j++) {
        const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (evergreen ? 14 : 23);
        const dx = r * Math.cos(a), dy = r * Math.sin(a);
        const v = tone * (0.94 + rnd() * 0.23 - dy * 0.012);
        ctx.fillStyle = 'rgb(' + Math.floor(v * (evergreen ? 60 : 83)) + ',' + Math.floor(v * (evergreen ? 76 : 98)) + ',' + Math.floor(v * 50) + ')';
        ctx.fillRect(x + dx * 1.24, y + dy, 2 + 5 * rnd(), 2 + 5 * rnd());
      }
    }
    ctx.restore();
  }
  return canvasTex(c, 2);
}

function treeCross(i) {
  const g = new Geo(), w = i ? 5.75 : 4.6, h = i ? 10 : 12;
  g.wall(-w, 0, w, 0, 0, h, [1, 1, 1], [i * 0.5, 0, i * 0.5 + 0.25, 1]);
  g.wall(0, -w, 0, w, 0, h, [1, 1, 1], [i * 0.5 + 0.25, 0, i * 0.5 + 0.5, 1]);
  const geo = g.build(), n = geo.attributes.normal;
  for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0);
  return geo;
}

function buildScenery(scene, tex, lights) {      // lights: a LandLights set
  const rnd = rng(2024);
  const roadY = (x, z) => gridHeight(x, z) + 0.06 + 0.32 * sstep(0, 1.5, Math.abs(worldHeight(x, z)));

  // ---- roads
  const R = new Geo(), WHITE = [1, 1, 1];
  for (const road of ROADS) {
    const pts = catmull(road.way, 12);
    R.strip(pts, road.w, 0, WHITE, roadY, 24);
    if (road.lit) {
      let acc = 0;
      for (let k = 1; k < pts.length; k++) {
        acc += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        if (acc < 70) continue;
        acc = 0;
        const [x, z] = pts[k];
        if (Math.hypot(x, z) > 5200 && Math.hypot(x - CITY.x, z - CITY.z) > 2400) continue;
        lights.add(x + 6, gridHeight(x, z) + 9, z + 6, 1.0, 0.62, 0.28, 0.8);
      }
    }
  }
  const roadMesh = new THREE.Mesh(R.build(), new THREE.MeshLambertMaterial({ map: tex.road }));
  roadMesh.material.onBeforeCompile = (sh) => { sh.uniforms.uPull = uPull; sh.vertexShader = 'uniform float uPull;\n' + sh.vertexShader.replace('#include <logdepthbuf_vertex>', PULL('2500.0', '9000.0', '0.03')); };
  scene.add(roadMesh);

  // ---- houses, villages, city
  const G = new Geo(), W = new Geo();
  const WALLS = [[0.82, 0.8, 0.74], [0.75, 0.7, 0.6], [0.6, 0.3, 0.22], [0.85, 0.85, 0.85], [0.7, 0.62, 0.5]];
  const ROOFS = [[0.42, 0.16, 0.1], [0.22, 0.2, 0.2], [0.35, 0.22, 0.14], [0.3, 0.12, 0.1]];
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const house = (x, z, big) => {
    if (!sceneryAllowed(x, z)) return;
    const h0 = worldHeight(x, z);
    if (h0 < SEA + 2.5 || h0 > 180) return;
    const w = big ? 16 + rnd() * 10 : 8 + rnd() * 5, d = big ? 9 + rnd() * 4 : 6 + rnd() * 3, wh = big ? 5 : 3 + rnd() * 2.5;
    const y = gridHeight(x, z), rx = rnd() < 0.5;
    const bw = rx ? w : d, bd = rx ? d : w;
    G.box(x, y - 2.5, z, bw, wh + 2.5, bd, big ? [0.5, 0.16, 0.12] : pick(WALLS), 0, null);
    G.gable(x, y + wh, z, bw + 0.8, bd + 0.8, big ? 3.5 : 2 + rnd() * 1.5, pick(ROOFS), rx, [0.7, 0.68, 0.62]);
    if (rnd() < 0.5) lights.add(x + bw / 2 + 0.3, y + 2.2, z, 1.0, 0.78, 0.45, 0.45);
  };
  for (const [vx, vz, n] of VILLAGES) {
    for (let k = 0; k < n; k++) { const a = rnd() * 6.283, r = 40 + rnd() * rnd() * 420; house(vx + Math.cos(a) * r, vz + Math.sin(a) * r, rnd() < 0.08); }
    for (let k = 0; k < 10; k++) { const a = rnd() * 6.283, r = rnd() * 350; const x = vx + Math.cos(a) * r, z = vz + Math.sin(a) * r; if (sceneryAllowed(x, z)) lights.add(x, gridHeight(x, z) + 7, z, 1.0, 0.65, 0.3, 0.8); }
  }
  for (let k = 0; k < 420; k++) {   // farms
    const x = (rnd() * 2 - 1) * 12000, z = (rnd() * 2 - 1) * 9000 + 2000;
    if (homeForestF(x, z) > 0.35) continue;
    house(x, z, false);
    if (rnd() < 0.6) house(x + 18 + rnd() * 14, z + (rnd() - 0.5) * 30, true);
  }

  // city: boxes on a street grid, taller downtown
  const cityRoad = catmull(ROADS[1].way, 30).filter(([x, z]) => Math.hypot(x - CITY.x, z - CITY.z) < CITY.r + 100);
  const P = CITY.pitch, nC = Math.ceil(CITY.r / P);
  for (let gz = -nC; gz <= nC; gz++) for (let gx = -nC; gx <= nC; gx++) {
    const x = Math.round(CITY.x / P) * P + gx * P, z = Math.round(CITY.z / P) * P + gz * P;
    const d = Math.hypot(x - CITY.x, z - CITY.z);
    if (d > CITY.r * 0.93 || worldHeight(x, z) < SEA + 2) continue;
    const y = gridHeight(x, z);
    if (rnd() < 0.35) lights.add(x + P / 2, y + 9, z + P / 2, 1.0, 0.62, 0.28, 0.9);
    if (rnd() > 0.95 - 0.45 * (d / CITY.r) ** 2) continue;
    if (cityRoad.some(([rx, rz]) => Math.abs(rx - x) < 34 && Math.abs(rz - z) < 34)) continue;
    const h = d < 280 ? 28 + rnd() * rnd() * 80 : d < 600 ? 12 + rnd() * 26 : 6 + rnd() * 9;
    const w = 22 + rnd() * 24, dd = 22 + rnd() * 24;
    const tint = 0.75 + rnd() * 0.45, col = [tint, tint * (0.92 + rnd() * 0.08), tint * (0.82 + rnd() * 0.18)];
    W.winBox(x, y - 4, z, w, h + 4, dd, col, rnd);
    { const rc = 0.28 + rnd() * 0.3; G.rect(x - w / 2, z - dd / 2, x + w / 2, z + dd / 2, y + h, [rc, rc * (0.9 + rnd() * 0.1), rc * 0.95]); }
    if (h > 24) G.box(x + (rnd() - 0.5) * w * 0.4, y + h, z + (rnd() - 0.5) * dd * 0.4, 6, 2.5, 5, [0.35, 0.35, 0.36]);
    const nl = h > 30 ? 4 : 2;
    for (let k = 0; k < nl; k++) {
      const s = rnd() < 0.5 ? -1 : 1, onX = rnd() < 0.5;
      lights.add(x + (onX ? s * (w / 2 + 0.4) : (rnd() - 0.5) * w), y + 2 + rnd() * (h - 2), z + (onX ? (rnd() - 0.5) * dd : s * (dd / 2 + 0.4)),
        1.0, 0.8 + rnd() * 0.15, 0.5 + rnd() * 0.35, 0.55);
    }
    if (h > 55) lights.add(x, y + h + 3.5, z, 1, 0.05, 0.03, 0.9);
  }

  // ---- trees: instanced, in 6 km chunks so they can be frustum-culled and thinned with distance
  const geos = [treeCross(0), treeCross(1)];
  const treeMat = new THREE.MeshLambertMaterial({ map: crownAtlas(), side: THREE.DoubleSide, alphaTest: 0.28 });
  treeMat.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\n normal *= faceDirection;');
  };
  const CH = 6000, CN = 4, buckets = Array.from({ length: CN * CN * 2 }, () => []);
  const addTree = (x, z, type, s) => {
    if (Math.abs(x) >= CH * CN / 2 || Math.abs(z) >= CH * CN / 2 || !sceneryAllowed(x, z)) return;
    const h = worldHeight(x, z);
    if (h < SEA + 1.5 || h > 820) return;
    if (Math.hypot(x - CITY.x, z - CITY.z) < CITY.r) return;
    const ci = Math.floor((x + CH * CN / 2) / CH), cj = Math.floor((z + CH * CN / 2) / CH);
    buckets[(cj * CN + ci) * 2 + type].push(x, gridHeight(x, z) - 0.3, z, s, rnd());
  };
  for (let k = 0; k < 330000; k++) {   // forests
    const x = (rnd() * 2 - 1) * 16000, z = (rnd() * 2 - 1) * 16000;
    const h = worldHeight(x, z), fo = forestF(x, z) + sstep(100, 350, h) * 0.9;
    if (fo < 0.62) { if (rnd() > 0.012) continue; } else if (rnd() > 0.55) continue;
    addTree(x, z, rnd() < sstep(20, 200, h) * 0.8 + 0.2 ? 0 : 1, 0.9 + rnd() * 1.0);
  }
  for (let k = 0; k < 700; k++) {      // hedgerows and tree lines close to the airport: strong low-level speed cues
    const x0 = (rnd() * 2 - 1) * 7000, z0 = (rnd() * 2 - 1) * 6000 + 400, a = rnd() * Math.PI, n = 6 + Math.floor(rnd() * 22), sp = 9 + rnd() * 8;
    const bush = rnd() < 0.35;
    for (let s = 0; s < n; s++) {
      addTree(x0 + Math.cos(a) * s * sp + (rnd() - 0.5) * 4, z0 + Math.sin(a) * s * sp + (rnd() - 0.5) * 4, bush ? 1 : rnd() < 0.3 ? 0 : 1, bush ? 0.3 + rnd() * 0.25 : 0.8 + rnd() * 0.9);
    }
  }
  // Shelter belts and stands of trees beyond the graded safety area.
  for (let k = 0; k < 90; k++) {
    const x = rnd() * 6500 - 3250, z = rnd() < 0.5 ? -490 - rnd() * 350 : 730 + rnd() * 250;
    for (let j = 0; j < 58; j++) {
      const tx = x + rnd() * 180, tz = z + rnd() * (12 + 66 * rnd());
      if (Math.abs(tx - 366) < 28 || Math.abs(tz) < 380) continue;
      const ci = Math.floor(tx / CH + CN / 2), cj = Math.floor(tz / CH + CN / 2);
      buckets[(cj * CN + ci) * 2 + (rnd() < 0.7 ? 1 : 0)].push(tx, gridHeight(tx, tz) - 0.2, tz, 0.54 + rnd() * 0.91, rnd());
    }
  }
  const trees = [], dummy = new THREE.Object3D(), tint = new THREE.Color();
  buckets.forEach((b, bi) => {
    const n = b.length / 5;
    if (!n) return;
    const m = new THREE.InstancedMesh(geos[bi % 2], treeMat, n);
    for (let k = 0; k < n; k++) {
      const s = b[k * 5 + 3], r = b[k * 5 + 4];
      dummy.position.set(b[k * 5], b[k * 5 + 1], b[k * 5 + 2]);
      dummy.rotation.y = r * 6.283;
      dummy.scale.set(s * (0.85 + r * 0.3), s, s * (0.85 + r * 0.3));
      dummy.updateMatrix();
      m.setMatrixAt(k, dummy.matrix);
      m.setColorAt(k, tint.setRGB(0.75 + r * 0.5, 0.8 + ((r * 7) % 1) * 0.4, 0.7 + ((r * 13) % 1) * 0.4));
    }
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    m.userData.full = n;
    m.userData.cx = (Math.floor(bi / 2) % CN + 0.5) * CH - CH * CN / 2;
    m.userData.cz = (Math.floor(bi / 2 / CN) + 0.5) * CH - CH * CN / 2;
    scene.add(m);
    trees.push(m);
  });
  return { G, W, trees, geos, treeMat, roadMat: roadMesh.material };
}

const lampPoints = (a, mat) => {        // a: { p, c, t, m } arrays of LandLights, or one chunk from the worker
  const g = new THREE.BufferGeometry(), F = (v, n) => (v instanceof Float32Array ? new THREE.BufferAttribute(v, n) : new THREE.Float32BufferAttribute(v, n));
  g.setAttribute('position', F(a.p, 3)); g.setAttribute('aCol', F(a.c, 3)); g.setAttribute('aTo', F(a.t, 3)); g.setAttribute('aMisc', F(a.m, 4));
  const pts = new THREE.Points(g, mat); pts.renderOrder = 1; if (a.o) pts.position.fromArray(a.o); else pts.frustumCulled = false;
  return pts;
};
// The far ground is coarse: it can stand some metres above the true ground. Pull far lamps and roads a little to the eye, so that it does not hide them.
// uPull: 0 near Skyhaven (it must look as before) and at a real airport, 1 on the routes.
const uPull = { value: 0 }, PULL = (a, b, k) => `#include <logdepthbuf_vertex>\n#ifdef USE_LOGDEPTHBUF\n  vFragDepth *= 1.0 - uPull * ${k} * smoothstep(${a}, ${b}, gl_Position.w);\n#endif`;

function makeLandMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uPull, uPx: { value: 600 }, uRatio: { value: 1 }, uClock: { value: 0 }, uHaze: { value: 0.0001 }, uOn: { value: new THREE.Vector2() } },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 aCol, aTo; attribute vec4 aMisc;      // aMisc: size, kind (0 steady, 1 slow blink, 2 lighthouse, 3 car), phase, late
      uniform float uPull, uPx, uRatio, uClock, uHaze; uniform vec2 uOn;
      varying vec3 vCol; varying float vA;
      void main() {
        vec3 p = position, to = (modelMatrix * vec4(aTo, 0.0)).xyz; vCol = aCol; float a = 1.0;
        if (aMisc.y > 2.5) {                                // car: aCol = segments per second, density, segment number
          float run = uClock * aCol.x + aMisc.z, id = aCol.z - floor(run);
          p += aTo * fract(run);
          vec3 at = (modelMatrix * vec4(p, 1.0)).xyz;
          a = step(fract(sin(id * 12.9898 + aMisc.z * 78.233) * 43758.5453), aCol.y);
          float ahead = dot(normalize(to), normalize(cameraPosition - at));
          vCol = ahead > 0.0 ? vec3(1.0, 0.95, 0.86) : vec3(1.0, 0.07, 0.035);
          a *= ahead > 0.0 ? 0.35 + 1.1 * pow(ahead, 5.0) : 0.42;
        } else if (aMisc.y > 1.5) { float c = fract(uClock * 0.1); a = c < 0.03 || (c > 0.09 && c < 0.12) ? 5.0 : 0.0; }
        else if (aMisc.y > 0.5) a = 0.25 + 1.3 * smoothstep(0.2, 0.5, abs(fract(uClock * 0.5 + aMisc.z) - 0.5) * 2.0);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        ${PULL('5000.0', '16000.0', '0.045')}
        float dist = length(mv.xyz), fd = dist * uHaze * 0.62;
        a *= mix(uOn.x, uOn.y, aMisc.y > 2.5 ? 0.0 : aMisc.w) * (0.38 + 1.1 * aMisc.x) / (1.0 + pow(dist / 6800.0, 1.7)) * exp(-fd * fd - 0.35 * fd);
        float air = smoothstep(3500.0, 14000.0, dist);      // the atmosphere makes far lamps shimmer
        a *= 1.0 + air * 0.28 * sin(uClock * (7.0 + 6.0 * aMisc.z) + aMisc.z * 91.0);
        float haze = smoothstep(0.0002, 0.003, uHaze);
        gl_PointSize = clamp(aMisc.x * uPx / max(dist, 1.0) * (0.9 + 1.5 * haze), (1.9 + 0.8 * aMisc.x) * uRatio, 26.0 * uRatio);
        vA = a;
        if (a < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec3 vCol; varying float vA;
      void main() {
        #include <logdepthbuf_fragment>
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = exp(-d * d * 7.0), glow = max(0.0, exp(-d * d * 2.6) - 0.074);
        gl_FragColor = vec4((vCol * glow + core * 0.13) * min(vA * 1.25, 2.2), 0.0);
      }`,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true, depthWrite: false, toneMapped: false,
  });
}

// ---------------------------------------------------------------- light points
// One additive THREE.Points for every lamp. kind: 0 runway/approach, 1 taxi/apron/obstacle, 2 town, 3 PAPI.
// dir = direction the lamp shines to (zero = all round; half length = soft). anim: 1 strobe, 2 beacon, 3 wig-wag.
export class LightSet {
  constructor() { this.p = []; this.c = []; this.d = []; this.m = []; }
  add(x, y, z, r, g, b, size, kind, dx = 0, dy = 0, dz = 0, anim = 0, phase = 0) {
    this.p.push(x, y, z); this.c.push(r, g, b); this.d.push(dx, dy, dz); this.m.push(size, kind, anim, phase);
  }
  along(pts, every, y, r, g, b, size, kind) {
    for (let k = Math.floor(every / 2); k < pts.length; k += every) this.add(pts[k][0], y, pts[k][1], r, g, b, size, kind);
  }
  build(mat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aDir', new THREE.Float32BufferAttribute(this.d, 3));
    g.setAttribute('aMisc', new THREE.Float32BufferAttribute(this.m, 4));
    const pts = new THREE.Points(g, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 1;
    return pts;
  }
}

function makeLightMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPull, uScale: { value: 600 }, uDpr: { value: 1 }, uTime: { value: 0 }, uFogD: { value: 0.0001 },
      uLv: { value: new THREE.Vector4(1, 1, 1, 1) }, uOver: { value: 0 },
    },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec3 aCol; attribute vec3 aDir; attribute vec4 aMisc;
      uniform float uPull, uScale, uDpr, uTime, uFogD; uniform vec4 uLv;
      varying vec3 vCol; varying float vA;
      void main() {
        vec3 at = (modelMatrix * vec4(position, 1.0)).xyz, toCam = normalize(cameraPosition - at);
        vec4 mv = viewMatrix * vec4(at + toCam * 0.4, 1.0);     // in front of its own housing
        gl_Position = projectionMatrix * mv;
        ${PULL('5000.0', '16000.0', '0.02')}
        float dist = length(mv.xyz);
        float a = aMisc.y < 0.5 ? uLv.x : aMisc.y < 1.5 ? uLv.y : aMisc.y < 2.5 ? uLv.z : uLv.w;
        float dl = length(aDir);
        if (dl > 0.01) { float w = dl > 0.75 ? 0.25 : 0.6; a *= smoothstep(-w, w + 0.1, dot((modelMatrix * vec4(aDir / dl, 0.0)).xyz, toCam)); }
        if (aMisc.z > 0.5 && aMisc.z < 1.5) a *= fract(uTime * 2.0 - aMisc.w) < 0.045 ? 3.0 : 0.0;
        else if (aMisc.z < 2.5 && aMisc.z > 1.5) { float an = uTime * 1.2566 + aMisc.w; a *= 0.07 + 5.0 * pow(max(dot(vec2(cos(an), sin(an)), normalize(toCam.xz + 1e-4)), 0.0), 40.0); }
        else if (aMisc.z > 2.5) a *= step(0.5, fract(uTime * 0.9 + aMisc.w));
        float px = aMisc.x * uScale / max(dist, 1.0) * (aMisc.y > 2.5 ? 0.42 : 0.85);
        float minPx = clamp(3.1 + aMisc.x * 0.45, 3.3, 4.5) * uDpr;
        if (aMisc.y < 2.5) {
          float nearLight = 1.0 - smoothstep(800.0, 4900.0, dist);
          minPx *= 1.0 + nearLight * 0.58;
          px *= 1.0 + 0.5 * nearLight;
        }
        float bloom = smoothstep(0.00025, 0.003, uFogD);
        px *= 1.0 + bloom * 1.4;      // strong lamps stay bigger far away
        a *= pow(min(px / minPx, 1.0), 0.21);
        float fd = dist * uFogD * 0.55;
        a *= exp(-fd * fd);
        // The small rain reflection buffer sees these lamps from below.
        if (cameraPosition.y < 0.0) {
          px *= 0.37; minPx *= 0.42;
          a *= 0.68 * (1.0 - smoothstep(450.0,1800.0,dist));
        }
        gl_PointSize = clamp(px, minPx, 46.0 * uDpr);
        vCol = aCol; vA = a * 1.5;
        if (a < 0.003) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform float uOver;
      varying vec3 vCol; varying float vA;
      void main() {
        #include <logdepthbuf_fragment>
        float d = length(gl_PointCoord - 0.5) * 2.0;
        float core = 1.0 - smoothstep(0.0, 0.54, d);
        float halo = pow(max(1.0 - d, 0.0), 2.2);
        float a = min((core * 0.96 + halo * 0.65) * vA, 1.6);
        gl_FragColor = vec4((vCol + core * 0.16) * a, min(a, 1.0) * uOver);     // premultiplied: uOver 0 = additive, 1 = paints over
      }`,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    transparent: true, depthWrite: false, toneMapped: false,
  });
}

// ---------------------------------------------------------------- airport
const C_YEL = [0.80, 0.56, 0.03], C_WHT = [0.82, 0.82, 0.8], C_BLK = [0.02, 0.02, 0.02], C_RED = [0.55, 0.05, 0.04];
const L_WHITE = [1, 0.96, 0.86], L_GREEN = [0.1, 1, 0.35], L_RED = [1, 0.07, 0.04], L_BLUE = [0.22, 0.42, 1], L_YEL = [1, 0.8, 0.2];

/**
 * Builds one airport in `scene` (a group in the frame of that airport). A generator: it stops between the parts, so that an airport can be built in flight, some milliseconds in each frame.
 * site: siteInfo(). lights: LightSet. G, W: solid and window geometry that the caller turns into meshes.
 */
function* buildAirport(site, scene, tex, lights, G, W) {
  const rnd = rng(99), { def: AP, RW, look, half: RW_HALF, ends: RW_ENDS, name: RW_NAME } = site, style = look.style || {};
  const metal = new Geo(), C = new Geo(), PA = new Geo(), PC = new Geo(), M = new Geo(), S = new Geo(), GL = new Geo();
  const ONE = [1, 1, 1];
  const shoulderZ = RW_HALF + RW.shoulder;          // runway pavement half width (30 m)
  const blue = look.small ? 0.5 : 0.75;
  const bare = !AP.taxiways.length;            // runway only (real-world airports draw their own taxiways)
  const A = AP.taxiways.find((t) => t.pts[0][1] === t.pts[1][1]) || { pts: [[0, 190], [0, 190]], width: 0 };      // the parallel taxiway
  const zA = A.pts[0][1], aHalf = A.width / 2, ax1 = Math.min(A.pts[0][0], A.pts[1][0]), ax2 = Math.max(A.pts[0][0], A.pts[1][0]);
  const side = Math.sign(zA - RW.z);                // +1: the terminal side is south of the runway
  const connectors = [], stubs = [];
  for (const t of AP.taxiways) {
    if (t === A) continue;
    if (t.pts[0][1] !== zA) { PA.strip(t.pts, t.width, -0.006, ONE); continue; }       // a wide corner
    const x = t.pts[0][0], zEnd = t.pts.find((q) => q[1] !== zA)[1];
    (Math.abs(zEnd - RW.z) < 1 ? connectors : stubs).push({ name: t.name, x, w: t.width, zEnd });
  }

  // ---- runway: two painted end strips and a repeating middle
  {
    const RG = [new Geo(), new Geo(), new Geo()], pre = 60, L = Math.min(1024, (RW.x2 - RW.x1) / 2 + pre), uL = look.full ? L / 1024 : 1, hw = shoulderZ, z = RW.z;
    const xa = RW.x1 - pre, xb = xa + L, xd = RW.x2 + pre, xc = xd - L;
    RG[0].quad([xa, 0, z + hw], [xb, 0, z + hw], [xb, 0, z - hw], [xa, 0, z - hw], ONE, [0, 0, uL, 1]);
    RG[1].quad([xc, 0, z + hw], [xd, 0, z + hw], [xd, 0, z - hw], [xc, 0, z - hw], ONE, [uL, 1, 0, 0]);
    RG[2].quad([xb, 0, z + hw], [xc, 0, z + hw], [xc, 0, z - hw], [xb, 0, z - hw], ONE, [xb / 50 + 0.5, 0, xc / 50 + 0.5, 1]);
    for (let k = 0; k < 3; k++) {
      if (k === 2 && xc - xb < 1) break;
      const map = k < 2 ? makeRunwayEndTexture(tex.aniso, site, RW_ENDS[k].name, look.full ? 1024 : L) : makeRunwayMidTexture(tex.aniso, site);
      const m = new THREE.Mesh(RG[k].build(), new THREE.MeshLambertMaterial({ map })); m.name = 'runway'; m.material.userData.runway = true; scene.add(m);
      yield;
    }
  }

  // ---- pavements
  const FIL = 20;
  const fillet = (cx, cz, sx, sz, r) => {
    const ox = cx + sx * r, oz = cz + sz * r, arc = [];
    for (let k = 0; k <= 8; k++) { const t = (k / 8) * Math.PI / 2; arc.push([cx + sx * r * (1 - Math.sin(t)), cz + sz * r * (1 - Math.cos(t))]); }
    for (let k = 0; k < 8; k++) PA.tri([cx, 0, cz], [arc[k][0], 0, arc[k][1]], [arc[k + 1][0], 0, arc[k + 1][1]], ONE, 10, true);
    if (!look.small) for (const e of [0.6, 1.1]) {   // double yellow edge line round the corner
      M.strip(arc.map(([x, z]) => { const dx = x - ox, dz = z - oz, l = Math.hypot(dx, dz); return [ox + dx / l * (r + e), oz + dz / l * (r + e)]; }), 0.2, Y_MARK, C_YEL);
    }
    lights.add(arc[4][0], 0.3, arc[4][1], ...L_BLUE, blue, 1);
  };
  const zEdgeN = zA - side * aHalf, zEdgeS = zA + side * aHalf;      // A edge facing the runway / facing the aprons
  const zSh = RW.z + side * shoulderZ;
  if (!bare) PA.rect(ax1, Math.min(zEdgeN, zEdgeS), ax2, Math.max(zEdgeN, zEdgeS), 0, ONE, 10);
  for (const c of connectors) {
    PA.rect(c.x - c.w / 2, Math.min(zSh, zEdgeS), c.x + c.w / 2, Math.max(zSh, zEdgeS), 0, ONE, 10);
    for (const sx of [-1, 1]) {
      fillet(c.x + sx * c.w / 2, zSh, sx, side, FIL);
      if (c.x + sx * (c.w / 2 + FIL) > ax1 && c.x + sx * (c.w / 2 + FIL) < ax2) fillet(c.x + sx * c.w / 2, zEdgeN, sx, -side, FIL);
    }
  }
  const apronOf = (x, z) => AP.aprons.find((a) => x >= a.x1 && x <= a.x2 && z >= a.z1 - 1 && z <= a.z2 + 1);
  for (const st of stubs) {
    const ap = apronOf(st.x, st.zEnd);
    st.zAp = ap ? (side > 0 ? ap.z1 : ap.z2) : st.zEnd;
    PA.rect(st.x - st.w / 2, Math.min(zEdgeS, st.zAp), st.x + st.w / 2, Math.max(zEdgeS, st.zAp), 0, ONE, 10);
    for (const sx of [-1, 1]) { fillet(st.x + sx * st.w / 2, zEdgeS, sx, side, 14); fillet(st.x + sx * st.w / 2, st.zAp, sx, -side, 9); }
  }
  for (const a of AP.aprons) PC.rect(a.x1, a.z1, a.x2, a.z2, 0, ONE, 7.5);
  const term = AP.buildings.find((b) => b.kind === 'terminal') || { x: 0, z: 0, w: 0, d: 0 };
  const park = look.park ? { x1: look.park[0], x2: look.park[1], z1: look.park[2], z2: look.park[3] } : { x1: term.x - 240, x2: term.x + 240, z1: term.z + term.d / 2 + 26, z2: term.z + term.d / 2 + 104 };
  const cars = !bare && look.park !== null;
  if (cars) PA.rect(park.x1, park.z1, park.x2, park.z2, 0, ONE, 10);
  if (cars) PA.rect(term.x - term.w / 2, term.z + term.d / 2, term.x + term.w / 2, term.z + term.d / 2 + 9.5, 0, [1.5, 1.5, 1.45], 10);   // kerb side walk

  yield;
  // ---- paint: taxi centrelines with lead-in curves
  const CW = 0.3, yellow = (pts) => M.strip(pts, CW, Y_MARK, C_YEL);
  const greens = (pts, every = 5) => look.greens && lights.along(pts, every, 0.12, ...L_GREEN, 0.6, 1);
  if (!bare) M.line(ax1, zA, ax2, zA, CW, Y_MARK, C_YEL);
  if (!bare && look.greens) for (let x = ax1; x <= ax2; x += 30) lights.add(x, 0.12, zA, ...L_GREEN, 0.6, 1);
  for (const c of connectors) {
    const rr = 55, ra = 35;
    M.line(c.x, RW.z + side * rr, c.x, zA, CW, Y_MARK, C_YEL);
    if (look.greens) for (let z = RW.z + side * rr; (zA - z) * side > 0; z += side * 15) lights.add(c.x, 0.12, z, ...L_GREEN, 0.6, 1);
    for (const sx of [-1, 1]) {
      let p;
      if (look.full || (c.x + sx * rr > RW.x1 + 62 && c.x + sx * rr < RW.x2 - 62)) { p = turnPts(c.x, RW.z, sx, side, rr); yellow(p); greens(p); }      // not over the threshold marks
      if (c.x + sx * ra > ax1 && c.x + sx * ra < ax2) { p = turnPts(c.x, zA, sx, -side, ra); yellow(p); greens(p); }
    }
  }
  const laneZ = (ap) => (side > 0 ? ap.z1 : ap.z2) + side * 30;
  for (const st of stubs) {
    const ap = apronOf(st.x, st.zEnd), zl = ap ? laneZ(ap) : st.zEnd;
    M.line(st.x, zA, st.x, zl, CW, Y_MARK, C_YEL);
    for (const sx of [-1, 1]) {
      let p = turnPts(st.x, zA, sx, side, 22); yellow(p); greens(p, 4);
      if (ap) { p = turnPts(st.x, zl, sx, -side, 15); yellow(p); }
    }
  }
  // apron taxilanes, stand lead-in lines, stop bars and stand numbers
  const groundLabel = (name, x, z, w = 7, h = 3.5) => {
    GL.quad([x + w / 2, Y_MARK, z], [x - w / 2, Y_MARK, z], [x - w / 2, Y_MARK, z + h], [x + w / 2, Y_MARK, z + h], ONE, tex.atlas.uv(name));
  };
  const spots = [
    ...Object.entries(AP.stands).map(([name, s]) => ({ name, x: s.x, z: s.z, kind: s.kind, stop: s.z - side * (s.kind === 'jet' ? 13 : 1.5), end: s.z + side * (s.kind === 'jet' ? 19 : 4) })),
    ...AP.gates.map((g) => ({ name: g.name, x: g.x, z: g.z, kind: 'gate', stop: g.z + side * 13.5, end: g.z + side * 14 })),
  ];
  for (const ap of AP.aprons) {
    const zl = laneZ(ap), mine = spots.filter((s) => apronOf(s.x, s.z) === ap && !(look.small && s.name === 'R1')), stub = stubs.find((st) => apronOf(st.x, st.zEnd) === ap);
    if (!mine.length) continue;
    const xs = mine.map((s) => s.x).concat(stub ? [stub.x] : []);
    M.line(Math.min(...xs) - 25, zl, Math.max(...xs) + 25, zl, CW, Y_MARK, C_YEL);
    if (look.greens) for (let x = Math.min(...xs) - 25; x <= Math.max(...xs) + 25; x += 25) lights.add(x, 0.12, zl, ...L_GREEN, 0.5, 1);
    for (const s of mine) {
      const jet = s.kind !== 'ga';
      M.line(s.x, zl, s.x, s.end, CW, Y_MARK, C_YEL);
      if (!stub || Math.abs(s.x - stub.x) > 1) yellow(turnPts(s.x, zl, Math.sign((stub ? stub.x : 0) - s.x) || 1, side, jet ? 25 : 12));
      M.line(s.x - (jet ? 3 : 1.5), s.stop, s.x + (jet ? 3 : 1.5), s.stop, jet ? 0.5 : 0.3, Y_MARK, C_YEL);
      groundLabel(s.name, s.x - (jet ? 7 : 4.5), zl + side * (jet ? 30 : 8), jet ? 7 : 4.4, jet ? 3.5 : 2.2);
      if (s.kind === 'gate') {    // red/white safety outline of the stand
        for (const sx of [-1, 1]) M.dashed(s.x + sx * 22, s.z - 24, s.x + sx * 22, s.z + 26, 0.25, Y_MARK, C_RED, 3, 1.5);
      }
    }
    // apron edge lights
    for (let x = ap.x1; x <= ap.x2; x += 45) for (const z of [ap.z1, ap.z2]) {
      if (stub && z === (side > 0 ? ap.z1 : ap.z2) && Math.abs(x - stub.x) < 40) continue;
      lights.add(x, 0.3, z, ...L_BLUE, blue, 1);
    }
    for (let z = ap.z1; z <= ap.z2; z += 45) for (const x of [ap.x1, ap.x2]) lights.add(x, 0.3, z, ...L_BLUE, blue, 1);
  }

  // ---- paint: double yellow taxiway edge lines + blue edge lights
  const edge = (x1, z1, x2, z2, inX, inZ, lightStep) => {    // (inX,inZ) = unit vector pointing into the pavement
    if (!look.small) for (const e of [0.6, 1.1]) M.line(x1 + inX * e, z1 + inZ * e, x2 + inX * e, z2 + inZ * e, 0.2, Y_MARK, C_YEL);
    const len = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(len / lightStep));
    for (let k = 0; k <= n; k++) lights.add(lerp(x1, x2, k / n), 0.3, lerp(z1, z2, k / n), ...L_BLUE, blue, 1);
  };
  const edgeWithGaps = (z, gaps, inZ) => {
    let x = ax1;
    for (const [g1, g2] of gaps.sort((p, q) => p[0] - q[0])) { if (g1 > x + 1) edge(x, z, g1, z, 0, inZ, 60); x = Math.max(x, g2); }
    if (x < ax2 - 1) edge(x, z, ax2, z, 0, inZ, 60);
  };
  edgeWithGaps(zEdgeN, connectors.map((c) => [c.x - c.w / 2 - FIL, c.x + c.w / 2 + FIL]), side);
  edgeWithGaps(zEdgeS, stubs.map((s) => [s.x - s.w / 2 - 14, s.x + s.w / 2 + 14]).concat(connectors.filter((c) => c.x - c.w / 2 < ax1 || c.x + c.w / 2 > ax2).map((c) => [c.x - c.w / 2, c.x + c.w / 2])), -side);
  for (const c of connectors) for (const sx of [-1, 1]) {
    const x = c.x + sx * c.w / 2, open = c.x + sx * (c.w / 2 + FIL) > ax1 && c.x + sx * (c.w / 2 + FIL) < ax2;
    edge(x, zSh + side * FIL, x, open ? zEdgeN - side * FIL : zEdgeS, -sx, 0, 30);
  }
  for (const st of stubs) for (const sx of [-1, 1]) {
    const x = st.x + sx * st.w / 2;
    if (Math.abs(st.zAp - zEdgeS) > 24) edge(x, zEdgeS + side * 14, x, st.zAp - side * 9, -sx, 0, 20);
  }

  yield;
  // ---- hold-short lines, stop bars, guard lights and signs
  const sign = (x, z, nx, nz, panels) => {
    const tx = nz, tz = -nx, total = panels.reduce((s, q) => s + q[1], 0);
    let o = -total / 2;
    for (const [text, w] of panels) {
      S.wall(x + tx * o, z + tz * o, x + tx * (o + w), z + tz * (o + w), 0.55, 1.75, ONE, tex.atlas.uv(text));
      o += w;
    }
    const bw = Math.abs(tx) * total + 0.25, bd = Math.abs(tz) * total + 0.25;
    G.box(x - nx * 0.16, 0.45, z - nz * 0.16, Math.max(bw, 0.25), 1.4, Math.max(bd, 0.25), C_BLK);
    for (const q of [-0.35, 0.35]) G.box(x - nx * 0.16 + tx * total * q, 0, z - nz * 0.16 + tz * total * q, 0.12, 0.5, 0.12, [0.3, 0.3, 0.3]);
  };
  for (const hl of AP.holdLines) {
    const c = connectors.find((q) => q.name === hl.name) || { w: 23 }, hw = c.w / 2, s = Math.sign(hl.z - RW.z);
    M.rect(hl.x - hw, hl.z - 1.5, hl.x + hw, hl.z + 1.5, Y_MARK - 0.008, C_BLK);
    for (const o of [1.05, 0.35]) M.line(hl.x - hw, hl.z + s * o, hl.x + hw, hl.z + s * o, 0.35, Y_MARK, C_YEL);          // solid: taxiway side
    for (const o of [-0.35, -1.05]) M.dashed(hl.x - hw, hl.z + s * o, hl.x + hw, hl.z + s * o, 0.35, Y_MARK, C_YEL, 0.9, 0.9);   // dashed: runway side
    if (!look.small) for (let x = hl.x - hw + 1.5; x <= hl.x + hw - 1; x += 3) lights.add(x, 0.12, hl.z + s * 1.6, ...L_RED, 0.42, 1, 0, 0.25, s);
    for (const sx of [-1, 1]) {
      if (look.small && sx * s > 0) continue;                 // a small field: one sign, on the left of the pilot
      if (!look.small) { lights.add(hl.x + sx * (hw + 3), 0.8, hl.z + s * 1.5, ...L_YEL, 0.9, 1, 0, 0.2, s, 3, sx > 0 ? 0.5 : 0);
      G.box(hl.x + sx * (hw + 3), 0, hl.z + s * 1.5, 0.5, 0.9, 0.3, [0.75, 0.6, 0.05]); }
      const loc = [hl.name, 1.5], rwy = [RW_NAME, 3.1];
      sign(hl.x + sx * (hw + 8.5), hl.z + s * 2, 0, s, sx * s < 0 ? [loc, rwy] : [rwy, loc]);
    }
  }
  for (const st of stubs) {
    sign(st.x - st.w / 2 - 22, zEdgeS + side * 5, -1, 0, [[st.name + ' \u2192', 2.3]]);
    sign(st.x + st.w / 2 + 22, zEdgeS + side * 5, 1, 0, [['\u2190 ' + st.name, 2.3]]);
  }

  // ---- runway lights
  const zE = RW_HALF + 1.5;
  for (let x = RW.x1; x <= RW.x2 + 0.1; x += 60) for (const s of [-1, 1]) {
    // Elevated lens on a frangible yellow edge-light pedestal.
    G.cyl(x, 0, s * zE, 0.15, 0.09, 0.24, [0.64, 0.39, 0.04], 6);
    G.cyl(x, 0.24, s * zE, 0.105, 0.085, 0.10, [0.58, 0.59, 0.54], 6);
    if (look.small) { lights.add(x, 0.35, RW.z + s * zE, ...L_WHITE, 0.55, 0); continue; }      // low-intensity lamps that shine all round
    const y1 = x > RW.x2 - 600, y2 = x < RW.x1 + 600;       // caution zone: yellow in the last 600 m
    lights.add(x, 0.35, RW.z + s * zE, 1, y1 ? 0.78 : 0.96, y1 ? 0.15 : 0.86, 0.75, 0, -0.5, 0, 0);
    lights.add(x, 0.35, RW.z + s * zE, 1, y2 ? 0.78 : 0.96, y2 ? 0.15 : 0.86, 0.75, 0, 0.5, 0, 0);
  }
  if (!look.small) for (let x = RW.x1 + 15, k = 0; x < RW.x2; x += 15, k++) {
    G.cyl(x, 0.004, RW.z, 0.17, 0.16, 0.014, [0.056, 0.053, 0.047], 8);
    const code = (rem) => (rem < 300 || (rem < 900 && k % 2) ? L_RED : L_WHITE);
    lights.add(x, 0.08, RW.z, ...code(RW.x2 - x), 0.42, 0, -1, 0.12, 0);
    lights.add(x, 0.08, RW.z, ...code(x - RW.x1), 0.42, 0, 1, 0.12, 0);
  }
  const papi = [], socks = [];
  for (const e of RW_ENDS) {
    const [dx, dz] = e.dir, rx = -dz, rz = dx;                 // along, right (seen flying the approach)
    const P = (s, r) => [e.thr[0] + dx * s + rx * r, e.thr[1] + dz * s + rz * r];
    const add = (s, r, y, col, size, kind, toward, anim = 0, ph = 0) => { const [x, z] = P(s, r); lights.add(x, y, z, ...col, size, kind, -dx * toward, 0.14, -dz * toward, anim, ph); };
    const full = look.app === 'full' || !!e.ilsId, small = look.small;        // approach lights: full for an ILS runway, a simple line without one, none at a small field
    for (let r = -RW_HALF; r <= RW_HALF + 0.1; r += 3) add(-1.5, r, 0.3, L_GREEN, 0.8, 0, 1);
    if (!small) for (let k = 0; k < 5; k++) for (const s of [-1, 1]) add(-1.5, s * (RW_HALF + 3 + k * 2.5), 0.3, L_GREEN, 0.8, 0, 1);
    for (let r = -RW_HALF + 1.5; r <= RW_HALF; r += 6) add(-3, r, 0.3, L_RED, 0.8, 0, -1);
    if (full) for (let s = 30; s <= 900; s += 30) for (let j = 0; j < 3; j++) for (const q of [-1, 1]) add(s, q * (9 + 1.5 * j), 0.08, L_WHITE, 0.4, 0, 1);
    // approach lights: centreline barrettes to 900 m, crossbars, red side rows, sequenced flashers
    if (!full && !small) for (let d = 60; d <= 420; d += 60) {                 // simple line of single lamps to 420 m, one crossbar at 300 m
      const [px, pz] = P(-d, 0), wide = d === 300; add(-d, 0, 1.0, L_WHITE, 0.9, 0, 1);
      if (wide) for (let k = 1; k <= 5; k++) for (const q of [-1, 1]) add(-d, q * 3 * k, 1.0, L_WHITE, 0.8, 0, 1);
      G.box(px, 0, pz, 0.14, 0.9, 0.14, [0.45, 0.45, 0.45]); G.box(px, 0.82, pz, Math.abs(rx) * (wide ? 31 : 1) + 0.14, 0.12, Math.abs(rz) * (wide ? 31 : 1) + 0.14, [0.8, 0.45, 0.05]);
    }
    if (full) for (let d = 30; d <= 900; d += 30) {
      for (let r = -2; r <= 2; r++) add(-d, r, 1.0, L_WHITE, 0.8, 0, 1);
      const bar = d === 300 ? 8 : d === 150 ? 4 : d === 600 ? 6 : 0;
      for (let k = 0; k < bar; k++) for (const q of [-1, 1]) add(-d, q * (4.5 + 1.5 * k), 1.0, L_WHITE, 0.8, 0, 1);
      if (d < 300) for (let j = 0; j < 3; j++) for (const q of [-1, 1]) add(-d, q * (9 + 1.2 * j), 1.0, L_RED, 0.7, 0, 1);
      if (d >= 300) add(-d, 0, 1.5, [0.85, 0.92, 1], 2.4, 0, 1, 1, ((900 - d) / 30) / 21 * 0.5);
      const [px, pz] = P(-d, 0), wid = bar ? 9 + 3 * bar : 4.6;
      G.box(px, 0, pz, 0.14, 0.9, 0.14, [0.45, 0.45, 0.45]);
      G.box(px, 0.82, pz, Math.abs(rx) * wid + 0.14, 0.12, Math.abs(rz) * wid + 0.14, [0.8, 0.45, 0.05]);
    }
    // PAPI: 4 units on the left of the runway, abeam the aiming point
    const aimS = (e.aim[0] - e.thr[0]) * dx + (e.aim[1] - e.thr[1]) * dz;
    (small ? [0.25, -0.25] : [0.5, 0.2, -0.2, -0.5]).forEach((off, k) => {              // two units (APAPI) at a small field
      const [x, z] = P(aimS, -(RW_HALF + (small ? 10 + 6 * k : 15 + 9 * k)));
      papi.push({ x, y: 0.7, z, angle: GLIDE_DEG + off, dx: -dx, dz: -dz });
      G.box(x, 0.35, z, 1.0, 0.6, 1.2, [0.85, 0.4, 0.05]);
      for (const q of [-0.35, 0.35]) G.box(x, 0, z + q, 0.1, 0.4, 0.1, [0.4, 0.4, 0.4]);
    });
    if (!look.socks || socks.length < look.socks) socks.push(P(aimS, -(RW_HALF + (small ? 38 : 80))));
  }
  yield;

  // ---- buildings
  const WALL = look.wall, ROOF = [0.3, 0.31, 0.33], STEEL = [0.55, 0.58, 0.62], DARK = [0.16, 0.17, 0.19];
  const glassWall = (ax, az, bx, bz, y0, y1, panel = 3) => C.wall(ax, az, bx, bz, y0, y1, ONE, [0, 0, Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / panel)) / 8, Math.max(1, Math.round((y1 - y0) / panel)) / 8]);
  const zWall = (geo, xa, xb, z, nz, y0, y1, col, uv) => (nz < 0
    ? geo.wall(Math.max(xa, xb), z, Math.min(xa, xb), z, y0, y1, col, uv) : geo.wall(Math.min(xa, xb), z, Math.max(xa, xb), z, y0, y1, col, uv));
  const obstruction = (x, y, z) => lights.add(x, y, z, ...L_RED, 1.0, 1);
  for (const b of AP.buildings) {
    const x1 = b.x - b.w / 2, x2 = b.x + b.w / 2, z1 = b.z - b.d / 2, z2 = b.z + b.d / 2;
    const zf = side > 0 ? z1 : z2, fz = -side;       // airside face z and its normal direction
    // wall on the airside face, `out` metres in front of it
    const front = (xa, xb, y0, y1, col, out = 0) => zWall(G, xa, xb, zf + fz * out, fz, y0, y1, col);
    if (style[b.kind]) style[b.kind]({ G, W, C, M, PA, PC, metal, rnd, lights, side, zf, fz, front, zWall, obstruction, glassWall: (ax, az, bx, bz, y0, y1) => glassWall(ax, az, bx, bz, y0, y1) }, b);
    if (b.kind === 'terminal' && !style.terminal) {
      const hBody = b.h * 0.7, hHall = b.h;
      G.box(b.x, -0.2, b.z, b.w - 6, hBody + 0.2, b.d - 6, WALL, 0, null);
      G.box(b.x, hBody, b.z, b.w, 1.1, b.d, [0.86, 0.86, 0.84], 0, ROOF);                // roof slab with overhang
      zWall(C, x1 + 3.2, x2 - 3.2, zf - fz * 2.9, fz, 1.5, hBody - 0.6, ONE, [0, 0, Math.round((b.w - 6.4) / 3) / 8, Math.round((hBody - 2.1) / 3) / 8]);   // airside glass front
      for (let x = x1 + 3; x <= x2 - 2; x += 32.25) G.box(x, 0, zf - fz * 1.6, 1.4, hBody, 2.6, [0.9, 0.9, 0.88]);
      W.winBox(b.x, 0, b.z + side * 0.3, b.w - 5.6, hBody, b.d - 6.2, [0.95, 0.95, 0.93], rnd, 4, 4.2);     // land side and ends (the airside wall stays behind the glass)
      const hw = b.w * 0.34, hd = b.d * 0.62;
      G.box(b.x, hBody + 1.1, b.z, hw, hHall - hBody - 2.1, hd, WALL, 0, null);            // raised central hall
      for (const [ax, az, bx, bz] of [[b.x + hw / 2, b.z - hd / 2, b.x - hw / 2, b.z - hd / 2], [b.x - hw / 2, b.z + hd / 2, b.x + hw / 2, b.z + hd / 2],
        [b.x + hw / 2, b.z + hd / 2, b.x + hw / 2, b.z - hd / 2], [b.x - hw / 2, b.z - hd / 2, b.x - hw / 2, b.z + hd / 2]]) {
        const l = Math.hypot(bx - ax, bz - az), ox = (bz - az) / l * -0.1, oz = (bx - ax) / l * 0.1;
        glassWall(ax - ox, az - oz, bx - ox, bz - oz, hBody + 1.6, hHall - 1.4);
      }
      G.box(b.x, hHall - 1, b.z, hw + 6, 1, hd + 6, [0.86, 0.86, 0.84], 0, ROOF);
      for (let k = 0; k < 26; k++) {                                                     // roof plant
        const x = lerp(x1 + 12, x2 - 12, rnd()), z = lerp(z1 + 10, z2 - 10, rnd());
        if (Math.abs(x - b.x) < hw / 2 + 8) continue;
        G.box(x, hBody + 1.1, z, 4 + rnd() * 6, 1.2 + rnd() * 1.6, 3 + rnd() * 4, [0.6, 0.62, 0.64]);
      }
      G.box(b.x, 5.5, (side > 0 ? z2 : z1) + side * -1.5, b.w * 0.5, 0.5, 3, [0.85, 0.85, 0.85]);   // land side canopy
      for (const sx of [-1, 1]) obstruction(b.x + sx * (hw / 2 + 2), hHall + 0.6, b.z);
    }
    if (b.kind === 'terminal') {
      // jet bridges toward the gates
      for (const g of AP.gates) {
        const p0x = g.x + 15, p0z = zf - fz * 1.0, p1x = g.x + 4.8, p1z = g.z + side * 16.5;
        const vx = p1x - p0x, vz = p1z - p0z, len = Math.hypot(vx, vz), rot = Math.atan2(-vz, vx);
        G.cyl(p0x, 0, p0z + fz * 1.2, 2.7, 2.7, 7.4, [0.8, 0.8, 0.8], 10, DARK);
        G.box(p0x + vx * 0.5, 4.0, p0z + vz * 0.5, len, 2.9, 3.0, [0.84, 0.85, 0.86], rot, [0.4, 0.42, 0.45]);
        G.box(p0x + vx * 0.5, 5.0, p0z + vz * 0.5, len * 0.9, 0.9, 3.08, [0.2, 0.3, 0.42], rot, null);        // window band
        G.box(p1x, 3.7, p1z, 4.2, 3.4, 3.8, [0.7, 0.72, 0.74], rot, DARK);
        G.box(p0x + vx * 0.72, 0, p0z + vz * 0.72, 1.3, 4.0, 4.2, [0.3, 0.32, 0.35], rot);
        lights.add(p1x, 7.4, p1z, 1, 0.75, 0.2, 0.5, 1);
      }
      // apron floodlight masts along the terminal front
      for (const fx of [-0.45, -0.19, 0.065, 0.19, 0.45]) {
        const x = b.x + fx * b.w, z = zf + fz * 4;
        G.box(x, 0, z, 0.5, b.h - 2, 0.5, [0.5, 0.5, 0.5]);
        G.box(x, b.h - 2, z, 4, 0.7, 0.8, [0.25, 0.25, 0.25]);
        for (const q of [-1.3, 1.3]) lights.add(x + q, b.h - 2.2, z + fz * 0.5, 1, 0.93, 0.75, 1.5, 1);
      }
    } else if (style[b.kind]) continue;
    else if (b.kind === 'tower') {
      const r = Math.min(b.w, b.d) / 2, cabY = b.h * 0.8;
      G.box(b.x, -0.2, b.z, b.w - 1, 6.2, b.d - 1, WALL, 0, ROOF);
      W.winBox(b.x, 0.5, b.z, b.w - 0.9, 5, b.d - 0.9, [0.95, 0.95, 0.93], rnd, 4, 5);
      G.cyl(b.x, 6, b.z, r * 0.56, r * 0.5, cabY - 9, [0.82, 0.82, 0.8], 10, null);
      G.cyl(b.x, cabY - 3, b.z, r * 0.5, r * 1.02, 3, [0.7, 0.7, 0.7], 10, [0.5, 0.5, 0.5]);
      C.cyl(b.x, cabY, b.z, r * 0.98, r * 1.12, 4.6, ONE, 10, null, 0.25, 0.25);                // glass cab, wider at the top
      G.cyl(b.x, cabY + 4.6, b.z, r * 1.16, r * 0.9, 1.3, DARK, 10, [0.25, 0.25, 0.27]);
      G.cyl(b.x, cabY + 5.9, b.z, 0.9, 0.9, 1.2, [0.6, 0.6, 0.6], 6);
      G.cyl(b.x + 2.5, cabY + 5.9, b.z + 1.5, 0.12, 0.05, b.h - cabY - 5.9, [0.85, 0.2, 0.15], 4, null);
      G.cyl(b.x - 2.5, cabY + 5.9, b.z - 2, 0.1, 0.05, (b.h - cabY - 5.9) * 0.7, [0.8, 0.8, 0.8], 4, null);
      obstruction(b.x + 2.5, b.h + 0.3, b.z + 1.5);
      lights.add(b.x, cabY + 7.4, b.z, 1, 1, 0.95, 6, 1, 0, 0, 0, 2, 0);              // rotating beacon: white ...
      lights.add(b.x, cabY + 7.4, b.z, 0.15, 1, 0.3, 6, 1, 0, 0, 0, 2, Math.PI);      // ... and green
    } else if (b.kind === 'hangar') {
      const wallH = b.h * 0.62, N = 10, big = b.h > 20, col = big ? [0.72, 0.75, 0.78] : [0.8, 0.79, 0.74];
      metal.box(b.x, -0.2, b.z, b.w - 0.6, wallH + 0.2, b.d - 0.6, col, 0, null);
      const prof = (k) => [x1 + b.w * k / N, wallH + (b.h - wallH - 0.1) * Math.sin(Math.PI * k / N)];
      for (let k = 0; k < N; k++) {
        const [xa, ya] = prof(k), [xb, yb] = prof(k + 1);
        metal.quad([xa, ya, z2], [xb, yb, z2], [xb, yb, z1], [xa, ya, z1], k % 2 ? [0.5, 0.53, 0.56] : [0.46, 0.49, 0.52]);
        metal.quad([xb, wallH, z1], [xa, wallH, z1], [xa, ya, z1], [xb, yb, z1], col);
        metal.quad([xa, wallH, z2], [xb, wallH, z2], [xb, yb, z2], [xa, ya, z2], col);
      }
      const dw = b.w * 0.8, dh = wallH * 0.9, panels = big ? 8 : 4;                       // big sliding doors, airside
      for (let k = 0; k < panels; k++) {
        const xa = b.x - dw / 2 + dw * k / panels, xb = xa + dw / panels, c = k % 2 ? [0.33, 0.37, 0.43] : [0.28, 0.32, 0.38];
        zWall(metal, xa, xb, zf, fz, 0, dh, c);
        G.box(xa, 0, zf + fz * 0.045, 0.13, dh, 0.18, DARK);
        G.box((xa + xb) / 2, 0.1, zf + fz * 0.055, xb - xa, 0.25, 0.15, DARK);
        zWall(C, xa + 0.5, xb - 0.5, zf + fz * 0.065, fz, dh * 0.53, dh * 0.73, ONE, [0, 0, 0.625, 0.125]);
      }
      front(x1, x2, wallH - 1.6, wallH - 0.4, [0.1, 0.25, 0.5], 0.01);
      lights.add(b.x, wallH - 0.5, zf + fz * 0.6, 1, 0.93, 0.75, big ? 1.5 : 1.1, 1);
      if (big) { obstruction(x1 + 2, wallH + 0.8, z1 + 2); obstruction(x2 - 2, wallH + 0.8, z2 - 2); obstruction(b.x, b.h + 0.5, b.z); }
    } else if (b.kind === 'cargo') {
      const wallH = b.h * 0.8;
      G.box(b.x, -0.2, b.z, b.w - 0.6, wallH + 0.2, b.d - 0.6, [0.74, 0.72, 0.66], 0, null);
      G.gable(b.x, wallH, b.z, b.w, b.d, b.h - wallH - 0.1, [0.42, 0.44, 0.46], true, [0.74, 0.72, 0.66]);
      for (let k = 0; k < 10; k++) {                                                     // loading docks
        const xa = x1 + 10 + k * (b.w - 50) / 10;
        front(xa, xa + 6, 0.9, 5.2, [0.85, 0.85, 0.82]);
      }
      G.box(b.x - 20, 6, zf - fz * 1.6, b.w - 46, 0.4, 3, [0.3, 0.32, 0.36]);              // awning (inside the footprint)
      W.winBox(x2 - 18, 0.3, b.z, 34.8, wallH - 1, b.d - 0.4, [0.9, 0.9, 0.88], rnd, 3.5, 3.6);   // office end
      G.box(b.x, wallH - 3, zf - fz * 0.25, b.w * 0.5, 2.2, 0.3, [0.75, 0.15, 0.1]);
      lights.add(b.x - 30, wallH - 1, zf + fz * 0.6, 1, 0.93, 0.75, 1.3, 1); lights.add(b.x + 30, wallH - 1, zf + fz * 0.6, 1, 0.93, 0.75, 1.3, 1);
    } else if (b.kind === 'fire') {
      const wallH = b.h * 0.7;
      G.box(b.x, -0.2, b.z, b.w - 0.4, wallH + 0.2, b.d - 0.4, [0.8, 0.78, 0.72], 0, [0.35, 0.35, 0.36]);
      for (let k = 0; k < 4; k++) {
        const xa = x1 + 4 + k * 8.5;
        front(xa, xa + 7, 0, 5.4, [0.62, 0.06, 0.05]);
      }
      G.box(x2 - 5, wallH, b.z + 6, 6, b.h - wallH, 6, [0.7, 0.1, 0.08], 0, [0.3, 0.3, 0.3]);   // hose tower
      W.winBox(x2 - 7, 0.4, b.z, 13.8, wallH - 1, b.d - 0.2, [0.95, 0.93, 0.9], rnd, 3.4, 3);
      obstruction(x2 - 5, b.h + 0.4, b.z + 6);
    } else if (b.kind === 'fuel') {
      const r = Math.min(b.w, b.d) * 0.2;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const cx = b.x + sx * b.w * 0.24, cz = b.z + sz * b.d * 0.24;
        G.cyl(cx, 0, cz, r, r, b.h * 0.86, [0.88, 0.88, 0.86], 16, null);
        G.cyl(cx, b.h * 0.86, cz, r, 0.4, b.h * 0.13, [0.7, 0.72, 0.74], 16, [0.5, 0.5, 0.5]);
        G.cyl(cx, 3, cz, r + 0.03, r + 0.03, 1.2, [0.15, 0.35, 0.6], 16, null);
      }
      for (const [bx, bz, bw, bd] of [[b.x, z1 + 0.3, b.w, 0.6], [b.x, z2 - 0.3, b.w, 0.6], [x1 + 0.3, b.z, 0.6, b.d], [x2 - 0.3, b.z, 0.6, b.d]]) G.box(bx, 0, bz, bw, 1.2, bd, [0.6, 0.6, 0.58]);
      obstruction(b.x, b.h + 0.3, b.z);
    } else {   // flying club
      const wallH = b.h * 0.6;
      G.gable(b.x, wallH, b.z, b.w, b.d, b.h - wallH - 0.1, [0.38, 0.16, 0.1], true, [0.85, 0.83, 0.76]);
      W.winBox(b.x, -0.2, b.z, b.w - 0.8, wallH + 0.2, b.d - 0.8, [1, 0.98, 0.92], rnd, 3.2, wallH + 0.2);
      lights.add(b.x, wallH, zf + fz * 0.6, 1, 0.85, 0.6, 0.8, 1);
    }
  }

  yield;
  // ---- ground vehicles
  const tyres = (x, z, yaw, len, width, radius) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const point = (u, y, v) => [x + u*c + v*s, y, z - u*s + v*c];
    for (const axle of [-0.32, 0.32]) for (const side of [-1, 1]) {
      const rim = (k, r, inset) => {
        const a = k * Math.PI / 5;
        return point(axle * len + Math.sin(a) * radius * r * side, radius * (1 + Math.cos(a) * r), side * (width / 2 - inset));
      };
      for (let k = 0; k < 10; k++) {
        const a = rim(k, 1, 0), b = rim(k+1, 1, 0);
        G.quad(a, b, rim(k+1, 1, 0.23), rim(k, 1, 0.23), C_BLK);
        G.quad(b, a, rim(k, 0.5, 0), rim(k+1, 0.5, 0), C_BLK);
        G.tri(rim(k+1, 0.5, 0), rim(k, 0.5, 0), rim(k, 0, 0), STEEL);
      }
    }
  };
  const car = (x, z, rot, col, len = 4.4, wid = 1.8, h = 0.75, cab = 0.5, y = 0) => {
    if (z < park.z1 && !y) tyres(x, z, rot, len, wid + 0.06, 0.32);
    else G.box(x, y, z, len * 0.85, 0.31, wid * 0.84, C_BLK, rot, null);
    G.box(x, y + 0.28, z, len, h, wid, col, rot);
    if (cab) G.box(x - Math.cos(rot) * len * 0.06, y + 0.28 + h, z + Math.sin(rot) * len * 0.06, len * cab, 0.6, wid * 0.9, [0.12, 0.14, 0.18], rot, col);
  };
  const truck = (x, z, rot, cabCol, bodyCol, len = 9, tank = false) => {
    const c = Math.cos(rot), s = Math.sin(rot), at = (o) => [x + c * o, z - s * o];
    let [px, pz] = at(len / 2 - 1.1); G.box(px, 0.5, pz, 2.2, 2.2, 2.5, cabCol, rot);
    G.box(px, 1.63, pz, 2.23, 0.79, 2.54, [0.038, 0.079, 0.107], rot);
    tyres(x, z, rot, len, 2.54, 0.455);
    [px, pz] = at(-1.1);
    if (tank) { G.box(px, 0.9, pz, len - 2.4, 0.5, 2.4, [0.2, 0.2, 0.2], rot); G.box(px, 1.4, pz, len - 2.6, 1.9, 2.3, bodyCol, rot); }
    else G.box(px, 0.9, pz, len - 2.4, 2.6, 2.5, bodyCol, rot);
    G.box(x, 0.36, z, len - 0.6, 0.59, 2.0, C_BLK, rot, null);
  };
  const CAR_COLS = [[0.7, 0.7, 0.72], [0.1, 0.1, 0.12], [0.5, 0.06, 0.05], [0.08, 0.15, 0.4], [0.85, 0.85, 0.85], [0.3, 0.32, 0.34], [0.55, 0.5, 0.4]];
  for (const g of AP.gates) {    // service kit parked clear of the stand, between the gates
    const bx = g.x + 30, bz = g.z + side * 30;
    truck(bx, bz, Math.PI / 2, [0.9, 0.9, 0.9], [0.85, 0.85, 0.8], 7);                           // catering
    car(bx + 6, bz - side * 3, Math.PI / 2, [0.9, 0.75, 0.1], 3.2, 1.9, 0.9, 0.4);                // tug
    for (let k = 0; k < 4; k++) {
      const z = bz - side * (k * 3.4);
      G.box(bx + 12, 0, z, 1.4, 0.34, 2.6, C_BLK);
      G.box(bx + 12, 0.3, z, 1.6, 1.3, 3, k % 2 ? [0.5, 0.52, 0.55] : [0.3, 0.4, 0.55]);
    }
    G.box(bx - 6, 0, bz + side * 2, 1.8, 0.35, 5.8, C_BLK, 0.2);
    G.box(bx - 6, 0.3, bz + side * 2, 2, 1.0, 6.5, [0.85, 0.85, 0.85], 0.2);
  }
  const r1 = AP.stands.R1;
  if (r1 && r1.kind === 'jet') {
    truck(r1.x + 34, r1.z + 6, Math.PI / 2, [0.9, 0.9, 0.9], [0.8, 0.1, 0.08], 11, true);          // fuel truck
    truck(r1.x + 40, r1.z - 8, Math.PI / 2, [0.9, 0.9, 0.9], [0.8, 0.1, 0.08], 11, true);
    for (const o of [-42, -48]) {
      const x = r1.x + o, z = r1.z + 4;
      tyres(x, z, Math.PI / 2, 12, 2.68, 0.445);
      G.box(x, 0.35, z, 2.6, 2.9, 12, [0.76, 0.79, 0.82]);
      G.box(x, 1.6, z, 2.66, 1.05, 12.04, [0.025, 0.042, 0.067], 0, null);
      for (let i = -5; i <= 5; i++) G.box(x, 1.55, z+i, 2.69, 1.12, 0.075, DARK);
      G.box(x, 0.97, z, 2.64, 0.16, 12.02, [0.07,0.18,0.31]);
      G.box(x, 3.25, z, 1.6, 0.21, 4.0, STEEL);
    }
    car(r1.x - 36, r1.z - 14, Math.PI / 2, [0.9, 0.75, 0.1], 5.5, 2.4, 1.2, 0.35);                 // pushback tug
  }
  const fire = AP.buildings.find((b) => b.kind === 'fire');
  if (fire) for (const o of [-12, -3]) truck(fire.x + o, fire.z - side * (fire.d / 2 + 12), Math.PI / 2 * side, look.fire || [0.75, 0.85, 0.1], look.fire || [0.75, 0.85, 0.1], 10);
  const club = AP.buildings.find((b) => b.kind === 'club');
  if (club && !look.small) { truck(club.x + 45, club.z - side * 50, 0, [0.9, 0.9, 0.9], [0.1, 0.3, 0.7], 6, true); for (let k = 0; k < 5; k++) car(club.x - 14 + k * 3, club.z + side * 20, Math.PI / 2, CAR_COLS[k]); }
  // car park
  const rows = look.full ? 6 : 8;
  if (cars) for (let row = 0; row < rows; row++) {
    const z = park.z1 + 6 + Math.floor(row / 2) * 26 + (row % 2) * 5.4;
    for (let x = park.x1 + 6; x < park.x2 - 5; x += 2.9) if (rnd() < 0.62) car(x, z, Math.PI / 2 * (row % 2 ? 1 : -1), CAR_COLS[Math.floor(rnd() * CAR_COLS.length)], 4.2 + rnd() * 0.5);
    if (row % 2 === 0) M.line(park.x1 + 4, z + 2.7, park.x2 - 4, z + 2.7, 0.15, Y_MARK, C_WHT);
  }
  if (cars) for (let x = park.x1 + 30; x < park.x2; x += 84) for (const z of [park.z1 + 21, park.z1 + 47, park.z1 + 73]) {
    G.box(x, 0, z, 0.25, 9, 0.25, [0.4, 0.4, 0.4]);
    lights.add(x, 9.2, z, 1, 0.85, 0.6, 1.0, 1);
  }

  style.extras?.({ G, W, C, M, PA, PC, metal, rnd, lights, car, truck, colours: CAR_COLS, obstruction, Y: Y_MARK });
  yield;

  // ---- meshes
  const lam = (opt) => new THREE.MeshLambertMaterial(opt);
  const add = (geo, mat) => { if (!geo.p.length) return { material: mat }; const m = new THREE.Mesh(geo.build(), mat); scene.add(m); return m; };
  add(PA, lam({ map: tex.asphalt, vertexColors: true }));
  add(PC, lam({ map: tex.concrete }));
  add(M, lam({ vertexColors: true })).material.userData.paint = true;
  add(GL, lam({ map: tex.atlas.tex, alphaTest: 0.5 }));
  const signMat = new THREE.MeshBasicMaterial({ map: tex.atlas.tex });
  add(S, signMat);
  const glassMat = new THREE.MeshStandardMaterial({ map: tex.glass[0], emissiveMap: tex.glass[1], emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.115, metalness: 0.68 });
  add(C, glassMat);
  const siding = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xc1c6ca, metalness: 0.28, roughness: 0.58 });
  siding.userData.siding = true;
  add(metal, siding);
  // light pools under the apron masts, and the places where taxiways cut the edge of the runway
  const own = siteUniforms(shoulderZ), pools = own.uPools.value, ap0 = AP.aprons[0];
  if (term.w) { [-0.45, -0.19, 0.065, 0.19, 0.45].forEach((f, k) => pools[k].set(term.x + f * term.w, term.z - side * (term.d / 2 + 54), 67, 45)); if (r1) pools[5].set(r1.x - 1, r1.z + 7, 44, 34); }
  else if (ap0) { const m = AP.buildings.filter((b) => b.kind === 'hangar' || b.kind === 'club'); m.slice(0, 5).forEach((b, k) => pools[k].set(b.x, ap0.z2 - side * 6, 19, 17)); }
  scene.traverse((o) => { if (o.material) o.material.userData.site = own; });
  return { papi, signMat, glassMat, park, socks, own, gaps: connectors.map((c) => [c.x, c.w / 2 + FIL - 1]) };
}

// ---------------------------------------------------------------- sky
// three.js mixes fog in AFTER tone mapping, with the fog colour only sRGB-encoded. The custom shaders do the same so
// that sky, clouds and fogged terrain meet in exactly one colour at the horizon.
const DISPLAY_GLSL = /* glsl */`
vec3 toDisplay(vec3 c) {
  #if defined( TONE_MAPPING )
  c = toneMapping(c);
  #endif
  return linearToOutputTexel(vec4(c, 1.0)).rgb;
}
vec3 fogDisplay(vec3 c) { return linearToOutputTexel(vec4(c, 1.0)).rgb; }
`;

/** three's ACES filmic curve, so a scene colour can be turned into the fog colour that matches it on screen. */
function acesFilmic(c, exposure) {
  const k = exposure / 0.6, r0 = c.r * k, g0 = c.g * k, b0 = c.b * k;
  const fit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const r = fit(0.59719 * r0 + 0.35458 * g0 + 0.04823 * b0), g = fit(0.076 * r0 + 0.90834 * g0 + 0.01566 * b0), b = fit(0.0284 * r0 + 0.13383 * g0 + 0.83777 * b0);
  return c.setRGB(clamp(1.60475 * r - 0.53108 * g - 0.07367 * b, 0, 1), clamp(-0.10208 * r + 1.10813 * g - 0.00605 * b, 0, 1), clamp(-0.00327 * r - 0.07276 * g + 1.07602 * b, 0, 1));
}
// [sun elevation deg, zenith, horizon, horizon toward the sun] in linear RGB
const SKY_KEYS = [
  [-18, [0.0085, 0.0115, 0.0215], [0.027, 0.034, 0.050], [0.027, 0.034, 0.050]],       // full moon and airglow: dark blue, never the black of the ground
  [-10, [0.011, 0.0165, 0.036], [0.038, 0.044, 0.070], [0.075, 0.053, 0.060]],
  [-5, [0.02, 0.035, 0.10], [0.12, 0.11, 0.16], [0.45, 0.20, 0.10]],
  [0, [0.055, 0.096, 0.25], [0.72, 0.35, 0.32], [2.5, 0.62, 0.12]],
  [6, [0.055, 0.15, 0.36], [0.78, 0.54, 0.48], [2.0, 0.75, 0.24]],
  [20, [0.075, 0.19, 0.50], [0.40, 0.52, 0.70], [0.55, 0.62, 0.72]],
  [90, [0.036, 0.162, 0.43], [0.65, 0.79, 0.95], [0.89, 0.96, 1.05]],
];

function skyColors(el, zen, hor, horSun) {
  let k = 0;
  while (k < SKY_KEYS.length - 2 && el > SKY_KEYS[k + 1][0]) k++;
  const a = SKY_KEYS[k], b = SKY_KEYS[k + 1], t = clamp((el - a[0]) / (b[0] - a[0]), 0, 1);
  zen.setRGB(lerp(a[1][0], b[1][0], t), lerp(a[1][1], b[1][1], t), lerp(a[1][2], b[1][2], t));
  hor.setRGB(lerp(a[2][0], b[2][0], t), lerp(a[2][1], b[2][1], t), lerp(a[2][2], b[2][2], t));
  horSun.setRGB(lerp(a[3][0], b[3][0], t), lerp(a[3][1], b[3][1], t), lerp(a[3][2], b[3][2], t));
}

/** Unit vector to the sun for a local solar hour (latitude 38 N, late spring). */
function sunDirection(hour, out) {
  const H = (hour - 12) * 15 * DEG, lat = 38 * DEG, dec = 12 * DEG;
  const e = -Math.cos(dec) * Math.sin(H);
  const n = Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(H);
  const u = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
  return out.set(e, u, -n).normalize();
}

function buildSky(root, map, frameU) {       // frameU: { wFrame, wDy }
  const uniforms = {
    ...frameU,
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uHorizonSun: { value: new THREE.Color() },
    uFog: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color(1, 1, 1) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunI: { value: 1 }, uMoonI: { value: 0 }, uCirrus: { value: map }, uOff: { value: new THREE.Vector2() }, uWhite: { value: 0 }, uFlash: { value: 0 },
    uMerge: { value: 1 }, uGlowOn: { value: 0 }, uGlow: { value: Array.from({ length: TOWNS }, () => new THREE.Vector4(1, 0, 1, 0)) },     // glow over a town: direction x z, 1 / width, strength
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), new THREE.ShaderMaterial({
    uniforms, side: THREE.BackSide, depthTest: false, depthWrite: false, fog: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec3 uZenith, uHorizon, uHorizonSun, uFog, uSunCol, uSunDir, uMoonDir;
      uniform float uSunI, uMoonI, uWhite, uFlash, uMerge, uGlowOn;
      uniform vec4 uGlow[${TOWNS}];
      uniform sampler2D uCirrus;
      uniform vec2 uOff;
      varying vec3 vDir;
      ${FRAME_GLSL}
      ${DISPLAY_GLSL}
      void main() {
        vec3 d = normalize(vDir);
        float e = d.y;
        float az = max(dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5)), 0.0);
        float toSun = az * az * az;
        vec3 hor = mix(uHorizon, uHorizonSun, toSun);
        float height = max(0.0, cameraPosition.y + wDy);
        float elevation = max(0.0, e + 0.000004 * height);
        float column = exp(-height / 8300.0);
        float cs = clamp(dot(d, uSunDir), 0.0, 1.0);
        float rayleigh = 0.78 + 0.45 * cs * cs;
        float mie = 0.0029 / max(0.0002, 1.002 - cs);
        vec3 deep = uZenith * rayleigh * (0.28 + column * 0.83);
        vec3 col = mix(deep, hor, exp(-elevation * (9.0 + 5.0 * (1.0 - column))));
        float belt = exp(-abs(elevation - 0.085) * 19.0) * (1.0 - smoothstep(0.0,0.35,abs(uSunDir.y)));
        col += belt * vec3(0.25, 0.081, 0.025) * (0.45 + toSun);
        float f = exp(-elevation * 38.0);
        col += uSunCol * uSunI * (mie * (0.65 + column) + 0.24 * pow(cs, 9.0));
        float disc = 1.0 - smoothstep(0.0042, 0.0064, length(d - uSunDir));
        col += uSunCol * uSunI * (disc * 36.0 + 0.000028 / max(0.000014, 1.0 - cs));
        float cm = max(dot(d, uMoonDir), 0.0);
        col += vec3(0.75, 0.82, 1.0) * uMoonI * (pow(cm, 2200.0) * 0.16 + pow(cm, 260.0) * 0.05 + pow(cm, 14.0) * 0.012);
        vec3 off = (d - uMoonDir * cm) / 0.0072;             // the disc: a ball that the sun lights (phase), with dark plains
        float rr = dot(off, off);
        if (cm > 0.9 && rr < 1.2) {
          vec3 n = off - uMoonDir * sqrt(max(0.0, 1.0 - rr));
          vec2 face = vec2(dot(off, normalize(vec3(-uMoonDir.z, 0.0, uMoonDir.x))), off.y);
          float plains = smoothstep(0.42, 0.62, texture2D(uCirrus, face * 0.055 + 0.37).b + 0.35 * (texture2D(uCirrus, face * 0.2 + 0.1).g - 0.5));
          col += vec3(1.0, 0.96, 0.88) * uMoonI * (1.0 - smoothstep(0.86, 1.06, rr)) * smoothstep(-0.04, 0.16, dot(n, uSunDir)) * (1.7 - 0.95 * plains);
        }
        if (uGlowOn > 0.0) {                                 // light of the towns in the haze above them
          vec2 hd = normalize(d.xz + 1e-5);
          float glow = 0.0;
          for (int i = 0; i < ${TOWNS}; i++) glow += uGlow[i].w * exp(-(1.0 - dot(hd, uGlow[i].xy)) * uGlow[i].z);
          col += vec3(1.0, 0.70, 0.43) * uGlowOn * glow * (0.6 * exp(-elevation * 26.0) + 0.4 * exp(-elevation * 8.0));
        }
        vec2 uv = (toWorld(cameraPosition.xz + d.xz * (9200.0 - height) / max(0.02, e)) - uOff) / vec2(125000.0, 32000.0);
        vec3 veil = texture2D(uCirrus, uv).rgb;
        float wisps = smoothstep(0.56, 0.98, veil.r + (veil.g - 0.5) * 0.38) * smoothstep(0.025, 0.18, e);
        col += wisps * uSunCol * (0.063 + 0.10 * cs) * uSunI * smoothstep(0.0, 1500.0, 9200.0 - height);
        col += uFlash;
        vec3 fogC = fogDisplay(uFog);
        vec3 outC = mix(toDisplay(col), fogC, f * (1.0 - toSun * 0.8) * uMerge);
        outC += (fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(0.06711,0.00583)))) - 0.5) / 255.0;
        gl_FragColor = vec4(mix(outC, fogC, uWhite), 1.0);
      }`,
  }));
  dome.scale.setScalar(5000);
  dome.renderOrder = -1000;
  dome.frustumCulled = false;
  root.add(dome);

  // stars
  const N = 3400, rnd = rng(4242), pos = new Float32Array(N * 3), par = new Float32Array(N * 2);
  for (let k = 0; k < N; k++) {
    const y = rnd() * 1.05 - 0.05, a = rnd() * 6.2832, r = Math.sqrt(1 - Math.min(1, y * y));
    pos[k * 3] = r * Math.cos(a) * 4000; pos[k * 3 + 1] = y * 4000; pos[k * 3 + 2] = r * Math.sin(a) * 4000;
    const m = Math.pow(rnd(), 7);                  // few bright, many faint
    par[k * 2] = 1.5 + m * 1.7; par[k * 2 + 1] = 0.16 + m * 0.84;
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  sg.setAttribute('aPar', new THREE.BufferAttribute(par, 2));
  const starU = { ...frameU, uLevel: { value: 0 }, uDpr: { value: 1 } };
  const stars = new THREE.Points(sg, new THREE.ShaderMaterial({
    uniforms: starU, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: false, toneMapped: false,
    vertexShader: /* glsl */`
      attribute vec2 aPar; uniform float uLevel, uDpr; varying float vA; varying vec3 vTint;
      ${FRAME_GLSL}
      void main() {
        vec3 at = position; at.xz = turnL(at.xz);
        vTint = mix(vec3(1.0, 0.86, 0.72), vec3(0.80, 0.88, 1.0), fract(position.x * 0.77 + position.z * 0.31));
        gl_Position = projectionMatrix * viewMatrix * vec4(at + cameraPosition, 1.0);
        gl_PointSize = aPar.x * uDpr;
        vA = aPar.y * uLevel * smoothstep(0.0, 0.22, position.y / 4000.0);
      }`,
    fragmentShader: /* glsl */`
      varying float vA; varying vec3 vTint;
      void main() { float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vTint * vA * (1.0 - smoothstep(0.2, 1.0, d)), 1.0); }`,
  }));
  stars.renderOrder = -999;
  stars.frustumCulled = false;
  root.add(stars);
  return { dome, uniforms, stars, starU };
}

// ---------------------------------------------------------------- clouds
// A small HDR sky probe. The same horizon and direct-light colours drive the sky
// and material reflections. Reuse the filtered cube UV target across weather changes.
function skyProbe(renderer, scene, field) {
  const W = 256, H = 128, data = new Float32Array(W * H * 4);
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const prior = scene.environment, intensity = scene.environmentIntensity;
  scene.environmentIntensity = 0.64;
  const col = new THREE.Color();
  let target = null, lastHour = -1, lastCloud = -1, lastWet = -1;
  return {
    update(hour, cloud, wet, zen, horizon, warm, sun, tint, strength, shade) {
      if (Math.abs(lastHour - hour) < 0.08 && Math.abs(lastCloud - cloud) < 0.05 && wet === lastWet) return;
      lastHour = hour; lastCloud = cloud; lastWet = wet;
      for (let j = 0; j < H; j++) {
        const y = Math.sin(((j + 0.5) / H - 0.5) * Math.PI), h = Math.sqrt(1 - y * y);
        for (let i = 0; i < W; i++) {
          const a = ((i + 0.5) / W - 0.5) * Math.PI * 2, k = (j * W + i) * 4;
          const facing = Math.cos(a) * sun.x + Math.sin(a) * sun.z;
          const cs = Math.max(0, h * facing + y * sun.y);
          const glint = strength * (98 * Math.pow(cs, 3200) + 0.68 * Math.pow(cs, 14));
          col.copy(horizon).lerp(warm, Math.pow(Math.max(0, facing), 3)).lerp(zen, 1 - Math.exp(-Math.max(y, 0) * 6));
          col.r += tint.r * glint; col.g += tint.g * glint; col.b += tint.b * glint;
          col.lerp(shade, cloud);
          // Sample the same weather field as the dome. The lower hemisphere
          // reflects ground bounce instead of a second sky and solar highlight.
          if (y > 0) {
            const u = Math.floor(1024 * frac(0.11 * h * Math.cos(a) / y));
            const v = Math.floor(1024 * frac(0.11 * h * Math.sin(a) / y));
            const d = field.image.data[(v * 1024 + u) * 4] / 255;
            const cloudlet = sstep(0.65 - cloud * 0.18, 0.96, d) * (1 - cloud) * strength;
            col.r += tint.r * cloudlet; col.g += tint.g * cloudlet; col.b += tint.b * cloudlet;
          } else {
            const bounce = (0.045 + strength * 0.13 + 0.045 * cloud) * (1 - wet * 0.28);
            col.copy(horizon).lerp(shade,cloud).multiplyScalar(bounce + 0.36 * Math.exp(y * 32));
            col.b *= 0.78;
          }
          data[k] = col.r; data[k + 1] = col.g; data[k + 2] = col.b; data[k + 3] = 1;
        }
      }
      tex.needsUpdate = true;
      target = pmrem.fromEquirectangular(tex, target);
      scene.environment = target.texture;
    },
    dispose() {
      if (!target || scene.environment === target.texture) {
        scene.environment = prior; scene.environmentIntensity = intensity;
      }
      target?.dispose(); tex.dispose(); pmrem.dispose();
    },
  };
}

// Tileable cloud density. Warp the lattice and fold fine octaves into billows.
// Red carries the weather field and green the smaller convective features.
function makeWeatherMap() {
  const N = 1024, rnd = rng(829), pixels = new Uint8Array(N * N * 4);
  const sum = new Float32Array(N * N), detail = new Float32Array(N * N);
  for (const [cells, weight] of [[4, 0.13], [9, 0.25], [20, 0.24], [44, 0.16], [93, 0.1], [190, 0.065], [380, 0.04], [750, 0.025]]) {
    const n = valueNoise(N, cells, rnd);
    for (let i = 0; i < sum.length; i++) {
      sum[i] += weight * (cells < 44 ? n[i] - 0.5 : 0.44 - Math.abs(n[i] * 2 - 1));
      if (cells >= 44) detail[i] += (n[i] - 0.5) * weight;
    }
  }
  const wx = valueNoise(N, 14, rnd), wz = valueNoise(N, 15, rnd);
  for (let i = 0; i < sum.length; i++) {
    const x = (i % N) + Math.round((wx[i] - 0.5) * 30 + detail[i] * 32);
    const z = Math.floor(i / N) + Math.round((wz[i] - 0.5) * 26 + detail[(i + 391) % sum.length] * 32);
    const k = (z & (N - 1)) * N + (x & (N - 1));
    pixels[4 * i] = clamp(0.53 + sum[k] * 1.55, 0, 1) * 255;
    pixels[4 * i + 1] = clamp(0.5 + detail[k] * 3.4, 0, 1) * 255;
    pixels[4 * i + 2] = wx[i] * 255; pixels[4 * i + 3] = 255;
  }
  const tex = new THREE.DataTexture(pixels, N, N);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return tex;
}

// Distant vertical cross-sections restore the relief of cloud banks where
// looking along the horizontal layer would otherwise flatten every silhouette.
function cloudBanks(root, uniforms) {
  const count = 420, rnd = rng(2468), offsets = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    offsets[i * 4] = rnd() * 44000;
    offsets[i * 4 + 1] = rnd() * 44000;
    offsets[i * 4 + 2] = 0.55 + rnd() * 1.1;
    offsets[i * 4 + 3] = (i + 0.5) / count;
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1,0,0, 1,0,0, 1,1,0, -1,1,0], 3));
  geo.setIndex([0,1,2,0,2,3]);
  geo.setAttribute('bank', new THREE.InstancedBufferAttribute(offsets, 4));
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 bank;
      uniform vec2 uOff;
      uniform float uBase, uThick, uCover;
      ${FRAME_GLSL}
      varying vec2 uvBank;
      varying vec3 direction;
      varying float seed, fade;
      void main(){
        vec2 center = turnL(mod(bank.xy + uOff - toWorld(cameraPosition.xz) + 22000.0, 44000.0) - 22000.0);
        float range = length(center);
        vec2 axis = vec2(center.y, -center.x) / max(1.0, range);
        vec2 world = center + axis * position.x * bank.z * 1550.0;
        float height = uBase + uThick * (position.y * bank.z * (1.17 + 0.18 * sin(bank.w * 814.0)) - 0.1);
        direction = vec3(world.x, height - cameraPosition.y, world.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + direction,1.0);
        #include <logdepthbuf_vertex>
        fade = smoothstep(2400.0, 5400.0, range) * (1.0 - smoothstep(15500.0,21500.0, range));
        fade *= smoothstep(bank.w - 0.04, bank.w + 0.04, uCover * 1.4);
        seed = bank.w * 41.0;
        uvBank = position.xy;
      }`,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uField;
      uniform vec3 uSunDir, uLit, uShade, uFog;
      uniform float uFogD, uInside;
      varying vec2 uvBank;
      varying vec3 direction;
      varying float seed, fade;
      ${DISPLAY_GLSL}
      void main(){
        #include <logdepthbuf_fragment>
        vec2 p = uvBank;
        vec2 coord = p * vec2(0.10,0.046) + seed;
        vec3 mass = texture2D(uField, coord).rgb;
        vec3 grain = texture2D(uField, coord * 4.15).rgb;
        float detail = 0.29 * (grain.r - 0.5) + 0.094 * (grain.g - 0.5);
        float density = mass.r + detail + 0.11 * mass.g;
        float contour = density - 0.21 - p.y * 0.56 - p.x * p.x * 0.52;
        float base = smoothstep(0.05, 0.21, p.y + detail * 0.42);
        float alpha = base * smoothstep(-0.045,0.13,contour) * (1.0 - smoothstep(0.72,1.0,abs(p.x)));
        alpha *= 1.0 - smoothstep(0.77,1.0,p.y);
        vec3 ray = normalize(direction);
        float glint = pow(max(dot(ray, uSunDir),0.0),6.0);
        float light = smoothstep(0.13, 0.86, p.y - 0.43 * contour + 1.2 * detail + 0.27 * mass.g);
        light *= 0.76 + 0.38 * grain.r;
        vec3 col = mix(uShade, uLit, light) + uLit * glint * (1.0 - alpha);
        float air = exp(-length(direction) * uFogD * 0.68);
        alpha *= 1.0 - smoothstep(0.35, 0.72, -ray.y);
        gl_FragColor = vec4(mix(fogDisplay(uFog),toDisplay(col),air), alpha * fade * air * (1.0 - uInside));
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 2; root.add(mesh);
  return mesh;
}

// Intersect two horizontal faces of a moving weather volume. Sample front to back,
// with finite-depth extinction, ambient occlusion and a second tap toward the sun.
function buildClouds(root, map, towns, frameU) {
  const uniforms = {
    ...frameU,
    uField: { value: map }, uOff: { value: new THREE.Vector2() }, uStrike: { value: new THREE.Vector2() },
    uBase: { value: 1200 }, uThick: { value: 700 }, uCover: { value: 0 }, uStorm: { value: 0 }, uInside: { value: 0 },
    uLit: { value: new THREE.Color() }, uShade: { value: new THREE.Color() }, uFog: { value: new THREE.Color() },
    uFogD: { value: 0 }, uSunDir: { value: new THREE.Vector3() }, uFlash: { value: 0 },
    uTowns: { value: towns }, uGlowOn: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vW;
      void main() {
        vW = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uField;
      uniform vec3 uLit, uShade, uFog, uSunDir;
      uniform vec2 uOff, uStrike;
      uniform float uFogD, uCover, uStorm, uBase, uThick, uFlash, uInside, uGlowOn;
      uniform vec4 uTowns[${TOWNS}];
      varying vec3 vW;
      ${FRAME_GLSL}
      ${DISPLAY_GLSL}
      void main() {
        #include <logdepthbuf_fragment>
        vec2 sunSide = turnW(uSunDir.xz) * 0.013;
        vec3 ray = normalize(vW - cameraPosition);
        float below = step(0.0, ray.y);
        float reach = mix(cameraPosition.y - uBase, uBase + uThick - cameraPosition.y, below);
        float dist = length(vW - cameraPosition);
        float span = min(6300.0, max(0.0, reach / abs(ray.y) - dist));
        float deck = smoothstep(0.52, 0.95, uCover);
        float threshold = mix(0.84, 0.42, uCover);
        float glare = pow(max(dot(ray, uSunDir), 0.0), 7.0);
        float alpha = 0.0;
        vec3 sum = vec3(0.0);
        for (int i = 0; i < 5; ++i) {
          float f = (float(i) + 0.45) * 0.2;
          vec3 wp = vW + ray * (f * span);
          float h = clamp((wp.y - uBase) / uThick, 0.0, 1.0);
          vec2 at = toWorld(wp.xz), uv = (at - uOff) / 18600.0;
          vec3 n = texture2D(uField, uv + vec2(h * 0.009, -h * 0.006)).rgb;
          float fine = texture2D(uField, uv * 3.37 + h * 0.021).g - 0.5;
          float density = n.r + fine * 0.23;
          float core = density - threshold - 0.22 * h * h - max(0.0, 0.06 - h);
          float opacity = smoothstep(-0.055, 0.13, core) * 0.91;
          opacity = mix(opacity, 0.75, deck);
          float occlusion = texture2D(uField, uv + sunSide + vec2(h * 0.009, -h * 0.006)).r;
          float light = clamp(0.47 + 0.45 * h + 1.5 * (density - occlusion) - 1.45 * core + fine * 0.46, 0.0, 1.0);
          float topLight = smoothstep(0.17, 0.94, density + 1.26 * (density - occlusion) + fine * 0.27);
          light = mix(light, (1.0 - below) * topLight, deck);
          vec3 col = mix(uShade, uLit, light) * (1.0 + (n.g - 0.5) * 0.26);
          col *= 1.0 - deck * (1.0 - below) * (0.47 - 0.38 * light);
          col *= 1.0 + deck * below * (0.58 - density) * (1.4 + 0.85 * uStorm);
          col += uLit * glare * (1.0 - opacity) * 1.2;
          col += vec3(0.65, 0.77, 1.0) * uFlash * 3.0 * exp(-length(at - uStrike) / 1900.0);
          float weight = opacity * (1.0 - alpha);
          sum += weight * col; alpha += weight;
          if (deck > 0.99 && i == 2) break;
        }
        float air = exp(-uFogD * dist * 0.62);
        float edge = smoothstep(0.0, 0.028, abs(ray.y));
        vec3 radiance = sum / max(alpha, 0.001);
        if (uGlowOn > 0.0) {
          float glow = 0.0; vec2 above = toWorld(vW.xz);
          for (int i = 0; i < ${TOWNS}; i++) { vec2 o = above - uTowns[i].xy; float w = uTowns[i].z * 0.75 + (uBase + wDy) * mix(2.6, 1.7, below); glow += uTowns[i].w * exp(-dot(o, o) / (w * w)); }
          float lum = dot(radiance, vec3(0.33)) / max(0.004, dot(uShade, vec3(0.33)));
          radiance += vec3(1.0, 0.66, 0.38) * uGlowOn * glow * mix(0.014, 0.075, below) * clamp(lum, 0.5, 1.5);
        }
        float scatter = (1.0 - smoothstep(2600.0,8200.0,dist)) * smoothstep(0.02,0.16,abs(ray.y));
        alpha *= mix(0.65 * scatter, 1.0, max(deck, 1.0 - below));
        alpha *= 1.0 - smoothstep(47000.0, 59000.0, dist);
        vec3 col = mix(fogDisplay(uFog), toDisplay(radiance), air * edge);
        gl_FragColor = vec4(col, (1.0 - uInside) * alpha * mix(air * edge, 1.0, deck));
      }`,
  });
  const geo = new THREE.PlaneGeometry(120000, 120000);
  const banks = cloudBanks(root, uniforms);
  const red = (x, z) => map.image.data[((z & 1023) * 1024 + (x & 1023)) * 4] / 255;
  const up = new THREE.Mesh(geo, mat), down = new THREE.Mesh(geo, mat);
  for (const mesh of [up, down]) {
    mesh.rotation.x = -Math.PI / 2; mesh.frustumCulled = false; mesh.renderOrder = 2; root.add(mesh);
  }
  return {
    uniforms, banks,
    place(cam, base, top, cover) {
      banks.visible = cover > 0.0 && uniforms.uCover.value < 0.65;
      banks.geometry.instanceCount = Math.ceil(420 * Math.min(1, uniforms.uCover.value * 1.4 + 0.04));
      up.visible = cam.y < top && cover > 0;
      down.visible = cam.y > base && cover > 0;
      up.position.set(cam.x, Math.max(base, cam.y + 2), cam.z);
      down.position.set(cam.x, Math.min(top, cam.y - 2), cam.z);
    },
    /** cam: height in the active frame; X, Z: world. */
    inside(cam, X, Z, cover) {
      const h = (cam.y - uniforms.uBase.value) / uniforms.uThick.value;
      const u = ((X - uniforms.uOff.value.x) / 18600 + h * 0.009) * 1024 - 0.5;
      const v = ((Z - uniforms.uOff.value.y) / 18600 - h * 0.006) * 1024 - 0.5;
      const x = Math.floor(u), z = Math.floor(v);
      const d = lerp(lerp(red(x,z), red(x+1,z), frac(u)), lerp(red(x,z+1), red(x+1,z+1), frac(u)), frac(v));
      const threshold = lerp(0.84, 0.42, cover) + 0.22 * h * h;
      return sstep(threshold - 0.08, threshold + 0.12, d);
    },
  };
}

// ---------------------------------------------------------------- rain, lightning, windsock
function buildRain(root, frameU) {
  const N = 4500, S = 36, rnd = rng(11), pos = new Float32Array(N * 6), end = new Float32Array(N * 2);
  for (let k = 0; k < N; k++) {
    const x = rnd(), y = rnd(), z = rnd();
    pos.set([x, y, z, x, y, z], k * 6); end[k * 2 + 1] = 1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const uniforms = { ...frameU, uOff: { value: new THREE.Vector3() }, uStreak: { value: new THREE.Vector3(0, 0.3, 0) }, uSize: { value: S }, uAlpha: { value: 0 }, uCol: { value: new THREE.Color(0.7, 0.75, 0.8) } };
  const lines = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float aEnd; uniform vec3 uOff, uStreak; uniform float uSize, uAlpha; varying float vA;
      ${FRAME_GLSL}
      void main() {
        vec3 local = (fract(position + uOff) - 0.5) * uSize, at = local - uStreak * aEnd;
        at.xz = turnL(at.xz); vec3 wp = cameraPosition + at;
        vA = (1.0 - aEnd) * uAlpha * (1.0 - smoothstep(uSize * 0.3, uSize * 0.5, length(local)));
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uCol; varying float vA;
      void main() {
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(uCol, vA);
        #include <colorspace_fragment>
      }`,
  }));
  lines.frustumCulled = false;
  lines.renderOrder = 5;
  lines.visible = false;
  root.add(lines);
  return { lines, uniforms, N, S, acc: new THREE.Vector3() };
}

function buildBolt(root) {
  const SEG = 44, pos = new Float32Array(SEG * 4 * 3), idx = [];
  for (let k = 0; k < SEG; k++) idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 1, k * 4 + 3, k * 4 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xdfe6ff, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 4;
  root.add(mesh);
  const rnd = rng(555);
  return {
    mesh, rnd,
    /** New jagged bolt from (x, top, z) down to the ground. */
    strike(x, top, z, cam) {
      const w = Math.hypot(x - cam.x, z - cam.z) * 0.0022 + 1.5, ground = Math.max(terrainHeight(x, z), SEA_LEVEL);
      let px = x, py = top, pz = z, bx = 0, by = 0, bz = 0, branchAt = 8 + Math.floor(rnd() * 14), q = 0;
      const seg = (ax, ay, az, cx, cy, cz, ww) => {
        // ribbon across the view direction
        const vx = cx - ax, vz = cz - az, tx = cam.x - ax, tz = cam.z - az;
        let sx = -tz, sz = tx; const l = Math.hypot(sx, sz) || 1; sx = sx / l * ww; sz = sz / l * ww;
        let j = q++ * 12;
        pos[j++] = ax - sx; pos[j++] = ay; pos[j++] = az - sz;
        pos[j++] = ax + sx; pos[j++] = ay; pos[j++] = az + sz;
        pos[j++] = cx - sx; pos[j++] = cy; pos[j++] = cz - sz;
        pos[j++] = cx + sx; pos[j++] = cy; pos[j] = cz + sz;
        return vx + vz;
      };
      const mainN = 30, step = (top - ground) / mainN;
      for (let k = 0; k < mainN; k++) {
        const nx = px + (rnd() - 0.5) * step * 1.3, nz = pz + (rnd() - 0.5) * step * 1.3, ny = py - step;
        seg(px, py, pz, nx, ny, nz, w);
        if (k === branchAt) { bx = nx; by = ny; bz = nz; }
        px = nx; py = ny; pz = nz;
      }
      const dir = rnd() < 0.5 ? -1 : 1;
      for (let k = 0; k < SEG - mainN; k++) {
        const nx = bx + (rnd() * 0.9 + 0.1) * step * dir, nz = bz + (rnd() - 0.5) * step, ny = by - step * (0.3 + rnd() * 0.6);
        seg(bx, by, bz, nx, ny, nz, w * 0.5);
        bx = nx; by = ny; bz = nz;
      }
      g.attributes.position.needsUpdate = true;
    },
  };
}

const SOCK_BEND = [0.34, 0.26, 0.18, 0.13, 0.09];   // share of the droop taken by each joint

function buildWindsock(root, x, z, M) {
  const SC = 1.5, LEN = 0.72 * SC, group = new THREE.Group(), mastH = 7.5;
  group.position.set(x, 0, z);
  const grey = new THREE.MeshLambertMaterial({ color: 0x9a9a9a });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, mastH, 6), grey);
  mast.position.y = mastH / 2;
  group.add(mast);
  const swivel = new THREE.Group();
  swivel.position.y = mastH;
  group.add(swivel);
  const mats = [new THREE.MeshLambertMaterial({ color: 0xe8520a, side: THREE.DoubleSide }), new THREE.MeshLambertMaterial({ color: 0xf2f2f2, side: THREE.DoubleSide })];
  const segs = [];
  let parent = swivel;
  for (let k = 0; k < 5; k++) {
    const r0 = (0.45 - k * 0.045) * SC, r1 = (0.45 - (k + 1) * 0.045) * SC;
    const geo = new THREE.CylinderGeometry(r1, r0, LEN, 10, 1, true);
    geo.rotateZ(-Math.PI / 2); geo.translate(LEN / 2, 0, 0);      // axis along +X, starting at the joint
    const joint = new THREE.Group();
    joint.position.x = k === 0 ? 0.15 : LEN;
    joint.add(new THREE.Mesh(geo, mats[k % 2]));
    parent.add(joint);
    parent = joint;
    segs.push(joint);
  }
  root.add(group);
  // segmented circle on the ground
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    M.strip(arcPts(x, z, 9, a - 0.17, a + 0.17, 1), 0.9, 0.03, C_WHT);
  }
  return { swivel, segs };
}

// ---------------------------------------------------------------- the ground, the woods and the towns that follow the eye
/** Trees of a square get fewer with the distance. X, H, Z: the eye in the world. */
function thinTrees(trees, X, H, Z) {
  for (const m of trees) {
    const d = Math.hypot(X - m.userData.cx, Z - m.userData.cz, Math.max(0, H - (m.userData.y || 0)) * 2);
    m.count = Math.floor(m.userData.full * clamp(1.75 - d / 6800, 0, 1));
  }
}

/** Calls to world-worker.js. Each call gives a promise. */
function landWorker() {
  const w = new Worker(new URL('./world-worker.js', import.meta.url), { type: 'module' }), wait = new Map(); let n = 0;
  w.onmessage = ({ data: [id, r] }) => { const f = wait.get(id); wait.delete(id); f(r); };
  w.onerror = (e) => console.error('world-worker: ' + (e.message || 'cannot start'));
  return { busy: () => wait.size, call: (job, ...args) => new Promise((ok) => { wait.set(++n, ok); w.postMessage([n, job, args]); }), stop() { w.terminate(); wait.clear(); } };
}

/**
 * o.scn: scenery of Skyhaven (its trees and materials are used again). root: group with world axes.
 * Patches: the ground to 80 km round a centre on the grid of patchCentre(). Skyhaven has its own that stays; two others change places while the aircraft flies.
 * A patch is made in a worker, goes to the graphics card in small parts, and then takes over from the old one in 1.2 s, dot by dot.
 */
function makeGround(root, o) {
  const { weather: w, scn } = o, FADE = 1.2, geoWork = landWorker(), landWork = landWorker(), state = { changes: 0, jumps: 0, building: false, tiles: 0, towns: null, longest: 0 };
  let dead = false;
  // ---- patches
  const full = (P, X, Z) => { P.fill(X, Z, buildPatch(X, Z)).upload(1e3); P.data = null; };
  const [home, ...spare] = [0, 1, 2].map(() => new Patch(o.noise, o.finish));
  for (const P of [home, ...spare]) { P.group.visible = false; root.add(P.group); }
  full(home, 0, 0); home.lamps = lampTexture(o.homeLand.map); home.depth = depthTexture(depthMap(0));
  const blank = new Uint8Array(LAMP_N * LAMP_N * 2);
  for (const P of spare) { P.lamps = lampTexture(blank); P.depth = depthTexture(new Uint8Array(DEPTH_N * DEPTH_N)); }
  let now = home, old = null, fade = 1, next = null, job = 0;
  const maps = () => {
    const b = old || now; w.wLamps.value = now.lamps; w.wDepth.value = now.depth; w.wLampsB.value = b.lamps; w.wDepthB.value = b.depth; w.wMap.value.set(now.x, now.z, b.x, b.z);
  };
  const change = (P, slow) => {
    if (old) old.show(false);
    old = slow ? now : null; if (!slow && now !== P) now.show(false);
    now = P; now.show(true); fade = slow ? 0 : 1; state.changes++; next = null; maps();
  };
  const setData = (t, data) => { t.image.data = data; t.needsUpdate = true; };
  home.show(true); maps();
  const request = (X, Z) => {
    const id = ++job; state.building = true;
    if (!X && !Z) { next = { P: home, ready: true, id }; return Promise.resolve(); }
    const P = spare.find((q) => q !== now && q !== old);
    if (!P) { job--; return null; }                 // both are in use for one more second
    next = { P, X, Z, id, step: 0 };
    return Promise.all([geoWork.call('patch', X, Z), landReady.then(() => landWork.call('lamps', X, Z))]).then(([g, l]) => { if (!dead && next?.id === id) { next.lamps = l; next.depth = g.depth; P.fill(X, Z, g.tiles); next.has = true; } });
  };
  /** One small part of the upload per frame. */
  const advance = (all) => {
    if (!next) return;
    if (next.has && !next.ready) {
      const { P } = next;
      if (P.upload(all ? 1e3 : 6)) {
        if (next.step++ === 0) { setData(P.depth, next.depth); o.renderer.initTexture(P.depth); if (!all) return; }
        setData(P.lamps, next.lamps); o.renderer.initTexture(P.lamps); next.ready = true; if (!all) return;
      }
    }
    if (next.ready && (!old || all)) { change(next.P, !all); state.building = false; }
  };

  // ---- lamps of the whole world
  const lampRoot = new THREE.Group(); root.add(lampRoot); lampRoot.visible = false;
  lampRoot.add(lampPoints({ p: o.homeLand.p, c: o.homeLand.c, t: o.homeLand.to, m: o.homeLand.m }, o.landMat));
  let chunks = [];
  const solid = (a, mat, cast) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(a.n, 3)); g.setAttribute('color', new THREE.BufferAttribute(a.c, 3)); g.setAttribute('uv', new THREE.BufferAttribute(a.u, 2)); g.setIndex(new THREE.BufferAttribute(a.i, 1));
    const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; return m;
  };
  const landReady = landWork.call('land').then((r) => {
    if (dead) return;
    chunks = r.chunks; state.towns = r.towns;
    const b = new THREE.Group(); b.name = 'Sarn bridge'; b.add(solid(r.bridge.g, o.solidMat, true), solid(r.bridge.r, o.roadMat, false)); root.add(b);
  });

  // ---- squares of day scenery
  const tiles = new Map(), IN = 16200, OUT = 19500, isHome = (i, j) => i >= -2 && i < 2 && j >= -2 && j < 2;
  let ready = [];
  const place = (t) => {
    const { data: d, i, j } = t, g = new THREE.Group(); t.data = null; g.position.set((i + 0.5) * TILE, 0, (j + 0.5) * TILE);
    for (const [k, mat, cast] of [['G', o.solidMat, true], ['W', o.winMat, true], ['R', o.roadMat, false]]) if (d[k].p.length) g.add(solid(d[k], mat, cast));
    t.trees = [];
    d.trees.forEach((b, k) => {
      if (!b.n) return;
      const m = new THREE.InstancedMesh(scn.geos[k], scn.treeMat, 0); m.instanceMatrix = new THREE.InstancedBufferAttribute(b.m, 16); m.instanceColor = new THREE.InstancedBufferAttribute(b.c, 3); m.count = b.n;
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, d.y, 0), TILE * 0.72 + 300); m.castShadow = m.receiveShadow = true;
      Object.assign(m.userData, { full: b.n, cx: g.position.x, cz: g.position.z, y: d.y }); g.add(m); t.trees.push(m);
    });
    t.group = g; root.add(g); state.tiles++;
  };
  const drop = (t) => { if (!t.group) return; root.remove(t.group); state.tiles--; t.group.traverse((m) => { if (m.isInstancedMesh) m.dispose(); else m.geometry?.dispose(); }); };
  const wanted = (X, Z) => {
    const out = [];
    for (let i = Math.floor((X - IN) / TILE); i <= (X + IN) / TILE; i++) for (let j = Math.floor((Z - IN) / TILE); j <= (Z + IN) / TILE; j++) {
      const d = Math.hypot((i + 0.5) * TILE - X, (j + 0.5) * TILE - Z); if (d < IN && !isHome(i, j)) out.push([d, i, j]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  };
  const ask = (i, j) => { const k = i + ',' + j; if (tiles.has(k)) return null; const t = { i, j }; tiles.set(k, t); return landReady.then(() => landWork.call('tile', i, j)).then((d) => { if (!dead && tiles.get(k) === t) { t.data = d; ready.push(t); } }); };

  return {
    state,
    update(dt, X, Z, H) {
      const t0 = performance.now(), far = Math.max(Math.abs(X - now.x), Math.abs(Z - now.z)), [cx, cz] = patchCentre(X, Z);
      if (far > 5200 && (cx !== now.x || cz !== now.z) && !(next && (next.P === home ? !cx && !cz : next.X === cx && next.Z === cz))) {
        if (far > 24000) {                           // a jump: the ground must be there in this picture
          state.jumps++;
          if (!cx && !cz) { next = null; job++; change(home, false); }
          else { const P = spare.find((q) => q !== now) || spare[0]; next = null; job++; full(P, cx, cz); setData(P.lamps, blank); setData(P.depth, depthMap(cx)); change(P, false); landReady.then(() => landWork.call('lamps', cx, cz)).then((l) => { if (!dead && P.x === cx && P.z === cz) setData(P.lamps, l); }); }
          state.building = false;
        } else if (!next || !next.has) request(cx, cz);
      }
      advance(false);
      if (fade < 1) { fade = Math.min(1, fade + dt / FADE); now.mat.userData.own.uFade.value = Math.max(0.001, fade); if (old) old.mat.userData.own.uFade.value = -Math.max(0.001, fade); if (fade === 1) { old?.show(false); old = null; maps(); } }
      else { now.mat.userData.own.uFade.value = 1; }
      w.wMix.value = fade;
      if (chunks.length) for (const c of chunks.splice(0, 6)) lampRoot.add(lampPoints(c, o.landMat));
      if (ready.length) { const t = ready.shift(); if (tiles.get(t.i + ',' + t.j) === t) place(t); }
      else if (landWork.busy() < 2) { const n = wanted(X, Z).find(([, i, j]) => !tiles.has(i + ',' + j)); if (n) ask(n[1], n[2]); }
      for (const [k, t] of tiles) { if (Math.hypot((t.i + 0.5) * TILE - X, (t.j + 0.5) * TILE - Z) > OUT) { drop(t); tiles.delete(k); } else if (t.trees) thinTrees(t.trees, X, H, Z); }
      state.longest = Math.max(state.longest, performance.now() - t0);
    },
    async prepare(X, Z) {
      const [cx, cz] = patchCentre(X, Z);
      if (cx !== now.x || cz !== now.z) { if (old) { old.show(false); old = null; fade = 1; } next = null; await request(cx, cz); advance(true); now.mat.userData.own.uFade.value = w.wMix.value = 1; }
      await Promise.all(wanted(X, Z).map(([, i, j]) => ask(i, j))); if (dead) return;
      for (const t of ready) if (tiles.get(t.i + ',' + t.j) === t) place(t); ready = [];
      for (const c of chunks.splice(0)) lampRoot.add(lampPoints(c, o.landMat));
      state.building = false;
    },
    lamps(on) { lampRoot.visible = on; },
    dispose() { dead = true; geoWork.stop(); landWork.stop(); for (const P of [home, ...spare]) { P.lamps.dispose(); P.depth.dispose(); P.mat.dispose(); } },
  };
}

// ---------------------------------------------------------------- world
/**
 * Build the whole world into `scene`.
 * Returns { update(dt, camera, env), sunDir, isNight, dispose() }.
 */
/** opts.real: the ground comes from 3D tiles. Build only sky, weather, light and the runway with its lamps (from AIRPORT). */
export function createWorld(scene, renderer, opts = {}) {
  const real = !!opts.real, HOME = SITES.VSKH.frame;
  const root = new THREE.Group();
  root.name = 'world';
  scene.add(root);
  const aniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  const noise = makeNoiseTexture();
  const tex = {
    noise, aniso, asphalt: makeAsphaltTexture(aniso, 82, false), concrete: makeAsphaltTexture(aniso, 138, true),
    windows: makeWindowTextures(aniso), glass: makeGlassTextures(aniso), road: makeRoadTexture(aniso),
  };

  // ---- lights (the world owns every light in the scene). Two lamps for the aprons: they stand at the airport that the eye is near
  const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x5a5448, 1.5);
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  const moon = new THREE.DirectionalLight(0x8fa8ff, 0);
  const apronLamps = (real ? AIRPORT : HOME_DEF).aprons.map((a) => { const l = new THREE.PointLight(0xffe0b0, 0, 900, 1); l.position.set((a.x1 + a.x2) / 2, 38, (a.z1 + a.z2) / 2); return l; });
  root.add(hemi, sun, moon, ...apronLamps);
  scene.fog = new THREE.FogExp2(0x9fb4c8, 0.00007);

  // ---- shared state of the shaders
  const field = makeWeatherMap(), v4 = (...a) => ({ value: new THREE.Vector4(...a) });
  const frameU = { wFrame: v4(0, 0, 1, 0), wDy: { value: 0 } };
  const weather = {
    ...frameU,
    wNoise: { value: noise }, wRand: { value: randTexture() }, wCloud: { value: field }, wSun: { value: new THREE.Vector3() },
    wLight: { value: new THREE.Color() }, wGround: { value: new THREE.Color() }, wFog: { value: new THREE.Color() }, wZen: { value: new THREE.Color() },
    wDrift: { value: new THREE.Vector2() }, wCover: { value: 0 }, wWet: { value: 0 },
    wDusk: { value: 0 }, wBase: { value: 0 }, wDensity: { value: 0 },
    wMoon: { value: 0 }, wKey: { value: 1 }, wLampLv: { value: 0 },     // night: 0..1 deep night, cloud shadow strength, street lights on
    wLamps: { value: null }, wLampsB: { value: null }, wDepth: { value: null }, wDepthB: { value: null }, wMap: v4(0, 0, 0, 0), wMix: { value: 1 },     // light on the ground and depth of the sea round the patch (and round the patch before it)
    wSiteAt: v4(0, 0, 1, 0), wSiteLit: v4(...LOOK.VSKH.lit),
    wTowns: { value: Array.from({ length: TOWNS }, () => new THREE.Vector4(0, 0, 1, 0)) },
  };
  // Everything that stands in the world and not at one airport. Its axes are the world axes; the group turns and moves when another airport becomes the active one.
  const landRoot = new THREE.Group(); root.add(landRoot);
  const water = buildWater(makeWaterNormals(), weather);
  water.visible = !real;
  root.add(water);

  // ---- materials that all airports share
  const winMat = new THREE.MeshLambertMaterial({ map: tex.windows[0], emissiveMap: tex.windows[1], emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true });
  // Skyhaven shows 16 small windows for each 3.5 m of wall by day. All other houses have one: the same as their lit windows at night.
  const oneDay = tex.windows[0].clone(); oneDay.repeat.set(1 / 16, 1 / 16); const winMat2 = winMat.clone(); winMat2.map = oneDay;
  const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xc3c6c9 }), paintMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const lightMat = makeLightMaterial(), landMat = makeLandMaterial(), landU = landMat.uniforms;
  const scans = loadSurfaceMaps(aniso);
  const finish = (group) => finishSurfaces(group, tex, weather, scans.uniforms);

  // ---- the airports
  const sites = {};
  /** Prepares one airport. Nothing is built before step() runs: about 1 ms to 20 ms for each part. */
  function addSite(id, def, frame) {
    const info = siteInfo(id, def), group = new THREE.Group(), lamps = new LightSet(), G = new Geo(), W = new Geo();
    group.name = 'site ' + id; group.visible = false; root.add(group);
    const st = sites[id] = { id, def, info, frame, group, look: info.look, done: false, scn: null, land: null, home: id === 'VSKH' || real, cam: new THREE.Vector3(), d: 1e9 };
    st.gen = (function* () {
      const labels = [[info.name, 'red']];
      for (const t of def.taxiways) if (!labels.some((l) => l[0] === t.name)) labels.push([t.name, 'loc'], [t.name + ' \u2192', 'dir'], ['\u2190 ' + t.name, 'dir']);
      for (const n of Object.keys(def.stands)) labels.push([n, 'ground']);
      for (const g of def.gates) labels.push([g.name, 'ground']);
      const own = { ...tex, atlas: makeLabelAtlas(aniso, labels.slice(0, 32)) };
      if (id === 'VSKH' && !real) { st.land = new LandLights(true); st.scn = buildScenery(group, own, st.land); growLand(st.land); }     // the land near Skyhaven belongs to it
      yield;
      const apt = st.apt = yield* buildAirport(info, group, own, lamps, st.scn?.G || G, st.scn?.W || W);
      yield;
      const paint = new Geo();
      st.socks = apt.socks.map(([x, z]) => buildWindsock(group, x, z, paint));
      group.add(new THREE.Mesh(paint.build(), paintMat));
      st.structures = new THREE.Mesh((st.scn?.G || G).build(), solidMat); group.add(st.structures);
      yield;
      if ((st.scn?.W || W).p.length) group.add(new THREE.Mesh((st.scn?.W || W).build(), st.home ? winMat : winMat2));
      group.add(lamps.build(lightMat));
      const papi = new LightSet();
      for (const u of apt.papi) papi.add(u.x, u.y, u.z, 1, 1, 1, 5, 3, u.dx, 0.1, u.dz);
      group.add(st.papi = papi.build(papiMat)); st.papi.geometry.attributes.aCol.setUsage(THREE.DynamicDrawUsage);
      group.traverse((o) => {
        if (!o.isMesh || o.material.isShaderMaterial) return;
        o.receiveShadow = true;
        o.castShadow = o.isInstancedMesh || o === st.structures || o.material === apt.glassMat || o.material === winMat || o.material === winMat2
          || !!o.material.userData.siding || o.material === apt.signMat || o.geometry.type === 'CylinderGeometry';
      });
      finish(group);
      st.flat = group.children.filter((o) => o !== st.structures && o.material !== apt.glassMat && !o.material?.userData.siding && !o.material?.uniforms?.uLv);     // not in the mirror of the wet pavement
      if (!real) opts.park?.(id, def, info.look, group);        // parked aircraft (main.js has the models)
      st.done = true;
    })();
    return st;
  }
  const papiMat = lightMat.clone();
  papiMat.uniforms.uOver.value = 1;
  /** Works on an airport for `ms` milliseconds. No limit: finishes it. */
  function buildSite(st, ms = Infinity) { const t = performance.now(); while (!st.done && !st.gen.next().done && performance.now() - t < ms); }
  const first = addSite(real ? AIRPORT.icao : 'VSKH', real ? AIRPORT : HOME_DEF, HOME);
  buildSite(first); first.group.visible = true;
  if (!real) for (const s of Object.values(SITES)) if (s.def) addSite(s.id, s.def, s.frame);
  const homeLand = first.land || new LandLights(false);

  // ---- the ground, the towns and the woods that follow the eye
  const ground = real ? null : makeGround(landRoot, { noise, weather, landMat, solidMat, winMat: winMat2, roadMat: first.scn.roadMat, scn: first.scn, finish, renderer, homeLand });
  const townAll = homeLand.towns.concat({ x: 0, z: 330, r: 900, s: real ? 0 : 0.42 });      // the airport also lights the haze and the cloud base
  if (!real) for (const s of Object.values(SITES)) if (s.def) townAll.push({ x: s.frame.x, z: s.frame.z, r: s.id === 'VSVH' ? 900 : 300, s: s.id === 'VSVH' ? 0.42 : 0.04, far: true });
  const townK = real ? 0 : 1, glow = Array.from({ length: TOWNS }, () => ({ t: null, a: 0 }));      // the ten towns that light the sky at this place

  const probe = skyProbe(renderer, scene, field);
  const sky = buildSky(root, field, frameU);
  const clouds = buildClouds(root, field, weather.wTowns.value, frameU);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  root.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.00016;
  sun.shadow.normalBias = 0.055;
  const extent = 96, texel = extent * 2 / sun.shadow.mapSize.x;
  Object.assign(sun.shadow.camera, { left: -extent, right: extent, bottom: -extent, top: extent, near: 1, far: 600 });
  sun.shadow.camera.updateProjectionMatrix();
  const right = new THREE.Vector3(), up = new THREE.Vector3();
  const rain = buildRain(root, frameU);
  const bolt = buildBolt(root);
  const verge = buildVerge(root);
  finish(root);
  let here = first;                              // the airport that the eye is nearest to
  const mirror = wetReflection(renderer, scene, () => {
    const l = root.children.filter((o) => !o.isLight && !Object.values(sites).some((q) => q.group === o));
    for (const q of Object.values(sites)) if (q === here) l.push(...q.flat); else l.push(q.group);
    return l;
  }, scans.uniforms);

  // ---- per-frame state (no allocations in update)
  const sunDir = new THREE.Vector3(0, 1, 0), moonDir = new THREE.Vector3();
  const cZen = new THREE.Color(), cHor = new THREE.Color(), cHorSun = new THREE.Color(), cFog = new THREE.Color(), cTmp = new THREE.Color();
  const MOON = new THREE.Color(0.74, 0.84, 1), cAir = new THREE.Color();
  const cLit = new THREE.Color(), cShade = new THREE.Color(), cSun = new THREE.Color();
  const keyWorld = new THREE.Vector3(), size = new THREE.Vector2(), prevCam = new THREE.Vector3(), camVel = new THREE.Vector3(), fwd = new THREE.Vector3();
  let lastX = 0, lastZ = 0, havePrev = false, frames = 0, active = null, sockYaw = 0, sockS = 0;
  let nextStrike = 0, flashT = 9, flashAmp = 0, lastTime = 0;

  /** Another airport became the active frame (or the first update): move everything that is fixed to the world. It stays where it is, only the numbers change. */
  function setFrame(a, b = a) {
    active = b || HOME;
    frameU.wFrame.value.set(active.x, active.z, active.c, active.s); frameU.wDy.value = active.dy;
    const put = (g, f) => { const p = placeOf(active, f); g.position.set(p.x, p.y, p.z); g.rotation.y = p.ry; g.updateMatrixWorld(true); };
    put(landRoot, HOME); put(clouds.banks, HOME);              // the cloud banks: only for their place in the draw order
    water.rotation.z = landRoot.rotation.y;                    // the far corners of the sea are seen from 10,000 ft
    for (const st of Object.values(sites)) { put(st.group, st.frame); const p = st.group.rotation.y; st.apt?.own.uTurn.value.set(Math.cos(p), -Math.sin(p)); st.turn = p; }
    scene.environmentRotation.y = active.off * DEG; placed = null;
  }

  // The parts that exist once and serve the nearest airport: apron lamps, area with colour at night, grass along the runway.
  let placed = null;
  function placeNear() {
    placed = here;
    const { def, look, info, apt, group } = here, l = look.lit, S = verge.material.userData.strip;
    apronLamps.forEach((lamp, k) => { const a = def.aprons[k], p = new THREE.Vector3(); lamp.userData.on = a ? (look.small ? 0.1 : 1) : 0; if (a) p.set((a.x1 + a.x2) / 2, 38, (a.z1 + a.z2) / 2); lamp.userData.at = group.localToWorld(p); });
    const [cx, cz] = [l[0], l[1]]; weather.wSiteLit.value.set(cx, cz, l[2], l[3]);
    weather.wSiteAt.value.set(group.position.x, group.position.z, Math.cos(group.rotation.y), Math.sin(group.rotation.y));
    S.uEdge.value = info.across / 2; S.uEnds.value.set(info.RW.x1 - 40, info.RW.x2 + 40);
    S.uGaps.value.forEach((g, k) => { const q = apt.gaps[k]; g.set(q ? q[0] : 1e6, q ? q[1] : 0); });
  }

  const world = {
    sunDir,
    /** Give extra ground meshes the same light, wet and fog finish as the game's own pavements. */
    finish(group) { group.traverse((o) => { if (o.isMesh) o.receiveShadow = true; }); finish(group); },
    tex, lightMat, sites,
    weather,          // shared light / fog / cloud uniforms, for the 3D tile shader
    setFrame,
    /** For the start of a flight or a jump: builds everything at a world point now. Then nothing appears late. ids: airports of the flight. */
    async prepare(X, Z, ids = []) {
      for (const id of ids) if (sites[id]) { buildSite(sites[id]); active && setFrame(active); }
      await ground?.prepare(X, Z);
    },
    /** For checks: what the ground does now. */
    get ground() { return ground?.state; },
    isNight: false,
    group: root,

    update(dt, camera, env) {
      const hour = env.hour ?? 12, vis = Math.max(30, env.visibility ?? 30000);
      const cover = clamp(env.cloudCover ?? 0, 0, 1), base = env.cloudBase ?? 1200, top = Math.max(base + 60, env.cloudTop ?? base + 700);
      const rainAmt = clamp(env.rain ?? 0, 0, 1), windKt = Math.max(0, env.windKt ?? 0), windDir = (env.windDir ?? 0) * DEG;
      const time = env.time ?? (lastTime + dt);
      if (time < lastTime) { nextStrike = 0; flashT = 9; havePrev = false; }
      lastTime = time;
      const cam = camera.position, thick = top - base;
      frames++;
      if (active !== (real ? HOME : activeFrame)) setFrame(real ? HOME : activeFrame);
      const [X, Z] = toWorld(active, cam.x, cam.z), H = cam.y + active.dy, turn = active.off * DEG;       // the eye in the world
      uPull.value = real ? 0 : sstep(14000, 24000, Math.hypot(X, Z));
      if (!real) {
        ground.update(dt, X, Z, H, camera);
        // Airports: build them long before they are near, show them inside 60 km, and find the nearest one.
        here = null;
        for (const st of Object.values(sites)) {
          st.d = Math.hypot(X - st.frame.x, Z - st.frame.z);
          if (!st.done && st.d < 58000 && frames > 90) { buildSite(st, st.d < 14000 ? Infinity : 3); setFrame(active); }
          st.group.visible = st.done && st.d < 60000;
          const near = st.d < 36000;                 // farther out only the lamps can be seen: do not draw the rest
          if (st.done && st.near !== near) { st.near = near; st.group.traverse((o) => { if (o.isMesh) o.layers.set(near ? 0 : 31); }); }
          if (st.group.visible && (!here || st.d < here.d)) here = st;
          if (st.group.visible) { const [x, z] = toLocal(st.frame, X, Z); st.cam.set(x, H - st.frame.dy, z); }
        }
      } else here.cam.copy(cam);
      if (here && placed !== here) placeNear();

      // ---- sun, moon, sky colours
      sunDirection(hour, sunDir);
      if (real && env.worldTurn) sunDir.applyAxisAngle(up.set(0, 1, 0), env.worldTurn);   // real airport: +X is the runway, not east
      const el = Math.asin(clamp(sunDir.y, -1, 1)) / DEG;
      world.isNight = el < -4;
      const day = sstep(-9, 5, el), night = sstep(7, -5, el);
      moonDir.set(-sunDir.x * 0.6 + 0.25, Math.abs(sunDir.y) * 0.6 + 0.3, -sunDir.z * 0.6 + 0.35).normalize();
      keyWorld.copy(el > -5 ? sunDir : moonDir);
      if (turn) { up.set(0, 1, 0); sunDir.applyAxisAngle(up, turn); moonDir.applyAxisAngle(up, turn); }       // from world axes to the active frame
      skyColors(el, cZen, cHor, cHorSun);
      // Night: the shadow-casting light becomes the moon when the sun is well below the horizon. `deep` fades all of it in.
      const deep = sstep(-5, -11, el), keyDir = el > -5 ? sunDir : moonDir;

      // ---- lightning
      let flash = 0;
      if (env.lightning) {
        if (nextStrike === 0) nextStrike = time + 1.5 + bolt.rnd() * 4;
        if (time >= nextStrike) {
          nextStrike = time + 3 + bolt.rnd() * 10;
          const dist = 1500 + bolt.rnd() * bolt.rnd() * 13000;
          camera.getWorldDirection(fwd);
          const a = Math.atan2(fwd.z, fwd.x) + (bolt.rnd() < 0.65 ? (bolt.rnd() - 0.5) * 1.6 : bolt.rnd() * 6.283);
          const bx = cam.x + Math.cos(a) * dist, bz = cam.z + Math.sin(a) * dist;
          clouds.uniforms.uStrike.value.set(...toWorld(active, bx, bz));
          flashT = 0; flashAmp = clamp(1.25 - dist / 14000, 0.3, 1);
          bolt.mesh.userData.show = bolt.rnd() < 0.65;
          if (bolt.mesh.userData.show) bolt.strike(bx, Math.max(base, 400), bz, cam);
          env.onThunder?.(dist);
        }
      } else { nextStrike = 0; flashT = 9; }
      if (flashT < 1) {
        flashT += dt;
        const t = flashT;
        flash = flashAmp * (t < 0.06 ? 1 : t < 0.11 ? 0.15 : t < 0.17 ? 0.85 : t < 0.24 ? 0.1 : t < 0.3 ? 0.5 : Math.max(0, 0.3 - (t - 0.3) * 1.2));
        bolt.mesh.visible = !!bolt.mesh.userData.show && t < 0.2;
      } else bolt.mesh.visible = false;

      // ---- cloud layer state seen from the camera
      const cov = sstep(0.4, 0.95, cover);
      const below = 1 - sstep(base, base + thick * 0.5, cam.y);
      const shade = cov * (1 - sstep(base + thick * 0.4, top, cam.y));      // sun blocked for whoever is under the deck
      const rainDark = 1 - 0.4 * rainAmt;
      const cu = clouds.uniforms;
      const drift = windKt * 0.5144 * dt;
      cu.uOff.value.x -= Math.sin(windDir + turn) * drift; cu.uOff.value.y += Math.cos(windDir + turn) * drift;
      cu.uBase.value = base; cu.uThick.value = thick; cu.uCover.value = cover;
      cu.uStorm.value = rainAmt; cu.uFlash.value = flash;
      let inCloud = 0;
      if (cover > 0.01 && cam.y > base - 60 && cam.y < top + 60) {
        const vert = sstep(base - 30, base + 50, cam.y) * sstep(top + 30, top - 60, cam.y);
        inCloud = vert * Math.max(clouds.inside(cam, X, Z, cover), sstep(0.5, 0.8, cover));
      }

      // ---- colours of light
      cSun.setRGB(1, lerp(0.42, 0.96, sstep(-1, 22, el)), lerp(0.14, 0.9, sstep(0, 28, el)));
      const sunI = sstep(-3, 8, el);
      cLit.copy(cSun).lerp(cTmp.setRGB(1, 1, 1), sstep(4, 25, el)).multiplyScalar(lerp(0.035, 1.7, day));
      cLit.lerp(cTmp.setRGB(0.045, 0.052, 0.075), night * 0.9);
      cLit.lerp(cTmp.setRGB(0.066, 0.074, 0.094), deep);                   // cloud tops in full moonlight
      cShade.setRGB(0.28, 0.35, 0.48).multiplyScalar(lerp(0.048, 1, day) * (1 - 0.15 * shade) * (1 - 0.64 * rainAmt * shade));
      cShade.lerp(cTmp.setRGB(0.0185, 0.0205, 0.0265), deep * (1 - 0.35 * rainAmt));
      cLit.lerp(cTmp.copy(cShade).multiplyScalar(1.25), shade * 0.85);     // under a deck nothing is sunlit
      if (flash > 0) { cLit.addScalar(flash * 0.9); cShade.addScalar(flash * 0.6); }
      cu.uLit.value.copy(cLit); cu.uShade.value.copy(cShade);
      cu.uSunDir.value.copy(el > -4 ? sunDir : moonDir);

      // ---- fog (visibility, cloud white-out)
      cFog.copy(cHor).lerp(cHorSun, 0.04);
      cFog.lerp(cTmp.copy(cShade).multiplyScalar(0.95), Math.max(cov * below * 0.85, rainAmt * 0.5 * below));
      cFog.lerp(cTmp.copy(cShade).lerp(cLit, 0.45), inCloud);
      if (townK && night > 0 && inCloud > 0) {                              // in cloud above a town: the whole cloud glows
        let g = 0; for (const t of townAll) { const w = t.r + 2600; g += t.s * (t.k ?? 1) * Math.exp(-((t.x - X) ** 2 + (t.z - Z) ** 2) / (w * w)); }
        cFog.add(cTmp.setRGB(0.030, 0.020, 0.012).multiplyScalar(g * inCloud * deep * (1 - 0.8 * sstep(base, top, cam.y))));
      }
      const cloudVis = lerp(220, 135, cover);
      const visAtEye = lerp(vis, Math.max(vis, 39000), sstep(base, top + 1200, cam.y));
      const fogD = lerp(2 / visAtEye, Math.max(2 / visAtEye, 2 / cloudVis), inCloud);
      weather.wLight.value.copy(cSun).lerp(cTmp.setRGB(0.82, 0.91, 1), shade).multiplyScalar(lerp(0.082, 1.0, day) * rainDark);
      // At night the air between the eye and the ground is darker than the sky behind it: the horizon stays a line.
      const line = deep * (1 - shade) * (1 - inCloud) * sstep(3000, 22000, vis);
      weather.wLight.value.lerp(cTmp.copy(MOON).multiplyScalar(0.13 * (1 - 0.93 * shade)), deep);
      cAir.copy(cFog); cFog.multiplyScalar(1 - 0.5 * line);
      weather.wFog.value.copy(cFog); weather.wZen.value.copy(cZen).lerp(cShade, shade);
      weather.wSun.value.copy(keyDir); weather.wKey.value = el > -5 ? 1 : deep; weather.wMoon.value = deep; weather.wLampLv.value = night * townK;
      weather.wDensity.value = fogD; weather.wDusk.value = night;
      weather.wWet.value = Math.sqrt(rainAmt); weather.wBase.value = base; weather.wCover.value = cover;
      weather.wDrift.value.copy(cu.uOff.value);
      if (renderer.toneMapping === THREE.ACESFilmicToneMapping) { acesFilmic(cFog, renderer.toneMappingExposure); acesFilmic(cAir, renderer.toneMappingExposure); }
      scene.fog.color.copy(cFog);
      scene.fog.density = fogD;
      cu.uInside.value = inCloud; cu.uFog.value.copy(cFog).lerp(cAir, below); cu.uGlowOn.value = sstep(2, -7, el); cu.uFogD.value = 2 / visAtEye;
      clouds.place(cam, base, top, cover * (1 - inCloud));
      probe.update(hour, shade + (1 - shade) * cover * 0.15, rainAmt, cZen, cHor, cHorSun, keyWorld, el > -5 ? cSun : MOON, Math.max(sunI, 0.03 * deep), cShade);

      // Snap the light target to whole shadow texels in the light's own basis.
      right.set(keyDir.z, 0, -keyDir.x).normalize();
      up.crossVectors(keyDir, right);
      const focus = env.focus || cam;
      const x = focus.dot(right), y = focus.dot(up);
      sun.target.position.copy(focus)
        .addScaledVector(right, Math.round(x / texel) * texel - x)
        .addScaledVector(up, Math.round(y / texel) * texel - y);
      sun.position.copy(sun.target.position).addScaledVector(keyDir, 300);
      sun.color.copy(el > -5 ? cSun : MOON);
      sun.intensity = el > -5 ? 2.85 * sunI * (1 - 0.94 * shade) * rainDark : 0.62 * deep * (1 - 0.93 * shade) * rainDark;
      moon.position.copy(moonDir).multiplyScalar(1000);
      moon.intensity = 0.3 * night * (1 - 0.7 * shade) * (1 - deep);
      hemi.color.setRGB(lerp(0.30, 0.78, day), lerp(0.38, 0.86, day), lerp(0.70, 1.0, day));
      hemi.groundColor.setRGB(lerp(0.10, 0.36, day), lerp(0.11, 0.33, day), lerp(0.16, 0.27, day));
      hemi.intensity = lerp(0.28, 1.36, day) * (1 - 0.10 * shade) * (1 - 0.2 * rainAmt) + flash * 5;
      hemi.color.lerp(cTmp.setRGB(0.60, 0.70, 0.92), deep); hemi.groundColor.lerp(cTmp.setRGB(0.26, 0.25, 0.25), deep); hemi.intensity += 0.13 * deep;
      weather.wGround.value.copy(hemi.color).multiplyScalar(hemi.intensity / Math.PI).add(cTmp.copy(sun.color).multiplyScalar(sun.intensity * Math.max(0, keyDir.y) / Math.PI)).add(cTmp.copy(moon.color).multiplyScalar(moon.intensity * moonDir.y / Math.PI));      // light on flat ground, for the reeds in the water shader
      for (const l of apronLamps) { l.intensity = here ? l.userData.on * (55 * night + 45 * deep) : 0; if (here) l.position.copy(l.userData.at); }      // main.js borrows a lamp for the menu

      // ---- sky dome and stars
      const su = sky.uniforms;
      sky.dome.position.copy(cam);
      su.uZenith.value.copy(cZen); su.uHorizon.value.copy(cHor); su.uHorizonSun.value.copy(cHorSun);
      su.uFog.value.copy(cFog); su.uSunCol.value.copy(cSun);
      su.uSunDir.value.copy(sunDir); su.uMoonDir.value.copy(moonDir);
      su.uSunI.value = sstep(-6, 4, el); su.uMoonI.value = night;
      su.uOff.value.copy(cu.uOff.value);
      su.uMerge.value = 1 - line; su.uGlowOn.value = 0.085 * sstep(0, -9, el) * sstep(1500, 12000, vis) * townK;
      // The ten strongest town lights at this place. A place in the list fades out before it goes to another town.
      if (townK && (frames % 20 === 1 || !glow[0].t)) {
        if (ground.state.towns) { townAll.push(...ground.state.towns.filter((t) => !homeLand.towns.some((h) => h.x === t.x && h.z === t.z)).map((t) => ({ ...t, far: true }))); ground.state.towns = null; }
        for (const t of townAll) t.k = t.far ? sstep(9000, 20000, Math.hypot(X, Z)) : 1;      // over Skyhaven only its own towns light the sky, as before
        for (const t of townAll) t.w = t.k * t.s / (1 + Math.pow(Math.hypot(t.x - X, t.z - Z) / 9000, 1.25));
        const best = townAll.slice().sort((a, b) => b.w - a.w).slice(0, TOWNS), jump = frames < 3 || !glow[0].t || Math.hypot(X - lastX, Z - lastZ) > 4000; lastX = X; lastZ = Z;
        for (const g of glow) g.on = best.includes(g.t);
        for (const g of glow) if (!g.on && (jump || g.a <= 0)) { g.t = best.find((t) => !glow.some((q) => q.t === t)) || g.t; g.on = best.includes(g.t); g.a = jump ? 1 : 0; }
      }
      if (townK) glow.forEach((g, k) => {
        g.a = clamp(g.a + (g.on ? dt : -dt) / 3, 0, 1);
        const t = g.t, dx = t.x - X, dz = t.z - Z, d = Math.hypot(dx, dz) + 1, w = (t.r * 1.9 + 900) / (d + t.r);
        weather.wTowns.value[k].set(t.x, t.z, t.r, t.s * t.k * g.a);
        su.uGlow.value[k].set((dx * active.c + dz * active.s) / d, (dz * active.c - dx * active.s) / d, 2 / (w * w), t.s * t.k * g.a * 1.5 / (1 + Math.pow(d / 9000, 1.25)));
      });
      su.uWhite.value = Math.max(inCloud, shade); su.uFlash.value = flash * 0.22;
      renderer.getDrawingBufferSize(size);
      const dpr = renderer.getPixelRatio();
      sky.starU.uLevel.value = sstep(-2, -9, el) * (1 - Math.max(inCloud, shade)) * (1 - sstep(8000, 2500, vis) * 0.9);
      sky.starU.uDpr.value = dpr;
      sky.stars.visible = night > 0.01;

      // ---- lamps: runway system stays on in low visibility, the rest is for the night
      const lowVis = 1 - sstep(2500, 9000, vis), dim = Math.max(night, lowVis, shade * 0.5 * (1 - day * 0.5), sstep(9, -1, el));
      for (let k = 0; k < 2; k++) {
        const lu = k ? papiMat.uniforms : lightMat.uniforms;
        lu.uLv.value.set(Math.max(0.055, dim * 0.88), Math.max(night, lowVis * 0.8), night, 1);
        lu.uScale.value = camera.projectionMatrix.elements[5] * size.y * 0.5;
        lu.uDpr.value = dpr; lu.uTime.value = time; lu.uFogD.value = fogD;
      }
      // Lamps of the land. An overcast layer below the eye hides them.
      landU.uOn.value.set(night * night, sstep(1, -6, el)).multiplyScalar(townK * (1 - cov * sstep(base, top, cam.y)));
      ground?.lamps(landU.uOn.value.x > 0.01);
      landU.uPx.value = lightMat.uniforms.uScale.value; landU.uRatio.value = dpr; landU.uClock.value = time; landU.uHaze.value = fogD;
      winMat.emissiveIntensity = winMat2.emissiveIntensity = night * 1.5;
      for (const st of Object.values(sites)) if (st.group.visible) {
        st.apt.glassMat.emissiveIntensity = night * 0.75;
        st.apt.signMat.color.setScalar(lerp(0.9, 0.8, night));
      }
      // ---- PAPI: colour from the real angle of the eye above the horizon, seen from each unit
      if (here && here.d < 40000 || real) {
        const col = here.papi.geometry.attributes.aCol, at = here.cam;
        for (let k = 0; k < here.apt.papi.length; k++) {
          const u = here.apt.papi[k];
          const ang = Math.atan2(at.y - u.y, Math.hypot(at.x - u.x, at.z - u.z)) / DEG;
          const w = sstep(u.angle - 0.03, u.angle + 0.03, ang);
          col.setXYZ(k, 1, lerp(0.04, 1, w), lerp(0.03, 0.92, w));
        }
        col.needsUpdate = true;
      }

      // ---- windsocks: point downwind, lift with speed (limp at 0 kt, straight at 15 kt)
      const sTarget = clamp(windKt / 15, 0, 1), yawTarget = Math.PI / 2 - (windDir + turn + Math.PI);       // in world axes: a new frame does not turn the sock
      const kf = frames === 1 ? 1 : 1 - Math.exp(-dt * 2);
      sockS += (sTarget - sockS) * kf;
      sockYaw += Math.atan2(Math.sin(yawTarget - sockYaw), Math.cos(yawTarget - sockYaw)) * kf;
      const droop = (1 - sockS) * 82 * DEG;
      if (here) for (const s of here.socks) {
        s.swivel.rotation.y = sockYaw + here.frame.off * DEG + Math.sin(time * 1.3) * 0.06 * sockS;
        for (let k = 0; k < s.segs.length; k++) s.segs[k].rotation.z = -droop * SOCK_BEND[k] + Math.sin(time * 7 + k * 1.3) * 0.05 * sockS * (k + 1) / 5;
      }

      // ---- rain: streaks fall with the wind and slant with the speed of the camera
      if (havePrev && dt > 1e-4) {
        const vx = (X - prevCam.x) / dt, vy = (H - prevCam.y) / dt, vz = (Z - prevCam.z) / dt;
        if (vx * vx + vy * vy + vz * vz < 400 * 400) camVel.set(lerp(camVel.x, vx, 0.3), lerp(camVel.y, vy, 0.3), lerp(camVel.z, vz, 0.3));
      }
      prevCam.set(X, H, Z); havePrev = true;
      rain.lines.visible = rainAmt > 0.01 && cam.y < top;
      if (rain.lines.visible) {
        const S = rain.S, wv = windKt * 0.5144, rvx = -Math.sin(windDir + turn) * wv, rvy = -9, rvz = Math.cos(windDir + turn) * wv;
        const acc = rain.acc;
        acc.set((acc.x + rvx * dt) % S, (acc.y + rvy * dt) % S, (acc.z + rvz * dt) % S);
        rain.uniforms.uOff.value.set(frac((acc.x - X) / S), frac((acc.y - H) / S), frac((acc.z - Z) / S));
        let sx = (rvx - camVel.x) * 0.016, sy = (rvy - camVel.y) * 0.016, sz = (rvz - camVel.z) * 0.016;
        const l = Math.hypot(sx, sy, sz);
        if (l > 6) { sx *= 6 / l; sy *= 6 / l; sz *= 6 / l; }
        rain.uniforms.uStreak.value.set(sx, sy, sz);
        rain.uniforms.uAlpha.value = (0.18 + 0.23 * rainAmt) * lerp(0.35, 1, day);
        rain.lines.geometry.setDrawRange(0, Math.floor(rain.N * rainAmt) * 2);
      }

      // ---- water, trees
      water.material.uniforms.clock.value = time;
      water.position.set(cam.x, SEA - active.dy, cam.z);
      verge.visible = !real && !!here && here.frame === active && cam.y < 14 && cam.x > here.info.RW.x1 - 80 && cam.x < here.info.RW.x2 + 80 && Math.abs(Math.abs(cam.z) - here.info.across / 2 - 3) < 32;
      mirror.update(camera, weather.wWet.value, here && here.frame === active ? here.look.mirror : null);
      if (first.scn) thinTrees(first.scn.trees, X, H, Z);
    },

    dispose() {
      scene.remove(root);
      mirror.dispose(); scans.dispose(); probe.dispose(); sun.shadow.dispose(); ground?.dispose();
      scene.environmentRotation.y = 0;
      const old = [lightMat, papiMat, landMat, winMat, winMat2, solidMat, paintMat, first.scn?.treeMat].filter(Boolean);
      if (scene.fog) scene.fog = null;
      const seen = new Set();
      root.traverse((o) => {
        if (o.isInstancedMesh) o.dispose();
        o.geometry?.dispose();
        for (const m of [].concat(o.material || [], old.splice(0))) {
          if (seen.has(m)) continue;
          seen.add(m);
          for (const v of Object.values(m)) if (v && v.isTexture) v.dispose();
          for (const u of Object.values(m.uniforms || {})) if (u.value && u.value.isTexture) u.value.dispose();
          m.dispose();
        }
      });
    },
  };
  return world;
}
