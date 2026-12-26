// Check of the flights from airport to airport. npm test runs the quick part (--quick), npm run test:route the full part.
// -v prints a trace of the flights.  DAILY=20 also flies the flights of the day of 20 dates.  ONLY=text flies only the special flights with that text in the name.
import assert from 'node:assert';

const V = process.argv.includes('-v'), QUICK = process.argv.includes('--quick'), ONLY = process.env.ONLY, T0 = performance.now();
const M = (f) => import('../src/' + f);
const nav = await M('nav.js'), T = await M('terrain.js'), W = await M('world-terrain.js'), { SITES } = await M('airports.js'), { ROUTES } = await M('flightplan-data.js');
const { AIRCRAFT, KT, FT, NM, DEG } = await M('aircraft-data.js'), P = await M('physics.js'), { AIRPORT, setAirport, onRunway, surfaceAt, approachGeometry } = await M('airport.js');
const RF = await M('route-flight.js'), fuel = await M('fuelplan.js'), career = await M('career.js'), { RouteATC, atcScript } = await M('route-atc.js'), { RouteRules, minima } = await M('route-rules.js'), { Monitor } = await M('monitor.js'), { Autopilot, levelOffFt } = await M('autopilot.js');
const O = await import('./fixtures/terrain-skyhaven.js');   // the formula before the route world
const F3 = Object.values(SITES).map((s) => s.frame), rnd = ((s) => () => (s = (s * 16807) % 2147483647) / 2147483647)(42);
const ok = (t) => console.log('ok  ' + t);
const home = () => { T.setFrame(null); setAirport(null); };

