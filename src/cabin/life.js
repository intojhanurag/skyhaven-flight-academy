// What the people do. Each person runs a small script (a generator that gets dt). The state of the flight starts and stops the scripts.
import * as THREE from 'three';
import * as L from './layout.js'; import { rnd } from './shell.js'; import { uni } from './look.js';
const { F, SEATS, JUMP, LAVS, DOORS, HATCH, PART } = L, PI = Math.PI, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const pick = (l, r) => l[Math.floor(r * l.length) % l.length], turnTo = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * Math.min(1, k);
const LEG = 0.37;                          // a person stands this far in front of the hip point of the seat

export class Life {
  constructor({ people, shell, hooks, evac }) {
    Object.assign(this, { people, shell, evac, t: 0, mode: '', s: {}, pax: [], crew: [], cart: { z: -11.0, x: 0.95, out: false, yaw: 0 }, lav: {}, risk: 0, said: {}, sounds: {}, binOpen: new Float32Array(42), binGoal: new Float32Array(42), maskDrop: 0, evacT: 0, evacDone: false, call: '' });
    this.sound = (n, o = {}) => { try { hooks.sound?.(n, o); } catch { /* a sound must not stop the cabin */ } }; this.say = (w, x) => { try { hooks.say?.(w, x); } catch { /* same */ } };
    // each seat gets the person whose double sits farthest away
    const cast = []; SEATS.forEach((seat, i) => { const kid = i % 13 === 7 && seat.col > 0, C = kid ? people.CHILD : people.ADULT, far = (c) => cast.reduce((d, k, j) => (k === c ? Math.min(d, Math.hypot(SEATS[j].x - seat.x, SEATS[j].z - seat.z)) : d), 6) + rnd(i * 31 + c) * 0.7, c = cast[i] = C.reduce((b, x) => (far(x) > far(b) ? x : b)), p = people.add(c, i, { yaw: PI, flags: 1 }); p.pos.set(seat.x, F, seat.z); this.pax.push({ i, p, seat, belted: true, up: false, next: rnd(i) * 12, wait: 0, r: rnd(i + 77), r2: rnd(i + 31) }); });
    JUMP.forEach((j, i) => { const p = people.crew(i === 3 ? 1 : i, { yaw: 0 }); if (i === 3) p.scale = 0.97; p.flags |= 3; p.pos.set(j.x, F, j.z); p.pose('crewSit', 0); this.crew.push({ i, p, crew: true, jump: j, wait: 0, sits: true, r: rnd(i + 500) }); });
    for (const x of [-0.53, 0.53]) { const p = people.add(people.PILOT, x < 0 ? 801 : 802, { yaw: PI, flags: 2 | 1 | 8 | (x > 0 ? 16 : 0), amt: 0, hidden: true, inside: false, on: true, scale: 1 }); p.pos.set(x * 0.85, 0.05, -13.86); p.pose(x < 0 ? 'pilotL' : 'pilot', 0); this.crew.push({ i: this.crew.length, p, crew: true, pilot: true, wait: 0, r: 0.5 }); }
    for (const n of Object.keys(LAVS)) this.lav[n] = { open: 0, goal: 0, busy: null, queue: [], locked: false };
    evac.life = this; people.build(); this.setPax(150); for (const a of this.pax) a.p.pose(this.idle(a), 0);
  }
  get seated() { return this.pax.filter((a) => a.here && !a.up && !a.out).length; }
  setPax(n) { if (n === this.nPax) return; if (this.mode === "boarding" && n > this.nPax) this.mode = ""; this.nPax = n; const order = this.pax.map((a) => a.i).sort((a, b) => rnd(a + 11) - rnd(b + 11)); order.forEach((i, k) => { const a = this.pax[i]; a.here = k < n && !a.lost; if (!a.job) a.p.hidden = !a.here || a.i === this.mySeat; }); }
  run(a, gen) { a.job = gen; a.job.next(); }
  // ------------------------------------------------------------- small actions
  *wait(t) { while (t > 0) t -= yield; }
  /** Someone in the way? u = direction of travel. */
  blocked(p, ux, uz, gap) { for (const q of this.walkers) { if (q === p || q.hidden || q.inside !== p.inside) continue; const dx = q.pos.x - p.pos.x, dz = q.pos.z - p.pos.z, al = dx * ux + dz * uz; if (al < 0.02 || al > gap || Math.abs(dx * uz - dz * ux) > 0.27) continue; if (q.dir && q.dir.x * ux + q.dir.z * uz < -0.5 && !this.evacOn) { p.side = 0.13; continue; } if (q.want && -dx * q.want.x - dz * q.want.z > 0.02 && p.seed < q.seed) continue; /* both wait for each other: one goes first */ return q; } if (this.cart.out && p.inside && Math.abs(p.pos.x) < 0.3 && !p.cartCrew) { const al = (this.cart.z - p.pos.z) * uz; if (al > 0 && al < 0.75) return true; } return null; }
  *go(a, pts, v = 1.1, clip = 'walk', gap = 0.55) {
    const p = a.p; p.dir = V(); let stuck = 0; if (a.hurt) { v = Math.min(v, 0.55); clip = 'limp'; } else if (a.helps && this.evacOn && p.inside) { v = Math.min(v, 0.8); clip = 'help'; gap = Math.min(gap, 0.36); }
    for (const [x, z, y] of pts) for (;;) {
      const dt = yield, dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz); if (d < 0.02) { if (y !== undefined) p.pos.y = y; break; }
      const ux = dx / d, uz = dz / d; (p.want ??= V()).set(ux, 0, uz); if (stuck < 5 && this.blocked(p, ux, uz, gap)) { stuck += this.evacOn ? dt * 0.6 : dt; if (p.clip) p.pose(this.evacOn ? 'standHands' : 'stand', 0.25); p.dir.set(0, 0, 0); continue; } if (stuck >= 5) { stuck += dt; if (stuck > 6.5) stuck = 0; } else stuck = Math.max(0, stuck - dt);
      const st = Math.min(d, v * dt); p.dir.set(ux, 0, uz); p.play(clip, 16); p.t += st / (1.28 * p.scale * p.body.k * (clip === 'run' ? 1.5 : clip === 'limp' ? 0.6 : 1)); p.pos.x += ux * st; p.pos.z += uz * st; if (y !== undefined) p.pos.y += (y - p.pos.y) * Math.min(1, st / d); p.yaw = turnTo(p.yaw, Math.atan2(ux, uz), dt * 9);
    }
    p.dir.set(0, 0, 0); p.want = null;
  }
  *face(a, yaw, t = 0.4) { const p = a.p; while (Math.abs(Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw))) > 0.05 && t > -0.5) { const dt = yield; t -= dt; p.yaw = turnTo(p.yaw, yaw, dt * 8); } p.yaw = yaw; }
  *slideTo(a, x, z, t) { const p = a.p, x0 = p.pos.x, z0 = p.pos.z; for (let u = 0; u < 1;) { u = Math.min(1, u + (yield) / t); const e = u * u * (3 - 2 * u); p.pos.x = lerp(x0, x, e); p.pos.z = lerp(z0, z, e); } }
  *up(a, fast) { const p = a.p, k = fast ? 0.6 : 1; a.up = true; a.belted = false; p.flags &= ~1; p.pose('rise', 0.55 * k); yield* this.wait(0.5 * k); p.pose('stand', 0.6 * k); yield* this.slideTo(a, a.seat.x, a.seat.z - LEG, 0.55 * k); }
  *down(a) { const p = a.p; yield* this.face(a, PI); p.pose('rise', 0.6); yield* this.slideTo(a, a.seat.x, a.seat.z, 0.6); p.pose('sitLap', 0.6); yield* this.wait(0.6); a.up = false; a.belted = true; p.flags |= 1; a.next = 2; }
  *toSeat(a) { const row = a.seat.z - LEG; yield* this.go(a, [[0, a.p.pos.z], [0, row]], ['brace', 'masks', 'rough', 'alarm', 'lavfire'].includes(this.mode) ? 1.9 : 1.1); yield* this.go(a, [[a.seat.x, row]], 0.6); yield* this.down(a); }
  // ------------------------------------------------------------- seated people
  idle(a) {
    const { r2 } = a, s = this.s, right = a.seat.x > 0, look = right ? 'sitLookR' : 'sitLook', r = rnd(a.i * 3.1 + Math.floor(this.t * 0.7) * 1.7), calm = ['cruise', 'climb', 'descent'].includes(s.phase);
    if (a.p.body.h < 1.6) return pick(a.seat.last ? [look, look, 'sitLap'] : ['sit', 'sitLap', 'sitLap'], r);
    if ((s.light === 'night' || s.light === 'dim') && r2 < 0.55 && s.phase !== 'boarding' && s.phase !== 'gate') return a.i % 2 ? 'sitSleep' : 'sitSleepR';
    if (['takeoff', 'landing'].includes(s.phase)) return a.seat.last && r < 0.6 ? look : pick(['sit', 'sitLap', 'sit'], r);
    if (a.seat.last && r < 0.35) return look; if (calm && r2 < 0.16) return a.i % 2 ? 'sitSleep' : 'sitSleepR'; if (r2 < 0.40) return 'sitRead'; if (r2 < 0.66) return 'sitPhone'; if (a.cup && r < 0.3) return 'sitDrink';
    if (r2 < 0.86) return a.seat.col === 0 ? (right ? 'sitTalkR' : 'sitTalk') : a.seat.col === 1 ? pick(['sitTalk', 'sitTalkR', 'sit'], r) : right ? 'sitTalk' : 'sitTalkR'; return r < 0.5 ? 'sit' : 'sitLap';
  }
  seatedTick(a, dt) {
    const s = this.s, p = a.p, kid = p.body.h < 1.6; a.next -= dt; let want = null;
    if (this.mode === 'brace') want = a.seat.biz || a.seat.row === 3 || a.seat.row === 9 || a.r < 0.22 ? 'braceLow' : 'brace';
    else if (this.maskDrop > 0) { const k = this.maskDrop - 0.8 - a.r * 3.5; if (k > 0) { want = k < 1.1 ? 'maskReach' : k < 4 + a.r2 * 3 ? 'maskHold' : 'maskRest'; if (k > 1.1) p.mask = 1; } else want = 'sitTense'; if (kid && k < 5) { want = k > 2.4 ? 'sitTense' : 'sit'; p.mask = k > 2.4 ? 1 : 0; } }
    else if (s.vests && !p.vest) { a.vestT = (a.vestT || 0) + dt; if (a.vestT > 1 + a.r * 5) { want = 'vestPull'; if (a.vestT > 3.5 + a.r * 7) p.vest = 1; } else want = 'sitTense'; }
    else if ((s.smoke || 0) > 0.25) want = a.r < 0.6 ? 'maskHold' : 'sitTense'; else if (this.rough > 0.35 || this.mode === 'alarm' || this.mode === 'evac') want = 'sitTense';
    if (want) { if (p.name !== want) p.pose(want, this.mode === 'brace' ? 0.35 + a.r * 0.4 : 0.6); a.next = 1 + a.r * 3; if (!a.belted && this.mode === 'rough' && (a.beltT = (a.beltT || 0) + dt) < 1 + a.r2 * 4) return; a.beltT = 0; a.belted = true; p.flags |= 1; return; }   // a surprise: some seconds until the belt is closed
    if (!s.masks && p.mask && this.maskDrop <= 0) p.mask = 0;
    if (a.next <= 0) { a.next = 7 + rnd(a.i + this.t) * 26; p.pose(this.idle(a), 1.1); }
    const loose = !s.seatBelt && ['cruise', 'climb', 'descent', 'gate', 'boarding'].includes(s.phase) && a.r < 0.34; a.belted = !loose; p.flags = loose ? p.flags & ~1 : p.flags | 1;
  }
  // ------------------------------------------------------------- lavatory
  *lavTrip(a) {
    const rear = a.seat.z > (this.cart.out ? this.cart.z : -3), names = rear ? ['lav-left', 'lav-rear'] : ['lav-front'], q = (this.q ??= { front: [], rear: [] })[rear ? 'rear' : 'front'], qz = (k) => (rear ? 11.05 - k * 0.55 : -11.0 + k * 0.52);
    yield* this.up(a); q.push(a); a.trip = true; const leave = () => { const i = q.indexOf(a); if (i >= 0) q.splice(i, 1); }; a.leaveQ = leave; yield* this.go(a, [[0, a.p.pos.z]], 0.6);
    let me; for (;;) { const k = q.indexOf(a), z = qz(k); if (Math.abs(a.p.pos.z - z) > 0.06) { yield* this.go(a, [[0, z]]); a.p.pose(a.r < 0.5 ? 'standHands' : 'standEasy', 0.4); } me = k === 0 && names.map((n) => this.lav[n]).find((x) => !x.busy && !x.smoke); if (me) break; const dt = yield; a.p.yaw = turnTo(a.p.yaw, rear ? 0 : PI, dt * 6); }
    const b = LAVS[Object.keys(this.lav).find((n) => this.lav[n] === me)], zc = (b.z0 + b.z1) / 2; me.busy = a; leave(); me.goal = 1; this.sound('lav-door'); yield* this.go(a, [[b.s * 0.12, zc]], 0.9); yield* this.go(a, [[b.s * (b.x0 + 0.42), zc]], 0.7, 'walk', 0.2);
    me.goal = 0; this.sound('lav-door'); yield* this.wait(0.7); me.locked = true; a.p.pose('standHands', 0.4); yield* this.face(a, b.s > 0 ? -PI / 2 : PI / 2); yield* this.wait(14 + a.r * 22); this.sound('lav-flush'); me.flush = 1; yield* this.wait(3.5); me.locked = false; me.goal = 1; this.sound('lav-door'); yield* this.wait(0.6);
    yield* this.go(a, [[b.s * 0.10, zc]], 0.7, 'walk', 0.3); me.goal = 0; me.busy = null; a.trip = false; yield* this.toSeat(a);
  }
  // ------------------------------------------------------------- crew
  *crewSit(a, pose = 'crewSit') { const p = a.p, j = a.jump; if (a.sits) { p.pose(pose, 0.4); return; } p.cartCrew = false; const door = j.z < 0 ? -11.65 : 13.0; if (Math.abs(p.pos.z - door) > 0.4 || Math.abs(p.pos.x) > 0.6) yield* this.go(a, [[0, p.pos.z], [0, door]], this.rough > 0.4 ? 1.7 : 1.15); yield* this.go(a, [[j.x, j.z + 0.55]], 0.9, 'walk', 0.25); yield* this.face(a, 0); a.sits = true; p.pose(pose, 0.8); yield* this.slideTo(a, j.x, j.z, 0.7); p.flags |= 3; }
  *crewUp(a) { const p = a.p; if (!a.sits) return; p.flags &= ~3; p.pose('stand', 0.6); yield* this.slideTo(a, a.jump.x, a.jump.z + 0.5, 0.6); a.sits = false; }
  *demo(a) { yield* this.crewUp(a); const z = [-7.0, -10.95, 2.9, -2.6][a.i]; if (a.i === 1) { yield* this.go(a, [[0, a.jump.z + 0.55], [0, z]]); } else yield* this.go(a, [[0, a.p.pos.z], [0, z]]); yield* this.face(a, a.i < 2 ? 0 : 0); if (a.i === 0) this.say('crew', 'Ladies and gentlemen, please look at the cabin crew. We show you the safety features of this aircraft.');
    const list = [['demoFwd', 3], ['demoOut', 3], ['demoFwd', 2], ['demoOut', 3], ['demoMask', 6], ['demoVest', 6], ['standHands', 2]]; for (const [n, t] of list) { a.p.pose(n, 0.7); yield* this.wait(t); } yield* this.check(a); yield* this.crewSit(a); }
  *check(a) { const lo = [-10.4, -10.4, 11.0, 11.0][a.i], hi = [-2.8, -7.6, -1.9, 4.5][a.i]; yield* this.go(a, [[0, a.p.pos.z], [0, hi]], 0.85); for (let k = 0; k < 2; k++) { yield* this.go(a, [[0, lerp(hi, lo, 0.4 + k * 0.3)]], 0.8); a.p.pose(k ? 'standHands' : 'standEasy', 0.4); yield* this.wait(1.2); } }
  *stand(a) { yield* this.crewUp(a); const g = [[0.32, -12.6, PI / 2], [-0.1, -11.9, PI / 2 - 0.4], [-0.55, 13.35, 0], [0.55, 13.35, 0]][a.i]; yield* this.go(a, [[0, a.p.pos.z], [0, g[1]], [g[0], g[1]]], 1, 'walk', 0.3); yield* this.face(a, g[2]); for (;;) { a.p.pose(pick(['standHands', 'standEasy', 'stand', 'push'], rnd(a.i + this.t)), 0.7); yield* this.wait(5 + rnd(this.t) * 6); } }
  *service(a) { // two crew and the cart: first from the front to the rear, then back to the galley
    const p = a.p, c = this.cart, lead = a.i === 0; yield* this.crewUp(a); p.cartCrew = true; const rows = [...L.BIZ, ...L.ECO]; if (lead) { yield* this.go(a, [[0, p.pos.z], [0, -11.9]], 1, 'walk', 0.3); c.out = true; c.goal = -10.2; this.sound('cart'); } else { yield* this.go(a, [[0, p.pos.z], [0, -11.0]], 1, 'walk', 0.25); }
    const off = lead ? -0.72 : 0.72, yaw = lead ? 0 : PI; if (!lead) { while (!c.out) yield; }
    if (lead) { while (Math.abs(c.x) > 0.02 || Math.abs(c.z + 11.0) > 0.05) { const dt = yield; c.x = Math.max(0, c.x - dt * 0.5); c.z = lerp(c.z, -11.0, dt * 3); } }
    for (let k = 0; k < rows.length; k++) { const goal = rows[k] - 0.15; if (lead) { c.k = k; c.go = goal; this.sound('cart', { volume: 0.4 }); } else while (c.k < k) yield;
      for (;;) { const dt = yield; if (lead) c.z += clamp(goal - c.z, -0.5 * dt, 0.5 * dt); const z = c.z + off, st = z - p.pos.z; p.pos.x = lerp(p.pos.x, 0, dt * 4); p.pos.z += clamp(st, -1.2 * dt, 1.2 * dt); p.yaw = turnTo(p.yaw, yaw, dt * 7); if (Math.abs(st) > 0.02) { p.play('walk', 16); p.t += (lead ? 1 : -1) * Math.abs(clamp(st, -1.2 * dt, 1.2 * dt)) / 1.2; } if (Math.abs(goal - c.z) < 0.01 && Math.abs(st) < 0.03) break; }
      for (let q = 0; q < 2; q++) { const left = (q === 0) === lead; p.pose(left ? 'serve' : 'serveR', 0.6); yield* this.wait(1.3); const sd = (left ? 1 : -1) * (lead ? 1 : -1); for (const x of this.pax) if (x.seat.row === k && Math.sign(x.seat.x) === sd && x.r2 > 0.45) x.cup = true; p.pose('push', 0.5); yield* this.wait(0.7); } }
    yield* this.stowCart(a, 0.9); a.served = this.t; yield* this.stand(a);
  }
  *stowCart(a, v = 1.4) { const p = a.p, c = this.cart, lead = a.i === 0; p.cartCrew = true; const off = lead ? -0.72 : 0.72; while (c.out) { const dt = yield; if (lead) { if (c.z > -11.5) c.z -= v * dt; else { c.x += dt * 0.6; if (c.x > 0.95) { c.x = 0.95; c.z = -11.0; c.out = false; this.sound('cart'); break; } } } if (c.z > -11.5) { p.pos.z += clamp(c.z + off - p.pos.z, -2.2 * dt, 2.2 * dt); p.pos.x = lerp(p.pos.x, 0, dt * 4); p.yaw = turnTo(p.yaw, lead ? 0 : PI, dt * 7); p.play('walk', 16); p.t += (lead ? -1 : 1) * v * dt / 1.2; } else p.pose('push', 0.3); } p.cartCrew = false; }
  *fight(a) { // smoke in a lavatory: extinguisher, feel the door, spray; the others keep people away and relay
    const n = this.s.smokeSource, b = LAVS[n]; if (!b) return; const front = n === 'lav-front', zc = (b.z0 + b.z1) / 2, near = front ? a.i < 2 : a.i > 1, first = near && a.i === (front ? 0 : 2); if (this.cart.out && a.i < 2) yield* this.stowCart(a, 1.8); yield* this.crewUp(a);
    if (first) { this.sound('emergency-call'); this.say('crew', 'Smoke from the lavatory. I open the door with the extinguisher ready.'); yield* this.go(a, [[0, a.p.pos.z], [0, front ? -11.95 : 12.95]], 1.9, 'walk', 0.3); a.p.pose('door', 0.4); yield* this.wait(0.8); a.ext = true; yield* this.go(a, [[b.s * -0.12, zc]], 1.4, 'walk', 0.3); yield* this.face(a, b.s * PI / 2); a.p.pose('knock', 0.4); yield* this.wait(2); this.lav[n].goal = 0.45; a.p.pose('spray', 0.5); this.say('crew', 'Captain, there is a fire in the lavatory. We fight it now.'); for (let t = 0; t < 14; t += 1.2) { a.p.pose('spray', 0.4); a.spraying = true; yield* this.wait(1.2); } a.spraying = false; for (;;) { a.p.pose('spray', 0.5); yield* this.wait(3); } }
    else { yield* this.go(a, [[0, a.p.pos.z], [0, near ? (front ? -10.3 : 10.9) : front ? -7 : 8]], 1.5, 'walk', 0.4); yield* this.face(a, front ? 0 : PI); for (;;) { a.p.pose('stopHand', 0.5); yield* this.wait(3); a.p.pose('standPhone', 0.6); yield* this.wait(4); } }
  }
  // ------------------------------------------------------------- boarding and gate
  *board(a, delay) { const p = a.p; p.hidden = true; a.up = true; yield* this.wait(delay); while (this.walkers.some((q) => !q.hidden && q.pos.x < -3.4)) yield; p.pos.set(-4.6, F, -11.55); p.yaw = PI / 2; p.hidden = a.i === this.mySeat; const row = a.seat.z - LEG; yield* this.go(a, [[-0.5, -11.55], [-0.05, -11.35], [0, -11.0], [0, row]], 0.95);
    if (a.r < 0.6) { yield* this.face(a, a.seat.x > 0 ? PI / 2 : -PI / 2); const bin = this.binAt(a.seat); this.binGoal[bin] = 1; p.pose('stow', 0.8); yield* this.wait(3 + a.r * 4); } yield* this.go(a, [[a.seat.x, row]], 0.55, 'walk', 0.1); yield* this.down(a); }
  binAt(seat) { const s = seat.x > 0 ? 0 : 21; let k = 0; L.BINS.forEach(([z, l], i) => { if (seat.z - 0.2 > z) k = i; }); return s + k; }
  *leave(a) { // at the gate: belts off, stand, take the bag, wait, walk out through 1L
    const p = a.p; yield* this.wait(0.3 + a.r * 2.5); if (a.seat.col === 0) { yield* this.up(a); yield* this.go(a, [[a.seat.x * 0.35, a.seat.z - LEG]], 0.5, 'walk', 0.1); } else { yield* this.wait(1 + a.r2 * 3); yield* this.up(a); } if (a.r < 0.6) { yield* this.face(a, a.seat.x > 0 ? PI / 2 : -PI / 2); this.binGoal[this.binAt(a.seat)] = 1; if (a.seat.col === 0) { p.pose('stow', 0.7); yield* this.wait(3); } } p.pose(pick(['standPhone', 'standEasy', 'standHands'], a.r2), 0.6);
    yield* this.face(a, PI); while (this.t - this.gateT < 14 + (a.seat.z + 9.7) * 1.9 + a.seat.col * 1.6) yield; yield* this.go(a, [[0, a.seat.z - LEG], [0, -11.4], [-0.5, -11.55], [-4.8, -11.55]], 0.95); p.hidden = true; a.gone = true; }
  // ------------------------------------------------------------- the frame
  setMode(m) {
    const old = this.mode, s = this.s; this.mode = m; const all = (list, f) => list.forEach((a) => { if (a.out || a.lost || (list === this.pax && !a.here)) return; const g = f(a); if (g) this.run(a, g); }), cab = this.crew.filter((a) => !a.pilot && !a.lost), sit = function* (a, pose) { if (this.cart.out && a.i < 2) yield* this.stowCart(a, this.rough > 0.4 ? 2 : 1.4); yield* this.crewSit(a, pose); }.bind(this);
    for (const a of cab) { a.ext = a.spraying = false; if (!a.sits) a.p.cartCrew = false; }
    if (old === 'boarding' || old === 'gate') for (const a of this.pax) if (a.here && a.up && a.p.hidden && !a.gone) { a.job = null; a.up = false; a.p.pos.set(a.seat.x, F, a.seat.z); a.p.yaw = PI; a.p.hidden = a.i === this.mySeat; a.next = 0; }
    const recall = () => all(this.pax, (a) => (a.up && !a.gone && !(this.lav[Object.keys(this.lav).find((n) => this.lav[n].busy === a)]) ? (a.leaveQ?.(), a.trip = false, this.toSeat(a)) : null));
    if (m === 'evac') { this.evac.start(this); return; }
    if (m === 'brace') { recall(); cab.forEach((a) => this.run(a, sit(a, 'crewBrace'))); this.say('captain', 'Brace for impact! Brace, brace!'); this.shoutT = 0.8; return; }
    if (m === 'masks') { recall(); this.sound('mask-drop'); all(cab, (a) => this.maskCrew(a)); return; }
    if (m === 'lavfire') { recall(); all(cab, (a) => this.fight(a)); return; }
    if (m === 'alarm' || m === 'rough') { if (m === 'rough' && old !== 'rough') this.say('captain', 'Cabin crew, please be seated.'); recall(); all(cab, (a) => sit(a)); return; }
    if (m === 'boarding') { const k = this.pax.filter((a) => a.here).sort((a, b) => a.r2 - b.r2); k.forEach((a, i) => { if (a.gone) { a.gone = false; } if (i / k.length > 0.45) this.run(a, this.board(a, (i - 0.45 * k.length) * 2.2)); else if (a.p.hidden) { a.p.hidden = a.i === this.mySeat; } }); all(cab, (a) => this.greet(a)); return; }
    if (m === 'taxi') { recall(); all(cab, (a) => this.demo(a)); this.binGoal.fill(0); return; }
    if (m === 'gate') { this.gateT = this.t; this.sound('belts-click'); if (['landing', 'taxi', 'rough', 'alarm', 'cruise', 'descent'].includes(old)) all(this.pax, (a) => (a.up ? null : this.leave(a))); all(cab, (a) => this.greet(a)); return; }
    if (m === 'service') { all(cab, (a) => (a.i < 2 ? this.service(a) : this.stand(a))); return; }
    if (m === 'descent') { recall(); all(cab, function* (a) { if (this.cart.out && a.i < 2) yield* this.stowCart(a); yield* this.crewUp(a); yield* this.check(a); yield* this.crewSit(a); }.bind(this)); return; }
    recall(); all(cab, (a) => sit(a));          // take-off, climb, landing, belt sign on
  }
  *greet(a) { yield* this.crewUp(a); const g = [[0.25, -12.35, -0.7], [0.42, -11.55, -PI / 2], [-0.35, 11.9, PI], [0.3, 4.2, PI]][a.i]; yield* this.go(a, [[0, a.p.pos.z], [0, g[1]], [g[0], g[1]]], 1, 'walk', 0.3); yield* this.face(a, g[2]); for (;;) { a.p.pose(pick(['standHands', 'standEasy', 'come2'], rnd(a.i + this.t)), 0.7); yield* this.wait(4 + rnd(this.t) * 5); } }
  *maskCrew(a) { const p = a.p; if (a.sits) { yield* this.wait(1.2); p.mask = 1; p.pose('crewSit', 0.4); return; } yield* this.wait(0.6 + a.r); p.cartCrew = false; const j = a.jump; if (Math.abs(p.pos.z - j.z) < 2.5) { yield* this.crewSit(a); p.mask = 1; return; } p.pose('duck', 0.5); const r = L.ECO.reduce((q, z) => (Math.abs(z - 0.3 - p.pos.z) < Math.abs(q - 0.3 - p.pos.z) ? z : q), L.ECO[0]); a.nearMask = r; yield* this.wait(1); p.mask = 1; p.pose('kneel', 0.6); while (this.s.masks) yield; p.mask = 0; a.nearMask = null; yield* this.crewSit(a); }
  choose() {
    const s = this.s; if (s.evac) return 'evac'; if (s.brace) return 'brace'; if (s.masks) return 'masks'; if (s.smokeSource?.startsWith('lav') && s.smoke > 0.02) return 'lavfire'; if (this.rough > 0.42) return 'rough'; if (this.mode === 'rough' && this.t - this.roughT < 12) return 'rough'; if (s.smokeSource === 'cabin' && s.smoke > 0.05) return 'alarm';
    if (s.phase === 'cruise') return s.seatBelt ? 'sit' : 'service'; if (s.phase === 'climb') return s.seatBelt ? 'takeoff' : 'service'; if (s.phase === 'gate' && s.seatBelt) return 'landing'; if (s.phase === 'descent') return 'descent'; return s.phase || 'cruise';
  }
  update(dt, s) {
    this.s = s; this.t += dt; if (!this.evacOn) this.setPax(clamp(Math.round(s.pax ?? 150), 0, 150)); const g = s.g || { x: 0, y: 1, z: 0 }; this.g = g; this.casualties(s);
    const jolt = clamp((s.turbulence || 0) * 0.8 + Math.max(0, Math.abs(g.y - 1) - 0.25) * 0.7); this.rough = Math.max((this.rough || 0) - dt * 0.25, s.stopped ? 0 : jolt); if (this.rough > 0.42) this.roughT = this.t;
    if (s.seatBelt !== this.sign) { if (this.sign !== undefined) this.sound('belt-chime'); this.sign = s.seatBelt; if (s.seatBelt === false && s.phase === 'gate') this.sound('belts-click'); }
    this.maskDrop = s.masks ? this.maskDrop + dt : 0; this.evacOn = !!s.evac || this.evacOn; this.walkers = this.people.list.filter((p) => !p.hidden && p.dir && !(p.sitting)); for (const a of this.pax) a.p.sitting = !a.up; for (const a of this.crew) a.p.sitting = !!a.sits;
    const m = this.evacOn ? 'evac' : this.choose(); if (m !== this.mode) this.setMode(m);
    if (m === 'service' && this.t > (this.lavT ??= this.t + 4)) { this.lavT = this.t + 5 + rnd(this.t) * 9; const up = this.pax.filter((a) => a.up).length, c = this.pax.filter((a) => a.here && !a.up && a.seat.col === 0 && !a.job && Math.abs(a.seat.z - this.cart.z) > 2 && a.i !== this.mySeat); if (up < 5 && c.length) { const a = pick(c, rnd(this.t + 9)); this.run(a, this.lavTrip(a)); } }
    if (m === 'brace') { this.shoutT -= dt; if (this.shoutT <= 0) { this.say('crew', 'Heads down! Stay down!'); this.sound('panic', { volume: 0.5 }); this.shoutT = 3.2; } }
    if (!s.masks) for (const a of this.crew) { a.p.mask = 0; a.nearMask = null; }
    // jobs
    for (const a of [...this.pax, ...this.crew]) { if (a.job) { const j = a.job; if (j.next(dt).done && a.job === j) { a.job = null; if (a.p.clip) a.p.pose('stand', 0.3); } } if (!a.crew && a.here && !a.up && !a.out && !a.gone) this.seatedTick(a, dt); }
    this.motion(dt, g);
    // bins: they open in a hard landing
    if ((g.y > 2.6 || (s.hardLanding || 0) > 0) && !this.shaken) { this.shaken = 1; this.sound('bins-open'); for (let i = 0; i < 42; i++) if (rnd(i + 3) < 0.36) this.binGoal[i] = 1; this.loose = this.t; } if (g.y < 1.4 && s.phase === 'takeoff') this.shaken = 0;
    if (this.loose && !this.maskDrop) this.partMasks = true; if (['climb', 'cruise'].includes(s.phase) || m === 'taxi') this.binGoal.fill(0);
    // risk: who is not held, and how hard the shock is
    const here = this.pax.filter((a) => a.here && !a.out), free = here.filter((a) => a.up || !a.belted).length + this.crew.filter((a) => !a.pilot && !a.sits && !a.out).length, hit = clamp((Math.abs(g.y - 1) - 0.35) / 1.2) + clamp((Math.hypot(g.x, g.z) - 0.35) / 1.5) + clamp((s.turbulence || 0) - 0.45) * 0.6; const nb = here.filter((a) => !/^brace/.test(a.p.name || '')).length; let risk = free / Math.max(1, here.length + 4) * clamp(hit); if (g.y > 2.5 || Math.abs(g.z) > 1.2) risk = Math.max(risk, nb / Math.max(1, here.length) * 0.15); if (this.evacOn && this.evac.late) risk = Math.max(risk, this.evac.late); this.risk = Math.max(this.risk - dt * 0.002, risk);
  }
  /**
   * The people who died in the report are the people who do not come out here. s.souls: the list of outcome.js (role, hurt: 2 serious, 3 dead). Without it: s.alive and s.serious (numbers).
   * Impact: the same persons as in the report (same order, front to rear), else those nearest to the damage. Fire, smoke, water: those with the longest way to an open exit.
   */
  casualties(s) {
    const E = this.evac, souls = s.souls, all = E.total, dead = souls ? souls.reduce((n, p) => n + (p.hurt === 3), 0) : s.alive == null ? 0 : Math.max(0, all - s.alive), serious = E.on ? this.nSerious : souls ? souls.reduce((n, p) => n + (p.hurt === 2), 0) : s.serious || 0;
    if (dead === this.nLost && serious === this.nSerious) return;
    const in_ = [...this.pax.filter((a) => a.here && !a.gone), ...this.crew].filter((a) => !a.lost && !a.out), f = s.fire || {}, z = (a) => a.p.pos.z, who = new Map();
    if (souls && !E.on) { const row = this.pax.filter((a) => (a.here && !a.gone) || a.lost).sort((a, b) => a.seat.z - b.seat.z || a.i - b.i), cab = this.crew.filter((a) => !a.pilot); for (const [role, l] of [['pax', row], ['crew', cab]]) souls.filter((p) => p.role === role).forEach((p, i) => l[i] && who.set(l[i], p.hurt)); }
    const way = (a) => Math.min(...E.good.filter((e) => !e.shut).map((e) => Math.abs(z(a) - e.z)), 40) + (a.up ? 0 : 2) + (a.hurt ? 6 : 0), near = (a) => (f.front ? -z(a) : !f.left === !f.right || s.onWater ? z(a) : -Math.abs(z(a) + 1.5) - (a.p.pos.x > 0 === !!f.right ? 0 : 3)) + (who.get(a) === 3 ? 1000 : 0);
    const score = new Map(in_.map((a) => [a, (E.on ? way(a) : near(a)) - (a.pilot ? 1e6 : a.crew && who.get(a) !== 3 ? 100 : 0)])), order = in_.sort((a, b) => score.get(b) - score.get(a));      // the captain is the player: last
    for (const a of order.splice(0, Math.max(0, dead - (this.nLost || 0)))) this.lose(a);
    if (!E.on) { for (const a of order) a.hurt = who.get(a) === 2; if (!souls) order.filter((a) => !a.crew).slice(0, serious).forEach((a) => { a.hurt = true; }); }
    this.nLost = dead; this.nSerious = serious; if (E.on) E.count();
  }
  /** This person does not come out. There is nothing to see: no body, no movement; the cabin view is closed from now on. */
  lose(a) { a.lost = true; a.here = false; a.job = null; a.leaveQ?.(); for (const l of Object.values(this.lav)) if (l.busy === a) l.busy = null; if (a.i < 2 && a.crew) this.cart.out = false; a.ext = a.spraying = false; a.p.hidden = true; }
  /** Bodies follow the load of the aircraft; people without a belt are lifted and thrown. */
  motion(dt, g) {
    const sx = clamp(g.x, -0.6, 0.6), sz = clamp(g.z, -0.8, 0.8), T = this.s.turbulence || 0, t = this.t;
    for (const a of [...this.pax, ...this.crew]) { const p = a.p; if (p.hidden || a.out || !p.inside) continue; if (a.i === this.mySeat && !a.crew) { p.hidden = true; continue; }
      const held = a.crew ? a.sits : a.belted && !a.up, k = held ? 1 : 1.8, n = Math.sin(t * 7.3 + a.r * 40) * T * 0.035; p.roll = lerp(p.roll, (p.yaw > 1 || p.yaw < -1 ? 1 : -1) * sx * 0.10 * k + n * k, dt * 7); if (!a.up) p.pitch = lerp(p.pitch, sz * 0.05, dt * 6); else if (!p.onSlide) p.pitch = lerp(p.pitch, 0, dt * 5);
      if (!held && !p.onSlide && !a.flying) { const lift = clamp(0.35 - g.y); if (lift > 0 || (T > 0.75 && Math.sin(t * 2.1 + a.r * 30) > 0.93)) { a.hop = 0.8 + lift * 2.5 + T * 0.8; } if (a.hop || a.air) { a.air = (a.air || 0) + (a.hop || 0) * dt; a.hop = (a.hop || 0) - 9.81 * Math.max(0.2, g.y) * dt * 0.8; if (a.air <= 0) { if ((a.hop || 0) < -1.3 && a.up && !a.fell && !a.crew) { a.fell = 1; const j = a.job; this.run(a, function* () { p.pose('kneel', 0.25); yield* this.wait(4 + a.r * 4); a.job = j; a.fell = 0; }.bind(this)()); } a.air = 0; a.hop = 0; } p.pos.y = F + Math.min(a.air, a.up ? 0.28 : 0.45); } } }
    if (this.cart.out) { const c = this.cart, lift = clamp(0.3 - g.y) + (T > 0.8 && Math.sin(t * 1.7) > 0.95 ? 0.4 : 0); c.v = (c.v || 0) + (lift > 0 ? lift * 6 * dt * 6 : -9 * dt); c.y = Math.max(0, (c.y || 0) + c.v * dt); if (c.y === 0) c.v = 0; c.tilt = lerp(c.tilt || 0, clamp(c.y * 2, 0, 0.5) + sz * 0.06, dt * 5); }
  }
}
