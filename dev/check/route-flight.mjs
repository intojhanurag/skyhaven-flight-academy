// Route flights in the browser: from the dispatch page to the stand of the other airport and the result page.
// Start the game first, then: URL=http://localhost:8123/ OUT=<folder> node dev/check/cdpgpu.mjs dev/check/route-flight.mjs   (ONLY=abc: only these parts, (i) is in (c), SHOTS=1: pictures)
import assert from 'node:assert/strict';
const ONLY = process.env.ONLY || 'abcdefghjr', SHOTS = !!process.env.SHOTS;
/** What the page needs: keys, the scripted player, a loop that runs until something is true. */
export const LIB = `
  const sim = window.__sim, $ = (q) => document.querySelector(q), raf = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const RF = await import('/src/route-flight.js'), T = await import('/src/terrain.js'), nav = await import('/src/nav.js'), { SITES } = await import('/src/airports.js'), { AIRPORT, onRunway } = await import('/src/airport.js'), { store } = await import('/src/ui.js'), career = await import('/src/career.js');
  const key = (code) => { window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code })); };
  const until = async (ok, max = 5400, dt = 0.5) => { for (let i = 0; i < max / dt; i++) { const s = sim.S; if (!s || s.ended || ok(s)) return true; sim.step(dt); if (i % 400 === 399) await raf(); } return false; };
  const fresh = () => { store.data = {}; localStorage.clear(); store.reset(); };
  const start = (cfg) => sim.startSession({ aircraft: cfg.route.includes('VSMY') ? 'c172' : 'a320', ...cfg });
  const at = (s) => nav.toWorld(T.frame, s.ac.x, s.ac.z);
  /** The scripted player: the pilot of the demonstration moves the controls, a person works the radio (Enter), the altimeter and F7. s.ai stays null: the game sees a player. */
  const player = (s, o = {}) => {
    const P = window.__P = new RF.RoutePilot(s.ac, s.wx, s.flight, { s }), F = s.flight; let wait = 0; P.off = false; s._starterBtn = true;   // the hand of the pilot is on the starter, not the key I
    s.ap = Object.create(P.ap, { update: { value() {} } }); window.__enter = 0; window.__hints = [];
    s.traffic.push({ x: 1e7, z: 0, y: 0, r: 1, hdg: 0, model: { isObject3D: true }, update(dt) {
      if (P.off) return; P.update(dt); P.narration.length = 0; if (P.ap.on && !s.ap.on && !s.ac.onGround) delete s.ap.on;
      if (o.baro !== false) { if (s.ac.altFt > 10000) { if (!s.std) s.setStd(); } else s.setBaro(s.wx.qnh); }
      wait += dt; if (wait < 2) return; wait = 0;
      const hint = s.hint(s); if (!window.__hints.includes(hint)) window.__hints.push(hint);
      const p = s.atc.prompt(); if (p && !p.startsWith('Wait')) { key('Enter'); window.__enter++; }
      const cab = s.cabin.prompt(); if (cab?.key === '7') key('Digit7');   // "Cabin crew, prepare for take-off"
      if (s.route.divert && !s.route.divert.stay && o.divert) { const c = { ...s.route.divert }; window.__card = c; key('F7'); const d = F.divert; F.divert = () => {}; P._divertTo(c.altId, c.reason); F.divert = d; s.divertWhy = c.reason; }
    } });
    return P;
  };
  const talk = (s) => { const L = window.__talk = [], r = s.radio; s.radio = function (t, k) { L.push([k, t]); return r.call(this, t, k); }; return L; };
  const page = () => (($('#report')?.innerText || '') + ' ' + $('#modalBox').innerText).replace(/\\n+/g, ' | ');
  const sum = (s) => ({ frame: T.frame.id, t: Math.round(s.t), ended: s.ended, crash: s.ac.crashReason || '', stand: Math.round(Math.min(...Object.values(AIRPORT.stands).map((q) => Math.hypot(s.ac.x - q.x, s.ac.z - q.z)))), end: s.end, items: s.mon.items.map((i) => i.key + ' ' + i.pts), swaps: s.flight.swaps, landing: s.mon.landing, onBlocks: s.route.onBlocks });
`;
export default async (p) => {
  const URL = process.env.URL || 'http://localhost:8080/', q = (js) => p.eval(LIB + js), ok = (t) => console.log('ok  ' + t);
  const open = async () => { await p.goto(URL); for (let i = 0; i < 240 && !await p.eval(`return !!window.__sim && !!document.querySelector('#nav button')`); i++) await p.wait(500); };
  const shot = async (name, view) => { if (!SHOTS) return; if (view) await q(`sim.setView('${view}')`); await p.wait(1500); console.log('    picture ' + await p.shot(name)); };
  await open(); await q('fresh()');
  assert.equal(await q('return T.frame.id'), 'VSKH');

  if (ONLY.includes('a')) {
    // ---------------- (a) Watch: SKY 214 gate to gate
    await q(`start({ mode: 'watch', route: 'VSKH-VSVH', grade: true }); const s = sim.S; talk(s); window.__cards = []; window.__swap = null;
      const f = s.flight.onSwap; s.flight.onSwap = (a, b) => { const c = sim.camera.position, P0 = nav.toWorld(a, c.x, c.z), y0 = c.y + a.dy; f(a, b); const P1 = nav.toWorld(b, c.x, c.z), v = sim.camera.position; window.__swap = { jump: Math.hypot(P1[0] - P0[0], c.y + b.dy - y0, P1[1] - P0[1]), from: a.id, to: b.id, hdg: s.ap.hdgSel, ac: s.ac.hdg }; };`);
    const note = `if (s.watch && window.__cards.at(-1)?.[0] !== s.watch.title) window.__cards.push([s.watch.title, s.watch.line]);`, go = (cond, max) => q(`return await until((s) => { ${note} return ${cond}; }, ${max || 5400})`);
    await shot('1-stand', 'chase'); await go('s.ai.phase === "takeoffRoll" && s.ac.ias > 100', 1200); await shot('2-takeoff', 'chase');
    await go('s.ac.altFt > 5000'); await shot('3-climb', 'chase');
    // the swap in the picture: the same pictures with the frame of A, then B, then A again. After that the real swap of the flight
    await go('s.ac.altFt > 10700');
    const v = await q(`const s = sim.S, out = {}, off = () => { const c = sim.camera.position, [X, Z] = nav.toWorld(T.frame, c.x, c.z), [x, z] = at(s), d = sim.camera.getWorldDirection(c.clone()), [dx, dz] = nav.rebaseVec(T.frame, SITES.VSKH.frame, d.x, d.z); return [X - x, c.y - s.ac.y, Z - z, dx * 100, d.y * 100, dz * 100]; }, far = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
      for (const view of ['chase', 'orbit', 'cockpit', 'cabin']) { sim.setView(view); for (let i = 0; i < 90; i++) await raf(); let o = off(), w = 0; for (const id of ['VSVH', 'VSKH']) { RF.activate(id, s.ac, s.flight.onSwap); await raf(); const n = off(); w = Math.max(w, far(n, o)); o = n; } out[view] = +w.toFixed(2); }
      sim.setView('chase'); window.__swap = null; s.flight.swaps.length = 0; return out`);
    for (const k in v) assert(v[k] < 3, `the picture jumps in the view ${k}: ${JSON.stringify(v)}`);
    await go('window.__swap', 1200); const w = await q('return window.__swap'); assert(w.jump < 1 && w.to === 'VSVH', `camera jump ${JSON.stringify(w)}`);
    ok(`swap ${w.from} to ${w.to}: the camera stays at its place of the world (${(w.jump * 1000).toExponential(0)} mm); next picture against the aircraft: ${Object.entries(v).map((x) => x.join(' ')).join(', ')} m`);
    await go('s.ai.phase === "cruise" && s.flight.data(s.ac).todNm < 20'); await shot('4-cruise', 'cockpit');
    await go('s.ai.phase === "descent"'); await shot('5-top-of-descent', 'cockpit');
    await go('s.ai.phase === "final" && s.ac.ra < 1200'); await shot('6-final', 'cockpit');
    await go('s.ai.phase === "shutdown" && !s.ac.anyEngine'); await shot('7-stand-varnholt', 'chase');
    await go('false', 300); await p.wait(600);
    const r = await q(`return { ...sum(sim.S), page: page(), cards: window.__cards, talk: window.__talk, mode: sim.S.cfg.mode, saved: store.data.career || null, flights: store.data.flights?.length || 0 }`);
    await shot('8-result');
    assert(r.ended && !r.crash, r.crash || 'not ended'); assert.equal(r.frame, 'VSVH'); assert(r.stand < 12, `stand ${r.stand}`); assert.equal(r.swaps.length, 1);
    assert(r.landing.onRw && r.landing.fromThr > 150 && r.landing.fromThr < 900 && r.landing.dev < 5, JSON.stringify(r.landing));
    const said = r.talk.map((x) => x[1]).join('\n'), units = ['Skyhaven Ground', 'Skyhaven Tower', 'Skyhaven Departure', 'Haven Control', 'Varnholt Approach', 'Varnholt Tower', 'Varnholt Ground']; let k = -1;
    for (const u of units) { const n = r.talk.findIndex((x, i) => i > k && x[0] === 'radio' && x[1].startsWith(u)); assert(n > k, `radio: ${u} not in order\n${said}`); k = n; }
    assert(r.page.includes(r.end.landing.letter) && r.page.includes(String(r.end.score)) && /At Varnholt/i.test(r.page), r.page); assert(!r.saved?.flights && !r.flights, 'a demonstration is not booked');
    for (const [t, l] of r.cards) assert(t.split(' ').length <= 3 && l.split(' ').length <= 12, `${t}: ${l}`);
    const order = r.cards.map((c) => c[0]).join(' > '); assert.match(order, /^Start up > Taxi out > Take off > Climb out > On course > Start descent > Slow down > ILS armed > Final approach > Taxi in > Shut down$/);
    ok(`(a) SKY 214: ${(r.t / 60).toFixed(1)} min, ${Math.round(r.landing.fpm)} fpm, grade ${r.end.landing.letter} (${r.end.landing.score}), score ${r.end.score}, ${r.stand} m from the stand, radio in order, result page open`); console.log('    cards: ' + order);
    await q(`$('[data-close]')?.click(); await raf()`);
    assert.equal(await q('return T.frame.id'), 'VSKH', 'back in the menu: Skyhaven');
  }

  if (ONLY.includes('b')) {
    // ---------------- (b) Watch: the Cessna to Merrowby
    await q(`start({ mode: 'watch', route: 'VSKH-VSMY', grade: true }); talk(sim.S); window.__cards = [];`);
    const r = await q(`await until((s) => { if (s.watch && window.__cards.at(-1) !== s.watch.title) window.__cards.push(s.watch.title); }); await raf(); return { ...sum(sim.S), page: page(), cards: window.__cards }`);
    assert(r.ended && !r.crash && r.frame === 'VSMY' && r.stand < 12 && r.landing.onRw && r.swaps.length === 1, JSON.stringify(r)); assert(/At Merrowby/i.test(r.page) && r.page.includes(r.end.landing.letter), r.page); assert(r.cards.includes('Find Sarn') && r.cards.includes('Left circuit'), r.cards.join());
    ok(`(b) Cessna to Merrowby: ${(r.t / 60).toFixed(1)} min, ${Math.round(r.landing.fpm)} fpm, grade ${r.end.landing.letter}, score ${r.end.score}`); console.log('    cards: ' + r.cards.join(' > '));
  }

  if (ONLY.includes('c')) {
    // ---------------- (c) the player: dispatch page, radio with Enter, altimeter, ILS, shutdown, result; booked one time. (i) the time control on the way
    await open(); await q('fresh()');
    await q(`const ui = await import('/src/ui.js'); ui.showMenu('home'); ui.showMenu('dispatch:VSKH-VSVH'); $('[data-start="route"]').click(); await raf(); const s = sim.S; talk(s); player(s);`);
    assert.deepEqual(await q(`const s = sim.S; return [s.mode, s.cfg.route, !!s.ai, Math.round(s.ac.fuelKg)]`), ['route', 'VSKH-VSVH', false, 6000]);
    const lim = []; const time = async (label, want) => { const a = await q(`const s = sim.S; key('Period'); key('Period'); key('Period'); const r = [s.rate, s.accel.max, s.accel.why]; return r`); lim.push([label, ...a]); if (want) assert.deepEqual(a.slice(0, 2), [want, want], label + JSON.stringify(a)); return a; };
    assert.match((await time('stand', 1))[2], /Autopilot/);
    await q(`await until((s) => !s.ac.onGround && s.ac.ra > 1000)`); assert.match((await time('climb', 1))[2], /Level|follow|radio/);
    // level at 11,000 ft and nothing to do on the radio: 8 times
    await q(`let k = 0; await until((s) => (k = s.accel.max === 8 ? k + 1 : 0) > 20)`); await time('cruise', 8);
    const cr = await q(`const s = sim.S; const t0 = s.t, f0 = s.ac.fuelKg, d = { std: s.std, baro: s.ac.baro, alt: Math.round(s.ac.altFt), ind: Math.round(s.ac.altInd), route: { ...s.route, accel: { ...s.accel } } }; await new Promise((r) => setTimeout(r, 1500)); d.dt = s.t - t0; d.rate = s.rate; return d`);
    assert(cr.std && cr.baro === 1013 && cr.dt > 6, `time goes ${cr.dt} s in 1.5 s ${JSON.stringify(cr)}`); assert.equal(cr.route.next.length, 5); assert.equal(cr.route.clearedFt, 11000);
    // the time goes down by itself before the turn, the top of descent or a call, and never up
    const auto = await q(`const s = sim.S; const up = []; let was = s.rate, low = 8; await until(() => { if (s.rate > was) up.push([was, s.rate]); was = s.rate; low = Math.min(low, s.rate); return s.flight.data(s.ac).todNm < -1; }); return { up, low, why: s.accel.why, tod: s.route.tod }`);
    assert(!auto.up.length && auto.low === 1, JSON.stringify(auto)); lim.push(['after the top of descent', 1, 1, auto.why]);
    await q(`await until((s) => s.route.onBlocks)`);
    const b = await q(`const s = sim.S; await raf(); const o = { ...s.route.onBlocks }, d = sum(s); key('Enter'); sim.step(4); await raf(); await new Promise((r) => setTimeout(r, 300)); return { ...d, o, people: s.out.souls.passengers, ended: s.ended, page: page(), items2: s.mon.items.map((i) => i.key + ': ' + i.text), enter: window.__enter, talk: window.__talk, c: store.data.career, hours: store.data.hours, log: store.data.flights, safety: { flights: store.data.safety.flights, pax: store.data.safety.passengersSafe, reports: store.data.safety.reports.length }, end2: s.end }`);
    assert(b.ended && !b.crash && b.frame === 'VSVH' && b.stand < 12, JSON.stringify({ ...b, talk: 0 })); assert(b.enter >= 18, `Enter ${b.enter} times`);
    assert.equal(b.c.flights, 1); assert.equal(b.c.history.length, 1); assert.equal(b.c.landings, 1); assert.equal(b.log.length, 1); assert.deepEqual(b.safety, { flights: 1, pax: b.people, reports: 1 }); assert.equal(b.c.history[0].score, b.end2.score); assert.equal(b.c.history[0].letter, b.end2.landing.letter);
    assert(b.page.includes(String(b.end2.score)) && /At Varnholt/i.test(b.page) && b.end2.score >= 90, b.page + b.items2.join());
    const radio = b.talk.filter((x) => x[0] === 'radio').map((x) => x[1]).join('\n'); assert(/Contact|Varnholt Approach, SKY 214/.test(radio) && !b.items2.some((x) => /noReadback|levelBust/.test(x)), b.items2.join());
    ok(`(c) player from the dispatch page to stand R1: Enter ${b.enter} times, on blocks ${b.o.time}, ${b.o.lateMin} min late, grade ${b.end2.landing.letter}, score ${b.end2.score}, booked one time; deductions ${b.items2.join(' ') || 'none'}`);
    ok('(i) time: ' + lim.map((x) => `${x[0]} ×${x[2]}${x[3] ? ' (' + x[3] + ')' : ''}`).join(', ') + `; ${cr.dt.toFixed(0)} s in 1.5 s at ×8; it never goes up by itself`);
  }

  const hints = async (tag) => { const L = await q('return window.__hints'); for (const h of L) assert(h && !/undefined|NaN|null/.test(h) && h.replace(/<[^>]*>/g, '').length < 175, 'hint: ' + h); if (process.env.HINTS) console.log(L.map((h) => `    ${tag} ${h.replace(/<\/?kbd>/g, '|')}`).join('\n')); };
  if (ONLY.includes('c')) await hints('c');
  if (ONLY.includes('d')) {
    // ---------------- (d) fog at Varnholt: the card, F7, back to Skyhaven
    await q(`start({ mode: 'route', route: 'VSKH-VSVH', arr: { visibility: 300, cloudCover: 1, cloudBaseFt: 1300 } }); const s = sim.S; talk(s); player(s, { divert: true }); await until((s) => s.flight.diverted);`);
    const c = await q(`await until((s) => s.route.onBlocks); const s = sim.S; key('Enter'); sim.step(4); await raf(); return { ...sum(s), card: window.__card, page: page(), talk: window.__talk.map((x) => x[1]), rec: store.data.career.history[0], landFuel: s.rules.landFuel, items2: s.mon.items.map((i) => i.key + ': ' + i.text) }`);
    assert.equal(c.card.why, 'Varnholt visibility is 300 m. The ILS minimum is 550 m.'); assert.equal(c.card.alt, 'Skyhaven'); assert(c.card.landFuelKg > c.card.reserveKg && Math.abs(c.card.landFuelKg - c.landFuel) < 350, `card ${c.card.landFuelKg}, real ${c.landFuel}`);
    assert(c.frame === 'VSKH' && c.ended && !c.crash && c.rec.diverted && c.rec.to === 'VSKH' && /visib/.test(c.rec.reason) && c.stand < 12, JSON.stringify({ ...c, talk: 0 })); assert(/Back at Skyhaven/i.test(c.page), c.page); assert(c.talk.some((x) => /diverting to Skyhaven/.test(x)));
    ok(`(d) fog: "${c.card.why}" F7, ${c.card.distNm.toFixed(1)} nm, fuel at landing ${Math.round(c.card.landFuelKg)} kg on the card and ${Math.round(c.landFuel)} kg really, score ${c.rec.score}; deductions ${c.items2.join(' ') || 'none'}`); await hints('d');
  }

  if (ONLY.includes('e')) {
    // ---------------- (e) a go-around by hand, Enter, NAV with the Z key, second approach
    const g = await q(`start({ mode: 'route', route: 'VSKH-VSMY' }); const s = sim.S; talk(s); const P = player(s), ac = s.ac, c = ac.ctl; await until((s) => P.phase === 'final' && ac.ra < 300 && !ac.onGround);
      P.off = true; P.ap.disengage(); s.ap = new (await import('/src/autopilot.js')).Autopilot(ac); s.ap.nav = () => s.flight.heading(ac); let pitch = ac.pitch;
      s.traffic.push({ x: 1e7, z: 0, y: 0, r: 1, hdg: 0, model: { isObject3D: true }, update(dt) { if (s.ap.on || !P.off) return; c.throttle = Math.min(1, c.throttle + 0.35 * dt); pitch = Math.min(7, pitch + 2 * dt); ac.external = true; ac.flyAttitude(pitch, 0, dt); if (ac.ra > 200) c.flapIndex = Math.min(c.flapIndex, 1); } });
      await until(() => /going around/.test(s.atc.prompt()), 60, 0.1); const ask = s.atc.prompt(); key('Enter'); await until(() => /Read back/.test(s.atc.prompt()), 30, 0.1); key('Enter');
      await until(() => ac.ra > 600, 120, 0.1); key('KeyZ'); const lat = s.ap.lat; s.ap.vert = 'SPD'; s.ap.spdSel = 74; let abeam = false;
      await until(() => { if (s.ap.vert === 'SPD' && ac.altInd > s.flight.route.cruiseFt - 60) Object.assign(s.ap, { vert: 'ALT', altSel: s.flight.route.cruiseFt, athr: true, spdSel: 90 }); if (ac.ra > 600 && !abeam) c.flapIndex = 0; if (s.flight.plan.next.id === 'BASE' && ac.x < -1500 && !abeam) { abeam = true; Object.assign(s.ap, { altSel: 685, vsDn: 350, spdSel: 80 }); c.flapIndex = 1; } return s.flight.plan.last; }, 900, 0.1);
      P.ap = Object.assign(P.ap, { on: true, vert: 'ALT', altSel: 685, vsDn: 350, spdSel: 72, athr: true, lat: 'HDG', hdgSel: s.ap.hdgSel }); P.ap.engage(); P.ap.armApproach('09'); s.ap = Object.create(P.ap, { update: { value() {} } }); P.called = {}; c.flapIndex = 2; P.phase = 'base'; P.off = false;
      await until((s) => s.route.onBlocks); key('Enter'); sim.step(4); await raf(); return { ...sum(s), ask, lat, page: page(), talk: window.__talk.map((x) => x[1]), items2: s.mon.items.map((i) => i.key + ': ' + i.text), rec: store.data.career?.history?.[0], phase: P.phase, x: [ac.x, ac.z, ac.altFt, ac.gs], lm: s.route.onBlocks }`);
    assert(g.ended && !g.crash && g.frame === 'VSMY' && g.lat === 'NAV' && g.end.goArounds === 1 && g.end.arrived && g.talk.some((x) => /going around/.test(x)), JSON.stringify({ ...g, talk: g.talk.slice(-14) }));
    ok(`(e) go-around at 300 ft: "${g.ask}", NAV, second landing ${Math.round(g.landing.fpm)} fpm, score ${g.end.score}; deductions ${g.items2.join(' ') || 'none'}`); await hints('e');
  }

  if (ONLY.includes('f')) {
    // ---------------- (f) the flight of the day: one attempt; a reload keeps it
    await q('fresh()'); const f = await q(`const ui = await import('/src/ui.js'); ui.showMenu('home'); ui.showMenu('daily'); $('#page .primary').click(); $('[data-start="route"]').click(); await raf(); const s = sim.S, day = career.dailyFlight(new Date()); return { route: s.flight.id, want: day.routeId, daily: s.daily, date: day.date, arr: [s.wx.arr.windDir, day.arr.windDir], fail: [s.flight.fail, day.fail], saved: JSON.parse(localStorage.getItem('skyhaven.logbook.v1')).career.daily[day.date] }`);
    assert.equal(f.route, f.want); assert.equal(f.daily, f.date); assert.equal(f.arr[0], f.arr[1]); assert.deepEqual(f.fail[0], f.fail[1]); assert.deepEqual(f.saved, { score: 0, grade: '-', completed: false });
    await open(); const g = await q(`const ui = await import('/src/ui.js'); ui.showMenu('home'); ui.showMenu('daily'); const a = [career.dailyState(store.data, new Date()), !!$('#page [data-go="dispatch:daily"]')]; ui.showMenu('dispatch:daily'); $('[data-start="route"]')?.click(); await raf(); a.push(!!sim.S); return a`);
    assert.deepEqual(g, ['closed', false, false], 'second start ' + JSON.stringify(g));
    // flown to the end; midnight passes on the way
    await q('fresh()'); const h = await q(`const day = career.dailyFlight(new Date()); start({ mode: 'route', route: day.routeId, aircraft: day.type, daily: true, fail: null, dep: { gustKt: 0 }, arr: { gustKt: 0, visibility: 20000, cloudCover: 0.2 } }); const s = sim.S; player(s, { divert: true }); await until((s) => s.flags.flew); const D = Date, now = D.now; const M = class extends D { constructor(...a) { super(...(a.length ? a : [now() + 864e5])); } static now() { return now() + 864e5; } }; window.Date = M;
      await until((s) => s.route.onBlocks); key('Enter'); sim.step(4); await raf(); window.Date = D; return { ...sum(s), date: day.date, d: store.data.career.daily, n: store.data.career.flights, state: career.dailyState(store.data, new Date()), rec: store.data.career.history[0], page: page() }`);
    assert(h.ended && !h.crash && h.d[h.date].completed && h.d[h.date].score === h.end.score && Object.keys(h.d).length === 1 && h.n === 1 && h.state === 'flown' && h.rec.daily === h.date, JSON.stringify(h));
    const again = await q(`start({ mode: 'route', route: sim.S.cfg.route, aircraft: sim.S.cfg.aircraft, daily: true }); const s = sim.S; return [s.daily, store.data.career.daily[career.dailyFlight(new Date()).date].completed]`); assert.deepEqual(again, [null, true], 'a second start is an ordinary flight');
    ok(`(f) flight of the day ${f.date} ${f.route}: started one time, a reload keeps the attempt, the second start is refused; flown over midnight: score ${h.end.score} on ${h.date}`);
  }

  if (ONLY.includes('g')) {
    // ---------------- (g) away from B in the middle of a flight: lesson 1 is at Skyhaven. Taking control in Watch
    const g = await q(`start({ mode: 'watch', route: 'VSKH-VSVH' }); await until((s) => s.flight.swaps.length > 0); const s = sim.S, a = T.frame.id, before = JSON.stringify(store.data); key('Tab'); await raf(); const t = { mode: s.mode, ai: !!s.ai, rules: !!s.rules, step: s.atc.step?.id, cleared: s.atc.clearedFt, block: s.rules.blockStart !== null, fuel: s.rules.fuel0 > s.ac.fuelKg };
      key('KeyZ'); s.ap.athr = true; s.ap.spdSel = 280; sim.step(60); t.nav = s.ap.lat; t.off = Math.round(Math.abs(s.flight.data(s.ac).xtk)); t.alt = Math.round(s.ac.altInd);
      window.__sim.S.paused = false; const { LESSONS } = await import('/src/scenarios.js'); sim.startSession({ mode: 'lesson', id: LESSONS[0].id, aircraft: 'c172' }); await raf(); const n = sim.S; sim.step(5); await raf();
      return { a, t, b: T.frame.id, icao: AIRPORT.icao, off: T.MSL_OFFSET, x: n.ac.x, alt: Math.round(n.ac.altFt), flight: !!n.flight, wx: n.wx.constructor.name, turn: 0, atc: n.atc.constructor.name, qnh: n.ac.baro, same: before === JSON.stringify(store.data) }`);
    assert.equal(g.a, 'VSVH'); assert.deepEqual([g.t.mode, g.t.ai, g.t.rules, g.t.nav, g.t.block, g.t.fuel], ['route', false, true, 'NAV', true, true]); assert(g.t.off < 700 && Math.abs(g.t.alt - 11000) < 500, JSON.stringify(g.t));
    assert(g.b === 'VSKH' && g.off === 4 && !g.flight && g.wx === 'Weather' && g.atc === 'ATC' && Math.abs(g.alt - 3000) < 120 && g.same, JSON.stringify(g));
    // "I have control" on the ILS, landing by the scripted player: a result, but nothing for the career
    await q('fresh()'); const k = await q(`start({ mode: 'watch', route: 'VSKH-VSMY' }); await until((s) => s.ai.phase === 'descent'); const s = sim.S, old = s.ai; key('Tab'); talk(s); const P = player(s); Object.assign(P, { phase: old.phase, called: { ...old.called }, nav: old.nav, circuit: old.circuit, stand: old.stand, radio: old.radio, slow: old.slow, label: old.label }); P.ap.engage(); P.ap.lat = 'NAV'; P.ap.vert = 'ALT'; P.ap.athr = true; P.ap.spdSel = 105; P.ap.altSel = s.flight.route.cruiseFt;
      await until((s) => s.route.onBlocks); key('Enter'); sim.step(4); await raf(); await new Promise((r) => setTimeout(r, 300)); return { ...sum(s), page: page(), c: store.data.career || null, safety: store.data.safety, log: store.data.flights.length, talk: window.__talk.map((x) => x[1]), items2: s.mon.items.map((i) => i.key + ': ' + i.text) }`);
    assert(k.ended && !k.crash && /Training/i.test(k.page) && !k.c?.flights && !k.c?.history?.length && !k.safety?.passengersSafe && k.end.landing, JSON.stringify(k)); assert(k.end.fuelUsed > 9 && k.end.blockMin > 25, 'accounts from the start of the flight');
    ok(`(g) "I have control" at ${g.t.alt} ft: NAV, step "${g.t.step}", cleared ${g.t.cleared}; then lesson 1 at Skyhaven is as before. Watch taken over and landed: training, score ${k.end.score}, nothing for the career; deductions ${k.items2.join(' ') || 'none'}`);
  }

  if (ONLY.includes('j')) {
    // ---------------- (j) an accident at Varnholt: the accident view, score 0, booked one time, then Skyhaven again
    await q('fresh()'); const j = await q(`start({ mode: 'route', route: 'VSKH-VSVH' }); const s = sim.S; talk(s); const P = player(s); await until((s) => P.phase === 'final' && s.ac.ra < 500 && !s.ac.onGround); P.off = true; P.ap.disengage(); s.ap = new (await import('/src/autopilot.js')).Autopilot(s.ac);
      s.traffic.push({ x: 1e7, z: 0, y: 0, r: 1, hdg: 0, model: { isObject3D: true }, update() { if (!s.ac.crashed) { s.ac.external = true; s.ac.flyAttitude(-12, 0, 0.05); } } });
      await until((s) => s.ac.crashed, 60); const at0 = T.frame.id; for (let i = 0; i < 20; i++) await raf(); await until((s) => s.ended, 900); await raf(); await new Promise((r) => setTimeout(r, 300));
      const o = { ...sum(s), at0, ended: s.ended, page: page(), c: store.data.career, talk: window.__talk.map((x) => x[1]).slice(-4) }; document.querySelector('#modalBox [data-act="menu"]').click(); await raf(); o.home = T.frame.id; o.s = !!sim.S; return o`);
    assert(j.ended && j.crash && j.at0 === 'VSVH' && j.end.score === 0 && !j.end.landing && j.c.flights === 1 && j.c.history[0].class === 'accident' && j.c.history[0].score === 0 && j.home === 'VSKH' && !j.s, JSON.stringify(j)); assert(!j.talk.some((x) => /Skyhaven/.test(x)), j.talk.join());
    ok(`(j) accident at Varnholt: "${j.crash}", score 0, booked one time, the menu is at Skyhaven again`);
  }

  if (ONLY.includes('r')) {
    // ---------------- the two ways back
    for (const [route, to] of [['VSVH-VSKH', 'VSKH'], ['VSMY-VSKH', 'VSKH']]) {
      const r = await q(`start({ mode: 'watch', route: '${route}', grade: true }); talk(sim.S); const from = T.frame.id; await until(() => false); await raf(); return { ...sum(sim.S), from, page: page() }`);
      assert(r.ended && !r.crash && r.from === route.slice(0, 4) && r.frame === to && r.stand < 12 && r.landing.onRw && r.end.score > 90 && /At Skyhaven/i.test(r.page), JSON.stringify(r)); ok(`${route}: ${(r.t / 60).toFixed(1)} min, ${Math.round(r.landing.fpm)} fpm, grade ${r.end.landing.letter}, score ${r.end.score}`);
    }
  }

  if (ONLY.includes('h')) {
    // ---------------- (h) two pilots at two airports: a second client speaks to the server in the frame of Skyhaven
    const h = await q(`start({ mode: 'route', route: 'VSVH-VSKH', name: 'Lena' }); const s = sim.S, st = SITES.VSVH.frame, [X, Z] = nav.toWorld(st, 200, 300), yaw = Math.PI / 2;   // the other one stands at stand 200, 300 of Varnholt and looks to the true west: q = turn about the vertical axis
      const send = (m) => fetch('/mp', { method: 'POST', body: JSON.stringify({ id: 'other1', name: 'Omar', type: 'a320', since: 0, s: [X, st.dy + 3, Z, 0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2), 0, 0, 0], ...m }) }).then((r) => r.json());
      let me = null; for (let i = 0; i < 30 && !(sim.net.remote.size && me); i++) { const j = await send(); me = j.players?.find((p) => p.name === 'Lena'); await new Promise((r) => setTimeout(r, 120)); }
      for (let i = 0; i < 10; i++) { await send(); await new Promise((r) => setTimeout(r, 100)); }
      const r = [...sim.net.remote.values()][0], f = new r.pos.constructor(0, 0, -1).applyQuaternion(r.model.quaternion), nose = Math.atan2(f.x, -f.z) * 180 / Math.PI, [mX, mZ] = at(s); return { x: r.pos.x, y: r.pos.y, z: r.pos.z, trueNose: nav.wrap360(nose + st.off), me: Math.hypot(me.s[0] - mX, me.s[2] - mZ, me.s[1] - s.ac.y - st.dy) }`);
    assert(Math.hypot(h.x - 200, h.z - 300, h.y - 3) < 0.5 && Math.abs(h.trueNose - 270) < 0.5 && h.me < 0.5, JSON.stringify(h));
    ok(`(h) online: the other aircraft stands at 200, 300 of Varnholt with its nose to ${h.trueNose.toFixed(0)}°; my own place on the server is right to ${h.me.toFixed(3)} m`);
  }

  await q(`const ui = await import('/src/ui.js'); if (sim.S) sim.startSession({ mode: 'free', aircraft: 'c172' }); fresh(); return 0`);
  assert(!p.logs.length, 'console: ' + p.logs.slice(0, 5).join('\n'));
  console.log('ROUTE FLIGHT OK');
};
