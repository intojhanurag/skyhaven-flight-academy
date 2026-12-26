// The real airport inside the real game. The server must run in development mode (all pages share one Google root request).
// Usage: URL=http://localhost:8080/ node real-cdp.mjs real-game.mjs      ONLY=land,takeoff,mountain,back,leak,nokey,slow,fail
const U = (process.env.URL || 'http://localhost:8080/') + '?devroot=1';
const only = (k) => !process.env.ONLY || process.env.ONLY.split(',').includes(k);
const START = (o) => `return await window.__sim.startSession(${JSON.stringify({ mode: 'free', airport: 'LOWI', wx: 'clear', time: 'day', ...o })})`;
// a small test pilot on the real controls: holds the centreline and the 3 degree path, flares, brakes
export const PILOT = `const s=window.__sim.S,ac=s.ac,W=(a)=>((a+180)%360+360)%360-180,cl=(v,a,b)=>Math.max(a,Math.min(b,v)),jet=ac.type==='a320',vt=jet?67:34; ac.external=false;
  window.__log=[]; window.__p=setInterval(()=>{ if(window.__sim.S!==s||s.paused||s.ended)return; const c=ac.ctl,h=ac.y-ac.spec.cgHeight,path=Math.max(0,(-1330-ac.x)*0.0524),gs=Math.hypot(ac.vel[0],ac.vel[1]),vs=-ac.vel[2];
    if(!ac.onGround){ const vw=h<7?-1.4:-gs*0.0524+(path-h)*0.15; c.pitch=cl((cl((jet?2.5:1)+(vw-vs)*2,-7,9)-ac.pitch)*(jet?0.12:0.09),-1,1); c.throttle=h<(jet?15:5)?0:cl(0.45+(vt-gs)*0.06,0,1);
      c.roll=cl((cl(W(90-ac.z*0.06+ac.vel[0]*0.6-ac.hdg)*1.5,-15,15)-ac.roll)*0.04,-1,1); }
    else { c.pitch=0; c.roll=0; c.throttle=0; c.brake=gs>1?1:0; c.reverse=jet&&gs>35?1:0; c.yaw=cl(W(90-ac.z*0.3-ac.hdg)*0.05,-0.5,0.5); }
    window.__log.push([ac.x,ac.y,ac.z,gs,ac.onGround?1:0,ac.ra]); },30);`;
let bad = 0;
const check = (ok, what, info = '') => { if (!ok) bad++; console.log(ok ? 'PASS' : 'FAIL', what, typeof info === 'string' ? info : JSON.stringify(info)); };
const ac = (p) => p.eval(`const s=window.__sim.S; if(!s) return null; const a=s.ac; return {x:a.x|0,z:a.z|0,y:+a.y.toFixed(1),alt:Math.round(a.altFt),ias:Math.round(a.ias),ra:Math.round(a.ra),ground:a.onGround,surf:a.surface,crash:a.crashReason||null,v:+Math.hypot(a.vel[0],a.vel[1]).toFixed(1),ended:s.ended}`);
const until = async (p, js, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.eval(js)) return true; await p.wait(250); } return false; };

