// The smoke of a burning engine is one plume: no gap between the puffs at any speed, frame rate and time rate, and not too many cards.
// Usage: URL=http://localhost:8080/ node fx-cdp.mjs plume.mjs
export default async (p) => {
  let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  await p.goto(process.env.URL || 'http://localhost:8080/'); await p.wait(1500);
  for (const [kt, fps, rate] of [[70, 60, 1], [150, 30, 1], [150, 120, 1], [210, 60, 1], [300, 30, 1], [350, 60, 1], [350, 120, 1], [250, 60, 8], [350, 30, 8]]) {
    // the aircraft is moved by hand, without a picture between the steps. The puffs are read from the buffers of the draw call; the smoke fills about 0.4 of a young card
    const r = await p.eval(`const Z=window.__sim; Z.startSession({mode:'free',aircraft:'a320',wx:'clear',time:'day',start:'air'}); const s=Z.S,a=s.ac; a.placeInAir(4000,-9000,2500,270,${kt},{flapIndex:0,gearDown:false}); a.readyToFly(); s.paused=true; a.engines[0].fire=true; Z.setView('orbit'); await new Promise(r=>setTimeout(r,500));
      const m=s.model, dt=${rate}/${fps}, v=[a.vel[1],-a.vel[0]]; let far=0; const sp=Math.hypot(...v); a.gs=sp; const n=Math.ceil(9/dt); for(let i=0;i<n;i++){ m.position.x+=v[0]*dt; m.position.z+=v[1]*dt; m.updateMatrixWorld(true); Z.camera.position.set(m.position.x-v[0]/sp*-300, m.position.y+20, m.position.z+400); Z.camera.lookAt(m.position); Z.camera.updateMatrixWorld(true); Z.fx.update(dt,{ac:a,s,camera:Z.camera}); }
      let g=null; Z.scene.traverse(o=>{ if(o.geometry?.attributes?.iAnim&&o.geometry.attributes.iShape) g=o.geometry; }); const A=g.attributes, L=[]; for(let i=0;i<g.instanceCount;i++){ const t=A.iAnim.array[i*4]; if(t!==0||A.iCol.array[i*4+3]<0.05) continue; const d=-((A.iPos.array[i*3]-m.position.x)*v[0]+(A.iPos.array[i*3+2]-m.position.z)*v[1])/sp, l=Math.max(Math.abs(A.iShape.array[i*4]),Math.abs(A.iShape.array[i*4+1]))*0.4/2; L.push([d-l,d+l]); }
      L.sort((x,y)=>x[0]-y[0]); let end=L[0]?.[0]??1e9, gap=0; const start=end, stop=Math.min(250,sp*3); for(const [x,y] of L){ if(x>stop) break; gap=Math.max(gap,x-end); end=Math.max(end,y); } return {start:+start.toFixed(1),end:+end.toFixed(0),gap:+gap.toFixed(2),cards:Z.fx.count().cards}`);
    ok(r.gap < 0.6 && r.start < 12 && r.end > Math.min(200, kt) && r.cards < 260, `${kt} kt, ${fps} frames/s, time x${rate}: ${JSON.stringify(r)}`);
  }
  const L = p.logs.filter((x) => !/favicon/.test(x)); ok(!L.length, 'console clean ' + L.slice(0, 3).join(' // ')); console.log(bad ? `${bad} FAILED` : 'PLUME: OK');
};
