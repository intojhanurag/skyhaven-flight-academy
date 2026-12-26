import { readFileSync } from 'node:fs';
const LIB = readFileSync(new URL('./keyboard.mjs', import.meta.url), 'utf8').match(/const LIB = `([\s\S]*?)`;/)[1].replace(/\\\\/g, '\\') + `
  const click = (sel) => document.querySelector(sel).click();
  const sw = (id) => sim.S.sw.find((w) => w.id === id);
  const { approachGeometry } = await import('/src/airport.js');
  const res = () => { release(); sim.step(4); const s = sim.S; return { t: Math.round(s.t), step: s.stepIdx, tasks: s.taskDone.map((d) => (d ? 1 : 0)).join(''), alt: Math.round(s.ac.altFt), ias: Math.round(s.ac.ias), td: s.td && Math.round(s.td.fpm), crash: s.ac.crashReason || '', ended: s.ended, modal: s.ended ? modal().slice(0, 420) : '' }; };
`;
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const T = {
  l10: `sim.startSession({ mode: 'lesson', id: 'l10', aircraft: 'a320', wx: 'clear', time: 'day' });
    tap('Enter'); loop(12, (s) => s.atc.clear.takeoff); tap('KeyB');
    loop(80, (s, ac) => { key('KeyR', ac.ctl.throttle < 0.99); steer(90); return ac.ias >= 138; }); key('KeyQ', false); key('KeyE', false);
    let gear = false, flaps = false, ap = false;
    loop(400, (s, ac) => {
      if (!ap) fly(ac.altFt < 1500 ? 15 : 8, 0);
      if (!gear && ac.ra > 60) { tap('KeyG'); gear = true; }
      if (ac.altFt > 1500) key('KeyF', ac.ctl.throttle > 0.86);
      if (!flaps && ac.ias > 192) { tap('BracketLeft'); flaps = true; }
      if (!ap && ac.altFt > 2500) { release(); tap('KeyZ'); tap('KeyT'); ap = true; while (s.ap.altSel < 3000) click('[data-ap="alt+"]'); while (s.ap.altSel > 3000) click('[data-ap="alt-"]'); while (s.ap.spdSel < 210) click('[data-ap="spd+"]'); while (s.ap.spdSel > 210) click('[data-ap="spd-"]'); }
      return s.endRes != null; });
    return res();`,
  l11: `sim.startSession({ mode: 'lesson', id: 'l11', aircraft: 'a320', wx: 'breezy', time: 'day' });
    sim.step(2); click('#apAppr'); sim.step(2); tap('KeyG'); tap('Enter');
    loop(300, (s) => s.ap.gsCaptured); tap('BracketRight'); sim.step(8); tap('BracketRight'); while (sim.S.ap.spdSel > 135) click('[data-ap="spd-"]');
    sw('spoilers').get() || sw('spoilers').set(true); while (sim.S.ac.sys.autobrake !== 'MED') sw('autobrake').set(true);
    loop(400, (s) => !s.ap.on);
    const out = { apOffRa: Math.round(sim.S.ac.ra), step: sim.S.stepIdx };
    loop(200, (s, ac) => {
      const g = approachGeometry('09', ac.x, ac.y - 3.2, ac.z);
      if (!ac.onGround) {
        const bank = Math.max(-8, Math.min(8, -g.xtk * 0.2 - (((ac.track - 90 + 540) % 360) - 180) * 1.5));
        if (ac.ra > 35) fly(2.5 - g.gsDeg * 4, bank); else fly(5.5, Math.max(-3, Math.min(3, bank)));
        if (ac.ra < 22) key('KeyF', true);
      } else { key('KeyS', false); key('KeyW', false); key('KeyA', false); key('KeyD', false); key('KeyF', true); steer(90); }
      return s.endRes != null; });
    return Object.assign(out, res());`,
  e1: `sim.startSession({ mode: 'emergency', id: 'e1', aircraft: 'c172', wx: 'clear', time: 'day' });
    tap('KeyB');
    loop(60, (s, ac) => { key('KeyR', ac.ctl.throttle < 0.99); steer(90); return ac.ias >= 55; }); key('KeyQ', false); key('KeyE', false);
    loop(120, (s, ac) => { fly(8 + (ac.ias - 74) * 0.6, 0); return !!s.st.active; });
    tap('KeyM');
    loop(200, (s, ac) => { if (!ac.onGround) fly(ac.ra > 25 ? -3 + (ac.ias - 68) * 0.5 : 4, 0); else { release(); key('Space', true); } return s.endRes != null; });
    return res();`,
  e6: `sim.startSession({ mode: 'emergency', id: 'e6', aircraft: 'a320', wx: 'clear', time: 'day' });
    loop(10, (s) => !!s.st.active); tap('KeyM'); sw('apu').set(true);
    // ditch straight ahead on the sea (north): wings level, hold speed with pitch, flare near the water
    loop(400, (s, ac) => { if (ac.ra > 150) fly(Math.max(-4, Math.min(6, 1 + (ac.ias - 190) * 0.25)), 0); else fly(9, 0); if (ac.ra < 1500 && ac.ctl.flapIndex < 3 && ac.ias < 205) tap('BracketRight'); if (ac.ditched && s.cabin.stopped) { release(); tap('Digit9'); } return s.endRes != null; });
    return res();`,
  e7: `sim.startSession({ mode: 'emergency', id: 'e7', aircraft: 'a320', wx: 'storm', time: 'day' });
    loop(300, (s, ac) => { const g = approachGeometry('09', ac.x, ac.y - 3.2, ac.z);
      if (!s.st.warned) { fly(2.5 - g.gsDeg * 4, -g.xtk * 0.1); key('KeyR', ac.ias < 136); key('KeyF', ac.ias > 144); }
      else { key('KeyF', false); key('KeyR', ac.ctl.throttle < 0.99); fly(15, 0); }
      return s.endRes != null; });
    return Object.assign({ minRa: Math.round(sim.S.st.minRa) }, res());`,
  e11: `sim.startSession({ mode: 'emergency', id: 'e11', aircraft: 'a320', wx: 'clear', time: 'day' });
    loop(20, (s) => !!s.st.active); sim.step(3); sw('masks').set(true); tap('KeyM');
    tap('KeyZ');   // autopilot off
    tap('KeyX'); tap('KeyX');
    let lvl = false; loop(600, (s, ac) => { const hi = ac.altFt > 10500; if (hi) key('KeyF', ac.ctl.throttle > 0.01); else { key('KeyF', false); if (!lvl) { lvl = true; tap('KeyX'); } key('KeyR', ac.ctl.throttle < 0.6); } fly(hi ? (ac.altFt < 14500 ? -2.5 : ac.mach > 0.8 || ac.ias > 335 ? -2 : -9) : 3, 0); return s.endRes != null; });
    return Object.assign({ maxVs: Math.round(sim.S.st.maxVs), over: !!sim.S.st.over }, res());`,
  e14: `sim.startSession({ mode: 'emergency', id: 'e14', aircraft: 'a320', wx: 'clear', time: 'day' });
    let ga = false, gear = false;
    loop(500, (s, ac) => { const g = approachGeometry('09', ac.x, ac.y - 3.2, ac.z);
      if (!s.st.active) { fly(2.5 - g.gsDeg * 4, -g.xtk * 0.1); key('KeyR', ac.ias < 136); key('KeyF', ac.ias > 144); }
      else { key('KeyF', false); key('KeyR', ac.ctl.throttle < 0.99); fly(ac.ias > 150 ? 15 : 12, 0); if (!ga) { tap('BracketLeft'); ga = true; } if (!gear && ac.vs > 500) { tap('KeyG'); gear = true; } }
      return s.endRes != null; });
    return res();`,
  e2: `sim.startSession({ mode: 'emergency', id: 'e2', aircraft: 'c172', wx: 'clear', time: 'day' });
    loop(30, (s) => !!s.st.active); tap('KeyM');
    const info = { x: Math.round(sim.S.ac.x), z: Math.round(sim.S.ac.z), hdg: Math.round(sim.S.ac.hdg), alt: Math.round(sim.S.ac.altFt) };
    return Object.assign(info, res());`,
  e13: `sim.startSession({ mode: 'emergency', id: 'e13', aircraft: 'a320', wx: 'clear', time: 'day' });
    tap('KeyG'); tap('KeyM'); let f = 0, t0; const log = [];
    loop(600, (s, ac) => { const g = approachGeometry('09', ac.x, ac.y - 3.2, ac.z);
      if (!ac.onGround) {
        if (f < 2 && ac.ias < 172 - f * 12) { tap('BracketRight'); f++; }
        const bank = Math.max(-8, Math.min(8, -g.xtk * 0.2 - (((ac.track - 90 + 540) % 360) - 180) * 1.5));
        if (ac.ra > 40) { fly(2.5 - g.gsDeg * 4, bank); key('KeyR', ac.ias < 136); key('KeyF', ac.ias > 142); } else { fly(5.5, Math.max(-3, Math.min(3, bank))); key('KeyR', false); key('KeyF', ac.ra < 25 && ac.ctl.throttle > 0); }
      } else { key('KeyF', false); t0 ??= s.t; fly(Math.max(-9, 7 - Math.max(0, s.t - t0 - 3) * 1.0), 0); key('KeyA', false); key('KeyD', false); steer(90); key('Space', ac.ias < 100);
        if (Math.round(s.t * 20) % 40 === 0) log.push(Math.round(ac.ias) + 'kt p' + ac.pitch.toFixed(1));
        if (ac.gs < 0.3) { sw('eng1').set(false); sw('eng2').set(false); if (s.cabin.stopped) tap('Digit0'); } }
      return s.endRes != null; });
    return Object.assign({ log: log.join(' '), dmg: JSON.stringify(sim.S.ac.damage) }, res());`,
  e4: `sim.startSession({ mode: 'emergency', id: 'e4', aircraft: 'a320', wx: 'clear', time: 'day' });
    tap('KeyB'); const log = [];
    loop(80, (s, ac) => { key('KeyR', ac.ctl.throttle < 0.99); steer(90); return ac.ias >= 138; });
    log.push('Vr x=' + Math.round(sim.S.ac.x) + ' z=' + sim.S.ac.z.toFixed(1) + ' maxDev=' + sim.S.st.maxDev.toFixed(1));
    let gear = false, phase = 0, flapsUp = false, cfg = 0;
    loop(1500, (s, ac) => {
      const ap = s.ap;
      if (!gear && ac.ra > 50) { tap('KeyG'); gear = true; }
      if (phase === 0) { fly(12.5, 0); steer(90); if (ac.altFt > 1500) { phase = 1; key('KeyQ', false); key('KeyE', false); release(); tap('KeyM'); tap('KeyZ'); tap('KeyT'); ap.altSel = 3000; ap.spdSel = 210; ap.hdgSel = 90; log.push('AP on at ' + Math.round(s.t) + 's ny=' + ac.ny.toFixed(3) + ' roll=' + ac.roll.toFixed(1) + ' apOn=' + ap.on); } return false; }
      if (!flapsUp && ac.ias > 195) { tap('BracketLeft'); flapsUp = true; }
      if (phase === 1 && ac.x > 6000) { ap.hdgSel = 0; phase = 2; }
      if (phase === 2 && ac.z < -7000) { ap.hdgSel = 270; phase = 3; log.push('downwind ' + Math.round(s.t) + 's alt=' + Math.round(ac.altFt) + ' ias=' + Math.round(ac.ias) + ' apOn=' + ap.on); }
      if (phase === 3 && ac.x < -24000) { ap.hdgSel = 180; ap.spdSel = 180; tap('BracketRight'); tap('BracketRight'); phase = 4; }
      if (phase === 4 && ac.z > -4200) { ap.hdgSel = 120; click('#apAppr'); phase = 5; log.push('intercept ' + Math.round(s.t) + 's apOn=' + ap.on + ' armed=' + ap.apprArmed); }
      if (phase === 5 && ap.gsCaptured) { tap('KeyG'); tap('BracketRight'); ap.spdSel = 142; phase = 6; log.push('GS ' + Math.round(s.t) + 's'); }
      if (phase >= 5 && !ap.on && phase < 7) { phase = 7; log.push('AP off ra=' + Math.round(ac.ra) + ' loc=' + ap.locCaptured + ' x=' + Math.round(ac.x) + ' z=' + Math.round(ac.z)); }
      if (phase === 7) { const g = approachGeometry('09', ac.x, ac.y - 3.2, ac.z);
        if (!ac.onGround) { const bank = Math.max(-8, Math.min(8, -g.xtk * 0.2 - (((ac.track - 90 + 540) % 360) - 180) * 1.5)); if (ac.ra > 35) fly(3.5 - g.gsDeg * 4, bank); else fly(6, Math.max(-3, Math.min(3, bank))); if (ac.ra < 22) key('KeyF', true); }
        else { key('KeyS', false); key('KeyW', false); key('KeyA', false); key('KeyD', false); key('KeyF', true); steer(90); key('Space', true); } }
      return s.endRes != null; });
    return Object.assign({ log }, res());`,
};
export default async (p) => {
  await p.goto((process.env.URL || 'http://localhost:8080/')); await p.wait(2500);
  for (const [k, js] of Object.entries(T)) {
    if (only && !only.includes(k)) continue;
    try { console.log(k, JSON.stringify(await p.eval(LIB + js))); } catch (e) { console.log(k, 'ERROR', e.message.slice(0, 400)); }
  }
};
