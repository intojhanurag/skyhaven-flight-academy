// The 20 situations (e15 to e34) in the real game. 1. Every one starts and stays stable for 25 s. 2. The scripted pilots of test/pilots.mjs fly them: hands on the controls, the other work with real key presses.
// URL=http://localhost:8080/ node cdp.mjs situations.mjs      ONLY=e20,e26 for some; ALL=1 flies all 20 good ways and all 20 wrong ways.
const PASS = ['e15', 'e16', 'e19', 'e20', 'e22', 'e23', 'e25', 'e26', 'e27', 'e28', 'e30', 'e31', 'e32'];
const FAIL = { e15: ['occurrence'], e17: ['accident'], e25: ['accident'], e33: ['accident'], e34: ['accident'], e29: ['serious incident'], e30: ['incident', 'serious incident', 'accident'] };
const LIB = `
  const sim = window.__sim, P = await import('/test/pilots.mjs'), { EMERGENCIES, byId } = await import('/src/scenarios.js');
  const press = (code) => { for (const t of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(t, { code, key: code })); };
  const begin = (id, cfg = {}) => { const e = byId(id); sim.startSession({ mode: 'emergency', id, aircraft: e.aircraft, wx: e.wx || 'clear', time: 'day', ...cfg }); return sim.S; };
  const breathe = () => new Promise((r) => setTimeout(r, 0));
  const fly = async (id, fn, cfg, max = 1500) => {
    const s = begin(id, cfg), ac = s.ac, p = new P.Pilot(s), step = ac.step; s.press = press;
    ac.step = function (h, wx) { if (!ac.crashed && !s.endRes) fn(p, s, ac, s.st); return step.call(ac, h, wx); };   // the hands move the controls after the keyboard was read
    let k = 0; while (!s.ended && s.t < max) { sim.step(0.5); if (++k % 40 === 0) await breathe(); }
    const r = s.out.report();
    return { id, t: Math.round(s.t), tasks: s.taskDone.map((d) => (d ? 1 : 0)).join(''), n: s.item.tasks.length, ended: !!s.ended, ok: !!s.endRes?.ok, crash: ac.crashReason || '', cls: r.class, inj: r.injuries, debrief: document.querySelector('#modalBox').innerText.replace(/\\n+/g, ' | ').slice(0, 260) };
  };
`;
export default async (p) => {
  await p.goto(process.env.URL || 'http://localhost:8080/'); await p.wait(2000);
  const only = process.env.ONLY?.split(','), all = !!process.env.ALL, ids = only || Array.from({ length: 20 }, (_, i) => 'e' + (i + 15)); let bad = 0;
  const ok = (name, good, info = '') => { if (!good) bad++; console.log(good ? 'ok  ' : 'FAIL', name, info); };
  const quiet = (name) => { ok(name, !p.logs.length, p.logs.splice(0).slice(0, 3).join(' // ')); };
  for (const id of ids) {
    const r = await p.eval(LIB + `const s = begin('${id}'); sim.step(25); const a = s.ac; return { title: document.querySelector('#hud')?.innerText.slice(0, 0) ?? '', fin: [a.altFt, a.ias, a.pitch, a.roll].every(Number.isFinite), t: s.t, alt: Math.round(a.altFt), ias: Math.round(a.ias), crash: a.crashReason || '' };`);
    ok(`${id} runs 25 s`, r.fin && !r.crash && r.t > 20, JSON.stringify(r)); quiet(`${id} console`);
  }
  for (const id of all ? ids : ids.filter((i) => PASS.includes(i))) {
    const r = await p.eval(LIB + `return fly('${id}', P.GOOD['${id}'], ${id === 'e31' ? "{ variant: 'fire' }" : '{}'});`);
    ok(`${id} good pilot passes`, r.ended && r.ok && !r.crash && (r.tasks.match(/1/g) || []).length / r.n >= 0.8, JSON.stringify(r)); quiet(`${id} console`);
  }
  for (const id of all ? ids : ids.filter((i) => FAIL[i])) {
    const r = await p.eval(LIB + `const w = P.BAD['${id}']; return fly('${id}', w[1], w[3]?.cfg || {}, w[3]?.T || 1500);`);
    ok(`${id} wrong way fails`, (r.ended || all) && (!r.ok || !!r.crash) && (!FAIL[id] || FAIL[id].includes(r.cls)), JSON.stringify(r)); quiet(`${id} console`);
  }
  console.log(bad ? `SITUATIONS IN THE BROWSER: ${bad} FAILED` : 'SITUATIONS IN THE BROWSER OK');
};
