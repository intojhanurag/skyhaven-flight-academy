// Innsbruck from the real menu: Flights, Free flight, Set up flight -> Airport = Innsbruck -> Start flight -> the flight runs at LOWI.
// Usage: URL=http://localhost:8080/ node real-cdp.mjs real-menu.mjs   (development server: shared Google root)
const U = (process.env.URL || 'http://localhost:8080/') + '?devroot=1';
let fails = 0; const ok = (n, v, x = '') => { if (!v) fails++; console.log(`${v ? 'PASS' : 'FAIL'} ${n} ${x}`); };
export default async (p) => {
  await p.goto(U); await p.wait(3000);
  const q = async (js) => p.eval(js);
  ok('real world available', await q(`return !!window.__sim.realWorldAvailable`));
  await q(`document.querySelector('#nav button[data-go="fly"]').click(); (await import('/src/ui.js')).showMenu('setup')`); await p.wait(1200);
  ok('airport row is there', await q(`return !!document.querySelector('#page [data-opt="airport"][data-v="LOWI"]')`));
  await q(`document.querySelector('#page [data-opt="aircraft"][data-v="a320"]').click()`); await p.wait(600);
  await q(`document.querySelector('#page [data-opt="airport"][data-v="LOWI"]').click()`); await p.wait(1200);
  const page = await q(`return document.querySelector('#page').innerText.replace(/\\s+/g,' ').slice(0, 400)`);
  ok('page shows Innsbruck', /Innsbruck/.test(page), page);
  await p.shot('real-menu-fly'); 
  await q(`document.querySelector('#page [data-go="brief:free"]').click(); document.querySelector('#page [data-start="free"]').click()`);
  let st = null;
  for (let i = 0; i < 90; i++) { await p.wait(1000); st = await q(`const s = window.__sim.S; return s ? { t: s.t, alt: Math.round(s.ac.altFt), hdg: Math.round(s.ac.hdg), menu: !document.getElementById('menu').classList.contains('hidden') } : null`); if (st && st.t > 2) break; }
  ok('flight runs', !!st && st.t > 2, JSON.stringify(st));
  ok('field height is Innsbruck (about 1900 ft)', !!st && st.alt > 1700 && st.alt < 2200, String(st?.alt));
  ok('menu is closed', !!st && !st.menu);
  await p.wait(1500); await p.shot('real-menu-flight');
  console.log(fails ? `REAL MENU FAILED (${fails})` : 'REAL MENU OK');
};
