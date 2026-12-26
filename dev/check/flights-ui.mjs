// Flights, dispatch, route result, career and daily flight: the "Check" lines of .work/design/round3/spec3.md.
// First the numbers and the saved data (no browser), then every screen at three sizes, with keyboard and focus.
// URL=http://localhost:8080/ node cdp.mjs flights-ui.mjs      ends with FLIGHTS UI OK
import { run } from './reports.mjs';
import { FLOWN, flown, endOf, careerData } from './flights-shots.mjs';
import * as C from '../../src/career.js';
import * as F from '../../src/flights.js';
import { ROUTES } from '../../src/flightplan-data.js';
import { fuelPlan } from '../../src/fuelplan.js';
import { AIRCRAFT } from '../../src/aircraft-data.js';

let bad = 0, n = 0;
const must = (ok, what, info = '') => { n++; if (!ok) { bad++; console.log('FAIL', what, typeof info === 'string' ? info : JSON.stringify(info).slice(0, 700)); } };
const J = JSON.stringify, TODAY = '2026-12-26', IDS = Object.keys(ROUTES), eq = (a, b) => J(a) === J(b);

function data() {
  // the table of the spec
  for (const [id, nm, min, cruise, msa, tod] of [['VSKH-VSVH', 85.1, 35, 11000, 7000, 41.4], ['VSVH-VSKH', 110.4, 40, 12000, 7000, 48.3], ['VSKH-VSMY', 36.6, 35, 3500, 1600, 17.1], ['VSMY-VSKH', 38.3, 35, 2500, 1600, 15.7]]) {
    const r = F.route(id); must(+r.nm.toFixed(1) === nm && r.min === min && r.R.cruiseFt === cruise && r.msa === msa && Math.abs(r.tod - tod) < 0.11, 'route numbers ' + id, [r.nm, r.min, r.R.cruiseFt, r.msa, r.tod]);
  }
  must(eq(IDS.map((id) => F.times(id, 14)), [['14:00', '14:26', '14:35'], ['14:00', '14:30', '14:40'], ['14:00', '14:28', '14:35'], ['14:00', '14:26', '14:35']]), 'three times', IDS.map((id) => F.times(id, 14)));
  must(F.times('VSKH-VSVH', 23.8)[2] === '00:23', 'the clock runs over midnight', F.times('VSKH-VSVH', 23.8));
  // results: the four rows of the spec
  for (const [k, grade, letter, score] of [['smooth', 100, 'A+', 99], ['hard', 40, 'D', 75], ['divert', 100, 'A+', 94], ['daily', 96, 'A+', 98]]) { const r = flown(k).route; must(r.grade === grade && r.letter === letter && r.score === score, 'result ' + k, r); }
  const h = flown('hard').route; must(h.why.length === 1 && h.why[0].pts === 60 && h.inspect && F.resultWords(h).status === 'Inspection due', '617 fpm is 60 points for the vertical speed', h.why);
  must(flown('divert').route.to === 'VSKH' && F.resultWords(flown('divert').route).schedule === 'Diverted' && !flown('divert').route.onTime, 'diverted: no schedule points');
  // no result: left early. An accident has a result with score 0 and no grade
  const end = { ...FLOWN.smooth.end, arrived: false }, L = FLOWN.smooth.landing;
  must(C.routeRecord({ end: endOf('smooth', { exam: 90, end }), report: run('normal').report }) === null, 'not at the stand: no result');
  const acc = flown('smooth', {}, { report: 'collapse', end }).route; must(acc?.score === 0 && acc.grade === null && acc.class === 'accident', 'accident: score 0, no grade', acc);
  // booked once, the last 50, training counts nothing
  const d = {}; for (let i = 0; i < 55; i++) flown('smooth', d);
  must(d.career.flights === 55 && d.career.history.length === 50 && new Set(d.career.history.map((r) => r.id)).size === 50 && d.career.landings === 55 && d.safety.passengersSafe === 55 * 150, 'the last 50 results are kept, the counters stay', [d.career.flights, d.career.history.length, d.safety.passengersSafe]);
  const t0 = J([d.career, d.safety.passengersSafe, d.safety.flights]); flown('smooth', d, { training: true }); must(J([d.career, d.safety.passengersSafe, d.safety.flights]) === t0, 'a training flight counts nothing');
  // best landings: grade, then centreline, then newest
  const b = {}, land = (fpm, dev, id) => { flown('smooth', b, { landing: { ...L, fpm, dev } }); b.career.history[0].id = id; };
  land(172, -0.9, 'old'); land(172, 0.5, 'near'); land(172, 0.9, 'new'); land(500, 0, 'firm');
  must(eq(C.bestLandings(b).map((r) => r.id), ['near', 'new', 'old']), 'best landings in order', C.bestLandings(b).map((r) => [r.id, r.grade]));
  // the day: one attempt, the first date stays, damaged saves load
  const day = {}; C.startDaily(day, TODAY); must(C.dailyState(day, TODAY) === 'closed' && !C.canFlyDaily(day, TODAY) && C.dailyState(day, '2026-12-27') === 'open', 'started = used'); flown('daily', day); must(C.dailyState(day, TODAY) === 'flown' && day.career.daily[TODAY].score === 98 && C.dailyState(day, '2026-12-27') === 'open', 'the end goes to the date of the start', day.career.daily);
  const zero = { career: { daily: { [TODAY]: { score: 0, grade: '-', completed: true } } } }; must(C.dailyState(zero, TODAY) === 'flown', 'an accident with 0 points is a flown day');
  must(C.dailyState({ career: { daily: { [TODAY]: { score: 80, grade: 'A' } } } }, TODAY) === 'flown', 'a save without the flag');
  for (const c of [undefined, null, 5, [], { history: 'x', daily: 3, routes: null, flights: 'a' }, { history: [null, 4, { routeId: 'gone' }] }]) { const s = { career: c }; try { C.careerRank(s); C.bestLandings(s); C.dailyState(s, TODAY); flown('daily', s); must(s.career.flights === 1 && s.career.history.length === 1, 'damaged save', s.career); } catch (e) { must(false, 'damaged save ' + J(c), e.message); } }
  // ranks: 30 h, 7,000 passengers, mean 80
  must(eq(C.careerRank(careerData('checkride')).missing, ['the A320 checkride']), 'only the checkride is missing', C.careerRank(careerData('checkride')).missing);
  must(eq(C.careerRank(careerData('captain')).missing, ['20.0 hours', '5000 passengers']) && C.careerRank(careerData('grounded')).name === 'Captain', 'captain: 20 h and 5,000 passengers; a suspension keeps the rank', C.careerRank(careerData('captain')));
}

