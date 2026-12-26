// The real game: four accidents (runway, belly, water, terrain). Checks: effects appear, nothing is left after a reset, no leak after 5 crashes, console clean.
// Pictures when SHOTS=1 (VIEW=chase|cockpit|tower). Usage: URL=http://localhost:8113/ node fx-cdp.mjs effects-game.mjs
export const CASES = {
  runway: { ac: 'a320', x: -300, z: 2, alt: 60, kt: 140, vs: -2900, pitch: 1, flap: 3, gear: true },
  belly: { ac: 'a320', x: -1100, z: 0, alt: 22, kt: 122, vs: -330, pitch: 4, flap: 4, gear: false },
  ditch: { ac: 'a320', x: 700, z: -9000, alt: 60, kt: 130, vs: -380, pitch: 8, flap: 4, gear: false },
  terrain: { ac: 'a320', x: -900, z: -300, alt: 900, kt: 260, vs: -9000, pitch: -20, flap: 0, gear: false },
  hard: { ac: 'a320', x: -900, up: 0.3, kt: 135, vs: -720, pitch: 4, flap: 4, gear: true },
  gear: { ac: 'a320', x: -900, up: 0.3, kt: 135, vs: -1300, pitch: 4, flap: 4, gear: true },
  tail: { ac: 'a320', x: -900, up: 0.6, kt: 120, vs: -300, pitch: 15.5, flap: 4, gear: true },
  overrun: { ac: 'a320', x: 1440, up: 0.15, kt: 60, vs: -60, pitch: 0, flap: 4, gear: true, brake: 1 },
  cessna: { ac: 'c172', x: -500, z: 0, alt: 120, kt: 80, vs: -2400, pitch: -8, flap: 0, gear: true },
};
export const START = (c, time = 'day') => `const Z=window.__sim; Z.startSession({mode:'free',aircraft:'${c.ac}',wx:'${process.env.WX || 'clear'}',time:'${time}'}); const s=Z.S, a=s.ac;
  a.placeInAir(${c.x},${c.z || 0},${c.alt || 60},90,${c.kt},{flapIndex:${c.flap},gearDown:${c.gear}}); ${c.up ? `a.pos[2]=-(a.spec.gear.left[2]+${c.up}); a.airTime=60;` : ''} a.readyToFly(); a.setEuler(0,${c.pitch},90); a.vel[2]=${-c.vs}*0.00508; a.ctl.throttle=0; a.ctl.parkBrake=false; window.__kinds=[]; const ev=a.events.push.bind(a.events); a.events.push=(...e)=>{for(const x of e) if(x.type==='impact') window.__kinds.push(x.kind+(x.fire?'+fire':'')); return ev(...e);}; a.fuelKg=${c.ac === 'a320' ? 6000 : 100}; s.flags.flew=true; ${c.brake ? 'a.ctl.brake=1;' : ''}`;
