// Draws all people: 20 bodies x 3 levels of detail, instanced. The poses come from a texture (poses.js), so one draw call shows many people in different poses.
import * as THREE from 'three';
import { load, floats, rnd } from './shell.js'; import { LIGHT, uni, inv, ZV, ZF } from './look.js'; import { bodyOf, buildPoses } from './poses.js'; import { CAST, ATLAS, NB } from './skeleton.js';

const SKIN = /* glsl */`
  attribute vec4 _jnt, _wgt, iPose, iTint, iLook; uniform highp sampler2D uPose; uniform float uTime; varying vec3 vBind; varying vec2 vMap; varying vec4 vTint, vLook;
  mat4 rowOf(int y, int j) { vec4 a = texelFetch(uPose, ivec2(j * 3, y), 0), b = texelFetch(uPose, ivec2(j * 3 + 1, y), 0), c = texelFetch(uPose, ivec2(j * 3 + 2, y), 0); return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0); }
  mat4 skinOf() { int A = int(iPose.x + 0.5), B = int(iPose.y + 0.5); mat4 m = mat4(0.0); for (int i = 0; i < 4; i++) { float w = _wgt[i]; if (w <= 0.0) continue; int j = int(_jnt[i] + 0.5); mat4 q = rowOf(A, j); if (iPose.z > 0.002) q = q * (1.0 - iPose.z) + rowOf(B, j) * iPose.z; m += q * w; } return m; }
  float jointW(float j) { return dot(_wgt, vec4(lessThan(abs(_jnt - j), vec4(0.5)))); }
  float vestZone(vec3 p, float k) { float y = p.y / k, x = abs(p.x) / k; float f = step(0.0, p.z + 0.03) * smoothstep(1.02, 1.06, y) * smoothstep(1.52, 1.46, y) * smoothstep(0.175, 0.15, x), b = step(p.z, -0.03) * smoothstep(1.24, 1.28, y) * smoothstep(1.53, 1.48, y) * smoothstep(0.17, 0.14, x); return max(f, b); }
  void person(inout vec3 p, inout vec3 n) {
    vBind = p; vMap = uv; vTint = iTint; vLook = iLook; float k = iLook.w, ph = iPose.w, body = jointW(3.0) + jointW(2.0);
    p += n * (body * 0.0035 * (0.5 + 0.5 * sin(uTime * 1.45 + ph * 6.28)));                                                        // breath
    if (iLook.y > 0.0) p += n * vestZone(p, k) * clamp(body + 0.3, 0.0, 1.0) * (iLook.y > 1.5 ? 0.070 : 0.020);
    float h = jointW(5.0) + jointW(4.0) * 0.45, a = h * (0.09 * sin(uTime * 0.31 + ph * 17.0) + 0.05 * sin(uTime * 0.83 + ph * 29.0)), c = cos(a), s = sin(a); p.xz = mat2(c, -s, s, c) * p.xz; n.xz = mat2(c, -s, s, c) * n.xz;   // small turns of the head
    mat4 m = skinOf(); p = (m * vec4(p, 1.0)).xyz; n = normalize(mat3(m) * n);
  }`;
