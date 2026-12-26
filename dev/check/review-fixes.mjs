// The faults that the strict review found: each one stays fixed.
// W=1280 H=720 URL=http://localhost:8080/ OUT=/abs/dir node cdpgpu.mjs review-fixes.mjs
import { LIB } from './route-flight.mjs';
export default async (p) => {
  await p.goto(process.env.URL || 'http://localhost:8080/');
  const q = (js) => p.eval(`${LIB}\n${js}`);
  const must = (ok, text, more = '') => { console.log(ok ? 'ok  ' : 'BAD ', text, ok ? '' : JSON.stringify(more)); if (!ok) process.exitCode = 1; };
  const shot = async (n) => { if (process.env.OUT) { await p.wait(700); await p.shot(n); } };
  const words = `const W = (h) => h.replace(/<kbd>.*?<\\/kbd>/g, ' KEY ').replace(/<[^>]+>/g, ' ').split(/\\s+/).filter((x) => /\\w/.test(x)).length;`;

  // 3 + 4 + 12: loss of pressure without a mask. No invented crash, the en-route controller, a short title.
  let r = await q(`sim.startSession({ mode: 'emergency', id: 'e11', aircraft: 'a320', wx: 'clear', time: 'day' }); const s = sim.S; sim.step(16);
    const o = { title: s.item.title, prompt: s.atc.prompt(), stn: s.atc.station.name + ' ' + s.atc.station.freq }; key('KeyM'); sim.step(6); o.said = s.atc.last?.text;
    sim.step(40); o.incap = s.incap?.why; o.crashed = s.ac.crashed; o.alt = Math.round(s.ac.altFt); key('KeyO'); o.locked = !s.ui.switchesOpen;
    for (let i = 0; i < 60 && !sim.S.ended; i++) sim.step(1); const rep = s.out.report(); o.ended = s.ended; o.end = s.endRes?.text; o.cls = rep.class; o.fatal = rep.injuries.fatal; o.head = rep.title; o.dmg = rep.damage; return o;`);
  must(r.title.split(' ').length <= 3, 'e11: the title has 3 words or less', r.title);
  must(r.prompt === '' && /Control 128/.test(r.stn), 'e11: no circuit call at 35,000 feet, the en-route controller is tuned', r);
  must(/Haven Control, roger MAYDAY/.test(r.said), 'e11: the en-route controller answers the MAYDAY', r.said);
  must(r.incap === 'hypoxia' && !r.crashed && r.alt > 30000 && r.locked, 'e11: no mask: the crew is unconscious, the aircraft still flies, the controls are dead', r);
  must(r.ended && /lost consciousness/.test(r.end) && r.fatal === 0 && r.cls === 'serious incident' && /consciousness/.test(r.head), 'e11: the exercise stops. No wreck and no dead are invented', r);
  await p.wait(2500); must(await q(`return +getComputedStyle($('#vignette')).opacity === 0 && /UNCONSCIOUS/.test(document.body.innerText)`), 'e11: the debrief says UNCONSCIOUS and the dark screen is gone');
  await shot('fix-03-hypoxia-debrief');

  // 2: a nose gear that stays up is drawn up, and the strip does not say DN
  r = await q(`const { EMERGENCIES } = await import('/src/scenarios.js'); sim.startSession({ mode: 'emergency', id: EMERGENCIES.find((e) => /nose gear/i.test(e.title)).id, aircraft: 'a320', wx: 'clear', time: 'day' }); const s = sim.S; sim.step(1); if (!s.ac.ctl.gearDown) key('KeyG');
    for (let i = 0; i < 40 && !(s.ac.surf.gearPos > 0.99); i++) sim.step(1); sim.step(0.5); sim.setView('orbit'); await raf(); await raf();
    return { stuck: s.ac.fail.gearStuck, gear: $('#hGear').textContent, cls: $('#hGearC').className };`);
  must(r.stuck === 'nose' && r.gear === 'UNSAFE' && /warn/.test(r.cls), 'nose gear stuck: the strip says UNSAFE in red', r);
  await shot('fix-02-nose-gear-up');

  // 7: one display large
  r = await q(`sim.setView('cockpit'); await raf(); key('Backquote'); await raf(); const z = $('#panelZoom'), b = z.getBoundingClientRect(); const o = { on: getComputedStyle(z).display, h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom), vh: innerHeight }; return o;`);
  must(r.on === 'block' && r.h >= Math.min(600, r.vh - 50) && r.top >= 0 && r.bottom <= r.vh, 'cockpit: the key ` shows one display as tall as the window allows (12 px text and up)', r);
  await shot('fix-07-display-large-1');
  r = await q(`key('Backquote'); key('Backquote'); await raf(); await raf(); return 1`); await shot('fix-07-display-large-3');
  r = await q(`$('#panelZoom').click(); await raf(); return getComputedStyle($('#panelZoom')).display`);
  must(r === 'none', 'a click on the large display closes it', r);

  // 6 + 10: the hints are short, and none points to a map
  r = await q(`${words} const { smartHint } = await import('/src/scenarios.js'), out = [];
    for (const a of ['a320', 'c172']) for (const st of ['cold', 'ready', 'hold', 'runway', 'final', 'air']) { sim.startSession({ mode: 'free', aircraft: a, wx: 'clear', time: 'day', start: st }); const s = sim.S;
      for (const t of [0.5, 3, 8, 20, 40]) { sim.step(t); const h = smartHint(s); out.push([a + ' ' + st, W(h), h.replace(/<[^>]+>/g, '')]); if (st === 'runway') { s.ac.ctl.parkBrake = false; s.ac.ctl.throttle = 1; } } }
    return out.filter((x) => x[1] > 12 || /Map:/.test(x[2]));`);
  must(r.length === 0, 'free flight: every hint has 12 words or less, none points to a map', r);

  // 1 + 10: Merrowby has no ILS. No localizer, no glideslope, no ILS button. Route hints are short.
  r = await q(`${words} start({ mode: 'watch', route: 'VSKH-VSMY' }); const long = [], seen = {}; const { routeHint } = await import('/src/scenarios.js');
    await until((s) => { const h = routeHint(s); if (!seen[h]) { seen[h] = 1; if (W(h) > 12) long.push(h.replace(/<[^>]+>/g, '')); } return T.frame.id === 'VSMY' && s.ac.ra < 500 && !s.ac.onGround && s.ap.apprArmed; }, 5400);
    const s = sim.S; sim.setView('cockpit'); await raf(); await raf(); const hid = (id) => getComputedStyle($('#' + id)).display === 'none';
    return { frame: T.frame.id, ra: Math.round(s.ac.ra), visual: s.ap.visual, armed: s.ap.apprArmed, appr: hid('apAppr'), ils: hid('apIls'), apLit: $('#apOn').className, long };`);
  must(r.frame === 'VSMY' && r.visual && r.appr && r.ils && !/\bon\b/.test(r.apLit), 'Merrowby final: no ILS button, no APPR button, the autopilot lamp is off', r);
  must(r.long.length === 0, 'route to Merrowby: every hint has 12 words or less', r.long);
  await shot('fix-01-merrowby-final');

  r = await q(`${words} start({ mode: 'watch', route: 'VSKH-VSVH' }); const long = [], seen = {}; const { routeHint } = await import('/src/scenarios.js');
    await until((s) => { const h = routeHint(s); if (!seen[h]) { seen[h] = 1; if (W(h) > 12) long.push(h.replace(/<[^>]+>/g, '')); } return false; }, 9000); return { long, ended: !sim.S || sim.S.ended };`);
  must(r.long.length === 0, 'jet route: every hint has 12 words or less', r.long);
  console.log(process.exitCode ? 'REVIEW FIXES: FAILED' : 'REVIEW FIXES OK');
};