/** Time runs fast: physics, effects and fire service, without pictures. */
export const ADV = (sec) => `{const Z=window.__sim,s=Z.S,a=s.ac,m=s.model; for(let t=0;t<${sec};t+=0.05){Z.step(0.05); m.position.set(a.x,a.y,a.z); m.rotation.set(a.pitch*Math.PI/180,-a.hdg*Math.PI/180,-a.roll*Math.PI/180); Z.fx.pose(m,a,0.05); m.updateMatrixWorld(true); Z.fx.update(0.05,{ac:a,s,camera:Z.camera}); Z.rescue.update(0.05,{ac:a,s});}}`;
const HIDE = `document.head.insertAdjacentHTML('beforeend','<style id=fxhide>#hud,#ui,.ui,#panel,#modal,#banner,#moment,#coach,#toasts,#flash,body>div:not(#gl):not(#panel){visibility:hidden!important}</style>');`;
export default async (p) => {
  const U = process.env.URL || 'http://localhost:8113/', want = (process.env.ONLY || Object.keys(CASES).join()).split(','); const TAG = process.env.TAG || ''; let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
  await p.goto(U); await p.wait(2500); if (process.env.SHOTS) await p.eval(HIDE);
  const real = await p.eval(`const Z=window.__sim; Z.startSession({mode:'free',aircraft:'a320',wx:'clear',time:'day'}); return 'dead' in Z.S.ac`); if (!real) console.log('     physics without impact events: hard, gear, tail, overrun are left out');
  for (const n of want) { if (!real && /hard|gear|tail|overrun/.test(n)) continue;
    const c = CASES[n]; await p.eval(START(c, process.env.TIME) + (process.env.VIEW ? `Z.setView('${process.env.VIEW}');` : '')); let hit = false; for (let i = 0; i < 160 && !hit; i++) { await p.wait(100); hit = await p.eval(`const Z=window.__sim, a=Z.S.ac; return a.crashed||a.ditched||!!a.wreck||a.damage.scrape||window.__kinds.length>0`); }
    let most = 0, most2 = 0; const st = () => p.eval(`const Z=window.__sim; return {...Z.fx.count(), reason:Z.S.ac.crashReason, kinds:window.__kinds.join(), gs:+Z.S.ac.gs.toFixed(1), calls:Z.renderer.info.render.calls, sounds:Z.fx.stats.sounds.map(x=>x.name).join()}`);
    for (let i = 0; i < 9 && /belly|hard/.test(n); i++) { const q = await st(); most = Math.max(most, q.streaks); most2 = Math.max(most2, q.cards); await p.wait(110); }
    for (const [k, t] of [['a', 250], ['b', 1800], ['c', 3200]]) { await p.wait(t); if (process.env.SHOTS) await p.shot(`game-${n}-${k}${TAG}`); if (k === 'b') { const r = await st(); r.streaks = Math.max(r.streaks, most); console.log(n, JSON.stringify(r));
      ok(hit, n + ': it hits'); if (n === 'belly') ok(r.streaks > 0 && r.fires === 0 && r.fireballs === 0, 'belly: sparks, no fire'); if (n === 'ditch') ok(r.splashes > 0 && r.fires === 0, 'ditch: splash, no fire'); if (n === 'hard') ok(most2 >= 4 && r.fires === 0, 'hard landing: tyre smoke, no fire'); if (n === 'tail') ok(/scrape-hit/.test(r.sounds) && r.fires === 0, 'tail strike: scrape sound, no fire'); if (n === 'overrun') ok(r.strips > 8 && r.fires === 0, 'overrun: ruts in the grass, no fire'); if (n === 'terrain') ok(r.fireballs === 1 && r.bits > 30 && r.parts > 3, 'terrain: fireball, pieces'); if (/runway|gear/.test(n)) ok(r.fires > 0, n + ': fuel fire'); } }
    if (process.env.SHOTS) { await p.eval(ADV(60)); await p.wait(300); await p.shot(`game-${n}-d${TAG}`); }
    if (n === 'gear') {   // the captain can live: the fire service comes and puts the fire out
      const q = () => p.eval(`const Z=window.__sim; return {...Z.rescue.status, heat:Z.fx.state.heat, alive:!Z.S.ac.dead, foam3d:Z.fx.count().foam}`); let r, t = 60;
      for (; t < 330; t += 10) { await p.eval(ADV(10)); r = await q(); if (r.arrived) break; } const h0 = r.heat; await p.eval(ADV(8)); await p.wait(300); if (process.env.SHOTS) await p.shot(`game-${n}-e${TAG}`);
      await p.eval(ADV(60)); await p.wait(300); r = await q(); if (process.env.SHOTS) await p.shot(`game-${n}-f${TAG}`); console.log('gear: arrived', t, 's, heat', h0, '->', r.heat, JSON.stringify(r));
      ok(r.arrived && h0 > 0.3 && r.heat < h0 * 0.2, 'gear collapse: the fire service puts the fire out'); }
  }
  // leak: five times the worst case, and back to the menu. The first run fills the caches (cut meshes, soot materials), so it is not counted
  if (!process.env.ONLY) {
    const mem = []; for (let i = 0; i < 6; i++) { await p.eval(START(CASES.terrain)); for (let k = 0; k < 80; k++) { await p.wait(100); if (await p.eval('return window.__sim.S.ac.crashed')) break; } await p.wait(900); await p.eval(ADV(20)); await p.wait(200);
      mem.push(await p.eval(`const Z=window.__sim; Z.startSession({mode:'free',aircraft:'a320',wx:'clear',time:'day'}); await new Promise(r=>setTimeout(r,700)); const m=Z.renderer.info; return [m.memory.geometries,m.memory.textures,m.programs.length,Z.scene.children.length,JSON.stringify(Z.fx.count()),m.programs.map(g=>g.name+' '+g.type+' '+g.cacheKey.slice(-230))]`)); }
    for (const m of mem) console.log(' after reset', JSON.stringify(m.slice(0, 5))); ok(mem.slice(1).every((m) => m[0] === mem[1][0] && m[1] === mem[1][1] && m[3] === mem[1][3]), 'no leak in 5 cycles (geometries, textures, objects)');
    // a shared shader is compiled when it is first in view, sometimes only in a later crash (seen: +2, then steady for 9 crashes). A leak adds at least one in each cycle
    ok(mem[5][2] - mem[1][2] < 4, 'no leak of shader programs'); for (let i = 1; i < 6; i++) for (const k of mem[i][5]) if (!mem[i - 1][5].includes(k)) console.log('     late shader:', k); ok(/"cards":0.*"streaks":0,"strips":0,"patches":0,"bits":0,"parts":0,"foam":0,"fires":0/.test(mem[5][4]), 'reset removes everything');
  }
  console.log(bad ? `${bad} FAILED` : 'EFFECTS IN THE GAME: OK');
};
