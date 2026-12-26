// Pictures of the harness page. JOBS='kind:ac:time:view:t1,t2;...' OUT=dir URL=... node real-cdp.mjs fx-shots.mjs
export default async (p) => {
  const U = process.env.URL || 'http://localhost:8113/';
  await p.nav(U + 'dev/test-effects.html?t=0');
  for (let i = 0; i < 240 && !(await p.eval('return !!window.__ready')); i++) await p.wait(500);
  await p.eval(`document.body.className='clean'; ${process.env.PRE || ''}`); await p.wait(+(process.env.WARM || 1500));
  for (const j of process.env.JOBS.split(';')) {
    const [kind, ac, time, view, ts, cam = '', tag = ''] = j.split(':');
    await p.eval(`const F=window.__fx; for (const k of Object.keys(F.cam)) F.cam[k]=null; ${cam ? `Object.assign(F.cam, {${cam.replace(/=/g, ":")}});` : ''} F.start({kind:'${kind}',ac:'${ac}',time:'${time}',view:'${view}'})`);
    for (const t of ts.split(',')) { const r = await p.eval(`const F=window.__fx; F.jump(${t}); await new Promise(r=>setTimeout(r,60)); F.tick(1e-4); return JSON.stringify({...F.fx.count(), calls:F.renderer.info.render.calls, heat:+F.fx.state.heat.toFixed(2), ...F.rescue.status})`); const f = await p.shot(`${kind}-${ac}-${time}-${view}${tag}-${t}s`); console.log(f.split('/').pop(), r); }
  }
};
