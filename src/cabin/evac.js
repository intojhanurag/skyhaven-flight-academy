// Leaving the aircraft: crew look outside, open the good exits, slides fill, people go out one by one, then the group on the ground (or in rafts and on the wings).
import * as THREE from 'three';
import * as L from './layout.js'; import { rnd } from './shell.js'; import { Slide } from './slide.js'; import { createSkin, BOX } from './skin.js';
const { F, DOORS, HATCH } = L, PI = Math.PI, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), pick = (l, r) => l[Math.floor(r * l.length) % l.length], tmp = V(), m1 = new THREE.Matrix4();
const WING = [[-3.5, -0.24], [-2.15, -0.15], [-1.28, -0.17], [0, -0.28], [1, -0.43], [2.2, -0.62]], GAP = [L.ECO[5 + 1] - 0.40, L.ECO[7] - 0.40];   // height of the wing at x = 2.6 m; free space in front of the exit rows
export class Evac {
  constructor({ acGroup, frame, ground, shell }) { Object.assign(this, { acGroup, frame, ground, shell, ex: {}, on: false, late: 0, secs: 0, out: 0, skin: null, water: false }); }
  usable(e) { const f = this.life.s.fire || {}, src = this.life.s.smokeSource; if (this.life.s.onWater && e.id[0] === '2') return false; if (f.left && f.right) return e.id[0] === '1' && !f.front;   /* both wings burn: only the front doors */ if (f.left && e.s < 0) return false; if (f.right && e.s > 0) return false; if (f.front && e.id[0] === '1') return false; if (f.rear && e.id[0] === '2') return false; if ((src === 'outside-left' && e.s < 0) || (src === 'outside-right' && e.s > 0)) return false; return true; }
  start(life) {
    if (this.on) return; this.on = true; this.life = life; this.t = 0; this.water = !!life.s.onWater; life.evacOn = true; this.skin = createSkin(this.acGroup); this.frame.freeze();
    for (const [id, d] of Object.entries(DOORS)) this.ex[id] = { id, s: d.x, z: d.z, door: true, open: 0, k: 0, next: [0, 0], rate: 1.3, crew: ['1L', '1R', '2L', '2R'].indexOf(id), n: 0, raft: 0 };
    for (const [n, s] of [['L', -1], ['R', 1]]) this.ex['W' + n] = { id: 'W' + n, s, z: (HATCH[0] + HATCH[1]) / 2, door: false, open: 0, k: 0, next: [0, 0], hatchNext: [0, 0], rate: 1.7, n: 0, wing: 0 };
    life.sound('evac-horn', { loop: true }); life.say('captain', this.water ? 'Evacuate! Evacuate! Take your life vests!' : 'Evacuate! Evacuate! Evacuate!'); life.binGoal.fill(0);
    this.assign(life.pax.filter((a) => a.here && !a.gone)); for (const a of life.pax) if (a.here && !a.gone) { a.leaveQ?.(); if (a.hurt) { const h = life.pax.filter((b) => b.here && !b.gone && !b.hurt && !b.helps && b.exit === a.exit && b.p.body.h > 1.6 && Math.abs(b.seat.z - a.seat.z) < 4).sort((b, c) => Math.hypot(b.seat.x - a.seat.x, b.seat.z - a.seat.z) - Math.hypot(c.seat.x - a.seat.x, c.seat.z - a.seat.z))[0]; if (h) h.helps = a; } }
    // a badly hurt person waits until the others are past, then walks slowly with one helper behind
    for (const a of life.pax) if (a.here && !a.gone) life.run(a, this.passenger(a));
    for (const a of life.crew) if (!a.lost) life.run(a, a.pilot ? this.pilot(a) : this.crew(a));
    const lv = Object.values(life.lav); for (const l of lv) { l.goal = 0; l.locked = false; } life.cart.out = false;
  }
  /** Which exit for whom: the cabin is cut in parts, so that all parts are empty at about the same time. */
  assign(list) {
    let good = Object.values(this.ex).filter((e) => this.usable(e)); if (!good.length) good = [this.ex['1L']]; this.good = good; const raftFull = (e) => this.water && e.door;
    const zone = (f) => good.filter(f), Z = [zone((e) => e.id[0] === '1'), zone((e) => !e.door), zone((e) => e.id[0] === '2')].map((l, i) => ({ l, i, rate: !l.length ? 1e9 : Math.max(i === 1 ? 0.42 : 0.62, l.reduce((a, e) => a + (e.door ? 1.55 : 1.25), 0) ** -1), t0: i === 1 ? 5 : 9 })).filter((z) => z.l.length);
    // the person at each wing exit opens it and goes first
    list = list.filter((a) => { const s = a.seat, e = good.find((x) => !x.door && x.s === Math.sign(s?.x)); if (!e || e.go || a.up || !s.last || ![6, 7].some((k) => Math.abs(s.z - L.ECO[k]) < 0.01)) return true; a.exit = e; return false; });
    list.sort((a, b) => a.p.pos.z - b.p.pos.z); let lo = 0, hi = 400; for (let k = 0; k < 40; k++) { const T = (lo + hi) / 2, n = Z.reduce((s, z) => s + Math.max(0, (T - z.t0) / z.rate), 0); if (n > list.length) hi = T; else lo = T; } let k = 0;
    Z.forEach((z, zi) => { let n = zi === Z.length - 1 ? list.length - k : Math.round(Math.max(0, (hi - z.t0) / z.rate)); if (this.water && z.i === 0) n = Math.min(48 * z.l.length, Math.max(n, list.length - 35 * good.filter((e) => !e.door).length)); const part = list.slice(k, k + n); k += n; part.forEach((a, i) => { const own = z.l.find((e) => e.s === Math.sign(a.seat?.x || a.p.pos.x)); a.exit = z.l.length > 1 ? (own && z.i !== 1 ? (i % 2 ? own : z.l[(i >> 1) % 2]) : own || z.l[i % 2]) : z.l[0]; }); });
  }
  move(o, s) { const out = 0.10 + 0.46 * clamp(o / 0.35), fwd = 0.99 * clamp((o - 0.3) / 0.7); return m1.makeTranslation(s * (o > 0 ? Math.min(out, o / 0.35 * 0.56) : 0), 0, -fwd); }
  // ------------------------------------------------------------- crew and pilots
  *crew(a) {
    const { life } = this, e = this.ex[['1L', '1R', '2L', '2R'][a.i]], p = a.p, front = a.i < 2, spot = front ? [e.s * 1.18, -10.98] : [e.s * 1.0, 13.72]; while (!life.s.stopped) { if (a.sits) p.pose('crewBrace', 0.3); yield; }
    p.mask = 0; if (this.water) p.vest = 1; if (a.sits) yield* life.crewUp(a); yield* life.go(a, [[e.s * 0.5, e.z]], 1.6, 'walk', 0); yield* life.face(a, e.s * PI / 2); p.pose('standLook', 0.4); yield* life.wait(1.6 + a.r * 0.8);
    if (life.s.enginesRunning) { life.say('crew', 'The engines are running! Wait!'); p.pose('stopHand', 0.3); let w = 0; while (life.s.enginesRunning && w < 14) { w += yield; this.late = Math.max(this.late, w * 0.012); } }
    const bad = () => !this.usable(e) && !this.good.includes(e);
    if (bad()) { life.say('crew', this.water ? 'Water at this door! Go forward!' : 'Fire outside! This exit is blocked! Go that way!'); yield* life.face(a, -e.s * PI / 2); p.pose('stopHand', 0.3); while (this.left(e) > 12) { yield* life.wait(1.4); p.pose(a.r > 0.5 ? 'stopHand' : 'come', 0.4); yield* life.wait(1.4); p.pose('stopHand', 0.4); } }
    else {
      yield* life.go(a, [[e.s * 1.15, e.z + 0.05]], 1.4, 'walk', 0.1); p.pose('door', 0.4); yield* life.wait(0.7); life.say('crew', 'Open seat belts! Leave everything! Come this way!'); e.t = 0; e.go = true; yield* life.wait(1.6); yield* life.go(a, [spot], 1.2, 'walk', 0.05); yield* life.face(a, front ? 0.35 * e.s : PI + 0.4 * e.s); p.pose('stopHand', 0.3);
      while (e.k < 0.97) yield; e.ready = true; life.say('crew', this.water ? 'Into the raft! Pull your vest outside!' : 'Jump! Slide! Jump! Slide!'); let shout = 5;
      while (this.left(e, true) > 0) { const dt = yield; shout -= dt; if (e.shut) { p.pose('stopHand', 0.3); } else if (shout < 0) { shout = 4 + a.r * 3; p.pose(p.name === 'come' ? 'come2' : 'come', 0.4); if (rnd(this.t) < 0.4) life.say('crew', pick(['Come on! Jump!', 'Faster! Leave the bags!', 'Keep moving!'], rnd(this.t * 3))); } }
      yield* life.go(a, [[0, p.pos.z], [0, front ? -8.6 : 9.6]], 1.7); p.pose('standLook', 0.3); yield* life.wait(1.1);          // is the cabin empty?
    }
    a.exit = this.pickExit(p.pos.z); while (this.paxIn() > 0 && this.paxIn() !== this.stuckPax) yield; yield* this.leave(a);
  }
  *pilot(a) { const { life } = this, p = a.p, cap = p.pos.x < 0; while (!life.s.stopped) yield; yield* life.wait(cap ? 14 : 11); p.hidden = false; p.on = false; p.flags &= ~3; p.inside = true; p.pos.set(0, F, -12.75); p.yaw = 0; a.sits = false; if (this.water) p.vest = 1; p.pose('stand', 0); a.exit = this.pickExit(-12);
    if (cap) { while (this.paxIn() > 20) yield; yield* life.go(a, [[0, -10.3]], 1.4); p.pose('standLook', 0.3); while (this.paxIn() > 0 || life.crew.some((c) => !c.pilot && !c.out && !c.lost)) yield; yield* life.go(a, [[0, 1]], 1.9); p.pose('standLook', 0.3); yield* life.wait(1.2); a.exit = this.pickExit(-12); } else while (this.left(a.exit) > 25) yield; yield* this.leave(a); }
  pickExit(z) { const g = this.good.filter((e) => e.door); return (g.length ? g : this.good).reduce((b, e) => (Math.abs(e.z - z) < Math.abs(b.z - z) ? e : b)); }
  left(e, own) { let n = 0; for (const a of this.life.pax) if (a.here && !a.out && !a.gone && a.exit === e) n++; return own ? n : this.paxIn(); }
  paxIn() { let n = 0; for (const a of this.life.pax) if (a.here && !a.out && !a.gone) n++; return n; }
  // ------------------------------------------------------------- passengers
  *passenger(a) {
    const { life } = this, p = a.p; while (!life.s.stopped) { if (!a.up) p.pose(a.r < 0.5 ? 'brace' : 'braceLow', 0.4); yield; } p.pose(a.up ? 'stand' : 'sitTense', 0.5); p.mask = 0; yield* life.wait(1.2 + a.r * a.r2 * 7);
    if (this.water && !p.vest) { p.pose('vestPull', 0.4); yield* life.wait(2.2 + a.r2 * 2.5); p.vest = 1; }
    const s = a.seat, opener = !a.hurt && !a.exit.door && s.last && !s.biz && Math.sign(s.x) === a.exit.s && (Math.abs(s.z - L.ECO[6]) < 0.01 || Math.abs(s.z - L.ECO[7]) < 0.01);
    if (opener) { const h = Math.abs(s.z - L.ECO[6]) < 0.01 ? 0 : 1, e = a.exit; p.pose('sitLook' + (s.x > 0 ? 'R' : ''), 0.3); yield* life.wait(1.3); while (life.s.enginesRunning && this.t < 18) yield; yield* life.up(a, true); yield* life.face(a, e.s * PI / 2); p.pose('door', 0.3); yield* life.wait(0.9); e.go = true; (e.hatchGo ??= [0, 0])[h] = 1; yield* life.wait(1.4); yield* this.hatch(a, h); return; }
    for (let w = 0; a.hurt && w < 45 && life.pax.some((b) => b.here && !b.out && !b.hurt && !b.helps && b.exit === a.exit);) w += yield; while (a.helps && !a.helps.lost && !a.helps.out && !a.helps.clear) yield;
    if (!a.up) { if (!s.biz || s.col) while (life.pax.some((b) => b !== a && b.here && !b.out && !b.hurt && !b.helps && b.seat.row === s.row && Math.sign(b.seat.x) === Math.sign(s.x) && b.seat.col < s.col && !b.clear)) yield; yield* life.up(a, true); }
    if (a.clear !== true) { yield* life.go(a, [[0, p.pos.z]], 0.9, 'walk', 0.42); a.clear = true; } yield* this.leave(a);
  }
  *leave(a) {
    const { life } = this, p = a.p; for (;;) {                                   // a loop, because an exit can become bad
      const e = a.exit; if (!e.door) { const h = e.next2 = 1 - (e.next2 || 0), gz = GAP[h]; if (Math.abs(p.pos.x) > 0.05) yield* life.go(a, [[0, p.pos.z]], 1.2, 'walk', 0.42); yield* life.go(a, [[0, gz]], 1.55, 'walk', 0.42); if (e.shut) { a.exit = this.pickExit(p.pos.z); continue; } yield* this.hatch(a, h); return; }
      yield* life.go(a, [[0, p.pos.z], [0, e.z + (p.pos.z > e.z ? 0.35 : -0.35)]], 1.65, 'walk', 0.42); if (e.shut) { a.exit = this.pickExit(p.pos.z); if (a.exit !== e) continue; }
      yield* life.go(a, [[e.s * 0.95, e.z]], 1.5, 'walk', 0.40); let lane, wait = 0; while (!(e.ready || e.k > 0.97) || e.shut || this.t < Math.min(e.next[0], e.next[1])) { wait += yield; if (e.shut) break; if (!p.clip) { /* waiting at the sill */ } p.pose('stand', 0.3); if (wait > 60) break; } if (e.shut) { a.exit = this.pickExit(p.pos.z); if (a.exit !== e) continue; }
      lane = e.next[0] <= e.next[1] ? 0 : 1; e.next[lane] = this.t + e.rate * (0.85 + 0.4 * rnd(a.i + 5)); yield* this.slideDown(a, e, lane); return; }
  }
  *hatch(a, h) {
    const { life } = this, p = a.p, e = a.exit, gz = GAP[h], x = [1.30, 2.02, 2.62]; if (this.water) p.vest = 1; while (!((e.hatch?.[h] || 0) > 0.98) || this.t < e.hatchNext[h]) yield; if (Math.abs(p.pos.x) < x[0]) yield* life.go(a, [[e.s * x[0], gz]], 1.1, 'walk', 0.40); while (this.t < e.hatchNext[h]) yield; e.hatchNext[h] = this.t + e.rate * (0.9 + 0.35 * a.r);
    p.pose('duck', 0.35); yield* life.face(a, e.s * PI / 2, 0.2); const z0 = p.pos.z, z1 = HATCH[h]; for (let u = 0; u < 1;) { u = Math.min(1, u + (yield) / 1.15); p.pos.x = e.s * (x[0] + (x[2] - x[0]) * u); p.pos.z = z0 + (z1 - z0) * Math.min(1, u * 2); p.pos.y = u < 0.45 ? F + 0.30 * u / 0.45 : F + 0.30 + (L.table(WING, z1) - F - 0.30) * (u - 0.45) / 0.55; if (u > 0.42 && !a.out) { p.inside = false; p.on = true; this.leftCabin(a); } if (u > 0.75) p.pose('stand', 0.3); }
    if (this.water) { p.vest = 2; const k = e.wing++, xx = 13.2 - Math.floor(k / 2) * 0.60, y = (q) => this.wingY(e.s * q[0], q[1]), at = [xx, 0.10 + (xx - 2.6) * 0.44 + (k % 2) * 0.62], pts = [[2.75, 0.0], [Math.max(3.4, at[0] - 0.5), 0.35 + (at[0] - 3.1) * 0.44], at]; yield* life.go(a, pts.map((q) => [e.s * q[0], q[1], y(q)]), 1.05, 'walk', 0.5); yield* life.face(a, e.s * (0.2 + a.r)); yield* this.settle(a, ['standCold', 'stand', 'standHands', 'standLook', 'standCross']); return; }
    yield* life.go(a, [[e.s * 2.72, 0.2, L.table(WING, 0.2)], [e.s * 2.78, 1.95, L.table(WING, 1.95) + 0.05]], 1.35, 'walk', 0.5); let lane; while (e.k < 0.97 || this.t < Math.min(e.next[0], e.next[1])) yield; lane = e.next[0] <= e.next[1] ? 0 : 1; e.next[lane] = this.t + 1.25 + 0.3 * a.r; yield* this.slideDown(a, e, lane);
  }
  wingY(x, z) { const k = Math.round(x * 4) + '|' + Math.round(z * 4); return ((this.wy ??= {})[k] ??= (() => { this.wm ??= (() => { const l = []; this.acGroup.traverse((m) => m.isMesh && /wing/i.test(m.name + m.material.name) && l.push(m)); return l; })(); const r = new THREE.Raycaster(V(x, 4, z).applyMatrix4(this.acGroup.matrixWorld), V(0, -1, 0).transformDirection(this.acGroup.matrixWorld)), h = r.intersectObjects(this.wm, false)[0]; return h ? this.acGroup.worldToLocal(h.point).y : -0.2 + Math.abs(x) * 0.03; })()); }
  *slideDown(a, e, lane) {
    const { life } = this, p = a.p, S = e.slide, side = (lane ? 1 : -1) * S.wide * 0.25; p.onSlide = true; if (this.water) p.vest = p.vest || 1;
    if (e.door) { yield* life.face(a, e.s * PI / 2, 0.15); const x0 = p.pos.x, z0 = p.pos.z, z1 = e.z + side * -e.s * (e.s > 0 ? -1 : 1) * 0.35; for (let u = 0; u < 1;) { u = Math.min(1, u + (yield) / 0.38); p.pos.x = x0 + (e.s * 1.78 - x0) * u; p.pos.z = z0 + (z1 - z0) * u; } }
    const yaw = Math.atan2(S.d.x, S.d.z), P0 = V(); p.pose(a.r < 0.75 ? 'slide' : 'slide2', 0.32); p.inside = false; p.on = false; this.frame.toOut(p); this.leftCabin(a); const from = p.pos.clone(), y0 = p.yaw; if (this.water) p.vest = 2;
    let u = 0.02, v = 1.1, t = 0, ang; while (u < (this.water ? 0.16 : 0.96)) { const dt = yield; t += dt; v = Math.min(this.water ? 1.6 : 4.2, v + (this.water ? 0.6 : 2.7) * dt); u += v * dt / S.len; ang = S.at(u, side, P0); const b = clamp(t / 0.34); p.pos.lerpVectors(from, P0, b); p.yaw = y0 + Math.atan2(Math.sin(yaw - y0), Math.cos(yaw - y0)) * b; p.pitch = ang * b; }
    e.n++; p.pitch = 0; p.onSlide = false; const fl = (x, z) => this.ground(x, z);
    if (this.water) { const k = e.raft++, row = k % 4, q = Math.floor(k / 4), uu = 0.96 - q * 0.066, X = [-0.62, 0.62, -0.20, 0.20][row] * S.wide / 1.9; p.pose('duck', 0.3); const st = p.pos.clone(); S.at(Math.max(0.12, uu), X, P0); for (let w = 0; w < 1;) { w = Math.min(1, w + (yield) * 1.3 / Math.max(0.6, st.distanceTo(P0))); p.pos.lerpVectors(st, P0, w); p.pos.y += 0.02 + 0.03 * Math.abs(Math.sin(w * 9)); } p.pose('floor', 0.6); const y1 = p.yaw, to = row % 2 ? yaw + PI / 2 : yaw - PI / 2, d = Math.atan2(Math.sin(to - y1), Math.cos(to - y1)) + (a.r - 0.5) * 0.7; for (let w = 0; w < 1;) { w = Math.min(1, w + (yield) * 2); p.yaw = y1 + d * w; } for (;;) yield; }
    // up and away
    p.pose('rise', 0.25); const st = p.pos.clone(), end = V(st.x + S.d.x * 1.3, 0, st.z + S.d.z * 1.3); end.y = fl(end.x, end.z); for (let w = 0; w < 1;) { w = Math.min(1, w + (yield) / 0.55); p.pos.lerpVectors(st, end, w); if (w > 0.5) p.pose('stand', 0.25); }
    const G = (this.muster ??= this.place()), k = this.spot = (this.spot ?? -1) + 1, cl = Math.floor(k / 6), r = 2.0 * Math.sqrt(cl) + 0.3, an = cl * 2.4 + 0.5, a2 = k * 1.05 + cl, r2 = 0.62 + 0.45 * rnd(k), gx = G.x + Math.cos(an) * r * 1.3 + Math.cos(a2) * r2 * (1 + 0.5 * rnd(cl)), gz = G.z + Math.sin(an) * r + Math.sin(a2) * r2, home = Math.atan2(-Math.cos(a2), -Math.sin(a2)), pts = []; const fw = p.pos.z < 8, sd = Math.sign(p.pos.x);
    pts.push([p.pos.x + S.d.x * 2.5, p.pos.z + S.d.z * 2.5]); if (sd !== Math.sign(G.x)) { if (fw) pts.push([sd * 10, -23], [-sd * 8, -25]); else pts.push([sd * 11, 25], [-sd * 9, 26]); } pts.push([gx, gz]); const v2 = a.hurt || a.helps ? 0.95 : p.body.h < 1.6 ? 2.7 : 2.7 + a.r * 1.1; if (a.hurt) a.spot = [gx, gz]; else if (a.helps?.spot) pts[pts.length - 1] = [a.helps.spot[0] + 0.62, a.helps.spot[1] + 0.1]; yield* this.walk(a, pts, v2); if (a.hurt) { p.pose('floor', 1.2); for (;;) yield; } if (a.helps) { yield* life.face(a, -PI / 2); p.pose('kneel', 0.8); for (;;) yield; } if (a.crew) { yield* life.face(a, Math.atan2(G.x - p.pos.x, G.z - p.pos.z)); yield* this.settle(a, ['standPhone', 'standLook', 'come2', 'standEasy']); }
    yield* life.face(a, rnd(k + 2) < 0.5 ? home : Math.atan2(-p.pos.x, -4 - p.pos.z) + (rnd(k + 4) - 0.5) * 0.9); if (k % 17 === 5) { p.pose('floor', 1); for (;;) yield; } if (k % 17 === 6) { p.pose('kneel', 0.8); for (;;) yield; } yield* this.settle(a, ['standCold', 'standPhone', 'standCross', 'stand', 'standLook', 'standEasy', 'standHands', 'stand']);
  }
  *walk(a, pts, v) { const p = a.p; p.dir ??= V(); for (const [x, z] of pts) for (;;) { const dt = yield, dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz); if (d < 0.08) break; const far = Math.hypot(p.pos.x, p.pos.z) > 38, w = Math.min(v, far ? 1.25 + d * 0.28 : v), run = w > 1.9; p.play(run ? 'run' : a.hurt ? 'limp' : 'walk', 16); p.t += w * dt / (1.28 * p.scale * p.body.k * (run ? 1.6 : a.hurt ? 0.6 : 1)); let ux = dx / d, uz = dz / d; for (const q of this.life.walkers) { if (q === p || q.inside) continue; const ex = p.pos.x - q.pos.x, ez = p.pos.z - q.pos.z, r = ex * ex + ez * ez; if (r < 0.36 && r > 1e-4) { ux += ex * 0.5 / r * 0.25; uz += ez * 0.5 / r * 0.25; } } const n = Math.hypot(ux, uz), st = Math.min(d, w * dt); p.pos.x += ux / n * st; p.pos.z += uz / n * st; p.pos.y = this.ground(p.pos.x, p.pos.z); p.yaw += Math.atan2(Math.sin(Math.atan2(ux, uz) - p.yaw), Math.cos(Math.atan2(ux, uz) - p.yaw)) * Math.min(1, dt * 7); } }
  *settle(a, list) { for (let i = 0; ; i++) { a.p.pose(pick(list, rnd(a.i * 1.7 + i + (a.crew ? 40 : 0))), 0.9); yield* this.life.wait(6 + rnd(a.i + i) * 16); } }
  place() { const n = [0, 0]; for (const e of this.good) n[e.s > 0 ? 1 : 0]++; const s = n[1] > n[0] ? 1 : -1; return V(s * 44, 0, -20); }
  /** One more person is outside: on a slide, on a wing, in a raft or on the ground. `out` is always the number of people that you can see there. */
  leftCabin(a) { if (a.out) return; a.out = true; this.count(); }
  /** Done = everybody who can leave is outside. */
  count() { const { life } = this, l = [...life.pax, ...life.crew], lost = l.filter((a) => a.lost).length; this.out = l.filter((a) => a.out).length; if (this.done || this.out < this.total - lost) return; this.done = true; this.secsEnd = this.t; life.sound('evac-horn', { stop: true }); if (this.out) life.say('crew', lost ? `Captain, we cannot go back into the cabin. ${this.out} people are out.` : `Captain, the cabin is empty. ${this.out} people are out, in ${Math.round(this.t)} seconds.`); }
  get total() { const l = this.life; return l ? l.pax.filter((a) => (a.here && !a.gone) || a.lost).length + l.crew.length : 0; }
  // ------------------------------------------------------------- doors and slides
  /** night: 0..1, the lamps along the slides. */
  update(dt, night = 0) {
    for (const e of Object.values(this.ex)) if (e.slide) e.slide.mat.emissiveIntensity = 0.05 * night;

    if (!this.on) return; this.t += dt; const O = this.frame, { life } = this;
    if (life.s.stopped) this.still = (this.still || 0) + dt; if (this.still > 9 && (!life.s.enginesRunning || this.still > 18)) for (const e of this.good) if (!e.door || (this.still > 16 && life.crew[e.crew].lost)) { e.go = true; e.t ??= 0; }      // nobody sits there: the next person opens it
    for (const e of Object.values(this.ex)) {
      if (e.go && !e.shut && !this.usable(e) && this.good.length > 1 && this.good.includes(e)) { e.shut = true; this.good = this.good.filter((x) => x !== e); life.say('crew', 'Stop! Fire at this exit! Go to the other side!'); for (const a of life.pax) if (a.exit === e && !a.out && !a.p.onSlide) a.exit = this.pickExit(a.p.pos.z); }
      if (!e.go) continue; if (e.door) { e.open = Math.min(1, e.open + dt / 1.9); if (!e.skin) { this.skin.set(e.id, true); e.skin = this.skin.panel(e.id); } const M = this.move(e.open, e.s); e.skin.matrix.copy(M); e.skin.matrixWorldNeedsUpdate = true; const g = this.shell.parts['door-' + e.id]; g.position.set(M.elements[12], F, e.z + M.elements[14]); }
      else { e.hatch ??= [0, 0]; e.hatchGo ??= [0, 0]; for (const h of [0, 1]) if (e.hatchGo[h] || (this.still > 9 && (e.hatchGo[h] = 1))) { const o = (e.hatch[h] = Math.min(1, e.hatch[h] + dt / 1.25)), id = e.id + h; if (!e['skin' + h]) { this.skin.set(id, true); e['skin' + h] = this.skin.panel(id); } this.throwHatch(e, h, o); } e.open = Math.max(...e.hatch); }
      if (this.water && !e.door) continue;                                     // the slide at the wing is not for water
      if (e.open > (e.door ? 0.75 : 0.9)) { if (!e.slide) { life.sound('slide-inflate'); const a = e.door ? V(e.s * 1.96, F - 0.10, e.z) : V(e.s * 2.86, L.table(WING, 2.2) + 0.10, 2.15), b = e.door ? V(e.s * 3, F - 0.10, e.z) : V(e.s * 3.35, a.y, 4.3); O.pt(a); O.pt(b); e.slide = new Slide(O.group, { o: a, d: b.sub(a), len: this.water ? 6.6 : e.door ? 6.5 : 5.6, wide: e.door ? 1.95 : 1.8, floor: (x, z) => this.ground(x, z), raft: this.water }); e.fill = 5.0 + rnd(e.z + e.s) * 1.6; } e.k = Math.min(1, e.k + dt / e.fill); e.slide.set(e.k); }
    }
    if (!this.done) this.secs = this.t;
  }
  throwHatch(e, h, o) { // in, then out through the hole and flat on the wing in front of the exit
    const z = HATCH[h], c = V(e.s * 1.9, F + 0.92, z), end = V(e.s * (3.9 + h * 0.5), 0.02, -2.75 + h * 0.15), a = clamp(o / 0.25), b = clamp((o - 0.25) / 0.75), pos = c.clone().lerp(V(e.s * 2.1, 1.05, z), a); if (b > 0) { pos.lerp(end, b); pos.y += Math.sin(b * PI) * 0.35; } const R = new THREE.Matrix4().makeRotationZ(e.s * b * (PI / 2 + 0.03)), M = new THREE.Matrix4().makeTranslation(pos.x, pos.y, pos.z).multiply(R).multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z)); e['skin' + h].matrix.copy(M); e['skin' + h].matrixWorldNeedsUpdate = true; const m = this.shell.parts[e.s > 0 ? 'hatchR' : 'hatchL']; m.setMatrixAt(h, M.clone().multiply(new THREE.Matrix4().makeTranslation(0, F, z))); m.instanceMatrix.needsUpdate = true; }
  dispose() { for (const e of Object.values(this.ex)) e.slide?.dispose(); this.skin?.dispose(); }
}
