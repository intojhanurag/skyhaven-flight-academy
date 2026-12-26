// Pictures and the short clip for README.md. Start the game first, then:
//   URL=http://localhost:8080/ OUT=<folder> W=1600 H=900 node cdpgpu.mjs readme-shots.mjs      ONLY=<regex of names>   CLIP=1: also the frames of the clip (clip-000.png ...)
const ONLY = new RegExp(process.env.ONLY || '.'), URL = process.env.URL || 'http://localhost:8080/';
const LIB = `const sim = window.__sim, ui = await import('/src/ui.js');
  const until = async (ok, max = 3000, dt = 0.5) => { for (let i = 0; i < max / dt; i++) { const s = sim.S; if (!s || s.ended || ok(s)) return true; sim.step(dt); if (i % 200 === 199) await new Promise((r) => requestAnimationFrame(r)); } return false; };`;

export default async (p) => {
  const q = (js) => p.eval(LIB + js);
  const shot = async (name, js, wait = 2500) => {
    if (!ONLY.test(name)) return;
    await p.goto(URL); await q(js); await p.wait(wait); console.log('picture ' + await p.shot(name));
  };
  const fly = (cfg, view) => `await sim.startSession(${JSON.stringify(cfg)}); sim.setView('${view}');`;

  await shot('hero', fly({ mode: 'free', aircraft: 'a320', start: 'final', wx: 'clear', time: 'dusk' }, 'chase'));
  await shot('cockpit-a320', fly({ mode: 'free', aircraft: 'a320', start: 'final', wx: 'clear', time: 'day' }, 'cockpit'));
  await shot('cockpit-c172', fly({ mode: 'free', aircraft: 'c172', start: 'final', wx: 'breezy', time: 'dawn' }, 'cockpit'));
  await shot('night', fly({ mode: 'free', aircraft: 'a320', start: 'final', wx: 'clear', time: 'night' }, 'cockpit'));
  await shot('cabin', fly({ mode: 'free', aircraft: 'a320', start: 'air', wx: 'clear', time: 'day' }, 'cabin'), 6000);
  await shot('route', `${fly({ mode: 'watch', route: 'VSKH-VSVH', aircraft: 'a320' }, 'cockpit')} await until((s) => s.ac.altFt > 10500 && s.route?.next === 'TORVA', 2400); sim.setView('cockpit');`, 4000);
  await shot('varnholt', `${fly({ mode: 'watch', route: 'VSKH-VSVH', aircraft: 'a320' }, 'chase')} await until((s) => s.route?.onBlocks || s.route?.shutdown, 5400); sim.setView('chase');`, 4000);
  await shot('menu', `ui.showMenu('home');`);
  await shot('flights', `ui.showMenu('home'); ui.showMenu('fly');`);

  if (process.env.CLIP && ONLY.test('clip')) {      // the captain of "Watch a pilot" takes off. The time stands still between the pictures: each picture is 0.1 s of flight
    await p.goto(URL);
    await q(`${fly({ mode: 'watch', aircraft: 'a320', time: 'dusk' }, 'chase')} await until((s) => s.ac.ias > 142, 1500, 0.25); sim.setView('chase'); sim.S.paused = true;`);
    for (let i = 0; i < 110; i++) { await q(`sim.S.paused = false; sim.step(0.1); sim.S.paused = true; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));`); await p.shot('clip-' + String(i).padStart(3, '0')); }
    console.log('clip frames done');
  }
};