const LIB = `
  const $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)], txt = (q) => $(q)?.innerText.replace(/\\s+/g, ' ').trim() || '', has = (t, q = '#page') => txt(q).toLowerCase().includes(t.toLowerCase());
  const press = (code, el, more = {}) => { const t = el || document.activeElement || document.body; t.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true, ...more })); (t.isConnected ? t : window).dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true })); };
  const at = () => { const a = document.activeElement; return a?.dataset && Object.keys(a.dataset).length ? Object.entries(a.dataset).map((x) => x.join('=')).join(' ') : a?.getAttribute?.('class') || a?.tagName || ''; };
  const stops = (root) => $$(root + ' button, ' + root + ' [tabindex="0"]').filter((e) => e.offsetParent !== null || e.matches('svg')).filter((e) => !e.disabled && e.tabIndex >= 0).map((e) => e.matches('.ofp') ? 'profile' : e.innerText?.trim().replace(/\\s+/g, ' ').toUpperCase() || e.getAttribute('aria-label'));
  /** Outside its area, cut, wider than its box, or on another control. */
  const audit = (head, foot, cols) => {
    const out = [], name = (e) => e.tagName + ' "' + (e.textContent || '').trim().slice(0, 40) + '"';
    if (document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth) out.push('page scroll');
    const top = $(head).getBoundingClientRect().bottom, bottom = $(foot).getBoundingClientRect().top;
    for (const c of $$(cols)) {
      const k = c.getBoundingClientRect(); if (k.top < top - 1 || k.bottom > bottom + 1) out.push('column outside ' + [top, k.top, k.bottom, bottom].map(Math.round));
      for (const e of c.querySelectorAll('*')) {
        if (e.closest('svg') || !e.offsetParent) continue; const r = e.getBoundingClientRect(), s = getComputedStyle(e);
        if (r.right > k.right + 2 || r.left < k.left - 8) out.push('sideways ' + name(e));
        if (r.bottom > bottom + 1 || r.top < top - 1) out.push('up or down ' + name(e));
        if (e.clientWidth && s.display !== 'inline' && e.scrollWidth > e.clientWidth + 1) out.push('too wide ' + name(e));
      }
    }
    const b = $$(cols.split(', ').map((c) => c + ' button').join(', ') + ', ' + head + ' button, ' + foot + ' button').filter((e) => e.offsetParent).map((e) => [e, e.getBoundingClientRect()]);
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) { const p = b[i][1], q = b[j][1]; if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) out.push('overlap ' + name(b[i][0]) + ' / ' + name(b[j][0])); }
    return [...new Set(out)].slice(0, 6);
  };
  /** The names on the map: none on another, on a point, on the text column or on the rails. */
  const map = () => {
    const t = $$('#atlas text').map((e) => [e.textContent, e.getBoundingClientRect()]), out = [], hit = (a, b, m = 0) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > m && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > m;
    const col = $('#page > .col').getBoundingClientRect(), nav = $('#nav').getBoundingClientRect(), foot = $('#foot').getBoundingClientRect();
    t.forEach(([a, r], i) => { for (const [b, q] of t.slice(i + 1)) if (hit(r, q, 3) && !(a + b).includes('/')) out.push(a + ' on ' + b); if (hit(r, col)) out.push(a + ' on the column'); if (hit(r, nav) || r.bottom > foot.top) out.push(a + ' on a rail'); if (r.right > innerWidth) out.push(a + ' outside'); });
    for (const c of $$('#atlas circle[r="15"]')) for (const [a, r] of t) if (hit(r, c.getBoundingClientRect(), 2)) out.push(a + ' on an airport');
    return out;
  };`;
