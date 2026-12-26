// Menu behaviour check. From dev/check:  node cdp.mjs ../../shots/check.mjs
const URL = process.env.URL || 'http://localhost:8080/';
let fails = 0;
const ok = (name, v) => { if (!v) fails++; console.log(`${v ? 'PASS' : 'FAIL'}  ${name}`); };

export default async (p) => {
  const load = async (seed) => {
    await p.goto(URL);
    for (let i = 0; i < 80 && !(await p.eval(`return !!document.querySelector('#nav button[data-go]') && !!window.__sim`)); i++) await p.wait(250);
    if (seed !== undefined) { await p.eval(seed ? `localStorage.setItem('skyhaven.logbook.v1', ${JSON.stringify(JSON.stringify(seed))})` : `localStorage.removeItem('skyhaven.logbook.v1')`); return load(); }
    await p.eval(`window.__ev = []; window.addEventListener('sky:menu', (e) => __ev.push(e.detail)); window.__ui = await import('/src/ui.js');`);
    await p.wait(300);
  };
  const key = (code, target = 'window') => p.eval(`${target}.dispatchEvent(new KeyboardEvent('keydown',{code:'${code}',key:'${code}',bubbles:true,cancelable:true})); ${target}.dispatchEvent(new KeyboardEvent('keyup',{code:'${code}',key:'${code}',bubbles:true}));`);
  const page = () => p.eval(`return document.querySelector('#menu').dataset.page`);
  const click = (s) => p.eval(`document.querySelector('${s}').click()`);

  // ---- new pilot
  await load(null);
  const pages = ['home', 'school', 'lessons', 'watch', 'fly', 'emergencies', 'exams', 'multi', 'logbook', 'controls'];
  ok('ten nav buttons', await p.eval(`return ${JSON.stringify(pages)}.every((g) => document.querySelector('#nav button[data-go="' + g + '"]'))`));
  ok('logbook button', /logbook\s*pilot record/i.test(await p.eval(`return document.querySelector('#licence').textContent`)));
  for (const g of pages) {
    await click(`#nav button[data-go="${g}"]`);
    const last = await p.eval(`return __ev[__ev.length - 1]`);
    ok(`page ${g} shows and sends sky:menu`, (await page()) === g && last?.page === g && !!last.aircraft && (!['fly', 'watch', 'multi'].includes(g) || (!!last.wx && !!last.time)) && (await p.eval(`return document.querySelector('#page').children.length > 0`)));
  }
  ok('first visit home leads to onboarding', await p.eval(`document.querySelector('#nav button[data-go="home"]').click(); return !!document.querySelector('#page [data-go="onboard"]')`));
  await click('#page [data-go="onboard"]');
  ok('onboarding step 1, nav still in DOM', (await page()) === 'onboard' && await p.eval(`return document.querySelectorAll('#nav button[data-go]').length >= 10`));
  await click('#page [data-ob="next"]'); await click('#page [data-ob="next"]');
  ok('onboarding step 3 has start', await p.eval(`return !!document.querySelector('#page [data-ob="start"]')`));
  await click('#page [data-ob="back"]');
  ok('onboarding back', await p.eval(`return /Bank/i.test(document.querySelector('#page h1').textContent)`));
  await key('Escape');
  ok('Esc in onboarding goes back one screen', await p.eval(`return /Lift/i.test(document.querySelector('#page h1').textContent)`));
  await click('#page [data-ob="skip"]'); await p.wait(600);
  ok('skip starts lesson 1 and hides menu', await p.eval(`return document.querySelector('#menu').classList.contains('hidden') && JSON.parse(localStorage.getItem('skyhaven.logbook.v1')).onboard?.done === true`));
  await key('Escape'); await p.wait(300);
  ok('Esc in flight opens pause modal', await p.eval(`return document.querySelector('#modal').classList.contains('open') && ['resume','retry','menu'].every((a) => document.querySelector('#modalBox [data-act="' + a + '"]'))`));
  ok('Resume has the focus', await p.eval(`return document.activeElement?.dataset.act === 'resume'`));
  ok('pause text has the lesson title', /first flight/i.test(await p.eval(`return document.querySelector('#modalBox').innerText`)));
  await click('#modalBox [data-toggle]'); await p.wait(350);
  ok('controls sheet opens', await p.eval(`return !!document.querySelector('#modalBox .sheet.open .school.controls')`));
  ok('arrows and Space are not cancelled in the modal', await p.eval(`return ['ArrowDown', 'Space'].every((c) => document.body.dispatchEvent(new KeyboardEvent('keydown', { code: c, key: c, bubbles: true, cancelable: true })))`));
  await p.key('Escape'); await p.wait(350);
  ok('real Esc closes the sheet first, modal stays', await p.eval(`return !document.querySelector('#modalBox .sheet.open') && document.querySelector('#modal').classList.contains('open')`));
  await click('#modalBox [data-act="resume"]'); await p.wait(300);
  ok('resume closes modal', await p.eval(`return !document.querySelector('#modal').classList.contains('open')`));
  await key('Escape'); await p.wait(300); await click('#modalBox [data-act="menu"]'); await p.wait(500);
  ok('main menu returns to menu', await p.eval(`return !document.querySelector('#menu').classList.contains('hidden') && !document.querySelector('#modal').classList.contains('open')`));

  // ---- returning pilot
  await load({ name: 'Kestrel', hours: { c172: 2.4, a320: 0 }, landings: 7, best: 142, seen: true, onboard: { done: true }, school: { path: true }, lessons: { l1: { done: true, score: 96 }, l2: { done: true, score: 88 } }, emergencies: {}, exams: {}, flights: [{ date: '2026-12-26 08:10', title: '6. Approach and landing', aircraft: 'c172', minutes: 4, grade: 'LESSON COMPLETE', score: 90 }] });
  ok('returning home continues with lesson 3', await p.eval(`return document.querySelector('#page [data-brief]')?.dataset.brief === 'l3'`));
  await click('#nav button[data-go="lessons"]');
  ok('eleven lessons in two tabs', await p.eval(`const a = document.querySelectorAll('#page .item[data-brief]').length; document.querySelector('[data-tab="lessons:jet"]').click(); return a === 8 && document.querySelectorAll('#page .item[data-brief]').length === 3`));
  await click('[data-tab="lessons:ppl"]').catch(() => click('#page .tabs button'));
  await key('ArrowDown'); await key('ArrowDown');
  const selA = await p.eval(`return document.querySelector('#page .item.sel')?.dataset.brief`);
  await key('ArrowUp');
  const selB = await p.eval(`return document.querySelector('#page .item.sel')?.dataset.brief`);
  ok(`arrow keys move the selected row (${selA} then ${selB})`, selA && selB && selA !== selB);
  await p.eval(`document.querySelector('#page .item[data-brief="l5"]').click()`);
  ok('.click() on a row opens its briefing', (await page()) === 'brief' && await p.eval(`return document.querySelector('#page [data-start="lesson"]')?.dataset.id === 'l5'`));
  await key('Escape');
  ok('Esc on briefing returns to lessons', (await page()) === 'lessons');
  await key('Escape');
  ok('Esc on lessons returns to home', (await page()) === 'home');
  await click('#nav button[data-go="emergencies"]');
  const em = await p.eval(`let n = 0; for (;;) { n += document.querySelectorAll('#page .item[data-brief]').length; const b = document.querySelector('#page [data-turn="1"]'); if (!b || b.disabled) return n; b.click(); }`);
  const emAll = await p.eval(`return (await import('/src/scenarios.js')).EMERGENCIES.length`);
  ok(`all ${emAll} emergencies on the pages (${em})`, em === emAll);
  await click('[data-pick="group"]'); await click('[data-group="Weather"]'); await key('ArrowDown');
  const row = await p.eval(`return document.querySelector('#page .item.sel').dataset.brief`);
  await p.eval(`document.querySelector('#page .item.sel').click()`); await key('Escape');
  ok(`emergency filter and row stay after the briefing (${row})`, (await page()) === 'emergencies' && await p.eval(`return /weather/i.test(document.querySelector('#page .filter').innerText) && document.querySelector('#page .item.sel').dataset.brief === '${row}'`));
  await click('#nav button[data-go="exams"]');
  ok('two exams', await p.eval(`return document.querySelectorAll('#page .item[data-brief]').length === 2`));
  await p.eval(`__ui.showMenu('setup')`);
  await click('#page [data-opt="aircraft"][data-v="a320"]');
  await click('#page [data-opt="wx"][data-dir="next"]');
  const ev = await p.eval(`return __ev[__ev.length - 1]`);
  ok(`option change sends sky:menu (${ev.aircraft}, ${ev.wx})`, ev.page === 'fly' && ev.aircraft === 'a320' && ev.wx !== 'clear');
  await click('#page [data-pick="time"]');
  ok('value opens choices', await p.eval(`return !!document.querySelector('#page .choices:not([hidden]) [data-opt="time"][data-v="night"]')`));
  await click('#page .choices [data-opt="time"][data-v="night"]');
  ok('choice sets time', (await p.eval(`return __ev[__ev.length - 1].time`)) === 'night');
  await click('#nav button[data-go="multi"]');
  ok('callsign input and hidden connect note', await p.eval(`const n = document.querySelector('#page .note.box'); return document.querySelector('#mpName').value === 'Kestrel' && getComputedStyle(n).display === 'none'`));
  await click('#page [data-connect]');
  ok('connect note opens', await p.eval(`return getComputedStyle(document.querySelector('#page .note.box')).display !== 'none'`));
  await click('#nav button[data-go="logbook"]');
  await click('#page [data-reset="arm"]');
  ok('erase asks first, Cancel has focus', await p.eval(`return document.activeElement?.dataset.reset === 'no' && !!document.querySelector('#page [data-reset="yes"]')`));
  await click('#page [data-reset="no"]');
  ok('cancel keeps the logbook', await p.eval(`return JSON.parse(localStorage.getItem('skyhaven.logbook.v1')).flights.length === 1 && !!document.querySelector('#page [data-reset="arm"]')`));
  await click('#page [data-tab="logbook:all"]');
  ok('all flights table', await p.eval(`return document.querySelectorAll('#page table.log tbody tr').length === 1`));
  await click('#nav button[data-go="school"]');
  ok('six chapters', await p.eval(`return document.querySelectorAll('#page .item[data-go^="school:"]').length === 6`));
  await click('#page .item[data-go="school:safe"]');
  await p.eval(`window.__node = document.querySelector('#page .chapter'); document.querySelector('#page .chapter .school').dispatchEvent(new CustomEvent('sky:chapter-done', { bubbles: true, detail: { id: 'safe' } }))`);
  ok('chapter-done saves and does not re-render', await p.eval(`return JSON.parse(localStorage.getItem('skyhaven.logbook.v1')).school.safe === true && window.__node === document.querySelector('#page .chapter') && document.querySelector('#chapterOk').classList.contains('on')`));
  ok('chapter has no second title and no page scroll', await p.eval(`return !document.querySelector('#page .col > h1') && document.documentElement.scrollHeight <= innerHeight && document.querySelector('#page .chapter').scrollHeight <= document.querySelector('#page .chapter').clientHeight + 1`));
  await key('ArrowRight', 'document.querySelector("#page .chapter .school")');
  ok('chapter arrow key reaches the school player', await p.eval(`return document.querySelector('#page .chapter .school').dataset.step !== '0'`));
  await click('#nav button[data-go="controls"]'); await click('[data-tab="controls:all"]');
  ok('controls all keys holds CONTROLS_HTML', await p.eval(`return !!document.querySelector('#page .allkeys .school.controls .kb')`));

  // ---- start, pause, debrief
  await p.eval(`__ui.showMenu('brief:x1')`);
  await click('#page [data-start]'); await p.wait(600);
  ok('exam start hides menu', await p.eval(`return document.querySelector('#menu').classList.contains('hidden') && __sim.S.cfg.mode === 'exam' && __sim.S.cfg.id === 'x1'`));
  await key('Escape'); await p.wait(300); await click('#modalBox [data-act="menu"]'); await p.wait(500);
  ok('Tab and arrows are not cancelled in the menu', await p.eval(`return ['Tab', 'ArrowDown', 'Space'].every((c) => document.body.dispatchEvent(new KeyboardEvent('keydown', { code: c, key: c, bubbles: true, cancelable: true })))`));
  await p.eval(`__ui.showMenu('setup')`); await click('#page [data-go="brief:free"]'); await click('#page [data-start="free"]'); await p.wait(600);
  ok('free flight starts with the chosen options', await p.eval(`const c = __sim.S.cfg; return c.mode === 'free' && c.aircraft === 'a320' && c.time === 'night'`));
  await key('Escape'); await p.wait(300);
  ok('free flight pause has end button', await p.eval(`return !!document.querySelector('#modalBox [data-act="end"]')`));
  await click('#modalBox [data-act="end"]'); await p.wait(1200);
  const txt = await p.eval(`return document.querySelector('#modalBox').innerText`);
  ok('end shows debrief with retry and menu', await p.eval(`return document.querySelector('#modal').classList.contains('open') && ['retry','menu'].every((a) => document.querySelector('#modalBox [data-act="' + a + '"]'))`) && /debrief/i.test(txt));
  await p.eval(`const b = document.querySelector('#modalBox'); b.querySelector('button').focus(); for (let i = 0; i < 12; i++) window.dispatchEvent(new KeyboardEvent('keydown',{code:'Tab',key:'Tab',bubbles:true,cancelable:true}));`);
  ok('focus stays inside the modal', await p.eval(`return document.querySelector('#modalBox').contains(document.activeElement)`));
  await click('#modalBox [data-act="menu"]'); await p.wait(500);
  ok('debrief menu returns', await p.eval(`return !document.querySelector('#menu').classList.contains('hidden')`));
  ok('score text is final at once', await p.eval(`__ui.showModal(__ui.debriefHTML({ title: 'T', grade: 'LESSON COMPLETE', pass: true, score: 87, text: 'Ok.', items: [], good: [], stats: [] }), () => {}); const t = document.querySelector('#modalBox').innerText; __ui.closeModal(); return /\\b87\\b/.test(t)`));
  ok('modal API', await p.eval(`__ui.showModal(__ui.debriefHTML({ title: 'Demo', grade: 'DEMONSTRATION COMPLETE', pass: true, score: null, text: 'Done.', items: [], good: [], stats: [] }), () => {}); const a = __ui.modalOpen() && !document.querySelector('#modalBox .dial'); __ui.closeModal(); return a && !__ui.modalOpen() && __ui.menuOpen()`));
  if (p.logs.length) fails++;
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
};
