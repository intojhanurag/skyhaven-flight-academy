// Every kind of accident on the harness page (dev/test-effects.html): the right effects, the fire service in its time window, foam, sound delay.
// Usage: URL=http://localhost:8113/ node fx-cdp.mjs effects.mjs
export default async (p) => {
  let bad = 0; const ok = (c, t, x) => { console.log((c ? 'ok   ' : 'FAIL ') + t + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) bad++; };
  await p.nav((process.env.URL || 'http://localhost:8113/') + 'dev/test-effects.html?t=0');
  for (let i = 0; i < 240 && !(await p.eval('return !!window.__ready')); i++) await p.wait(500);
  // peak: the most of each thing between the start and t. last: at t
  const run = (kind, ac, t, more = '') => p.eval(`const F=window.__fx, peak={}; F.start({kind:'${kind}',ac:'${ac}',time:'day',view:'chase'}); const c=F.cur; ${more}
    while(c.t<${t}) { F.sim(1/30); const n=F.fx.count(); for (const k in n) peak[k]=Math.max(peak[k]||0,n[k]); } F.tick(1e-4);
    return { peak, last:F.fx.count(), fire:{...F.fx.state.fire}, heat:F.fx.state.heat, smoke:F.fx.state.smoke, sounds:F.fx.stats.sounds.slice(), bursts:F.fx.stats.bursts, resc:{...F.rescue.status} }`);
  const has = (r, n) => r.sounds.some((s) => s.name === n);
  for (const ac of ['a320', 'c172']) {
    const J = ac === 'a320', E = {
      'hard-landing': (r) => r.peak.cards >= 6 && !r.peak.fires, 'tail-strike': (r) => r.peak.streaks > 60 && !r.peak.fires && has(r, 'scrape-hit'), 'wing-strike': (r) => r.peak.streaks > 40 && !r.peak.fires, 'pod-strike': (r) => r.peak.streaks > 40 && !r.peak.fires,
      'nose-gear': (r) => r.peak.streaks > 60 && r.fire.nose, belly: (r) => r.peak.streaks > 150 && !r.peak.fires && !r.peak.fireballs && r.last.strips > 20 && has(r, 'scrape-hit'), 'tyre-burst': (r) => r.bursts === 1 && r.peak.bits >= 9 && !r.peak.fires && has(r, 'tyre-burst'),
      overrun: (r) => r.peak.cards > 6 && r.last.strips > 10 && !r.peak.fires, 'veer-off': (r) => r.peak.cards > 6 && r.last.strips > 10 && !r.peak.fires, 'taxi-contact': (r) => r.peak.bits >= 5 && !r.peak.fires && has(r, 'metal-crash'),
      collision: (r) => r.peak.fireballs === 1 && r.peak.bits >= 24 && r.fire.right, ditching: (r) => r.peak.splashes === 1 && r.peak.cards > 30 && !r.peak.fires && has(r, 'splash'), 'ditching-hard': (r) => r.peak.splashes === 1 && !r.peak.fires && has(r, 'splash'), brakes: (r) => r.peak.fires === 1,
    };
    for (const k in E) { const r = await run(k, ac, 14); ok(E[k](r), `${ac} ${k}`, r); }
    const g = await run('gear-collapse', ac, 24); ok(g.fire.left && g.last.fires >= 1 && g.last.smoke > 8 && g.last.top > (J ? 60 : 20) && !g.peak.fireballs, `${ac} gear-collapse with an open tank: fire on the left, smoke column after 20 s (${Math.round(g.last.top)} m), no fireball`, g);
    const h = await run('high-energy', ac, 8); ok(h.peak.fireballs === 1 && h.last.bits > 40 && h.last.parts >= (J ? 6 : 4) && h.last.fires >= 2 && h.state !== 0, `${ac} high-energy: fireball, ${h.last.parts} main parts, ${h.last.bits} fragments, ${h.last.fires} fires`, h);
  }
  // sound comes later than the picture: distance / 340 m/s
  const far = await p.eval(`const F=window.__fx; F.cam.at=[-300,30,-2200]; F.start({kind:'high-energy',ac:'a320'}); while(F.cur.t<1.2) F.sim(1/30); F.cam.at=null; return F.fx.stats.sounds`); const b = far.find((s) => s.name === 'boom-far'); ok(b && b.dist > 1400 && Math.abs(b.delay - b.dist / 340) < 1e-6 && b.delay > 4, `far blast: ${b?.dist.toFixed(0)} m, heard after ${b?.delay.toFixed(1)} s`, far);
  // the fire service
  const f = await p.eval(`const F=window.__fx; F.start({kind:'gear-collapse',ac:'a320'}); const o={path:1e9,pave:0,n:0}; const {surfaceAt}=await import('/src/airport.js'); let stop=0; while(F.cur.t<330) { F.sim(1/20); const s=F.cur.s, r=F.rescue, A=s.aftermath?.t; if (A===undefined) continue; stop ||= F.cur.t; if (r.status.rolling && o.roll===undefined) o.roll=A; if (r.status.arrived && o.arrive===undefined) { o.arrive=A; o.heat0=F.fx.state.heat; }
      if (o.arrive!==undefined && o.heat60===undefined && A>o.arrive+64) { o.heat60=F.fx.state.heat; o.foam60=r.status.foam; } for (const u of r.fleet) if (u.out && u.v>1) { o.n++; const g=surfaceAt(u.x,u.z); if (g!=='grass') o.pave++; o.path=Math.min(o.path, Math.hypot(u.x-F.cur.ac.x,u.z-F.cur.ac.z)); } }
    o.heatEnd=F.fx.state.heat; o.domes=F.fx.count().foam; o.still=r2(F); return o; function r2(F){return F.rescue.fleet.map(u=>[u.k,Math.round(Math.hypot(u.x-F.cur.ac.x,u.z-F.cur.ac.z)),+F.THREE.MathUtils.radToDeg(u.h).toFixed()])}`);
  ok(f.arrive >= 118 && f.arrive <= 182, `fire service there ${f.arrive?.toFixed(0)} s after the stop`, f); ok(f.path > 20, `no vehicle comes nearer than ${f.path.toFixed(0)} m to the aircraft`); ok(f.pave / f.n > 0.75, `${Math.round(100 * f.pave / f.n)} % of the way on pavement`); ok(f.heat60 < 0.2 * f.heat0, `foam: heat ${f.heat0?.toFixed(2)} goes to ${f.heat60?.toFixed(2)} in one minute`, f); ok(f.heatEnd < 0.01 && f.domes > 60, `fire out, ${f.domes} foam areas`, f); console.log('     stopped at', JSON.stringify(f.still));
  const n = await p.eval(`const F=window.__fx; F.start({kind:'belly',ac:'a320'}); while(F.cur.t<230) F.sim(1/20); return {...F.rescue.status, foam2:F.fx.count().foam, d:F.rescue.fleet.map(u=>u.on)}`); ok(n.arrived && n.foam === 0 && n.foam2 === 0, 'belly landing without fire: they come and stand by, no foam', n);
  const w = await p.eval(`const F=window.__fx; F.start({kind:'ditching',ac:'a320'}); while(F.cur.t<200) F.sim(1/20); return {...F.rescue.status, mode:F.rescue.mode}`); ok(!w.arrived && w.mode === 'far', 'ditching far out at sea: no fire engines on the water', w);
  const rd = await p.eval(`const F=window.__fx; F.fx.setIntensity('reduced'); F.start({kind:'high-energy',ac:'a320'}); let m=0; while(F.cur.t<4){F.sim(1/30); m=Math.max(m,F.fx.count().cards);} F.fx.setIntensity('full'); return m`); ok(rd < 420, `reduced: at most ${rd} cards`);
  const z = await p.eval(`const F=window.__fx; F.fx.reset(); F.rescue.reset(); return F.fx.count()`); ok(!z.cards && !z.fires && !z.parts && !z.strips && !z.foam && !z.bits, 'reset removes everything', z);
  // every new sound gives a signal, with the files and without them
  const a = await p.eval(`const { createAudio, createBank, SOUNDS } = await import('/src/audio.js'); const out={}; const names=['boom-far','boom-near','metal-crash','scrape-hit','tyre-burst','splash'], loops=['fire','scrape','siren','water','foam'], cab=['belt-chime','call-chime','crew-call','emergency-call','murmur','lav-flush','lav-door','cart','belts-click','mask-drop','slide-inflate','evac-horn','panic','run','bins-open'];
    for (const files of [true,false]) for (const [kind,list] of [['event',names],['loop',loops],['cabin',cab]]) for (const n of list) { const c=new OfflineAudioContext(1,44100*2,44100); let bank=null; if (files) { bank=createBank(); await Promise.all(['shared','accident','cabin'].map(g=>bank.load(c,g))); } const A=createAudio(c,bank); A.setVolume(1); A.update({type:'a320',view:'external',engines:[],ias:0,onGround:true,groundSpeed:0,surface:'apron'},0.03);
      if (kind==='event') A.event(n,{dist:30,delay:0.1,vol:1}); else if (kind==='loop') A.loop(n,1,{dist:10}); else A.cabin(n,{volume:1,loop:['murmur','panic','run','cart','evac-horn'].includes(n)}); const b=await c.startRendering(), d=b.getChannelData(0); let q=0,m=0; for (let i=0;i<d.length;i++){q+=d[i]*d[i]; m=Math.max(m,Math.abs(d[i]));} out[(files?'':'synth ')+n]=[+(20*Math.log10(Math.sqrt(q/d.length)+1e-9)).toFixed(0),+m.toFixed(2)]; } return out;`);
  const quiet = Object.entries(a).filter(([, v]) => v[0] < -62); console.log('     level dB, peak:', JSON.stringify(a)); ok(!quiet.length, 'all new sounds give a signal, also without the files', quiet); ok(Object.values(a).every((v) => v[1] <= 1), 'no sound clips');
  console.log(bad ? `${bad} FAILED` : 'EFFECTS: OK');
};