const NAV = `audit('#nav', '#foot', '#page > .col, #page > .career-card')`, PAPER = `audit('#page > header', '#page > footer', '#page > .col, #page > .planbox')`, FRONT = `audit('#report > header', '#report > footer', '#report > main > *')`;

export default async (p) => {
  data();
  // the day of the mockups, so that the daily flight is always SKY 214 at 18:36
  await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const D = Date, r0 = D.now(); window.__day = D.UTC(2026, 11, 26, 12); window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [__day + D.now() - r0])); } static now() { return __day + D.now() - r0; } }; }` });
  await p.goto(process.env.URL || 'http://localhost:8080/');
  for (let i = 0; i < 240 && !await p.eval(`return !!window.__sim && !!document.querySelector('#nav button')`); i++) await p.wait(500);
  // no 3D scene (the check is quicker), and a stub for the start: it writes down what the game would get
  await p.eval(`const raf = window.requestAnimationFrame.bind(window); window.__run = false; window.requestAnimationFrame = (cb) => cb.name === 'frame' && !window.__run ? 0 : raf(cb);
    window.__ui = await import('/src/ui.js'); window.__store = __ui.store; __store.reset(); window.__blank = { ...structuredClone(__store.data), seen: true }; window.__data = (d = {}) => { __store.data = { ...structuredClone(__blank), ...d }; };
    window.__real = null; window.__stub = (fn) => { const add = EventTarget.prototype.addEventListener; EventTarget.prototype.addEventListener = () => {}; __ui.initMenu(fn); EventTarget.prototype.addEventListener = add; };
    window.__cfg = []; __stub((c) => __cfg.push(c)); __data();`);
  const q = (js) => p.eval(LIB + js), clean = async (what, how) => { const a = await q(`await new Promise((r) => setTimeout(r, 300)); return ${how}`); must(!a.length, 'layout: ' + what, a); };
  const show = (name, d, more) => q(`__data(${J(d || {})}); __ui.showModal(__ui.debriefHTML(${J(flown(name, {}, more))}), (a) => { window.__act = a; }); await new Promise((r) => setTimeout(r, 60));`);

  // ---------------- Flights
  must(await q(`__ui.showMenu('home'); $('#nav [data-go="fly"]').click(); return txt('#nav [data-go="fly"]')`) === 'FLIGHTS' && await q(`return $$('#page [role="tab"], #page .tabs button').map((b) => b.innerText.toUpperCase()).join()`) === 'ROUTES,FREE FLIGHT,WATCH A PILOT', 'Flights has three tabs');
  must(eq(await q(`return $$('.flight-row').map((r) => r.dataset.route + ' ' + r.querySelector('.duration').innerText.replace(/\\s+/g, ' '))`), ['VSKH-VSVH 35 min 85.1 NM', 'VSVH-VSKH 40 min 110.4 NM', 'VSKH-VSMY 35 min 36.6 NM', 'VSMY-VSKH 35 min 38.3 NM']), 'four routes with time and distance');
  must(await q(`return at()`) !== '' && await q(`$('.flight-row.sel').focus(); press('ArrowDown'); press('ArrowDown'); return at() + '|' + $('.flight-row.sel').dataset.route + '|' + $('#menu').dataset.page`) === 'route=VSKH-VSMY|VSKH-VSMY|fly', 'arrows choose the route');
  must(await q(`const img = $('#atlas image').getAttribute('x'), a = [img]; for (const r of $$('.flight-row')) { r.focus(); press('ArrowUp'); a.push($('#atlas image').getAttribute('x')); } return new Set(a).size`) === 1, 'the coast stays');
  must(await q(`press('KeyD', document.body); return $('#menu').dataset.page`) === 'daily', 'D opens the duty');
  must(await q(`press('Escape', document.body); return $('#menu').dataset.page + $('#page .tabs .sel').dataset.tab`) === 'flyfly:routes', 'Esc from the duty');
  must(await q(`$('[data-route="VSVH-VSKH"]').click(); return $('#menu').dataset.page + txt('#page h1')`) === 'dispatchVARNHOLT SKYHAVEN' && await q(`press('Escape', document.body); return $('.flight-row.sel').dataset.route`) === 'VSVH-VSKH', 'Esc from the dispatch keeps the route');
  must(await q(`$('[data-tab="fly:watch"]').click(); return !$('#page [data-go="daily"]') && txt('#page .primary') === 'WATCH FLIGHT' && at() === 'tab=fly:watch'`), 'Watch has no daily action');
  must(await q(`press('KeyD', document.body); const page = $('#menu').dataset.page; $('#page .primary').click(); return page + JSON.stringify(__cfg.splice(0)) + JSON.stringify(__store.data.career || null)`) === 'fly[{"mode":"watch","route":"VSVH-VSKH"}]null', 'Watch starts the route and uses no attempt', await q(`return JSON.stringify(__store.data.career || null)`));
  must(eq(await q(`$('[data-tab="fly:free"]').click(); return $$('[data-local]').map((b) => b.dataset.local)`), ['free', 'circuits', 'LOWI']), 'Free flight: three places');
  must(await q(`$('[data-local="circuits"]').click(); return $('#menu').dataset.page + $$('#page .picker').length`) >= 'setup3', 'Set up flight has the old options'); await q(`press('Escape', document.body)`);
  must(await q(`return $('#menu').dataset.page + ($('#page .tabs .sel')?.dataset.tab || '')`) === 'flyfly:free', 'Esc from the options goes back to Free flight', await q(`return $('#menu').dataset.page + at()`));

  // ---------------- dispatch
  const disp = async (id) => q(`__data(); __ui.showMenu('home'); __ui.showMenu('dispatch:${id}'); return txt('#page')`);
  for (const id of IDS) {
    const s = await disp(id), pl = fuelPlan(id, { night: false }), jet = ROUTES[id].type === 'a320', one = (v) => (jet ? v.toLocaleString('en-US', { maximumFractionDigits: 1 }) : v.toFixed(1));
    must([pl.taxi, pl.trip, pl.contingency, pl.alternate, pl.reserve, pl.legal].every((v) => s.includes(one(v))) && F.times(id, 14).every((t) => s.includes(t)) && (jet ? s.includes('6,000 kg') : s.includes('110 kg')), 'dispatch numbers ' + id, s);
    const full = AIRCRAFT[ROUTES[id].type].fuelCapKg, lim = await q(`const b = (d) => $('[data-fuel="' + d + '"]'); for (let i = 0; i < 400 && !b(1).disabled; i++) b(1).click(); const top = txt('.load'), at1 = at(); for (let i = 0; i < 900 && !b(-1).disabled; i++) b(-1).click(); return [top, at1, txt('.adjust b'), txt('.weight'), txt('.load'), at()]`);
    must(lim[0].includes(full.toLocaleString('en-US')) && lim[1] === 'fuel=-1' && +lim[2] === 0 && /Legal minimum/.test(lim[3]) && lim[5] === 'fuel=1', 'fuel limits ' + id, lim);
  }
  must(await q(`__data(); __ui.showMenu('home'); __ui.showMenu('dispatch:VSKH-VSVH'); $('[data-fuel="1"]').click(); return txt('.weight') + txt('.load')`).then((s) => /\+\d/.test(s)), 'one fuel step');
  must(eq((await disp(IDS[0]), await q(`return stops('#page')`)), ['FLIGHTS', 'profile', 'Less fuel', 'More fuel', 'WATCH A PILOT', 'START FLIGHT']), 'dispatch: Tab order', await q(`return stops('#page')`));
  must(await q(`return at()`) === 'start=route' || await q(`return $('#page .start0')?.nextElementSibling?.dataset.start`) === 'route', 'dispatch: Start has the first focus', await q(`return at()`));
  const fix = await q(`const o = $('.ofp'), n = +o.getAttribute('aria-valuemax'), seen = []; o.focus(); for (let i = 0; i < n + 2; i++) { press('ArrowRight', o); seen.push(o.getAttribute('aria-valuetext')); } const last = txt('.metrics'); press('Home', o); return { n, k: new Set(seen).size, last, home: txt('.metrics') }`);
  must(fix.k === fix.n && /85.1 NM/.test(fix.home), 'every point on the profile', fix);
  // the exact start, and Enter that is held
  const cfg = await q(`__data(); __ui.showMenu('home'); __ui.showMenu('dispatch:VSKH-VSVH'); while (!txt('.load').includes('6,500 kg')) $('[data-fuel="1"]').click(); $('[data-start="route"]').focus(); press('Enter', null, { repeat: true }); const held = __cfg.length; $('[data-start="route"]').click(); return { held, c: __cfg.splice(0), career: __store.data.career || null }`);
  must(cfg.held === 0 && eq(cfg.c, [{ mode: 'route', route: 'VSKH-VSVH', aircraft: 'a320', extraFuelKg: +(6500 - fuelPlan('VSKH-VSVH', { night: false }).legal).toFixed(2), daily: false }]) && !cfg.career, 'the start: route, aircraft, extra fuel, no daily', cfg);
  const gr = await q(`__data(${J(careerData('grounded'))}); __ui.showMenu('dispatch:VSKH-VSVH'); const a = [!!$('[data-start="route"]'), txt('#page > footer .primary'), $('#page > footer .primary').dataset.brief]; __ui.showMenu('dispatch:VSKH-VSMY'); return [...a, !!$('[data-start="route"]')]`);
  must(eq(gr, [false, 'A320 CHECKRIDE', 'x2', true]), 'suspended A320: the checkride, and the Cessna can fly', gr);

  // ---------------- the flight of the day
  const words = await q(`__data(); __ui.showMenu('daily'); const a = txt('#page'); $('#page .primary').click(); const b = txt('#page'); press('Escape', document.body); press('Escape', document.body); return { a, b, page: $('#menu').dataset.page, career: __store.data.career || null }`);
  must(/One attempt/i.test(words.a) && /SKY 214/.test(words.a) && /18:36/.test(words.a) && /One attempt today/i.test(words.b) && /Start daily flight/i.test(words.b) && !/Watch a pilot/i.test(words.b) && words.page === 'fly' && !words.career, 'looking at the duty is free', words);
  // no scripted failure in any text: 120 days
  const leak = await q(`const c = await import('/src/career.js'), keep = window.__day, out = []; let fails = 0; for (let i = 0; i < 120; i++) { window.__day = keep + i * 864e5; if (!c.dailyFlight(new Date()).fail) continue; fails++; __data(); for (const g of ['daily', 'dispatch:daily']) { __ui.showMenu(g); if (/fail|pitot|hydraul|flap|alternator|jam|surprise/i.test($('#page').outerHTML)) out.push([i, g]); } } window.__day = keep; return { fails, out }`);
  must(leak.fails > 10 && !leak.out.length, 'the failure of the day is never shown', leak);
  const st = await q(`__data(); __ui.showMenu('daily'); $('#page .primary').click(); $('[data-start="route"]').click(); const c = __cfg.splice(0), saved = JSON.parse(localStorage.getItem('skyhaven.logbook.v1')).career.daily; $('[data-start="route"]')?.click(); const again = __cfg.splice(0).length; __ui.showMenu('daily'); return { c, saved, again, t: txt('#page') }`);
  must(st.c.length === 1 && st.c[0].daily === true && st.c[0].route === 'VSKH-VSVH' && eq(st.saved, { [TODAY]: { score: 0, grade: '-', completed: false } }) && st.again === 0 && /Attempt used/i.test(st.t) && /No result recorded/.test(st.t) && !/accident/i.test(st.t), 'the start uses the attempt once and saves it', st);
  const mid = await q(`__data(); __ui.showMenu('dispatch:daily'); window.__day += 864e5; $('[data-start="route"]').click(); const a = [__cfg.splice(0).length, __store.data.career || null, $('#menu').dataset.page, txt('#page').includes('27 Dec'.toUpperCase()) || /27 dec/i.test(txt('#page'))]; window.__day -= 864e5; return a`);
  must(eq(mid, [0, null, 'dispatch', true]), 'midnight passed: the new flight is shown first', mid);
  const dd = {}; flown('daily', dd);
  const fl = await q(`__data(${J(dd)}); __ui.showMenu('daily'); const t = txt('#page'), s = stops('#page'); $('#page [data-result]').focus(); $('#page [data-result]').click(); const r = txt('#report h1'); press('Escape', document.body); return { t, s, r, back: at(), page: $('#menu').dataset.page }`);
  must(/98 \/ 100 · A\+ landing · On time/.test(fl.t.replace(/\u00a0/g, ' ').replace(/ +/g, ' ')) && eq(fl.s, ['OTHER ROUTES', 'VIEW RESULT']) && /duty complete/i.test(fl.r) && fl.back.startsWith('result=') && fl.page === 'daily', 'recorded day, and its result', fl);

  // ---------------- result
  const snap = `JSON.stringify([__store.data.career, __store.data.safety, __store.data.hours])`;
  for (const [k, title, main] of [['smooth', 'AT VARNHOLT', 'CAREER'], ['cessna', 'AT MERROWBY', 'CAREER'], ['hard', 'HARD LANDING', 'REVIEW APPROACH'], ['divert', 'BACK AT SKYHAVEN', 'CAREER'], ['daily', 'DUTY COMPLETE', 'CAREER']]) {
    await show(k); const r = await q(`return { h: txt('#report h1'), s: stops('#report'), f: at(), p: txt('#report p') }`);
    must(r.h === title && eq(r.s, ['FLIGHTS', 'FLIGHT DETAILS', 'INVESTIGATION REPORT', main]) && r.p.split(' ').length <= 18, 'result ' + k, r);
  }
  await show('smooth', careerData('officer'));
  must(await q(`const a = ${snap}; $('[data-investigate]').click(); const tab = txt('#report h1'), b1 = txt('#report .backlink'); press('Escape', document.body); const f = at(); $('#report [data-toggle]').click(); const sheet = !!$('.sheet.open'); press('Escape', document.body); const still = !!$('#report.front'); $('[data-career]').click(); return { ok: a === ${snap} && sheet && still && f.startsWith('investigate') && b1 === 'DEBRIEF', tab, f, act: window.__act }`).then((r) => r.ok && r.act === 'menu'), 'open and close: nothing is counted, the links come back');
  await show('hard'); must(await q(`$('[data-approach]').click(); return txt('#report .moment.active') + '|' + txt('#report h1') + '|' + at()`).then((s) => /touchdown|hard landing/i.test(s) && /TIMELINE/.test(s)), 'Review approach opens the touchdown');
  await show('hard'); must(await q(`$('#report [data-toggle]').click(); return txt('.sheet')`).then((s) => (s.match(/−60/g) || []).length === 1 && (s.match(/−12/g) || []).length === 1), 'every deduction once');
  const many = { landing: { ...FLOWN.smooth.landing, fpm: 420, dev: -9, kt: 141, roll: 6, fromThr: 1200 }, bounces: 1 }; await show('smooth', {}, many);
  const m = await q(`const o = { ded: txt('#report .deduct'), rw: $('#report .runway').textContent, dot: $$('#report .runway circle').length }; $('#report [data-toggle]').click(); o.n = $$('.sheet ul')[0].children.length; return o`);
  must(m.n === flown('smooth', {}, many).route.why.length && m.n >= 5 && /1200 m/.test(m.rw) && !m.dot, 'a bad landing: all deductions, an arrow for a far touchdown', m); await clean('five deductions', FRONT);
  await show('smooth', {}, { landing: null }); must(/No touchdown data/i.test(await q(`return txt('#report')`)), 'no touchdown'); await clean('no touchdown', FRONT);
  await show('smooth', {}, { landing: { ...FLOWN.smooth.landing, onRw: false } }); must(await q(`return $$('#report .runway circle').length + txt('#report .deduct')`).then((s) => /^0.*Off the runway/i.test(s)), 'off the runway: no point', await q(`return txt('#report .deduct')`));
  await show('smooth', {}, { report: 'collapse' }); must(await q(`return $('#report').hidden && !!$('#modalBox .recap')`), 'an accident opens the accident page');
  await q(`__ui.closeModal()`);

  // ---------------- career
  for (const [k, rank, next, act] of [['cadet', 'CADET', 'SECOND OFFICER', 'CHOOSE FLIGHT'], ['officer', 'FIRST OFFICER', 'SENIOR FIRST OFFICER', 'CHOOSE FLIGHT'], ['checkride', 'SENIOR FIRST OFFICER', 'CAPTAIN', 'A320 CHECKRIDE'], ['captain', 'CAPTAIN', 'SENIOR CAPTAIN', 'CHOOSE FLIGHT'], ['grounded', 'CAPTAIN', 'SENIOR CAPTAIN', 'A320 CHECKRIDE'], ['training', 'TRAINING CAPTAIN', 'TRAINING COMPLETE', 'CHOOSE FLIGHT']]) {
    const r = await q(`__data(${J(careerData(k))}); __ui.showMenu('home'); __ui.showMenu('logbook:career'); return [txt('.rankline h2'), txt('.career-card h3'), txt('.career-card .primary'), txt('#page')]`);
    must(r[0] === rank && r[1] === next && r[2] === act && (k !== 'cadet' || r[3].includes('Your first route landing will appear here.')) && (k !== 'grounded' || /A320 GROUNDED/i.test(r[3])) && (k !== 'training' || /Highest rank/i.test(r[3])), 'career ' + k, r);
  }
  must(eq(await q(`return $$('#page .tabs button').map((b) => b.dataset.tab.split(':')[1])`), ['recent', 'progress', 'career', 'record']), 'Career is between Progress and Pilot record');
  must(await q(`const b = $$('.best-landings button')[1]; b.focus(); b.click(); const h = txt('#report h1'), back = txt('#report .backlink'); press('Escape', document.body); return h && back === 'CAREER' && at() === 'result=' + b.dataset.result && $('#menu').dataset.page === 'logbook'`), 'a best landing opens its result and comes back to its row');
  must(await q(`$('#licence').click(); return $('#page .tabs .sel').dataset.tab`) === 'logbook:record', 'the shortcut opens the pilot record');

  // ---------------- nothing is cut at three sizes
  for (const [w, h] of [[1280, 720], [1440, 900], [1920, 1080]]) {
    await p.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); const at = `${w}x${h} `;
    await q(`__data(); window.dispatchEvent(new Event('resize'))`);
    for (const id of IDS) { await q(`__ui.showMenu('home'); __ui.showMenu('fly:routes'); $('[data-route="${id}"]').focus(); press('Tab', $('[data-route="${id}"]'))`); must(await q(`return $('.flight-row.sel').dataset.route`) === id, 'Tab selects the row'); await clean(at + 'flights ' + id, NAV); await clean(at + 'map ' + id, 'map()'); await q(`__ui.showMenu('dispatch:${id}')`); await clean(at + 'dispatch ' + id, PAPER); }
    for (const t of ['fly:watch', 'fly:free', 'daily']) { await q(`__ui.showMenu('${t}')`); await clean(at + t, NAV); }
    await q(`__ui.showMenu('dispatch:daily')`); await clean(at + 'daily dispatch', PAPER);
    await q(`__data(${J(careerData('grounded'))}); __ui.showMenu('dispatch:VSKH-VSVH')`); await clean(at + 'suspended', PAPER);
    for (const k of ['cadet', 'officer', 'checkride', 'captain', 'grounded', 'training']) { await q(`__data(${J(careerData(k))}); __ui.showMenu('logbook:career')`); await clean(at + 'career ' + k, NAV); }
    for (const k of ['smooth', 'cessna', 'hard', 'divert', 'daily']) { await show(k); await clean(at + 'result ' + k, FRONT); await q(`__ui.closeModal()`); }
  }

  // ---------------- with the real game: the title, no second attempt, and a finished flight goes to the logbook once
  await p.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  await q(`__stub((c) => __sim.startSession(c)); __data(); __ui.showMenu('daily'); $('#page .primary').click(); $('[data-start="route"]').click(); await new Promise((r) => setTimeout(r, 400));`);
  must(await q(`return JSON.stringify([__sim.S.cfg.mode, __sim.S.cfg.route, __sim.S.cfg.daily])`) === '["route","VSKH-VSVH",true]', 'the game got the daily flight');
  const pause = await q(`press('Escape', document.body); await new Promise((r) => setTimeout(r, 300)); return { t: txt('#modalBox'), acts: $$('#modalBox [data-act]').map((b) => b.dataset.act) }`);
  must(/SKY 214 to Varnholt/i.test(pause.t) && !pause.acts.includes('retry') && pause.acts.includes('resume') && pause.acts.includes('menu'), 'pause of the daily flight: no restart', pause);
  // the numbers of a flown flight, by hand; finish() of main.js does the rest. The real flights are in route-flight.mjs
  const done = await q(`$('#modalBox [data-act="resume"]').click(); const s = __sim.S; s.rules.close = () => (${J(endOf('daily'))}); s.flags.flew = true; s.endRes = { ok: true }; __sim.step(4); await new Promise((r) => setTimeout(r, 400)); const c = __store.data.career; return { h: txt('#report h1'), daily: c.daily, n: c.flights, hist: c.history?.length, id: c.history?.[0]?.id, rep: __store.data.safety?.reports[0]?.id, flights: __store.data.flights.length }`);
  must(done.h === 'DUTY COMPLETE' && done.daily[TODAY].completed && done.n === 1 && done.hist === 1 && done.id === done.rep && done.flights === 1, 'a finished daily flight: result, booked once, with its report', done);
  must(await q(`$('[data-career]').click(); await new Promise((r) => setTimeout(r, 100)); return $('#menu').dataset.page + $$('.best-landings button').length + !!__sim.S`) === 'logbook1false', 'Career leaves the flight', await q(`return $('#menu').dataset.page + at()`));
  if (p.logs.length) must(false, 'console', p.logs.slice(0, 5));
  if (bad) throw new Error(`${bad} of ${n} checks failed`);
  console.log(`${n} checks\nFLIGHTS UI OK`);
};
