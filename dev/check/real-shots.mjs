// Pictures of the real airport in the real game. SHOTS=name:aircraft:start:time:view:wx[:secs],...   W=1440 H=900 URL=... node real-cdp.mjs real-shots.mjs
import { PILOT } from './real-game.mjs';
const U = (process.env.URL || 'http://localhost:8080/') + (process.env.OWNROOT ? '' : '?devroot=1');   // OWNROOT=1: the production way, costs one real root request
const LIST = (process.env.SHOTS || 'cockpit-final-day:a320:final:day:cockpit:clear:45,chase-final-day:a320:final:day:chase:clear:45,cockpit-final-dusk:a320:final:dusk:cockpit:clear:45,chase-final-dusk:a320:final:dusk:chase:clear:45,cockpit-runway-day:c172:runway:day:cockpit:clear:3,chase-runway-day:c172:runway:day:chase:clear:3,cockpit-runway-dusk:a320:runway:dusk:cockpit:clear:3,chase-runway-dusk:a320:runway:dusk:chase:clear:3').split(',');
export default async (p) => {
  await p.goto(U);
  await p.eval(`window.__ft=[]; let t=performance.now(); (function f(n){ window.__ft.push(n-t); t=n; requestAnimationFrame(f); })(t)`);
  for (const l of LIST) {
    const [name, aircraft, start, time, view, wx, secs = 3] = l.split(':');
    const ok = await p.eval(`return await window.__sim.startSession(${JSON.stringify({ mode: 'free', airport: 'LOWI', aircraft, start, time, wx })})`);
    if (!ok) throw new Error(name + ': the flight did not start');
    await p.eval(`window.__sim.setView('${view === 'pause' ? 'chase' : view}'); ${start === 'final' ? PILOT : ''}`);
    await p.wait(secs * 1000); await p.eval('clearInterval(window.__p)');
    console.log(name, 'frame ms p50/p95/p99', await p.eval(`const a=window.__ft.splice(0).slice(-120).sort((x,y)=>x-y); return [.5,.95,.99].map((q)=>a[Math.floor(a.length*q)].toFixed(1)).join(' / ')`));
    if (view === 'pause') { await p.key('Escape'); await p.wait(500); }
    await p.shot(`${process.env.W || 1280}-${name}`);
    if (view === 'pause') await p.key('Escape');
  }
};
