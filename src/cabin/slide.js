// Evacuation slides: two tubes on each side, a tube between the two lanes, the sliding sheet. Built from a curve, so that they can unfold and fill, and always end on the ground.
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), sm = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); }, N = 26, R = 0.215;
let tex;
function cloth() {
  if (tex) return tex; const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#e6e6e4'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) { const x = (i * 97.3) % 512, y = (i * 57.7) % 512; g.strokeStyle = `rgba(${i % 2 ? 255 : 90},${i % 2 ? 255 : 92},${i % 2 ? 255 : 96},.10)`; g.lineWidth = 2 + i % 5; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 40, y + (i % 7) * 5 - 15, x + 90, y + (i % 5) * 8 - 16); g.stroke(); }
  for (const y of [0, 256]) { g.fillStyle = 'rgba(70,72,76,.55)'; g.fillRect(0, y, 512, 5); g.fillStyle = 'rgba(255,255,255,.5)'; g.fillRect(0, y + 6, 512, 3); g.fillStyle = 'rgba(70,72,76,.35)'; g.fillRect(0, y + 26, 512, 2); }
  tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; return tex;
}
export class Slide {
  /** o: start point, d: horizontal direction, len, wide, floor(x, z) = height of the ground or the water, raft: lies on the water */
  constructor(parent, { o, d, len, wide = 1.9, floor, raft = false }) {
    Object.assign(this, { o, d: d.clone().setY(0).normalize(), len, wide, floor, raft, k: -1 }); this.w = V().crossVectors(this.d, V(0, 1, 0)); this.C = Array.from({ length: N + 1 }, () => V()); this.A = new Float32Array(N + 1);
    // rows of the shape: [lateral, height, radius, sides, colour]; the sheet is one open row
    this.parts = [...[-1, 1].flatMap((s) => [[s * wide / 2, 0, R, 12, 0], [s * wide / 2, R * 1.55, R * 0.86, 12, 0]]), [0, 0.02, R * 0.52, 8, 0]]; const idx = []; let n = 0;
    for (const [, , , m] of this.parts) { for (let i = 0; i < N; i++) for (let j = 0; j < m; j++) { const a = n + i * (m + 1) + j, b = a + m + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); } n += (N + 1) * (m + 1); }
    this.sheet = n; for (let i = 0; i < N; i++) for (let j = 0; j < 8; j++) { const a = n + i * 9 + j, b = a + 9; idx.push(a, a + 1, b, b, a + 1, b + 1); } n += (N + 1) * 9;
    this.cross = n; for (let c = 0; c < 4; c++) { for (let i = 0; i < 6; i++) for (let j = 0; j < 12; j++) { const a = n + i * 13 + j, b = a + 13; idx.push(a, a + 1, b, b, a + 1, b + 1); } n += 7 * 13; }
    this.caps = n; for (let c = 0; c < 8; c++) { for (let i = 0; i < 3; i++) for (let j = 0; j < 12; j++) { const a = n + i * 13 + j, b = a + 13; idx.push(a, a + 1, b, b, a + 1, b + 1); } n += 4 * 13; }
    const g = (this.geo = new THREE.BufferGeometry()); g.setIndex(idx); this.P = new Float32Array(n * 3); g.setAttribute('position', new THREE.BufferAttribute(this.P, 3).setUsage(THREE.DynamicDrawUsage)); this.U = new Float32Array(n * 2); g.setAttribute('uv', new THREE.BufferAttribute(this.U, 2)); const col = new Float32Array(n * 3), tube = new THREE.Color('#a8abad'), lane = new THREE.Color('#6d7276'); for (let i = 0; i < n; i++) (i >= this.sheet && i < this.cross ? lane : tube).toArray(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.mat = new THREE.MeshStandardMaterial({ map: cloth(), emissive: 0xffe9c8, emissiveMap: cloth(), emissiveIntensity: 0, bumpMap: cloth(), bumpScale: 0.6, vertexColors: true, roughness: 0.52, metalness: 0.05, side: THREE.DoubleSide }); this.mesh = new THREE.Mesh(g, this.mat); this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.name = 'slide'; parent.add(this.mesh); this.set(0);
  }
  curve(k) {
    const { C, A, len, o, d } = this, seg = len * (0.30 + 0.70 * sm(0.05, 0.75, k)) / N, r = R * (0.25 + 0.75 * sm(0.2, 1, k)), endY = this.floor(o.x + d.x * len * 0.85, o.z + d.z * len * 0.85) + r * 0.95;
    const run = (a0) => { C[0].copy(o); for (let i = 0; i <= N; i++) { const u = i / N, a = (this.raft ? a0 * (1 - sm(0.04, 0.34, u)) : a0 * (1 - 0.9 * sm(0.86, 1.02, u)) + 0.05 * Math.sin((u - 0.5) * 6)); A[i] = a; if (i < N) C[i + 1].set(C[i].x + d.x * Math.cos(a) * seg, C[i].y - Math.sin(a) * seg, C[i].z + d.z * Math.cos(a) * seg); } return C[N].y; };
    let lo = -0.5, hi = 1.45; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (run(m) > endY) lo = m; else hi = m; } const fin = (lo + hi) / 2; this.angle = fin;
    if (k < 1) { const u0 = 1 - sm(0.25, 0.95, k), a0 = fin + (1.50 - fin) * u0; C[0].copy(o); for (let i = 0; i <= N; i++) { const u = i / N, a = Math.min(1.75, (this.raft ? fin * (1 - sm(0.04, 0.34, u)) : fin * (1 - 0.9 * sm(0.86, 1.02, u))) * (1 - u0) + a0 * u0 + (1 - k) * 0.7 * u * Math.sin(k * 9)); A[i] = a; if (i < N) { C[i + 1].set(C[i].x + d.x * Math.cos(a) * seg, C[i].y - Math.sin(a) * seg, C[i].z + d.z * Math.cos(a) * seg); C[i + 1].y = Math.max(C[i + 1].y, this.floor(C[i + 1].x, C[i + 1].z) + r); } } } else run(fin);
    return r;
  }
  set(k) {
    if (k === this.k) return; this.k = k; this.mesh.visible = k > 0.01; if (!this.mesh.visible) return; const { C, A, d, w, P, U } = this, r = this.curve(k), f = r / R, seg = this.len / N, up = V(), q = V(), wd = 0.72 + 0.28 * f; let n = 0; const put = (p, u, v) => { P[n * 3] = p.x; P[n * 3 + 1] = p.y; P[n * 3 + 2] = p.z; U[n * 2] = u; U[n * 2 + 1] = v; n++; }, nor = (i) => up.set(d.x * Math.sin(A[i]), Math.cos(A[i]), d.z * Math.sin(A[i]));
    for (const [x, h, rad, m] of this.parts) for (let i = 0; i <= N; i++) { nor(i); const flat = 1 - 0.4 * (1 - f) * Math.abs(Math.sin(i * 1.7)); for (let j = 0; j <= m; j++) { const a = j / m * Math.PI * 2; put(q.copy(C[i]).addScaledVector(up, h * f + Math.sin(a) * rad * f * flat).addScaledVector(w, x * wd + Math.cos(a) * rad * (0.6 + 0.4 * f)), j / m, i * seg / 1.1); } }
    for (let i = 0; i <= N; i++) { nor(i); for (let j = 0; j <= 8; j++) { const x = (j / 4 - 1), dip = -0.045 * (1 - (Math.abs(x) * 2 - 1) ** 2) * f; put(q.copy(C[i]).addScaledVector(up, 0.05 * f + dip).addScaledVector(w, x * this.wide / 2 * wd), 0.1 + 0.8 * j / 8, i * seg / 0.8); } }
    for (const [ci, h] of [[1, 0], [Math.round(N * 0.36), -0.24], [Math.round(N * 0.68), -0.24], [N, 0]]) { nor(ci); const rad = h ? R * 0.55 : R; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 12; j++) { const a = j / 12 * Math.PI * 2; put(q.copy(C[ci]).addScaledVector(up, h * f * 0.5 + Math.sin(a) * rad * f * (h ? 1 : 0.8)).addScaledVector(d, Math.cos(a) * rad * f * Math.cos(A[ci])).addScaledVector(w, (i / 3 - 1) * this.wide / 2 * wd), j / 12, i * 0.3); } }
    for (const e of [0, N]) { nor(e); const s = e ? 1 : -1; for (const [x, h, rad] of this.parts.slice(0, 4)) for (let i = 0; i <= 3; i++) { const b = i / 3 * Math.PI / 2; for (let j = 0; j <= 12; j++) { const a = j / 12 * Math.PI * 2; q.copy(C[e]).addScaledVector(up, h * f + Math.sin(a) * rad * f * Math.cos(b)).addScaledVector(w, x * wd + Math.cos(a) * rad * f * Math.cos(b)); q.x += d.x * Math.cos(A[e]) * s * rad * f * Math.sin(b); q.y -= Math.sin(A[e]) * s * rad * f * Math.sin(b); q.z += d.z * Math.cos(A[e]) * s * rad * f * Math.sin(b); put(q, j / 12, i * 0.1); } } }
    for (const a of ['position', 'uv']) this.geo.attributes[a].needsUpdate = true; this.geo.computeVertexNormals();
  }
  /** Point on the sheet: u = 0..1, x = place across. Returns the slope angle. */
  at(u, x, out) { const f = clamp(u) * N, i = Math.min(N - 1, Math.floor(f)), t = f - i; out.copy(this.C[i]).lerp(this.C[i + 1], t).addScaledVector(this.w, x); out.y += 0.05; return this.A[i] + (this.A[i + 1] - this.A[i]) * t; }
  dispose() { this.geo.dispose(); this.mat.dispose(); this.mesh.removeFromParent(); }
}
