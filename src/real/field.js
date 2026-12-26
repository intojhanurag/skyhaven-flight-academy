// The airfield: sharp runway, taxiways and aprons laid over the 3D tiles (report point 6a).
// Pavement layout: OpenStreetMap (ODbL). Runway ends: OurAirports. Nothing is traced from Google imagery.
// How it joins the tiles: a top-view mask texture. Red = pavement: tile pixels are discarded there. Green = airfield: the tile
// ground is pressed flat to y = -0.15 there, with a soft edge. Buildings and trees of the photo mesh stay.
import * as THREE from 'three';
import { Geo, LightSet } from '../world.js';
import { THR_X } from './frame.js';

// The game's own asphalt is darker than the photos around it. Same factor for every pavement.
const PALE = 1.7;
const YEL = [0.82, 0.60, 0.05];

const SOFT = 90;       // the flat ground reaches this far past the pavement, metres

/** osm = assets/real/<ICAO>.json. Adds the pavement to the world and gives the layout back for physics and the map. */
export function createField({ apt, frame, world, look, osm }) {
  const h = (apt.from.h + apt.to.h) / 2, xz = (p) => { const v = frame.local(p[0], p[1], h); return [v.x, v.z]; };
  const R0 = { x1: THR_X - 60, x2: THR_X + frame.length + 60, hw: apt.width / 2 + 7.5 };
  const taxi = osm.taxiways.map((t) => ({ name: t.ref, pts: clean(t.p.map(xz)), w: t.w || 20 })).filter((t) => t.pts.length > 1);
  const aprons = osm.aprons.map((a) => a.map(xz)).filter((a) => a.length > 3);

  // ---- mask
  const all = [...taxi.flatMap((t) => t.pts), ...aprons.flat(), [R0.x1, 0], [R0.x2, 0]];
  const pad = 170 + SOFT, x0 = Math.min(...all.map((p) => p[0])) - pad, x1 = Math.max(...all.map((p) => p[0])) + pad, z0 = Math.min(...all.map((p) => p[1])) - pad, z1 = Math.max(...all.map((p) => p[1])) + pad;
  const N = 4096, sx = N / (x1 - x0), sz = N / (z1 - z0);
  const layer = (n) => { const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d', { willReadFrequently: n < 1024 }); g.scale(n / N, n / N); g.transform(sx, 0, 0, sz, -x0 * sx, -z0 * sz); g.lineJoin = g.lineCap = 'round'; return [c, g]; };
  const poly = (g, p) => { g.beginPath(); p.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](x, z)); g.fill(); };
  const line = (g, p, w) => { g.lineWidth = w; g.beginPath(); p.forEach(([x, z], i) => g[i ? 'lineTo' : 'moveTo'](x, z)); g.stroke(); };
  const pavement = (g, grow) => {
    aprons.forEach((a) => { poly(g, a); if (grow > 0) line(g, [...a, a[0]], grow * 2); });
    taxi.forEach((t) => line(g, t.pts, t.w + grow * 2));
    g.fillRect(R0.x1 - grow, -R0.hw - grow, R0.x2 - R0.x1 + grow * 2, (R0.hw + grow) * 2);
  };
  const [cut, gCut] = layer(N); gCut.fillStyle = gCut.strokeStyle = '#f00'; pavement(gCut, -0.8);
  // airfield area: pavement + 90 m, drawn small and scaled up twice = a soft edge without canvas filters (Safari has none)
  const [flat, gFlat] = layer(256); gFlat.fillStyle = gFlat.strokeStyle = '#0f0'; pavement(gFlat, SOFT);
  const mask = document.createElement('canvas'); mask.width = mask.height = N;
  const g = mask.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
  g.globalCompositeOperation = 'lighter'; g.imageSmoothingQuality = 'high'; g.drawImage(flat, 0, 0, N, N); g.drawImage(cut, 0, 0);
  const tex = new THREE.CanvasTexture(mask); tex.flipY = false; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 8;
  look.tMask.value = tex; look.tBox.value.set(x0, z0, 1 / (x1 - x0), 1 / (z1 - z0)); look.tCut.value = 1;

  // ---- pavement meshes. All at y = 0. Painter's order, no depth write (polygonOffset does nothing with a logarithmic depth buffer).
  const group = new THREE.Group(); group.name = 'airfield';
  const layerMesh = (geo, order, opt, uvM) => {
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ ...opt, depthWrite: false })); m.renderOrder = order;
    m.userData.pale = opt.map ? (opt.map === world.tex.concrete ? 1.35 : PALE) : 1;
    if (uvM) { const p = geo.attributes.position, uv = geo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / uvM, -p.getZ(i) / uvM); }
    group.add(m); return m;
  };
  if (aprons.length) {
    const shapes = aprons.map((a) => new THREE.Shape(a.map(([x, z]) => new THREE.Vector2(x, -z))));
    const ag = new THREE.ShapeGeometry(shapes); ag.rotateX(-Math.PI / 2);
    layerMesh(ag, 0.1, { map: world.tex.concrete }, 7.5);
  }
  const T = new Geo(), Rw = new Geo(), M = new Geo();
  for (const t of taxi) { T.strip(t.pts, t.w, 0, [1, 1, 1]); M.strip(t.pts, 0.35, 0, YEL); }
  Rw.rect(R0.x1, -R0.hw, R0.x2, R0.hw, 0, [0.85, 0.85, 0.85]);
  layerMesh(T.build(), 0.2, { map: world.tex.asphalt, vertexColors: true }, 10);
  layerMesh(M.build(), 0.25, { vertexColors: true }).material.userData.paint = true;
  layerMesh(Rw.build(), 0.3, { map: world.tex.asphalt, vertexColors: true }, 10);
  const pave = [...group.children];                       // index.js sets their brightness: userData.pale x light
  world.group.traverse((m) => { if (m.name === 'runway') { m.renderOrder = 0.4; m.material.depthWrite = false; m.userData.pale = 1.35; pave.push(m); } });
  world.finish(group);
  world.group.add(group);

  // ---- taxiway lamps: blue edge lamps where the edge is not on other pavement, green centreline lamps
  const probe = cut.getContext('2d').getImageData(0, 0, N, N).data;
  const paved = (x, z) => { const i = Math.round((x - x0) * sx), j = Math.round((z - z0) * sz); return probe[(j * N + i) * 4] > 100; };
  const lamps = new LightSet();
  for (const t of taxi) for (const [x, z, dx, dz, k] of walk(t.pts, 30)) {
    if (k % 2) lamps.add(x, 0.12, z, 0.1, 0.55, 0.2, 0.3, 1);
    if (k % 2 === 0) for (const s of [-1, 1]) { const px = x - dz * s * (t.w / 2 + 1.8), pz = z + dx * s * (t.w / 2 + 1.8); if (!paved(px, pz)) lamps.add(px, 0.35, pz, 0.08, 0.16, 0.8, 0.5, 1); }
  }
  world.group.add(lamps.build(world.lightMat));

  // ---- the same layout for physics and the map: taxiways as 2-point pieces (the name on the longest one), aprons with their outline
  const taxiways = taxi.flatMap((t) => {
    const l = t.pts.slice(1).map((b, i) => Math.hypot(b[0] - t.pts[i][0], b[1] - t.pts[i][1])), k = l.indexOf(Math.max(...l));
    return l.map((d, i) => ({ name: i === k && d > 60 ? t.name : '', width: t.w, pts: [t.pts[i], t.pts[i + 1]] }));
  });
  const box = (p) => ({ x1: Math.min(...p.map((q) => q[0])), x2: Math.max(...p.map((q) => q[0])), z1: Math.min(...p.map((q) => q[1])), z2: Math.max(...p.map((q) => q[1])) });
  return {
    pave, taxiways, aprons: aprons.map((pts) => ({ name: '', pts, ...box(pts) })),
    buildings: osm.terminals.map((t) => box(t.map(xz))).map((b) => ({ kind: 'terminal', x: (b.x1 + b.x2) / 2, z: (b.z1 + b.z2) / 2, w: b.x2 - b.x1, d: b.z2 - b.z1, h: 10 })),
  };
}

/** Drop repeated points. */
function clean(p) { return p.filter((a, i) => !i || Math.hypot(a[0] - p[i - 1][0], a[1] - p[i - 1][1]) > 0.3); }
function* walk(p, step) {
  let acc = step / 2, k = 0;
  for (let i = 1; i < p.length; i++) {
    const dx = p[i][0] - p[i - 1][0], dz = p[i][1] - p[i - 1][1], l = Math.hypot(dx, dz);
    for (; acc < l; acc += step) yield [p[i - 1][0] + dx / l * acc, p[i - 1][1] + dz / l * acc, dx / l, dz / l, k++];
    acc -= l;
  }
}
