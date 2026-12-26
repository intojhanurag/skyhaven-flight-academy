// Smoke test: every lesson, emergency and exam starts, runs, and every check/task/end function executes without an exception.
export default async (p) => {
  await p.goto((process.env.URL || 'http://localhost:8080/'));
  await p.wait(3000);
  const out = await p.eval(`
    const sc = await import('/src/scenarios.js');
    const sim = window.__sim, res = [];
    const run = (mode, it, secs) => {
      const r = { id: it.id };
      try {
        sim.startSession({ mode, id: it.id, aircraft: it.aircraft, wx: it.wx || 'clear', time: it.time || 'day' });
        const s = sim.S;
        if (mode === 'lesson') for (const st of it.steps) { st.check(s, { t: 0 }, 0.016); if (typeof st.say !== 'string') throw new Error('no say'); }
        sim.step(secs);
        const s2 = sim.S;
        r.t = +s2.t.toFixed(0); r.ended = s2.ended; r.crashed = s2.ac.crashed ? s2.ac.crashReason : false; r.alt = Math.round(s2.ac.altFt); r.ias = Math.round(s2.ac.ias);
        if (mode === 'lesson') { r.step = s2.stepIdx; for (const st of it.steps) st.check(s2, { t: 0 }, 0.016); if (it.fail) r.fail = it.fail(s2); }
        if (mode === 'emergency') { r.active = !!s2.st.active; r.tasks = it.tasks.map((t) => (t.done(s2, s2.st) ? 1 : 0)).join(''); r.end = JSON.stringify(it.end(s2, s2.st) || null).slice(0, 90); }
        if (mode === 'exam') r.fin = sc.examFinished(s2);
        r.pen = s2.mon.result(75).items.map((i) => i.text.slice(0, 40)).slice(0, 4);
        r.modal = document.querySelector('#modal').classList.contains('open') || getComputedStyle(document.querySelector('#modal')).display !== 'none';
      } catch (e) { r.error = e.stack.split('\\n').slice(0, 4).join(' | '); }
      res.push(r);
    };
    for (const it of sc.LESSONS) run('lesson', it, 25);
    for (const it of sc.EMERGENCIES) run('emergency', it, 60);
    for (const it of sc.EXAMS) run('exam', it, 20);
    return res;
  `);
  for (const r of out) console.log(JSON.stringify(r));
};
