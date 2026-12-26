// The accident at Innsbruck (Google scenery): marks lie on the runway, the fire service finds a way, fire and smoke stand on the ground.
// The server needs GOOGLE_MAPS_KEY. Usage: OUT=dir URL=http://localhost:8113/ node fx-cdp.mjs effects-lowi.mjs
export default async (p) => {
  let bad = 0; const ok = (c, t, x) => { console.log((c ? 'ok   ' : 'FAIL ') + t + (c ? '' : '  ' + JSON.stringify(x))); if (!c) bad++; };
  await p.goto((process.env.URL || 'http://localhost:8113/') + '?devroot=1'); await p.wait(1500);
  ok(await p.eval(`return await window.__sim.startSession({mode:'free',airport:'LOWI',aircraft:'a320',start:'final',wx:'clear',time:'day'})`), 'Innsbruck starts');
  await p.eval(`document.head.insertAdjacentHTML('beforeend','<style>body>div:not(#gl):not(#panel){visibility:hidden!important}</style>'); const Z=window.__sim, s=Z.S, a=s.ac; Z.setView('chase'); const {AIRPORT}=await import('/src/airport.js'); const R=AIRPORT.runway; window.__R=R;
    a.placeInAir(R.x1+350,R.z,1900+45,90,140,{flapIndex:3,gearDown:true}); a.readyToFly(); a.setEuler(0,1,90); a.vel[2]=4300*0.00508; a.ctl.throttle=0; a.ctl.parkBrake=false; s.flags.flew=true;`);
  for (let i = 0; i < 100; i++) { await p.wait(100); if (await p.eval('const a=window.__sim.S.ac; return a.crashed||!!a.wreck')) break; }
  await p.wait(600); if (process.env.OUT) await p.shot('lowi-1-impact'); await p.wait(4500); if (process.env.OUT) await p.shot('lowi-2-5s'); for (let i = 0; i < 80; i++) { if (await p.eval('const s=window.__sim.S; return s.ended||s.ac.gs<0.3||s.ac.crashed&&!s.ac.contact')) break; await p.wait(500); } await p.wait(1500);
  const r = await p.eval(`const Z=window.__sim, s=Z.S, a=s.ac; const F=(n)=>{for(let i=0;i<n*20;i++){Z.fx.update(.05,{ac:a,s,camera:Z.camera});Z.rescue.update(.05,{ac:a,s});}}; F(80); return {n:Z.fx.count(),reason:a.crashReason}`); await p.wait(500); if (process.env.OUT) await p.shot('lowi-3-90s'); ok(r.n.fires > 0 && r.n.strips > 5, 'fire and marks', r);
  const q = await p.eval(`const Z=window.__sim, s=Z.S, a=s.ac; let t=0; while(t<200&&!Z.rescue.status.arrived){for(let i=0;i<20;i++){Z.fx.update(.05,{ac:a,s,camera:Z.camera});Z.rescue.update(.05,{ac:a,s});}t++;} for(let i=0;i<300;i++){Z.fx.update(.05,{ac:a,s,camera:Z.camera});Z.rescue.update(.05,{ac:a,s});} const {groundHeight}=await import('/src/terrain.js'); return {t,mode:Z.rescue.mode,...Z.rescue.status,v:Z.rescue.fleet.map(u=>[u.k,Math.round(Math.hypot(u.x-a.x,u.z-a.z)),+(u.y-groundHeight(u.x,u.z)).toFixed(2)])}`); await p.wait(500);
  ok(q.arrived, `the fire service is there: ${JSON.stringify(q.v)}`, q); if (process.env.OUT) { await p.shot('lowi-4-foam'); await p.eval(`const Z=window.__sim; Z.cam.yaw=1.2; Z.cam.pitch=0.02;`); await p.wait(700); await p.shot('lowi-5-foam-side'); }
  console.log(bad ? `${bad} FAILED` : 'INNSBRUCK: OK');
};