const COLOR = /* glsl */`
  uniform mediump sampler2DArray uAtlas; varying vec3 vBind; varying vec2 vMap; varying vec4 vTint, vLook;
  vec3 personColor(out float rough) {
    vec4 t = texture(uAtlas, vec3(vMap, vLook.x)); if (t.a < 0.45) discard; vec3 c = t.rgb; float k = vLook.w, y = vBind.y / k, x = abs(vBind.x) / k, z = vBind.z / k, l = dot(c, vec3(0.3, 0.55, 0.15)); int fl = int(vLook.z + 0.5); rough = 0.8;
    float cloth = step(0.6, t.a) * step(t.a, 0.93) * step(vMap.x, 0.571); bool bare = x > 0.23 && c.r > c.b * 1.35 && l > 0.05; if (cloth > 0.5 && vTint.a > 0.0 && !bare && (y > 0.985 || vTint.a > 1.5)) c = mix(c, vTint.rgb * (vTint.a > 1.5 ? l * 3.0 + 0.55 : l * 1.9 + 0.045), min(vTint.a, 1.0));
    bool torso = x < 0.20 && y > 0.86 && y < 1.55 && cloth + step(1.35, y) > 0.5;
    if ((fl & 1) == 1 && torso && y > 0.925 && y < 0.958 && z > -0.06) { c = vec3(0.045, 0.05, 0.058); rough = 0.6; if (x < 0.026) { c = vec3(0.52); rough = 0.25; } }                              // lap belt
    if ((fl & 2) == 2 && torso && y > 0.95 && y < 1.50 && abs(x - (0.055 + (y - 0.95) * 0.06)) < 0.021 && z > -0.03) c = vec3(0.05, 0.055, 0.065);                                                       // shoulder straps
    if ((fl & 4) == 4 && y > 1.375 && y < 1.462 && z > -0.02 && x < 0.075 - (1.462 - y) * 0.35 && vMap.x < 0.571) c = vec3(0.55, 0.07, 0.05) * (0.8 + 0.4 * sin(vBind.x * 160.0 + vBind.y * 60.0) * 0.4);   // scarf
    if ((fl & 8) == 8 && x > 0.115 && x < 0.165 && y > 1.445 && abs(z + 0.02) < 0.035) c = mix(vec3(0.02, 0.025, 0.05), vec3(0.75, 0.6, 0.2), step(0.45, fract((x - 0.115) * ((fl & 16) == 16 ? 60.0 : 80.0))));                    // shoulder marks
    if (vLook.y > 0.0) { float f = step(-0.03, z) * step(1.04, y) * step(y, 1.50) * step(x, 0.160) * step(0.018, x + step(1.40, y)), b = step(z, -0.03) * step(1.26, y) * step(y, 1.51) * step(x, 0.155), st = step(1.10, y) * step(y, 1.135) * step(x, 0.21); if (max(f, b) > 0.5 && y < 1.50) { c = vec3(0.93, 0.52, 0.02) * (0.86 + 0.14 * smoothstep(0.0, 0.02, abs(x - 0.09))); rough = 0.45; } else if (st > 0.5) c = vec3(0.85, 0.84, 0.78); }
    return c;
  }`;
