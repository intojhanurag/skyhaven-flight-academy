// The A320 has three accidents in the real game: aftermath, keys of the captain, report, pilot record.
export default async (p) => {
  await p.goto(process.env.URL || 'http://localhost:8080/');
  let bad = 0; const must = (ok, text, info = '') => { console.log(ok ? 'ok  ' : 'BAD ', text, info && JSON.stringify(info)); if (!ok) bad++; };
  const start = (seed, js) => p.eval(`localStorage.clear(); const { store } = await import('/src/ui.js'); if (${seed} === 5) store.reset();
    __sim.startSession({ mode: 'free', aircraft: 'a320', wx: 'clear', time: 'day', start: 'final', seed: ${seed} }); const s = __sim.S, ac = s.ac; __sim.step(1); s.atc.clear.land = true;
    window.put = (x, up, kt, fpm, pitch) => { ac.placeInAir(x, 0, 60, 90, kt, { flapIndex: 4, gearDown: true }); ac.pos[2] = -(ac.spec.gear.left[2] + up); ac.setEuler(0, pitch, 90); ac.vel[2] = fpm * 0.3048 / 60; ac.ctl.throttle = 0; ac.airTime = 60; };
    ${js}`);
  const state = () => p.eval(`const s = __sim.S, a = s.aftermath, w = s.ac.wreck; return { view: __sim.cam.view, crashed: s.ac.crashed, dead: s.ac.dead, wreck: w && { kind: w.kind, fire: w.fire, ok: w.survivable, stop: w.stoppedAt != null }, after: a && { t: +a.t.toFixed(1), stopT: +a.stopT.toFixed(1), arrivalT: a.arrivalT, skip: typeof a.skip }, evac: s.cabin.evac, run: s.ac.anyEngine, st: s.out.state, prompt: document.querySelector('#radioPrompt').innerText, head: document.querySelector('#coachHead').innerText, hint: document.querySelector('#coachHint').innerText, btn: document.querySelector('#coachBtn').innerText, btnOn: document.querySelector('#coachBtn').style.display, ended: s.ended }; `);
  const ui = async (re) => { let q; for (let i = 0; i < 40; i++) { q = await state(); if (re.test(q.prompt + q.head)) break; await p.wait(400); } return q; };   // a slow machine draws few frames
  const report = async () => { for (let i = 0; i < 40 && !await p.eval("return document.querySelector('#modal').classList.contains('open')"); i++) await p.wait(300);
    return p.eval(`const { store } = await import('/src/ui.js'), { licenceStatus } = await import('/src/outcome.js'), r = __sim.S.out.report(); return { text: document.querySelector('#modal').innerText.replace(/\\n+/g, ' | '), r, safety: JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => localStorage[k].includes('safety')))).safety, lic: licenceStatus(store.data) };`); };

  // 1. gear collapse with fire; the captain does the duties with the keys
  await start(5, 'put(-900, 0.3, 135, 1250, 4); s.cabin.braceCalled = s.t - 25;');
  await p.eval('__sim.step(3)'); let q = await state();
  must(q.crashed && !q.dead && q.wreck.kind === 'gear-collapse' && q.wreck.fire && q.after, 'gear collapse: a survivable accident, the flight goes on', q.wreck);
  must(q.view === 'cockpit' && q.after.skip === 'function', 'the captain stays in the cockpit', q.after);
  await p.eval('for (let i = 0; i < 60 && !__sim.S.cabin.stopped; i++) __sim.step(1)'); q = await ui(/evacuate/i);
  must(/evacuate/i.test(q.prompt) && /decision/i.test(q.head) && /skip to report/i.test(q.btn) && q.btnOn === 'flex', 'the card offers the two commands and the skip button', { prompt: q.prompt, head: q.head, hint: q.hint, btn: q.btn });
  await p.shot('outcome-decision');
  await p.key('KeyB'); await p.eval(`for (const id of ['eng1', 'eng2', 'fire1', 'fire2']) __sim.S.sw.find((w) => w.id === id)?.set(id.startsWith('fire')); __sim.step(4)`);
  await p.key('Digit9'); await p.eval('__sim.step(20)'); await p.wait(300); q = await state();
  must(q.evac.ordered && q.st.phase === 'evacuation', 'key 9 orders the evacuation', q.st); await p.shot('outcome-evacuation');
  await p.eval('__sim.step(400)'); let f = await report();
  must(f.r.class === 'accident' && f.r.damage === 'destroyed' && f.r.souls.total > 90 && f.r.evacuation.by === 'captain' && f.r.evacuation.done, 'report: accident, evacuation by the captain', { inj: f.r.injuries, evac: f.r.evacuation });
  must(/ACCIDENT/i.test(f.text) && /Probable cause/i.test(f.text) && /On board/i.test(f.text) && /Injuries/i.test(f.text), 'the debrief shows class, souls, injuries, damage and cause'); console.log(f.text.slice(0, 1200)); await p.wait(1200); await p.shot('outcome-debrief');
  must(f.safety.events.length === 1 && f.lic.a320.state === (f.r.injuries.serious + f.r.injuries.fatal || f.r.damage === 'destroyed' ? 'suspended' : f.lic.a320.state), 'the accident is in the pilot record', f.lic);

  // 2. overrun: remain seated, then skip
  await start(6, 'put(1440, 0.15, 48, 60, 0); ac.ctl.brake = 1;');
  await p.eval('for (let i = 0; i < 90 && !__sim.S.aftermath; i++) __sim.step(1); __sim.step(2); for (let i = 0; i < 40 && !__sim.S.cabin.stopped; i++) __sim.step(1)'); q = await ui(/remain/i);
  must(!q.crashed && q.wreck?.kind === 'overrun' && !q.wreck.fire && q.after, 'overrun: no fire, no crash, the captain decides', { ...q.wreck, prompt: q.prompt });
  await p.key('Digit9'); q = await state(); must(!q.evac.ordered, 'no danger: the first press of 9 asks again');
  await p.key('Digit0'); q = await state(); must(await p.eval('return __sim.S.cabin.remainSeated'), 'key 0: remain seated'); await p.shot('outcome-remain');
  await p.key('Tab'); await p.eval('__sim.step(1)'); f = await report();
  must(f.r.class === 'serious incident' && f.r.injuries.fatal === 0 && f.r.evacuation.ordered === false, 'Tab skips to the report: serious incident, nobody died', { cls: f.r.class, inj: f.r.injuries }); console.log(f.text.slice(0, 700));

  // 3. high energy
  await start(8, 'ac.placeInAir(-3000, -3000, 700, 90, 260, { flapIndex: 0, gearDown: false }); ac.setEuler(0, -28, 90); ac.vel[2] = 60;');
  await p.eval('for (let i = 0; i < 40 && !__sim.S.ac.dead; i++) __sim.step(0.5); __sim.step(1)'); q = await state();
  must(q.dead && !q.wreck.ok && q.wreck.fire?.kind === 'fireball' && !q.after && q.view !== 'cockpit' && !q.ended, 'high energy: not survivable, outside view, a short hold', { wreck: q.wreck, view: q.view }); await p.wait(500); await p.shot('outcome-highenergy');
  await p.eval('__sim.step(8)'); f = await report();
  must(f.r.injuries.fatal === f.r.souls.total && f.r.class === 'accident', 'report: nobody could live', f.r.injuries); must(f.lic.a320.state === 'suspended' && f.safety.events.length >= 1, 'licence suspended', f.lic.text); console.log(f.text.slice(0, 900));

  // 4. the cabin before a take-off: keys 7 ; and \\
  await p.eval(`__sim.startSession({ mode: 'free', aircraft: 'a320', wx: 'clear', time: 'day', start: 'hold' }); __sim.step(1)`); q = await ui(/cabin crew/i);
  must(/cabin crew, prepare for take-off/i.test(q.prompt), 'at the holding point the card offers the cabin call', q.prompt); await p.wait(300); await p.shot('outcome-cabin');
  await p.key('Digit7'); await p.eval('__sim.step(60)'); must(await p.eval('return __sim.S.cabin.secure'), 'key 7: "Cabin secure" after the work');
  await p.key('Semicolon'); await p.eval('__sim.step(8)'); must(await p.eval('return !__sim.S.ac.sys.seatbelts && !__sim.S.cabin.secure'), 'key ; sign OFF: the cabin is not secure any more');
  await p.key('Backslash'); must(await p.eval('return __sim.S.pan === true && !__sim.S.mayday'), 'key \\\\: PAN PAN, not MAYDAY');
  must(p.logs.length === 0, 'console clean', p.logs.slice(0, 5));
  if (bad) throw new Error(bad + ' checks failed'); console.log('OUTCOME OK');
};