// ---------------------------------------------------------------- 1 frames
{
  let pe = 0, he = 0, ve = 0;
  for (const f of F3) for (let i = 0; i < 20000; i++) {
    const X = (rnd() - 0.5) * 3e5, Z = (rnd() - 0.5) * 3e5, h = rnd() * 360, g = F3[i % 3];
    const [x, z] = nav.toLocal(f, X, Z), [X2, Z2] = nav.toWorld(f, x, z); pe = Math.max(pe, Math.hypot(X - X2, Z - Z2));
    const a = nav.rebase(f, g, x, 100, z), b = nav.rebase(g, f, ...a); pe = Math.max(pe, Math.hypot(b[0] - x, b[1] - 100, b[2] - z));
    he = Math.max(he, Math.abs(nav.wrap180(nav.hdgToWorld(f, nav.hdgToLocal(f, h)) - h)));
    const v = nav.rebaseVec(f, g, 100, 50), w = nav.rebaseVec(g, f, ...v); ve = Math.max(ve, Math.hypot(w[0] - 100, w[1] - 50));
  }
  assert(pe < 1e-3 && he < 1e-6 && ve < 1e-6); ok(`frames: round trip at 150 km: ${(pe * 1000).toExponential(1)} mm, ${he.toExponential(1)} deg`);
  assert.deepEqual(nav.toLocal(SITES.VSKH.frame, 123.456, -9876.5), [123.456, -9876.5]);
  // a real aircraft: position, heading, track and speed in the world do not change
  const ac = new P.Aircraft('a320'); home(); ac.placeInAir(40000, 50000, 11000, 157, 280); ac.setEuler(12, 4, 157); ac._derive(null);
  const s = { X: nav.toWorld(T.frame, ac.x, ac.z), h: ac.hdg, r: ac.roll, p: ac.pitch, alt: ac.altFt, vs: ac.vel[2] }, tr = nav.hdgToWorld(T.frame, ac.track);
  RF.activate('VSVH', ac); ac._derive(null); const X = nav.toWorld(T.frame, ac.x, ac.z);
  assert(Math.hypot(X[0] - s.X[0], X[1] - s.X[1]) < 1e-3 && Math.abs(nav.wrap180(nav.hdgToWorld(T.frame, ac.hdg) - s.h)) < 1e-6 && Math.abs(ac.roll - s.r) < 1e-6 && Math.abs(ac.pitch - s.p) < 1e-6 && Math.abs(nav.wrap180(nav.hdgToWorld(T.frame, ac.track) - tr)) < 1e-6);
  assert(Math.abs(ac.altFt - s.alt) < 1e-6, 'altitude changed at the swap'); ok('frames: aircraft attitude, track and altitude are the same after a swap'); home();
}
// ---------------------------------------------------------------- 2 terrain
{
  let n = 0; const grid = QUICK ? 400 : 100; home();
  for (let x = -40000; x <= 40000; x += grid) for (let z = -40000; z <= 40000; z += grid) { if (T.terrainHeight(x, z) !== O.terrainHeight(x, z) || T.groundHeight(x, z) !== O.groundHeight(x, z) || T.isWater(x, z) !== O.isWater(x, z)) assert.fail(`terrain changed at ${x},${z}`); n++; }
  for (let i = 0; i < (QUICK ? 40000 : 200000); i++) { const x = (rnd() - 0.5) * 8e4, z = (rnd() - 0.5) * 8e4; assert.strictEqual(T.terrainHeight(x, z), O.terrainHeight(x, z)); n++; }
  ok(`terrain: Skyhaven is bit for bit the same as before at ${n} points inside 40 km`);
  let e = 0;
  for (let i = 0; i < 60000; i++) { const X = -30000 + rnd() * 150000, Z = -20000 + rnd() * 150000, hs = F3.map((f) => { T.setFrame(f); return T.groundHeight(...nav.toLocal(f, X, Z)) + f.msl; }); e = Math.max(e, Math.max(...hs) - Math.min(...hs)); }
  assert(e < 1e-3); ok(`terrain: the same world point has the same height from all three frames (max difference ${e.toExponential(1)} m)`);
  let step = 0, where; for (let i = 0; i < (QUICK ? 60000 : 400000); i++) { const X = -20000 + rnd() * 130000, Z = -15000 + rnd() * 140000, h = Math.abs(W.worldHeight(X, Z) - W.worldHeight(X + 1, Z)); if (h > step) { step = h; where = [X, Z]; } }
  assert(step < 3, `cliff ${step} at ${where}`); ok(`terrain: no cliffs, steepest slope ${(Math.atan(step) / DEG).toFixed(0)} degrees`);
  for (const id of ['VSVH', 'VSMY']) {
    home(); RF.activate(id); const S = SITES[id], pad = S.pad, R = AIRPORT.runway;
    for (let x = pad.x1; x <= pad.x2; x += 20) for (let z = pad.z1; z <= pad.z2; z += 20) assert(Math.abs(T.terrainHeight(x, z)) < 1e-9 && !T.isWater(x, z), id + ' pad is not flat');
    assert(T.frame.id === id && Math.abs(T.MSL_OFFSET / FT - AIRPORT.elevationFt) < 1e-9 && surfaceAt(R.x1 + 50, 0) === 'runway' && surfaceAt(R.x1 + 60, 190) === 'taxiway' && onRunway(R.x2 - 5, 0));
    // approach surface 2 % (ICAO Annex 14) from 60 m before each threshold, 15 % wider on each side, 15 km
    let room = 1e9; for (const [x0, dir] of [[R.x1, -1], [R.x2, 1]]) for (let d = 60; d < 15000; d += 60) for (let k = -1; k <= 1; k += 0.25) room = Math.min(room, (d - 60) * 0.02 + 0.01 - T.groundHeight(x0 + dir * d, k * (150 + 0.15 * d)));
    let gs = 1e9; for (let d = 1000; d < 24000; d += 100) gs = Math.min(gs, (d + 300) * Math.tan(3 * DEG) - T.groundHeight(R.x1 - d, 0));
    assert(gs > 45, `${id} glide path ${gs}`); if (id === 'VSVH') assert(room >= 0, `VSVH approach surface ${room}`);
    ok(`${id}: pad flat, lowest ground clearance of the 3 degree path from 1 km out ${gs.toFixed(0)} m, 2 % surface ${room >= 0 ? 'clear' : room.toFixed(0) + ' m'}`);
  }
  home();
  const ax = W.patchAxis(), pos = new Float32Array(577 * 577 * 3), nrm = new Float32Array(577 * 577 * 3), t0 = performance.now(); let rows = 0, worst = 0, t1 = t0;
  for (const _ of W.patchRows(40000, 56000, ax, pos, nrm)) { rows++; const t = performance.now(); worst = Math.max(worst, t - t1); t1 = t; }
  assert(rows === 577 && Math.abs(ax[0] + 80000) < 1e-6 && Math.abs(ax[576] - 80000) < 1e-6); for (let i = 1; i < 577; i++) assert(ax[i] > ax[i - 1]);
  assert(Math.abs(pos[(288 * 577 + 288) * 3 + 1] - W.worldHeight(40000, 56000)) < 1e-3);
  ok(`terrain patch: 577 x 577 points to 80 km, ${(t1 - t0).toFixed(0)} ms in all, one row ${((t1 - t0) / 577).toFixed(2)} ms on average (worst ${worst.toFixed(1)} ms), rim cell ${(ax[576] - ax[575]).toFixed(0)} m`);
}
// ---------------------------------------------------------------- 3 routes, safe altitudes, descent
for (const [id, R] of Object.entries(ROUTES)) {
  const p = new nav.FlightPlan(R), sp = nav.descentProfile(p, R.cruiseFt, { fast: R.cruiseKt, slow: R.vfr ? 90 : 210 });
  if (V) console.log(id, p.legs.map((l) => `${l.to.id} ${l.crs.toFixed(0)}/${(l.m / NM).toFixed(1)}`).join(' '), 'tod', sp.tod.toFixed(1), JSON.stringify(sp.points.map((q) => q.map(Math.round))));
  for (const L of p.legs) {
    if (L.to.msa === undefined || L.to.rwy || R.vfr && ['XWIND', 'DWIND', 'BASE', 'FINAL'].includes(L.to.id)) continue;
    let top = 0; const w = R.vfr ? 2 : 5, n = L.m / 200;   // 5 nm each side; visual flight 2 nm, and in the circuit the 500 ft rule
    for (let i = 0; i <= n; i++) for (let k = -w * NM; k <= w * NM; k += 200) { const a = L.crs * DEG; top = Math.max(top, W.worldHeight(L.from.X + (L.to.X - L.from.X) * i / n + k * Math.cos(a), L.from.Z + (L.to.Z - L.from.Z) * i / n + k * Math.sin(a))); }
    const ft = (top + 4) / FT, need = ft + (ft > 3000 ? 2000 : 1000); L.top = ft;
    if (V) console.log('   ', L.to.id, 'ground', Math.round(ft), 'need', Math.round(need), 'msa', L.to.msa);
    assert(L.to.msa >= (L.to.id === 'JOIN' ? ft + 500 : need) - 1, `${id} ${L.to.id}: safe altitude ${L.to.msa}, necessary ${Math.round(need)}`);
  }
  // the descent path stays above the safe altitude of each leg
  if (!R.vfr) for (const L of p.legs) if (!L.to.rwy) for (let k = 0; k <= 1; k += 0.05) { const nm = (L.after + L.m * k) / NM; if (nm < sp.tod) assert(sp.alt(nm) >= L.to.msa - 1, `${id} path ${sp.alt(nm).toFixed(0)} below ${L.to.msa} on leg to ${L.to.id}`); }
  const drop = R.cruiseFt - sp.first[1], rule = drop / 318; assert(sp.tod - sp.first[0] >= rule - 0.1 && sp.tod - sp.first[0] < rule + 9, 'top of descent');
  assert(Math.abs(sp.alt(0) - p.pts.at(-1).elevFt - 50) < 1);
  ok(`${id}: ${p.totalNm.toFixed(1)} nm, cruise ${R.cruiseFt} ft, top of descent ${sp.tod.toFixed(1)} nm before the threshold (3 x height rule: ${(rule + sp.first[0]).toFixed(1)})`);
}
{ // guidance geometry
  const p = new nav.FlightPlan(ROUTES['VSKH-VSVH']), a = p.where(6000, 500, 100); assert(Math.abs(a.xtk - 500) < 1e-6 && a.id === 'KOVAN' && Math.abs(a.dtk - 90) < 1e-9);   // south of an eastbound leg = right
  const h = nav.steer(p, 6000, 500, 100, 90, 90); assert(h < 90 && h > 45); assert(nav.steer(p, 6000, -500, 100, 90, 90) > 90);
  p.directTo(3, 6000, 500); assert(p.next.id === 'TORVA' && Math.abs(p.where(6000, 500).xtk) < 1e-6); ok('guidance: cross-track sign, intercept heading, direct-to');
  const d = 120000, R = 6371000, arc = d, chord = 2 * R * Math.sin(d / 2 / R); assert(arc - chord < 2); ok(`flat Earth: 120 km is ${(arc - chord).toFixed(2)} m different on the round Earth`);
  assert(Math.abs(nav.indicatedFt(1210, 1013, 993) - 1210 - 546) < 1); ok('altimeter: 20 hPa wrong = 546 ft wrong');
}
for (const id in ROUTES) { // go-around over the runway: a new plan back to the same approach, over ground that is low enough
  const R = ROUTES[id]; home(); const F = new RF.RouteFlight(id); RF.activate(R.to); const ac = new P.Aircraft(R.type); ac.placeInAir(-800, 0, AIRPORT.elevationFt + 500, 90, 140); const total = F.plan.totalNm; F.missed(ac);
  assert(F.dest === R.to && F.plan.pts[0].id === 'PPOS' && F.plan.pts.at(-1).rwy && F.plan.totalNm < total + 12 && F.path.first[1] === R.points.find((p) => p.alt?.at).alt.at); assert(Math.abs(F.data(ac).xtk) < 1e-6);
  if (!R.vfr) for (const L of F.plan.legs.slice(0, 4)) { let top = 0; for (let i = 0; i <= 200; i++) for (let k = -9260; k <= 9260; k += 463) { const a = L.crs * DEG; top = Math.max(top, W.worldHeight(L.from.X + (L.to.X - L.from.X) * i / 200 + k * Math.cos(a), L.from.Z + (L.to.Z - L.from.Z) * i / 200 + k * Math.sin(a))); } assert(L.to.msa >= (top + 4) / FT + 1000 - 1, `${id} missed approach ${(top + 4) / FT}`); }
  home();
}
ok('go-around: a plan back to the approach at all four arrivals, safe altitudes checked');
// ---------------------------------------------------------------- 4 time acceleration
{
  const g = { apOn: true, nav: true, vert: 'ALT', altErr: 5, vs: 0, roll: 0, warn: false, turbulence: 0, atcBusy: false, todNm: 30, nextTurnS: 300, gs: 170 };
  assert.equal(nav.accelLimit(g).max, 8);
  for (const [k, v] of Object.entries({ apOn: false, nav: false, vert: 'VS', altErr: 300, vs: 600, roll: 15, warn: true, turbulence: 0.5, atcBusy: true, todNm: 10, nextTurnS: 10, ok: false })) { const r = nav.accelLimit({ ...g, [k]: v }); assert(r.max === 1 && r.why, k); }
  assert(nav.accelLimit({ ...g, nextTurnS: 45 }).max === 4 && nav.accelLimit({ ...g, nextTurnS: 35 }).max === 2); ok('time acceleration: 8x only in stable cruise, 1x for each of 12 blocking conditions');
  const run = (dt) => { const ac = new P.Aircraft('a320'), wx = new P.Weather({ windKt: 15, turbulence: 0.2 }); ac.placeInAir(0, 60000, 11000, 90, 280); const ap = new Autopilot(ac); ap.engage(); ap.altSel = 11000; ap.spdSel = 280; ap.athr = true; let lo = 1e9, hi = 0; for (let t = 0; t < 120; t += dt) { ap.update(dt); ac.step(dt, wx); if (t > 20) { lo = Math.min(lo, ac.altFt); hi = Math.max(hi, ac.altFt); } } return { ac, lo, hi }; };
  const a = run(1 / 60), b = run(1 / 97); assert(a.hi - a.lo < 60 && Math.abs(a.ac.x - b.ac.x) < 30 && Math.abs(a.ac.fuelKg - b.ac.fuelKg) < 1);
  ok(`time acceleration: 1/60 s and 1/97 s steps agree after 2 min: ${Math.abs(a.ac.x - b.ac.x).toFixed(1)} m, ${Math.abs(a.ac.fuelKg - b.ac.fuelKg).toFixed(2)} kg`);
}
// ---------------------------------------------------------------- 5 fuel, landing grade, ranks, flight of the day
{
  for (const id in ROUTES) { const p = fuel.fuelPlan(id), S = AIRCRAFT[ROUTES[id].type]; assert(p.total < S.fuelStartKg && p.total < S.fuelCapKg); ok(`fuel ${id}: ${Object.entries(p).map(([k, v]) => k + ' ' + (S.id === 'c172' ? v.toFixed(1) : Math.round(v))).join(', ')} kg (tanks at the start: ${S.fuelStartKg})`); }
  const p = fuel.fuelPlan('VSKH-VSVH'), st = (kg, nm) => fuel.fuelState('a320', kg, nm, p).state;
  assert.deepEqual([st(5150, 45), st(2500, 45), st(1500, 45), st(1200, 45), st(300, 45)], ['ok', 'noAlternate', 'minimum', 'mayday', 'empty']); ok('fuel: ok > no alternate > minimum fuel > mayday > empty');
  assert(fuel.punctual('VSKH-VSVH', 49).onTime && !fuel.punctual('VSKH-VSVH', 51).onTime && fuel.punctual('VSKH-VSVH', 51).late === 16);
  const g = (o, t = 'a320', len = 3000) => career.landingGrade({ fpm: 170, dev: 0.6, fromThr: 540, kt: 126, roll: 0.4, onRw: true, ...o }, AIRCRAFT[t], len);
  assert.equal(g({}).letter, 'A+'); assert(g({ fpm: 420 }).score < 70 && g({ fpm: 600 }).score === 40 && g({ dev: 8 }).score === 82 && g({ fromThr: 1200 }).score === 80 && g({ kt: 160 }).score === 80 && g({ bounces: 1 }).score === 85 && g({ onRw: false }).score === 0);
  assert(g({ fromThr: 540, fpm: 80, kt: 57 }, 'c172', 850).score < g({ fromThr: 210, fpm: 80, kt: 57 }, 'c172', 850).score);
  let last = 101; for (let f = 100; f <= 700; f += 20) { const s = g({ fpm: f }).score; assert(s <= last); last = s; } ok('landing grade: 170 fpm A+, 420 fpm ' + g({ fpm: 420 }).letter + ', 600 fpm ' + g({ fpm: 600 }).letter + ', harder is never better');
  const D = (a320, passengersSafe, mean, x2, state = 'valid') => ({ hours: { a320 }, safety: { passengersSafe, licence: { a320: { state } } }, career: { landings: 10, gradeSum: mean * 10 }, exams: x2 ? { x2: { pass: true } } : {} });
  assert.equal(career.careerRank({}).name, 'Cadet'); assert.equal(career.careerRank(D(4, 1000, 60)).name, 'First Officer'); assert.equal(career.careerRank(D(30, 7000, 80)).name, 'Senior First Officer'); assert.equal(career.careerRank(D(30, 7000, 80, true)).name, 'Captain'); assert.equal(career.careerRank(D(200, 99999, 95, true)).next, null);
  assert(career.careerRank(D(30, 7000, 80, true, 'suspended')).grounded && career.careerRank(D(30, 7000, 40, true)).name === 'Cadet'); ok('ranks: hours, passengers, landing grade and checkride are all necessary');
  const d = {}; career.bookRoute(d, { routeId: 'VSKH-VSVH', landing: g({}), onTime: true }); career.bookRoute(d, { routeId: 'VSKH-VSVH', landing: null, diverted: true }); assert(d.career.flights === 2 && d.career.landings === 1 && d.career.diverts === 1 && d.career.routes['VSKH-VSVH'] === 2);
  assert.equal(career.flightScore({ exam: 100, landing: g({}), comfort: 100, onTime: true }), 100); assert.equal(career.flightScore({ exam: 100, comfort: 100, onTime: true, accident: true }), 0);
  const day = (i) => new Date(Date.UTC(2027, 0, 1 + i)), A = (o) => JSON.stringify(o); let same = 0, jets = 0, fails = 0; const seen = new Set();
  for (let i = 0; i < 365; i++) { const a = career.dailyFlight(day(i)), b = career.dailyFlight(day(i).toISOString().slice(0, 10)), n = career.dailyFlight(day(i + 1)); assert.equal(A(a), A(b)); const { date: _1, ...x } = a, { date: _2, ...y } = n; if (A(x) === A(y)) same++; seen.add(A(x)); jets += a.type === 'a320'; fails += !!a.fail;
    const R = ROUTES[a.routeId], hdg = SITES[R.to].frame.off + 90, ang = (a.arr.windDir - hdg) * DEG, xw = Math.abs((a.arr.windKt + a.arr.gustKt) * Math.sin(ang)); assert(xw <= AIRCRAFT[a.type].limits.maxXwind && Math.cos(ang) > 0.1, `day ${i} wind`); assert(minima(R, a.arr).ok, `day ${i} weather below minimum`); if (a.fail) assert(a.fail.kind in new P.Aircraft(a.type).fail); }
  assert(same === 0 && seen.size === 365); ok(`flight of the day: 365 dates, all different, same date = same flight (${jets} A320, ${365 - jets} Cessna, ${fails} with a failure), always legal`);
  const s = {}; assert(career.canFlyDaily(s, day(0))); career.startDaily(s, day(0)); assert(!career.canFlyDaily(s, day(0)) && career.canFlyDaily(s, day(1))); career.endDaily(s, '2027-01-01', 88, 'A'); assert(s.career.daily['2027-01-01'].score === 88); ok('flight of the day: one attempt');
}
// ---------------------------------------------------------------- 6 radio
{
  let max = 0, worst = '', n = 0; const q = { alt: 11000, distToDest: 8 };
  for (const R of Object.values(ROUTES)) for (const gustKt of [0, 9]) for (const x of atcScript(R, () => ({ windDir: 90, windKt: 12, gustKt, qnh: 1013 }))) for (const t of [x.hand, x.call, x.reply(), x.read]) { if (!t) continue; const s = typeof t === 'function' ? t(q) : t, w = s.trim().split(/\s+/).length; n++; assert(!/undefined|NaN/.test(s), s); if (w > max) { max = w; worst = s; } }
  if (V) for (const [id, R] of Object.entries(ROUTES)) { console.log(id); for (const x of atcScript(R, () => ({ windDir: 90, windKt: 12, gustKt: 0, qnh: 1013 }))) console.log(`  ${x.id}: ${x.hand ? '[' + x.hand + '] ' : ''}${typeof x.call === 'function' ? x.call(q) : x.call} / ${x.reply()} / ${x.read}`); }
  assert(max <= 12, `${max} words: ${worst}`); ok(`radio: ${n} phrases, longest ${max} words`);
}
// ---------------------------------------------------------------- 7 flights: the pilot flies, the examiner, the radio and the route rules look at it
/** o: { fuel, dep, arr (weather), fail, on(q) every step, player (a person flies the go-around with the autopilot in NAV) }. */
function fly(id, o = {}) {
  home(); const s = { t: 0, dt: 1 / 60, mode: 'free', flags: {}, traffic: [], radio: (t, k) => { talk.push([k, t]); if (s.atc) s.atc.last = { text: t }; }, toast() {}, banner() {}, crew() {}, gpws() {}, wxNight: false }, talk = [];
  const flight = new RF.RouteFlight(id, { onSwap: () => {}, fail: o.fail }); flight.begin(); const R0 = flight.route, ac = new P.Aircraft(R0.type), st = AIRPORT.stands[R0.type === 'c172' ? 'G1' : 'R1'];
  ac.placeOnGround(st.x, st.z, st.hdg); ac.coldAndDark(); ac.fuelKg = o.fuel ?? fuel.fuelPlan(id).total;   // the legal minimum, not a full tank
  const wx = new RF.RouteWeather(R0.from, R0.to, { windDir: R0.from === 'VSKH' ? 90 : 60, windKt: 6, ...o.dep }, { windDir: 80, windKt: 10, ...o.arr }), ai = new RF.RoutePilot(ac, wx, flight, { s });
  Object.assign(s, { ac, wx, flight }); s.mon = new Monitor(s); s.atc = new RouteATC(s); const rules = new RouteRules(s), r = { id, minRoom: 1e9, jump: 0, dv: 0, minGa: 1e9, xtkGa: 0, downs: [] };
  let touch = null, wait = 0, hands = null;
  for (; !ai.done && !ac.crashed && s.t < 9000; s.t += s.dt) {
    if (o.player && !hands && ai.phase === 'final' && ac.ra < 300 && !flight.goArounds) hands = person(s, ai);
    if (hands) { if (hands(s.dt)) { hands = null; } } else ai.update(s.dt);
    ac.step(s.dt, wx); const n0 = flight.swaps.length;
    if (!o.quick) { // the world picture before and after a swap: position, speed, wind
      const f = T.frame, [X, Z] = nav.toWorld(f, ac.x, ac.z), wnd = wx.follow(X, Z) || wx.windAt(ac.x, ac.y, ac.z, ac.t, [0, 0, 0]), v = nav.rebaseVec(f, SITES.VSKH.frame, wnd[1], -wnd[0]), y = ac.y + f.dy; flight.update(ac, wx);
      if (flight.swaps.length > n0) { const g = T.frame, [X2, Z2] = nav.toWorld(g, ac.x, ac.z), w2 = wx.windAt(ac.x, ac.y, ac.z, ac.t, [0, 0, 0]), v2 = nav.rebaseVec(g, SITES.VSKH.frame, w2[1], -w2[0]); r.jump = Math.max(r.jump, Math.hypot(X2 - X, Z2 - Z, ac.y + g.dy - y)); r.dv = Math.max(r.dv, Math.hypot(v2[0] - v[0], v2[1] - v[1])); }
    } else flight.update(ac, wx);
    o.on?.({ s, ac, ai, wx, flight, r });
    if (flight.diverted && r.fuelAtDivert === undefined) { r.fuelAtDivert = ac.fuelKg; r.divertT = s.t; }
    if (!ac.onGround && ac.airTime > 5) s.flags.flew = true;
    if (touch === null && !ac.onGround && r.t0 === undefined && ac.airTime > 0.5) { r.t0 = s.t; r.f0 = ac.fuelKg; }
    for (const e of ac.events.splice(0)) { if (e.type === 'touchdown') { if (!touch) { touch = e; r.t1 = s.t; r.f1 = ac.fuelKg; } rules.touchdown(e); s.flags.landed = true; } if (e.type === 'damage') r.downs.push(e.text); s.mon.onEvent(e); }
    s.flags.vacated = s.flags.landed && ac.onGround && Math.abs(ac.z) > 72;
    s.mon.update(); s.atc.update(s.dt); rules.update(); ai.narration.splice(0).forEach((n) => { if (V) talk.push(['bot ' + n.kind, n.text]); });
    wait += s.dt; if (wait > 2) { wait = 0; const p = s.atc.prompt(); if (p && !p.startsWith('Wait') && !(o.deaf && flight.goArounds)) s.atc.request(); }
    // ground clearance away from the airports, and in the missed approach
    const d = flight.plan.where(flight.X, flight.Z);
    if (!ac.onGround && ac.airTime > 90 && !flight.goArounds && d.toGoNm > (ac.type === 'c172' ? 10 : 14) && (ac.type === 'c172' || flight.plan.i > 2)) r.minRoom = Math.min(r.minRoom, ac.ra);
    if (flight.goArounds && !flight.diverted && !ac.onGround && d.toGoNm > (ac.type === 'c172' ? 4 : 14)) { if (flight.plan.i > 1) r.minGa = Math.min(r.minGa, ac.ra); r.xtkGa = Math.max(r.xtkGa, Math.min(Math.abs(d.xtkNm), flight.plan.i > 1 ? 99 : 0)); }
    if (V && Math.floor(s.t / 60) !== Math.floor((s.t - s.dt) / 60)) console.log(`   ${s.t.toFixed(0)} ${ai.phase} ${T.frame.id} x ${ac.x.toFixed(0)} z ${ac.z.toFixed(0)} alt ${ac.altFt.toFixed(0)}/${ac.altInd.toFixed(0)} vs ${ac.vs.toFixed(0)} ias ${ac.ias.toFixed(0)}/${ac.iasInd.toFixed(0)} hdg ${ac.hdg.toFixed(0)} fl ${ac.surf.flapPos.toFixed(1)} fuel ${ac.fuelKg.toFixed(0)} next ${flight.plan.next.id} atc ${s.atc.step?.id} ${s.atc.mode}`);
  }
  if (V) { for (const [k, t] of talk) console.log('     ' + k + ': ' + t); for (const i of s.mon.items) console.log('     item', i.key, i.pts, i.text); console.log('     comfort', JSON.stringify(rules.bad), 'damage', r.downs.join(' ')); }
  assert(!ac.crashed, `${id} crashed: ${ac.crashReason} (${ai.phase})`); assert(ai.done, `${id} did not finish: ${ai.phase}`); assert(touch, 'no touchdown');
  s.t += 0; const end = rules.close();
  return Object.assign(r, { s, ac, ai, rules, touch, end, grade: end.landing, air: (r.t1 - r.t0) / 60, trip: r.f0 - r.f1, at: T.frame.id, items: s.mon.items, swaps: flight.swaps, talk, stand: Math.hypot(ac.x - ai.stand.x, ac.z - ai.stand.z), steps: s.atc.i, of: s.atc.steps.length });
}
/** A person who goes around by hand, tells the tower with Enter, and then lets the autopilot fly the magenta line (NAV) back to the approach. The bot only makes the last landing. */
function person(s, ai) {
  const ac = s.ac, F = s.flight, jet = ac.type === 'a320', ap = new Autopilot(ac), c = ac.ctl; let pitch = ac.pitch, t = 0, abeam = false; ap.nav = () => F.heading(ac); ai.ap.disengage();
  return (dt) => {
    t += dt;
    if (!ap.on) {
      c.throttle = Math.min(1, c.throttle + 0.35 * dt); pitch = Math.min(jet ? 12.5 : 7, pitch + 2 * dt); ac.external = true; ac.flyAttitude(pitch, 0, dt);
      if (t > 2) c.flapIndex = Math.min(c.flapIndex, jet ? 3 : 2); if (jet && ac.vs > 300) c.gearDown = false;
      if (ac.ra > 500 && F.goArounds) { ap.engage(); ap.lat = 'NAV'; ap.vert = 'SPD'; ap.spdSel = jet ? 155 : 74; }
      return false;
    }
    const v = ap.kt; if (jet ? c.flapIndex > 1 && v > 155 : c.flapIndex > 0 && ac.ra > 600 && !abeam) c.flapIndex = jet ? 1 : 0; else if (jet && c.flapIndex === 1 && v > 185 && !F.plan.last) c.flapIndex = 0;
    if (ap.vert === 'SPD') { if (jet && ac.ra > 1500) { ap.spdSel = 210; c.throttle = Math.min(c.throttle, 0.85); } if (ac.altInd > F.route.cruiseFt - levelOffFt(ac.vs)) { ap.vert = 'ALT'; ap.altSel = F.route.cruiseFt; ap.athr = true; ap.spdSel = F.route.cruiseKt; } }
    if (!jet && F.plan.next.id === 'BASE' && ac.x < -1500 && !abeam) { abeam = true; ap.altSel = 600 + AIRPORT.elevationFt; ap.vsDn = 350; ap.spdSel = 80; c.flapIndex = 1; }   // abeam the threshold, as in the lesson
    if (!F.plan.last) return ap.update(dt), false;
    ai.ap = ap; ai.called = {}; ap.armApproach('09');   // on final: hand over
    if (jet) { ap.spdSel = 180; c.flapIndex = 2; ai.slow = 180; ai.nav = true; ai.called = { slow: true, f1: true, f2: true, arm: true }; ai.phase = 'descent'; } else { c.flapIndex = 2; ap.spdSel = 72; ai.phase = 'base'; }
    return true;
  };
}
const line = (r) => `${r.id}: ${r.air.toFixed(1)} min in the air, ${r.end.blockMin.toFixed(1)} min gate to gate, trip fuel ${r.trip.toFixed(r.trip < 50 ? 1 : 0)} kg, touchdown ${Math.round(r.touch.fpm)} fpm, ${(r.touch.x - AIRPORT.runway.x1).toFixed(0)} m after the threshold, ${Math.abs(r.touch.z).toFixed(1)} m off the centreline, ${r.touch.kt.toFixed(0)} kt, grade ${r.grade?.letter} (${r.grade?.score}), comfort ${r.end.comfort}, score ${r.end.score}, deductions ${r.items.map((i) => i.key + ' ' + i.pts).join(', ') || 'none'}`;
if (!ONLY) for (const id of QUICK ? ['VSKH-VSVH', 'VSKH-VSMY'] : Object.keys(ROUTES)) {
  const r = fly(id), m = fuel.MEASURED[id], R = ROUTES[id]; console.log('    ' + line(r));
  assert.equal(r.at, R.to); assert(onRunway(r.touch.x, r.touch.z) && r.stand < 12 && r.touch.x - AIRPORT.runway.x1 < Math.min(900, AIRPORT.runway.length / 3) + 5);
  assert(Math.abs(r.trip - m.trip) < m.trip * 0.06, `trip fuel ${r.trip} is not the table value ${m.trip}`); assert(Math.abs(r.end.blockMin - m.block) < 1.6, `block ${r.end.blockMin}, table ${m.block}`);
  assert(r.swaps.length === 1 && r.jump < 1e-3 && r.dv < 1e-9, `swap ${r.swaps.length} ${r.jump} ${r.dv}`); assert(r.steps === r.of, `radio stopped at step ${r.steps} of ${r.of}`);
  assert(r.end.arrived && r.end.onTime && r.grade.score >= 85 && r.end.comfort >= 85 && r.end.score >= 90 && !r.items.length && r.minRoom > (R.vfr ? 150 : 1000), `room ${r.minRoom}`);
  ok(`${id}: gate to gate, 1 swap at ${Math.round(r.swaps[0].altFt)} ft (jump ${(r.jump * 1000).toExponential(0)} mm, wind ${r.dv.toExponential(0)} m/s), all ${r.of} radio steps, lowest ground clearance en route ${Math.round(r.minRoom)} ft`);
}
if (process.env.DAILY) for (let i = +(process.env.FROM || 0), end = i + +process.env.DAILY; i < end; i++) {   // slow, not part of the normal check: the pilot flies the flights of the day of 2027
  const d = career.dailyFlight(new Date(Date.UTC(2027, 0, 1 + i))); let r; if (process.env.FAIL && !d.fail) continue; try { r = fly(d.routeId, { ...d, quick: true }); } catch (e) { console.log('    FAILED', d.date, e.message, JSON.stringify(d)); continue; }
  console.log(`    ${d.date} wind ${d.arr.windDir}/${d.arr.windKt}+${d.arr.gustKt} turb ${d.arr.turbulence} ${d.fail ? d.fail.kind + ' at ' + d.fail.at + ' ' : ''}${r.ac.damage.tailstrike ? 'TAILSTRIKE ' : ''}${r.downs.join(' ')} ${line(r)}`);
}
// ---------------------------------------------------------------- 8 what goes wrong: go-around, diversion, failures
const low = { visibility: 300, cloudCover: 1, cloudBaseFt: 1300 }, KINDS = { a320: ['pitotBlocked', 'hydraulics', 'flapsJam'], c172: ['alternator', 'pitotBlocked', 'flapsJam'] };   // the failures of dailyFlight
const special = [
  // [name, in the quick part, route, options, check(r)]
  ['weather below minimum before the approach: diversion', 1, 'VSKH-VSVH', { arr: low }, (r) => { const p = fuel.fuelPlan('VSKH-VSVH'); assert(r.at === 'VSKH' && r.end.diverted && !r.end.onTime && !r.end.arrived === false && r.end.goArounds === 0 && r.f1 > p.reserve && r.fuelAtDivert - r.f1 < p.alternate, 'fuel'); return `${(r.fuelAtDivert - r.f1).toFixed(0)} kg used, ${Math.round(r.f1)} kg at touchdown (alternate fuel ${Math.round(p.alternate)}, final reserve ${Math.round(p.reserve)})`; }],
  ['A320 not stable at 1,000 ft: go-around, second approach', 1, 'VSKH-VSVH', { on: ({ ac, ai, flight }) => { if (ai.phase === 'final' && !flight.goArounds && ac.ra < 1900) ai.ap.spdSel = 168; } }, (r) => { assert(r.at === 'VSVH' && r.end.goArounds === 1 && r.end.arrived); }],
  ['A320 runway blocked at 500 ft: go-around, second approach', 0, 'VSVH-VSKH', { fuel: 4800, on: ({ s, ac, flight }) => { s.traffic = !flight.goArounds && ac.x > -9000 && ac.airTime > 600 ? [{ x: -900, z: 0, y: 3 }] : []; } }, (r) => { assert(r.at === 'VSKH' && r.end.goArounds === 1 && r.end.arrived); }],
  ['A320 no runway in sight at 200 ft: go-around, diversion', 0, 'VSKH-VSVH', { on: ({ ac, ai, wx }) => { if (ai.phase === 'final' && ac.ra < 800) Object.assign(wx.arr, low); } }, (r) => { assert(r.at === 'VSKH' && r.end.goArounds === 1 && r.end.diverted && r.f1 > fuel.fuelPlan('VSKH-VSVH').reserve); return `${Math.round(r.f1)} kg at touchdown`; }],
  ['A320 weather below minimum at 1,000 ft: go-around, diversion', 0, 'VSVH-VSKH', { on: ({ ac, ai, wx }) => { if (ai.phase === 'final' && ac.ra < 2000) Object.assign(wx.arr, low); } }, (r) => { assert(r.at === 'VSVH' && r.end.goArounds === 1 && r.end.diverted && r.f1 > fuel.fuelPlan('VSVH-VSKH').reserve); return `${Math.round(r.f1)} kg at touchdown`; }],
  ['A320 two bad approaches: diversion', 0, 'VSKH-VSVH', { fuel: 4600, on: ({ s, ac, flight }) => { s.traffic = !flight.diverted && T.frame.id === 'VSVH' ? [{ x: -900, z: 0, y: 3 }] : []; } }, (r) => { assert(r.at === 'VSKH' && r.end.goArounds === 2 && r.end.diverted && r.f1 > fuel.fuelPlan('VSKH-VSVH').reserve); return `${Math.round(r.f1)} kg at touchdown`; }],
  ['A320 runway blocked, minimum fuel: diversion at once', 0, 'VSKH-VSVH', { on: ({ s, flight }) => { s.traffic = !flight.diverted && T.frame.id === 'VSVH' ? [{ x: -900, z: 0, y: 3 }] : []; } }, (r) => { assert(r.at === 'VSKH' && r.end.goArounds === 1 && r.end.diverted && r.f1 > fuel.fuelPlan('VSKH-VSVH').reserve); return `${Math.round(r.f1)} kg at touchdown`; }],
  ['A320 hydraulics, wet runway: diversion to the dry one', 0, 'VSKH-VSVH', { fail: { kind: 'hydraulics', at: 0.5 }, arr: { rain: 0.5, visibility: 4000 } }, (r) => { assert(r.at === 'VSKH' && r.end.diverted && r.end.goArounds === 0); }],
  ['Cessna runway blocked: go-around, left circuit, landing', 1, 'VSKH-VSMY', { fuel: 40, on: ({ s, ac, flight }) => { s.traffic = !flight.goArounds && T.frame.id === 'VSMY' ? [{ x: -1200, z: 0, y: 1 }] : []; } }, (r) => { assert(r.at === 'VSMY' && r.end.goArounds === 1 && r.end.arrived); }],
  ['Cessna not stable: go-around, left circuit, landing', 0, 'VSMY-VSKH', { on: ({ ac, ai, flight }) => { if (ai.phase === 'final' && !flight.goArounds) ai.ap.spdSel = 88; } }, (r) => { assert(r.at === 'VSKH' && r.end.goArounds === 1 && r.end.arrived); }],
  ['Cessna two bad approaches: diversion', 0, 'VSKH-VSMY', { fuel: 40, on: ({ s, flight }) => { s.traffic = !flight.diverted && T.frame.id === 'VSMY' ? [{ x: -1200, z: 0, y: 1 }] : []; } }, (r) => { assert(r.at === 'VSKH' && r.end.goArounds === 2 && r.end.diverted && r.f1 > fuel.fuelPlan('VSKH-VSMY').reserve); return `${r.f1.toFixed(1)} kg at touchdown`; }],
  ...Object.keys(ROUTES).map((id, i) => [`a person goes around at 300 ft on ${id}: Enter, NAV, second approach`, i === 0, id, { player: true }, (r) => { const R = ROUTES[id]; assert(r.at === R.to && r.end.goArounds === 1 && r.end.arrived && r.s.flags.toldGA && r.xtkGa < 2.1 && r.minGa > (R.vfr ? 400 : 1000), `xtk ${r.xtkGa} room ${r.minGa}`); return `never more than ${r.xtkGa.toFixed(1)} nm from the line (also in the turns), lowest ground clearance after the first turn ${Math.round(r.minGa)} ft`; }]),
  ...Object.entries(ROUTES).flatMap(([id, R], i) => KINDS[R.type].flatMap((kind, k) => (QUICK ? [0.5] : [0.35, 0.75]).map((at) => [`${id}: ${kind} at ${at * 100} % of the way`, i % 2 === 0 && k === (R.vfr ? 0 : 1), id, { fail: { kind, at }, failure: kind }, (r) => { assert(r.at === R.to && r.end.arrived && r.end.failure === kind && r.s.pan); }]))),
];
for (const [name, inQuick, id, o, check] of special) {
  if (ONLY ? !name.includes(ONLY) : QUICK && !inQuick) continue;
  let r; try { r = fly(id, { ...o, quick: true }); } catch (e) { e.message = name + ': ' + e.message; throw e; }
  console.log('    ' + line(r)); const more = check(r) || '';
  assert(onRunway(r.touch.x, r.touch.z) && !r.downs.length && r.touch.fpm < 0.7 * r.ac.spec.limits.hardVS && r.end.comfort >= 75 && !r.items.some((i) => i.critical || i.pts > 6), name + ': quality of the flight');
  ok(name + (more ? ': ' + more : ''));
}
// ---------------------------------------------------------------- 9 altimeter setting, NAV mode, landing data, dead radio, report
{
  home(); const wx = new P.Weather({ windKt: 0 }); wx.qnh = 993; const ac = new P.Aircraft('a320'); ac.placeInAir(0, 60000, 5000, 90, 250); ac.step(1 / 60, wx); assert(Math.abs(ac.altInd - ac.altFt - 546) < 2);
  ac.baro = 993; ac.step(1 / 60, wx); assert(Math.abs(ac.altInd - ac.altFt) < 2);
  const old = new P.Aircraft('a320'); old.placeInAir(0, 60000, 5000, 90, 250); old.step(1 / 60, new P.Weather({ windKt: 0 })); assert(Math.abs(old.altInd - old.altFt) < 1e-6); ok('altimeter: 1013 set at 993 hPa shows 546 ft too much, correct after the setting; a lesson without a pressure is as before');
  const ap = new Autopilot(ac); ap.engage(); ap.altSel = 5000; ap.spdSel = 250; ap.athr = true; ap.vert = 'ALT'; let want = 60; ap.nav = () => want; ap.lat = 'NAV'; for (let i = 0; i < 60 * 60; i++) { ap.update(1 / 60); ac.step(1 / 60, wx); } assert(Math.abs(P.wrap180(ac.hdg - 60)) < 1 && ap.lat === 'NAV' && ap.hdgSel === 60);
  want = null; ap.update(1 / 60); assert(ap.lat === 'HDG'); ok('autopilot: NAV follows the plan, without a plan it goes back to HDG');
  const land = (ts, x, hdg = 90) => { const a = new P.Aircraft('c172'); a.placeOnGround(x, 0, hdg); const s = { t: 0, ac: a, mode: 'free', flags: {}, atc: { clear: { land: true } }, toast() {} }; const m = s.mon = new Monitor(s); for (const t of ts) { s.t = t; m.onEvent({ type: 'touchdown', x, z: 0, fpm: 90, kt: 56, roll: 0, pitch: 4 }); } return m; };
  assert(land([1, 1.1], -1300).landing.bounces === 0 && land([1, 2, 2.1, 3.5], -1300).landing.bounces === 2); assert.equal(land([1], AIRPORT.runway.x2 - 400, 270).landing.fromThr, 400);
  RF.activate('VSMY'); const z = AIRPORT.runway.length / 3; assert(land([1], AIRPORT.runway.x1 + z + 40).items.some((i) => i.key === 'long') && !land([1], AIRPORT.runway.x1 + z - 40).items.some((i) => i.key === 'long')); home(); ok(`landing: bounces, both directions, touchdown zone of the short runway ${Math.round(z)} m`);
  const flight = new RF.RouteFlight('VSVH-VSKH'); const a = new P.Aircraft('a320'), log = [], s = { t: 0, dt: 0.1, ac: a, flight, wx: { report: () => ({ windDir: 90, windKt: 5, gustKt: 0, qnh: 1013 }) }, flags: { flew: true }, mode: 'route', radio: (t) => log.push(t), toast() {}, banner() {} }; s.mon = new Monitor(s); s.atc = new RouteATC(s);
  RF.activate('VSKH', a); a.placeInAir(-5200, 0, 850, 90, 140, { vsFpm: -700 }); flight.locate(a); a.fail.radio = true; a.sys.xpdr = '7600'; s.atc.i = s.atc.steps.findIndex((x) => x.id === 'landing'); assert(!a.radioOK); for (let i = 0; i < 3000; i++) { s.t += 0.1; s.atc.update(0.1); if (i === 100) s.atc.request(); }
  assert(!log.some((t) => /contact |Tower/.test(t)) && s.atc.light && s.atc.clear.land, 'light signals'); ok(`dead radio: nobody calls, the tower shows a ${s.atc.light} light`); home();
}
{ // the accident report knows the route mistakes and carries the route result
  const { createOutcome } = await M('outcome.js'), report = (key) => { const ac = new P.Aircraft('a320'), wx = new P.Weather({}), o = createOutcome({ type: 'a320', mode: 'route', seed: 1 }); ac.placeInAir(0, 60000, 5000, 90, 250); ac.airTime = 60;
    for (let t = 0; t < 3; t += 0.1) o.feed(0.1, { t, ac, events: [], seatBelt: true, cabinSecure: true, evac: { ordered: false, t: null }, cabinStatus: null, wx, items: key ? [{ t: 1, key, pts: 10, text: 'x' }] : [], unstable: null, clear: {}, route: { score: 77 } }); return o.report(); };
  assert(report().class === 'normal' && report().route.score === 77);
  for (const k of ['msa', 'ban', 'reserve', 'wrongAirport', 'wrongRunway']) assert.equal(report(k).class, 'serious incident', k); for (const k of ['levelBust', 'offRoute', 'fuelMayday']) assert.equal(report(k).class, 'incident', k); ok('report: 5 route mistakes are a serious incident, 3 are an incident; report.route is there');
}
// ---------------------------------------------------------------- 10 mistakes have a price
{
  const setup = (id, alt, X, Z, to = 'VSVH') => { home(); const flight = new RF.RouteFlight(id); flight.begin(); const ac = new P.Aircraft(ROUTES[id].type), s = { ac, flight, t: 0, dt: 1, flags: {}, mode: 'free', radio() {}, toast() {}, banner() {}, atc: { clearedFt: null } }; ac.placeInAir(X, Z, alt, 150, 250); s.wx = { report: () => ({ visibility: 30000, cloudCover: 0, cloudBaseFt: 5000 }) }; s.mon = new Monitor(s); flight.locate(ac); const rules = new RouteRules(s); return { s, ac, flight, rules, run(n) { for (let i = 0; i < n; i++) { s.t++; rules.update(); } return s.mon.items.map((i) => i.key); } }; };
  let c = setup('VSKH-VSVH', 11000, 30000, 36000); c.flight.plan.i = 3; assert.deepEqual(c.run(300), []); c.s.atc.clearedFt = 11000; c.run(5); c.ac.placeInAir(30000, 36000, 11500, 150, 250); assert(c.run(10).includes('levelBust'));
  c = setup('VSKH-VSVH', 6000, 30000, 36000); c.flight.plan.i = 3; assert(c.run(10).includes('msa'));
  c = setup('VSKH-VSVH', 11000, 50000, 36000); c.flight.plan.i = 3; assert(c.run(40).includes('offRoute'));
  c = setup('VSKH-VSVH', 11000, 30000, 36000); c.flight.plan.i = 3; c.ac.fuelKg = 1300; assert(c.run(100).includes('fuelMayday')); c.s.mayday = true; c.s.mon.items = []; c.run(100); assert.equal(c.s.mon.items.length, 0);
  c = setup('VSKH-VSVH', 1000, -3000, 0); c.rules.touchdown({ fpm: 200 }); assert(c.s.mon.items.some((i) => i.key === 'wrongAirport' && i.critical));
  c = setup('VSKH-VSVH', 11000, 38000, 60000); RF.activate('VSVH', c.ac); c.ac.placeInAir(-7000, 0, 2000, 90, 140, { vsFpm: -700 }); c.flight.plan.i = 6; c.flight.locate(c.ac); c.s.wx.report = () => ({ visibility: 300, cloudCover: 1, cloudBaseFt: 1300 }); c.run(3); assert(c.s.mon.items.some((i) => i.key === 'ban' && i.critical));
  c.ac.hdg = 270; c.ac.fuelKg = 500; c.rules.touchdown({ fpm: 200 }); assert(['wrongRunway', 'reserve'].every((k) => c.s.mon.items.some((i) => i.key === k)));
  home(); ok('mistakes: level bust, safe altitude, off route, fuel mayday, wrong airport, approach ban, wrong runway, final reserve');
}
console.log(`\nROUTE CHECK OK   ${QUICK ? 'quick part' : 'full part'}, ${((performance.now() - T0) / 1000).toFixed(0)} s`);
