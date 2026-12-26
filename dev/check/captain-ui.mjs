// The "captain's responsibilities" screens: report, pilot record, dispatch, emergencies page, captain's keys.
// URL=http://localhost:8080/ [W=1280 H=720] node cdp.mjs captain-ui.mjs   Ends with CAPTAIN UI OK.
import { CASES, run } from './reports.mjs';
import { debriefOf, record } from './captain-shots.mjs';
import { recordFlight, licenceStatus, safetyOf, createOutcome } from '../../src/outcome.js';
import { reportView, oldEventView } from '../../src/report.js';

let bad = 0;
const must = (ok, text, info = '') => { console.log(ok ? 'ok  ' : 'BAD ', text, ok || info === '' ? '' : JSON.stringify(info)); if (!ok) bad++; };
const words = (t) => t.trim().split(/\s+/).length, sum = (o) => o.minor + o.serious + o.fatal;
const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const J = JSON.stringify;

// ------------------------------------------------------------------ the data, without a browser
function data() {
  for (const name of Object.keys(CASES)) {
    const r = run(name).report, v = reportView(r), i = r.injuries, total = r.souls.total, c = Object.fromEntries(v.counts.map(([k, n]) => [k, n])), text = [v.title, v.human, v.cause, v.licence.text, ...v.trained, ...v.factors, ...v.survival, ...v.events.flatMap((e) => [e.label, e.title, e.text]), v.debrief.lead, v.debrief.follow];
    const long = text.flatMap((t) => t.split(/(?<=[.!?])\s+(?=[A-Z])/)).filter((t) => words(t) > 18);
    const people = v.manifest.map((t) => parseInt(t) || 0).reduce((a, b) => a + b, 0);
    const out = text.flatMap((t) => [...t.matchAll(/(\d+|\w+) (?:people )?(?:got out|are out|outside|evacuated)/gi)]).map((m) => +m[1] || NUM.indexOf(m[1].toLowerCase()));
    must(c.Unhurt === total - sum(i) && c.Unhurt + c.Minor + c.Serious + c.Fatal === total && v.total === total && people === total, `${name}: the counts add up to the manifest`, { c, m: v.manifest, total });
    must(!long.length && !/undefined|NaN|null|\[object/.test(text.join(' ')), `${name}: short sentences, no holes`, long);
    must(out.every((n) => n <= total - i.fatal), `${name}: never more people out than survivors`, out);
    must(v.main >= 0 && v.main < v.events.length && v.duties.every((d) => r.captainDuties.some((x) => !!x.done === d.done)) && v.duties.length === r.captainDuties.length, `${name}: main event and all duties`, [v.main, v.duties, r.captainDuties]);
  }
  must(reportView(run('collapse').report).duties.some((d) => /Emergency call/.test(d.label) && !d.done), 'a missed emergency call stays visible');
  must(reportView(run('fatal').report).duties.every((d) => !/brake|masters|push-buttons|Evacuation|seated/i.test(d.label)), 'no impossible duties after a fatal impact');
  must(reportView(run('collapse').report).fire === 'Yes' && reportView(run('needless').report).fire === 'No' && /Ordered/.test(reportView(run('needless').report).evacuation), 'fire and evacuation are independent');

  // the pilot record
  const d = {}, fly = (n, ses) => { const r = run(n).report; r.session = { mode: 'free', date: '2026-01-01 10:00', ...ses }; recordFlight(d, r); return r; };
  fly('normal'); must(d.safety.passengersSafe === 150 && !d.safety.events.length, 'a normal flight adds its passengers');
  fly('collapse'); must(d.safety.passengersSafe === 150 && d.safety.flights === 2 && d.safety.licence.a320.state === 'suspended', 'an accident adds nobody and suspends the licence');
  fly('incident'); must(licenceStatus(d).a320.state === 'suspended' && d.safety.reports[0].licence.held === 'suspended' && !/valid/.test(reportView(d.safety.reports[0]).licence.text), 'an incident does not hide the suspension');
  must(d.safety.events[0].id === d.safety.reports[0].id && new Set(d.safety.reports.map((r) => r.id)).size === 3, 'stable ids join events and reports');
  fly('normal', { mode: 'exam', id: 'x1', pass: true }); must(licenceStatus(d).a320.state === 'suspended', 'the wrong checkride gives nothing back');
  fly('normal', { mode: 'exam', id: 'x2', pass: true }); must(licenceStatus(d).a320.state === 'valid', 'the right checkride gives the licence back');
  fly('overrun'); const need = licenceStatus(d).a320.need; must(need.kind === 'lesson' && need.id === 'l11', 'overrun: lesson 11', need);
  fly('normal', { mode: 'lesson', id: 'l11', pass: true }); must(licenceStatus(d).a320.state === 'valid', 'the lesson gives it back');
  for (let i = 0; i < 40; i++) fly('normal'); must(d.safety.reports.length === 30 && d.safety.events.every((e) => d.safety.reports.some((r) => r.id === e.id)), 'the last 30 reports; events keep theirs');
  for (const o of [undefined, null, {}, { safety: null }, { safety: 5 }, { safety: { events: 'x', licence: { a320: { state: 'recheck' } } } }, { safety: { flights: 'a', passengersSafe: -4, events: [null, {}], licence: [] } }]) { let S, L; try { S = safetyOf(o); L = licenceStatus(o); } catch (e) { S = e.message; } must(Array.isArray(S?.events) && S.passengersSafe >= 0 && !!L?.text && !(L.a320.state !== 'valid' && !L.a320.need?.id), 'damaged save loads: ' + J(o), S); }
}

// ------------------------------------------------------------------ the screens
const LIB = `
  const $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)], txt = (q) => $(q)?.innerText.replace(/\\s+/g, ' ').trim() || '';
  const press = (code, el) => { const t = el || document.activeElement || document.body; const e = new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true }); t.dispatchEvent(e); (t.isConnected ? t : window).dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true })); return e.defaultPrevented; };
  const at = () => { const a = document.activeElement; return a?.dataset ? Object.entries(a.dataset).map((x) => x.join('=')).join(' ') || a.className || a.tagName : ''; };
  /** What is clipped, outside its area, wider than its box, or lies on another control. */
  const audit = (root, over) => {
    const R = over ? null : $(root), out = [], name = (e) => e.tagName + '.' + (e.className.baseVal ?? e.className) + ' "' + (e.textContent || '').trim().slice(0, 40) + '"';
    if (document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth) out.push('page scroll');
    const head = $(over ? '#report > header' : '#nav').getBoundingClientRect().bottom, foot = $(over ? '#report > footer' : '#foot').getBoundingClientRect().top;
    for (const col of over ? $$('#report > main > *') : [R]) {
      const c = col.getBoundingClientRect(); if (c.top < head - 1 || c.bottom > foot + 1) out.push('column outside its area ' + [head, c.top, c.bottom, foot].map(Math.round));
      for (const e of col.querySelectorAll('*')) {
        if (e.closest('svg, [hidden], .group-pop, [aria-hidden]') || !e.offsetParent) continue;
        const r = e.getBoundingClientRect(), s = getComputedStyle(e), scroller = e.closest('.histories, .allkeys');
        if (r.right > c.right + 2 || r.left < c.left - 8) out.push('sideways ' + name(e));
        if (!scroller && (r.bottom > foot + 1 || r.top < head - 1)) out.push('up or down ' + name(e));
        if (e.scrollWidth > e.clientWidth + 1 && s.display !== 'inline' && e.clientWidth) out.push('too wide ' + name(e));
        if (!scroller && !e.matches('.profile-grid') && s.overflowY !== 'visible' && e.scrollHeight > e.clientHeight + 1) out.push('cut ' + name(e));
      }
    }
    const b = $$(over ? '#report button' : root + ' button, .air-id').filter((e) => e.offsetParent && !e.closest('.group-pop, .histories')).map((e) => [e, e.getBoundingClientRect()]);
    for (let i = 0; i < b.length; i++) for (let k = i + 1; k < b.length; k++) { const [x, p] = b[i], [y, q] = b[k]; if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) out.push('overlap ' + name(x) + ' / ' + name(y)); }
    return [...new Set(out)].slice(0, 6);
  };`;
export default async (p) => {
  data();
  await p.goto(process.env.URL || 'http://localhost:8080/');
  for (let i = 0; i < 240 && !await p.eval(`return !!window.__sim && !!document.querySelector('#nav button')`); i++) await p.wait(500);
  // the hero scene is not needed: without it a busy machine is quick enough
  await p.eval(`const raf = window.requestAnimationFrame.bind(window); window.__run = false; window.requestAnimationFrame = (cb) => cb.name === 'frame' && !window.__run ? (window.__frame = cb, 0) : raf(cb); window.__go = () => { window.__run = true; const f = window.__frame; window.__frame = null; if (f) raf(f); };
    window.__ui = await import('/src/ui.js'); __ui.store.reset(); __ui.store.data.seen = true;`);
  const q = (js) => p.eval(LIB + js), clean = async (root, name, over) => { const a = await q(`await new Promise((r) => setTimeout(r, 300)); return audit(${J(root)}, ${!!over})`); must(!a.length, 'layout: ' + name, a); };
  const COL = '#page > .col', quit = () => q(`press('Escape', document.body); $('#modalBox [data-act="menu"]').click()`);   // from a flight to the menu, as the pilot does it

  // ---------------- controls
  must(await q(`__ui.showMenu('controls'); return $$('#page .tabs button').map((b) => b.innerText.toUpperCase()).join()`) === 'FLIGHT,SYSTEMS,VIEWS,RADIO,CAPTAIN,ALL KEYS', 'controls: Captain is between Radio and All keys');
  must(await q(`$('#page .tabs .sel').focus(); for (let i = 0; i < 4; i++) press('ArrowRight'); return at()`) === 'tab=controls:captain', 'controls: arrows change the tab');
  must(await q(`return $$('#page .capt-keys kbd').map((k) => k.innerText).join('')`) === '7;890\\M', 'controls: the seven keys');
  await clean(COL, 'controls, captain');
  must(/Cabin view/.test(await q(`$('[data-tab="controls:views"]').click(); return txt('#page .mapping')`)), 'controls: key 6 is the cabin view'); await clean(COL, 'controls, views');
  const all = await q(`$('[data-tab="controls:all"]').click(); $('#page .allkeys details').open = true; return txt('#page .allkeys')`);
  must(['Prepare', 'Seat-belt', 'Brace', 'Evacuate', 'Remain', 'PAN PAN', 'MAYDAY', 'Left and right arrow: next place'].every((t) => all.toLowerCase().includes(t.toLowerCase())), 'controls: the same keys in All keys', all.slice(-600));
  must(await q(`const b = $('#page .rail .ghost'); return !!b && /Back/i.test(b.innerText) && !!b.querySelector('svg')`), 'controls: Back stays');

  // ---------------- briefings
  const ids = await q(`const s = await import('/src/scenarios.js'); return [...s.LESSONS, ...s.EXAMS, ...s.EMERGENCIES].map((x) => [x.id, x.aircraft])`), wide = [];
  for (const [id, ac] of ids) {
    const r = await q(`__ui.showMenu('brief:${id}'); const b = audit('${COL}'), n = parseInt(txt('#page .load b')); for (let i = 0; i < 20; i++) { const x = $('#page [data-step="1"]'); if (!x || x.disabled) break; x.click(); b.push(...audit('${COL}')); } return { n, b, say: txt('#page > .col > p'), h: $('#page .load').offsetHeight, last: !$('#page [data-step]') || $('#page [data-step="1"]').disabled }`);
    if (r.b.length || r.h > 56 || !r.last || words(r.say.split(/(?<=\.) /)[0] || 'x') > 18) wide.push([id, r]);
    if (r.n !== createOutcome({ type: ac, mode: id[0] === 'l' ? 'lesson' : id[0] === 'x' ? 'exam' : 'emergency' }).souls.total) wide.push([id, 'souls', r.n]);
  }
  must(!wide.length, `briefings: all ${ids.length} fit, every step, real souls`, wide.slice(0, 5));
  for (const ac of ['c172', 'a320']) {
    const f = await q(`__ui.showMenu('setup'); $('[data-opt="aircraft"][data-v="${ac}"]').click(); $('[data-go="brief:free"]').click(); const n = parseInt(txt('#page .load b')), b = audit('${COL}'); $('#page [data-go="setup"]').click(); $('[data-go="brief:free"]').click(); const again = parseInt(txt('#page .load b')); __ui.showMenu('home'); __ui.showMenu('brief:free'); const third = parseInt(txt('#page .load b')); $('[data-start="free"]').click(); return { n, again, third, b, flight: __sim.S.out.souls.total, ac: __sim.S.cfg.aircraft }`);
    must(f.n === f.again && f.n === f.third && f.n === f.flight && f.ac === ac && !f.b.length, `free flight ${ac}: the briefing and the flight have the same people`, f);
    await quit();
  }

  // ---------------- emergencies: the live list, then 34
  const list = async (total, tag) => {
    const r = await q(`__ui.showMenu('home'); __ui.showMenu('emergencies'); $('[data-clear]')?.click(); const seen = [], b = audit('${COL}'); let pages = 1;
      while ($('#page [data-turn="-1"]:not(:disabled)')) $('#page [data-turn="-1"]').click();
      for (;;) { seen.push($$('#page .item[data-brief]').map((x) => x.dataset.brief)); const n = $('#page [data-turn="1"]'); if (!n || n.disabled) break; n.click(); pages++; b.push(...audit('${COL}')); }
      return { seen, pages, b, count: txt('#page .scenario-foot .mono'), tag: txt('#page .tag'), end: $('#page [data-turn="1"]')?.disabled }`);
    const flat = r.seen.flat(), pages = Math.ceil(total / 6);
    must(flat.length === total && new Set(flat).size === total && r.pages === pages && r.seen.at(-1).length === (total % 6 || 6) && r.end && r.tag.includes(total + ' '), `emergencies: ${total} rows on ${pages} pages ${tag}`, { ...r, seen: r.seen.map((s) => s.length) });
    must(!r.b.length, `layout: emergencies, ${total} rows`, r.b);
  };
  const live = ids.filter((x) => x[0][0] === 'e').length; await list(live, '(live)');
  // test-only: more scenarios with the new fields. scenarios.js itself is not changed
  await q(`const { EMERGENCIES: E } = await import('/src/scenarios.js'), g = ['Jet systems', 'Weather', 'Runway & glide', 'Cabin']; while (E.length < 34) { const i = E.length + 1; E.push({ ...E[i % 10], id: 'e' + i, title: i + '. Test emergency ' + i, group: g[i % 4], level: 1 + i % 3, minutes: 5 + i }); }`);
  await list(34, '(test list)');
  must(await q(`return $$('#page .item').length`) === 4, 'emergencies: page 6 has four rows');
  const grp = await q(`$('[data-pick="group"]').click(); const o = $$('.group-pop button').map((b) => b.innerText), f = at(); press('Escape'); return [o.join(), f, !!$('.group-pop'), at()].join('|')`); must(grp === 'All groups,Jet systems,Weather,Runway & glide,Cabin|group=|false|pick=group', 'emergencies: group list from live data; Esc closes it first', grp);
  const keep = await q(`$('[data-pick="group"]').click(); $('[data-group="Weather"]').click(); $('[data-level="2"]').click(); const first = $('#page .item').classList.contains('sel'), rows = () => $$('#page .item').map((x) => x.dataset.brief).join(); const n = rows(); $('#page .item').focus(); press('ArrowDown'); const id = $('#page .item.sel').dataset.brief; document.activeElement.click(); const on = $('#menu').dataset.page; press('Escape'); return { first, on, id, back: $('#page .item.sel')?.dataset.brief, same: rows() === n, group: txt('#page .filter'), level: txt('#page .lev.sel') }`);
  must(keep.first && keep.on === 'brief' && keep.id === keep.back && keep.same && /weather/i.test(keep.group) && keep.level === '2', 'emergencies: Back keeps filters, page and row', keep);
  must(await q(`$('[data-level="0"], .lev').click(); $('[data-pick="group"]').click(); $('[data-group=""]').click(); $('#page .item').focus(); press('PageDown'); const a = txt('#page .scenario-foot .mono') || txt('#page .scenario-foot'); press('PageUp'); return a.includes('02') && txt('#page .scenario-foot').includes('01')`), 'emergencies: Page Up and Page Down');
  must(await q(`return $$('#page button').filter((e) => e.offsetParent && e.tabIndex >= 0 && !e.disabled).map((b) => b.dataset.pick ? 'group' : b.dataset.level ? 'level' : b.classList.contains('item') ? 'list' : b.dataset.brief ? 'briefing' : 'pager').filter((x, i, a) => x !== a[i - 1]).join()`) === 'group,level,list,briefing,pager', 'emergencies: tab order');
  must(await q(`const { EMERGENCIES: E } = await import('/src/scenarios.js'); E.push({ ...E[0], id: 'e35', group: 'Alone', level: 1 }); __ui.showMenu('emergencies'); $('[data-pick="group"]').click(); $('[data-group="Alone"]').click(); $('[data-level="3"]').click(); const t = txt('#page > .col'), a = audit('${COL}'); $('#page [data-clear]').click(); const ok = /no matches/i.test(t) && /clear filters/i.test(t) && !a.length && $$('#page .item').length === 6; E.length = ${live}; return ok`), 'emergencies: no matches, then Clear filters');

  // ---------------- pilot record
  const rec = async (safety, name) => { await q(`__ui.store.data.safety = ${J(safety)}; __ui.showMenu('home'); __ui.showMenu('logbook'); $('[data-tab="logbook:record"]').click()`); await clean(COL, 'record, ' + name); };
  await rec(undefined, 'new pilot'); must(await q(`return txt('.safe b') === '0' && $$('#page .state.ok').length === 2 && /No incidents/.test(txt('#page > .col')) && !$('[data-reset]')`), 'record: 0 events, both valid, no erase control');
  await rec(record('normal', 'incident'), 'one event');
  must(await q(`$('.history').focus(); press('Enter'); $('.history').click(); const open = !$('#report').hidden && $('#menu').inert && /Pilot record/i.test(txt('.backlink')) && /hard landing/i.test(txt('#report h1')); press('Escape'); return open && $('#report').hidden && !$('#menu').inert && at().startsWith('event=0')`), 'record: a row opens its saved report, Esc returns to the row');
  const many = Object.assign(record(...Array.from({ length: 24 }, (_, i) => ['c172hard', 'wing', 'tyres', 'c172stall', 'collapse', 'incident'][i % 6])), { passengersSafe: 128450, flights: 1021 });
  await rec(many, 'many events, six digits');
  const scroll = await q(`const l = $('.histories'); $('.history').focus(); for (let i = 0; i < 20; i++) press('ArrowDown'); const y = l.scrollTop, a = at(); document.activeElement.click(); press('Escape'); return { n: $$('.history').length, y, back: $('.histories').scrollTop, a, b: at(), count: txt('.past-events'), pax: txt('.safe b'), stops: $$('.history').filter((e) => e.tabIndex === 0).length }`);
  must(scroll.n === 24 && scroll.y > 0 && scroll.y === scroll.back && scroll.a === scroll.b && /24/.test(scroll.count) && scroll.pax === '128,450' && scroll.stops === 1, 'record: Esc restores the exact place in the list', scroll);
  await rec(record('c172gear', 'collapse'), 'both restricted');
  const both = await q(`const a = txt('.restore'), h = $$('.rating').map((b) => b.getAttribute('aria-expanded')).join(); $$('.rating').find((b) => b.getAttribute('aria-expanded') === 'false').click(); return { a, h, b: txt('.restore') }`);
  must(/pass a320 checkride/i.test(both.a) && both.h === 'false,true' && /fly lesson 6/i.test(both.b), 'record: the suspended rating is open first, the other row switches', both);
  for (const [n, mode, id] of [['overrun', 'lesson', 'l11'], ['collapse', 'exam', 'x2'], ['c172gear', 'lesson', 'l6'], ['c172stall', 'exam', 'x1']]) { await rec(record(n), n); const c = await q(`$('.restore .primary').click(); const c = __sim.S.cfg; return { mode: c.mode, id: c.id, menu: __ui.menuOpen() }`); await quit(); must(c.mode === mode && c.id === id && !c.menu, `record: the action after ${n} starts ${id}`, c); }
  await rec({ flights: 3, passengersSafe: 300, events: [{ date: '2025-12-24 09:00', title: 'Hard landing', class: 'incident', injuries: { minor: 1, serious: 0, fatal: 0 }, damage: 'minor', cause: 'The descent rate was too high.', aircraft: 'a320', action: 'note' }], licence: { c172: { state: 'valid' }, a320: { state: 'valid' } } }, 'old save');
  must(await q(`$('.history').click(); return /Full report unavailable/i.test(txt('#report'))`), 'record: an old event says that the full report is unavailable'); await clean('', 'old event', true); await q(`press('Escape')`);
  must(!!oldEventView({}).title, 'an empty old event still opens');

  // ---------------- debrief and report, over a flight
  await q(`__sim.startSession({ mode: 'free', aircraft: 'a320', wx: 'clear', time: 'day', start: 'runway' }); __sim.step(1); __sim.S.ended = true;`);
  for (const n of Object.keys(CASES)) {
    const r = debriefOf(n), total = r.report.souls.total, bads = [];
    const o = await q(`__ui.showModal(__ui.debriefHTML(${J(r)}), () => {}); const b = [], m = $('#modalBox .md').getBoundingClientRect(); if (m.top < 0 || m.bottom > innerHeight) b.push('debrief too high'); for (const e of $$('#modalBox .md > :not(.sheet) *')) if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && getComputedStyle(e).display !== 'inline' && !e.closest('svg')) b.push('wide ' + e.textContent.slice(0, 40));
      const h1 = txt('#modalBox h1'), dial = !!$('#modalBox .dial'); $('[data-report]').click(); b.push(...audit('', true)); const s = txt('#report main');
      $('#report [data-tab="report:timeline"]').click(); b.push(...audit('', true)); const n = parseInt(txt('.timehead .mono').split('/')[1]); $('.moment.active').focus(); press('Home'); const first = $('[data-turn="-1"]').disabled, up = txt('.timehead .mono'); for (let i = 1; i < n; i++) { $('#report [data-turn="1"]').click(); b.push(...audit('', true)); } const last = $('#report [data-turn="1"]').disabled, down = txt('.timehead .mono');
      $('#report [data-tab="report:review"]').click(); b.push(...audit('', true)); let more = 0; for (const k of $$('#report [data-more]').map((x) => x.dataset.more)) { $('#report [data-more="' + k + '"]').click(); more++; b.push(...audit('', true).map((x) => k + ': ' + x)); if (at() !== 'more=' + k) b.push('focus lost at ' + k); $('#report [data-more="' + k + '"]').click(); if (at() !== 'more=' + k) b.push('focus lost after ' + k); }
      press('Escape'); return { b: [...new Set(b)], h1, dial, s, n, first, last, up, down, back: at(), open: __ui.modalOpen() && $('#report').hidden }`);
    must(!o.b.length, `layout: ${n}, all tabs, every event, every More`, o.b.slice(0, 6));
    must(o.first && o.last && o.n === reportView(r.report).events.length && o.down.startsWith(String(o.n).padStart(2, '0')), `${n}: timeline of ${o.n}, both ends stop`, o);
    must(o.s.includes(total + ' ON BOARD') || o.s.toLowerCase().includes(total + ' on board'), `${n}: ${total} on board`, o.s.slice(0, 200));
    must(o.back === 'report=' && o.open && (r.report.class === 'accident') === !o.dial, `${n}: Esc returns to the debrief; no score on an accident`, [o.back, o.dial]);
  }
  // timelines of any length
  for (const n of [1, 2, 7, 8, 15]) {
    const r = debriefOf('collapse'); r.report.timeline = Array.from({ length: n }, (_, i) => ({ t: 4 * Math.floor(i / 2), clock: `14:00:0${Math.floor(i / 2)}`, text: `Recorded event ${i + 1}.` }));
    const o = await q(`__ui.showModal(__ui.debriefHTML(${J(r)}), () => {}); $('[data-report]').click(); $('#report [data-tab="report:timeline"]').click(); $('.moment.active').focus(); press('Home'); const ids = [], b = audit('', true); for (let i = 0; i < ${n}; i++) { ids.push(+$('.moment.active').dataset.moment); if ($$('.moment[tabindex="0"]').length !== 1 || document.activeElement !== $('.moment.active')) b.push('focus ' + i); if (i < ${n} - 1) press('ArrowDown'); } const last = $('#report [data-turn="1"]').disabled, rows = $$('.moment').length; press('ArrowDown'); const stay = +$('.moment.active').dataset.moment; press('Home'); const first = $('#report [data-turn="-1"]').disabled && +$('.moment.active').dataset.moment === 0; press('End'); b.push(...audit('', true)); return { ids: ids.join(), b, last, first, stay, rows, end: +$('.moment.active').dataset.moment }`);
    must(o.ids === [...Array(n).keys()].join() && o.last && o.first && o.stay === n - 1 && o.end === n - 1 && o.rows === Math.min(8, n) && !o.b.length, `timeline with ${n} events: arrows, Home, End, one tab stop`, o);
  }
  // tab order, details sheet, the way to the pilot record
  const order = await q(`__ui.showModal(__ui.debriefHTML(${J(debriefOf('collapse'))}), () => {}); const f = at(); $('[data-report]').click(); const o = [at()]; for (let i = 0; i < 4; i++) { press('Tab'); o.push(at()); } $('#report [data-toggle]').focus(); $('#report [data-toggle]').click(); const sheet = !!$('#modalBox .sheet.open') && $('#report').inert; press('Escape'); const kept = !$('#modalBox .sheet.open') && !$('#report').hidden, foc = at(); $('#report [data-next]').click(); $('#report [data-next]').click(); return { f, o: o.join(' | '), sheet, kept, foc, rec: !!$('#report [data-record]') }`);
  must(order.f === 'report=' && order.o === 'tab=report:summary | close= | toggle= | next=timeline | tab=report:summary', 'report: tab order is tabs, return, details, next', order);
  must(order.sheet && order.kept && order.foc.startsWith('toggle='), 'report: Flight details opens the sheet; Esc closes only the sheet', order);
  must(await q(`$('#report [data-toggle]').click(); __ui.closeModal(); __ui.showModal(__ui.debriefHTML(${J(debriefOf('normal'))}), () => {}); $('[data-report]').click(); const ok = !$('#report').inert && at() === 'tab=report:summary'; return ok`), 'report: works again after a new flight from the open details sheet');
  must(await q(`const box = $('#modal'); return getComputedStyle($('#report')).animationName === 'none' && ![...document.styleSheets].some((s) => { try { return [...s.cssRules].some((r) => /report/.test(r.selectorText || '') && /shake/.test(r.cssText)); } catch { return false; } })`), 'report: no shake');

  // ---------------- a real accident in the game: briefing -> flight -> debrief -> report -> record -> checkride
  await q(`__ui.closeModal(); __ui.store.reset(); __ui.store.data.seen = true; __ui.showMenu('setup'); $('[data-opt="aircraft"][data-v="a320"]').click(); $('[data-go="brief:free"]').click(); window.__n = parseInt(txt('#page .load b')); $('[data-start="free"]').click(); const ac = __sim.S.ac; __sim.step(1); ac.placeInAir(-3000, -3000, 700, 90, 260, { flapIndex: 0, gearDown: false }); ac.setEuler(0, -28, 90); ac.vel[2] = 60; for (let i = 0; i < 60 && !__sim.S.ac.dead; i++) __sim.step(0.5); __sim.step(10); __go();`);
  for (let i = 0; i < 90 && !await q(`return __ui.modalOpen()`); i++) await p.wait(400);
  const real = await q(`const r = __sim.S.out.report(); return { open: !!$('#modalBox .recap.loss'), n: window.__n, total: r.souls.total, fatal: r.injuries.fatal, say: txt('#modalBox .result'), focus: at(), saved: JSON.parse(localStorage.getItem('skyhaven.logbook.v1')).safety }`);
  must(real.open && real.n === real.total && real.saved.reports.length === 1 && real.saved.events[0].id === real.saved.reports[0].id && real.saved.reports[0].souls.total === real.n, 'game: the people of the briefing are in the flight, the report and the save', { ...real, saved: 0 });
  must(real.say.includes(`All ${real.n} people on board died.`) && real.focus === 'report=', 'game: exact words, the report has the focus', real.say);
  const end = await q(`$('[data-report]').click(); $('#report [data-tab="report:review"]').click(); $('#report [data-record]').click(); const page = $('#menu').dataset.page, t = txt('#page > .col'); $('.history').click(); const again = txt('#report .manifest'); press('Escape'); $('.restore .primary').click(); return { page, t, again, cfg: [__sim.S.cfg.mode, __sim.S.cfg.id], modal: __ui.modalOpen() }`);
  must(end.page === 'logbook' && /suspended/i.test(end.t) && end.again.startsWith(String(real.n)) && end.cfg.join() === 'exam,x2' && !end.modal, 'game: Pilot record, the saved report, and the checkride starts', end);
  await q(`__ui.store.reset()`);
  must(!p.logs.length, 'console clean', p.logs.slice(0, 5));
  if (bad) throw new Error(bad + ' checks failed');
  console.log('CAPTAIN UI OK');
};
