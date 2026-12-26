// The world of the route flights: pictures and numbers. Start the game first, then (one part, some parts or all):
//   OUT=<folder> URL=http://localhost:8121/ W=1440 H=900 node cdpgpu.mjs route-world.mjs        PART=shots|swap|patch|leak|time   ONLY=<regex of picture names>
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const OUT = process.env.OUT || '.', PART = process.env.PART || 'shots,swap,patch,leak,time', ONLY = new RegExp(process.env.ONLY || '.');
const has = (p) => PART.split(',').includes(p);

/** Tools in the page: window.RW. */
const TOOLS = `
  const [t, ap, A, nav, W, T] = await Promise.all(['terrain', 'airport', 'airports', 'nav', 'world', 'world-terrain'].map((m) => import('/src/' + m + '.js')));
  const sim = window.__sim, FT = 0.3048, frames = (n) => new Promise((r) => { const f = () => (n-- > 0 ? requestAnimationFrame(f) : r()); f(); });
  const RW = window.RW = { t, ap, A, nav, W, T, frames, view: null,
    start(type, wx, time) { sim.startSession({ mode: 'free', aircraft: type, wx, time, start: 'air' }); RW.free = null; },
    /** Another airport becomes active. The aircraft and the weather do not move in the world. */
    swap(id) {
      const a = t.frame, b = A.SITES[id].frame, S = sim.S, w = S.wx; if (a === b) return;
      t.setFrame(b); ap.setAirport(A.SITES[id].def); nav.rebaseAircraft(S.ac, a, b);
      w.windDir = nav.wrap360(w.windDir + a.off - b.off); w.cloudBase += a.dy - b.dy; w.cloudTop += a.dy - b.dy;
    },
    /** Aircraft at a point of the frame of airport id. alt: feet above the sea. */
    async put(id, x, z, alt, hdg, kt, o = {}) { RW.free = RW.fixed = null; RW.swap(id); const S = sim.S; S.paused = true; S.ac.placeInAir(x, z, alt, hdg, kt, o); S.t = 20.05; const [X, Z] = nav.toWorld(t.frame, x, z); await sim.world?.prepare(X, Z, [id]); },
    /** Aircraft at a point of the world, camera behind it and fixed in the world. */
    async fix(id, X, Z, alt, hdg, back, up, look) {
      const f = A.SITES[id].frame, [x, z] = nav.toLocal(f, X, Z), h = hdg * Math.PI / 180; await RW.put(id, x, z, alt, nav.wrap360(hdg - f.off), 200); sim.setView('chase');
      const y = alt * FT - 4; RW.fixed = { eye: [X - Math.sin(h) * back, y + up, Z + Math.cos(h) * back], at: [X + Math.sin(h) * 400, y - look, Z - Math.cos(h) * 400] };
    },
    /** Frame times in ms, the graphics card included. step(dt) moves the aircraft. */
    async meter(sec, step) {
      const gl = sim.renderer.getContext(), px = new Uint8Array(4), out = []; let l = performance.now(); const end = l + sec * 1000;
      await RW.frames(5); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); l = performance.now();
      while (l < end) { await new Promise((r) => requestAnimationFrame(r)); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const n = performance.now(), ms = n - l; l = n; const g = sim.world?.ground; if (g && g.changes !== RW.seen) { RW.seen = g.changes; RW.when = n; } out.push([ms, g && (g.building || n - RW.when < 1400) ? 1 : 0, g?.changes ?? 0, g?.tiles ?? 0, sim.world ? Object.values(sim.world.sites).filter((q) => q.done).length : 0]); step?.(ms / 1000, out); }
      return out;
    },
    /** Camera free of the aircraft: eye and target in the frame of airport id, metres above its field. */
    async cam(id, eye, at, fov = 50) { await RW.put(id, eye[0], eye[2] + 400, (eye[1] + 700) / FT + t.MSL_OFFSET / FT, 90, 120); RW.free = { eye, at, fov }; },
  };
  if (sim.world && !sim.world.hooked) {
    const u = sim.world.update; sim.world.hooked = true;
    sim.world.update = (dt, c, env) => {
      const w = RW.fixed, F = t.frame, local = ([X, Y, Z]) => { const [x, z] = nav.toLocal(F, X, Z); return [x, Y - F.dy, z]; };
      const f = w ? { eye: local(w.eye), at: local(w.at), fov: 60 } : RW.free; if (f) { c.position.set(...f.eye); c.up.set(0, 1, 0); c.lookAt(...f.at); c.fov = f.fov; c.updateProjectionMatrix(); c.updateMatrixWorld(true); if (!w) env.focus.set(...f.eye).lerp(new c.position.constructor(...f.at), Math.min(1, 60 / Math.hypot(f.at[0] - f.eye[0], f.at[1] - f.eye[1], f.at[2] - f.eye[2]))); }
      u(RW.hold ? 0 : dt, c, env);
    };
  }
  const st = document.createElement('style'); st.textContent = '.rw *{visibility:hidden!important}.rw #gl{visibility:visible!important}'; document.head.append(st);
`;
const B = 'VSVH', C = 'VSMY', H = 'VSKH';
/** name, aircraft, weather, time, js. `frame` pictures have a free camera and no display. */
const cam = (id, eye, at, fov) => `await RW.cam('${id}',${JSON.stringify(eye)},${JSON.stringify(at)},${fov || 50});`;
const put = (id, x, z, ft, hdg, kt, view = 'chase', o = '{}') => `await RW.put('${id}',${x},${z},${ft},${hdg},${kt},${o}); sim.setView('${view}');`;
/** The Cessna or the A320 at a world point, in the frame of Skyhaven. */
const NM = 1852;
const SHOTS = [];
for (const [n, time] of [['d', 'day'], ['n', 'night']]) {
  SHOTS.push(
    [n + '-B-final', 'a320', 'clear', time, put(B, -1500 - 3 * NM, 0, 1200 + 955, 90, 140, 'cockpit', '{flapIndex:4,gearDown:true}')],
    [n + '-B-final-out', 'a320', 'clear', time, cam(B, [-1500 - 3 * NM, 300, 0], [0, 0, 0], 26)],
    [n + '-B-short', 'a320', 'clear', time, cam(B, [-2400, 62, 0], [-600, 0, 0], 50)],
    [n + '-B-final23', 'a320', 'clear', time, cam(B, [1200 + 1500, 85, 0], [0, 0, 0], 40)],
    [n + '-B-runway', 'a320', 'clear', time, cam(B, [-1470, 5.5, 0], [0, 0, 30], 60)],
    [n + '-B-apron', 'a320', 'clear', time, cam(B, [30, 6, 268], [-160, 9, 480], 62)],
    [n + '-B-apron2', 'a320', 'clear', time, cam(B, [-430, 9, 240], [100, 14, 480], 55)],
    [n + '-B-tower', 'a320', 'clear', time, cam(B, [570, 60, 388], [-300, 0, 60], 66)],
    [n + '-B-tower2', 'a320', 'clear', time, cam(B, [330, 34, 250], [700, 22, 400], 60)],
    [n + '-B-land', 'a320', 'clear', time, cam(B, [-330, 60, 900], [60, 6, 520], 58)],
    [n + '-B-3000', 'c172', 'clear', time, cam(B, [-1900, 914, 2600], [100, 0, 150], 52)],
    [n + '-B-town', 'c172', 'clear', time, cam(H, [68900, 1150, 104300], [66500, 340, 101300], 55)],
    [n + '-B-town-low', 'c172', 'clear', time, cam(H, [66900, 470, 102300], [66400, 350, 101400], 55)],
    [n + '-C-final', 'c172', 'clear', time, put(C, -1500 - 3 * NM, 0, 85 + 955, 90, 65, 'cockpit', '{flapIndex:3}')],
    [n + '-C-final-out', 'c172', 'clear', time, cam(C, [-1500 - 3 * NM, 290, 0], [-1000, 0, 0], 22)],
    [n + '-C-short', 'c172', 'clear', time, cam(C, [-1900, 26, 0], [-1000, 0, 0], 50)],
    [n + '-C-runway', 'c172', 'clear', time, cam(C, [-1486, 2.4, 0], [-900, 0, 8], 60)],
    [n + '-C-apron', 'c172', 'clear', time, cam(C, [-1130, 4.5, 268], [-1090, 4, 372], 70)],
    [n + '-C-club', 'c172', 'clear', time, cam(C, [-1015, 3, 330], [-1052, 3.4, 372], 60)],
    [n + '-C-tower', 'c172', 'clear', time, cam(C, [-1010, 14, 380], [-1160, 0, 180], 70)],
    [n + '-C-3000', 'c172', 'clear', time, cam(C, [-2300, 914, 1900], [-1050, 0, 150], 50)],
    [n + '-C-low', 'c172', 'clear', time, cam(C, [-1500, 130, 640], [-1050, 0, 250], 55)],
    [n + '-ostwick', 'c172', 'clear', time, cam(H, [15500, 1067, 700], [20000, 0, 450], 50)],
    [n + '-ostwick-near', 'c172', 'clear', time, cam(H, [18600, 420, 1500], [20000, 10, 450], 55)],
    [n + '-sarn', 'c172', 'clear', time, cam(H, [39500, 1067, 1200], [43500, 0, 1000], 45)],
    [n + '-sarn-near', 'c172', 'clear', time, cam(H, [42350, 150, 2100], [43520, 25, 1200], 55)],
    [n + '-sarn-back', 'c172', 'clear', time, cam(C, [-7800, 737, -3800], [-6800, 0, -900], 60)],
    [n + '-ridge', 'a320', 'clear', time, put(H, 29000, 31500, 11000, 155, 280)],
    [n + '-ridge-out', 'a320', 'clear', time, cam(H, [24500, 3350, 22000], [36000, 900, 48000], 55)],
  );
}
SHOTS.push(
  ['d-route-20000-A', 'a320', 'clear', 'day', cam(H, [-4000, 6096, 9000], [16000, 0, -2000], 60)], ['d-route-20000-coast', 'a320', 'clear', 'day', cam(H, [30000, 6096, 9000], [46000, 0, -2000], 60)],
  ['d-route-20000-ridge', 'a320', 'clear', 'day', cam(H, [33000, 6096, 24000], [38000, 0, 52000], 60)], ['d-route-20000-plain', 'a320', 'clear', 'day', cam(H, [46000, 6096, 72000], [66000, 0, 98000], 60)], ['d-route-20000-B', 'a320', 'clear', 'day', cam(B, [-9000, 6096, 9000], [2000, 0, -3000], 60)],
  ['r-B-short', 'a320', 'storm', 'day', cam(B, [-2400, 62, 0], [-600, 0, 0], 50)], ['r-B-apron', 'a320', 'storm', 'dusk', cam(B, [30, 6, 268], [-160, 9, 480], 62)], ['k-B-3000', 'a320', 'clear', 'dusk', cam(B, [-1900, 914, 2600], [100, 0, 150], 52)], ['k-C-low', 'c172', 'clear', 'dusk', cam(C, [-1500, 130, 640], [-1050, 0, 250], 55)],
);

