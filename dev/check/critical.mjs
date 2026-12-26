// Checkride: a dangerous error ends the test at once, with the real cause, never "below 75". A test without one goes on.
export default async (p) => {
  await p.goto(process.env.URL || 'http://localhost:8080/');
  const must = (ok, text) => { console.log(ok ? 'ok  ' : 'BAD ', text); if (!ok) throw new Error(text); };
  for (const [id, aircraft, wx] of [['x1', 'c172', 'breezy'], ['x2', 'a320', 'clear']]) {
    const r = await p.eval(`__sim.startSession({ mode: 'exam', id: '${id}', aircraft: '${aircraft}', wx: '${wx}', time: 'day' });
      const s = __sim.S; __sim.step(3); const calm = [s.mon.critical, !!s.endRes, s.ended];
      s.ac.readyToFly(); s.ac.placeOnGround(0, 0, 90); const t0 = s.t; let i = 0; while (!s.endRes && i++ < 100) __sim.step(0.05);
      return { calm, critical: s.mon.critical, end: s.endRes, late: s.t - t0 };`);
    console.log(id, JSON.stringify(r));
    must(!r.calm[0] && !r.calm[1] && !r.calm[2], `${id}: the test goes on without an error`);
    must(r.critical && r.end && r.end.ok === false, `${id}: a runway incursion ends the test`);
    must(r.late < 1, `${id}: at once (${r.late.toFixed(2)} s)`);
    must(/runway incursion/i.test(r.end.text) && !/75/.test(r.end.text), `${id}: the reason is the incursion`);
    await p.eval('__sim.step(8)');
    for (let i = 0; i < 60 && !await p.eval("return document.querySelector('#modal').classList.contains('open')"); i++) await p.wait(500);
    const text = await p.eval("return document.querySelector('#modal').innerText"); console.log(JSON.stringify(text));
    must(/runway incursion/i.test(text) && !/below 75|needs? 75|less than 75/i.test(text), `${id}: the debrief says the same`);
  }
  console.log('CRITICAL OK');
};
