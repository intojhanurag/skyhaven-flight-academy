// A320 exterior: FlightGear A320-family (GPL-2.0) -> assets/aircraft/a320.glb
import path from 'node:path';
import { ROOT, SRC } from './fetch.mjs'; import { readAC } from './ac3d.mjs'; import { readAnims } from './fgxml.mjs';
import { triangles, markSeen, orthoCam, sphere, mp, norm, sub, mul, smoothOut } from './mesh.mjs'; import { chainMat, links, baked, writeGLB, groupParts, cull } from './lib.mjs'; import * as T from './tex.mjs';
const A = path.join(SRC, 'a320-family/Models/'), OUT = path.join(ROOT, 'assets/aircraft/'), DEBUG = process.env.DEBUG;
export const SHIFT = [0, 0.71, 2.23];                                                   // FlightGear origin -> the game's centre of gravity
const dirOf = (v) => [v[1], v[2], v[0]], pt = (v) => { const q = dirOf(v); return [q[0] + SHIFT[0], q[1] + SHIFT[1], q[2] + SHIFT[2]]; };   // FlightGear x aft, y right, z up -> three
const xf = (v) => [-v[2] + SHIFT[0], v[1] + SHIFT[1], v[0] + SHIFT[2]];
const DRIVE = [[/^gear\/gear\[\d\]\/position-norm/, () => ['gear']], [/gear\/door-(nose|left|right)$/, () => ['door']], [/generic\/float\[1\]$/, () => ['steer', 57.29578]], [/^gear\/gear\[(\d)\]\/compression-norm/, (m) => ['comp' + m[1], -1]],
  [/rollspeed-ms/, () => ['wheel', 57.29578]], [/float\[8\]$/, () => ['rudder']], [/float\[9\]$/, () => ['stab']], [/float\[([45])\]$/, () => ['elev']], [/float\[6\]$/, () => ['ailL']], [/float\[7\]$/, () => ['ailR']], [/float\[12\]$/, () => ['flaps']], [/float\[11\]$/, () => ['slats']],
  [/spoiler-([lr]\d)\/final-deg/, (m) => ['sp_' + m[1]]], [/reverser-pos-norm/, () => ['rev']], [/engine\[(\d)\]\/n1/, (m) => ['fan' + (m[1] - 3), 57.29578]], [/landing-light-pos/, () => ['llt']]];
const DROP = /^(FlapL2\.001|Sharklet|navglass\.sharklet|Rat|RatSpinner|RatDoor[LR]\.Inner|Cargo\d\.Inner|CargoDoorActuators|Door[LR]\d\.Inner|DoorHinge.*|ULD45|FlapMechanism.|MLGLockstayActuator.*)$/;

