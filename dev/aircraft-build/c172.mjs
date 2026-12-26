// C172P exterior: FlightGear c172p (GPL-2.0) -> assets/aircraft/c172.glb
import path from 'node:path';
import { ROOT, SRC } from './fetch.mjs'; import { readAC } from './ac3d.mjs'; import { readAnims } from './fgxml.mjs';
import { triangles, markSeen, orthoCam, sphere, mp, norm, sub, smoothOut } from './mesh.mjs'; import { chainMat, writeGLB, groupParts, cull } from './lib.mjs'; import * as T from './tex.mjs';
const A = path.join(SRC, 'c172p/Models/'), OUT = path.join(ROOT, 'assets/aircraft/'), DEBUG = process.env.DEBUG;
export const SHIFT = [0, 0.15, -0.05];
// the source wing is 11.32 m wide, the real one 11.0 m: the part outside the strut (1.9 m) is drawn 4.3 % shorter
const warp = (x) => (Math.abs(x) < 1.9 ? x : Math.sign(x) * (1.9 + (Math.abs(x) - 1.9) * 0.9574));
const dirOf = (v) => [v[1], v[2], v[0]], pt = (v) => { const q = dirOf(v); return [warp(q[0]) + SHIFT[0], q[1] + SHIFT[1], q[2] + SHIFT[2]]; }, xf = (v) => [warp(-v[2]) + SHIFT[0], v[1] + SHIFT[1], v[0] + SHIFT[2]];
const KEEP = /^(Antenna_|.*Antenna$|baggagedoor|leftdoor|rightdoor|oildoor|windowframe|airvent|Axle|.*Link$|charniere|Exhaust|fairing|Fuel(Cap|vent)|fuel|fuselage|handle|LeftWheel|RightWheel|NoseWheel|radi|TopLink|vent|Propeller$|Spinner|RearNavLight|rudder|TieDown|glas$|landinglightcover|leftwindow$|rightwindow$|Beacon|elevator|hstab|vstab|courtesyoff|LeftNavLight|RightNavLight|lightlanding|lighttaxi|PitotTube|wing|flaps|leftaileron|rightaileron)/, DROP = /^(BeaconOffX|BeaconOff)$/;
const INT = /^(backseat|carpet|chassis|doorint_|Firewall|pilotseat|visor(left|right)|panel_1_1|Panel-|Pedestal)/;
const ext = readAC(A + 'c172-common.ac').objs.filter((o) => KEEP.test(o.name) && !DROP.test(o.name) && o.s.length), int = readAC(A + 'Interior/Panel/c172sp-panel/c172sp-interior.ac').objs.filter((o) => INT.test(o.name) && o.s.length);
const objs = [...ext, ...int, ...readAC(A + 'c172-common.ac').objs.filter((o) => /^Panel_0$/.test(o.name))], steps = new Map(objs.map((o) => [o.name, []]));
const rise = (deg) => { const a = (deg * Math.PI) / 180; return 0.6752 * Math.sin(a) + 0.4469 * (1 - Math.cos(a)); };     // wheel height for a leg angle: leg pivot and axle from the XML
const DRIVE = [[/(left|right)-aileron-pos-norm/, 'ail'], [/flap-pos-norm/, 'flaps'], [/elevator-pos-norm/, 'elev'], [/rudder-pos-norm/, 'rudder'], [/steer-pos-deg/, 'steer', 57.29578], [/gear\[0\]\/compression-norm/, 'comp0'], [/gear\[1\]\/compression-norm/, 'comp1'], [/gear\[2\]\/compression-norm/, 'comp2']];
for (const a of readAnims(A + 'c172p.xml')) {
  if (!['rotate', 'translate', 'spin'].includes(a.type)) continue;
  let hit = a.prop && DRIVE.find(([re]) => re.test(a.prop)); if (a.type === 'spin') hit = /Wheel$/.test(a.objs[0]) ? [0, 'wheel', 57.29578] : a.objs[0] === 'Propeller' ? [0, 'prop', -57.29578] : a.objs[0] === 'Propeller.Fast' ? [0, 'blur', -57.29578] : null; if (!hit) continue;
  const s = { d: hit[1], t: a.type === 'translate' ? 't' : 'r', a: norm(dirOf(a.axis || sub(a.p2, a.p1))) }; if (s.t === 'r') s.c = pt(a.center || a.p1);
  if (a.table) s.tb = s.d === 'comp0' ? a.table.map(([x, y]) => [x * 0.3, y]) : s.d.startsWith('comp') ? a.table.map(([, y]) => [rise(y), y]) : a.table; else s.k = s.d === 'comp0' ? 1 : hit[2] ?? a.factor ?? 1;     // strut travel in metres
  for (const n of a.objs) if (steps.has(n) && !(a.objs[0] === 'Propeller.Fast' && n === 'Spinner')) steps.get(n).push(s);
}
const matOf = (t) => { const n = t.obj.name, x = t.obj.tex;
  if (int.includes(t.obj)) return x === 'panel-fg1000.png' ? 'cabinPanel' : 'cabin'; if (n === 'Panel_0') return 'black';
  if (/^(glas|landinglightcover|leftwindow|rightwindow)/.test(n)) return 'glass'; if (n === 'Propeller.Fast') return 'blur'; if (n === 'Propeller') return 'prop'; if (t.mat === 5) return 'black'; if (t.mat === 2) return 'lens';
  if (x === 'tail.png') return 'tail'; if (x === 'wing.png') return /^courtesy/.test(n) ? 'parts' : 'wing'; if (/Wheel$|WheelBrake/.test(n)) return 'tyre'; if (/^Exhaust|exhausthole/.test(n)) return 'metal'; if (/handle/.test(n)) return 'chrome';
  return /^(fuselage$|fuselage_cow|leftdoor$|rightdoor$|baggagedoorexterior|fairing|oildoor|airvent$|vent$|Spinner|.*WheelStrut|wing_0)/.test(n) ? 'paint' : 'parts'; };
