// Flight decks: FlightGear A320-family and c172p interiors (GPL-2.0) -> assets/aircraft/<type>-cockpit.glb
// Keeps only what the pilot can see, bakes the window light into the vertices. usage: node cockpit.mjs [a320|c172]
import path from 'node:path'; import fs from 'node:fs';
import { ROOT, SRC } from './fetch.mjs'; import { readAC } from './ac3d.mjs'; import { readAnims } from './fgxml.mjs'; import { bakeSky } from './bake.mjs';
import { triangles, markSeen, cubeCam, smoothOut, len, sub, cross, dot } from './mesh.mjs'; import { writeGLB, groupParts } from './lib.mjs'; import * as T from './tex.mjs';
const OUT = path.join(ROOT, 'assets/aircraft/'), only = process.argv[2];
const area = (t) => len(cross(sub(t.p[1], t.p[0]), sub(t.p[2], t.p[0]))) / 2;
const FACES = [[[0, 0, -1], [0, 1, 0]], [[0, 0, 1], [0, 1, 0]], [[1, 0, 0], [0, 1, 0]], [[-1, 0, 0], [0, 1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]]];
// seen triangles, and their neighbours that also face the pilot, so that no pin holes open between them
function visible(tris, eye, always) {
  const K = (p) => p.map((v) => Math.round(v * 1e4)).join(), E = new Set(), edges = (t) => { const k = t.p.map(K); return [0, 1, 2].map((i) => { const a = k[i], b = k[(i + 1) % 3]; return a < b ? a + '|' + b : b + '|' + a; }); };
  for (const t of tris) if (t.seen) for (const e of edges(t)) E.add(e);
  return tris.filter((t) => t.seen || always(t) || (dot(t.fn, sub(eye, t.p[0])) > 0 && edges(t).some((e) => E.has(e))));
}
async function build(type, c) {
  let tris = c.tris(); const n0 = tris.length, block = tris.filter((t) => !c.clear?.(t));
  // the eye point and four points 3 cm around it, six cube faces each
  for (const o of [[0, 0, 0], [0.03, 0.02, 0], [-0.03, 0.02, 0], [0, -0.03, 0.03], [0, 0.03, -0.03]]) for (const [f, u] of FACES) markSeen(tris, cubeCam(c.eye.map((v, i) => v + o[i]), f, u, 0.03), c.res ?? 2048);
  tris = visible(tris, c.eye, (t) => (c.steps.get(t.obj.name) || []).length > 0); console.log(type, 'cockpit triangles', n0, '->', tris.length);
  tris = smoothOut(tris, 0, (t) => area(t) > 0.0015, 4, c.edge ?? 0.13); console.log('  cut for the light bake', tris.length);
  await bakeSky(tris, block, c.wins, c.eye, c.albedo, 96);
  const texs = await c.textures(); for (const [k, b] of Object.entries(texs)) console.log('  ', k, (b.length / 1024).toFixed(0), 'KB');
  await writeGLB(OUT + type + '-cockpit.glb', groupParts(tris, c.steps, c.matOf), c.mats, texs, { name: type + '-cockpit', source: 'FlightGear, GPL-2.0, see README.md', eye: c.eye, wins: c.wins }, { sky: 0.7 });
}
const jobs = {
  a320() {
    const A = path.join(SRC, 'a320-family/Models/'), R = A + 'FlightDeck/res/', D = [-0.00015, 0.71 - 0.09483, 2.23 - 16.47411], xf = (v) => [-v[2] + D[0], v[1] + D[1], v[0] + D[2]];
    const sel = new Set(readAnims(A + 'FlightDeck/a320.flightdeck.xml').filter((a) => a.type === 'select').flatMap((a) => a.objs));
    const KEEP = /^(PFD\d|ND\d|UECAM|LECAM|IESI|MCDU\d|dcduScreen.|fcu_screen|cpit_lamp_cpt|fcu_no_hud\.plug|visor_cpt|ovh_eng_cfm\.plug|Eng\dN1Btn|Eng\dN1Prot|Headset|autoland_light\.plug)$/;      // lamps and lit legends are off
    const DROP = /^hud|\.axis|WindowShade|visor_glass|_glare$|EFB|torch|level\d/i, NOTEX = /fd_glare|glare_sw|hud|ECAM\.png|inop\.png|panelglass/;
    const { objs, mats } = readAC(R + 'fd_complete.ac'), use = objs.filter((o) => o.s.length && !NOTEX.test(o.tex) && !DROP.test(o.name) && (!sel.has(o.name) || KEEP.test(o.name)));
    const stick = (x) => [{ d: 'elevator', t: 'r', a: [1, 0, 0], c: xf([-0.225, 0.055, -x]), k: 12 }, { d: 'aileron', t: 'r', a: [0, 0, 1], c: xf([-0.225, 0.055, -x]), k: -12 }];
    const steps = new Map(use.map((o) => [o.name, o.name === 'sidestick_1' ? stick(-0.865) : o.name === 'sidestick_2' ? stick(0.865) : []]));
    const NAME = { 'fd_main.png': 'main', 'fd_other.png': 'other', 'fd_buttons.png': 'buttons', 'fd_leather.png': 'leather', 'fabric2.png': 'fabric' };
    const matOf = (t) => (t.mat === 26 ? 'glass' : NAME[t.obj.tex] || (t.obj.tex ? 'black' : 'black'));
    const P = [[[-0.80, 1.53, -14.28], [-0.02, 1.49, -14.735], [-0.02, 1.02, -15.18], [-0.90, 1.03, -14.70]]], Q = [[[-1.00, 1.52, -13.93], [-0.825, 1.52, -14.25], [-0.965, 1.02, -14.62], [-1.40, 0.93, -13.92]], [[-1.27, 1.45, -13.30], [-1.04, 1.52, -13.84], [-1.43, 0.93, -13.84], [-1.61, 0.94, -13.30]]];
    const wins = [...P, ...Q].flatMap((w) => [w, w.map(([x, y, z]) => [-x, y, z])]);
    return build('a320', { eye: [-0.45, 1.282, -13.963], wins, steps, matOf, res: 2048, edge: 0.14,
      tris: () => triangles(use, xf, { crease: (o) => Math.max(o.crease, 35) }).filter((t) => t.mat !== 26 && !(t.obj.tex === '' && mats[t.mat].trans > 0.1)), clear: () => false,
      albedo: (t) => ({ main: 0.3, other: 0.22, leather: 0.1, fabric: 0.2, buttons: 0.15, black: 0.05 })[matOf(t)],
      mats: { main: { tex: 'main' }, other: { tex: 'other' }, buttons: { tex: 'buttons' }, leather: { tex: 'leather', normal: 'leatherN' }, fabric: { tex: 'fabric' }, black: {} },
      textures: async () => {
        const m = await T.load(R + 'fd_main.png'); T.fill(m, [[938, 851, 972, 922]], [79, 98, 125]);                       // a maker's name on the overhead panel
        return { main: await T.webp(m, 4096, { q: 82 }), other: await T.webp(await T.load(R + 'fd_other.png'), 4096, { q: 78 }), buttons: await T.webp(await T.load(R + 'fd_buttons.png'), 1024, { q: 82 }), leather: await T.webp(await T.load(R + 'fd_leather.png'), 1024, { q: 80 }), leatherN: await T.webp(await T.load(A + 'Effects/Lightmaps/fd_leather-normal.png'), 1024, { q: 80 }), fabric: await T.webp(T.grey(await T.load(R + 'fabric2.png'), 0.72, 0.8), 64, { q: 90 }) };
      } });
  },
  c172() {
    const A = path.join(SRC, 'c172p/Models/'), I = A + 'Interior/', D = [0, 0.15, -0.05], xf = (v) => [-v[2] + D[0], v[1] + D[1], v[0] + D[2]];
    const DROP = /^(glass_pan|panel_1_glass|Glass$|Needle|Deviation|dome_lighton|baggagedoorinterior.*x|AP\.[LR]\d+\.\d+$)/;
    const use = [...readAC(I + 'Panel/c172sp-panel/c172sp-interior.ac').objs, ...readAC(I + 'Yoke/yoke-fg1000.ac').objs, ...readAC(I + 'Panel/Instruments/mag-compass/mag-compass.ac').objs, ...readAC(A + 'c172-common.ac').objs.filter((o) => /^Panel_0$/.test(o.name))].filter((o) => o.s.length && !DROP.test(o.name));
    for (const side of [0.24, -0.24]) for (const o of readAC(I + 'Pedals/pedals.ac').objs) if (o.s.length) use.push({ ...o, name: o.name + side, v: o.v.map((v) => [v[0] - 0.56, v[1] - 0.61, v[2] + side]) });
    const yoke = (c) => [{ d: 'elevator', t: 't', a: [0, 0, 1], k: 0.075 }, { d: 'aileron', t: 'r', a: [0, 0, 1], c: xf(c), k: -65 }], Y = { L: yoke([-0.347, -0.098, 0.2207]), R: yoke([-0.346, -0.096, -0.2395]) };
    const steps = new Map(use.map((o) => [o.name, /^LeftYoke(Main)?$/.test(o.name) ? Y.L : /^RightYoke(Main)?$/.test(o.name) ? Y.R : []]));
    // the main panel is not in the source (its displays are another FlightGear add-on): a plain plate below the glare shield and two dark displays
    const flat = (name, tex, uv, P, z) => { const o = { name, tex }, n = [0, 0, 1], q = (a, b, c) => ({ p: [a, b, c].map(([x, y]) => [x, y + D[1], z + D[2]]), uv: [uv, uv, uv], n: [n, n, n], fn: n, obj: o, mat: 0 }), out = []; for (let i = 2; i < P.length; i++) out.push(q(P[0], P[i - 1], P[i])); steps.set(name, []); return out; };
    const top = [[-0.475, 0.03], [-0.465, 0.075], [-0.45, 0.10], [-0.42, 0.118], [-0.39, 0.128], [-0.32, 0.142], [-0.2, 0.15], [0, 0.152], [0.2, 0.15], [0.32, 0.142], [0.39, 0.128], [0.42, 0.118], [0.45, 0.10], [0.465, 0.075], [0.475, 0.03]], box = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const extra = [...flat('PanelPlate', 'panel-fg1000.png', [60 / 1400, 640 / 1400], [[0, -0.2], [0.475, -0.2], ...[...top].reverse(), [-0.475, -0.2]], -0.372)];
    extra.push(...flat('FootwellEnd', '', [0, 0], box(-0.6, 0.6, -1.6, 0), -0.8));
    for (const x of [-0.2, 0.155]) extra.push(...flat('Bezel' + x, 'panel-fg1000.png', [1180 / 1400, 700 / 1400], box(x - 0.148, x + 0.148, -0.125, 0.062), -0.362), ...flat('Screen' + x, '', [0, 0], box(x - 0.113, x + 0.113, -0.105, 0.045), -0.36));
    const NAME = { 'interior-fg1000.png': 'trim', 'panel-fg1000.png': 'panel', 'yoke-fg1000.png': 'yoke', 'yoke.png': 'yokeB', 'pedal.png': 'pedal' }, matOf = (t) => NAME[t.obj.tex] || 'black';
    const half = [[[-0.515, 0.42, -0.03], [-0.50, 0.42, 0.72], [-0.52, 0.045, 0.76], [-0.52, 0.045, -0.05]], [[-0.45, 0.36, 0.83], [-0.45, 0.33, 1.40], [-0.51, 0.02, 1.57], [-0.51, 0.02, 0.84]]];
    const wins = [[[-0.47, 0.69, 0.07], [0.47, 0.69, 0.07], [0.50, 0.17, -0.62], [-0.50, 0.17, -0.62]], ...half.flatMap((w) => [w, w.map(([x, y, z]) => [-x, y, z])]), [[-0.42, 0.40, 1.50], [0.42, 0.40, 1.50], [0.42, 0.095, 1.95], [-0.42, 0.095, 1.95]]];
    return build('c172', { eye: [-0.21, 0.465, 0.28], wins, steps, matOf, res: 2048, edge: 0.09,
      tris: () => [...extra, ...smoothOut(triangles(use, xf, { crease: (o) => (/^(chassis|doorint|pilotseat|backseat|LeftYoke$|RightYoke$)/.test(o.name) ? 50 : Math.max(30, Math.min(o.crease, 60))) }), 0.0015, (t) => /^(chassis|doorint|pilotseat|backseat|Pedestal|visor|(Left|Right)Yoke$)/.test(t.obj.name))],
      albedo: (t) => (/^(chassis|visor|windowframe)/.test(t.obj.name) ? 0.62 : { trim: 0.2, panel: 0.07, yoke: 0.06, yokeB: 0.2, pedal: 0.1, black: 0.04 }[matOf(t)]),
      mats: { trim: { tex: 'trim' }, panel: { tex: 'panel' }, yoke: { tex: 'yoke' }, yokeB: { tex: 'yokeB' }, pedal: { tex: 'pedal' }, black: {} },
      textures: async () => {
        const p = await T.load(I + 'Panel/c172sp-panel/panel-fg1000.png'); T.fill(p, [[806, 64, 953, 306]], [38, 52, 84]); T.fill(p, [[722, 38, 800, 188]], [46, 40, 34]);       // printed covers with makers' names in the door pocket
        return { trim: await T.webp(await T.load(I + 'Panel/c172sp-panel/interior-fg1000.png'), 2048, { q: 88 }), panel: await T.webp(p, 2048, { q: 86 }), yoke: await T.webp(await T.load(I + 'Yoke/yoke-fg1000.png'), 1024, { q: 84 }), yokeB: await T.webp(await T.load(I + 'Yoke/yoke.png'), 512, { q: 80 }), pedal: await T.webp(await T.load(I + 'Pedals/pedal.png'), 256, { q: 80 }) };
      } });
  },
};
fs.mkdirSync(OUT, { recursive: true });
for (const [t, f] of Object.entries(jobs)) if (!only || only === t) await f();