const res = path.join(A, 'Fuselage/res/'), body = readAC(res + 'A320-216.ac'), eng = readAC(res + 'CFM56.ac'), objs = [...body.objs, ...eng.objs].filter((o) => !DROP.test(o.name) && o.s.length), byName = new Map(objs.map((o) => [o.name, o]));
const anims = [...readAnims(A + 'Fuselage/fuselage.xml'), ...readAnims(A + 'Fuselage/a320.cfm.xml')], steps = new Map(objs.map((o) => [o.name, []]));
const LINKED = /^(SideStay[LR]\d|MLGLockStay[LR]\d|NLGDragStrut.*|NLGLockStay\d|NLGTorqueLink\d|MLGTorqueLink[LR]\d|MLGSlaveLink[LR]\d|GearLDoorActuator.*)$/;
for (const a of anims) {
  if (!['rotate', 'translate', 'spin'].includes(a.type) || !a.prop) continue;
  const hit = DRIVE.map(([re, f]) => { const m = a.prop.match(re); return m && f(m); }).find(Boolean); if (!hit) continue;
  const axis = norm(dirOf(a.axis || sub(a.p2, a.p1))), s = { d: hit[0], t: a.type === 'translate' ? 't' : 'r', a: axis };
  if (s.t === 'r') s.c = pt(a.center || a.p1);
  if (a.table) s.tb = a.table; else s.k = hit[1] ?? a.factor ?? 1; if (a['offset-deg']) s.o = a['offset-deg'];
  for (const n of a.objs) if (steps.has(n) && !(LINKED.test(n) && (s.d.startsWith('comp') || /SideStay|GearLDoor/.test(n)))) steps.get(n).push(s);
}
// ---- gear linkages: solved from the hinge points in the XML (FlightGear does it at run time with "locked-track")
const G = Array.from({ length: 33 }, (_, i) => i / 32), CO = Array.from({ length: 13 }, (_, i) => i * 0.05), I0 = () => chainMat([], {}), track = (n, own) => anims.find((a) => a.type === 'locked-track' && a.objs[0] === n && a.elbow && (!own || a.targetName === own));
const gearOf = (n) => (u) => chainMat(steps.get(n), { gear: u });
{ // nose drag strut: upper part on the airframe, lower part on the leg; then the lock stay between them
  const t = track('NLGDragStrutAssembly1'), [m1, m2] = links(pt(t.center), pt(t.target), pt(t.elbow), dirOf(t.lock), G, I0, gearOf('NLGFitting'));
  steps.set('NLGDragStrutAssembly1', [baked('gear', G, m1)]); steps.set('NLGDragStrutAssembly2', [baked('gear', G, m2)]);
  const l = track('NLGLockStay2'), at = (u) => m2[Math.round(u * 32)], [k2, k1] = links(pt(l.center), pt(l.target), pt(l.elbow), dirOf(l.lock), G, at, gearOf('NLGFitting'));
  steps.set('NLGLockStay2', [baked('gear', G, k2)]); steps.set('NLGLockStay1', [baked('gear', G, k1)]);
}
for (const S of ['L', 'R']) {
  const t = track('SideStay' + S + '1', 'MLGFitting' + S), [m1, m2] = links(pt(t.center), pt(t.target), pt(t.elbow), dirOf(t.lock), G, I0, gearOf('MLGFitting' + S));
  steps.set('SideStay' + S + '1', [baked('gear', G, m1)]); steps.set('SideStay' + S + '2', [baked('gear', G, m2)]);
  const l = track('MLGLockStay' + S + '2'), at = (u) => m1[Math.round(u * 32)], [k2, k1] = links(pt(l.center), pt(l.target), pt(l.elbow), dirOf(l.lock), G, at, gearOf('MLGFitting' + S));
  steps.set('MLGLockStay' + S + '2', [baked('gear', G, k2)]); steps.set('MLGLockStay' + S + '1', [baked('gear', G, k1)]);
  // door actuator: turns about the aircraft's long axis to follow the door; the rod slides out
  const d = anims.find((a) => a.type === 'locked-track' && a.objs[0] === `Gear${S === 'L' ? 'Left' : 'Right'}DoorActuator`), door = steps.get('MLGGearDoor' + S), C = pt(d.center), Q = pt(d.target), ang = (p) => Math.atan2(p[1] - C[1], p[0] - C[0]);
  const rot = [], rod = []; for (const u of G) { const q = mp(chainMat(door, { door: u }), Q), e = ((ang(q) - ang(Q)) * 180) / Math.PI; const r = chainMat([{ d: 'x', t: 'r', a: [0, 0, 1], c: C, k: 1 }], { x: e }); rot.push(r); const L0 = Math.hypot(Q[0] - C[0], Q[1] - C[1]), L = Math.hypot(q[0] - C[0], q[1] - C[1]), v = mul(norm(sub(Q, C)), L - L0); rod.push(chainMat([{ d: 'x', t: 'r', a: [0, 0, 1], c: C, k: 1 }, { d: 'y', t: 't', a: v, k: 1 }], { x: e, y: 1 })); }
  steps.set('GearLDoorActuator' + S, [baked('door', G, rot)]); steps.set('GearLDoorActuatorRod' + S, [baked('door', G, rod)]);
}
// torsion links follow the oleo (strut compression, metres)
for (const [up, low, fit, tube, c] of [['NLGTorqueLink1', 'NLGTorqueLink2', 'NLGFittingLower', 'NLGSlidingTubeAxle', 'comp0'], ...['L', 'R'].flatMap((S, i) => [['MLGTorqueLink' + S + '1', 'MLGTorqueLink' + S + '2', 'MLGFitting' + S, 'MLGSlidingTubeAxle' + S, 'comp' + (i + 1)], ['MLGSlaveLink' + S + '1', 'MLGSlaveLink' + S + '2', 'MLGFitting' + S, 'MLGSlidingTubeAxle' + S, 'comp' + (i + 1)]])]) {
  const t = track(up), slide = steps.get(tube).filter((s) => s.d === c), [m1, m2] = links(pt(t.center), pt(t.target), pt(t.elbow), dirOf(t.lock), CO, I0, (u) => chainMat(slide, { [c]: u })), base = steps.get(fit);
  steps.set(up, [...base, baked(c, CO, m1)]); steps.set(low, [...base, baked(c, CO, m2)]);
}
for (const o of objs) { const p = o.parent && byName.get(o.parent.name); if (p && /^SpoilerActuatorRod/.test(o.name)) steps.set(o.name, [...steps.get(p.name), ...steps.get(o.name)]); }