const SHELL = /^(fuselage$|fuselage_cow|leftdoor$|rightdoor$|baggagedoorexterior|vstab|hstab|wing_|rudder_1|elevator|.*aileron|flaps|oildoor)/;
let tris = triangles(objs, xf, { crease: (o) => (SHELL.test(o.name) ? 40 : 45), pool: (o) => (/^(fuselage$|fuselage_cow|leftdoor$|rightdoor$|baggage|oildoor|vstab)/.test(o.name) ? 'body' : /^wing_/.test(o.name) ? 'wing' : o.name) });
tris = smoothOut(tris, 0.0012, (t) => !/^cabin/.test(matOf(t)) && !['parts', 'black', 'glass'].includes(matOf(t)));
const n0 = tris.length, free = (t) => ['glass', 'lens', 'blur'].includes(matOf(t));
for (const S of [{}, { flaps: 1, ail: 1, elev: 1 }]) { const mats = new Map(), posed = tris.map((t) => { let m = mats.get(t.obj.name); if (!m) mats.set(t.obj.name, (m = chainMat(steps.get(t.obj.name), S))); return { p: t.p.map((p) => mp(m, p)), src: t }; }).filter((t) => !free(t.src)); for (const d of sphere(160)) markSeen(posed, orthoCam(d, [0, 0.2, 2], 5.9), 2048); for (const t of posed) if (t.seen) t.src.seen = 1; }
tris = cull(tris, free); console.log('c172 triangles', n0, '->', tris.length);
const parts = groupParts(tris, steps, matOf);
const base = [['NoseWheel', 'comp0'], ['LeftWheel', 'comp1'], ['RightWheel', 'comp2']].map(([n, c]) => { const low = (u) => Math.min(...tris.filter((t) => t.obj.name === n).flatMap((t) => { const m = chainMat(steps.get(n), { [c]: u }); return t.p.map((p) => mp(m, p)[1]); })); let u = 0; for (let i = 0; i < 6; i++) u += (-1.18 - low(u)) * 0.9; return Math.round(u * 1e4) / 1e4; }); console.log('strut base', base);
// ---- textures: blue stripes, a real registration and the maker's marks come out; panel lines and rivets stay
const cls = (x) => tris.filter((t) => t.obj.tex === x), texs = {};
{ const t = await T.load(A + 'fuselage.png'); T.fill(t, [[905, 200, 1078, 254], [208, 956, 380, 1010], [685, 5, 729, 49], [338, 826, 495, 912]], [250, 250, 250]);
  T.whitePaint(t, T.classMap([cls('fuselage.png')], t.w, t.h, 6), [[0, 0, 320, 130], [557, 3, 684, 50], [730, 3, 775, 50], [590, 52, 885, 82], [0, 335, 1290, 456], [1305, 305, 1400, 1075], [950, 655, 1172, 872], [22, 697, 345, 815], [340, 687, 690, 825], [20, 815, 337, 930], [500, 836, 625, 895], [1158, 5, 1345, 190], [890, 1170, 970, 1390], [1140, 1108, 1332, 1367]], { floor: 0.5, lines: [[330, 164, 1300, 262], [100, 926, 965, 1016]], flat: [[420, 200, 760, 262], [540, 955, 870, 1012]], clean: [[345, 148, 503, 172], [430, 236, 490, 260], [600, 212, 616, 232], [622, 212, 640, 232], [740, 976, 779, 1002], [790, 992, 862, 1012], [788, 895, 944, 926], [525, 156, 640, 170], [645, 905, 770, 925]] });
  if (DEBUG) await T.png(t, path.join(ROOT, 'shots/tex/o-c-fus.png')); texs.skin = await T.webp(t, 2048, { q: 92 }); }
{ const t = await T.load(A + 'tail.png'); T.fill(t, [[765, 55, 812, 100], [650, 190, 742, 215], [140, 625, 186, 670], [210, 760, 302, 782]], [246, 246, 246]); T.whitePaint(t, T.classMap([cls('tail.png')], t.w, t.h, 6), [], { floor: 0.7, flat: [[0, 195, 880, 330], [90, 770, 940, 890]] }); if (DEBUG) await T.png(t, path.join(ROOT, 'shots/tex/o-c-tail.png')); texs.tail = await T.webp(t, 2048, { q: 90 }); }
{ const t = await T.load(A + 'wing.png'); T.fill(t, [[112, 98, 186, 345], [112, 1050, 186, 1300], [435, 15, 615, 52], [430, 1345, 608, 1388], [30, 510, 45, 610], [272, 510, 292, 610]], [250, 250, 250]); T.whitePaint(t, T.classMap([cls('wing.png')], t.w, t.h, 6), [[1130, 18, 1382, 625], [1215, 1215, 1400, 1400]], { floor: 0.5 }); if (DEBUG) await T.png(t, path.join(ROOT, 'shots/tex/o-c-wing.png')); texs.wing = await T.webp(t, 2048, { q: 90 }); }
for (const [k, f, s] of [['skinN', 'fuselage-normal.png', 2048], ['tailN', 'tail-normal.png', 2048], ['wingN', 'wing-normal.png', 2048]]) texs[k] = await T.webp(await T.load(A + f), s, { q: 92 });
texs.cabin = await T.webp(await T.load(A + 'Interior/Panel/c172sp-panel/interior-fg1000.png'), 1024, { q: 74 }); texs.cabinPanel = await T.webp(await T.load(A + 'Interior/Panel/c172sp-panel/panel-fg1000.png'), 512, { q: 70 });
for (const [k, b] of Object.entries(texs)) console.log('  ', k, (b.length / 1024).toFixed(0), 'KB');
const two = true;
await writeGLB(OUT + 'c172.glb', parts, { paint: { tex: 'skin', normal: 'skinN', two }, parts: { tex: 'skin', two }, tyre: { tex: 'skin', two }, metal: { tex: 'skin', two }, prop: { tex: 'skin', two }, wing: { tex: 'wing', normal: 'wingN', two }, tail: { tex: 'tail', normal: 'tailN', two }, black: { two }, chrome: { two }, lens: {}, glass: { two }, blur: { uv: true, alpha: true, two }, cabin: { tex: 'cabin', two }, cabinPanel: { tex: 'cabinPanel', two } }, texs, { name: 'c172', source: 'FlightGear c172p, GPL-2.0, see README.md', base, shift: SHIFT });