// light for people inside: two lamp lines and two rows of windows, with the bins and the seats as shade
const INFRAG = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vP, vN; uniform vec4 uRoom;
  ${LIGHT} ${COLOR}
  vec2 shareAt(vec3 p, vec3 n) {
    float h = p.y - 0.15, ax = abs(p.x), open = 0.30 + 0.70 * smoothstep(0.25, 1.05, h); vec2 b = vec2(0.0); if (uRoom.x > 0.5) return uRoom.yz * (0.55 + 0.45 * n.y);
    for (int i = 0; i < 2; i++) { float s = i == 0 ? 1.0 : -1.0; vec2 d = vec2(s * 0.616, 2.22) - p.xy; float r = length(d), vis = s * p.x > 0.0 ? 1.0 - smoothstep(0.95, 1.22, ax) : 1.0; b.x += vis * max(dot(n.xy, d / r) * 0.8 + 0.2, 0.0) * 0.020 / max(r, 0.25);
      vec2 w = vec2(s * 1.85, 1.12) - p.xy; float q = length(w), far = mix(0.45, 1.0, smoothstep(-0.35, 0.35, s * p.x)); b.y += far * max(dot(n.xy, w / q) * 0.8 + 0.2, 0.0) * 0.050 / max(q, 0.3); }
    b.x = b.x * open + 0.0085 * (0.55 + 0.45 * n.y) * open; b.y = b.y * (0.4 + 0.6 * open) + 0.004; if (abs(p.z) > 11.6) b = vec2(0.030, 0.004) * (0.6 + 0.4 * n.y); return b;
  }
  void main() {
    vec3 v = normalize(uCam - vP), n = normalize(vN); if (dot(n, v) < -0.15) n = -n; float rough; vec3 a = personColor(rough); vec2 b = shareAt(vP, n); vec3 e = cabinLight(vP, n, b), c = a * e; float fr = 0.03 + 0.5 * pow(1.0 - max(dot(n, v), 0.0), 4.0) * (1.0 - rough);
    c += fr * e * 0.5; c = cabinAir(c, vP, uLamp * 0.022 + uSkyL * 0.03 + uEmer * 0.05); gl_FragColor = vec4(c, 1.0);
    ${ZF}
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
const INVERT = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_vertex>
  ${SKIN} varying vec3 vP, vN; uniform mat4 uInv; uniform float uNear;
  void main() { vec3 p = position, n = normal; person(p, n); vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0); vP = (uInv * w).xyz; vN = normalize(mat3(uInv) * mat3(modelMatrix) * mat3(instanceMatrix) * n); gl_Position = projectionMatrix * viewMatrix * w;
    #include <logdepthbuf_vertex>
    ${ZV} }`;

let kit;          // shapes, picture and poses: one time for all cabins
async function loadKit() {
  const [glb, moves, img] = await Promise.all([load('../../assets/people/people.glb'), fetch(new URL('../../assets/people/moves.json', import.meta.url)).then((r) => r.json()), fetch(new URL('../../assets/people/people.webp', import.meta.url)).then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))]);
  glb.scene.updateMatrixWorld(true); const geo = CAST.map(() => []), bodies = []; const seen = new Map();
  glb.scene.traverse((m) => { if (!m.isMesh) return; const [c, l] = m.name.split('_').map(Number), g = m.geometry; for (const n of ['position', 'normal']) { const k = g.attributes[n]; if (!seen.has(k)) { floats(g, n); if (n === 'position') g.attributes[n].applyMatrix4(m.matrixWorld); seen.set(k, g.attributes[n]); } else g.setAttribute(n, seen.get(k)); } g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 40); geo[c][l] = g; if (m.userData.bind) { const b = (bodies[c] = bodyOf(m.userData)); b.k0 = CAST[c].k; } });
  // level 3: the far body without legs, for people in a seat far away (the seat in front hides their legs)
  for (const l of geo) { const g = l[2], J = g.attributes._jnt, W = g.attributes._wgt, I = g.index.array, t = new THREE.BufferGeometry(), leg = (i) => { let w = 0; for (let k = 0; k < 4; k++) if (J.getComponent(i, k) >= 16) w += W.getComponent(i, k); return w > (W.normalized ? 0.5 : 127); }, keep = []; for (let i = 0; i < I.length; i += 3) if (!(leg(I[i]) && leg(I[i + 1]) && leg(I[i + 2]))) keep.push(I[i], I[i + 1], I[i + 2]); Object.assign(t.attributes, g.attributes); t.setIndex(keep); t.boundingSphere = g.boundingSphere; l[3] = t; }
  const { w, h, cols } = ATLAS, cv = new OffscreenCanvas(w, h), cx = cv.getContext('2d', { willReadFrequently: true }), data = new Uint8Array(w * h * 4 * CAST.length); CAST.forEach((_, i) => { cx.clearRect(0, 0, w, h); cx.drawImage(img, (i % cols) * w, Math.floor(i / cols) * h, w, h, 0, 0, w, h); data.set(cx.getImageData(0, 0, w, h).data, i * w * h * 4); }); img.close();
  const atlas = new THREE.DataArrayTexture(data, w, h, CAST.length); Object.assign(atlas, { format: THREE.RGBAFormat, colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4, needsUpdate: true }); atlas.onUpdate = () => { atlas.image.data = null; atlas.onUpdate = null; };
  return { geo, bodies, atlas, ...buildPoses(bodies, moves) };
}

const TINTS = ['#7a2e33', '#2f5d4a', '#40618c', '#a7a39a', '#6b5b8c', '#c4b089', '#2c3440', '#8a5a3c', '#5f7f8f', '#9c4a5a', '#d6d2c8', '#4d6b3a'].map((c) => new THREE.Color(c)), NAVY = new THREE.Color('#2a4470');
const PAX = CAST.map((c, i) => [c, i]).filter(([c]) => !c.job), ADULT = PAX.filter(([c]) => c.k !== 'c').map(([, i]) => i), CHILD = PAX.filter(([c]) => c.k === 'c').map(([, i]) => i);
export const CREW = CAST.map((c, i) => [c, i]).filter(([c]) => c.job === 'crew').map(([, i]) => i), PILOT = CAST.findIndex((c) => c.job === 'pilot');
const q0 = new THREE.Quaternion(), e0 = new THREE.Euler(0, 0, 0, 'YXZ'), s0 = new THREE.Vector3(), m0 = new THREE.Matrix4(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), v0 = new THREE.Vector3();

/** group: aircraft space. outGroup: level frame on the ground, for people outside. own: uniforms of its own (a flight deck has its own light). */
export async function createPeople(group, outGroup = group, own = {}) {
  const K = await (kit ??= loadKit()), list = [], meshes = [], G = new THREE.Group(), O = new THREE.Group(); G.name = 'people'; group.add(G); outGroup.add(O);
  const U = { ...uni, uInv: inv, uPose: { value: K.tex }, uAtlas: { value: K.atlas }, uRoom: { value: new THREE.Vector4() }, ...own };
  const matIn = new THREE.ShaderMaterial({ vertexShader: INVERT, fragmentShader: INFRAG, uniforms: U, side: THREE.DoubleSide, transparent: true, depthWrite: true, blending: THREE.NoBlending });
  const patch = (m, color) => { m.onBeforeCompile = (s) => { Object.assign(s.uniforms, { uPose: U.uPose, uTime: U.uTime, uAtlas: U.uAtlas }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + SKIN); s.vertexShader = color ? s.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normal, pPos = position; person(pPos, objectNormal);').replace('#include <begin_vertex>', 'vec3 transformed = pPos;') : s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position, nn = normal; person(transformed, nn);'); if (color) s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + COLOR).replace('#include <map_fragment>', 'float pRough; diffuseColor.rgb = personColor(pRough);').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pRough;'); }; m.customProgramCacheKey = () => 'people' + !!color; return m; };
  const matOut = patch(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), true), matDepth = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), false);
  let cap = 0; const sets = { in: [], out: [] };
  const drop = (m) => { m.removeFromParent(); m.dispose(); const g = m.geometry; g.index = null; for (const n of Object.keys(g.attributes)) if (!n.startsWith('i')) g.deleteAttribute(n); g.dispose(); };   // free only its own data: the bodies are shared
  const build = () => { meshes.splice(0).forEach(drop); cap = CAST.map((_, c) => list.filter((p) => p.c === c).length); for (const k of ['in', 'out']) sets[k] = K.geo.map((l, c) => (cap[c] ? l.slice(0, k === 'in' ? 4 : 3).map((g, i) => { const ig = new THREE.BufferGeometry(); ig.index = g.index; for (const [n, a] of Object.entries(g.attributes)) ig.setAttribute(n, a); ig.boundingSphere = g.boundingSphere; for (const n of ['iPose', 'iTint', 'iLook']) ig.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(cap[c] * 4), 4).setUsage(THREE.DynamicDrawUsage)); const m = new THREE.InstancedMesh(ig, k === 'in' ? matIn : matOut, cap[c]); m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.name = `p-${k}-${c}-${i}`; if (k === 'in') m.renderOrder = 1200 + c; else { m.castShadow = true; m.receiveShadow = true; m.customDepthMaterial = matDepth; } meshes.push(m); (k === 'in' ? G : O).add(m); return m; }) : null)); };
  class Person {
    constructor(c, seed, o = {}) { Object.assign(this, { c, seed, body: K.bodies[c], pos: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, scale: 0.96 + 0.08 * rnd(seed + 3), a: K.index.stand, b: K.index.stand, mix: 0, speed: 0, phase: rnd(seed), vest: 0, flags: 0, mask: 0, inside: true, hidden: false, tint: TINTS[Math.floor(rnd(seed + 9) * TINTS.length)], amt: CAST[c].k === 'c' || /Female_Adult_0[15]|Male_Adult_20/.test(CAST[c].file) ? 0 : rnd(seed + 5) < 0.62 ? 0.85 : 0, clip: null }, o); }
    /** Go to a pose in t seconds. */
    pose(n, t = 0.5) { const r = K.index[n]; if (r === undefined) throw new Error('no pose ' + n); this.clip = null; this.name = n; if (this.b === r && (this.mix >= 1 || this.speed > 0)) return; if (this.mix > 0.5) this.a = this.b; this.b = r; this.mix = 0; this.speed = 1 / Math.max(0.01, t); if (t <= 0) { this.a = r; this.mix = 0; this.speed = 0; } }
    /** Play a repeated move: n frames, t = position 0..1 (moved by whoever walks). */
    play(n, count) { if (this.clip === n) return; this.name = this.clip = n; this.n = count; this.t = this.phase; }
    tick(dt) { if (this.clip) { const f = ((this.t % 1) + 1) % 1 * this.n, i = Math.floor(f); this.a = K.index[this.clip] + i; this.b = K.index[this.clip] + (i + 1) % this.n; this.mix = f - i; this.speed = 0; } else if (this.speed > 0) { this.mix += dt * this.speed; if (this.mix >= 1) { this.a = this.b; this.mix = 0; this.speed = 0; } } }
    matrix(out) { return out.compose(this.pos, q0.setFromEuler(e0.set(this.pitch, this.yaw, this.roll)), s0.setScalar(this.scale)); }
    /** Matrix of a bone in aircraft space (for masks and things in the hand). */
    bone(i, out) { K.bone(this.c, this.mix > 0.5 ? this.b : this.a, i, out); return out.premultiply(this.matrix(m0)); }
    ease() { return this.clip ? this.mix : this.mix * this.mix * (3 - 2 * this.mix); }
  }
  const api = {
    group: G, list, K, matIn, U, PAX, ADULT, CHILD, CREW, PILOT,
    add(c, seed, o) { const p = new Person(c, seed, o); list.push(p); return p; }, build,
    crew(seed, o) { return api.add(CREW[seed % CREW.length], seed + 900, { tint: NAVY, amt: 2, flags: CAST[CREW[seed % CREW.length]].k === 'f' ? 4 : 0, ...o }); },
    /** eye: camera in aircraft space. zoom: tan(fov / 2) / tan(30 deg). dir: view direction, to leave out people behind the camera. show: what this view needs. */
    draw(dt, eye, zoom, dir, show) {
      for (const k of ['in', 'out']) for (const l of sets[k]) if (l) for (const m of l) m.count = 0;
      O.updateWorldMatrix(true, false); G.updateWorldMatrix(true, false);   // the aircraft moved in this frame
      m1.copy(O.matrixWorld).invert().multiply(G.matrixWorld); m2.copy(m1).invert();
      for (const p of list) { p.tick(dt); const sh = show[p.inside ? 'in' : 'out']; if (p.hidden || !sh || (sh !== true && !sh(p))) continue; v0.copy(p.pos); if (!p.inside && !p.on) v0.applyMatrix4(m2); v0.sub(eye); if (p.inside && v0.x * v0.x + v0.z * v0.z < (p.sitting ? 0.16 : 0.45) && !p.keep) continue; v0.y += 0.9; const d = v0.length() * (p.inside ? 1 : 0.6); if (dir && p.inside) { const al = v0.dot(dir); if (Math.sqrt(Math.max(0, d * d - al * al)) * Math.cos(dir.a) - al * Math.sin(dir.a) > 0.95) continue; } const l = d * zoom < 1.6 ? 0 : d * zoom < 3.2 ? 1 : p.inside && p.sitting && !p.keep ? 3 : 2, m = sets[p.inside ? 'in' : 'out'][p.c][l], i = m.count++, base = p.c * K.rows; p.matrix(m0); if (!p.inside && p.on) m0.premultiply(m1); if (p.mirror) m0.premultiply(p.mirror); m0.toArray(m.instanceMatrix.array, i * 16); const g = m.geometry.attributes; g.iPose.setXYZW(i, base + p.a, base + p.b, p.ease(), p.phase); g.iTint.setXYZW(i, p.tint.r, p.tint.g, p.tint.b, p.amt); g.iLook.setXYZW(i, p.c, p.vest, p.flags, p.body.k); }
      for (const k of ['in', 'out']) for (const l of sets[k]) if (l) for (const m of l) { m.visible = m.count > 0; if (!m.count) continue; m.instanceMatrix.needsUpdate = true; for (const n of ['iPose', 'iTint', 'iLook']) m.geometry.attributes[n].needsUpdate = true; }
    },
    dispose() { meshes.splice(0).forEach(drop); matIn.dispose(); matOut.dispose(); matDepth.dispose(); G.removeFromParent(); O.removeFromParent(); },
  };
  return api;
}
