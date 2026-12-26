// The living cabin: every state, both evacuations, what loads when, and no leak.
// URL=http://localhost:8080/ node cdp.mjs cabin.mjs
const URL_ = (process.env.URL || 'http://localhost:8080/').split('?')[0];
export default async (p) => {
  let bad = 0; const ok = (name, good, got = '') => { if (!good) bad++; console.log(good ? 'ok  ' : 'FAIL', name, got === '' ? '' : JSON.stringify(got)); };
  const until = async (js, n = 240) => { for (let i = 0; i < n; i++) { if (await p.eval(`return !!(${js})`)) return true; await p.wait(250); } return false; };
  const lab = async (type) => { await p.goto(`${URL_}dev/test-cabin.html?still=1&type=${type}`); return until('window.ready'); };
  // T.run(seconds) moves the time; J(o) sets the state
  const st = (js) => p.eval(`const T = window.T, S = T.state, C = T.cabin, L = C.life, seat = (f) => L.pax.filter((a) => a.here && f(a)).length, said = (x) => T.log.some((l) => l[0] === 'say' && l[2].includes(x)), snd = (x) => T.log.filter((l) => l[1] === x).length; ${js}`);

  // ---- normal flight
  ok('test page loads', await lab('a320'));
  let r; if (process.env.ONLY !== 'truth') {
  r = await st(`T.set({ phase: 'boarding', seatBelt: false, enginesRunning: false, stopped: true }); T.run(8); const a = { up: C.status.standing, bags: 0 }; T.run(260); return [a.up, C.status];`);
  ok('boarding: people walk in, then all 150 sit', r[0] > 3 && r[1].seated === 150, [r[0], r[1].seated]);
  r = await st(`T.set({ phase: 'taxi', seatBelt: true, enginesRunning: true, stopped: false }); T.run(100); const s = said('safety'); T.set({ phase: 'takeoff' }); T.run(15); return [s, L.crew.filter((a) => !a.pilot && a.sits).length, seat((a) => a.belted), snd('belt-chime')];`);
  const twin = await p.eval(`const l = T.life.pax; let d = 99; l.forEach((a, i) => l.forEach((b, j) => { if (j > i && a.p.c === b.p.c) d = Math.min(d, Math.hypot(a.seat.x - b.seat.x, a.seat.z - b.seat.z)); })); return d;`); ok('nobody sits near a double of himself', twin > 1.5, twin);
  ok('taxi: safety demonstration', r[0]); ok('take-off: 4 crew sit, all belts closed, chime', r[1] === 4 && r[2] === 150 && r[3] > 0, r.slice(1));
  r = await st(`T.set({ phase: 'cruise', seatBelt: false }); let up = 0, lav = 0, cart = 0; for (let i = 0; i < 100; i++) { T.run(2); up = Math.max(up, C.status.standing); lav += Object.values(L.lav).some((l) => l.busy) ? 1 : 0; cart += L.cart.out ? 1 : 0; } return [up, lav, cart, snd('lav-flush'), up < 12];`);
  ok('cruise, sign off: people stand, lavatory in use, cart in the aisle, flush', r[0] > 0 && r[1] > 0 && r[2] > 0 && r[3] > 0 && r[4], r);
  r = await st(`T.set({ seatBelt: true }); T.run(100); return [C.status.standing, seat((a) => a.belted)];`);
  ok('sign on: everybody goes back and closes the belt', r[0] === 0 && r[1] === 150, r);
  // ---- turbulence
  r = await st(`T.set({ turbulence: 0.9, g: { x: 0.1, y: 1.9, z: 0 } }); T.run(8); const on = C.status.injuredRisk, c = L.crew.filter((a) => !a.pilot && a.sits).length; T.set({ turbulence: 0, g: { x: 0, y: 1, z: 0 }, seatBelt: false }); T.run(120); L.risk = 0; T.set({ turbulence: 0.9, g: { x: 0.1, y: 1.9, z: 0 } }); T.run(2); const off = C.status.injuredRisk; T.set({ turbulence: 0, g: { x: 0, y: 1, z: 0 }, seatBelt: true }); T.run(60); return [on, off, c];`);
  ok('turbulence: more risk with the sign off, crew seated with the sign on', r[1] > r[0] + 0.1 && r[2] === 4, r);
  // ---- masks, smoke, hard landing, brace
  r = await st(`T.set({ masks: true, mist: 1 }); T.run(4); const a = C.status.masksOn; T.run(16); const b = C.status.masksOn, c = snd('mask-drop'); T.set({ masks: false, mist: 0 }); T.run(4); return [a, b, c];`);
  ok('masks: all doors open, 150 people put them on', r[1] === 150 && r[0] < 150 && r[2] > 0, r);
  r = await st(`T.set({ smoke: 0.6, smokeSource: 'lav-rear' }); T.run(25); const x = said('fire in the lavatory'); T.set({ smoke: 0, smokeSource: null }); T.run(30); return x;`);
  ok('smoke in the lavatory: the crew tell the captain', r);
  r = await st(`T.set({ phase: 'landing', brace: true }); T.run(8); const b = C.status.braced, h = said('Heads down'); T.set({ brace: false }); return [b, h];`);
  ok('brace: 150 heads down, crew shout', r[0] === 150 && r[1], r);
  // ---- evacuation on land, fire on the left
  r = await st(`T.set({ brace: false, stopped: true, enginesRunning: false, light: 'emergency', evac: true, fire: { left: true, right: false, front: false, rear: false } }); let vest = 0, pax = 0, leftSlide = 0; for (let i = 0; i < 400 && !C.status.evacDone; i++) { T.run(0.5); if (!pax && L.pax.every((a) => a.out)) pax = C.status.evacSeconds; vest = Math.max(vest, L.pax.filter((a) => a.p.inside && a.p.vest).length); leftSlide = Math.max(leftSlide, C.status.slides['1L'] || 0, C.status.slides['2L'] || 0); } const E = Object.values(C.evac.ex); return { st: C.status, left: E.filter((e) => e.s < 0).map((e) => e.n), right: E.filter((e) => e.s > 0).map((e) => e.n), vest, pax, leftSlide };`);
  ok('land evacuation: all 156 are out', r.st.evacDone && r.st.out === 156 && r.st.total === 156, [r.st.out, r.st.total]);
  ok('land evacuation: nobody uses an exit on the fire side', r.left.every((n) => n === 0) && r.leftSlide === 0 && r.right.every((n) => n > 0), [r.left, r.right]);
  ok('land evacuation: time is plausible (60 to 150 s)', r.st.evacSeconds > 60 && r.st.evacSeconds < 150, [r.pax, r.st.evacSeconds]); ok('no life vest on land', r.vest === 0);
  await lab('a320');
  r = await st(`T.set({ phase: 'landing', brace: true }); T.run(8); T.set({ brace: false, stopped: true, enginesRunning: false, light: 'emergency', evac: true, fire: { left: true, right: true, front: false, rear: false } }); for (let i = 0; i < 500 && !C.status.evacDone; i++) T.run(0.5); return [C.status.out, C.status.evacSeconds, Object.values(C.evac.ex).filter((e) => e.n).map((e) => e.id)];`);
  ok('both wings burn: all out by the two front doors', r[0] === 156 && r[2].join() === '1L,1R' && r[1] < 200, r);
  // ---- ditching
  await lab('a320');
  r = await st(`T.set({ phase: 'landing', vests: true }); T.run(20); const on = L.pax.filter((a) => a.p.vest).length; let blown = L.pax.filter((a) => a.p.vest === 2).length; T.set({ brace: true }); T.run(5); T.water(); T.set({ brace: false, stopped: true, enginesRunning: false, onWater: true, light: 'emergency', evac: true }); for (let i = 0; i < 500 && !C.status.evacDone; i++) { T.run(0.5); blown = Math.max(blown, L.pax.filter((a) => a.p.inside && a.p.vest === 2).length); } return { st: C.status, on, blown, rear: [C.evac.ex['2L'].n, C.evac.ex['2R'].n, C.evac.ex['2L'].open, C.evac.ex['2R'].open], raft: [C.evac.ex['1L'].raft, C.evac.ex['1R'].raft] };`);
  ok('ditching: vests on, nobody inflates one inside', r.on === 150 && r.blown === 0, [r.on, r.blown]);
  ok('ditching: all 156 are out, rear doors stay closed', r.st.out === 156 && r.rear.every((n) => n === 0), [r.st.out, r.st.evacSeconds, r.rear, r.raft]);
  }
  // ---- the cabin and the report tell the same: nobody who died is outside, at every moment
  const truth = (set, change) => st(`const all = [...L.pax, ...L.crew], seen = () => all.filter((a) => !a.p.hidden && !a.p.inside && !(a.pilot && !a.out)).length, r = { over: 0, differ: 0, lostOut: 0, closed: null, smoke: 0 }; ${set}; for (let i = 0; i < 3000 && !(i > 20 && C.status.evacDone); i++) { ${change}; T.step(0.1); r.over = Math.max(r.over, C.status.out - S.alive); if (seen() !== C.status.out) r.differ++; r.lostOut = Math.max(r.lostOut, all.filter((a) => a.lost && (a.out || !a.p.hidden)).length); if (C.status.closed && r.closed === null) { r.closed = +C.evac.t?.toFixed(1) || 0; C.setVisible(true); r.shown = C.uni.uNear.value; } r.smoke = Math.max(r.smoke, C.uni.uSmoke.value.x); } T.run(60); const l = all.filter((a) => a.lost); return { ...r, out: C.status.out, total: C.status.total, alive: S.alive, done: C.status.evacDone, t: C.status.evacSeconds, lost: l.length, z: l.map((a) => +a.p.pos.z.toFixed(1)).sort((a, b) => a - b), hurt: all.filter((a) => a.hurt).length, help: all.filter((a) => a.helps).length, end: seen(), reason: C.status.reason };`);
  const same = (name, r, n) => ok(name, r.over <= 0 && r.differ === 0 && r.lostOut === 0 && r.out === n && r.end === n && r.lost === 156 - n && r.total === 156 && r.done && r.closed !== null && r.shown === 0 && r.reason === 'Cabin not reachable', r);
  const landed = `T.set({ phase: 'landing', brace: true }); T.run(8); T.set({ brace: false, stopped: true, enginesRunning: false, light: 'emergency', evac: true })`;
  await lab('a320'); same('8 died in the impact, 6 are badly hurt: 148 come out', r = await truth(`T.set({ alive: 148, serious: 6 }); ${landed}; T.set({ fire: { left: true } })`, ''), 148); ok('badly hurt people have a helper', r.hurt === 6 && r.help === 6, [r.hurt, r.help]);
  await lab('a320'); same('both wings burn, 16 die after 60 s: 140 come out, smoke in the cabin', r = await truth(`T.set({ alive: 156, fuelFire: true }); ${landed}; T.set({ fire: { left: true, right: true } })`, 'if (C.evac.t > 60) S.alive = Math.max(140, S.alive - 1)'), 140); ok('they were the last in the queue to the front doors', r.z[0] > -5 && r.smoke > 0.1, [r.z[0], r.smoke]);
  await lab('a320'); same('the persons of the report: 12 at the rear died in the water', r = await truth(`const souls = Array.from({ length: 156 }, (_, i) => ({ role: i < 2 ? 'pilot' : i < 6 ? 'crew' : 'pax', hurt: i > 143 || i === 5 ? 3 : 0 })); souls[150].hurt = 2; T.set({ souls, alive: 144, phase: 'landing', vests: true }); T.run(15); T.water(); T.set({ stopped: true, enginesRunning: false, onWater: true, light: 'emergency', evac: true })`, ''), 144); ok('they sat in the last rows, one is crew', r.z[0] > 9 && r.hurt === 1, r.z);
  await lab('a320'); r = await truth(`T.set({ alive: 1 }); ${landed}`, ''); ok('one survivor: the captain', r.out === 1 && r.done && r.over <= 0, [r.out, r.t]);
  // ---- no leak
  r = await p.eval(`const T = window.T, { createCabin } = await import('/src/cabin.js'), I = T.renderer.info.memory, out = []; T.cabin.dispose(); T.set({ evac: false, onWater: false, stopped: false }); for (let i = 0; i < 6; i++) { const ac = new T.THREE.Group(); T.scene.add(ac); ac.position.y = 3.45; const c = await createCabin({ scene: T.scene, acGroup: ac, type: 'a320', hooks: { camera: T.camera, ground: () => 0 } }); c.setVisible(true); c.update(0.05, T.state); c.setView(T.camera, 'aisle'); T.renderer.render(T.scene, T.camera); c.setVisible(false); c.dispose(); T.scene.remove(ac); T.renderer.render(T.scene, T.camera); out.push([I.geometries, I.textures, T.renderer.info.programs.length, T.scene.children.length]); } return out;`);
  ok('no leak after 5 more create and dispose cycles', JSON.stringify(r[5]) === JSON.stringify(r[1]), [r[1], r[5]]);
  // ---- Cessna
  await lab('c172');
  r = await st0(p, `const ac = T.ac, x = T.cabin.small.all[1].p; T.inside = false; T.run(0.2); ac.position.x += 60; ac.rotation.x = -0.3; T.cabin.update(0.016, T.state); let d = 99; const m = new T.THREE.Matrix4(), v = new T.THREE.Vector3(), want = ac.localToWorld(x.pos.clone()); T.scene.traverse((o) => { if (o.isInstancedMesh && /^p-out/.test(o.name)) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); o.updateWorldMatrix(true, false); d = Math.min(d, v.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld).distanceTo(want)); } }); ac.position.x -= 60; ac.rotation.x = 0; T.cabin.update(0.016, T.state); return d;`);
  ok('people stay in the seat of an aircraft that moves fast', r < 0.05, r);
  r = await st0(p, `T.set({ pax: 3, phase: 'landing', brace: true, seatBelt: true }); T.run(3); const b = T.cabin.status.braced; T.set({ brace: false, stopped: true, enginesRunning: false, evac: true }); T.run(40); return [b, T.cabin.status];`);
  await lab('c172'); const r2 = await st0(p, `T.set({ pax: 3, alive: 3, phase: 'landing', seatBelt: true }); T.run(1); T.set({ stopped: true, enginesRunning: false, evac: true }); let over = 0; for (let i = 0; i < 400; i++) { T.step(0.1); over = Math.max(over, T.cabin.status.out - 3); } const S = T.cabin.status; return [S.out, S.evacDone, S.closed, over, S.total];`);
  ok('Cessna: one of 4 died, 3 come out', r2[0] === 3 && r2[1] && r2[2] && r2[3] <= 0 && r2[4] === 4, r2);
  ok('Cessna: 4 people brace, get out and stand clear', r[0] === 4 && r[1].evacDone && r[1].out === 4, [r[0], r[1].out, r[1].evacSeconds]);

  // ---- the game: what loads when, the key, the arrows
  await p.goto(URL_); await until('window.__sim'); await p.wait(2500);
  const files = () => p.eval(`return performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((n) => /assets\\/(cabin|people)|src\\/cabin/.test(n))`);
  ok('menu: nothing of the cabin is loaded', (await files()).length === 0, await files());
  await p.eval(`window.__sim.startSession({ mode: 'free', aircraft: 'a320', start: 'air', wx: 'clear', time: 'day' })`);
  ok('flight: the cabin loads', await (async () => { for (let i = 0; i < 240; i++) { if ((await files()).some((f) => f.includes('assets/cabin/cabin.glb'))) return true; await p.wait(250); } return false; })());
  await p.wait(6000);
  await p.key('Digit6'); await until('document.querySelector("#viewName").textContent === "Cabin"', 60); const v = await p.eval('return [window.__sim.cam.view, document.querySelector("#viewName").textContent, window.__sim.S.ac.roll]'); ok('key 6: cabin view', v[0] === 'cabin' && v[1] === 'Cabin', v);
  await p.wait(1500); const a = await p.eval('return window.__sim.cam.place'); await p.key('ArrowRight'); await p.wait(700); const b = await p.eval('return [window.__sim.cam.place, window.__sim.S.ac.ctl.roll]'); await p.key('ArrowRight'); await p.wait(700); const c = await p.eval('return window.__sim.cam.place');
  ok('right arrow: next place, the aircraft does not roll', b[0] && b[0] !== a && c !== b[0] && b[1] === 0, [a, b, c]);
  await p.key('KeyV'); await p.wait(300); ok('key V: goes on to the cockpit', await p.eval('return window.__sim.cam.view === "cockpit"'));
  r = await p.eval(`const o = { drawn: 0, cabin: null }; __sim.scene.traverse((m) => { if (m.name === 'cabin') o.cabin = m.visible; if (m.isInstancedMesh && m.name.startsWith('p-in')) { let v = true; for (let n = m; n; n = n.parent) v &&= n.visible; if (v) o.drawn += m.count; } }); return o`); ok('cockpit view: the hidden cabin is not drawn', r.cabin === false && r.drawn <= 2, r);
  // the real accident: gear collapse, fuel fire, no order from the captain. The cabin and the report are the same event on every second
  await p.eval(`__sim.startSession({ mode: 'free', aircraft: 'a320', wx: 'clear', time: 'day', start: 'final', seed: 7 }); const s = __sim.S, ac = s.ac; __sim.step(1); s.atc.clear.land = true; ac.placeInAir(-900, 0, 60, 90, 135, { flapIndex: 4, gearDown: true }); ac.pos[2] = -(ac.spec.gear.left[2] + 0.3); ac.setEuler(0, 4, 90); ac.vel[2] = 1250 * 0.3048 / 60; ac.ctl.throttle = 0; ac.airTime = 60`); await p.wait(5000);
  r = await p.eval(`const s = __sim.S, n = (f) => s.out.people.filter(f).length; __sim.step(3); __sim.setView('cabin'); await new Promise((r) => setTimeout(r, 1000)); const o = { v0: __sim.cam.view, over: 0, differ: 0 }; for (let i = 0; i < 400 && !s.ended && !s.out.state.evac.done; i++) { __sim.step(1); if (i % 4 === 0) await new Promise((r) => setTimeout(r, 30)); const c = s.cabinStatus; if (c) { o.over = Math.max(o.over, c.out - n((x) => x.hurt < 3)); o.differ = Math.max(o.differ, Math.abs(c.out - n((x) => x.out))); } } await new Promise((r) => setTimeout(r, 600)); return { ...o, v1: __sim.cam.view, out: s.cabinStatus?.out, dead: n((x) => x.hurt === 3), all: s.out.people.length }`);
  ok('real accident: some die, cabin and report agree on every second', r.dead > 0 && r.over <= 0 && r.differ === 0 && r.out + r.dead === r.all, r); ok('real accident: the cabin view closes', r.v0 === 'cabin' && r.v1 !== 'cabin', [r.v0, r.v1]);
  if (p.logs.filter((l) => !l.includes('favicon')).length) ok('console clean', false, p.logs);
  console.log(bad ? `CABIN: ${bad} FAILED` : 'CABIN OK'); if (bad) throw new Error(`${bad} checks failed`);
};
const st0 = (p, js) => p.eval(`const T = window.T; ${js}`);
