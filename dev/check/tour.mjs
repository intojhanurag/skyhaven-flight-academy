// Review tour: one screenshot of every menu page and the main flight views.
// URL=http://localhost:8080/ OUT=/abs/dir W=1440 H=900 node cdp.mjs tour.mjs
import { mkdirSync } from 'node:fs';
const PAGES = ['home', 'school', 'lessons', 'watch', 'fly', 'emergencies', 'exams', 'multi', 'logbook', 'controls'];
const FLIGHTS = [
  ['a320-chase-day', { mode: 'free', aircraft: 'a320', wx: 'clear', time: 'day', start: 'runway' }, 'chase'],
  ['a320-cockpit-final', { mode: 'free', aircraft: 'a320', wx: 'breezy', time: 'day', start: 'final' }, 'cockpit'],
  ['a320-chase-dusk-air', { mode: 'free', aircraft: 'a320', wx: 'breezy', time: 'dusk', start: 'air' }, 'chase'],
  ['c172-cockpit-lesson1', { mode: 'lesson', id: 'l1', aircraft: 'c172', wx: 'clear', time: 'day' }, 'cockpit'],
  ['c172-chase-cold', { mode: 'free', aircraft: 'c172', wx: 'clear', time: 'dawn', start: 'cold' }, 'chase'],
  ['a320-cockpit-night-final', { mode: 'free', aircraft: 'a320', wx: 'clear', time: 'night', start: 'final' }, 'cockpit'],
  ['a320-storm-chase', { mode: 'free', aircraft: 'a320', wx: 'storm', time: 'day', start: 'final' }, 'chase'],
  ['a320-tower', { mode: 'free', aircraft: 'a320', wx: 'clear', time: 'day', start: 'runway' }, 'tower'],
];
export default async (p) => {
  if (process.env.OUT) mkdirSync(process.env.OUT, { recursive: true });
  const url = process.env.URL || 'http://localhost:8080/';
  await p.goto(url); await p.wait(6000);
  await p.shot('menu-00-first-visit');
  // a pilot with some history, so the returning-pilot states show
  await p.eval(`localStorage.setItem('skyhaven.logbook.v1', JSON.stringify({ name: 'MAVERICK', seen: true, onboarded: true, hours: { c172: 6.4, a320: 1.2 }, landings: 14, best: 86,
    lessons: { l1: { done: true, score: 100 }, l2: { done: true, score: 92 }, l3: { done: true, score: 88 } }, emergencies: { e1: { ok: true, tries: 2 }, e3: { ok: false, tries: 1 } }, exams: {}, school: { path: true },
    flights: [{ date: '2026-12-25 18:20', title: 'Take-off', aircraft: 'c172', minutes: 7.5, grade: 'LESSON COMPLETE', score: 88 }] }));`);
  await p.goto(url); await p.wait(6000);
  for (const [i, pg] of PAGES.entries()) {
    await p.eval(`document.querySelector('#nav button[data-go="${pg}"]').click();`); await p.wait(2500);
    await p.shot(`menu-${String(i + 1).padStart(2, '0')}-${pg}`);
  }
  for (const [name, js] of [['menu-11-chapter', `document.querySelector('#nav button[data-go="school"]').click(); await new Promise(r => setTimeout(r, 400)); document.querySelector('#page [data-go^="school:"]').click();`],
    ['menu-12-brief-lesson', `document.querySelector('#nav button[data-go="lessons"]').click(); await new Promise(r => setTimeout(r, 400)); document.querySelector('#page [data-brief]').click();`],
    ['menu-13-brief-emergency', `document.querySelector('#nav button[data-go="emergencies"]').click(); await new Promise(r => setTimeout(r, 400)); document.querySelector('#page [data-brief]').click();`]]) {
    try { await p.eval(js); await p.wait(2500); await p.shot(name); } catch (e) { console.log(name, 'FAILED', e.message); }
  }
  for (const [name, cfg, view] of FLIGHTS) {
    await p.eval(`__sim.startSession(${JSON.stringify(cfg)}); __sim.setView('${view}'); __sim.step(4);`); await p.wait(3500);
    await p.shot('fly-' + name);
  }
  await p.eval(`__sim.startSession({ mode: 'free', aircraft: 'a320', wx: 'clear', time: 'day', start: 'ready' }); __sim.setView('cockpit'); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyO', key: 'o' })); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', key: 'c' }));`); await p.wait(2500); await p.shot('fly-panels-open');
  await p.eval(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' }));`); await p.wait(1500); await p.shot('fly-pause');
};
