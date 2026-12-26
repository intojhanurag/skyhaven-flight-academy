// The light and the materials inside the cabin. One material for all fixed parts; people.js uses the same light function.
import * as THREE from 'three';
import { F, PRINT, ECO, BIZ, WINDOWS, WIN_Y, X2, X3 } from './layout.js';

/** Shared uniforms: one object, so that a change reaches all materials. */
export const MIRROR = { z: 11.5735, x0: -1.11, x1: -0.52, y0: 1.26, y1: 1.84 };
export const uni = {
  uLamp: { value: new THREE.Color(16, 15, 13.4) }, uSkyL: { value: new THREE.Color(2.3, 2.7, 3.2) }, uEmer: { value: 0 }, uSunDir: { value: new THREE.Vector3(0.5, 0.8, 0) }, uSunCol: { value: new THREE.Color(0, 0, 0) },
  uGlow: { value: 1 }, uSign: { value: 0 }, uBelt: { value: 1 }, uMir: { value: 0 }, uPath: { value: 0 }, uRead: { value: 0 }, uSmoke: { value: new THREE.Vector4(0, 9, 0, 0) }, uMist: { value: 0 }, uRows: { value: null }, uBlind: { value: null }, uPrint: { value: null }, uTime: { value: 0 }, uFire: { value: new THREE.Vector4() }, uSeat: { value: new THREE.Color('#27364a') }, uCam: { value: new THREE.Vector3() }, uNear: { value: 0 }, uWater: { value: new THREE.Vector4(0, 1, 0, 9) },
};

