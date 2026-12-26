// The instrument panels: route on the map, altimeter setting, failure flags. Fixed data (dev/instruments-fixture.js), no game.
// URL=http://localhost:8080/ OUT=/abs/dir W=1440 H=460 node cdp.mjs instruments.mjs      BASE=<older src/instruments.js>: without the new data the picture must be the same, pixel by pixel. SHOTS=1: also all pictures.
import { readFileSync, existsSync, mkdirSync } from 'node:fs';

const LIB = `
  const { panel, make, createPanel } = window.__inst; window.__hold = true;
  const { MOMENTS, FAILS, CASES, moment } = await import('/dev/instruments-fixture.js');
  const cv = document.getElementById('panel'), NM = 1852, dpr = devicePixelRatio, P = CanvasRenderingContext2D.prototype;
  // every text of the map screen in its 440 x 400 units (upright text only; the numbers of the rose are turned), and the route lines
  const K = (innerHeight - 2 * Math.max(5, Math.round(innerHeight * 0.03))) / 400;
  window.__orig ??= { fillText: P.fillText, stroke: P.stroke, moveTo: P.moveTo, lineTo: P.lineTo, beginPath: P.beginPath };
  const O = window.__orig;
  const record = (d, target = panel) => {
    const all = [], lines = []; let path = [];
    P.fillText = function (s, x, y) { const m = this.getTransform(); all.push({ s: String(s), x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f, k: m.a, turned: Math.abs(m.b) > 1e-6, px: parseFloat(/([\\d.]+)px/.exec(this.font)[1]), al: this.textAlign, base: this.textBaseline, col: this.fillStyle }); return O.fillText.call(this, s, x, y); };
    P.beginPath = function () { path = []; return O.beginPath.call(this); };
    for (const k of ['moveTo', 'lineTo']) P[k] = function (x, y) { const m = this.getTransform(); path.push([m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f]); return O[k].call(this, x, y); };
    P.stroke = function () { lines.push({ col: this.strokeStyle, w: this.lineWidth, p: path }); return O.stroke.call(this); };
    try { target.draw(d); } finally { Object.assign(P, O); }
    return { all, lines };
  };
  // the map screen: found by the position of its dashed text "TAS"/"GS", so compute it as createPanel does
  const h = cv.clientHeight, w = cv.clientWidth, pad = Math.max(5, Math.round(h * 0.03)), gap = Math.max(10, Math.round(h * 0.035)), units = 1320 / 400 + 0.2;
  let sh = h - 2 * pad; if (sh * units + 3 * gap > w - 2 * pad) sh = (w - 2 * pad - 3 * gap) / units; const k = sh / 400;
  const xs = []; { let x = (w - (sh * units + 3 * gap)) / 2 + sh * 0.2 + gap; for (const u of [500, 440, 380]) { xs.push(Math.round(x)); x += u * k + gap; } } const y0 = Math.round((h - sh) / 2);
  const onScreen = (r, i) => r.all.filter((t) => t.x >= xs[i] * dpr && t.x < (xs[i] + [500, 440, 380][i] * k) * dpr + 1).map((t) => { const X = (t.x / dpr - xs[i]) / k, Y = (t.y / dpr - y0) / k, ww = t.s.length * t.px * 0.62, xl = t.al === 'center' ? X - ww / 2 : t.al === 'right' ? X - ww : X, top = t.base === 'alphabetic' ? Y - t.px * 0.74 : Y - t.px * 0.37; return { ...t, X, Y, x0: xl, x1: xl + ww, y0: top, y1: top + t.px * 0.74 }; });
  const mapText = (d) => onScreen(record(d), 1), has = (l, s) => l.some((t) => t.s === s), txt = (d, i) => onScreen(record(d), i).map((t) => t.s);
  const pixels = (i) => { const c = cv.getContext('2d'); return c.getImageData(Math.round(xs[i] * dpr), Math.round(y0 * dpr), Math.round([500, 440, 380][i] * k * dpr), Math.round(400 * k * dpr)); };
  const isRoute = (D, i) => Math.abs(D[i] - 255) < 40 && Math.abs(D[i + 1] - 106) < 40 && Math.abs(D[i + 2] - 213) < 40;
  const FIX = /^(KOVAN|RIDGO|TORVA|PELUN|SARIK|ELVIN|NORVA|WESKO|SARNO|OSTWICK|SARN|JOIN|XWIND|DWIND|BASE|FINAL|CLIMB|RW\\d\\d|T\\/D|VS[KVM][HY])$/;
`;

