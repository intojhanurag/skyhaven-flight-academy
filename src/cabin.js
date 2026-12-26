// The living cabin and its people. main.js loads this file only when a cabin is needed.
//   const cabin = await createCabin({ scene, acGroup, type, hooks });  cabin.update(dt, state);  cabin.setView(camera, 'window');  cabin.setVisible(inside);  cabin.status;  cabin.dispose()
// hooks: sound(name, options), say(who, text), camera (for the detail level of people outside), ground(x, z) (default: terrain.js)
import * as THREE from 'three';
import { groundHeight } from './terrain.js'; import * as L from './cabin/layout.js'; import { uni, inv } from './cabin/look.js'; import { createShell } from './cabin/shell.js'; import { createPeople } from './cabin/people.js'; import { createParts } from './cabin/parts.js'; import { Life } from './cabin/life.js'; import { Evac } from './cabin/evac.js'; import { createFlightDeck, clearWindows } from './cabin/flightdeck.js'; import { HEADSET } from './cabin/headset.js'; import { createSmall } from './cabin/small.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), PI = Math.PI, { F } = L;

/** Level frame under the aircraft: people and slides outside live here. It follows the aircraft until freeze(). */
function createFrame(scene, ac, hooks) {
  const group = new THREE.Group(), v = V(), f = V(), w = V(); group.name = 'cabin-outside'; scene.add(group); let frozen = false; const h = hooks.ground || groundHeight;
  const o = { group, freeze() { o.update(); frozen = true; }, get frozen() { return frozen; },
    update() { if (frozen) return; ac.updateWorldMatrix(true, false); ac.getWorldPosition(v); f.set(0, 0, -1).transformDirection(ac.matrixWorld); group.position.set(v.x, h(v.x, v.z), v.z); group.rotation.y = Math.atan2(-f.x, -f.z); group.updateMatrixWorld(true); },
    /** Height of the ground at a point of the frame. */
    floor(x, z) { const c = Math.cos(group.rotation.y), s = Math.sin(group.rotation.y); return h(group.position.x + x * c + z * s, group.position.z - x * s + z * c) - group.position.y; },
    pt(p) { return group.worldToLocal(ac.localToWorld(p)); }, toOut(p) { o.pt(p.pos); p.on = false; p.inside = false; p.pitch = p.roll = 0; w.copy(p.pos); }, dispose() { group.removeFromParent(); } };
  return o;
}
// lamp colour, lamp strips, reading lamps, emergency lamps, exit signs, floor path
const LIGHTS = { bright: [[16, 15, 13.4], 1, 0, 0, 0.55, 0], dim: [[4.6, 3.7, 2.7], 0.30, 0.8, 0, 0.6, 0], night: [[0.95, 1.05, 1.65], 0.09, 1.5, 0, 0.7, 0.25], emergency: [[0, 0, 0], 0, 0, 2.6, 1.6, 1], off: [[0, 0, 0], 0, 0, 0, 0, 0] };
const PLACES = ['window', 'aisle', 'galley', 'lav', 'door'], WSEAT = L.SEATS.findIndex((s) => s.x > 1.5 && Math.abs(s.z - L.ECO[14]) < 0.01);

