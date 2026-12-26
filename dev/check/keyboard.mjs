// Keyboard bot: plays lessons with key presses only (crude on/off control, like a beginner). If this passes, a person can fly it.
const LIB = `
  const sim = window.__sim;
  const down = new Set();
  const key = (code, on) => { if (on === down.has(code)) return; on ? down.add(code) : down.delete(code); window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code })); };
  const tap = (code) => { key(code, true); key(code, false); };
  const release = () => { for (const c of [...down]) key(c, false); };
  const modal = () => document.querySelector('#modalBox').innerText.replace(/\\n+/g, ' | ').slice(0, 600);
  // bang-bang attitude hold with the keyboard
  let lp = null, lr = null; const fly = (pitchT, bankT) => { const ac = sim.S.ac; const q = lp === null ? 0 : (ac.pitch - lp) / 0.05, pr = lr === null ? 0 : (ac.roll - lr) / 0.05; lp = ac.pitch; lr = ac.roll; const pe = pitchT - ac.pitch - q * 0.5, be = bankT - ac.roll - pr * 0.4;
    key('KeyS', pe > 0.8); key('KeyW', pe < -0.8); key('KeyD', be > 1.5); key('KeyA', be < -1.5); };
  let lastH = null; const steer = (hdgT, zT = 0) => { const ac = sim.S.ac; const r = lastH === null ? 0 : (((ac.hdg - lastH + 540) % 360) - 180) / 0.05; lastH = ac.hdg; let e = ((hdgT - ac.hdg + 540) % 360) - 180; e += Math.max(-8, Math.min(8, (ac.z - zT) * (hdgT === 90 ? -0.6 : 0.6))) - r * 0.8; key('KeyE', e > 0.7); key('KeyQ', e < -0.7); };
  const loop = (secs, fn) => { for (let i = 0; i < secs * 20; i++) { if (!sim.S || sim.S.ended) return false; if (fn(sim.S, sim.S.ac) === true) return true; sim.step(0.05); } return false; };
`;
export default async (p) => {
  await p.goto((process.env.URL || 'http://localhost:8080/'));
  await p.wait(3000);
  // ---- lesson 3: take-off and climb
  console.log('L3', JSON.stringify(await p.eval(LIB + `
    sim.startSession({ mode: 'lesson', id: 'l3', aircraft: 'c172', wx: 'clear', time: 'day' });
    const log = [];
    tap('Enter'); loop(12, (s) => s.atc.clear.takeoff);
    log.push('cleared ' + sim.S.atc.clear.takeoff + ' step ' + sim.S.stepIdx);
    tap('KeyB');
    let maxZ = 0;
    loop(60, (s, ac) => { key('KeyR', ac.ctl.throttle < 0.99); steer(90); maxZ = Math.max(maxZ, Math.abs(ac.z)); return ac.ias >= 55; });
    log.push('rotate at x=' + Math.round(sim.S.ac.x) + ' maxZ ' + maxZ.toFixed(1));
    loop(240, (s, ac) => { fly(ac.altFt < 880 ? 8 + (ac.ias - 74) * 0.6 : 2.5 - ac.vs / 250, 0); key('KeyE', !ac.onGround && ac.ny < -0.02); key('KeyQ', false);
      if (ac.altFt > 880) { key('KeyF', ac.engines[0].rpm > 2350); key('KeyR', ac.engines[0].rpm < 2250); }
      return s.endRes != null; });
    release(); sim.step(4);
    const s = sim.S;
    log.push('t ' + Math.round(s.t) + ' alt ' + Math.round(s.ac.altFt) + ' ias ' + Math.round(s.ac.ias) + ' step ' + s.stepIdx + ' ended ' + s.ended);
    log.push(modal());
    return log;`)));
  await p.wait(800); await p.shot('debrief-l3');
  // ---- lesson 6: approach and landing by keyboard
  console.log('L6', JSON.stringify(await p.eval(LIB + `
    const { approachGeometry } = await import('/src/airport.js');
    sim.startSession({ mode: 'lesson', id: 'l6', aircraft: 'c172', wx: 'clear', time: 'day' });
    const log = []; let minIas = 999;
    loop(400, (s, ac) => {
      const g = approachGeometry('09', ac.x, ac.y - 1.1, ac.z);
      minIas = Math.min(minIas, ac.onGround ? 999 : ac.ias);
      if (!ac.onGround && ac.ra > 18) {
        // pitch for path, power for speed (keyboard on/off)
        const bank = Math.max(-12, Math.min(12, -g.xtk * 0.25 - (((ac.track - 90 + 540) % 360) - 180) * 1.2));
        fly(Math.max(-6, Math.min(4, -1.5 - g.gsDeg * 3 )), bank);
        key('KeyR', ac.ias < 63); key('KeyF', ac.ias > 68);
      } else if (!ac.onGround) { key('KeyR', false); key('KeyF', true); fly(Math.min(7, 1 + (18 - ac.ra) * 0.4), -g.xtk * 0.3); }
      else { key('KeyS', false); key('KeyW', false); key('KeyA', false); key('KeyD', false); key('KeyF', true); steer(90); key('Space', ac.gs < 28); }
      return s.endRes != null; });
    release(); sim.step(4);
    const s = sim.S;
    log.push('t ' + Math.round(s.t) + ' minIas ' + Math.round(minIas) + ' td ' + JSON.stringify(s.td && { fpm: Math.round(s.td.fpm), x: Math.round(s.td.x), z: +s.td.z.toFixed(1) }) + ' crashed ' + s.ac.crashReason);
    log.push(modal());
    return log;`)));
  await p.wait(800); await p.shot('debrief-l6');
  // ---- emergency 3: rejected take-off in the A320
  console.log('E3', JSON.stringify(await p.eval(LIB + `
    sim.startSession({ mode: 'emergency', id: 'e3', aircraft: 'a320', wx: 'clear', time: 'day' });
    const log = [];
    tap('KeyB');
    loop(60, (s, ac) => { key('KeyR', ac.ctl.throttle < 0.99); steer(90); return !!s.st.active; });
    log.push('fire at ' + Math.round(sim.S.ac.ias) + ' kt, x=' + Math.round(sim.S.ac.x));
    key('KeyR', false);
    loop(60, (s, ac) => { key('KeyF', true); key('Space', true); steer(90); return ac.gs < 0.3; });
    release(); tap('KeyB'); tap('KeyM');
    log.push('stopped x=' + Math.round(sim.S.ac.x) + ' z=' + sim.S.ac.z.toFixed(1));
    const sw = (id) => sim.S.sw.find((w) => w.id === id);
    sw('eng1').set(false); sw('fire1').set(true); sw('agent1').set(true);
    loop(40, (s) => s.ended);
    sim.step(4);
    log.push('tasks ' + sim.S.taskDone.map((d) => (d ? 1 : 0)).join(''));
    log.push(modal());
    return log;`)));
  await p.wait(800); await p.shot('debrief-e3');
};
