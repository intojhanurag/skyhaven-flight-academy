// The captain on duty: cabin strip, the card after the stop, the passenger cabin view. Every state is made in the real game.
// URL=http://localhost:8080/ node cdp.mjs captain-hud.mjs        SHOTS=1 OUT=/abs/dir: also a picture of every state at the three sizes. ONLY=hud-brace,after-fire: only these.
const SIZES = [[1280, 720], [1440, 900], [1920, 1080]];
const LIB = `const Z = window.__sim, q = (x) => document.querySelector(x);
  const free = (start, o = {}) => { Z.startSession({ mode: 'free', aircraft: 'a320', wx: 'clear', time: 'dusk', start, seed: 5, ...o }); return Z.S; };
  const train = (id, time = 'day') => { Z.startSession({ mode: 'emergency', id, aircraft: 'a320', wx: 'clear', time }); return Z.S; };
  const key = (c) => { for (const t of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(t, { code: c, key: c })); };
  const put = (s, x, up, kt, fpm, pitch) => { const ac = s.ac; ac.placeInAir(x, 0, 60, 90, kt, { flapIndex: s.ac.type === 'a320' ? 4 : 2, gearDown: true }); ac.pos[2] = -(ac.spec.gear.left[2] + up); ac.setEuler(0, pitch, 90); ac.vel[2] = fpm * 0.3048 / 60; ac.ctl.throttle = 0; ac.airTime = 60; };
  const stop = (s) => { for (let i = 0; i < 120 && !(s.aftermath?.stopT > 2.5); i++) Z.step(1); };
  const collapse = (seed = 5) => { const s = free('final', { seed }); Z.step(1); s.atc.clear.land = true; put(s, -900, 0.3, 135, 1250, 4); s.cabin.braceCalled = s.t - 25; Z.step(3); return s; };
  const stuck = () => { const s = train(NOSE); Z.step(1); key('KeyG'); for (let i = 0; i < 40 && !(s.ac.surf.gearPos > 0.9); i++) Z.step(1); Z.step(0.2); return s; };
  const overrun = () => { const s = free('final', { seed: 6, time: 'day' }); Z.step(1); s.atc.clear.land = true; put(s, 1440, 0.15, 48, 60, 0); s.ac.ctl.brake = 1; stop(s); return s; };
  const sw = (s, id, on) => { if (!!s.sw.find((w) => w.id === id).get() !== on) s.sw.find((w) => w.id === id).el.click(); };
  const shut = (s) => { if (!s.ac.ctl.parkBrake) key('KeyB'); sw(s, 'eng1', false); sw(s, 'eng2', false); };
  const fireOff = (s) => { sw(s, 'fire1', true); sw(s, 'fire2', true); };`;