// ---- materials
const WING = /^(Wings|Spoiler[LR]\d|Flap[LR]\d|Aileron.|Fairing..|EngineFairing.|Hstabs|Elevator.)$/;
const matOf = (t) => { const n = t.obj.name, x = t.obj.tex;
  if (x === 'placards.png') return 'placard'; if (n === 'Windsheild') return 'glass'; if (n === 'navglass' || (n === 'Fuselage' && t.mat === 2)) return 'lens';
  if (n === 'WingtipFence') return t.mat === 1 ? 'paint' : 'lens';
  if (x === 'engine-CFM56.png') return /^Intake/.test(n) ? 'lip' : /^FanSpinning/.test(n) ? 'blur' : /^FanL/.test(n) ? 'fan' : /^Pylon/.test(n) ? 'pylon' : /^Exhaust|\.Inner/.test(n) ? 'hot' : 'engine';
  if (/^Slat/.test(n)) return 'slat'; if (WING.test(n)) return 'wing'; if (x === 'Fuse-Main.png') return 'paint'; if (x === 'Static-Elements.png') return 'static'; if (x === 'LandingGears.png') return 'gear'; return 'metal'; };
const moving = (n) => steps.get(n).length > 0;
let tris = triangles(objs, xf, { crease: (o) => (/^(Fuselage|Wings|Engine|Pylon|Intake|Wingtip|Hstabs|Rudder)/.test(o.name) ? 38 : 32), pool: (o) => (moving(o.name) || /^(Static|MLG|NLG)/.test(o.name) ? o.name : 'body|' + o.tex) });
// ---- hidden parts: look from 160 directions with the gear down, half way (doors open) and up with flaps, slats and spoilers out
tris = tris.filter((t) => !(/^FanSpinning/.test(t.obj.name) && t.mat !== 4));            // the fast fan is only the blurred disc
tris = smoothOut(tris, 0.003, (t) => /^(Fuselage|Door[LR]\d|Engine|Intake|Exhaust|Reverser|Pylon|MLGWheels|NLGWheels|Windsheild|Antenna|Cargo\d|Rudder|MLGGearDoor.$|NLG(Fore|Aft).*Door.$)/.test(t.obj.name) && !/Placards|Fairing/.test(t.obj.name));
{ const by = new Map(); for (const t of tris) if (/^Spoiler[LR]\d/.test(t.obj.name)) by.set(t.obj.name, [...(by.get(t.obj.name) || []), t]);      // the underside of a spoiler gets the plain wing paint, the source texture is black there
  for (const l of by.values()) { const area = (t) => { const [a, b, c] = t.p; return (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]); }, top = l.filter((t) => t.n[0][1] > 0.5).sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0], m = [0, 1].map((k) => (top.uv[0][k] + top.uv[1][k] + top.uv[2][k]) / 3); for (const t of l) if (t.n[0][1] < 0.2) t.uv = t.uv.map((u) => [m[0] + (u[0] - t.uv[0][0]) * 0.01, m[1] + (u[1] - t.uv[0][1]) * 0.01]); } }
