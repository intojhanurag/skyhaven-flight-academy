// Pictures of every Flights, dispatch, result, career and daily screen at one size, in the states of the mockups (.work/design/round3).
// URL=http://localhost:8080/ OUT=/abs/dir W=1440 H=900 [ONLY=dispatch,result] node cdp.mjs flights-shots.mjs
import { mkdirSync } from 'node:fs';
import { run } from './reports.mjs';
import { recordFlight } from '../../src/outcome.js';
import { routeRecord, routeMarks, runwayOf } from '../../src/career.js';
import { ROUTES } from '../../src/flightplan-data.js';
import { AIRCRAFT } from '../../src/aircraft-data.js';

/** Real landings of the route test (route/test/route.mjs): what RouteRules.close() has to work with. */
export const FLOWN = {
  smooth: { routeId: 'VSKH-VSVH', exam: 100, landing: { fpm: 172.37, dev: 0.961, fromThr: 540.55, kt: 126.04, roll: 0.594, onRw: true }, end: { arrived: true, diverted: false, blockMin: 29.447, late: 0, onTime: true, comfort: 93, comfortWhy: 'brake', fuelLeft: 4747.49, reserve: 1017 } },
  back: { routeId: 'VSVH-VSKH', exam: 100, landing: { fpm: 171.2, dev: 0.363, fromThr: 532.35, kt: 126, roll: -0.224, onRw: true }, end: { arrived: true, diverted: false, blockMin: 33.33, late: 0, onTime: true, comfort: 92, comfortWhy: 'brake', fuelLeft: 4539.13, reserve: 1017 } },
  cessna: { routeId: 'VSKH-VSMY', exam: 100, landing: { fpm: 74.77, dev: 0.809, fromThr: 204.04, kt: 56.6, roll: -0.35, onRw: true }, end: { arrived: true, diverted: false, blockMin: 30.34, late: 0, onTime: true, comfort: 100, comfortWhy: 'landing', fuelLeft: 98.63, reserve: 11.34 } },
  hard: { routeId: 'VSKH-VSVH', exam: 88, landing: { fpm: 616.82, dev: 0.022, fromThr: 306.54, kt: 132.52, roll: 0.028, onRw: true }, end: { arrived: true, diverted: false, blockMin: 28.175, late: 0, onTime: true, comfort: 75, comfortWhy: 'landing', fuelLeft: 4748.37, reserve: 1017 } },
  daily: { routeId: 'VSKH-VSVH', daily: '2026-12-26', exam: 100, landing: { fpm: 238.27, dev: 0.07, fromThr: 545.43, kt: 126, roll: -0.04, onRw: true }, end: { arrived: true, diverted: false, blockMin: 28.807, late: 0, onTime: true, comfort: 91, comfortWhy: 'brake', fuelLeft: 4786.16, reserve: 1017 } },
  divert: { routeId: 'VSKH-VSVH', exam: 100, reason: 'visibility below 550 m', landing: { fpm: 181.5, dev: 0, fromThr: 538.72, kt: 126.01, roll: 0, onRw: true }, end: { arrived: true, diverted: true, blockMin: 41.892, late: 7, onTime: false, comfort: 85, comfortWhy: 'g', fuelLeft: 4070.37, reserve: 1017 } },
};
/** The object that RouteRules.close() gives for one of them. */
export function endOf(name, more = {}, accident = false) {
  const { routeId, exam, landing, bounces, end } = { bounces: 0, ...FLOWN[name], ...more }, R = ROUTES[routeId], L = landing && { ...landing, bounces };
  return { ...end, routeId, exam, touchdown: L, ...routeMarks({ exam, L, spec: AIRCRAFT[R.type], length: runwayOf(end.diverted ? R.alternate : R.to).length, comfort: end.comfort, onTime: end.onTime, accident }) };
}
const REPORT = { hard: 'incident', cessna: 'c172normal' };
/** The debrief object of a route flight as main.js builds it: a real report of outcome.js and a real routeRecord(). data: where it is booked. */
export function flown(name, data = {}, more = {}) {
  const f = { bounces: 0, ...FLOWN[name], ...more }, { report } = run(more.report || REPORT[name] || 'normal');
  report.session = { mode: f.training ? 'watch' : 'route', date: '2026-12-26 19:12', pass: true };
  const route = routeRecord({ end: endOf(name, more, report.class === 'accident'), daily: f.daily, training: f.training, reason: f.reason, report }); recordFlight(data, report, route);
  return { title: 'SKY 214 to Varnholt', score: f.exam, pass: true, grade: 'PROFESSIONAL', text: '', items: name === 'hard' ? [{ t: 1594, pts: 12, text: 'Hard landing: 617 fpm.' }] : [], good: [], stats: [['Flight time', '29 min 26 s'], ['Landings', '1'], ['Class', report.class]], report, route };
}
/** The logbook of the career mockups. */
export const CAREER = {
  cadet: [0, 0, 0], officer: [1000, 4, 60], checkride: [7000, 30, 80], captain: [7000, 30, 80, true], grounded: [7000, 30, 80, true, true], training: [99999, 200, 95, true],
};
export function careerData(name) {
  const [pax, h, mean, x2, stop] = CAREER[name], d = { seen: true, name: '', hours: { c172: 0, a320: h }, landings: 0, best: null, lessons: {}, emergencies: {}, exams: x2 ? { x2: { pass: true, score: 90 } } : {}, flights: [], school: {} };
  if (h) for (const n of ['daily', 'smooth', 'back']) flown(n, d);
  if (h) Object.assign(d.career, { landings: 10, gradeSum: mean * 10 });
  d.safety = { ...(d.safety || {}), passengersSafe: pax, ...(stop && { licence: { c172: { state: 'valid' }, a320: { state: 'suspended', reason: 'Landing gear collapse', need: { kind: 'exam', id: 'x2' } } } }) };
  return d;
}
const J = JSON.stringify;
export default async (p) => {
  const W = process.env.W || 1280, only = (process.env.ONLY || '').split(',').filter(Boolean), want = (n) => !only.length || only.some((o) => n.startsWith(o));
  mkdirSync(process.env.OUT, { recursive: true });
  // the day of the mockups; the 3D scene is drawn only on request, so that the pictures are quick
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const D = Date, t0 = D.UTC(2026, 11, 26, 12), r0 = D.now(); window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [t0 + D.now() - r0])); } static now() { return t0 + D.now() - r0; } }; }` });
  await p.goto(process.env.URL || 'http://localhost:8080/');
  await p.eval(`const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => cb.name === 'frame' && !window.__go ? (window.__frame = cb, 0) : raf(cb); window.__draw = (ms) => { window.__go = true; const f = window.__frame; window.__frame = null; if (f) raf(f); return new Promise((r) => setTimeout(() => { window.__go = false; r(); }, ms)); };`);
  await p.eval(`window.__ui = await import('/src/ui.js'); window.__store = __ui.store; window.__data = (d) => { __store.data = { ...structuredClone(__blank), ...d }; }; window.__blank = { ...__store.data, seen: true }; __data({}); __ui.showMenu('fly'); await __draw(3500);`);
  const shot = async (n, js, ms = 1) => { if (!want(n)) return; await p.eval(js); await p.eval(`await __draw(${ms}); document.activeElement?.blur?.()`); await p.wait(500); await p.shot(`${W}-${n}`); };
  const pickR = (id) => `__ui.showMenu('home'); __ui.showMenu('fly'); document.querySelector('[data-route="${id}"]').click(); if (!document.querySelector('.routes')) __ui.showMenu('fly:routes');`;
  const ID = { 214: 'VSKH-VSVH', 215: 'VSVH-VSKH', '09': 'VSKH-VSMY', 12: 'VSMY-VSKH' };
  for (const [n, id] of Object.entries(ID)) await shot('flights-' + n, pickR(id));
  await shot('flights-watch', `${pickR(ID[214])} document.querySelector('[data-tab="fly:watch"]').click()`);
  await shot('flights-local', `__ui.showMenu('fly:free')`, 1500);
  for (const [n, id] of Object.entries(ID)) await shot('dispatch-' + n, `__ui.showMenu('dispatch:${id}')`);
  await shot('dispatch-extra', `__ui.showMenu('dispatch:${ID[214]}'); for (let i = 0; i < 5; i++) document.querySelector('[data-fuel="1"]').click()`);
  await shot('dispatch-fix', `__ui.showMenu('home'); __ui.showMenu('dispatch:${ID['09']}'); document.querySelector('.ofp').focus(); for (let i = 0; i < 4; i++) document.querySelector('.ofp').dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowRight', key: 'ArrowRight', bubbles: true }))`);
  await shot('dispatch-grounded', `__data(${J(careerData('grounded'))}); __ui.showMenu('dispatch:${ID[214]}')`);
  await shot('dispatch-daily', `__data({}); __ui.showMenu('dispatch:daily')`);
  await shot('daily-before', `__data({}); __ui.showMenu('daily')`);
  const day = {}; flown('daily', day);
  await shot('daily-flown', `__data(${J(day)}); __ui.showMenu('daily')`);
  await shot('daily-closed', `__data({ career: { daily: { '2026-12-26': { score: 0, grade: '-', completed: false } } } }); __ui.showMenu('daily')`);
  for (const n of Object.keys(CAREER)) await shot('career-' + n, `__data(${J(careerData(n))}); __ui.showMenu('home'); __ui.showMenu('logbook:career')`);
  if (!want('result') && !only.some((o) => o.startsWith('result'))) return;
  await p.eval(`__data({}); __sim.startSession({ mode: 'free', aircraft: 'a320', wx: 'clear', time: 'dusk', start: 'runway' }); __sim.setView('chase'); __sim.step(2); await __draw(3000);`); await p.eval(`__sim.S.ended = true`);
  for (const n of Object.keys(FLOWN).filter((k) => k !== 'back')) {
    await shot('result-' + n, `__ui.showModal(__ui.debriefHTML(${J(flown(n))}), () => {})`);
    if (n === 'hard') await shot('result-details', `document.querySelector('#report [data-toggle]').click()`);
    if (n === 'hard') await shot('result-approach', `document.querySelector('#modalBox [data-toggle]').click(); document.querySelector('#report [data-approach]').click()`);
  }
};
