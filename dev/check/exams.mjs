// Checkride flown to the end (the AI captain has the controls, the examiner marks it), then the licence must show in the logbook.
export default async (p) => {
  await p.goto((process.env.URL || 'http://localhost:8080/')); await p.wait(2500);
  for (const id of ['x1', 'x2']) {
    console.log(id, JSON.stringify(await p.eval(`const sim = window.__sim; const { AIPilot } = await import('/src/autopilot.js'); const sc = await import('/src/scenarios.js'); const it = sc.byId('${id}');
      sim.startSession({ mode: 'exam', id: it.id, aircraft: it.aircraft, wx: it.wx, time: 'day', grade: true });
      const s = sim.S; s.ai = new AIPilot(s.ac, s.wx);
      for (let i = 0; i < 40000 && !s.ended; i++) { Object.assign(s.atc.clear, { taxi: true, enter: true, takeoff: true, land: true, taxiIn: true }); sim.step(0.5); }
      return { t: Math.round(s.t), ended: s.ended, modal: document.querySelector('#modalBox').innerText.replace(/\\n+/g, ' | ').slice(0, 500) };`)));
    if (id === 'x1') { await p.wait(1200); await p.shot('debrief-exam'); }
  }
  await p.eval(`document.querySelector('#modalBox button[data-act="menu"]').click(); await new Promise(r => setTimeout(r, 300)); document.querySelector('#nav button[data-go="logbook"]').click();`);
  await p.wait(800); await p.shot('m-logbook');
  console.log('licence:', await p.eval(`return document.querySelector('#licence').innerText.replace(/\\n/g, ' ')`));
};