export default async (p) => {
  await p.goto(U);
  const lazy = await p.eval(`return performance.getEntriesByType('resource').map((r)=>r.name).filter((n)=>/3d-tiles|src\\/real|assets\\/real/.test(n)).length`);
  check(lazy === 0, 'Skyhaven start loads no real-world file', { files: lazy });
  check(await p.eval('return window.__sim.realWorldAvailable'), 'realWorldAvailable is true');

  if (only('land')) for (const aircraft of ['a320', 'c172']) {
    const t0 = Date.now(), ok = await p.eval(START({ aircraft, start: 'final' }));
    check(ok, `${aircraft} final: scenery sharp, flight starts`, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
    const a0 = await ac(p); check(Math.abs(a0.alt - 1900 - 4.16 * 6076 * 0.0524) < 160, `${aircraft} final: altimeter`, a0);
    await p.eval(PILOT);
    await until(p, 'const a=window.__sim.S.ac; return a.crashed || (a.onGround && Math.hypot(a.vel[0],a.vel[1])<1.2)', 300000);
    const a = await ac(p), td = await p.eval('clearInterval(window.__p); const r=window.__log.find((r)=>r[4]); return r&&r.map((v)=>+v.toFixed(1))');
    check(!a.crash && a.ground && a.surf === 'runway' && a.v < 1.2 && a.x < 500, `${aircraft} lands on runway 26 and stops`, { touchdown: td, left: 501 - a.x, ...a });
  }
  if (only('takeoff')) {
    check(await p.eval(START({ aircraft: 'c172', start: 'runway' })), 'c172 runway start');
    await p.wait(500); const a0 = await ac(p); check(Math.abs(a0.alt - 1900) < 12 && a0.surf === 'runway', 'c172 on the runway: altimeter shows 1,900 ft', a0);
    await p.eval(`const s=window.__sim.S,c=s.ac.ctl; c.parkBrake=false; window.__p=setInterval(()=>{const a=s.ac; c.throttle=1; const W=(v)=>((v+180)%360+360)%360-180; c.yaw=a.onGround?Math.max(-1,Math.min(1,W(90-a.z*0.5-a.hdg)*0.08)):0; c.pitch=a.ias>52?Math.max(-1,Math.min(1,(8-a.pitch)*0.09)):0; c.roll=a.onGround?0:Math.max(-1,Math.min(1,-a.roll*0.04)); },30)`);
    await until(p, 'const a=window.__sim.S.ac; return a.crashed || a.ra>400', 120000);
    const a = await ac(p); await p.eval('clearInterval(window.__p)');
    check(!a.crash && a.ra > 400, 'c172 takes off and climbs to 400 ft', a);
  }
  if (only('mountain')) {
    check(await p.eval(START({ aircraft: 'a320', start: 'final' })), 'a320 for the mountain');
    await p.eval(`const a=window.__sim.S.ac; a.placeInAir(0, 1000, 4300, 180, 220); window.__warn=0; window.__p=setInterval(()=>{ if(window.__sim.S?.callouts.warn.pullUp) window.__warn++; },50)`);
    const hit = await until(p, 'return window.__sim.S.ac.crashed', 60000), a = await ac(p);
    check(hit, 'level flight into the mountain is an accident', a); check(await p.eval('clearInterval(window.__p); return window.__warn>0'), 'TERRAIN warning came before');
    await p.eval('window.__sim.S?.aftermath?.skip?.()'); check(await until(p, 'return window.__sim.S?.ended', 20000), 'debrief opens');
  }
  if (only('back')) {
    if (!(await p.eval('return !!window.__sim.real?.on'))) await p.eval(START({ aircraft: 'c172', start: 'runway' }));
    if (!(await p.eval('return window.__sim.S.ended'))) { await p.key('Escape'); await p.wait(400); }
    await p.eval(`document.querySelector('#modal [data-act="menu"]').click()`); await p.wait(1500);
    const m = await p.eval(`const {AIRPORT}=await import('/src/airport.js'),t=await import('/src/terrain.js'); return {S:!!window.__sim.S,on:window.__sim.real.on,name:AIRPORT.name,len:AIRPORT.runway.length,rwy:AIRPORT.runway.ends['09'].name,taxi:AIRPORT.taxiways.length,msl:t.MSL_OFFSET,hill:t.terrainHeight(0,20000)|0,credit:document.getElementById('credit').hidden,com:document.getElementById('comFreq').textContent}`);
    check(!m.S && !m.on && m.name === 'Skyhaven International' && m.len === 3000 && m.rwy === '09' && m.taxi === 7 && m.msl === 4 && m.hill > 200 && m.credit && m.com === '118.10', 'menu: everything is Skyhaven again', m);
    await p.shot(process.env.SHOT || 'real-game-menu');
    await p.eval(`window.__sim.startSession({mode:'lesson',id:'l1',aircraft:'c172',wx:'clear',time:'day'}); window.__sim.step(5)`);
    const l = await ac(p); check(l && !l.crash && Math.abs(l.alt - 3000) < 150, 'Skyhaven lesson 1 runs after Innsbruck', l);
  }
  if (only('leak')) {
    const mem = () => p.eval(`const r=[]; const w=window.__sim; if(window.gc){gc();gc();} return performance.memory ? Math.round(performance.memory.usedJSHeapSize/2**20) : 0`);
    const seen = [];
    for (let i = 0; i < 7; i++) {
      await p.eval(START({ aircraft: 'c172', start: 'runway' })); await p.wait(1500);
      const kids = await p.eval(`let n=0,o=window.__sim.S.model; while(o.parent) o=o.parent; const top=o.children.length; return top`);
      await p.eval(`window.__sim.startSession({mode:'lesson',id:'l1',aircraft:'c172',wx:'clear',time:'day'})`); await p.wait(500);
      seen.push([kids, await mem()]);
    }
    check(seen[6][0] === seen[1][0] && seen[6][1] < seen[3][1] + 40, 'seven round trips: nothing is left behind [scene children, heap MB]', seen);
  }
  if (only('nokey')) {
    await p.goto(U + '&nokey=1');
    check(!(await p.eval('return window.__sim.realWorldAvailable')), 'nokey: realWorldAvailable is false');
    await p.eval(START({ aircraft: 'c172', start: 'runway' }));
    const m = await p.eval(`return {open:!document.getElementById('scenery').hidden, step:document.getElementById('scStep').textContent, tip:document.getElementById('scTip').textContent, focus:document.activeElement.id}`);
    check(m.open && /No real scenery/.test(m.step), 'nokey: message', m); await p.wait(400); await p.shot('real-game-nokey');
    await p.key('Enter', 'Enter'); await p.eval(`if(!document.getElementById('scenery').hidden) document.getElementById('scHome').click()`); await p.wait(500);
    const s = await p.eval(`const S=window.__sim.S; return S&&{airport:S.cfg.airport,hold:!!S.hold,x:S.ac.x|0,alt:Math.round(S.ac.altFt),closed:document.getElementById('scenery').hidden}`);
    check(s && s.airport === 'SKYHAVEN' && !s.hold && s.closed && s.alt < 40, 'nokey: the flight starts at Skyhaven', s);
  }
  // the network goes wrong: no answer (slow), refused (quota), no connection
  const scr = () => p.eval(`const e=document.getElementById('scenery'); return {open:!e.hidden,state:e.className,step:document.getElementById('scStep').textContent,tip:document.getElementById('scTip').textContent,S:!!window.__sim.S,on:window.__sim.real.on}`);
  const net = (js) => `const f=window.fetch; window.fetch=(u,...a)=>String(u?.url||u?.href||u).includes('/tiles/root.json') ? ${js} : f(u,...a); window.__run=window.__sim.startSession(${JSON.stringify({ mode: 'free', airport: 'LOWI', aircraft: 'c172', start: 'final', wx: 'clear', time: 'day' })}).then((v)=>{window.__res=v}); return 1`;
  if (only('slow')) {
    await p.goto(U); await p.eval(net('new Promise(()=>{})')); await p.wait(12000);
    const a = await scr(); check(a.open && a.state === '' && a.S, 'slow internet: the flight waits', a);
    const t = await p.eval('return window.__sim.S.t'); check(t === 0, 'slow internet: the clock does not run', String(t));
    await p.wait(11000); const b = await scr(); check(b.state === 'slow', 'slow internet: after 20 s there is a way out', b); await p.shot('real-game-slow');
    await p.eval(`document.getElementById('scHome').click()`); await p.wait(800);
    const s = await p.eval('const S=window.__sim.S; return {airport:S.cfg.airport,t:S.t,alt:Math.round(S.ac.altFt),x:S.ac.x|0,on:window.__sim.real.on,res:window.__res}');
    check(s.airport === 'SKYHAVEN' && s.t > 0 && !s.on && s.res === false, 'slow internet: "Continue at Skyhaven" flies', s);
  }
  if (only('fail')) for (const [what, js] of [['quota error', `Promise.resolve(new Response('{"error":{"code":429}}',{status:429}))`], ['no internet', `Promise.reject(new TypeError('Failed to fetch'))`]]) {
    await p.goto(U); await p.eval(net(js)); await until(p, `return document.getElementById('scenery').className==='failed'`, 15000);
    const a = await scr(); check(a.open && a.state === 'failed' && !a.S && !a.on, what + ': message, back at Skyhaven data', a); await p.shot('real-game-fail');
    await p.key('Escape'); await p.wait(700); const b = await scr(); check(!b.open && (await p.eval(`return !document.getElementById('menu').classList.contains('hidden')`)), what + ': Esc goes to the menu', b);
  }
  if (bad) throw new Error(`REAL GAME: ${bad} FAILED`);
  console.log('REAL GAME OK');
};
