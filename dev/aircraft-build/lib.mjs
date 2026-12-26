// Shared by the exterior and cockpit builds: parts with animation steps -> GLB.
import fs from 'node:fs';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization, EXTTextureWebP } from '@gltf-transform/extensions';
import { reorder, quantize, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { mm, ident, rotAbout, trans, mul, norm, sub, cross, dot, add, mp, len, frameTo, quat } from './mesh.mjs';
export const table = (t, x) => { if (x <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (x - t[i - 1][0])) / (t[i][0] - t[i - 1][0]); return t[t.length - 1][1]; };
// a step: { d: driver name, t: 'r' rotate | 't' translate | 'b' baked, a: axis, c: centre, k: factor, o: offset, tb: table }. Same rule as in src/models.js.
export const stepMat = (s, S) => {
  const x = S[s.d] || 0;
  if (s.t === 'b') { const n = s.u.length - 1; let i = 0; while (i < n - 1 && x > s.u[i + 1]) i++; return s.m[Math.abs(x - s.u[i]) < Math.abs(x - s.u[i + 1]) ? i : i + 1]; }
  const v = (s.tb ? table(s.tb, x) : x * (s.k ?? 1)) + (s.o || 0);
  return s.t === 'r' ? rotAbout(s.a, s.c, v) : trans(mul(s.a, v));
};
export const chainMat = (steps, S) => steps.reduce((m, s) => mm(m, stepMat(s, S)), ident());
const r5 = (v) => Math.round(v * 1e5) / 1e5, ra = (a) => a.map(r5);
// Two links A-P and P-B that fold about axis n. MA / MB move the two ends. Returns the matrices of the first and second link for each driver value.
export function links(A, B, P, n, us, MA, MB) {
  const l1 = len(sub(P, A)), l2 = len(sub(B, P)), side = Math.sign(dot(cross(sub(B, A), sub(P, A)), n)) || 1, one = [], two = [];
  for (const u of us) {
    const a = mp(MA(u), A), b = mp(MB(u), B), ab = sub(b, a), L = Math.min(len(ab), (l1 + l2) * 0.99999), e = norm(ab), R = MA(u), n0 = [R[0] * n[0] + R[4] * n[1] + R[8] * n[2], R[1] * n[0] + R[5] * n[1] + R[9] * n[2], R[2] * n[0] + R[6] * n[1] + R[10] * n[2]];
    const nn = norm(sub(n0, mul(e, dot(n0, e)))), h = mul(cross(nn, e), side), x = (L * L + l1 * l1 - l2 * l2) / (2 * L), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)), p = add(a, add(mul(e, x), mul(h, y)));
    const nr = norm(sub(n, mul(norm(sub(B, A)), dot(n, norm(sub(B, A))))));
    one.push(frameTo(A, sub(P, A), nr, a, sub(p, a), nn)); two.push(frameTo(B, sub(P, B), nr, b, sub(p, b), nn));
  }
  return [one, two];
}
export const baked = (d, u, m) => ({ d, t: 'b', u: ra(u), m });
const packStep = (s) => (s.t === 'b' ? { d: s.d, t: 'b', u: s.u, q: s.m.flatMap((m) => ra(quat(m))), p: s.m.flatMap((m) => ra([m[12], m[13], m[14]])) } : { ...s, a: ra(s.a), ...(s.c ? { c: ra(s.c) } : {}), ...(s.k !== undefined ? { k: r5(s.k) } : {}) });
// ---- parts: objects with the same motion become one node, one mesh for each material
export const groupParts = (tris, steps, matOf) => { const parts = new Map(); for (const t of tris) { const st = steps.get(t.obj.name) || [], k = JSON.stringify(st.map((s) => (s.t === 'b' ? [s.d, s.m[0], s.m[s.m.length >> 1]] : s))); let p = parts.get(k); if (!p) parts.set(k, (p = { name: st.length ? t.obj.name : 'airframe', steps: st, tris: new Map() })); const m = matOf(t); if (!p.tris.has(m)) p.tris.set(m, []); p.tris.get(m).push(t); } return [...parts.values()]; };
// keep a whole small piece when any of it is seen; cut big hidden faces one by one
export function cull(tris, always) {
  const id = new Map(), up = [], comp = new Set(), find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (const t of tris) { const k = t.p.map((p) => { const s = t.obj.name + p.map((v) => Math.round(v * 2000)).join(); if (!id.has(s)) { id.set(s, up.length); up.push(up.length); } return id.get(s); }); up[find(k[0])] = find(k[1]); up[find(k[1])] = find(k[2]); t.k0 = k[0]; }
  for (const t of tris) { t.c = find(t.k0); if (t.seen) comp.add(t.c); }
  const area = (t) => len(cross(sub(t.p[1], t.p[0]), sub(t.p[2], t.p[0]))) / 2;
  return tris.filter((t) => t.seen || always(t) || (comp.has(t.c) && area(t) < 0.004));
}
// parts: [{ name, steps, tris: Map(material -> triangles) }]; mats: { name: { tex, normal, alpha } }; textures: { name: Buffer(webp) }
export async function writeGLB(file, parts, mats, textures, extras, o = {}) {
  await MeshoptEncoder.ready; await MeshoptDecoder.ready;
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene('scene'), root = doc.createNode(extras.name).setExtras(extras); scene.addChild(root);
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const tx = {}, M = {}; for (const [n, b] of Object.entries(textures)) tx[n] = doc.createTexture(n).setImage(b).setMimeType('image/webp');
  for (const [n, m] of Object.entries(mats)) { const g = (M[n] = doc.createMaterial(n).setRoughnessFactor(0.6).setMetallicFactor(0)); if (m.tex) g.setBaseColorTexture(tx[m.tex]); if (m.normal) g.setNormalTexture(tx[m.normal]); if (m.alpha) g.setAlphaMode('BLEND'); if (m.two) g.setDoubleSided(true); }
  let nt = 0;
  for (const part of parts) {
    const pivot = doc.createNode(part.name); if (part.steps?.length) pivot.setExtras({ steps: part.steps.map(packStep) }); root.addChild(pivot);
    for (const [mat, tris] of part.tris) {
      if (!tris.length) continue; nt += tris.length;
      const P = new Float32Array(tris.length * 9), N = new Float32Array(tris.length * 9), U = new Float32Array(tris.length * 6);
      tris.forEach((t, i) => { for (let k = 0; k < 3; k++) { P.set(t.p[k], i * 9 + k * 3); N.set(t.n[k], i * 9 + k * 3); U.set(t.uv[k], i * 6 + k * 2); } });
      const pr = doc.createPrimitive().setMaterial(M[mat]).setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(P).setBuffer(buf)).setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(N).setBuffer(buf));
      if (mats[mat].tex || mats[mat].uv) pr.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(U).setBuffer(buf));
      if (o.sky) { const S = new Uint8Array(tris.length * 3); tris.forEach((t, i) => S.set(t.sky.map((v) => Math.max(0, Math.min(255, Math.round(Math.sqrt(v / o.sky) * 255)))), i * 3)); pr.setAttribute('_SKY', doc.createAccessor().setType('SCALAR').setArray(S).setNormalized(true).setBuffer(buf)); }
      pivot.addChild(doc.createNode(part.name + ':' + mat).setMesh(doc.createMesh(part.name + ':' + mat).addPrimitive(pr)));
    }
  }
  await doc.transform(weld(), quantize({ quantizePosition: o.pos ?? 16, quantizeNormal: 10, quantizeTexcoord: 14, quantizationVolume: 'mesh' }), reorder({ encoder: MeshoptEncoder, target: 'size' }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization, EXTTextureWebP]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  fs.mkdirSync(new URL('../../assets/aircraft/', import.meta.url), { recursive: true });
  const bin = await io.writeBinary(doc); fs.writeFileSync(file, bin);
  console.log(`${file.split('/').pop()}: ${(bin.length / 1048576).toFixed(2)} MB (textures ${(Object.values(textures).reduce((n, b) => n + b.length, 0) / 1048576).toFixed(2)}), ${nt} triangles, ${parts.reduce((n, p) => n + [...p.tris.values()].filter((l) => l.length).length, 0)} meshes`);
}