// one entry for each state of the design. The code runs in the page.
export const STATES = {
  'hud-service': `const s = free('final', { time: 'day' }); s.ac.sys.seatbelts = false; Z.step(6);`,
  'hud-prepare': `const s = free('final', { time: 'day' }); s.ac.sys.seatbelts = false; Z.step(6); s.ac.sys.seatbelts = true; Z.step(0.2);`,
  'hud-secure': `const s = free('runway'); Z.step(1); s.atc.last = { text: 'Skyhaven 321, hold short of runway 09.', short: 'Hold short runway 09', tag: 'Tower' }; key('KeyC'); key('KeyO'); [...document.querySelectorAll('#swTabs button')].find((b) => /^light/i.test(b.textContent.trim())).click();`,
  'hud-before-takeoff': `const s = free('hold'); Z.step(1);`,
  'hud-impact': `const s = stuck(); s.cabin.secure = true; s.ac.pos[2] = -(280 + s.ac.spec.cgHeight); Z.step(1);`,
  'hud-brace': `const s = stuck(); s.cabin.secure = true; s.ac.pos[2] = -(280 + s.ac.spec.cgHeight); Z.step(1); key('Digit8'); Z.step(1);`,
  'hud-masks': `const s = train('e11'); for (let i = 0; i < 90 && !s.flags.cabin; i++) Z.step(1); Z.step(3); Z.setView('orbit');`,
  'hud-medical': `const s = free('air', { time: 'day' }); s.ac.sys.seatbelts = false; Z.step(6); s.cabin._sick = s.t; Z.step(1);`,
  'hud-seated': `const s = free('air'); s.ac.placeInAir(-9000, -2500, 3600, 90, 260, { flapIndex: 0, gearDown: false }); s.ac.sys.seatbelts = true; Z.step(6); s.cabin.secure = false; Z.step(0.5); Z.setView('orbit');`,
  'hud-evacuating': `const s = train('e3', 'dusk'); s.ac.ctl.parkBrake = false; put(s, -300, 0.02, 105, 20, 0); s.ac.ctl.brake = 1; Z.step(4); for (let i = 0; i < 60 && !s.cabin.stopped; i++) { s.ac.ctl.brake = 1; Z.step(1); } s.ac.ctl.parkBrake = true; s.sw.find((w) => w.id === 'eng1').set(false); s.sw.find((w) => w.id === 'eng2').set(false); for (let i = 0; i < 160 && !(s.out.state.evac.seconds > 30); i++) Z.step(1); Z.setView('orbit');`,
  'hud-combined': `const s = free('final', { time: 'day' }); s.ac.sys.seatbelts = false; Z.step(6); s.ac.sys.seatbelts = true; s.atc.last = { text: 'Skyhaven 321, report final.', short: 'Report final', tag: 'Tower' }; Z.step(0.2); key('KeyO'); key('KeyC'); s.banner('NOSE GEAR NOT DOWN', 'caution', 60);`,
  'after-brake': `const s = collapse(); stop(s); Z.setView('chase');`,
  'after-masters': `const s = collapse(); stop(s); Z.setView('chase'); key('KeyB'); key('KeyO');`,
  'after-fire': `const s = collapse(); stop(s); Z.setView('chase'); shut(s); key('KeyO');`,
  'after-decision': `const s = collapse(); stop(s); Z.setView('chase'); shut(s); fireOff(s);`,
  'after-cockpit': `const s = collapse(); stop(s); shut(s); fireOff(s);`,
  'after-confirm': `const s = overrun(); shut(s); Z.setView('chase'); key('Digit9');`,
  'after-seated': `const s = overrun(); shut(s); Z.setView('chase'); key('Digit0');`,
  'after-evacuating': `const s = collapse(); stop(s); Z.setView('chase'); shut(s); fireOff(s); key('Digit9'); for (let i = 0; i < 160 && !(OUTSIDE(s) >= 96); i++) Z.step(0.5);`,
  'cabin-window': `const s = free('air', { time: 'dusk' }); Z.step(2); Z.setView('cabin'); Z.cam.place = 'window';`,
};
const PRE = `const { EMERGENCIES } = await import('/src/scenarios.js'); const NOSE = EMERGENCIES.find((e) => /nose gear/i.test(e.title)).id, OUTSIDE = (s) => Math.max(s.cabinStatus?.out || 0, s.out.people.filter((p) => p.out).length);`;
export default async (p) => {
  const only = process.env.ONLY?.split(','), shots = !!process.env.SHOTS; let bad = 0;
  if (process.env.OUT) (await import('node:fs')).mkdirSync(process.env.OUT, { recursive: true });
  await p.goto(process.env.URL || 'http://localhost:8080/'); await p.wait(2000);
  const run = (js) => p.eval(LIB + PRE + js);
  /** Two drawn pictures: the page has written its state. */
  const drawn = async (ms = 300) => { await p.eval('for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)'); await p.wait(ms); };
  if (shots) for (const [name, js] of Object.entries(STATES)) {
    if (only && !only.includes(name)) continue;
    try { await run(js); } catch (e) { console.log('ERR', name, e.message.slice(0, 400)); continue; }
    await p.wait(name.startsWith('cabin') ? 5000 : name.startsWith('after') ? 6000 : 1200); await p.eval('window.__sim.S.hold = true');
    for (const [w, h] of SIZES) { await p.size(w, h); await drawn(1000); await p.shot(`${w}-${name}`); }
    await p.size(...SIZES[0]);
    console.log(name, JSON.stringify(await p.eval(`const t = (x) => document.querySelector(x).innerText.replace(/\\s+/g, ' '); return [t('#status'), t('#strip'), t('#radio'), t('#after'), document.body.className, document.body.getAttributeNames().join()]`)));
  }
  if (shots) return;
  const must = (ok, text, info = '') => { console.log(ok ? 'ok  ' : 'BAD ', text, ok || info === '' ? '' : JSON.stringify(info)); if (!ok) bad++; };
  /** What the player sees: words and boxes of every visible part of the HUD, and the parts that touch each other. */
  const look = () => p.eval(`const s = window.__sim.S, vis = (e) => { const r = e?.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' ? r : null; };
    const box = {}, text = {}, clip = []; for (const id of ['status', 'strip', 'banner', 'checklist', 'coach', 'primer', 'chat', 'radio', 'switches', 'inputs', 'apbar', 'hud', 'after', 'place', 'toCockpit', 'moment', 'panel']) { const e = document.getElementById(id), r = vis(e); if (r) { box[id] = [r.left, r.top, r.right, r.bottom].map(Math.round); text[id] = e.innerText.replace(/\\s+/g, ' ').trim(); } }
    const hit = [], k = Object.keys(box); k.forEach((a, i) => k.slice(i + 1).forEach((b) => { const x = box[a], y = box[b]; if (x[0] < y[2] && y[0] < x[2] && x[1] < y[3] && y[1] < x[3]) hit.push(a + ' x ' + b); }));
    for (const e of document.querySelectorAll('#status .row > :not(#chips), #cabPrompt > *, #stripPrompt > *, #after > *, #after button, #place b, #banner')) { const r = vis(e), c = e.closest('.glass')?.getBoundingClientRect(); if (r && (e.scrollWidth > e.clientWidth + 1 && !/Btn$/.test(e.id) && getComputedStyle(e).display !== 'inline' || (c && (r.left < c.left - 1 || r.right > c.right + 1 || r.bottom > c.bottom + 1)))) clip.push((e.id || e.tagName) + ':' + e.innerText); }
    const keys = [...document.querySelectorAll('.ui kbd')].filter((e) => vis(e) && !e.closest('#place, #toCockpit, #primer, #coach')).map((e) => e.innerText), twice = keys.filter((x, i) => keys.indexOf(x) !== i);
    return { box, text, clip, hit, keys, twice, out: Math.max(s.cabinStatus?.out || 0, s.out.people.filter((x) => x.out).length), alive: s.out.state.alive, total: s.out.souls.total, evac: s.cabin.evac.ordered, seated: s.cabin.remainSeated, hi: [...document.querySelectorAll('.sw.hi')].map((e) => e.dataset.id), shown: [...document.querySelectorAll('.swgrid.sel .sw')].filter(vis).map((e) => e.dataset.id), tab: document.querySelector('#swTabs .sel').innerText, focus: document.activeElement.dataset?.id || document.activeElement.id || document.activeElement.tagName, ended: s.ended, view: window.__sim.cam.view, body: document.body.className };`);
  const ui = async (re, id) => { let v; for (let i = 0; i < 25; i++) { await drawn(150); v = await look(); if (!re || re.test(v.text[id] || '')) break; } return v; };
  const fits = (v, name) => { must(!v.hit.length, name + ': nothing overlaps', [v.hit, v.box]); must(!v.clip.length, name + ': nothing is cut off', v.clip); };
  const tap = (code) => p.eval(`for (const t of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(t, { code: '${code}', key: '${code}', cancelable: true }))`);
  const click = async (sel) => { const [x, y] = await p.eval(`const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]`); await p.click(x, y); };
  const step = (n) => p.eval(`window.__sim.step(${n})`);
  const hold = (on) => p.eval(`window.__sim.S.hold = ${on}`);
  let v;

  // ---------------------------------------------------------------- cabin strip
  await run(STATES['hud-service']); v = await ui(/Service/, 'status');
  must(/^OFF Service V COCKPIT Esc PAUSE ; Seat-belt sign ON$/i.test(v.text.status), 'sign OFF on the approach: "Service", key ;', v.text.status);
  await tap('Semicolon'); await step(0.2); v = await ui(/prepare/, 'status');
  must(/^ON Service .* 7 Cabin crew, prepare for landing$/i.test(v.text.status), 'sign ON: key 7', v.text.status);
  must(/Enter Request landing clearance/.test(v.text.radio) && !/\b7\b|cabin/i.test(v.text.radio.replace(/XPDR \d+/, '')) && !/Enter/.test(v.text.status), 'Enter only in the radio card, cabin calls only in the strip', v.text.radio);
  await tap('Digit7'); await step(0.5); v = await ui(/Preparing/, 'status'); must(/Preparing/.test(v.text.status) && !/prepare for/.test(v.text.status), 'key 7: "Preparing", the call goes', v.text.status);
  await step(90); v = await ui(/secure/i, 'status'); must(/Cabin secure/.test(v.text.status), 'the crew reports: "Cabin secure"', v.text.status);
  await run(STATES['hud-combined']); await hold(true);
  for (const [w, h] of SIZES) {
    await p.size(w, h); v = await ui(/NOSE GEAR/, 'banner'); fits(v, `${w}: both calls, both panels, warning, FCU`);
    must(!v.twice.length, `${w}: no key is shown twice`, v.keys); const b = v.box, mid = w / 2, t = h <= 800 ? 16 : 24;
    must(b.status[0] === mid - 208 && b.status[2] === mid + 208 && b.status[1] === t && b.status[3] === t + 100, `${w}: cabin strip place`, b.status);
    must(b.checklist[2] <= 384 && b.switches[0] >= w - 400 && b.switches[3] <= b.apbar[1] - 16 && Math.max(b.checklist[3], b.coach?.[3] || 0) <= b.inputs[1] - 16, `${w}: rails keep their distance`, b);
    if (h === 720) must(b.strip[1] === 124 && b.strip[3] === 172 && b.banner[1] === 184, '720: cabin to 116, ATC 124 to 172, warning from 184', [b.status, b.strip, b.banner]);
  }
  await p.size(...SIZES[0]);
  await p.eval(`const s = window.__sim.S; s.atc.last = { text: 'Skyhaven 321, Skyhaven Tower, make a left three sixty for spacing behind traffic on short final, then report established on final runway 09, wind 070 degrees 12 knots, gusting 21.', short: '', tag: 'Tower' }; s.banner('NOSE GEAR NOT DOWN — Fly past the tower, then decide', 'caution', 60); s.rate = 4;`);
  v = await ui(/three sixty/, 'strip'); fits(v, '720: long clearance and a warning with a reason'); must(v.box.strip[3] - v.box.strip[1] === 48 && /three sixty/.test(await p.eval(`return document.querySelector('#strip').title`)), '720: a long clearance keeps two lines, the full words on hover', v.box.strip);
  await p.eval(`const s = window.__sim.S; s.rate = 1; s.atc.clear.land = false; s.atc.state = 'cruise'; s.ac.placeInAir(-3000, 9000, 700, 0, 200, { flapIndex: 0, gearDown: false });`); v = await ui(/Inbound/, 'strip'); fits(v, '720: the longest tower call');
  await run(STATES['hud-impact']); v = await ui(/Brace/, 'status'); must(/8 Brace for impact$/.test(v.text.status), 'nose gear stuck, low: key 8', v.text.status); fits(v, 'brace call');
  await tap('Digit8'); await step(0.5); v = await ui(/Brace V/i, 'status'); must(/^ON Brace V/i.test(v.text.status) && !/impact/.test(v.text.status), 'key 8: "Brace"', v.text.status);
  await run(STATES['hud-masks']); v = await ui(/Masks/, 'status'); must(/Masks down/.test(v.text.status), 'pressure lost: "Masks down"', v.text.status);
  await run(STATES['hud-medical']); v = await ui(/PAN/, 'status'); must(/\\ PAN PAN$/.test(v.text.status), 'ill passenger: key \\ PAN PAN', v.text.status);
  await run(STATES['hud-before-takeoff']); v = await ui(/Boarded/, 'status'); must(/^ON Boarded .* 7 Cabin crew, prepare for take-off$/i.test(v.text.status), 'at the holding point: "Boarded", key 7', v.text.status);
  await p.eval(`window.__sim.startSession({ mode: 'exam', id: 'x2', aircraft: 'a320', wx: 'clear', time: 'day' }); const s = window.__sim.S; s.ac.readyToFly(); s.atc.clear.taxi = true; s.cabin.secure = false;`); await step(0.2); v = await ui(); must(!(await p.eval(`return document.querySelector('#cabPrompt').innerText`)) && await p.eval('return !!window.__sim.S.cabin.prompt()'), 'checkride: no help with the calls');
  await p.eval(`window.__sim.startSession({ mode: 'watch', aircraft: 'a320', wx: 'clear', time: 'day' })`); await step(2); v = await ui(/PAUSE/i, 'status'); must(!(await p.eval(`return document.querySelector('#cabPrompt').innerText`)) && /I have control/i.test(v.text.coach), 'demonstration: no calls, "I have control" stays', v.text);
  await run(STATES['hud-evacuating']); v = await ui(/Evacuating/, 'status'); must(/Evacuating \d+ \/ \d+/.test(v.text.status) && !/\b9\b|Remain/.test(v.text.status.replace(/\d+ \/ \d+/, '')) && !v.box.after && v.out > 0, 'the crew starts the evacuation in a training: the strip counts', v.text); fits(v, 'evacuating strip');
  await p.eval(`window.__sim.S.hold = true; window.__sim.setView('cockpit'); document.querySelector('#cabState').textContent = 'Evacuating 156 / 156'`); v = await look(); must(!v.clip.length && await p.eval(`const a = document.querySelector('#cabState').getBoundingClientRect(), b = document.querySelector('#viewBtn').getBoundingClientRect(); return b.left - a.right >= 8`), 'the longest counter fits', v.clip);
  // Cessna
  await p.eval(`window.__sim.startSession({ mode: 'free', aircraft: 'c172', wx: 'clear', time: 'day', start: 'final' }); const s = window.__sim.S; window.__sim.step(6); s.ac.engines[0].failed = true; window.__sim.step(1);`); v = await ui(/Brace/, 'status'); must(/^\d on board V COCKPIT Esc PAUSE 8 Brace for impact$/i.test(v.text.status), 'Cessna: no sign, no crew, key 8 stays', v.text.status);

  // ---------------------------------------------------------------- after the stop
  await run(`const s = free('final'); Z.step(1); s.atc.clear.land = true; put(s, -900, 0.3, 135, 1250, 4); s.cabin.braceCalled = s.t - 25; Z.step(3); s.hold = true;`); v = await ui(/straight/i, 'coach');
  must(/Keep it straight/i.test(v.text.coach) && v.box.inputs && !v.box.after, 'while it moves: "Keep it straight", the flight controls stay', v.text);
  await hold(false); await run(`stop(Z.S)`); v = await ui(/PARKING/i, 'after');
  must(/Fire service ETA 0\d:\d\d Crew · Fire .* SET THE PARKING BRAKE B Parking brake 01 \/ 03 People outside 0 \/ \d+ SKIP TO REPORT Tab$/i.test(v.text.after), 'step 1: parking brake', v.text.after);
  must(!['status', 'coach', 'radio', 'inputs', 'apbar', 'checklist', 'moment'].some((k) => v.box[k]), 'one card only', Object.keys(v.box)); fits(v, 'step 1, cockpit');
  const eta = await p.eval(`const a = window.__sim.S.aftermath; return a.arrivalT - a.stopT`), shown = /ETA (\d\d):(\d\d)/.exec(v.text.after); must(Math.abs(+shown[1] * 60 + +shown[2] - eta) < 4, 'the ETA is arrivalT minus stopT', [shown?.[0], eta]);
  await tap('KeyB'); v = await ui(/MASTERS/i, 'after'); must(/BOTH ENGINE MASTERS O Overhead · Engines 02 \/ 03/i.test(v.text.after), 'step 2 after the brake is set', v.text.after);
  await tap('KeyO'); v = await ui(/ENG 1/i, 'switches'); must(/engines/i.test(v.tab) && v.shown.join() === 'eng1,eng2' && v.hi.join() === 'eng1,eng2' && v.focus === 'eng1', 'O opens Engines, the two masters are marked and have the focus', [v.tab, v.shown, v.hi, v.focus]); fits(v, 'step 2, cockpit, overhead');
  await tap('Enter'); v = await ui(); must(v.hi.join() === 'eng2' && v.focus === 'eng2' && /02 \/ 03/.test(v.text.after), 'Enter: master 1 OFF, only master 2 is still needed', [v.hi, v.focus]);
  await click('.sw[data-id="eng2"]'); v = await ui(/FIRE PUSH/i, 'after'); must(/PRESS BOTH FIRE PUSH-BUTTONS O Overhead · Engines 03 \/ 03/i.test(v.text.after) && v.shown.join() === 'fire1,fire2' && /IN/.test(v.text.switches), 'step 3: the two FIRE push-buttons', [v.text.after, v.shown]);
  await tap('Enter'); await tap('ArrowRight'); await tap('Enter'); v = await ui(/ORDER/i, 'after'); must(/GIVE THE CABIN AN ORDER 9 EVACUATE 0 REMAIN SEATED/i.test(v.text.after), 'arrows and Enter: then the decision', [v.text.after, v.focus]);
  must(await p.eval(`const [a, b] = ['#afGo', '#afStay'].map((x) => document.querySelector(x)), s = (e) => { const c = getComputedStyle(e); return [c.width, c.height, c.color, c.backgroundColor, c.borderColor, c.font].join(); }; return s(a) === s(b)`), 'the two orders have the same weight');
  await tap('KeyO'); for (const [w, h] of SIZES) { await p.size(w, h); for (const view of ['cockpit', 'chase', 'cabin']) { await p.eval(`window.__sim.setView('${view}')`); fits(await ui(), `${w}: decision, ${view}`); } } await p.size(...SIZES[0]); await p.eval(`window.__sim.setView('cockpit')`);
  await click('#afStay'); await step(0.2); v = await ui(/REMAIN SEATED/i, 'after'); must(v.seated && /REMAIN SEATED The cabin crew received your order\. 9 EVACUATE People/i.test(v.text.after), 'click 0: seated. The fire still burns: 9 stays there', v.text.after);
  await tap('Digit9'); await step(0.2); v = await ui(/EVACUATING/i, 'after'); must(v.evac && !v.seated && !/REMAIN|9 E/i.test(v.text.after), '0, later 9: the evacuation takes its place, the choices go', v.text.after);
  let over = 0, low = 0, lastN = 0; for (let i = 0; i < 30; i++) { await step(5); v = await ui(); const m = /People outside (\d+) \/ (\d+)/.exec(v.text.after || ''); if (!m) break; if (+m[1] > v.alive || +m[1] > v.out || +m[2] !== v.total) over++; if (+m[1] < lastN) low++; lastN = +m[1]; if (/COMPLETE/i.test(v.text.after)) break; }
  must(!over && !low && lastN > 60, 'the counter goes up and is never above the people who can leave', [over, low, lastN, v.alive, v.total]);
  await p.eval(`const s = window.__sim.S; for (let i = 0; i < 200 && !s.ended && s.aftermath.stopT < s.aftermath.arrivalT + 1; i++) window.__sim.step(1)`); v = await ui(); must(v.ended || /On scene/.test(v.text.after), 'the fire service: "On scene"', v.text.after);

  // no fire: masters already off, confirm, skip
  await run(`const s = overrun(); sw(s, 'eng1', false); sw(s, 'eng2', false);`); v = await ui(/PARKING/i, 'after'); must(/No fire or smoke in the cabin/.test(v.text.after) && /01 \/ 02/.test(v.text.after), 'overrun without fire: two steps, quiet report', v.text.after);
  await tap('Digit9'); v = await ui(/CONFIRM/i, 'after'); must(!v.evac && /CONFIRM EVACUATION Press 9 again within five seconds\. 9 CONFIRM 0 REMAIN SEATED/i.test(v.text.after) && !v.box.banner, 'early 9 without danger: asks once more, in the card only', [v.text.after, v.box.banner]);
  await step(6); v = await ui(/PARKING/i, 'after'); must(!v.evac && /PARKING BRAKE/i.test(v.text.after), 'after five seconds the step is back', v.text.after);
  await tap('KeyB'); v = await ui(/ORDER/i, 'after'); must(/GIVE THE CABIN AN ORDER/i.test(v.text.after), 'both masters are OFF already: directly the decision', v.text.after);
  await tap('Digit9'); await step(1); await tap('Digit9'); await step(0.2); v = await ui(/EVACUATING/i, 'after'); must(v.evac, 'the second press orders it', v.text.after);
  await run(STATES['after-seated']); v = await ui(/received/i, 'after'); must(v.seated && !/9/.test(v.text.after.replace(/\d+ \/ \d+|\d\d:\d\d/g, '')), 'key 0: seated, no more choice', v.text.after);
  await p.eval(`const s = window.__sim.S; s.ac.wreck.fire = { where: 'left', kind: 'pool' }`); await step(0.5); v = await ui(/left side/, 'after'); must(/Crew · Fire on the left side\./.test(v.text.after) && /9 EVACUATE/i.test(v.text.after) && /FIRE|SEATED/i.test(v.text.after), 'late fire: the report changes and the order comes back', v.text.after);
  // nobody orders: the crew starts. Skip keeps "estimated"
  await run(`const s = collapse(); stop(s); for (let i = 0; i < 120 && !(s.out.state.evac.seconds > 15); i++) Z.step(1);`); v = await ui(/EVACUATING/i, 'after'); must(!v.evac && /EVACUATING/i.test(v.text.after) && /Engine still running|Fire/.test(v.text.after), 'no order: the crew starts, the same live counter', v.text.after); fits(v, 'crew evacuation, cockpit');
  await click('#afSkip'); await step(0.5); await p.wait(500); must(await p.eval(`const s = window.__sim.S; return s.ended && s.out.report().evacuation.estimated === true && s.out.report().evacuation.by === 'crew'`), 'click "Skip to report": the end is estimated and says so');
  // 9 with the engines running
  await run(`const s = collapse(); stop(s);`); await p.eval(`for (const e of window.__sim.S.ac.engines) { e.failed = false; e.running = true; }`); await tap('Digit9'); v = await ui(/EVACUATING/i, 'after'); must(/Engine still running\..*EVACUATING O Overhead · Engines/i.test(v.text.after), 'early 9 with a running engine: the engine comes first', v.text.after); fits(v, 'evacuation with a warning, cockpit');
  await tap('KeyO'); await p.eval(`window.__sim.setView('chase')`); v = await ui(); fits(v, 'evacuation with a warning and the overhead, outside');
  // Cessna
  await p.eval(LIB + `const s = free('final', { aircraft: 'c172' }); Z.step(1); s.atc.clear.land = true; put(s, -900, 0.3, 60, 1500, 2); s.ac.ctl.brake = 1; stop(s); window.__kind = s.ac.wreck?.kind;`); v = await ui(/\w/, 'after'); if (/PARKING/i.test(v.text.after)) await tap('KeyB'); v = await ui(/MIXTURE/i, 'after'); must(/CUT THE MIXTURE O Overhead · Engine 02 \/ 02/i.test(v.text.after) && !/Crew/.test(v.text.after), 'Cessna: "Cut the mixture", no crew', [v.text, await p.eval('return window.__kind')]);
  await tap('KeyO'); v = await ui(/MIXTURE/i, 'switches'); must(v.shown.join() === 'mixture', 'Cessna: O shows the mixture', v.shown); await tap('Enter'); v = await ui(/ORDER/i, 'after'); must(/ORDER/i.test(v.text.after), 'Cessna: then the decision', v.text.after);
  // smoke, ill passenger, hot brakes
  await run(`const s = free('air', { time: 'day' }); Z.step(2); s.hold = true; s.cabin.secure = true; s.cabin.medical = { t: s.t }; s.pan = true;`); v = await ui(/secure/, 'status'); must(/Cabin secure/.test(v.text.status), 'ill passenger, cabin ready: "Cabin secure" stays in sight', v.text.status);
  await p.eval(`window.__sim.S.cabin.secure = false`); v = await ui(/Medical/, 'status'); must(/Medical case/.test(v.text.status), 'after the PAN PAN call: "Medical case"', v.text.status);
  await p.eval(`const c = window.__sim.S.cabin; c.startSmoke?.('cabin'); c.smoke = 0.3`); v = await ui(/Smoke/, 'status'); must(/Smoke in cabin/.test(v.text.status) && await p.eval(`return document.querySelector('#cabState').className === 'amber'`), 'smoke comes first, amber', v.text.status); fits(v, 'smoke in the cabin');
  await run(`const s = overrun(); s.ac.wreck.fire = { where: 'left', kind: 'brake' }; s.hold = true;`); v = await ui(/wheels/, 'after'); must(/Crew · Smoke from the left wheels\. SWITCH OFF BOTH ENGINE MASTERS O Overhead · Engines 01 \/ 01/i.test(v.text.after), 'brake fire: the crew sees smoke, no parking brake on hot brakes, no FIRE push-buttons', v.text.after);
  await run(`sw(Z.S, 'eng1', false); sw(Z.S, 'eng2', false);`); v = await ui(/ORDER/i, 'after'); must(/9 EVACUATE 0 REMAIN SEATED/i.test(v.text.after), 'brake fire: both orders', v.text.after);
  // nobody can live
  await run(`const s = free('final', { seed: 8 }); s.ac.placeInAir(-3000, -3000, 700, 90, 260, { flapIndex: 0, gearDown: false }); s.ac.setEuler(0, -28, 90); s.ac.vel[2] = 60; for (let i = 0; i < 40 && !s.ac.dead; i++) Z.step(0.5);`); v = await ui(/ACCIDENT/i, 'moment'); must(Object.keys(v.box).join() === 'moment' && !v.ended, 'nobody can live: no tasks, one line, quiet', v.box);

  // ---------------------------------------------------------------- passenger cabin
  await run(`const s = free('air', { time: 'day' }); Z.step(2); s.ac.sys.seatbelts = true; key('KeyO'); key('KeyC'); Z.setView('cabin');`); for (let i = 0; i < 80 && !/Aisle|Window/i.test((await look()).text.place || ''); i++) await p.wait(500); await hold(true); v = await ui();
  must(Object.keys(v.box).sort().join() === 'place,toCockpit' && v.body === 'cabin', 'cabin view: only the place and the way back', v.box);
  must(v.box.toCockpit[0] === 24 && v.box.toCockpit[1] === 24 && v.box.toCockpit[3] === 72 && v.box.place[2] - v.box.place[0] === 356 && v.box.place[3] === 688, 'places of the two controls', v.box);
  const before = v.text.place, ctl = () => p.eval('const c = window.__sim.S.ac.ctl; return [c.roll, c.pitch, c.yaw]'); await hold(false); await p.key('ArrowRight', 'ArrowRight', 300); v = await ui(); const names = [before, v.text.place]; await click('#placeNext'); v = await ui(); names.push(v.text.place); await click('#placePrev'); v = await ui();
  must(new Set(names).size === 3 && v.text.place === names[1], 'arrows and buttons change the place', [names, v.text.place]); must((await ctl()).every((x) => x === 0), 'the aircraft does not steer', await ctl());
  await tap('KeyO'); await tap('KeyC'); await p.eval(`const s = window.__sim.S; s.cabin.medical = true; s.banner('ENG 2 FIRE', 'warn', 30)`); v = await ui(/PAN/, 'status'); must(/^\\ PAN PAN$/.test(v.text.status) && /ENG 2 FIRE/.test(v.text.banner), 'a warning and a new call stay in sight', v.text); fits(v, 'cabin view with a warning');
  await tap('Digit1'); v = await ui(); must(v.view === 'cockpit' && !!v.box.switches && !!v.box.checklist, 'key 1: the panels are as they were', Object.keys(v.box));
  await p.eval(`window.__sim.setView('cabin')`); await ui(); await click('#toCockpit'); v = await ui(); must(v.view === 'cockpit', 'the button goes back too');
  must(!p.logs.length, 'console clean', p.logs.slice(0, 5));

  if (bad) throw new Error(bad + ' checks failed'); console.log('CAPTAIN HUD OK');
};