const POSE = [{ gear: 1, door: 0, comp0: 0.18, comp1: 0.23, comp2: 0.23 }, { gear: 0.6, door: 1, flaps: 1, slats: 1, sp_l1: 45, sp_l2: 45, sp_l3: 45, sp_l4: 45, sp_l5: 45, sp_r1: 45, sp_r2: 45, sp_r3: 45, sp_r4: 45, sp_r5: 45, rev: 1, llt: 1 }];
for (const S of POSE) {
  const cache = new Map(), posed = tris.map((t) => { let m = cache.get(t.obj.name); if (!m) cache.set(t.obj.name, (m = chainMat(steps.get(t.obj.name), S))); return { p: t.p.map((p) => mp(m, p)), src: t }; }).filter((t) => !['placard', 'glass', 'lens', 'blur'].includes(matOf(t.src)));
  for (const d of sphere(160)) markSeen(posed, orthoCam(d, [0, 1, 2], 20), 2048);
  for (const t of posed) if (t.seen) t.src.seen = 1;
}
const n0 = tris.length;
tris = cull(tris, (t) => ['placard', 'glass', 'lens', 'blur'].includes(matOf(t)));
console.log('a320 triangles', n0, '->', tris.length);
const parts = groupParts(tris, steps, matOf);
// strut position at which the tyres touch the game's gear contact points (y = -3.45 with the struts fully extended)
const low = (n, c) => (u) => Math.min(...tris.filter((t) => t.obj.name === n).flatMap((t) => { const m = chainMat(steps.get(n), { gear: 1, [c]: u }); return t.p.map((p) => mp(m, p)[1]); }));
const base = [['NLGWheels', 'comp0'], ['MLGWheelsL', 'comp1'], ['MLGWheelsR', 'comp2']].map(([n, c]) => { const f = low(n, c), a = f(0), b = f(0.2); return Math.round(((-3.45 - a) / (b - a)) * 0.2 * 1e4) / 1e4; });
console.log('strut base', base);

// ---- textures
const cls = (re, t) => tris.filter((q) => q.obj.tex === t && re.test(q.obj.name));
{
  const t = await T.load(res + 'Fuse-Main.png'), F = 'Fuse-Main.png', rest = tris.filter((q) => q.obj.tex === F && !/^(Wings|Spoiler|Flap|Aileron|Fairing|EngineFairing|Slat|Hstabs|Elevator)/.test(q.obj.name));
  T.fill(t, [[904, 153, 976, 174], [904, 431, 976, 452]], [172, 175, 122]);              // registration of a real aircraft
  const m = T.classMap([rest, cls(/^(Wings|Spoiler|Flap|Aileron|Fairing|EngineFairing)/, F), cls(/^Slat/, F), cls(/^(Hstabs|Elevator)/, F)], t.w, t.h);
  T.deprimer(t, m, [[243, 244, 245], [176, 180, 184], [200, 203, 206], [206, 209, 212]], [null, [0.76, 0.775, 0.79], [0.84, 0.85, 0.86], [0.9, 0.91, 0.92]], [[8, 146, 47, 217], [8, 387, 47, 458], [18, 218, 88, 283], [457, 164, 501, 238], [457, 238, 501, 370], [457, 370, 501, 440], [733, 180, 818, 235], [733, 236, 818, 370], [733, 370, 818, 432], [1068, 603, 1375, 895]]);
  if (DEBUG) await T.png(t, path.join(ROOT, 'shots/tex/o-fuse.png'));
  var texs = { skin: await T.webp(t, 4096, { q: 90 }), skinN: await T.webp(await T.load(A + 'Effects/Lightmaps/Fuse-Main-Normal.png'), 4096, { q: 92 }) };
}
{ const t = await T.load(res + 'placards.png'); T.fill(t, [[1155, 60, 1240, 92], [1050, 108, 1110, 126]], [0, 0, 0, 0]); texs.placard = await T.webp(t, 2048, { alpha: true, q: 80 }); }
texs.static = await T.webp(await T.load(res + 'Static-Elements.png'), 2048, { q: 80 });
texs.gear = await T.webp(await T.load(res + 'LandingGears.png'), 2048, { q: 88 });
texs.engine = await T.webp(await T.load(res + 'engine-CFM56.png'), 2048, { q: 90 });
texs.engineN = await T.webp(await T.load(A + 'Effects/Lightmaps/Engine-CFM56-Normal.png'), 2048, { q: 92 });
for (const [k, b] of Object.entries(texs)) console.log('  ', k, (b.length / 1024).toFixed(0), 'KB');
await writeGLB(OUT + 'a320.glb', parts, { paint: { tex: 'skin', normal: 'skinN' }, wing: { tex: 'skin', normal: 'skinN' }, slat: { tex: 'skin', normal: 'skinN' }, static: { tex: 'static' }, gear: { tex: 'gear' }, engine: { tex: 'engine', normal: 'engineN' }, pylon: { tex: 'engine', normal: 'engineN' }, hot: { tex: 'engine' }, lip: { tex: 'engine' }, fan: { tex: 'engine' }, blur: { tex: 'engine', alpha: true }, placard: { tex: 'placard', alpha: true }, glass: {}, lens: { tex: 'skin' }, metal: {} }, texs, { name: 'a320', source: 'FlightGear A320-family, GPL-2.0, see README.md', base, shift: SHIFT });
