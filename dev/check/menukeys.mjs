// Menu keyboard: with the menu open, Tab, Space, Enter and the arrows stay with the browser, and typing in an input
// does not start or steer anything. In flight the keys still fly, but not while a text field has the focus.
const LIB = `
  const sim = window.__sim;
  const press = (code, el = document.activeElement || document.body) => { const e = new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true }); el.dispatchEvent(e); (el.isConnected ? el : window).dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true })); return e.defaultPrevented; };
  const who = () => { const a = document.activeElement; return a.tagName + (a.id ? '#' + a.id : '') + (a.dataset.go ? '[' + a.dataset.go + ']' : ''); };
`;
const NAV = ['Tab', 'Space', 'Enter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
export default async (p) => {
  const fails = [];
  const ok = (name, cond, info = '') => { console.log(cond ? 'ok  ' : 'FAIL', name, info); if (!cond) fails.push(name); };
  await p.goto('' + (process.env.URL || 'http://localhost:8080/') + '');
  for (let i = 0; i < 150 && !(await p.eval(`return !!window.__sim && !document.getElementById('loading')`).catch(() => false)); i++) await p.wait(200);

  // ---- menu open
  ok('menu is open, no flight', await p.eval(`return document.body.className === 'idle' && !window.__sim.S`));
  const seen = [];
  for (let i = 0; i < 4; i++) { await p.key('Tab'); seen.push(await p.eval(LIB + `return who() + (document.activeElement.closest('#menu') ? '' : ' (outside the menu)')`)); }
  // headless Chrome moves the focus only if the key event has a virtual key code; cdp.mjs sends none. Then the
  // synthetic check below is the proof (the handler must not cancel the key).
  if (new Set(seen).size > 1) ok('Tab moves focus through the menu', seen.every((s) => !s.includes('outside')), seen.join(' > '));
  else console.log('note real Tab key did not move focus in this browser (no key code from cdp.mjs):', seen[0]);
  ok('Tab focus order by the browser', await p.eval(LIB + `
    const f = [...document.querySelectorAll('#menu button, #menu input, #menu [tabindex]')].filter((e) => e.offsetParent && e.tabIndex >= 0);
    return f.length > 3 && f.every((e) => { e.focus(); return document.activeElement === e; });`));
  const menu = await p.eval(LIB + `
    document.querySelector('#nav button').focus();
    const page = document.getElementById('page').innerHTML;
    const prevented = ${JSON.stringify(NAV)}.filter((c) => press(c));
    return { prevented, started: !!sim.S, pageSame: document.getElementById('page').innerHTML === page };`);
  ok('menu: Tab, Space, Enter, arrows are not cancelled', menu.prevented.length === 0, JSON.stringify(menu.prevented));
  ok('menu: these keys start nothing', !menu.started && menu.pageSame);

  // ---- typing in a menu input (the callsign field on "Fly with friends")
  const typed = await p.eval(LIB + `
    document.querySelector('[data-go="multi"]').click();
    await new Promise((r) => setTimeout(r, 300));
    const inp = document.querySelector('#page input');
    if (!inp) return { noInput: true };
    inp.focus(); inp.value = '';
    const prevented = ['KeyW', 'KeyR', 'KeyZ', 'KeyP', 'Slash', 'Space', 'ArrowLeft', 'Tab', 'Escape'].filter((c) => press(c, inp));
    document.execCommand('insertText', false, 'Anna W');
    return { prevented, value: inp.value, focus: who(), started: !!sim.S, chat: document.activeElement.id === 'chatInput' };`);
  ok('menu input found', !typed.noInput);
  ok('menu input: keys are not cancelled', typed.prevented?.length === 0, JSON.stringify(typed.prevented));
  ok('menu input: text goes into the field, focus stays', typed.value === 'Anna W' && !typed.chat, `${typed.focus} = "${typed.value}"`);
  ok('menu input: typing starts nothing', typed.started === false);

  // ---- in flight: a focused text field keeps the keys away from the aircraft
  const fl = await p.eval(LIB + `
    sim.startSession({ mode: 'free', aircraft: 'c172', start: 'runway', wx: 'clear', time: 'day' });
    sim.step(1);
    const c = sim.S.ac.ctl, t0 = c.throttle, b0 = c.parkBrake, f0 = c.flapIndex, v0 = sim.cam.view;
    const inp = document.body.appendChild(document.createElement('input')); inp.focus();
    const prevented = ['KeyR', 'KeyW', 'KeyB', 'BracketRight', 'KeyV', 'Space', 'KeyP'].filter((c) => press(c, inp));
    const e = new KeyboardEvent('keydown', { code: 'KeyR', key: 'r', bubbles: true, cancelable: true }); inp.dispatchEvent(e);   // held down
    sim.step(2);
    const held = { thr: c.throttle === t0, brake: c.parkBrake === b0, flaps: c.flapIndex === f0, view: sim.cam.view === v0, paused: sim.S.paused };
    inp.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR', key: 'r', bubbles: true })); inp.remove();
    // and with no field focused the keys fly as before
    const sp = press('Space', document.body);
    press('KeyB', document.body);
    const e2 = new KeyboardEvent('keydown', { code: 'KeyR', key: 'r', bubbles: true, cancelable: true }); window.dispatchEvent(e2); sim.step(1); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyR', key: 'r' }));
    return { prevented, held, spacePrevented: sp, brakeToggled: c.parkBrake !== b0, thrUp: c.throttle > t0, body: document.body.className };`);
  ok('flight input: keys are not cancelled', fl.prevented.length === 0, JSON.stringify(fl.prevented));
  ok('flight input: no key reaches the aircraft', fl.held.thr && fl.held.brake && fl.held.flaps && fl.held.view && !fl.held.paused, JSON.stringify(fl.held));
  ok('flight: keys fly as before', fl.spacePrevented && fl.brakeToggled && fl.thrUp && fl.body === 'cockpit', JSON.stringify(fl));

  ok('console clean', p.logs.length === 0, p.logs.join(' | '));
  if (fails.length) throw new Error('menukeys: ' + fails.length + ' failed: ' + fails.join('; '));
  console.log('menukeys: all passed');
};