export default async (p) => {
  const U = process.env.URL || 'http://localhost:8080/'; if (process.env.OUT) mkdirSync(process.env.OUT, { recursive: true });
  let bad = 0; const ok = (name, good, info = '') => { if (!good) bad++; console.log(good ? 'ok  ' : 'FAIL', name, good && typeof info !== 'string' ? '' : typeof info === 'string' ? info : JSON.stringify(info)); };
  const open = async (q) => { await p.send('Page.navigate', { url: `${U}dev/test-instruments.html?still&full&${q}` }); for (let i = 0; i < 300; i++) { await p.wait(200); const r = await p.send('Runtime.evaluate', { expression: '!!window.__inst', returnByValue: true }); if (r.result?.result?.value) return; } throw new Error('test page not ready'); };
  const run = (js) => p.eval(LIB + js);
  await open('case=cruise'); await p.wait(400);

  // ---------------- 1. the route on the map
  let r = await run(`const d = make('a320', 'cruise', 2.6), l = mapText(d), R = record(d).lines.filter((x) => x.col === '#ff6ad5' && Math.abs(x.w - 3) < 1e-9).at(-1), at = (q) => [(q[0] / dpr - xs[1]) / k, (q[1] / dpr - y0) / k];
    const diamonds = record(d).lines.filter((x) => x.col === '#ff6ad5' && x.p.length === 4).map((x) => at([x.p[1][0] - 5 * k * dpr, x.p[1][1]]));
    return { ahead: 214 - diamonds[0][1], side: diamonds[0][0] - 220, texts: l.filter((t) => !t.turned).map((t) => t.s), torva: l.filter((t) => t.s === 'TORVA').map((t) => [t.px, Math.round(t.X), Math.round(t.Y)]), tod: d.route.todNm, line: R.p.map(at) };`);
  ok('TORVA at 13.3 NM is 93 px ahead at range 20', Math.abs(r.ahead - 93.1) < 0.5 && Math.abs(r.side) < 0.5, `${r.ahead.toFixed(2)} px`);
  ok('read-outs of the cruise', ['158°', 'GS 325', 'NAV', 'TORVA', '13.3 NM', '02:27', '20NM', 'T/D', 'RIDGO'].every((s) => r.texts.includes(s)), r.texts.join(' | '));
  ok('next fix at (430,19), 17 px', r.torva.some((t) => t[0] === 17 && t[1] === 430 && t[2] === 19), JSON.stringify(r.torva));
  ok('T/D is 16.5 NM ahead', Math.abs(r.tod - 16.5) < 0.1, r.tod.toFixed(2));

  r = await run(`const out = [];
    for (const m in MOMENTS) for (const range of [2, 5, 10, 20, 40]) {
      const d = make('', m, 2.6, { range }); if (!(d.route.todNm > 0)) { if (has(mapText(d), 'T/D')) out.push(m + range + ': T/D after it was passed'); continue; }
      const rec = record(d), g = rec.lines.filter((x) => x.col === '#33d6ff' && x.p.length === 3 && x.p[0][1] === x.p[2][1] && x.p[1][1] > x.p[0][1] && x.p[1][0] > xs[1] * dpr && x.p[1][0] < xs[2] * dpr).map((x) => [(x.p[1][0] / dpr - xs[1]) / k, (x.p[1][1] / dpr - y0) / k - 6]);
      const s = 140 / (range * NM), a = d.map.hdg * Math.PI / 180, S = (q) => { const dx = q[0] - d.map.x, dz = q[1] - d.map.z; return [220 + s * (dx * Math.cos(a) + dz * Math.sin(a)), 214 + s * (-dx * Math.sin(a) + dz * Math.cos(a))]; };
      const want = S(d.map.tod), inside = Math.hypot(want[0] - 220, want[1] - 214) < 132, got = g.find((q) => Math.hypot(q[0] - want[0], q[1] - want[1]) < 1);
      if (inside !== !!got) out.push(m + range + ': ' + JSON.stringify({ want, g }));
      let best = 1e9; const pts = d.map.route.map(S); for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], bx = pts[i][0] - ax, by = pts[i][1] - ay, u = Math.max(0, Math.min(1, ((want[0] - ax) * bx + (want[1] - ay) * by) / (bx * bx + by * by || 1))); best = Math.min(best, Math.hypot(ax + bx * u - want[0], ay + by * u - want[1])); }
      if (best > 0.5) out.push(m + range + ': T/D is not on the line ' + best);
    } return out;`);
  ok('T/D is on the route, at the same place as map.tod, and goes away when passed', !r.length, r);

  // ---------------- 2. labels: many places, headings and ranges
  r = await run(`const out = []; let n = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const routes = Object.keys(MOMENTS), hide = {};
    for (let i = 0; i < 2400 && out.length < 12; i++) {
      const name = routes[i % routes.length], M = MOMENTS[name], legs = M.type === 'a320' ? 6 : 8, leg = 1 + Math.floor(rnd() * legs), o = { leg, left: rnd() ** 2 * 14, off: (rnd() - 0.5) * 3000, turn: (rnd() - 0.5) * (rnd() < 0.3 ? 360 : 20), range: [0.5, 1, 2, 5, 10, 20, 40][Math.floor(rnd() * 7)], loc: false };
      const d = moment(name, 2.6, o); if (rnd() < 0.3) d.map.traffic = [{ x: d.map.x + rnd() * 9000, z: d.map.z - rnd() * 9000, altFt: d.alt + 700, name: 'SKY 9' }];
      const l = mapText(d).filter((t) => !t.turned), names = l.filter((t) => FIX.test(t.s) && !(t.px === 17)), where = name + JSON.stringify(o); n++;
      const inner = l.filter((t) => Math.hypot((t.x0 + t.x1) / 2 - 220, (t.y0 + t.y1) / 2 - 214) < 150);
      for (const t of names) {
        if (t.x0 < 238 && t.x1 > 202 && t.y0 < 232 && t.y1 > 196) out.push(where + ': ' + t.s + ' on the aircraft');
        if (Math.max(...[[t.x0, t.y0], [t.x1, t.y0], [t.x0, t.y1], [t.x1, t.y1]].map(([x, y]) => Math.hypot(x - 220, y - 214))) > 140) out.push(where + ': ' + t.s + ' on the compass');
        for (const u of inner) if (u !== t && t.x0 < u.x1 && t.x1 > u.x0 && t.y0 < u.y1 && t.y1 > u.y0) out.push(where + ': ' + t.s + ' on ' + u.s);
      }
      const outer = l.filter((t) => !inner.includes(t)); for (const a of outer) { if (a.x0 < 0 || a.x1 > 440 || a.y0 < 0 || a.y1 > 400) out.push(where + ': clipped ' + a.s); for (const b of outer) if (a !== b && a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0) out.push(where + ': ' + a.s + ' on ' + b.s); }
    } return { n, out };`);
  ok(`${r.n} random places: no name on the aircraft, the compass or another text, nothing clipped`, r.n > 2000 && !r.out.length, r.out.slice(0, 6));

  // ---------------- 3. clipped to the compass circle
  r = await run(`const out = [];
    for (const m in MOMENTS) for (const range of [0.5, 1, 2, 5, 10, 20, 40]) {
      const d = make('', m, 2.6, { range }); d.route = null; d.ils = null; d.trk = null; panel.draw(d);
      const im = pixels(1), W = im.width; let n = 0, inside = 0;
      for (let y = 0; y < im.height; y++) for (let x = 0; x < W; x++) if (isRoute(im.data, (y * W + x) * 4)) { if (Math.hypot(x / k / dpr - 220, y / k / dpr - 214) > 141.5) n++; else inside++; }
      if (n || (!inside && Math.abs(MOMENTS[m].off || 0) < range * NM)) out.push([m, range, n, inside]);
    } return out;`);
  ok('the route stays in the circle at every range', !r.length, r);

  // ---------------- 4. the same place in two airport frames: the same picture
  r = await run(`const out = [];
    for (const m of ['cruise', 'descent']) for (const range of [5, 10]) {
      const im = ['VSKH', 'VSVH'].map((frame) => { panel.draw(make('', m, 2.6, { range, frame })); return pixels(1).data; }); let worst = 0, n = 0;
      for (let i = 0; i < im[0].length; i++) { const e = Math.abs(im[0][i] - im[1][i]); if (e > worst) worst = e; if (e > 3) n++; }
      if (worst > 3) out.push([m, range, worst, n]);
    }
    for (const m of ['ridgo', 'cruise', 'descent', 'sarn']) for (const range of [20, 40]) {
      const [a, b] = ['VSKH', m === 'sarn' ? 'VSMY' : 'VSVH'].map((frame) => { const R = record(make('', m, 2.6, { range, frame })).lines.filter((x) => x.col === '#ff6ad5' && Math.abs(x.w - 3) < 1e-9); return R.map((x) => x.p); });
      if (!a.length || JSON.stringify(a.flat(2).map((v) => Math.round(v * 20))) !== JSON.stringify(b.flat(2).map((v) => Math.round(v * 20)))) { const e = Math.max(...a.flat(2).map((v, i) => Math.abs(v - b.flat(2)[i]))); if (!(e < 0.05)) out.push([m, range, e]); }
    } return out;`);
  ok('a change of the airport frame moves nothing', !r.length, r);

  // ---------------- 5. NAV and GPS only while the autopilot follows the plan
  r = await run(`const both = (m, f) => { const d = make('', m, 2.6); f(d); return [...txt(d, 0), ...txt(d, 1)].filter((s) => s === 'NAV' || s === 'GPS').length; };
    return { a: both('cruise', () => {}), c: both('sarn', () => {}), aHdg: both('cruise', (d) => { d.route.nav = false; d.ap.lat = 'HDG'; }), stale: both('cruise', (d) => { d.route.nav = false; }), off: both('cruise', (d) => { d.ap.on = false; d.fd = null; }), cHdg: both('sarn', (d) => { d.route.nav = false; }), loc: both('ils', (d) => { d.route.nav = true; }), none: both('cruise', (d) => { delete d.route; }) };`);
  ok('NAV / GPS: two places when coupled, none when not', r.a === 2 && r.c === 2 && [r.aHdg, r.stale, r.off, r.cHdg, r.loc, r.none].every((n) => n === 0), JSON.stringify(r));
  r = await run(`const d = make('', 'sarn', 2.6), l = mapText(d).map((t) => t.s); d.gs = 4; const s = mapText(d).map((t) => t.s); d.gs = 100; d.route.ete = null; const z = mapText(d).map((t) => t.s); return { l, s, z };`);
  ok('Garmin line DTK DIS ETE', r.l.includes('DTK 092°   DIS 11.7 NM   ETE 06:42'), r.l.find((s) => /DTK/.test(s)));
  ok('no time below 5 knots or without a time', [r.s, r.z].every((l) => !l.some((s) => /^\d\d:\d\d$/.test(s)) && l.some((s) => s.endsWith('ETE --:--'))));

  // ---------------- 6. altimeter setting
  r = await run(`const at = (type, m, f) => { const d = make('', m, 2.6); f(d); return onScreen(record(d), 0).filter((t) => /QNH|STD|^FL|^10[13]\\d$|^1016$/.test(t.s)).map((t) => [t.s, Math.round(t.X), Math.round(t.Y), t.px]); };
    return { a: at('', 'dep', (d) => { d.qnh = 1030; }), aStd: at('', 'cruise', () => {}), g: at('', 'sarn', (d) => { d.qnh = 1030; }), gStd: at('', 'sarn', (d) => { d.std = true; }) };`);
  const at = (l, s, x, y, px) => l.some((t) => t[0] === s && t[1] === x && t[2] === y && t[3] === px);
  ok('A320 QNH 1030 at its place', at(r.a, 'QNH', 368, 344, 12) && at(r.a, '1030', 398, 344, 15), JSON.stringify(r.a));
  ok('A320 STD alone, flight level', at(r.aStd, 'STD', 402, 344, 15) && !r.aStd.some((t) => /QNH|1013/.test(t[0])) && r.aStd.some((t) => t[0] === 'FL110'), JSON.stringify(r.aStd));
  ok('Garmin QNH 1030 and STD at their place', at(r.g, 'QNH 1030', 401, 256, 12) && at(r.gStd, 'STD', 401, 256, 12), JSON.stringify([r.g, r.gStd]));
  r = await run(`const seen = (f) => { const l = [0.1, 0.6].map((t) => { const d = make('', 'cruise', t); f(d); return txt(d, 0).some((s) => s === 'STD' || s === 'QNH'); }); return l[0] && l[1] ? 'steady' : 'pulse'; };
    return [seen(() => {}), seen((d) => { d.std = false; }), seen((d) => { d.alt = 8000; }), seen((d) => { d.alt = 8000; d.std = false; }), seen((d) => { d.route = null; d.std = false; })];`);
  ok('the setting pulses only on the wrong side of 10,000 ft, on a route', r.join() === 'steady,pulse,pulse,steady,steady', r.join());

  // ---------------- 7. failures
  r = await run(`const T = (m, fail) => [0, 1, 2].map((i) => txt(make('', m, 2.6, { fail }), i)), res = {};
    for (const f in FAILS.a320) res['a.' + f] = T('ils', f); for (const f in FAILS.c172) res['c.' + f] = T('sarn', f); return res;`);
  const see = (key, screen, yes, no = []) => ok(`${key}: ${yes.join(', ') || 'nothing new'}${no.length ? '; not ' + no.join(', ') : ''}`, yes.every((s) => r[key][screen].includes(s)) && no.every((s) => !r[key][screen].includes(s)), r[key][screen]);
  see('a.speedLost', 0, ['SPD'], ['ALT', 'ATT']); see('a.speedWrong', 0, ['SPD', 'LIM', '300']); see('a.adc', 0, ['SPD', 'ALT', 'V/S'], ['ATT']); see('a.static', 0, ['ALT', 'V/S'], ['SPD']);
  see('a.ahrs', 0, ['ATT', 'HDG']); see('a.ahrs', 1, ['HDG', 'MAP NOT AVAIL'], ['T/D']); see('a.cabin', 2, ['CAB ALT', '12350', '+4800', '0.9', 'CAB PR EXCESS CAB ALT']); see('a.brakesHot', 2, ['285', '410', 'BRAKES HOT']); see('a.gravity', 2, ['GRVTY']);
  see('a.ta', 1, ['+02']); see('a.raClimb', 1, ['-03']);
  see('c.wrongTank', 2, ['SEL LEFT', '0.2', '22.1', 'LOW FUEL L']); see('c.rightTank', 2, ['SEL RIGHT']); see('c.shutoff', 2, ['SHUTOFF'], ['SEL BOTH']); see('c.lowVolts', 2, ['23.6', '-18', 'LOW VOLTS']);
  see('c.ahrs', 0, ['ATTITUDE', 'HDG'], ['AIRSPEED', 'ALTITUDE']); see('c.ahrs', 1, ['TRACK UP']); see('c.adc', 0, ['AIRSPEED', 'ALTITUDE', 'VERT SPEED']); see('c.pitot', 0, ['AIRSPEED'], ['ALTITUDE']); see('c.static', 0, ['ALTITUDE'], ['AIRSPEED']); see('c.magneto', 2, ['1980']);
  r = await run(`const band = (tc) => { const d = make('', 'cruise', 2.6); d.vs = 0; d.tcas = tc; panel.draw(d); const im = pixels(0), col = (fpm) => { const a = Math.abs(fpm), dy = a <= 1000 ? a * 0.05 : a <= 2000 ? 50 + (a - 1000) * 0.028 : 78 + (a - 2000) * 0.0055, i = (Math.round((210 - Math.sign(fpm) * dy) * k * dpr) * im.width + Math.round(468 * k * dpr)) * 4, [x, y, z] = im.data.slice(i, i + 3); return x > 200 && y < 90 ? 'R' : y > 200 && x < 90 ? 'G' : '-'; }; return [-4000, -1750, -1200, -300, 300, 1200, 1750, 4000].map(col).join(''); };
    return [band(null), band({ ra: 'climb', vsMin: 1500, vsMax: 2000 }), band({ ra: 'descend', vsMin: -2000, vsMax: -1500 }), band({ sense: 1, vsT: 1500, t0: 3 }), band({ sense: -1, vsT: -1500, t0: 3 }), band({ ra: null, intruder: { x: 0, z: 0 } })];`);
  ok('TCAS bands on the vertical speed scale, new and old data', r.join() === '--------,RRRRRRG-,-GRRRRRR,RRRRRRG-,-GRRRRRR,--------', r.join());

  // ---------------- 8. without the new data: the picture of before
  const base = process.env.BASE || new URL('../../../base10/src/instruments.js', import.meta.url).pathname;
  if (existsSync(base)) {
    const code = readFileSync(base, 'utf8').replaceAll("'./airport.js'", `'${U}src/airport.js'`);
    r = await run(`const old = await import(URL.createObjectURL(new Blob([${JSON.stringify(code)}], { type: 'text/javascript' })));
      const c2 = document.createElement('canvas'); c2.style.cssText = cv.style.cssText + ';visibility:hidden'; document.body.append(c2); const before = old.createPanel(c2), out = []; panel.resize();      // resize: the lamps were drawn before the font was there
      
      for (const type of ['a320', 'c172']) for (const kase of CASES) {
        const d = make(type, kase, 2.6); if (d.map) d.map.route = kase === 'takeoff' ? [] : d.map.route?.length ? [] : d.map.route; panel.draw(d); before.draw(d);
        const A = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height), B = c2.getContext('2d').getImageData(0, 0, cv.width, cv.height), rects = {};
        for (let i = 0; i < A.data.length; i += 4) if (A.data[i] !== B.data[i] || A.data[i + 1] !== B.data[i + 1] || A.data[i + 2] !== B.data[i + 2]) { const x = (i / 4) % A.width / dpr, y = Math.floor(i / 4 / A.width) / dpr, n = x > xs[2] ? 2 : x > xs[1] ? 1 : 0, X = (x - xs[n]) / k, Y = (y - y0) / k, q = rects[n] ??= [1e9, 1e9, -1e9, -1e9]; q[0] = Math.min(q[0], X); q[1] = Math.min(q[1], Y); q[2] = Math.max(q[2], X); q[3] = Math.max(q[3], Y); }
        const keys = Object.keys(rects), fine = !keys.length || (d.type !== 'a320' && keys.join() === '0' && rects[0][0] >= 366 && rects[0][1] >= 247 && rects[0][2] <= 437 && rects[0][3] <= 265);
        if (!fine) out.push([type, kase, rects]);
      } c2.remove(); return out;`);
    ok('no route data: the same pixels as before (the Garmin: except the field "QNH 1013")', !r.length, r);
  } else console.log('--   older instruments.js not found: comparison skipped (set BASE)');

  // ---------------- 9. cost of one picture
  // the best of 12 short runs each, in turn: other programs make the machine slow for a moment, never fast
  r = await run(`const time = (d) => { const t = performance.now(); for (let i = 0; i < 25; i++) panel.draw(d); cv.getContext('2d').getImageData(0, 0, 1, 1); return (performance.now() - t) / 25; }; const a = make('', 'cruise', 2.6), b = structuredClone(a); b.map.route = []; delete b.route; let x = 1e9, y = 1e9; for (let i = 0; i < 12; i++) { x = Math.min(x, time(b)); y = Math.min(y, time(a)); } return [x, y];`);
  ok('the route costs little time', r[1] < r[0] * 1.5 + 0.3, `${r[0].toFixed(2)} ms without, ${r[1].toFixed(2)} ms with the route`);
  const logs = p.logs.filter((x) => !/favicon/.test(x)); ok('no errors in the console', !logs.length, logs);

  if (process.env.SHOTS) {
    const fails = await run('return { a320: Object.keys(FAILS.a320), c172: Object.keys(FAILS.c172) };');
    const list = [...['dep', 'ridgo', 'cruise', 'descent', 'ils', 'sarn', 'join', 'home'].map((m) => [m, `case=${m}`]), ...[0.5, 1, 2, 5, 10, 20, 40].flatMap((n) => [[`a320-range-${n}`, `case=descent&range=${n}`], [`c172-range-${n}`, `case=join&range=${n}`]]), ...fails.a320.map((f) => [`a320-${f}`, `case=${/brakes|gravity/.test(f) ? 'ils' : 'cruise'}&fail=${f}`]), ...fails.c172.map((f) => [`c172-${f}`, `case=sarn&fail=${f}`])];
    for (const [name, q] of list) { await open(q); await p.wait(250); await p.shot('panel-' + name); }
    console.log(`${list.length} pictures`);
  }
  console.log(bad ? `INSTRUMENTS: ${bad} FAILED` : 'INSTRUMENTS OK');
};
