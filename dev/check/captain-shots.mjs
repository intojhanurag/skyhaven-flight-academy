// Pictures of every "captain's responsibilities" screen at one size, with reports of real flights (reports.mjs).
// URL=http://localhost:8080/ OUT=/abs/dir W=1440 H=900 [ONLY=debrief,record] node cdp.mjs captain-shots.mjs
import { mkdirSync } from 'node:fs';
import { run } from './reports.mjs';
import { recordFlight } from '../../src/outcome.js';
const W = process.env.W || 1280, only = (process.env.ONLY || '').split(',').filter(Boolean);
const want = (n) => !only.length || only.some((o) => n.startsWith(o));
const DATE = '2026-01-01 10:00', stamp = (r, ses = { mode: 'free' }) => Object.assign(r, { session: { date: DATE, ...ses } });
/** The debrief object of a free flight, as main.js builds it. */
export function debriefOf(name) {
  const { report: p, result: m } = run(name), crash = p.injuries.fatal >= p.souls.total; stamp(p); recordFlight({}, p);
  const r = { title: 'Free flight', items: m.items, good: m.good, score: crash ? 0 : m.score, pass: !crash && !m.critical && p.class !== 'accident', text: '', report: p, stats: [['Class', p.class], ['Damage', p.damage]] };
  r.grade = p.class === 'accident' ? `ACCIDENT — ${p.injuries.fatal ? `${p.injuries.fatal} OF ${p.souls.total} PEOPLE DIED` : 'NOBODY DIED'}` : m.critical ? 'UNSAFE FLIGHT' : m.score >= 90 ? 'PROFESSIONAL' : m.score >= 75 ? 'SAFE FLIGHT' : 'NEEDS TRAINING';
  return r;
}
export function record(...names) { const d = {}; for (const n of names) recordFlight(d, stamp(run(n).report)); return d.safety; }
export default async (p) => {
  mkdirSync(process.env.OUT, { recursive: true });
  // The 3D scene is drawn only on request (draw), so that the pictures are quick on a busy machine.
  await p.goto(process.env.URL || 'http://localhost:8080/');
  await p.eval(`const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => cb.name === 'frame' && !window.__go ? (window.__frame = cb, 0) : raf(cb); window.__draw = (ms) => { window.__go = true; const f = window.__frame; window.__frame = null; if (f) raf(f); return new Promise((r) => setTimeout(() => { window.__go = false; r(); }, ms)); };`);
  await p.eval(`window.__ui = await import('/src/ui.js'); window.__store = __ui.store; __store.data.seen = true;`);
  const shot = async (n) => { await p.wait(400); await p.shot(`${W}-${n}`); }, click = (q) => p.eval(`document.querySelector(${JSON.stringify(q)}).click()`);
  // ---- menu pages
  const page = async (n, go, ms = 1300) => { if (!want(n)) return; await p.eval(go); await p.eval(`await __draw(${process.env.SCENE === '0' ? 1 : ms})`); await shot(n); };
  await page('brief-lesson', `__ui.showMenu('brief:l3')`, 2500);
  await page('brief-emergency', `__ui.showMenu('brief:e5')`, 2500);
  await page('brief-exam', `__ui.showMenu('brief:x2')`, 2500);
  await page('brief-free', `__ui.showMenu('setup'); document.querySelector('[data-opt="aircraft"][data-v="a320"]').click(); for (let i = 0; i < 6 && !/Sunset/.test(document.querySelector('[data-pick="time"]').textContent); i++) document.querySelector('[data-opt="time"][data-dir="next"]').click(); for (let i = 0; i < 9 && !/On the runway/.test(document.querySelector('[data-pick="start"]').textContent); i++) document.querySelector('[data-opt="start"][data-dir="next"]').click(); __ui.showMenu('brief:free')`, 2500);
  await page('emergencies-all', `__ui.showMenu('emergencies')`, 2500);
  await page('emergencies-groups', `document.querySelector('[data-pick="group"]').click()`);
  await page('emergencies-filtered', `document.querySelector('[data-group="Jet systems"]')?.click(); document.querySelector('[data-level="3"]').click()`);
  await page('emergencies-empty', `__ui.showMenu('emergencies'); document.querySelector('[data-pick="group"]').click(); document.querySelector('[data-group="Jet systems"]').click(); document.querySelector('[data-level="1"]').click()`);
  await page('controls-captain', `__ui.showMenu('controls'); document.querySelector('[data-tab="controls:captain"]').click()`, 2500);
  for (const [n, names] of [['clean', ['normal']], ['incident', ['normal', 'incident']], ['recheck', ['normal', 'overrun']], ['suspended', ['normal', 'collapse']], ['both', ['c172gear', 'noorder']], ['many', ['c172hard', 'wing', 'tyres', 'taxi', 'c172field', 'ditch', 'incident', 'fatal', 'overrun', 'c172stall']]])
    await page('record-' + n, `__store.data.safety = ${JSON.stringify(Object.assign(record(...names), n === 'many' ? { passengersSafe: 128450, flights: 1021 } : {}))}; __ui.showMenu('home'); __ui.showMenu('logbook'); document.querySelector('[data-tab="logbook:record"]').click()`, 1800);
  // ---- debrief and report over a flight that stands still
  if (!['debrief', 'report', 'timeline', 'crew'].some(want)) return;
  await p.eval(`__sim.startSession({ mode: 'free', aircraft: 'a320', wx: 'clear', time: 'dusk', start: 'runway' }); __sim.setView('chase'); __sim.step(2); await __draw(3500);`); await p.eval(`__sim.S.ended = true`);
  for (const n of (process.env.CASES || 'normal,incident,overrun,collapse,fatal,occurrence').split(',')) {
    if (!['debrief', 'report', 'timeline', 'crew'].some((k) => want(`${k}-${n}`))) continue;
    await p.eval(`const r = ${JSON.stringify(debriefOf(n))}; __ui.showModal(__ui.debriefHTML(r), () => {})`); await p.wait(700);
    if (want('debrief-' + n)) await shot('debrief-' + n);
    await click('[data-report]'); await shot('report-' + n);
    await click('#report [data-tab="report:timeline"]'); await shot('timeline-' + n);
    await click('#report [data-tab="report:review"]'); await shot('crew-' + n);
    await p.eval(`document.querySelector('#report [data-close]').click()`);
  }
};