const raw = (f) => execFileSync('ffmpeg', ['-loglevel', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1e9 });
/** Per cent of the pixels that changed by more than 12 of 255. */
function changed(a, b) { const x = raw(a), y = raw(b); let n = 0; for (let i = 0; i < x.length; i += 3) if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 12) n++; return n / x.length * 300; }

export default async (p) => {
  mkdirSync(OUT, { recursive: true });
  await p.goto(process.env.URL || 'http://localhost:8121/'); await p.wait(5000); await p.eval(TOOLS);
  const run = (js) => p.eval(`const sim = window.__sim, RW = window.RW, S0 = null; ${js}`);
  const clean = 'document.querySelectorAll(".toast").forEach((e) => e.remove());';
  const start = (type, wx, time) => run(`RW.start('${type}','${wx}','${time}'); ${clean}`);
  if (has('shots')) { let last = ''; for (const [n, type, wx, time, js] of SHOTS) {
    if (!ONLY.test(n)) continue;
    try { const key = type + wx + time; if (key !== last) { await start(type, wx, time); last = key; }
      await run(`RW.free = null; ${js} document.body.classList.toggle('rw', !!RW.free); ${clean} await RW.frames(40);`); await p.shot(n); console.log(n);
    } catch (e) { console.log(n, 'FAIL', e.message); }
  } }

  // ---- an airport swap in flight must not be visible: two pictures of the same moment, one before and one after the swap
  if (has('swap')) {
    let bad = 0;
    for (const [wx, time] of [['clear', 'day'], ['clear', 'night'], ['storm', 'day']]) {
      await start('a320', wx, time);
      for (const [alt, a, b, X, Z, hdg, up, look] of [[11000, H, B, 36500, 50500, 145, 14, 60], [3500, H, C, 24500, 700, 92, 12, 60], [1000, C, H, 41800, 900, 80, 9, 14]]) {
        const n = `swap-${alt}-${wx === 'storm' ? 'rain' : time}`; if (!ONLY.test(n)) continue;
        await run(`await RW.fix('${a}',${X},${Z},${alt},${hdg},60,${up},${look}); document.body.classList.add('rw'); ${clean} await RW.frames(60); RW.hold = true;`);      // hold: the clouds stand still
        const f = []; for (const k of ['a', 'b']) { f.push(await p.shot(n + '-0' + k)); await run('await RW.frames(2);'); }
        await run(`RW.swap('${b}'); await RW.frames(2);`); f.push(await p.shot(n + '-1')); await run('RW.hold = false;');
        const noise = changed(f[0], f[1]), diff = changed(f[1], f[2]); if (diff > Math.max(1, noise * 1.3)) bad++;
        console.log(`${diff > Math.max(1, noise * 1.3) ? 'FAIL' : 'ok  '} ${n.padEnd(20)} ${a} -> ${b}  changed ${diff.toFixed(3)} %   without a swap ${noise.toFixed(3)} %`);
      }
    }
    console.log(bad ? 'SWAP CHECK FAILED' : 'SWAP CHECK OK');
  }

  const stat = (a) => { const v = a.map((q) => q[0]).sort((x, y) => x - y), at = (f) => v[Math.min(v.length - 1, Math.floor(f * v.length))]; return `median ${at(0.5).toFixed(1)}  99 % ${at(0.99).toFixed(1)}  longest ${at(1).toFixed(1)} ms  over 20 ms: ${v.filter((q) => q > 20).length} of ${v.length}`; };
  // ---- new ground while the aircraft flies: Skyhaven to Varnholt over the ridge, 3 x 330 kt
  if (has('patch')) {
    // the same place on the old and on the new patch: does the ground jump?
    for (const time of ['day', 'night']) { await start('a320', 'clear', time); for (const [n, X, Z, alt, hdg] of [['ridge', 32064 + 2700, 48096, 11000, 130], ['plain', 64128 + 2700, 88176, 3500, 150], ['coast', 24048 + 2700, 0, 2500, 90]]) {
      const c = await run(`await RW.fix('${H}',${X},${Z},${alt},${hdg},60,14,60); await sim.world.prepare(${X} + 3000, ${Z}, []); document.body.classList.add('rw'); ${clean} RW.hold = true; sim.S.wx.windKt = 0; const c = sim.world.ground.changes; await RW.frames(3); return c;`);
      const a = await p.shot(`pop-${n}-${time}-0`); await run('RW.hold = false;'); await p.wait(6000); const b = await p.shot(`pop-${n}-${time}-1`), c2 = await run('return sim.world.ground.changes');
      console.log(`new patch, ${n} ${time}: changed ${changed(a, b).toFixed(3)} % ${c2 > c ? '' : '(NOT VALID: no change of patch between the pictures)'}`);
    } }
    const K = +(process.env.SPEED || 3);
    for (const time of ['day', 'night']) {
      await start('a320', 'clear', time);
      const r = JSON.parse(await run(`await RW.put('${H}', 14000, 20000, 11000, 145, 330); sim.setView('chase'); await RW.frames(200);
        const hold = await RW.meter(6), d = 145 * Math.PI / 180, g = sim.world.ground, c0 = g.changes; let s = 0; RW.seen = g.changes;
        const fly = await RW.meter(${76 / (0.1698 * 3) } * 3 / ${K}, (dt) => { s += dt * 169.8 * ${K}; const S = sim.S; S.ac.placeInAir(14000 + Math.sin(d) * s, 20000 - Math.cos(d) * s, 11000, 145, 330, {}); });
        return JSON.stringify({ hold, fly, changes: g.changes - c0, jumps: g.jumps, cpu: g.longest });`));
      console.log(`${time}: standing still  ${stat(r.hold)}`); console.log(`${time}: ${r.changes} new patches, ${r.jumps} jumps, longest work of the ground in one frame ${r.cpu.toFixed(1)} ms; whole flight  ${stat(r.fly)}`);
      r.fly.map((q, k) => [q, k]).filter(([q]) => q[0] > 20).sort((a, b) => b[0][0] - a[0][0]).slice(0, 5).forEach(([q, k]) => { console.log(`   frame ${k}: ${q[0].toFixed(1)} ms  building ${q[1]}  changes ${q[2]}  tiles ${q[3]} (before ${r.fly[Math.max(0, k - 1)][3]})  airports ${q[4]}`); });
      const build = r.fly.filter((q) => q[1]); if (build.length) console.log(`${time}: frames while a patch is built  ${stat(build)}`);
    }
  }
  // ---- five worlds, one after the other: nothing may stay on the graphics card
  if (has('leak')) {
    const rows = JSON.parse(await run(`const THREE = await import('three'), cv = document.createElement('canvas'); cv.width = 640; cv.height = 400; const r = new THREE.WebGLRenderer({ canvas: cv }), out = [];
      const home = RW.A.SITES.VSKH; RW.t.setFrame(home.frame); RW.ap.setAirport(home.def);
      for (let k = 0; k < 5; k++) {
        const sc = new THREE.Scene(), c = new THREE.PerspectiveCamera(60, 1.6, 1, 90000), w = RW.W.createWorld(sc, r), env = (hour) => ({ focus: c.position.clone(), hour, visibility: 40000, cloudCover: 0.3, cloudBase: 1500, cloudTop: 2100, rain: 0, windDir: 90, windKt: 5, time: 1 });
        for (const [X, Z, id] of [[0, 3000, 'VSKH'], [48000, 900, 'VSMY'], [70000, 96000, 'VSVH']]) { await w.prepare(X, Z, [id]); for (const h of [12, 22.5]) for (let q = 0; q < 3; q++) { c.position.set(X, 900, Z); c.lookAt(X + 4000, 200, Z + 1000); c.updateMatrixWorld(true); w.update(0.016, c, env(h)); r.render(sc, c); await RW.frames(1); } }
        const full = { ...r.info.memory, programs: r.info.programs.length }; w.dispose(); sc.clear(); r.renderLists.dispose(); await RW.frames(2); out.push({ full, left: { ...r.info.memory, programs: r.info.programs.length } });
      } r.dispose(); return JSON.stringify(out);`));
    const f = (o) => `${o.geometries} geometries ${o.textures} textures ${o.programs} programs`; rows.forEach((q, k) => console.log(`world ${k + 1}: in use ${f(q.full)}   after dispose ${f(q.left)}`));
    const a = rows[1].left, z = rows[4].left; console.log(z.geometries > a.geometries || z.textures > a.textures || z.programs > a.programs ? 'LEAK CHECK FAILED' : 'LEAK CHECK OK');
  }
  // ---- frame time, also for the game of before (URL of that server): there only the Skyhaven rows mean something
  if (has('time')) {
    await p.send('Emulation.setDeviceMetricsOverride', { width: +(process.env.W || 1280), height: +(process.env.H || 720), deviceScaleFactor: 2, mobile: false });
    const at = { 'Skyhaven 3000 ft': [H, -9000, 3000, 3000, 80], 'Skyhaven final': [H, -4500, 0, 800, 90], 'coast road 3500 ft': [H, 16500, 700, 3500, 92], 'ridge 11000 ft': [H, 29000, 31500, 11000, 145], 'Varnholt final': [B, -4500, 0, 2100, 90], 'Varnholt circuit': [B, -2600, 2400, 2700, 60], 'Merrowby final': [C, -4200, 0, 900, 90], 'Merrowby circuit': [C, -2600, 1800, 1200, 60] };
    for (const time of ['day', 'night']) { await start('a320', 'clear', time); for (const [n, [id, x, z, alt, hdg]] of Object.entries(at)) {
      if (!ONLY.test(n + ' ' + time)) continue;
      const r = JSON.parse(await run(`await RW.put('${id}',${x},${z},${alt},${hdg},140); sim.setView('chase'); ${clean} await RW.frames(120); const a = await RW.meter(4); return JSON.stringify({ a, calls: sim.renderer.info.render.calls, tris: sim.renderer.info.render.triangles });`));
      console.log(`${time.padEnd(5)} ${n.padEnd(20)} ${stat(r.a)}`);
    } }
  }
};