export async function createCabin({ scene, acGroup, type, hooks = {} }) {
  const frame = createFrame(scene, acGroup, hooks), eye = V(), M = new THREE.Matrix4(), lights = []; scene.traverse((l) => { if (l.isDirectionalLight || l.isHemisphereLight) lights.push(l); }); const sun = lights.filter((l) => l.isDirectionalLight).sort((a, b) => b.intensity - a.intensity)[0], hemi = lights.find((l) => l.isHemisphereLight), d2 = V(); let day = 1;
  const outEye = () => { const c = hooks.camera; if (!c) return [eye.set(0, 8, 30), 1]; c.getWorldPosition(eye); acGroup.worldToLocal(eye); return [eye, Math.tan((c.fov || 60) * PI / 360) / 0.5774]; };
  if (type === 'c172') { const s = await createSmall({ acGroup, frame, hooks }); return { status: s.status, places: [], setView: s.setView, setVisible: s.setVisible, small: s, update(dt, st) { frame.update(); daylight(); s.update(dt, { ...st, night: 1 - day }, ...outEye()); }, dispose() { s.dispose(); frame.dispose(); } }; }

  const shell = await createShell(), group = shell.group; acGroup.add(group); group.updateMatrixWorld(true);
  const people = await createPeople(group, frame.group), deck = await createFlightDeck(acGroup, 'a320'), parts = createParts(shell, people), evac = new Evac({ acGroup, frame, ground: (x, z) => frame.floor(x, z), shell }), life = new Life({ people, shell, hooks, evac });
  const me = people.add(people.PILOT, 801, { yaw: 0, flags: 8, amt: 0, mirror: shell.mirror, keep: true, hidden: true, scale: 1 }); me.pos.set(-0.66, F, 12.30); me.yaw = PI + 0.25; me.pose('stand', 0); people.build();      // you, in the mirror of the lavatory
  // drawing order: the cabin is drawn after the world, on a clean depth buffer when the camera is inside
  let order = 1000; group.traverse((m) => { if (m.isMesh && !m.name.startsWith('p-') && !['puffs', 'water'].includes(m.name)) m.renderOrder = order++; }); let inside = false; const first = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)), shell.mat); first.renderOrder = 999; first.frustumCulled = false; first.name = 'clear-depth'; group.add(first); first.onBeforeRender = (r) => { if (inside) { r.state.buffers.depth.setMask(true); r.clearDepth(); } };
  const status = { ready: true, seated: 0, standing: 0, braced: 0, masksOn: 0, out: 0, total: 156, evacSeconds: 0, evacDone: false, slides: {}, injuredRisk: 0, closed: false, reason: '' };
  const look = { c: new THREE.Color(...LIGHTS.bright[0]), v: LIGHTS.bright.slice(1) }, e = new THREE.Euler(0, 0, 0, 'YXZ'), q = new THREE.Quaternion(), dir = V(), shake = { p: V(), v: V() }, hiddenOut = []; let nose = null, noseOf = null, headsets = null, place = 'aisle', gateDoor = 0, walk = 0, zoom = 1, viewed = false, clock = 0, state = {};
  function daylight() { const h = hemi ? hemi.intensity : 1.36; day = clamp((h - 0.28) / 1.0); uni.uSkyL.value.setRGB(2.3 * day + 0.012, 2.7 * day + 0.016, 3.2 * day + 0.03); if (sun) { d2.copy(sun.position).sub(sun.target.position).normalize(); const up = d2.y, warm = clamp(1 - up * 3.2); uni.uSkyL.value.lerp(new THREE.Color(2.6 * day, 1.75 * day, 1.35 * day), warm * 0.6); uni.uSunCol.value.copy(sun.color).multiplyScalar(up > 0 ? sun.intensity * 0.85 : 0); uni.uSunDir.value.copy(d2).transformDirection(M.copy(acGroup.matrixWorld).invert()); } }
  function lightStep(dt, name, s) { const t = LIGHTS[name] || LIGHTS.bright, k = 1 - Math.exp(-dt * (name === 'emergency' || name === 'off' ? 9 : 0.9)); look.c.lerp(new THREE.Color(...t[0]), k); look.v = look.v.map((x, i) => x + (t[i + 1] - x) * k); uni.uLamp.value.copy(look.c); [uni.uGlow.value, uni.uRead.value, uni.uEmer.value, uni.uSign.value, uni.uPath.value] = look.v; uni.uBelt.value += ((name === 'off' ? 0 : s.seatBelt ? 1 : 0) - uni.uBelt.value) * Math.min(1, dt * 12); uni.uMist.value = clamp(s.mist || 0); const f = s.fire || {}; uni.uFire.value.set(f.left ? 9 : 0, f.right ? 9 : 0, 0, 0); }
  // the parts of the outside that nobody can see from a cabin window
  const KEEP = /wing|engine|slat|flap|fairing|aileron|spoil|lip|pylon|hot|fan|blur|^airframe(paint|metal|lens)|skin/i; let outRoot = null;
  function outside(hide) { if (!hide) { for (const m of hiddenOut.splice(0)) m.visible = true; outRoot = null; return; } const r = acGroup.children[0]; if (r === outRoot) return; outside(false); outRoot = r; acGroup.traverse((m) => { if (m.isMesh && m.visible && !m.name.startsWith('p-')) { let n = m; while (n && n !== group && n !== acGroup) n = n.parent; if (n === group || KEEP.test(m.name) || KEEP.test(m.parent?.name || '')) return; m.visible = false; hiddenOut.push(m); } }); }
  const HEAVY = Object.entries(shell.parts).filter(([n]) => /^(seat|psu|bin|maskdoor|blind|path)/.test(n)).map(([, m]) => m);
  const spot = (n) => {
    if (n === 'window') { const s = L.SEATS[WSEAT]; return { p: V(s.x - 0.02, 1.21, s.z - 0.10), yaw: -1.13, pitch: -0.10 }; } if (n === 'aisle') return { p: V(0, 1.72, clamp(6.6 + walk, -9.6, 10.6)), yaw: 0, pitch: -0.13 }; if (n === 'galley') return { p: V(0, 1.70, 13.62), yaw: 0, pitch: -0.10 };
    if (n === 'lav') return { p: V(-0.60, 1.62, 12.36), yaw: 0.62, pitch: -0.42 }; const id = evac.on && evac.ex['1R'].ready && !evac.ex['1L'].ready ? 1 : -1; return evac.on ? { p: V(-id * 0.62, 2.12, -10.90), yaw: -id * 1.22, pitch: -0.46 } : { p: V(-id * 0.42, 1.66, -10.98), yaw: -id * 1.02, pitch: -0.20 };
  };
  // a fuel fire outside comes through the wall after about 60 s (the same time as in outcome.js); the first smoke is there before that. Water and an engine fire: no smoke from here
  let burn = null; const mine = {}; function smokeIn(s) { burn = s.fuelFire && s.stopped ? burn ?? s.time : null; const k = burn === null ? 0 : clamp((s.time - burn - 45) / 45) * 0.95; return k > (s.smoke || 0) ? Object.assign(mine, s, { smoke: k, smokeSource: 'cabin', wall: true }) : s; }
  // normal depth when the camera is inside. Not in the lavatory: its mirror needs the pixel tests
  let nearZ = false; function depthMode(on) { if (on === nearZ) return; nearZ = on; group.traverse((m) => { const t = m.material; if (!t?.uniforms?.uNear || !!t.defines.NEAR === on) return; if (on) t.defines.NEAR = 1; else delete t.defines.NEAR; t.needsUpdate = true; }); }
  const cabin = {
    status, places: PLACES, get place() { return place; }, shell, uni, people, life, evac, parts, deck, frame,
    update(dt, s) {
      dt = Math.min(dt, 0.1); state = s = smokeIn(s); clock += dt; uni.uTime.value = clock; frame.update(); inv.value.copy(acGroup.matrixWorld).invert(); daylight(); lightStep(dt, s.light, s);
      life.mySeat = inside && place === 'window' ? WSEAT : -1; const ms = L.SEATS[WSEAT]; if (life.mySeat < 0 && !life.pax[WSEAT].up && !life.pax[WSEAT].gone) life.pax[WSEAT].p.hidden = !life.pax[WSEAT].here; void ms;
      life.update(dt, s); evac.update(dt, 1 - day); const g = s.g || { x: 0, y: 1, z: 0 }, T = s.turbulence || 0;
      shake.v.x += (-shake.p.x * 90 - g.x * 1.6 - shake.v.x * 13) * dt; shake.v.y += (-shake.p.y * 90 - (g.y - 1) * 2.4 - shake.v.y * 13 + (Math.random() - 0.5) * T * 22) * dt; shake.v.z += (-shake.p.z * 90 - g.z * 1.6 - shake.v.z * 13) * dt; shake.p.addScaledVector(shake.v, dt); shake.p.clampScalar(-0.09, 0.09);
      const gate = ['boarding', 'gate'].includes(s.phase) && s.stopped && !s.enginesRunning && !evac.on; if (gateDoor !== (gate ? 1 : 0) && !evac.on) { gateDoor = clamp(gateDoor + (gate ? dt : -dt) / 3); const D = evac.move(gateDoor, -1).elements; shell.parts['door-1L'].position.set(D[12], F, L.DOORS['1L'].z + D[14]); } parts.T.bridge.visible = inside && gateDoor > 0.01 && !evac.on;
      const on = inside || evac.on; group.visible = on; const E = inside ? uni.uCam.value : outEye()[0]; if (inside) zoom = zoom || 1;
      if (on) { parts.update(dt, life, s, E, s.onWater && s.stopped ? { max: F + 0.75 } : null); if (inside) shell.lod(uni.uCam.value.z, dir.z > 0 ? 1 : -1, viewed && Math.abs(dir.z) < 0.6, place === 'lav'); }
      const far = !inside && outEye()[0].length() > 90, front = life.crew.filter((a) => a.pilot); headsets ??= front.map((a) => HEADSET(people, a.p, group.parent)); if (acGroup.children[0] !== noseOf) { nose?.dispose(); nose = clearWindows(acGroup); noseOf = acGroup.children[0]; } for (const a of front) if (!evac.on || (a.p.on && !a.p.inside && !a.out)) a.p.hidden = inside || deck.on || far || !!a.lost; if (nose) nose.group.visible = !inside && !deck.on && !far;
      const lav = inside && place === 'lav'; me.hidden = !lav; depthMode(inside && !lav); if (lav !== cabin.lav) shell.inLav((cabin.lav = lav)); if (!lav) uni.uMir.value = inside ? 0 : -1; const near = (p) => Object.values(L.DOORS).some((d) => Math.abs(p.pos.z - d.z) < 1.6); people.draw(dt, E, inside ? zoom * (s.masks ? 1.2 : 1) : outEye()[1], inside && viewed && !lav ? dir : null, { in: lav ? (p) => p === me : inside ? true : evac.on ? near : false, out: !lav }); deck.update(dt, { ...s, night: 1 - day }); headsets.forEach((h, i) => { h.update(); h.mesh.visible = !front[i].p.hidden && front[i].p.on && !front[i].p.inside; });
      let seated = 0, standing = 0, braced = 0, masks = 0; for (const a of life.pax) { if (!a.here || a.gone || a.out) continue; if (a.up) standing++; else seated++; if (a.p.name === 'brace' || a.p.name === 'braceLow') braced++; if (a.p.mask) masks++; }
      Object.assign(status, { seated, standing, braced, masksOn: masks, out: evac.out, total: evac.on ? evac.total : life.pax.filter((a) => a.here && !a.gone).length + life.crew.length, evacSeconds: evac.done ? evac.secsEnd : evac.on ? evac.t : 0, evacDone: !!evac.done, injuredRisk: life.risk, closed: life.nLost > 0, reason: life.nLost > 0 ? 'Cabin not reachable' : '' }); if (status.closed && inside) cabin.setVisible(false); for (const x of Object.values(evac.ex)) status.slides[x.id] = x.k;
    },
    /** Puts the camera at a place: a name, or { p, yaw, pitch } in aircraft space. yaw, pitch: look around. */
    setView(cam, where = place, yaw = 0, pitch = 0) {
      const o = typeof where === 'string' ? (PLACES.includes(where) ? spot(where) : null) : where; if (!o) return false; if (typeof where === 'string') { if (where !== place && inside) { const lv = life.lav['lav-left']; if (where === 'lav') { lv.busy ??= 'you'; lv.goal = 0; life.sound('lav-door'); lv.locked = true; } else if (place === 'lav' && lv.busy === 'you') { life.sound('lav-flush'); lv.busy = null; lv.locked = false; } } place = where; }
      acGroup.updateWorldMatrix(true, false); inv.value.copy(acGroup.matrixWorld).invert(); zoom = Math.tan(cam.fov * PI / 360) / 0.5774; cam.position.copy(o.p).add(shake.p); uni.uCam.value.copy(cam.position); e.set(clamp(o.pitch + pitch, -1.4, 1.4), o.yaw + yaw, 0); q.setFromEuler(e); dir.set(0, 0, -1).applyQuaternion(q); dir.a = Math.min(1.5, Math.atan(Math.tan(cam.fov * PI / 360) * Math.hypot(1, cam.aspect)) + 0.1); viewed = true; acGroup.localToWorld(cam.position); acGroup.getWorldQuaternion(cam.quaternion).multiply(q); return true;
    },
    /** Next or previous place (left and right arrow). */
    step(n) { return PLACES[(PLACES.indexOf(place) + n + PLACES.length) % PLACES.length]; }, walk(m) { walk = clamp(walk + m, -16.2, 4.0); },
    setVisible(on) { on &&= !status.closed; if (on !== inside) { inside = on; uni.uNear.value = on ? 1 : 0; for (const m of HEAVY) m.visible = on; if (on) shell.reset(); if (!on) viewed = false; group.visible = on || evac.on; } outside(on); },
    dispose() { outside(false); first.geometry.dispose(); first.material.dispose(); nose?.dispose(); headsets?.forEach((h) => h.dispose()); evac.dispose(); parts.dispose(); deck.dispose(); people.dispose(); group.removeFromParent(); shell.dispose(); frame.dispose(); },
  };
  cabin.setVisible(false); return cabin;
}