// ---- rows and windows as small tables, so that the shader finds "my seat" and "my window" without a loop
const NR = 512, Z0 = -11, ZL = 23;
export function tables() {
  const rows = new Float32Array(NR * 4), all = [...BIZ.map((z) => [z, 1]), ...ECO.map((z) => [z, 0])];
  for (let i = 0; i < NR; i++) { const z = Z0 + (i + 0.5) / NR * ZL; let b = 0; all.forEach(([rz], k) => { if (Math.abs(rz - 0.25 - z) < Math.abs(all[b][0] - 0.25 - z)) b = k; }); let w = 0; WINDOWS.forEach((wz, k) => { if (Math.abs(wz - z) < Math.abs(WINDOWS[w] - z)) w = k; }); rows.set([all[b][0], b, WINDOWS[w], w], i * 4); }
  const t = new THREE.DataTexture(rows, NR, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; uni.uRows.value = t;
  // blind: how far each is pulled down (0..1), left row 0, right row 1. Second half of the table: reading lamps on/off for each seat
  const d = new Float32Array(64 * 8); const bt = new THREE.DataTexture(d, 64, 8, THREE.RedFormat, THREE.FloatType); bt.needsUpdate = true; uni.uBlind.value = bt; return { blind: d, tex: bt };
}

// what the light does at point p (aircraft space) with normal n. b = baked lamp and sky share
export const LIGHT = /* glsl */`
  uniform vec3 uLamp, uSkyL, uSunDir, uSunCol, uCam; uniform float uEmer, uRead, uMist, uTime; uniform vec4 uSmoke, uFire; uniform sampler2D uRows, uBlind;
  float rrect(vec2 p, vec2 b, float r, float s) { vec2 q = abs(p) - b + r; float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; return 1.0 - smoothstep(-s, s, d); }
  vec3 sunIn(vec3 p, vec3 n) {
    float nl = dot(n, uSunDir), s = uSunDir.x > 0.0 ? 1.0 : -1.0; if (nl <= 0.0 || abs(uSunDir.x) < 0.02 || dot(uSunCol, vec3(1.0)) < 0.001) return vec3(0.0);
    float t = (s * 1.86 - p.x) / uSunDir.x; if (t < 0.0) return vec3(0.0); vec3 q = p + uSunDir * t, q2 = p + uSunDir * (s * 1.93 - p.x) / uSunDir.x; if (abs(q.z) > 11.4) return vec3(0.0);
    vec4 w = texture2D(uRows, vec2((q.z - ${Z0.toFixed(1)}) / ${ZL.toFixed(1)}, 0.5)); float soft = 0.004 + 0.008 * t, y0 = ${WIN_Y.toFixed(3)};
    float bl = texelFetch(uBlind, ivec2(int(w.w + 0.5), s > 0.0 ? 1 : 0), 0).r;
    return uSunCol * nl * rrect(vec2(q.z - w.z, q.y - y0), vec2(0.125, 0.18), 0.09, soft) * rrect(vec2(q2.z - w.z, q2.y - y0), vec2(0.107, 0.158), 0.08, soft) * (1.0 - smoothstep(-soft, soft, q.y - (y0 + 0.19 - 0.38 * bl)));
  }
  vec3 readIn(vec3 p, vec3 n) {                      // reading lamps in the service units
    if (uRead <= 0.0 || abs(p.z) > 11.6 || p.z > 11.4) return vec3(0.0);
    vec4 w = texture2D(uRows, vec2((p.z - ${Z0.toFixed(1)}) / ${ZL.toFixed(1)}, 0.5)); float ax = abs(p.x), biz = step(w.y, 2.5), c = biz > 0.5 ? step(1.02, ax) : clamp(floor((ax - 0.2925) / 0.505), 0.0, 2.0), x = biz > 0.5 ? 0.68 + 0.68 * c : 0.545 + 0.505 * c;
    float on = texelFetch(uBlind, ivec2(int(w.y + 0.5), 2 + int(c) + (p.x > 0.0 ? 3 : 0)), 0).r; if (on < 0.5) return vec3(0.0);
    vec3 l = vec3(sign(p.x) * mix(1.03 + 0.15 * c, x, 0.3), ${(F + 1.56).toFixed(2)}, w.x - 0.11) - p, aim = normalize(vec3(sign(p.x) * mix(1.03 + 0.15 * c, x, 0.3) - sign(p.x) * x, 1.0, 0.16)); float d = length(l); l /= d;
    return vec3(1.0, 0.87, 0.68) * uRead * smoothstep(0.90, 0.985, dot(l, aim)) * (max(dot(n, l), 0.0) + 0.06) / (0.25 + d * d);
  }
  vec3 cabinLight(vec3 p, vec3 n, vec2 b) {
    vec3 e = uLamp * (b.x + 0.0016) + uSkyL * (b.y + 0.001) + sunIn(p, n) * smoothstep(0.0, 0.02, b.y + 0.004) + readIn(p, n);
    e += vec3(1.0, 0.95, 0.88) * uEmer * (0.006 + b.x * 1.5) * (0.35 + 0.65 * pow(0.5 + 0.5 * cos(p.z * 3.0), 6.0));                         // emergency: small white lamps, dark between them
    e += vec3(1.0, 0.42, 0.12) * (uFire.x * smoothstep(1.3, -1.3, p.x) + uFire.y * smoothstep(-1.3, 1.3, p.x)) * (b.y + 0.01) * (0.75 + 0.25 * sin(uTime * 13.0 + p.z * 2.0) * sin(uTime * 7.3));      // fire outside
    return e;
  }
  // smoke: layer from the ceiling down. uSmoke: density in the layer (1/m), height of its lower edge, z of its source, how even it is along the cabin (0 = only near the source, 1 = all of it).
  // Six steps along the view: what you see is the smoke on the way, so the far end goes first, and the lamps light the smoke round them (halo)
  vec3 cabinAir(vec3 c, vec3 p, vec3 lit) {
    if (uSmoke.x <= 0.0 && uMist <= 0.0) return c;
    vec3 v = p - uCam; float d = length(v);
    if (uSmoke.x > 0.0) {
      float T = 1.0, sum = 0.0, low = clamp(0.07 + 0.55 * uSmoke.x, 0.0, 0.92);
      for (int i = 0; i < 6; i++) {
        vec3 q = uCam + v * (float(i) + 0.5) / 6.0; float k = smoothstep(uSmoke.y - 0.40, uSmoke.y + 0.20, q.y + 0.07 * sin(q.z * 1.3 + q.x * 2.1 + uTime * 0.31) + 0.04 * sin(q.z * 3.1 - uTime * 0.47));
        float a = 1.0 - exp(-uSmoke.x * mix(low, 1.0, k) * mix(exp(-abs(q.z - uSmoke.z) * 0.24) * 2.0, 1.0, uSmoke.w) * (1.0 + 0.22 * sin(q.x * 3.3 + q.z * 1.9 - uTime * 0.23) * sin(q.y * 4.1 - q.z * 1.1 + uTime * 0.37)) * d / 6.0);
        vec2 l = vec2(abs(q.x) - 0.54, q.y - 2.28); sum += T * a * (1.0 + 2.2 * exp(-dot(l, l) * 7.0)); T *= 1.0 - a;
      }
      c = c * T + vec3(0.30, 0.282, 0.262) * lit * sum;
    }
    return mix(vec3(0.85, 0.89, 0.93) * lit, c, exp(-uMist * 0.55 * d));
  }`;

// Camera inside: the cabin has a clean depth buffer for itself, so it can use normal depth (0.05 to 40 m). Log depth is written by the pixel shader, and then the GPU works on every hidden pixel too.
export const ZV = `
    #ifdef NEAR
      gl_Position.z = 1.0025 * (gl_Position.w - 0.1);
    #else
      if (uNear > 0.5) gl_Position.z = 0.0;               // log depth: this only stops the near plane (0.3 m) from cutting seats
    #endif
`, ZF = `
    #ifndef NEAR
    #include <logdepthbuf_fragment>
    #endif
`;
const VERT = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec4 color, _bake; attribute vec4 aVar; varying vec3 vP, vN; varying vec4 vC, vB, vVar; varying vec2 vUv; uniform mat4 uInv; uniform float uNear;
  void main() {
    vec4 p = vec4(position, 1.0); vec3 n = normal;
    #ifdef USE_INSTANCING
      p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
    #endif
    vVar = vec4(0.0);
    #ifdef USE_VAR
      vVar = aVar;
    #endif
    vP = (uInv * modelMatrix * p).xyz; vN = normalize(mat3(uInv) * mat3(modelMatrix) * n); vC = vec4(color.rgb * color.rgb, 1.0); vB = _bake; vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
    #include <logdepthbuf_vertex>
    ${ZV}
  }`;
const FRAG = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vP, vN; varying vec4 vC, vB, vVar; varying vec2 vUv; uniform float uGlow, uSign, uPath, uBelt, uMir; uniform vec3 uSeat; uniform sampler2D uPrint;
  ${LIGHT}
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float tri(vec3 p, vec3 n, float s) { vec3 a = abs(n); return a.x > a.y && a.x > a.z ? vn(p.zy * s) : a.y > a.z ? vn(p.xz * s) : vn(p.xy * s); }
  // lamp strips and windows as seen in a shiny surface
  vec3 mirrorOf(vec3 p, vec3 r, float rough) {
    vec3 c = vec3(0.0); float w = 0.05 + rough * 0.5; if (r.y > 0.05) { float t = (2.28 - p.y) / r.y, x = abs(p.x + r.x * t); c += uLamp * 0.10 * exp(-pow((x - 0.54) / w, 2.0)); }
    float t2 = ((r.x > 0.0 ? 1.0 : -1.0) * 1.85 - p.x) / (abs(r.x) < 1e-3 ? 1e-3 : r.x), y = p.y + r.y * t2; c += uSkyL * 0.28 * exp(-pow((y - 1.12) / (0.14 + rough * 0.5), 2.0)) * step(abs(p.z + r.z * t2), 11.2) * (0.5 + 0.5 * smoothstep(0.0, 0.6, abs(r.x))); return c;
  }
  void main() {
    #ifndef NEAR
    if (uMir < -0.5 && (vP.z < -12.55 || vP.z > 13.85)) discard;     // seen from outside through a door: the ends of the room are wider than the nose and the tail
    if (uMir > 1.5 && vP.z > ${(MIRROR.z - 0.001).toFixed(4)}) discard; if (uMir > 0.5 && vP.z < ${(MIRROR.z + 0.0005).toFixed(4)} && vP.z > 11.3 && uMir < 1.5 && vP.x > ${MIRROR.x0} && vP.x < ${MIRROR.x1} && vP.y > ${MIRROR.y0} && vP.y < ${MIRROR.y1}) discard;     // the mirror is a hole to a mirrored room
    #endif
    int m = int(vB.z * 15.94 + 0.5); vec3 n = normalize(gl_FrontFacing ? vN : -vN), a = vC.rgb, v = normalize(uCam - vP); float rough = 0.5, spec = 0.04, d = distance(uCam, vP), near = 1.0 - smoothstep(1.5, 6.0, d); vec2 b = vB.xy * vB.xy * vec2(0.3, 0.6);
    if (m == 1) { float g = tri(vP, n, 420.0) * 0.6 + tri(vP, n, 170.0) * 0.4; a = uSeat * (0.86 + 0.28 * mix(0.5, g, near)); rough = 0.42 + 0.2 * g; n = normalize(n + (g - 0.5) * 0.16 * near); }                                      // leather
    else if (m == 2) { float g = tri(vP, n, 260.0), k = tri(vP, n, 34.0), f = step(0.93, h21(floor(vP.xz * 55.0 + vP.yy * 55.0))); a *= 0.62 + 0.75 * mix(0.5, g, near) + 0.25 * (k - 0.5); a = mix(a, vec3(0.30, 0.36, 0.46), f * 0.45); a *= 1.0 + 0.5 * smoothstep(0.006, 0.0, abs(abs(vP.x) - 0.262)) ; rough = 1.0; spec = 0.0; }   // carpet
    else if (m == 3) { float g = tri(vP * vec3(1.0, 9.0, 1.0), n, 60.0); a *= 0.88 + 0.2 * mix(0.5, g, near); rough = 0.28; spec = 0.45; }
    else if (m == 9) { float g = tri(vP, n, 520.0); a *= 0.85 + 0.3 * mix(0.5, g, near); rough = 1.0; spec = 0.0; }
    else if (m == 6) { rough = 0.12; spec = 0.06; } else if (m == 7) { rough = 0.9; spec = 0.01; } else if (m == 8) { rough = 0.6; a *= 0.97 + 0.06 * mix(0.5, tri(vP, n, 300.0), near); }
    else if (m >= 12) { float f = max(dot(n, v), 0.0); a *= (0.42 + 0.58 * smoothstep(-0.9, 0.8, n.y)) * (0.72 + 0.28 * f); rough = m == 12 ? 0.35 : 0.12; spec = 0.05; if (m == 13) a *= 0.80 + 0.35 * tri(vP, n, 60.0); }      // oxygen mask: soft plastic, and the clear bag with folds
    if (vVar.w > 0.0) a = mix(a, vVar.rgb * (a.g / 0.12), step(0.5, vVar.w) * step(0.01, a.g));
    vec4 t = vec4(1.0); if (m == 5 || m == 10) { t = texture2D(uPrint, vUv); if (t.a < 0.3) discard; a = t.rgb; rough = 0.3; }
    vec3 e = cabinLight(vP, n, b), c = a * e; float fr = spec + (1.0 - spec) * pow(1.0 - max(dot(n, v), 0.0), 5.0) * (1.0 - rough) * 0.8;
    c += mirrorOf(vP, reflect(-v, n), rough) * fr * (1.0 - rough * 0.7) * smoothstep(0.0, 0.02, b.x + b.y) * (m == 3 ? a : vec3(1.0));
    if (m == 4) c = max(c, vC.rgb * (vC.r > vC.b * 3.0 ? vec3(0.8, 0.05, 0.03) : uLamp * uGlow * 0.10));
    if (m == 10) { vec2 q = vec2(vUv.x, 1.0 - vUv.y) * 1024.0; float on = q.x < 129.0 && q.y > 259.0 && q.y < 357.0 || q.y > 838.0 && q.x > 139.0 && q.x < 421.0 ? uBelt : q.y > 259.0 ? max(uSign, 0.5) : uSign; c = a * max(e, vec3(on) * t.a * (0.25 + 1.4 * a)); if (on < 0.1 && q.y > 259.0) c *= 0.35; } if (m == 11) c = mix(a * e * 0.6, a * vec3(0.75, 0.95, 0.8) * 1.4, uPath);
    c = cabinAir(c, vP, uLamp * 0.022 + uSkyL * 0.03 + uEmer * 0.05);
    gl_FragColor = vec4(c, 1.0);
    ${ZF}
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
export const inv = { value: new THREE.Matrix4() };       // world -> aircraft space, for all cabin materials
export function cabinMat(o = {}) { return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...uni, uInv: inv, ...o.own }, side: o.side ?? THREE.FrontSide, transparent: true, depthWrite: true, depthTest: true, defines: o.vary ? { USE_VAR: '' } : {}, blending: THREE.NoBlending }); }

// ---- printed things: own drawings
export function printTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
  const on = (n, f) => { const [x, y, w, h] = PRINT[n]; g.save(); g.translate(x, y); g.beginPath(); g.rect(0, 0, w, h); g.clip(); f(w, h); g.restore(); }, box = (x, y, w, h, c2, r = 0) => { g.fillStyle = c2; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); }, text = (s, x, y, px, c2, wgt = 600, al = 'center') => { g.fillStyle = c2; g.font = `${wgt} ${px}px "Helvetica Neue", Arial, sans-serif`; g.textAlign = al; g.fillText(s, x, y); };
  const line = (pts, w, c2, close) => { g.strokeStyle = c2; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); if (close) g.closePath(); g.stroke(); };
  for (const n of ['exit', 'exitUp']) on(n, (w, h) => { box(0, 0, w, h, '#f6f4ee'); text('EXIT', w / 2, h / 2 + 6, 112, '#c8140f', 800); if (n === 'exitUp') { for (const s of [0, 1]) { g.fillStyle = '#c8140f'; g.beginPath(); const x = s ? w - 22 : 22, d = s ? 1 : -1; g.moveTo(x + d * 16, h / 2); g.lineTo(x - d * 10, h / 2 - 26); g.lineTo(x - d * 10, h / 2 + 26); g.fill(); } } });
  // a simple person for the signs and the safety card
  const man = (x, y, k, pts, col = '#26303a', lw = 9) => { g.save(); g.translate(x, y); g.scale(k, k); for (const p of pts) line(p, lw, col); g.fillStyle = col; g.beginPath(); g.arc(pts.head[0], pts.head[1], 8.5, 0, 7); g.fill(); g.restore(); };
  const P = (head, ...l) => Object.assign(l, { head });
  on('belt', (w, h) => { box(0, 0, w, h, '#15171a', 8); line([[18, 58], [46, 50]], 13, '#ffe9b0'); line([[110, 58], [82, 50]], 13, '#ffe9b0'); g.strokeStyle = '#ffe9b0'; g.lineWidth = 6; g.strokeRect(50, 32, 28, 34); box(58, 42, 12, 14, '#ffe9b0'); });
  on('smoke', (w, h) => { box(0, 0, w, h, '#15171a', 8); box(34, 46, 44, 10, '#ffe9b0'); box(82, 46, 9, 10, '#ffe9b0'); line([[86, 38], [82, 30], [90, 24]], 4, '#ffe9b0'); g.strokeStyle = '#ff4b3a'; g.lineWidth = 7; g.beginPath(); g.arc(64, 48, 36, 0, 7); g.stroke(); line([[39, 23], [89, 73]], 7, '#ff4b3a'); });
  on('lav', (w, h) => { box(0, 0, w, h, '#15171a', 8); man(38, 14, 0.8, P([0, 6], [[0, 20], [0, 46]], [[0, 46], [-8, 80]], [[0, 46], [8, 80]], [[0, 24], [-14, 48]], [[0, 24], [14, 48]]), '#dfe7ee'); man(86, 14, 0.8, P([0, 6], [[0, 20], [-11, 56], [11, 56], [0, 20]], [[-5, 56], [-5, 80]], [[5, 56], [5, 80]], [[0, 24], [-15, 46]], [[0, 24], [15, 46]]), '#dfe7ee'); });
  on('vacant', (w, h) => { box(0, 0, w, h, '#1d7a3c', 10); text('VACANT', w / 2, h / 2 + 2, 40, '#fff', 700); }); on('occupied', (w, h) => { box(0, 0, w, h, '#b3201b', 10); text('OCCUPIED', w / 2, h / 2 + 2, 40, '#fff', 700); });
  const seatL = (x, y) => line([[x - 14, y - 34], [x - 8, y], [x + 20, y]], 6, '#7e93a8');
  const cardPage = (w, h, back) => { box(0, 0, w, h, '#fbfaf6', 6); box(0, 0, w, 30, '#16324f'); text('SAFETY CARD  A320', w / 2, 16, 13, '#fff', 700); const cell = (i, f) => { const x = 8 + (i % 2) * 94, y = 38 + Math.floor(i / 2) * 86; g.strokeStyle = '#c9d2da'; g.lineWidth = 2; g.strokeRect(x, y, 88, 80); g.save(); g.translate(x, y); f(); g.restore(); };
    if (!back) { cell(0, () => { seatL(34, 60); man(34, 12, 0.85, P([2, 4], [[0, 16], [0, 54], [30, 54], [30, 74]], [[0, 24], [16, 44], [28, 40]])); line([[24, 52], [44, 46]], 5, '#d8382c'); }); cell(1, () => { seatL(30, 60); man(30, 12, 0.85, P([2, 4], [[0, 16], [0, 54], [30, 54], [30, 74]], [[0, 24], [16, 26], [10, 8]])); box(38, 14, 12, 9, '#eab417', 3); line([[44, 14], [44, 0]], 2, '#777'); }); cell(2, () => { seatL(24, 60); man(24, 26, 0.8, P([34, 8], [[0, 44], [22, 18], [30, 14]], [[0, 44], [30, 44], [30, 64]], [[22, 18], [30, 44]])); }); cell(3, () => { man(44, 10, 0.85, P([0, 4], [[0, 16], [0, 44]], [[0, 44], [-8, 76]], [[0, 44], [8, 76]], [[0, 22], [-16, 40]], [[0, 22], [16, 40]])); g.strokeStyle = '#e8a417'; g.lineWidth = 8; g.strokeRect(34, 28, 20, 20); }); cell(4, () => { line([[6, 24], [40, 24], [82, 74]], 5, '#e0a21a'); man(40, 16, 0.6, P([10, 2], [[4, 12], [0, 34], [24, 44]], [[6, 18], [24, 24]])); }); cell(5, () => { line([[8, 56], [80, 56]], 4, '#2c6db3'); box(12, 40, 60, 14, '#e8a417', 7); for (const x of [26, 42, 58]) { g.fillStyle = '#26303a'; g.beginPath(); g.arc(x, 32, 6, 0, 7); g.fill(); } }); }
    else { g.strokeStyle = '#516a80'; g.lineWidth = 3; g.beginPath(); g.ellipse(w / 2, 165, 26, 120, 0, 0, 7); g.stroke(); line([[w / 2 - 20, 150], [14, 185], [14, 197], [w / 2 - 20, 180]], 3, '#516a80'); line([[w / 2 + 20, 150], [w - 14, 185], [w - 14, 197], [w / 2 + 20, 180]], 3, '#516a80'); for (const y of [80, 150, 166, 250]) for (const s of [-1, 1]) line([[w / 2 + s * 8, y], [w / 2 + s * 46, y], [w / 2 + s * 38, y - 5], [w / 2 + s * 46, y], [w / 2 + s * 38, y + 5]], 4, '#d8382c'); } };
  on('card', (w, h) => cardPage(w, h, false)); on('cardBack', (w, h) => cardPage(w, h, true));
  on('mag', (w, h) => { const k = g.createLinearGradient(0, 0, 0, h); k.addColorStop(0, '#29527a'); k.addColorStop(0.55, '#e0a36b'); k.addColorStop(1, '#3a2f3a'); box(0, 0, w, h, k); g.fillStyle = '#241f2b'; g.beginPath(); g.moveTo(0, 230); g.lineTo(50, 170); g.lineTo(86, 205); g.lineTo(130, 150); g.lineTo(200, 220); g.lineTo(200, 300); g.lineTo(0, 300); g.fill(); text('SKYHAVEN', w / 2, 34, 33, '#fff', 800); text('Mountains, lakes and long runways', w / 2, 274, 11, '#fff', 500); });
  on('placard', (w, h) => { box(0, 0, w, h, '#fbfaf6', 8); text('LIFE VEST UNDER YOUR SEAT', w / 2, 40, 19, '#16324f', 700); text('FASTEN SEAT BELT WHILE SEATED', w / 2, 86, 17, '#16324f', 700); });
  on('door', (w, h) => { box(0, 0, w, h, '#fbfaf6', 12); box(0, 0, w, 46, '#c8140f', 0); text('SLIDE ARMED', w / 2, 25, 27, '#fff', 800); text('1  LIFT HANDLE', 24, 86, 22, '#1b1d20', 700, 'left'); text('2  PUSH DOOR', 24, 124, 22, '#1b1d20', 700, 'left'); text('3  PULL RED HANDLE', 24, 162, 22, '#c8140f', 700, 'left'); line([[40, 224], [190, 224], [170, 208], [190, 224], [170, 240]], 9, '#c8140f'); });
  on('galley', (w, h) => { box(0, 0, w, h, '#22262b', 6); for (let i = 0; i < 24; i++) { const x = 16 + (i % 8) * 35, y = 18 + Math.floor(i / 8) * 40; box(x, y, 24, 18, i % 5 === 2 ? '#3f8f55' : i % 7 === 3 ? '#b77b1b' : '#4b525a', 3); box(x + 2, y + 23, 20, 3, '#9aa3ab'); } text('LIGHT   WATER   OVEN   CALL', w / 2, 152, 14, '#c9d2da', 600); });
  on('art', (w, h) => { const k = g.createLinearGradient(0, 0, 0, h); k.addColorStop(0, '#aebfce'); k.addColorStop(0.6, '#d9d6cc'); k.addColorStop(1, '#b7ad9c'); box(0, 0, w, h, k); for (let j = 0; j < 4; j++) { g.fillStyle = ['#93a7b8', '#768ea3', '#5b7389', '#43596e'][j]; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 6) g.lineTo(x, 130 + j * 46 + 26 * Math.sin(x * 0.012 * (1 + j * 0.3) + j * 2.1) + 12 * Math.sin(x * 0.04 + j)); g.lineTo(w, h); g.fill(); } });
  on('flush', (w, h) => { box(0, 0, w, h, '#fbfaf6', 6); text('FLUSH', w / 2, h / 2, 28, '#16324f', 800); }); on('nosmoke', (w, h) => { box(0, 0, w, h, '#fbfaf6', 8); text('NO SMOKING IN LAVATORY', w / 2, 28, 20, '#c8140f', 800); text('Smoke detector is on', w / 2, 58, 17, '#1b1d20', 500); });
  on('hatch', (w, h) => { box(0, 0, w, h, '#fbfaf6', 10); text('EMERGENCY EXIT', w / 2, 28, 26, '#c8140f', 800); text('1 Remove cover   2 Pull handle down', w / 2, 72, 16, '#1b1d20', 600); text('3 Throw hatch out   Slide starts by itself', w / 2, 102, 14, '#1b1d20', 600); line([[100, 150], [200, 150], [184, 138], [200, 150], [184, 162]], 7, '#c8140f'); });
  on('vestkit', (w, h) => { box(0, 0, w, h, '#fbfaf6', 8); text('LIFE VEST', w / 2, h / 2, 40, '#c8140f', 800); }); on('keypad', (w, h) => { box(0, 0, w, h, '#1d2024', 8); for (let i = 0; i < 12; i++) { box(16 + (i % 3) * 35, 40 + Math.floor(i / 3) * 31, 28, 24, '#d5d8da', 4); text('123456789C0#'[i], 30 + (i % 3) * 35, 53 + Math.floor(i / 3) * 31, 15, '#1b1d20', 700); } box(16, 12, 28, 14, '#2f8f4e', 3); box(86, 12, 28, 14, '#7a1f1b', 3); });
  on('logo', (w, h) => { text('SKYHAVEN', w / 2, h / 2, 92, '#d9e2ea', 700); }); on('return', (w, h) => { box(0, 0, w, h, '#15171a', 8); text('RETURN TO SEAT', w / 2, h / 2 + 2, 29, '#ffe9b0', 700); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; return t;
}
