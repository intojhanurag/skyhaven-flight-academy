// Engine fire, at 1280x720 and 1440x900: the fire banner stays while the engine burns, the fire procedure and the stick picture never overlap, and the guarded fire switches can be read with the overhead panel open.
export default async (p) => {
  const { spawnSync } = await import('node:child_process');
  if (!process.env.W) {   // the size of the browser is set at its start: one run for each size
    const bad = [['1280', '720'], ['1440', '900']].filter(([W, H]) => spawnSync(process.execPath, ['cdp.mjs', 'fire.mjs'], { stdio: 'inherit', env: { ...process.env, W, H } }).status);
    if (bad.length) throw new Error('failed at ' + bad.map((b) => b.join('x')).join(', '));
    return console.log('FIRE OK');
  }
  await p.goto(process.env.URL || 'http://localhost:8080/');
  const key = (c) => p.eval(`for (const t of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(t, { code: '${c}' }))`);
  const must = (ok, text) => { console.log(ok ? 'ok  ' : 'BAD ', process.env.W, text); if (!ok) throw new Error(text); };
  const look = () => p.eval(`const s = __sim.S, box = (q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r && [r.left, r.top, r.right, r.bottom].map(Math.round); };
    const sw = () => [...document.querySelectorAll('#swBody .sw[data-id^="fire"], #swBody .sw[data-id^="agent"]')].map((e) => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; });
    const b = box('#swBody'), rows = sw();
    return { t: Math.round(s.t), burns: s.ac.engines.some((e) => e.fire), banner: document.querySelector('#banner').className + ' ' + document.querySelector('#banner').innerText, coach: box('#coach'), stick: box('#inputs'), body: b, rows, clipped: rows.filter((r) => r[0] < b[1] - 1 || r[1] > b[3] + 1).length };`);
  await p.eval("__sim.startSession({ mode: 'emergency', id: 'e5', aircraft: 'a320', wx: 'clear', time: 'day' }); __sim.step(16)"); await p.wait(800);
  await key('KeyO'); await key('KeyC');
  for (const wait of [0, 7, 12]) {
    await p.eval(`__sim.step(${wait})`); await p.wait(900);
    const r = await look(), a = r.coach, b = r.stick; console.log(JSON.stringify(r));
    must(r.burns, `t ${r.t} s: the engine burns`);
    must(/^warn .*fire/i.test(r.banner), 'the fire banner is on');
    must(a && b && (a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]), 'procedure and stick do not overlap');
    must(r.rows.length > 0 && !r.clipped, 'the fire switches are fully visible');
  }
  if (process.env.OUT) await p.shot('B01-fire-switches-' + process.env.W);
  await p.eval('__sim.S.ac.engines[0].fire = false; __sim.step(1)'); await p.wait(900);
  must(!/ENG 1 FIRE/.test((await p.eval("const b = document.querySelector('#banner'); return b.className && b.innerText"))), 'the banner goes when the fire is out');
};
