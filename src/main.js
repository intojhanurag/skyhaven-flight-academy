// Skyhaven Flight Academy: game loop, session, input, cameras, on-screen panels, multiplayer client.
import * as THREE from 'three';
import { createWorld } from './world.js';
import { createAircraftModel } from './models.js';
import { createPanel } from './instruments.js';
import { createAudio } from './audio.js';
import { createEffects } from './effects.js';
import { createRescue } from './rescue.js';
import { Aircraft, Weather, wrap180, wrap360 } from './physics.js';
import { Autopilot, AIPilot } from './autopilot.js';
import { ATC, Monitor, Callouts, Cabin, Tcas, flyTraffic, buildWarnings } from './monitor.js';
import { createOutcome, recordFlight } from './outcome.js';
import { freeFailure, WEATHER, TIMES, START, LESSONS, EMERGENCIES, EXAMS, switchList, checklists, smartHint, examFinished, byId, routeList } from './scenarios.js';
import { AIRCRAFT, KT, FT, NM } from './aircraft-data.js';
import { ROUTES } from './flightplan-data.js';
import { SITES } from './airports.js';
import { AIRPORT, approachGeometry, onRunway, insideRunwayArea, surfaceAt } from './airport.js';
import { groundHeight, frame as activeFrame } from './terrain.js';
import { frame as site, MSL_OFFSET } from './terrain.js';   // route: from here four lines
import { activate, rebaseThing } from './route-flight.js';
import { placeOf } from './nav.js';
import { openRoute, startRoute, altimeter, moveRoute, routeStep, routeEnter, routeData, routePanel, takeOver, swapSession, swapYaw, netIn, netOut, moveState, towerName, stopCall, closeRoute } from './route-session.js';
import { store, initMenu, showMenu, hideMenu, menuOpen, showModal, closeModal, modalOpen, debriefHTML, pauseHTML } from './ui.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const toward = (v, t, m) => (Math.abs(t - v) <= m ? t : v + Math.sign(t - v) * m);
const pad3 = (n) => String(Math.round(wrap360(n)) % 360).padStart(3, '0');

const DEG = Math.PI / 180;
const calm = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const easeOut = (k) => 1 - (1 - k) ** 3;
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

// ---------------------------------------------------------------------------- loading screen (markup and tips are in index.html)
const loadUI = {
  steps: ['Building the world', 'Preparing the aircraft', 'Preparing the cockpit', 'Starting the sound'],
  /** Shows step i, then lets the browser draw it before the next heavy build starts. */
  async step(i) {
    const el = $('loadStep'); if (el) el.textContent = this.steps[i];
    performance.mark('sky:step' + i);   // start-up times: performance.getEntriesByType('mark')
    await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 90); });
    performance.mark('sky:step' + i + ':drawn');
  },
  /** When the first picture is on the screen: the ink goes (the wordmark stands over the hero scene), then the screen goes. */
  done() {
    performance.mark('sky:ready');
    window.dispatchEvent(new Event('sky:loaded'));
    const out = () => { const el = $('loading'); if (!el || el.classList.contains('ready')) return; el.classList.add('ready'); setTimeout(() => el.classList.add('out'), 700); setTimeout(() => el.remove(), 1150); };
    const wait = () => (firstFrame ? setTimeout(out, 120) : requestAnimationFrame(wait));
    wait(); setTimeout(out, 2500);   // a hidden tab draws no frames: do not wait for ever
  },
};
let firstFrame = false;

// ---------------------------------------------------------------------------- engine
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.3, 90000);
await loadUI.step(0);
const skyWorld = createWorld(scene, renderer, { park: (...a) => parkSite(...a) });   // route-world: parked aircraft at the other airports
let world = skyWorld;   // or the world of a real airport (src/real/)
/** Shows another world (null = Skyhaven), or the one that `w()` builds. A hidden world keeps its fog and sky light. */
function useWorld(w) {
  if ((w || skyWorld) === world) return;
  world.group.visible = false;
  world.kept = { fog: scene.fog, environment: scene.environment, environmentIntensity: scene.environmentIntensity };
  world = typeof w === 'function' ? w() : w || skyWorld;
  world.group.visible = true;
  Object.assign(scene, world.kept);
  parkedGroup.visible = world === skyWorld;
}
const env = { focus: new THREE.Vector3(), hour: 13.5, visibility: 40000, cloudCover: 0.15, cloudBase: 1500, cloudTop: 2100, rain: 0, lightning: false, windDir: 90, windKt: 5, time: 0, onThunder: (d) => { if (S) audio.event('thunder', d); flash(S ? 0.35 : 0.16); } };


await loadUI.step(1);
// Parked scenery aircraft (do not move).
const parked = [], parkedGroup = new THREE.Group();
scene.add(parkedGroup);
// route-world: start. Each airport of the Skyhaven world has its own parked aircraft. `parked` (collision, fake shadows) always holds those of the active airport.
const parkedAt = { VSKH: [] };
/** world.js calls this when it has built an airport. group: its place in the scene, runway on the X axis. */
function parkSite(id, def, look, group) {
  if (id === 'VSKH') return;
  const liv = [['#ffffff', '#1f6f8b'], ['#f6f3ea', '#b5482a'], ['#ffffff', '#2e4a7d'], ['#ffffff', '#3b7a3a']], list = parkedAt[id] = [];
  const put = (type, x, z, hdg, i) => {
    const m = createAircraftModel(type, { lowDetail: true, livery: { primary: liv[i % 4][0], accent: liv[i % 4][1] }, reg: 'VT-' + 'RMVN'[i % 4] + 'KLPTW'[i % 5] + 'ABCDEF'[i % 6] });
    m.position.set(x, AIRCRAFT[type].cgHeight, z); m.rotation.y = -hdg * Math.PI / 180;
    group.add(m); list.push({ x, z, r: type === 'a320' ? 19 : 6, type, hdg });
  };
  def.gates.forEach((g, i) => { if (i === 0 || i === 2 || i === 4) put('a320', g.x, g.z, g.hdg, i); });      // the other gates are free for you
  ['G2', 'G3'].forEach((k, i) => def.stands[k] && put('c172', def.stands[k].x, def.stands[k].z, def.stands[k].hdg, i + 1));
  (look.planes || []).forEach((q, i) => put(q[3], q[0], q[1], q[2], i + 2));
}
/** Once per frame: the parked aircraft of the active airport count for collisions; the group of Skyhaven stands at its place in the active frame. */
let parkedId = 'VSKH';
function followFrame() {
  const id = activeFrame.id; if (id === parkedId) return;
  parkedId = id; parked.splice(0, parked.length, ...(parkedAt[id] || []));
  const p = placeOf(activeFrame, SITES.VSKH.frame); parkedGroup.position.set(p.x, p.y, p.z); parkedGroup.rotation.y = p.ry; parkedGroup.visible = world === skyWorld && Math.hypot(p.x, p.z) < 60000;
}
// route-world: end
{
  const liv = [['#ffffff', '#c8102e'], ['#ffffff', '#00539f'], ['#f4f4f4', '#f39200'], ['#ffffff', '#0a7d4f'], ['#fafafa', '#5b2d8e'], ['#ffffff', '#1c1c1c']];
  AIRPORT.gates.forEach((g, i) => {
    if (i === 3) return; // leave one gate free
    const m = createAircraftModel('a320', { lowDetail: true, livery: { primary: liv[i][0], accent: liv[i][1] }, reg: 'VT-S' + 'ABCDEF'[i] + 'X' });
    m.position.set(g.x, AIRCRAFT.a320.cgHeight, g.z); m.rotation.y = -g.hdg * Math.PI / 180;
    parkedGroup.add(m); parked.push({ x: g.x, z: g.z, r: 19, type: 'a320', hdg: g.hdg });
  });
  ['G2', 'G4'].forEach((k, i) => {
    const g = AIRPORT.stands[k];
    const m = createAircraftModel('c172', { lowDetail: true, livery: { primary: '#ffffff', accent: i ? '#0a5fa8' : '#a11d21' }, reg: 'VT-SK' + 'BC'[i] });
    m.position.set(g.x, AIRCRAFT.c172.cgHeight, g.z); m.rotation.y = -g.hdg * Math.PI / 180;
    parkedGroup.add(m); parked.push({ x: g.x, z: g.z, r: 6, type: 'c172', hdg: g.hdg });
  });
  parkedAt.VSKH.push(...parked);   // route-world
}
// Ground shadow: a soft plan-form of the aircraft (nose at the top of the canvas).
function shadowTexture(type) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const poly = (p) => { for (const m of [1, -1]) { g.beginPath(); p.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](128 + m * x, y)); g.fill(); } };
  g.filter = 'blur(5px)'; g.fillStyle = '#000';
  if (type === 'a320') { g.beginPath(); g.ellipse(128, 128, 15, 116, 0, 0, 7); g.fill(); poly([[0, 86], [118, 150], [118, 164], [0, 140]]); poly([[0, 212], [46, 238], [46, 247], [0, 238]]); poly([[36, 92], [50, 92], [50, 128], [36, 128]]); }
  else { g.beginPath(); g.ellipse(128, 128, 14, 116, 0, 0, 7); g.fill(); poly([[0, 62], [118, 66], [118, 104], [0, 110]]); poly([[0, 216], [42, 220], [42, 244], [0, 246]]); }
  return new THREE.CanvasTexture(c);
}
const shadowTex = { c172: shadowTexture('c172'), a320: shadowTexture('a320') };
const shadowGeo = new THREE.PlaneGeometry(1, 1);
const shadowMat = (type) => new THREE.MeshBasicMaterial({ map: shadowTex[type], transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
function shadowMesh(mat) { const m = new THREE.Mesh(shadowGeo, mat); m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 2; scene.add(m); return m; }
const shadow = shadowMesh(shadowMat('c172'));    // the player aircraft, or the hero aircraft behind the menu
const shadow2 = shadowMesh(shadowMat('c172'));   // second aircraft of a hero shot
/** Puts a fake shadow under an aircraft. Not used when the world draws real shadow maps. */
function castFake(mesh, type, x, z, hdg, agl, cover) {
  mesh.visible = !renderer.shadowMap.enabled && !world.isNight && agl < 150;
  if (!mesh.visible) return;
  // the shadow moves away from the aircraft with height, opposite to the sun
  const sd = world.sunDir, k = Math.min(3, 1 / Math.max(sd.y, 0.2)) * agl, d = AIRCRAFT[type].dims;
  mesh.position.set(x - sd.x * k, 0, z - sd.z * k);
  mesh.position.y = groundHeight(mesh.position.x, mesh.position.z) + 0.12;
  if (mesh.material.map !== shadowTex[type]) mesh.material.map = shadowTex[type];
  mesh.scale.set(d.span * 1.06, d.length * 1.06, 1);
  mesh.rotation.z = -hdg * DEG;
  mesh.material.opacity = 0.42 * clamp(1 - agl / 150, 0, 1) * clamp(1.4 - cover, 0.25, 1) * clamp(sd.y * 5 + 0.35, 0.35, 1);
}
// parked aircraft: static fake shadows (two shared materials)
const parkedShadowMat = { c172: shadowMat('c172'), a320: shadowMat('a320') };
const parkedShadows = parked.map((p) => { const m = shadowMesh(parkedShadowMat[p.type]); const d = AIRCRAFT[p.type].dims; m.position.set(p.x, 0.12, p.z); m.scale.set(d.span * 1.06, d.length * 1.06, 1); m.rotation.z = -p.hdg * DEG; return m; });
function updateParkedShadows() {
  const on = !renderer.shadowMap.enabled && !world.isNight && world === skyWorld && parkedId === 'VSKH';   // route-world
  const op = 0.42 * clamp(1.4 - env.cloudCover, 0.25, 1) * clamp(world.sunDir.y * 5 + 0.35, 0.35, 1);
  parkedShadowMat.c172.opacity = parkedShadowMat.a320.opacity = op;
  if (parkedShadows[0].visible !== on) for (const m of parkedShadows) m.visible = on;
}

await loadUI.step(2);
const panel = createPanel($('panel'));
await loadUI.step(3);
const audio = createAudio();
// accidents: fire, smoke, sparks, wreck (effects.js) and the fire service (rescue.js). Made before the first picture: the number of lights must not change later
const place = { env, get world() { return world; } }, fx = createEffects({ scene, renderer, camera, getWorld: () => place, hooks: { audio, flash, ownFloat: true } });
const rescue = createRescue({ scene, getWorld: () => place, fx, hooks: { audio, camera } });

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  panel.resize?.();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------- screen effects
/** Shows the scene again from black (or from a dark level `from`) in `ms`. Never waits: the picture below is live at once. */
function fadeFrom(from, ms) { const f = $('fade'); f.style.transition = 'none'; f.style.opacity = from; void f.offsetWidth; f.style.transition = `opacity ${ms}ms ease-out`; f.style.opacity = 0; }
/** Short dip to black; `fn` changes the scene while it is hidden. */
let dipT = 0;
/** Forgets a scene change that has not happened yet; the scene comes back from the dip. */
function cancelDip() { if (!dipT) return; clearTimeout(dipT); dipT = 0; const f = $('fade'); f.style.transition = 'opacity 200ms ease-out'; f.style.opacity = 0; }
function dip(fn) {
  const f = $('fade'); f.style.transition = 'opacity 200ms ease-out'; f.style.opacity = 1;
  clearTimeout(dipT); dipT = setTimeout(() => { dipT = 0; fn(); f.style.transition = 'opacity 480ms ease-out'; f.style.opacity = 0; }, 210);
}
/** The end of a flight: one serious line in the centre (kind: good, bad, caution). */
function moment(kind, title, sub) { $('momentT').textContent = title; $('momentS').textContent = sub || ''; $('moment').className = 'ui on ' + kind; }
function clearMoment() { $('moment').className = 'ui'; delete document.documentElement.dataset.fx; }
const primer = {
  left: 0,   // seconds of flying time: the clock starts with the first frame of the flight and stops in a pause
  show(secs) { $('primer').classList.add('on'); this.left = secs; },
  tick(dt) { if (this.left > 0 && (this.left -= dt) <= 0) this.hide(); },
  hide() { this.left = 0; $('primer').classList.remove('on'); },
  get on() { return $('primer').classList.contains('on'); },
};
const FLY_KEYS = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);   // the keys of the primer: the first one used closes it
/** The first whole sentences of a text, up to about `max` characters. It never cuts a sentence. */
function lead(text, max = 90) {
  let out = '';
  for (const m of text.match(/[^]+?(?:[.!?]+(?=\s|$)|$)/g) || []) { if (out && (out + m).length > max) break; out += m; }
  return out.trim();
}
const speakMs = (text) => clamp(700 + text.length * 62, 1500, 14000);   // about how long the voice needs

// ---------------------------------------------------------------------------- idle hero scene (behind the menu)
// One real aircraft in good light and a slow long-lens camera. The aircraft sits in the right half of the frame:
// the left 45 % stays calm (sky, ground) for the menu headline. The menu sends "sky:menu" on every page change.
const SPOT = {
  thr: { x: -1466, z: 0, hdg: 90 },                     // on the runway 09 numbers
  queue: { x: -1440, z: 150, hdg: 0 },                  // taxiway A1, in the line for runway 09
  air: { cx: 0, cz: 100, r: 2400, alt: 380, v: 78 },    // a wide circle over the airfield
};
// az: camera bearing from the nose (degrees, + = right side). dist, look: in wing spans. up, lead: in aircraft lengths. h: camera height above the ground in metres [A320, C172].
// The camera aims at the aircraft; the picture then moves sideways, so that the outline is centred at 71 % of the width (FRAME).
// dist is the shortest distance: hero.fit() goes back until the whole outline is inside FRAME.
// sway: slow orbit in degrees, one cycle in `per` seconds.
// The ground shots follow the approved menu scenes: the aircraft on the runway 09 numbers, a low camera that looks west
// (into the evening light), the runway stripes on the calm left side.
const DAY = 13.5, DUSK = 18.6, NIGHT = 22.5;
const HEAD = { wx: 'clear', spot: 'thr', az: -14, dist: 1.35, h: [5.0, 1.9], look: 0.115, fov: 45, sway: 2.5, per: 90, landing: true, strobe: true };   // from the front
const SIDE = { ...HEAD, az: -44, dist: 1.25 };                                                                                                                      // front quarter
const NIGHT_SIDE = { ...SIDE, ac: 'a320', hour: NIGHT, az: -58 };
const SHOTS = {
  home: { ac: 'c172', hour: DUSK, ...HEAD, dist: 1.7 },
  school: { ac: 'c172', hour: DUSK, ...SIDE, dist: 1.3 },
  lessons: { ac: 'c172', hour: DAY, ...SIDE, az: -58, dist: 1.5 },
  exams: { ac: 'c172', hour: DAY, ...SIDE, az: -30 },
  watch: { ac: 'a320', hour: DUSK - 0.5, wx: 'clear', spot: 'air', az: -150, dist: 2.3, up: 0.14, lead: 0.2, fov: 34, sway: 4, per: 60 },
  fly: { ac: 'a320', hour: DUSK, ...SIDE, az: -34 },
  emergencies: NIGHT_SIDE, logbook: NIGHT_SIDE,
  // two aircraft in the line for the runway: the trainer first, the airliner behind it
  multi: { ac: 'a320', hour: DUSK, ...HEAD, spot: 'queue', pair: { a320: [0, 0], c172: [0, -56] }, az: -3.6, dist: 2.8, h: [6, 6], fov: 34, sway: 1.2, landing: false, strobe: false, low: 0.82 },
};
SHOTS.onboard = SHOTS.controls = SHOTS.home; SHOTS.brief = SHOTS.fly;
const FRAME = { x: 0.71, w: 0.495, top: 0.24, low: 0.74 };   // shares of the screen: outline centre, largest width (46 % to 96 %), highest and lowest point
// start of the label line (aircraft axes: right, up, back). c172: behind the spinner. a320: the forward door. x is for the side that the camera sees.
const LABEL = { c172: [0.4, 0.1, -1.4], a320: [1.95, 0.5, -11.9] };
const RAYS = Array.from({ length: 128 }, (_, i) => { const y = 1 - (2 * i + 1) / 128, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [r * Math.cos(a), y, r * Math.sin(a)]; });
const outlines = new WeakMap();
/** The outermost solid points of an aircraft in 128 directions (lamps, glass and the propeller disc do not count): its outline in any view. */
function outline(model) {
  const root = model.children[0]; let pts = outlines.get(root); if (pts) return pts;
  pts = RAYS.map(() => new THREE.Vector3()); outlines.set(root, pts);
  const far = RAYS.map(() => -Infinity), inv = new THREE.Matrix4(), m = new THREE.Matrix4(), v = new THREE.Vector3();
  model.updateWorldMatrix(true, true); inv.copy(model.matrixWorld).invert();
  root.traverseVisible((o) => {
    const p = o.isMesh && !o.material.transparent && o.geometry.attributes.position; if (!p) return;
    m.multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < p.count; i++) {
      const { x, y, z } = v.fromBufferAttribute(p, i).applyMatrix4(m);
      for (let k = 0; k < 128; k++) { const r = RAYS[k], d = x * r[0] + y * r[1] + z * r[2]; if (d > far[k]) { far[k] = d; pts[k].set(x, y, z); } }
    }
  });
  return pts;
}
// Menu only, at night: the moon is the cool key light above the front quarter, and one apron lamp is the warm rim light behind the tail, so that the aircraft reads
// against the dark field. No new lights: another number of lights compiles every material again, a stop of seconds. The world sets both lights again in each frame.
const nightKey = scene.getObjectsByProperty('isDirectionalLight', true).find((l) => l.color.getHex() === 0x8fa8ff), nightRim = scene.getObjectByProperty('isPointLight', true), rimHome = nightRim?.position.clone();
const hero = {
  camera, probe: new THREE.PerspectiveCamera(), dist: 0, framed: null, ax: -1, ay: -1,
  models: {}, crafts: [], cur: null, want: null, shot: null, on: true,
  pos: new THREE.Vector3(), tgt: new THREE.Vector3(), fov: 30,                      // the camera now
  fromPos: new THREE.Vector3(), fromTgt: new THREE.Vector3(), fromFov: 30, t0: -1e9,   // eased camera change
  model(type) {
    if (!this.models[type]) {
      const m = this.models[type] = createAircraftModel(type, { reg: AIRCRAFT[type].reg, livery: type === 'a320' ? { primary: '#ffffff', accent: '#0b3d91' } : { primary: '#ffffff', accent: '#b3261e' } });
      m.rotation.order = 'YXZ'; m.visible = false; scene.add(m);
    }
    return this.models[type];
  },
  /** detail of "sky:menu": { page, arg, aircraft, wx, time }. Missing values: the page's own default. */
  request(d = {}) {
    const page = Object.hasOwn(SHOTS, d.page) ? d.page : 'home', sh = SHOTS[page];
    this.want = { page, ac: Object.hasOwn(AIRCRAFT, d.aircraft) ? d.aircraft : sh.ac, wx: Object.hasOwn(WEATHER, d.wx) ? d.wx : sh.wx, hour: Object.hasOwn(TIMES, d.time) ? TIMES[d.time].hour : sh.hour };
    if (!S) this.apply(false);
  },
  apply(cut) {
    const w = this.want, c = this.cur, sh = SHOTS[w.page];
    cancelDip();   // every new request replaces the one that waits, also when it asks for what is on the screen now
    if (c && c.page === w.page && c.ac === w.ac && c.wx === w.wx && c.hour === w.hour) return;
    // the same aircraft in the same place and light: the camera glides. Anything else: a short dip to black.
    const glide = !cut && c && c.ac === w.ac && c.wx === w.wx && c.hour === w.hour && SHOTS[c.page].spot === sh.spot && !SHOTS[c.page].pair === !sh.pair && Math.abs(SHOTS[c.page].az - sh.az) < 100;
    const swap = () => {
      if (S || this.want !== w) return;
      this.cur = w; this.shot = sh;
      for (const t in this.models) this.models[t].visible = false;
      const sp = SPOT[sh.spot], types = sh.pair ? Object.keys(sh.pair) : [w.ac];
      this.crafts = types.map((type) => {
        const o = sh.pair ? sh.pair[type] : [0, 0], m = this.model(type);
        m.visible = this.on;
        return { type, model: m, x: (sp.x ?? 0) + o[0], z: (sp.z ?? 0) + o[1], y: AIRCRAFT[type].cgHeight, hdg: sp.hdg ?? 0, st: { engines: [{}, {}], lights: {}, gearComp: [0, 0, 0], propAngle: 0 } };
      });
      const W = WEATHER[w.wx];
      Object.assign(env, { hour: w.hour, visibility: W.visibility, cloudCover: W.cloudCover, cloudBase: W.cloudBase, cloudTop: W.cloudTop, rain: W.rain, lightning: W.lightning, windDir: W.windDir, windKt: W.windKt });
      if (glide && !calm) { this.fromPos.copy(this.pos); this.fromTgt.copy(this.tgt); this.fromFov = this.fov; this.t0 = performance.now(); } else this.t0 = -1e9;
    };
    if (glide || cut || !c) swap(); else { this.label(null); dip(swap); }
  },
  show(on) { this.on = on; for (const c of this.crafts) c.model.visible = on; if (!on) { shadow2.visible = false; cancelDip(); this.label(null); if (rimHome) nightRim.position.copy(rimHome); } },
  /** Puts `cam` where the shot wants it: bearing `b` (radians), distance `d`. Position in vT, target in vA. */
  place(sh, b, d) {
    const c = this.crafts[0], L = AIRCRAFT[c.type].dims.length, fw = c.hdg * DEG, lead = (sh.lead || 0) * L, flying = SPOT[sh.spot].r > 0;
    vT.set(c.x + Math.sin(b) * d, flying ? c.y + sh.up * L : groundHeight(c.x, c.z) + sh.h[c.type === 'a320' ? 0 : 1], c.z - Math.cos(b) * d);
    vA.set(c.x + Math.sin(fw) * lead, flying ? c.y : groundHeight(c.x, c.z) + sh.look * AIRCRAFT[c.type].dims.span, c.z - Math.cos(fw) * lead);
  },
  /** The outline of all aircraft of the shot on the screen of `cam`: [left, right, top, bottom], shares of the screen. */
  bounds(cam) {
    cam.updateMatrixWorld(); let l = 9, r = -9, t = 9, b = -9;
    for (const c of this.crafts) for (const p of outline(c.model)) { vF.copy(p).applyMatrix4(c.model.matrixWorld).project(cam); const x = (vF.x + 1) / 2, y = (1 - vF.y) / 2; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
    return [l, r, t, b];
  },
  /** The shortest distance (from the shot's own) with the whole outline inside FRAME, at the centre and at both ends of the sway. */
  fit(sh) {
    const p = this.probe, c = this.crafts[0], span = AIRCRAFT[c.type].dims.span;
    p.fov = sh.fov; p.aspect = camera.aspect; p.near = camera.near; p.far = camera.far; p.updateProjectionMatrix();
    const fits = (d) => [-1, 0, 1].every((k) => {
      this.place(sh, (c.hdg + sh.az + (calm ? 0 : k * sh.sway)) * DEG, d * span * (calm ? 1 : 0.97)); p.position.copy(vT); p.lookAt(vA);
      const [l, r, t, b] = this.bounds(p); return r - l <= FRAME.w && t >= FRAME.top && b <= (sh.low || FRAME.low);
    });
    let d = sh.dist; while (d < 9 && !fits(d)) d *= 1.02;
    return d;
  },
  /** Tells the menu (css/menu.css, ui.js) where the label line starts: --ax and --ay on #menu, the event "sky:anchor" when it moves. null: no line now. */
  label(c) {
    const el = $('menu'); let on = false;
    if (c) {
      const o = LABEL[c.type], az = Math.atan2(camera.position.x - c.x, c.z - camera.position.z) - c.hdg * DEG;
      vF.set(o[0] * (Math.sin(az) < 0 ? -1 : 1), o[1], o[2]).applyMatrix4(c.model.matrixWorld).project(camera);
      on = vF.z < 1 && Math.abs(vF.x) < 1 && Math.abs(vF.y) < 1;
    }
    if (!on) { if (el.dataset.anchor) { delete el.dataset.anchor; this.ax = -1; window.dispatchEvent(new CustomEvent('sky:anchor')); } return; }
    const x = (vF.x + 1) / 2 * window.innerWidth, y = (1 - vF.y) / 2 * window.innerHeight, moved = this.ax < 0 || Math.hypot(x - this.ax, y - this.ay) > 1;
    if (!moved) return;
    this.ax = x; this.ay = y; el.style.setProperty('--ax', x.toFixed(1) + 'px'); el.style.setProperty('--ay', y.toFixed(1) + 'px'); el.dataset.anchor = '1';
    window.dispatchEvent(new CustomEvent('sky:anchor'));
  },
  /** Back from a flight: the menu scene returns from black. */
  resume() { this.show(true); this.cur = null; if (this.want) this.apply(true); fadeFrom(1, 600); },
  frame(dt) {
    const sh = this.shot; if (!sh) return;
    const now = performance.now(), t = now / 1000, sp = SPOT[sh.spot], flying = sp.r > 0;
    // ---- aircraft: lights on, engines turning
    this.crafts.forEach((c, i) => {
      const jet = c.type === 'a320', st = c.st, m = c.model;
      if (flying) {
        const a = t * sp.v / sp.r, bank = Math.atan(sp.v * sp.v / (9.81 * sp.r));
        c.x = sp.cx + sp.r * Math.sin(a); c.z = sp.cz - sp.r * Math.cos(a); c.y = sp.alt; c.hdg = a / DEG + 90;
        m.rotation.set(3 * DEG, -c.hdg * DEG, -bank);
      } else m.rotation.set(0, -c.hdg * DEG, 0);
      m.position.set(c.x, c.y, c.z); m.updateWorldMatrix(false, false);
      st.time = t; st.night = world.isNight; st.gear = flying ? 0 : 1; st.flaps = 0;
      st.propRpm = flying ? 2300 : 1000; st.propAngle = (st.propAngle + dt * st.propRpm * 0.1047) % 6283.2;
      for (const e of st.engines) { e.n = jet ? (flying ? 0.8 : 0.21) : st.propRpm / 2700; e.running = true; }
      const L = st.lights; L.beacon = L.nav = L.cabin = true; L.taxi = !flying; L.strobe = flying || !!sh.strobe; L.landing = flying || !!sh.landing;
      m.userData.update?.(st, dt);
      castFake(i ? shadow2 : shadow, c.type, c.x, c.z, c.hdg, flying ? sp.alt : 0, env.cloudCover);
    });
    if (this.crafts.length < 2) shadow2.visible = false;
    // ---- camera: where this shot wants it now
    const c = this.crafts[0], k = calm ? 0 : 1;
    const b = (c.hdg + sh.az + k * sh.sway * Math.sin(t * 6.2832 / sh.per)) * DEG;
    // a new shot, another screen shape or the detailed model that has just loaded: find the distance again, then ease to it
    const key = [camera.aspect, ...this.crafts.map((o) => o.model.children[0].id)].join(), isNew = this.framed !== this.cur;
    if (isNew || key !== this.key) { this.key = key; this.framed = this.cur; this.far = this.fit(sh); if (isNew || calm) this.dist = this.far; }
    this.dist += (this.far - this.dist) * (1 - Math.exp(-dt * 8));
    const span = AIRCRAFT[c.type].dims.span, d = this.dist * span * (1 + k * 0.03 * Math.sin(t * 6.2832 / (sh.per * 0.63)));
    this.place(sh, b, d);
    const kb = clamp((now - this.t0) / 520, 0, 1);
    if (kb < 1) { const e = easeInOut(kb); this.pos.lerpVectors(this.fromPos, vT, e); this.tgt.lerpVectors(this.fromTgt, vA, e); this.fov = this.fromFov + (sh.fov - this.fromFov) * e; }
    else { this.pos.copy(vT); this.tgt.copy(vA); this.fov = sh.fov; }
    camera.clearViewOffset();
    camera.position.copy(this.pos); camera.lookAt(this.tgt);
    if (Math.abs(camera.fov - this.fov) > 0.005) { camera.fov = this.fov; camera.updateProjectionMatrix(); }
    // the outline goes to 71 % of the width: a shift of the picture, not of the camera, so the aircraft keeps its natural shape
    const [l, r] = this.bounds(camera), W = window.innerWidth, H = window.innerHeight;
    camera.setViewOffset(W, H, ((l + r) / 2 - FRAME.x) * W, 0, W, H);
    this.label(dipT ? null : this.crafts.find((o) => o.type === this.cur.ac) || c);
    env.focus.set(c.x, c.y, c.z);
  },
  /** After world.update, before the picture. */
  light() {
    if (!this.shot || !nightKey || !nightRim) return;
    nightRim.position.copy(rimHome); if (!world.isNight) return;
    const c = this.crafts[0], span = AIRCRAFT[c.type].dims.span, b = Math.atan2(camera.position.x - c.x, c.z - camera.position.z), R = span * 1.5, a = b - 0.35, r = b + Math.PI - 0.5;
    nightKey.position.set(Math.sin(a) * R, span * 0.5, -Math.cos(a) * R); nightKey.intensity = 0.8;
    nightRim.position.set(c.x + Math.sin(r) * R, c.y + span * 0.42, c.z - Math.cos(r) * R); nightRim.intensity = 1.6 * R;
  },
};
const worldUpdate = world.update.bind(world);
world.update = (...a) => { worldUpdate(...a); if (!S) hero.light(); };   // the menu's night light comes last, in every frame
window.addEventListener('sky:menu', (e) => hero.request(e.detail || {}));

// ---------------------------------------------------------------------------- session
let S = null;          // the running session
let lastCfg = null;
const VIEWS = ['cockpit', 'chase', 'tower', 'flyby', 'orbit', 'cabin'];
const cam = { view: 'cockpit', yaw: 0, pitch: 0, dist: 1, aside: 0, fly: null, drag: false, lx: 0, ly: 0, fov: 60, t0: 0 };
const tmp = { p: [0, 0, 0], r: [0, 0, 0], u: [0, 0, 0], f: [0, 0, 0] };
const vP = new THREE.Vector3(), vR = new THREE.Vector3(), vU = new THREE.Vector3(), vF = new THREE.Vector3(), vT = new THREE.Vector3(), vA = new THREE.Vector3();
const m4 = new THREE.Matrix4(), qLook = new THREE.Quaternion(), eLook = new THREE.Euler(0, 0, 0, 'YXZ');

// Real airports: free flight only. src/real/ and the tile library load when the first one is chosen.
let real = null, mapsKey = '';
const query = new URLSearchParams(location.search);   // ?airport=LOWI: free flights go there. ?nokey=1: act as if there is no key. ?devroot=1: share one Google session (development)
fetch('/config.json').then((r) => r.json()).then((c) => { mapsKey = query.has('nokey') ? '' : c.mapsKey || ''; }).catch(() => {}).finally(() => window.dispatchEvent(new Event('sky:realworld')));

/** cfg.airport: 'SKYHAVEN' (default) or 'LOWI' (only with mode 'free'). At a real airport the answer is a promise: true when the flight has started. */
function startSession(cfg) {
  const airport = cfg.airport || query.get('airport');
  if (cfg.mode === 'free' && airport === 'LOWI') { if (S?.flight) endSession(false); return startReal({ ...cfg, airport }); }   // route: Skyhaven comes back first
  real?.leave();
  if (S?.flight) endSession(false);   // route: Skyhaven comes back before another airport is set
  begin(cfg);
}
async function startReal(cfg) {
  if (!real) {
    try {
      const { createReal } = await import('./real/index.js');
      real ??= createReal({
        scene, renderer, camera, env, get key() { return mapsKey; }, shared: query.has('devroot'), useWorld, startSession,
        begin(c) { begin(c); S.hold = true; audio.setPaused(true); return S; },
        release(s) { s.hold = false; cam.t0 = performance.now(); fadeFrom(1, 700); audio.setPaused(false); },
        drop() { endSession(false); hideMenu(); closeModal(); },
        menu() { endSession(false); real.leave(); closeModal(); showMenu('home'); hero.resume(); },
      });
    } catch (e) { console.error(e); return startSession({ ...cfg, airport: 'SKYHAVEN' }); }
  }
  return real.start(cfg);
}

function begin(cfg) {
  endSession(false);
  lastCfg = cfg;
  audio.resume();
  const item = cfg.id ? byId(cfg.id) : null;
  const ac = new Aircraft(cfg.aircraft);
  const rt = cfg.route ? openRoute(cfg, ac, store.data, onSwap) : null;   // route: the departure airport is active from here
  if (rt) world.prepare?.(site.x, site.z, [rt.flight.route.from, rt.flight.route.to]);   // route: the land at the stand is there from the first picture
  const wx = rt?.wx || new Weather({ ...WEATHER[cfg.wx || 'clear'], hour: TIMES[cfg.time || 'day'].hour });
  delete wx.label;
  const s = S = {
    cfg, mode: cfg.mode, item, ac, wx,
    ap: new Autopilot(ac), ai: null,
    t: 0, dt: 0, rate: 1, paused: false, ended: false, crashT: 0, endT: 0, endRes: null,
    flags: {}, st: {}, stepIdx: 0, stepSt: { t: 0 }, taskDone: [],
    mayday: false, td: null, landings: 0,
    hints: cfg.mode !== 'exam', ui: { switchesOpen: false }, traffic: [], rangeNm: 2,
    coach: { name: 'INSTRUCTOR', step: '', text: '', hint: '' },
    spk: { coach: 0, radio: 0 },   // until when the "speaking" marks are shown
    say(text, kind = 'instructor') {
      if (kind === 'instructor' || kind === 'pilot') { this.coach.text = text; this.spk.coach = performance.now() + speakMs(text); audio.say(text, { voice: 'instructor', priority: 0 }); }
      else this.radio(text, kind);
    },
    radio(text, kind = 'atc') {
      if (kind === 'atc' || kind === 'radio') { this.atc.tune(text); if (kind === 'atc') this.atc.last = { text, short: '', tag: this.atc.station.name }; }
      const who = { atc: this.atc.station.name, radio: 'You', crew: 'Crew', gpws: 'GPWS' }[kind] || '';
      const d = document.createElement('div'), b = document.createElement('b'), p = document.createElement('span');
      d.className = kind; b.textContent = who; p.textContent = text; d.append(b, p);
      const log = $('radioLog'); log.append(d); while (log.children.length > 4) log.firstChild.remove();
      this.spk.radio = performance.now() + speakMs(text);
      // sound: every unit on the radio has its own voice; far away it is weak. range = nm to its nearest site
      const unit = kind === 'atc' || kind === 'radio' ? this.atc.station.name : undefined, F = this.flight, to = F && Object.values(SITES).filter((x) => unit?.startsWith(x.short) || unit?.startsWith('Haven')).map((x) => Math.hypot(F.X - x.frame.x, F.Z - x.frame.z));
      audio.say(text, { voice: kind === 'atc' ? 'atc' : kind === 'gpws' ? 'gpws' : 'crew', priority: kind === 'gpws' ? 2 : kind === 'crew' ? 1 : 0, unit, range: (to?.length ? Math.min(...to) : Math.hypot(ac.x, ac.z)) / 1852 });
    },
    gpws(text) { audio.say(text, { voice: 'gpws', priority: 2 }); },
    crew(text) { this.radio(text, 'crew'); },
    banner(text, level = 'warn', secs = 4) {
      // while an engine burns its warning stays: a message of lower rank goes on the second line
      if (this.fireText && level !== 'warn') { text = this.fireText + ' — ' + text.replace(' — ', ': '); level = 'fire'; }
      // "WHAT — why": the reason goes on a second, smaller line
      const b = $('banner'), [main, why] = text.split(' — '); b.textContent = main;
      if (why) { const m = document.createElement('small'); m.textContent = why; b.append(m); }
      b.className = level === 'fire' ? 'warn' : level; this._bannerT = secs; if (level === 'warn') audio.event('caution', text); /* sound: the text, so that only a real warning makes the sound of the aircraft */ },
    toast(text, kind = 'warn', pts) {
      const box = $('toasts'), plain = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!pts && $('banner').className && [$('banner').textContent, $('banner').firstChild.textContent].some((t) => plain(t) === plain(text))) return;   // the banner says it already
      for (const o of [...box.children]) if (o.dataset.t === text) o.remove();   // the same message again: show it once
      const d = document.createElement('div'), p = document.createElement('span'); d.className = 'glass toast ' + kind; d.dataset.t = text; p.textContent = text; d.append(p);
      if (pts) { const b = document.createElement('b'); b.textContent = '−' + pts; d.append(b); }
      box.append(d); while (box.children.length > 2) box.firstChild.remove();
      const hold = clamp(text.length * 70, 3000, 6000);
      setTimeout(() => d.classList.add('out'), hold); setTimeout(() => d.remove(), hold + 150);
      audio.event(kind === 'good' ? 'success' : 'fail');
    },
    event(name) { audio.event(name, 60); },   // sound: crashSmall is now a sound of its own
    addTraffic(o) { return addTraffic(s, o); },
  };
  s.atc = new ATC(s); s.mon = new Monitor(s); s.callouts = new Callouts(s);
  s.cabin = new Cabin(s); s.out = createOutcome({ type: cfg.aircraft, mode: cfg.mode, pax: cfg.pax /* captain-ui: the number that the briefing showed */, seed: cfg.seed ?? Math.floor(Math.random() * 2 ** 32) });   // duties to the cabin; people on board and what happens to them
  s.wxNight = wx.hour < 6 || wx.hour > 19.3;
  s.tcas = new Tcas(s); s.later = [];   // later: [[time, action]] of a failure that develops

  // aircraft model
  s.model = createAircraftModel(cfg.aircraft, { reg: ac.spec.reg, livery: cfg.aircraft === 'a320' ? { primary: '#ffffff', accent: '#0b3d91' } : { primary: '#ffffff', accent: '#b3261e' } });
  scene.add(s.model);

  buildSwitches(s);
  // position and scenario
  if (real?.on) real.place(s);
  else if (item) item.setup(s);
  else START[cfg.mode === 'watch' || cfg.mode === 'multi' ? 'cold' : cfg.start || 'cold'](s, cfg.start === 'final' ? 4 : undefined);
  if (cfg.mode === 'free' && cfg.start === 'air' && !real?.on) START.air(s, { x: -9000, z: -2500, altFt: 3000, hdg: 90, ias: cfg.aircraft === 'a320' ? 220 : 100 });
  if (cfg.mode === 'multi' && cfg.slot) {
    const stands = cfg.aircraft === 'c172' ? [[-700, 300], [-820, 300], [-640, 300], [-580, 300]] : [[100, 300], [10, 300], [190, 300], [-80, 300]];
    const p = stands[cfg.slot % stands.length]; ac.placeOnGround(p[0], p[1], 0);
  }
  if (cfg.mode === 'watch') {
    s.ai = new AIPilot(ac, wx);
    s.ap = s.ai.ap;   // the screens show the captain's autopilot
    s.coach.name = 'CAPTAIN';
  }
  altimeter(s); if (rt) { startRoute(s, rt); if (rt.daily) store.save(); }   // route:
  if (cfg.mode === 'lesson') announceStep(s);
  if (cfg.mode === 'emergency') { s.coach.name = 'EMERGENCY'; s.coach.text = 'Fly the aircraft normally. Be ready: the failure comes without a warning.'; s.coach.hint = 'Be ready: the failure comes without a warning.'; }
  if (cfg.mode === 'exam') { s.coach.name = 'EXAMINER'; s.coach.text = 'The checkride has started. I will not help you. Use your checklists (C) and ask for every clearance (Enter). The test ends when the aircraft is parked and shut down.'; s.coach.title = item.card?.title; s.coach.hint = item.card?.act || 'Checklists: <kbd>C</kbd>. Clearances: <kbd>Enter</kbd>.'; }
  if (cfg.mode === 'multi' || (rt && cfg.name)) net.start(cfg.name || 'Pilot', cfg.aircraft);
  if (cfg.randomFail) s.failAt = 150 + Math.random() * 300;
  s.flags.flew = !ac.onGround; s.cabin.update(0);

  s.cl = { lists: checklists(ac, !!s.flight), idx: 0, auto: true, open: false };
  if (!ac.onGround) s.cl.idx = phaseIdx(s, true);
  transcript = false;
  renderChecklist(s);
  $('radioLog').innerHTML = ''; $('toasts').innerHTML = ''; $('banner').className = '';
  $('switches').classList.remove('open'); $('checklist').classList.remove('open');
  $('inputs').dataset.type = ac.type;
  document.querySelectorAll('#apbar .spd, #apThr').forEach((e) => { e.style.display = ac.type === 'a320' ? '' : 'none'; });
  $('hGearC').style.display = ac.spec.gear.retractable || rt ? '' : 'none';   // route-hud: FIXED
  $('chat').classList.toggle('on', cfg.mode === 'multi');
  setView(cfg.mode === 'watch' ? 'chase' : 'cockpit');
  cam.yaw = 0; cam.pitch = 0; cam.fly = null;
  camera.position.set(ac.x, ac.y + 30, ac.z + 80);
  hideMenu(); closeModal();
  audio.setPaused(false);
  // picture only (the simulation does not wait for any of this): fade in, a short camera move, the key primer on a first lesson
  hero.show(false); clearMoment();
  cam.t0 = performance.now(); fadeFrom(1, 520);
  if (cfg.mode === 'lesson' && !Object.values(store.data.lessons).some((l) => l.done)) primer.show(10); else primer.hide();   // its ten seconds are flying time
  updateUI(s, true);
}

function endSession(toMenu = true) {
  if (!S) return;
  scene.remove(S.model); cabin?.dispose(); cabin = cabinOf = null;
  for (const t of S.traffic) scene.remove(t.model);
  net.stop();
  audio.stopAll();
  fx.reset(); rescue.reset();
  S = null; duty.on = false; setBody('post', false); setBody('quiet', false);
  activate('VSKH', null, onSwap);   // route: every lesson expects Skyhaven
  shadow.visible = false;
  document.body.className = 'idle';
  camera.clearViewOffset();
  clearMoment(); primer.hide();
  if (toMenu) real?.leave();
  if (toMenu) hero.resume();
}

// route: another airport frame is active from now on (a === b: only place the scenery). The flight has moved the aircraft already
function onSwap(a, b) {
  world.setFrame?.(a, b); env.worldTurn = b.off;
  const p = placeOf(b, SITES.VSKH.frame); parkedGroup.position.set(p.x, p.y, p.z); parkedGroup.rotation.y = p.ry;
  const s = S; if (!s || a === b) return;
  swapSession(s, a, b); fx.swap(a, b); if (!s.ac.crashed) { rescue.reset(); s._alarm = false; }   // the fire service of this airport
  for (const o of [camera.position, cam.fly]) if (o) rebaseThing(o, a, b);
  if (cam.view === 'orbit') cam.yaw -= swapYaw(a, b);
  for (const r of net.remote.values()) for (const [x, q] of [[r.pos, r.model.quaternion], [r.tpos, r.tq]]) {
    const m = moveState([x.x, x.y, x.z, q.x, q.y, q.z, q.w, r.vel.x, r.vel.y, r.vel.z], a, b); x.set(m[0], m[1], m[2]); q.set(m[3], m[4], m[5], m[6]); if (x === r.tpos) r.vel.set(m[7], m[8], m[9]);
  }
}

// ---------------------------------------------------------------------------- the living cabin (src/cabin.js: loads when a flight has started, never with the page)
let cabin = null, cabinOf = null;
const cabinHooks = { camera, sound: (name, o) => audio.cabin(name, o), say: (who, text) => (who === 'crew' ? S?.crew(text) : S && !S.cabin && S.say(text, 'radio')) };   // S.cabin speaks the captain's words
/** What the people need to know: the aircraft, and the captain's orders in s.cabin (seatBelt, braceCalled, evac, vests, smoke, smokeSource, turbulence). */
function cabinState(s) {
  const ac = s.ac, f = s.flags, q = s.cabin || {}, run = ac.anyEngine, still = (ac.onGround || !!ac.ditched) && ac.gs < 0.6, evac = !!(q.evac?.ordered || s.out?.state.evac.seconds > 0), wreck = ac.wreck?.fire?.where, stand = still && !run && !ac.wreck && ac.surface === 'apron';
  const c = s.people ??= { g: {}, fire: {}, phase: '', masks: false, mist: 0 }, burn = (i, side) => !!ac.engines[i]?.fire || wreck === side || wreck === 'both' || wreck === 'all';
  const phase = ac.onGround || ac.ditched ? (stand ? (f.landed ? 'gate' : 'boarding') : f.rollout || (still && f.landed) ? 'landing' : ac.ctl.throttle > 0.6 || (c.phase === 'takeoff' && ac.gs > 15) ? 'takeoff' : 'taxi')
    : ac.ra < 1500 ? (ac.vs > 300 || c.phase === 'takeoff' ? 'takeoff' : 'landing') : Math.abs(ac.vs) < 400 ? 'cruise' : ac.vs > 0 ? 'climb' : 'descent';
  if (f.cabin && !c.masks) { c.masks = true; c.mist = 1; }   // pressure lost: the masks fall, mist for some seconds
  c.mist = Math.max(0, c.mist - (s.paused ? 0 : s.dt / 9));
  c.g.x = ac.ny; c.g.y = ac.nz; c.g.z = clamp(-ac.accelKt * KT / 9.81, -3, 3);
  c.fire.left = burn(0, 'left'); c.fire.right = burn(1, 'right'); c.fire.front = wreck === 'nose' || wreck === 'all'; c.fire.rear = wreck === 'all';
  return Object.assign(c, { phase, evac, seatBelt: q.seatBelt ?? ac.sys.seatbelts, brace: q.braceCalled != null && !still && !stand, vests: !!ac.ditched || (q.vests ?? (!run && !ac.onGround && surfaceAt(ac.x + ac.vel[1] * 40, ac.z - ac.vel[0] * 40) === 'water')),
    turbulence: Math.max(q.turbulence || 0, s.wx.turbulence), smoke: q.smoke || 0, smokeSource: q.smokeSource || null, alive: s.out?.state.alive, souls: s.out?.people, fuelFire: ['pool', 'trail'].includes(ac.wreck?.fire?.kind), onWater: !!ac.ditched, enginesRunning: run, stopped: still, time: s.t, pax: ac.type === 'c172' ? (s.out ? s.out.souls.total - 1 : 1) : phase === 'boarding' && !ac.powered ? 0 : s.out?.souls.passengers ?? 150,
    light: evac || (!ac.powered && !stand) ? 'emergency' : !ac.powered ? 'off' : !s.wxNight || stand ? 'bright' : phase === 'cruise' ? 'night' : 'dim' });
}
function cabinStep(s, dt, inFrame) {
  const ac = s.ac;
  if (cabinOf !== s.model) {
    const model = cabinOf = s.model; cabin?.dispose(); cabin = null;   // the model can change while a cabin still loads: then that cabin is not used
    import('./cabin.js').then((m) => m.createCabin({ scene, acGroup: model, type: ac.type, hooks: cabinHooks })).then((c) => { if (S === s && cabinOf === model) { cabin?.dispose(); cabin = c; } else c.dispose(); }).catch((e) => console.warn('cabin', e));
  }
  if (cam.view === 'cabin' && ac.crashed && !ac.wreck?.survivable) setView('chase');
  cabin?.setVisible(cam.view === 'cabin');
  const hear = cam.view === 'cabin' && !!cabin && !s.ended; if (hear !== s._murmur) { s._murmur = hear; audio.cabin('murmur', hear ? { loop: true, volume: 0.7 } : { stop: true }); }   // people talk: you hear it in the cabin only
  const now = cabinState(s), evac = now.evac && !s.cabinStatus?.done;
  cabin?.update(s.paused || s.ended || (evac && inFrame) ? 0 : dt, now);
  s.cabinStatus = cabin && s.people.evac ? { out: cabin.status.out, done: cabin.status.evacDone } : null;
  if (cam.view === 'cabin' && cabin?.status.closed) { s.banner(cabin.status.reason, 'info', 4); setView('cockpit'); }   // somebody died: the cabin is not shown any more
}

function announceStep(s) {
  const it = s.item, st = it.steps[s.stepIdx];
  s.coach.name = 'INSTRUCTOR';
  s.coach.step = `${String(s.stepIdx + 1).padStart(2, '0')} / ${String(it.steps.length).padStart(2, '0')}`;
  s.coach.title = st.title || ''; s.coach.hint = st.act || st.hint || '';   // the card shows these; the voice says st.say
  s.say(st.say);
  highlightSwitches(st.hi);
}

function addTraffic(s, o) {
  const model = createAircraftModel(o.type, { lowDetail: true, livery: { primary: '#ffffff', accent: '#7a1fa2' } });
  const spec = AIRCRAFT[o.type];
  const t = { ...o, model, i: 0, y: o.y ?? spec.cgHeight, r: o.type === 'a320' ? 19 : 6, altFt: 13,
    update(dt) {
      if (this.air) flyTraffic(this, dt);
      const p = this.path && this.path[this.i + 1];
      if (p) {
        const dx = p[0] - this.x, dz = p[1] - this.z, d = Math.hypot(dx, dz);
        if (d < 1) this.i++; else { this.x += dx / d * this.speed * dt; this.z += dz / d * this.speed * dt; this.hdg = Math.atan2(dx, -dz) * 180 / Math.PI; }
      }
      model.position.set(this.x, this.y, this.z); model.rotation.y = -this.hdg * Math.PI / 180;
    } };
  t.update(0); scene.add(model); s.traffic.push(t);
  return t;
}

// ---------------------------------------------------------------------------- input
/** The captain's calls to the cabin. They also work after an accident. */
const CABIN_KEYS = {
  Digit7: (s) => s.cabin.call(), Digit8: (s) => s.cabin.brace(), Digit9: (s) => s.cabin.evacuate(), Digit0: (s) => s.cabin.remain(), Backslash: (s) => s.atc.pan(),
  Semicolon(s) { if (s.ac.type !== 'a320') return s.banner('No seat-belt sign in this aircraft', 'info', 2); s.ac.sys.seatbelts = !s.ac.sys.seatbelts; audio.event('click'); s.banner(`SEAT-BELT SIGN ${s.ac.sys.seatbelts ? 'ON' : 'OFF'}`, 'info', 2); },
};
const K = {};
let mouseYoke = false, mouseX = 0, mouseY = 0;
const RATES = [1, 2, 4, 8];

window.addEventListener('keydown', (e) => {
  const t = e.target;
  if (t.id === 'chatInput') { if (e.key === 'Enter' || e.key === 'Escape') chatSubmit(e.key === 'Enter'); return; }
  if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return;   // text entry: no key goes to the aircraft
  audio.resume();
  const s = S;
  if (!s) return;   // menu open: Tab, Space, Enter and the arrows keep their normal browser behaviour
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const code = e.code;
  // pause and debrief dialogs also keep the normal keyboard (Tab between the buttons, Enter or Space to press one)
  if (!s.paused && !s.ended && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Slash', 'Quote'].includes(code)) e.preventDefault();
  if (code === 'Digit6' && !e.repeat && !s.paused && !s.ended) setView('cabin');
  if (duty.on && !s.paused && !s.ended && panelKey(e)) return;
  if (s.flight && !s.paused && !s.ended && routeKey(e, s)) return;   // route-hud: the card or the box that has the focus
  if (cam.view === 'cabin' && !s.paused && !s.ended && code.startsWith('Arrow')) { if (/L|R/.test(code[5])) { if (!e.repeat) stepPlace(code === 'ArrowLeft' ? -1 : 1); } else cabin?.walk(code === 'ArrowUp' ? -0.25 : 0.25); return; }   // left, right: next place. Up, down: walk along the aisle
  if (K[code]) return; // auto-repeat
  K[code] = true;
  if (FLY_KEYS.has(code)) primer.hide();
  if (code === 'Escape' || code === 'KeyP') return togglePause();
  if (s.paused || s.ended || s.incap) return;
  const ac = s.ac, c = ac.ctl, jet = ac.type === 'a320';
  if (CABIN_KEYS[code]) { if (!s.ai) CABIN_KEYS[code](s); return; }
  if (cam.view === 'cabin' && !duty.on && ['KeyO', 'KeyC', 'KeyK'].includes(code)) return;   // the panels are hidden here: they wait as they are
  if (code.startsWith('Digit')) { const n = +code.slice(5); if (n >= 1 && n <= 5) setView(VIEWS[n - 1]); return; }
  switch (code) {
    case 'KeyV': setView(VIEWS[(VIEWS.indexOf(cam.view) + 1) % VIEWS.length]); break;
    case 'KeyH': s.hints = !s.hints && s.mode !== 'exam'; break;
    case 'KeyC':
      s.cl.open = !s.cl.open; syncChecklist(s);
      if (s.cl.open && s.urgent) s.banner('Emergency procedure first', 'info', 2.5);
      break;
    case 'KeyK': toggleTranscript(); break;
    case 'Backquote': if (cam.view === 'cockpit') panel.zoom(); break;   // one display large: next display, then off
    case 'KeyO': toggleSwitches(); break;
    case 'KeyN': if (e.shiftKey && toggleLog(s)) break;   // route-hud: Shift N = navigation log of the Cessna
      s.rangeNm = { 0.5: 1, 1: 2, 2: 5, 5: 10, 10: 20, 20: 40, 40: 0.5 }[s.rangeNm] || 2; break;
    case 'KeyY': mouseYoke = !mouseYoke; s.banner(mouseYoke ? 'MOUSE FLYING ON — move the mouse to fly' : 'MOUSE FLYING OFF', 'info', 2.5); break;
    case 'Comma': case 'Period': {
      if (s.flight) { stepRate(s, RATES[clamp(RATES.indexOf(s.rate) + (code === 'Period' ? 1 : -1), 0, 3)]); break; }   // route-hud:
      if (s.mode === 'exam' || s.mode === 'multi') { s.banner('No time acceleration here', 'info', 2); break; }
      const i = clamp(RATES.indexOf(s.rate) + (code === 'Period' ? 1 : -1), 0, RATES.length - 1); s.rate = RATES[i]; break;
    }
    case 'Tab': if (s.aftermath) s.aftermath.skip(); else if (s.ai) takeControl(s); break;
    case 'F7': case 'F8': if (s.flight) { e.preventDefault(); if (!s.ai) (code === 'F7' ? s.divert : s.stay)(); } break;   // route: divert, stay on the route
    case 'Slash': if (s.mode === 'multi') $('chatInput').focus(); break;
  }
  if (s.ai) return; // the AI pilot has the controls
  switch (code) {
    case 'KeyB': if (e.shiftKey && s.flight) { openBaro(s); break; }   // route-hud: Shift B = altimeter setting (barometer)
      c.parkBrake = !c.parkBrake; audio.event('click'); break;
    case 'KeyG':
      if (!ac.spec.gear.retractable) { s.banner('This aircraft has fixed landing gear', 'info', 2); break; }
      if (ac.onGround) { s.banner('Gear lever is locked on the ground', 'info', 2); break; }
      c.gearDown = !c.gearDown; audio.event('click'); break;
    case 'BracketRight': if (c.flapIndex < ac.spec.flaps.length - 1) { c.flapIndex++; audio.event('flapDetent'); } break;
    case 'BracketLeft': if (c.flapIndex > 0) { c.flapIndex--; audio.event('flapDetent'); } break;
    case 'KeyX': if (jet) { c.speedbrake = c.speedbrake >= 1 ? 0 : c.speedbrake + 0.5; audio.event('click'); } break;
    case 'KeyZ': toggleAP(s); break;
    case 'KeyT': if (jet) { s.ap.athr = !s.ap.athr; if (s.ap.athr) s.ap.spdSel = Math.round(ac.ias / 5) * 5; audio.event('click'); } break;
    case 'Enter': if (s.flight && routeEnter(s)) break; if (!duty.on) s.atc.request(); break;   // route: on blocks it opens the result
    case 'KeyM': s.atc.mayday(); break;
    case 'KeyL': ac.sys.lights.landing = !ac.sys.lights.landing; audio.event('click'); break;
  }
});
window.addEventListener('keyup', (e) => { K[e.code] = false; });
window.addEventListener('blur', () => { for (const k in K) K[k] = false; releaseStarter(); });
window.addEventListener('mousemove', (e) => {
  mouseX = e.clientX / window.innerWidth * 2 - 1; mouseY = e.clientY / window.innerHeight * 2 - 1;
  if (cam.drag) { cam.yaw -= (e.clientX - cam.lx) * 0.005; cam.pitch = clamp(cam.pitch - (e.clientY - cam.ly) * 0.004, -1.3, 1.3); cam.lx = e.clientX; cam.ly = e.clientY; }
});
canvas.addEventListener('mousedown', (e) => { cam.drag = true; cam.lx = e.clientX; cam.ly = e.clientY; audio.resume(); });
window.addEventListener('mouseup', () => { cam.drag = false; });
canvas.addEventListener('dblclick', () => { cam.yaw = 0; cam.pitch = 0; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (cam.view === 'cockpit' || cam.view === 'cabin') cam.fov = clamp(cam.fov + e.deltaY * 0.03, 25, 85); else cam.dist = clamp(cam.dist * (1 + e.deltaY * 0.001), 0.35, 6); }, { passive: false });

function readPad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    if (!p || p.axes.length < 2) continue;
    const dz = (v) => (Math.abs(v) < 0.08 ? 0 : v);
    const g = { roll: dz(p.axes[0]), pitch: dz(p.axes[1]), yaw: dz(p.axes[2] || 0) };
    if (g.roll || g.pitch || g.yaw) return g;
  }
  return null;
}

function applyInput(s, h) {
  const ac = s.ac, c = ac.ctl, jet = ac.type === 'a320';
  const kp = (K.KeyS || K.ArrowDown ? 1 : 0) - (K.KeyW || K.ArrowUp ? 1 : 0);
  const kr = (K.KeyD || K.ArrowRight ? 1 : 0) - (K.KeyA || K.ArrowLeft ? 1 : 0);
  const ky = (K.KeyE ? 1 : 0) - (K.KeyQ ? 1 : 0);
  const gp = readPad();
  if (s.incap) { c.pitch = c.roll = c.yaw = 0; return; }   // unconscious: no hand on the controls
  if (s.ap.on && (kp || kr || (gp && (Math.abs(gp.pitch) > 0.4 || Math.abs(gp.roll) > 0.4)))) disengageAP(s, 'AUTOPILOT OFF — you moved the stick');
  const ax = (cur, key, rin, rout) => toward(cur, key, (key && Math.sign(key) === Math.sign(cur || key) ? rin : rout) * h);
  // a held rudder key moves the pedal slower at speed, so one tap is a small correction (a real pilot uses small pedal pressure)
  const yawIn = 1.3 / (1 + (ac.ias / (0.75 * ac.spec.speeds.vr)) ** 2);
  if (gp) { c.pitch = gp.pitch; c.roll = gp.roll; c.yaw = gp.yaw || ax(c.yaw, ky, yawIn, 3); }
  else if (mouseYoke && !kp && !kr && cam.view !== 'cabin') {   // in the cabin the mouse is for the buttons
    const cv = (v) => { const a = clamp(Math.abs(v) / 0.6, 0, 1); return Math.sign(v) * (a < 0.04 ? 0 : Math.pow(a, 1.5)); };
    c.pitch = cv(mouseY); c.roll = cv(mouseX); c.yaw = ax(c.yaw, ky, yawIn, 3);
  } else {
    // direct controls (C172): a held key moves the yoke slower when the air is fast, like the heavier feel of a real yoke
    const vr = ac.spec.speeds.vr;
    c.pitch = ax(c.pitch, kp, jet ? 3 : 1.2 / (1 + (ac.ias / vr) ** 2), jet ? 6 : 2.6);
    c.roll = ax(c.roll, kr * (jet ? 1 : 0.85), jet ? 3.5 : 1.8 / (1 + (ac.ias / (1.5 * vr)) ** 2), jet ? 6 : 3.2);
    c.yaw = ax(c.yaw, ky, yawIn, 3);
  }
  // throttle, reverse
  // Moving the thrust levers by hand takes the thrust back from the autothrust (as in the real aircraft).
  const up = K.KeyR || K.Equal, dn = K.KeyF || K.Minus;
  if ((up || dn) && s.ap.athr) { s.ap.athr = false; s.banner('A/THR OFF — manual thrust', 'caution', 2.5); }
  if (up) { if (c.reverse > 0) c.reverse = Math.max(0, c.reverse - 1.2 * h); else c.throttle = Math.min(1, c.throttle + 0.42 * h); }
  if (dn) {
    if (c.throttle > 0) c.throttle = Math.max(0, c.throttle - 0.42 * h);
    else if (ac.spec.reverse && ac.onGround) c.reverse = Math.min(1, c.reverse + 0.9 * h);
  }
  if (!ac.onGround) c.reverse = 0;
  c.brake = toward(c.brake, K.Space ? 1 : 0, 4 * h);
  if (K.KeyU) c.trim = Math.min(1, c.trim + 0.11 * h);
  if (K.KeyJ) c.trim = Math.max(-1, c.trim - 0.11 * h);
  if (!jet && !s._starterBtn) c.starter = !!K.KeyI;
}

function toggleAP(s) {
  const ac = s.ac, ap = s.ap;
  if (ac.copilot) { ac.copilot = null; ac._loop.thetaT = ac.pitch; ac._loop.phiT = ac.roll; s.radio('I have control.', 'radio'); return s.banner('PRIORITY LEFT — you have control', 'info', 4); }   // the red button on the side-stick
  if (ap.on) return disengageAP(s, 'AUTOPILOT OFF');
  if (ac.onGround || ac.ra < 150) return s.banner('Autopilot: not below 150 feet', 'info', 2.5);
  if (!ac.powered) return;
  ap.engage(); ap.lat = 'HDG'; ap.hdgSel = Math.round(ac.hdg); ap.vert = 'ALT'; ap.altSel = Math.round(ac.altFt / 100) * 100; ap.spdSel = Math.round(ac.ias / 5) * 5;
  if (s.flight) { ap.lat = 'NAV'; if (!s.flags.landed && ac.vs > 300 && s.atc.clearedFt > ap.altSel) ap.altSel = s.atc.clearedFt; }   // route: it follows the plan, and climbs to the cleared altitude
  s._apPrimed = true;
  audio.event('click');
}
function disengageAP(s, text) {
  if (!s.ap.on) return;
  s.ap.disengage();
  s.ac._loop.thetaT = s.ac.pitch; s.ac._loop.phiT = s.ac.roll;
  s.banner(text || 'AUTOPILOT OFF', 'caution', 2.5);
  s._apWarn = 1.6;
}
function takeControl(s) {
  if (s.flight) { takeOver(s); s.banner('YOU HAVE CONTROL', 'info', 3); setView('cockpit'); return updateUI(s, true); }   // route: the strip comes back at once
  s.ai = null; s.ap.disengage(); s.ac.external = false; s.ac.autotrim = false;
  s.mode = 'free'; s.coach.name = 'INSTRUCTOR'; s.coach.step = ''; s.coach.title = ''; s.coach.hint = ''; s.hints = true;
  s.atc.clear.taxi = s.atc.clear.takeoff = s.atc.clear.land = s.atc.clear.enter = true;
  s.banner('YOU HAVE CONTROL', 'info', 3); setView('cockpit');
}

// A click on a HUD button must not take the keyboard focus: Space and Enter belong to the aircraft.
document.addEventListener('mousedown', (e) => { if (e.target.closest?.('.ui button, button.ui')) e.preventDefault(); });
$('viewBtn').onclick = () => { if (S && !S.paused && !S.ended) setView(VIEWS[(VIEWS.indexOf(cam.view) + 1) % VIEWS.length]); };
$('pauseBtn').onclick = () => togglePause();
$('coachMore').onclick = () => toggleTranscript();
// the captain's card and the passenger cabin: the same actions as the keys
$('afGo').onclick = () => S && !S.paused && !S.ended && !S.ai && CABIN_KEYS.Digit9(S);
$('afStay').onclick = () => S && !S.paused && !S.ended && !S.ai && CABIN_KEYS.Digit0(S);
$('afSkip').onclick = () => S?.aftermath?.skip();
$('toCockpit').onclick = () => S && !S.paused && !S.ended && setView('cockpit');
$('placePrev').onclick = () => stepPlace(-1); $('placeNext').onclick = () => stepPlace(1);
function stepPlace(n) { if (S && !S.paused && !S.ended && cabin?.step) cabin.setView(camera, cam.place = cabin.step(n), cam.yaw, cam.pitch); }   // at once: two presses in one slow frame are two steps
new ResizeObserver(() => document.documentElement.style.setProperty('--mid', $('mid').getBoundingClientRect().bottom + 'px')).observe($('mid'));   // messages stay under the stack

// route-hud: the controls of a route flight. The same actions as the keys
const onRoute = (fn) => (e) => { const s = S; if (s?.flight && !s.paused && !s.ended) { fn(s, e); updateUI(s, true); } };
$('rtRate').onclick = onRoute((s) => { const L = s.lane; L.time = !L.time; L.timeT = performance.now(); if (L.time) closeBaro(s); });
for (const b of $('rtTime').querySelectorAll('button')) b.onclick = onRoute((s) => stepRate(s, +b.dataset.rate));
$('rtQnh').onclick = onRoute(openBaro);
for (const b of $('rtBaro').querySelectorAll('[data-baro]')) b.onclick = onRoute((s) => turnBaro(s, +b.dataset.baro));
$('rtStd').onclick = onRoute((s) => { s.setStd(!s.std); s.lane.baroT = performance.now(); });
$('rtLog').onclick = $('nlClose').onclick = onRoute(toggleLog);
$('rtTab').onclick = onRoute((s) => s.ai && takeControl(s));
$('dvGo').onclick = onRoute((s) => s.lane.choice && s.divert()); $('dvStay').onclick = onRoute((s) => s.lane.choice && s.stay());
$('gtGo').onclick = onRoute((s) => s.toResult());
$('gtTask').onclick = onRoute((s) => { const k = $('gtTask').dataset.key; if (k === 'B') { s.ac.ctl.parkBrake = true; audio.event('click'); } else if (k === 'O') toggleSwitches(true); else if (k === 'C') { s.cl.open = true; syncChecklist(s); } });
$('apNav').onclick = onRoute((s) => { if (!s.ai) { s.setNav(); audio.event('click'); } });

// autopilot bar
$('apOn').onclick = () => S && !S.ai && toggleAP(S);
$('apThr').onclick = () => { if (S && !S.ai) { S.ap.athr = !S.ap.athr; if (S.ap.athr) S.ap.spdSel = Math.round(S.ac.ias / 5) * 5; } };
$('apAppr').onclick = () => { if (!S || S.ai) return; const ap = S.ap; if (ap.apprArmed) { ap.apprArmed = false; ap.locCaptured = ap.gsCaptured = false; if (ap.lat === 'LOC') { ap.lat = 'HDG'; ap.hdgSel = Math.round(S.ac.hdg); } if (ap.vert === 'GS') { ap.vert = 'ALT'; ap.altSel = Math.round(S.ac.altFt / 100) * 100; } } else if (!AIRPORT.runway.ends[ap.ilsEnd].ilsId) S.banner('No ILS at this runway — fly by eye', 'info', 3); /* route: */ else ap.armApproach(ap.ilsEnd); };
$('apIls').onclick = () => { if (S && !S.ai && !S.ap.locCaptured) S.ap.ilsEnd = S.ap.ilsEnd === '09' ? '27' : '09'; };
$('apbar').addEventListener('click', (e) => {
  const k = e.target.closest('[data-ap]')?.dataset.ap; if (!k || !S || S.ai) return;
  const ap = S.ap, jet = S.ac.type === 'a320', fine = e.shiftKey;
  const dir = k.endsWith('+') ? 1 : -1;
  if (k.startsWith('hdg')) { if (ap.lat === 'NAV') { ap.lat = 'HDG'; ap.hdgSel = Math.round(ap.hdgSel); } /* route: */ ap.hdgSel = wrap360(ap.hdgSel + dir * (fine ? 1 : 10)); if (ap.lat === 'LOC') { ap.lat = 'HDG'; ap.apprArmed = false; ap.locCaptured = false; } }
  if (k.startsWith('alt')) { ap.altSel = clamp(ap.altSel + dir * (fine ? 100 : jet ? 500 : 100), 0, 39000); if (ap.vert !== 'GS') ap.vert = 'ALT'; }
  if (k.startsWith('vs')) { ap.vsSel = clamp((ap.vert === 'VS' ? ap.vsSel : Math.round(S.ac.vs / 100) * 100) + dir * 100, -6000, 6000); if (ap.vert !== 'GS') ap.vert = 'VS'; }
  if (k.startsWith('spd')) ap.spdSel = clamp(ap.spdSel + dir * (fine ? 1 : 5), 100, 340);
  audio.event('click');
});

// ---------------------------------------------------------------------------- switch panel and checklist
function toggleSwitches(force) {
  const el = $('switches'); el.classList.toggle('open', force); releaseStarter();
  if (S) S.ui.switchesOpen = el.classList.contains('open');
  if (el.classList.contains('open')) { primer.hide(); if (duty.on) dutyPanel(); el.querySelector('.swgrid.sel .sw.hi')?.scrollIntoView({ block: 'nearest' }); }
  else if (el.contains(document.activeElement)) document.activeElement.blur();
}
$('swClose').onclick = () => toggleSwitches(false);
/** The starter switch is a spring: it goes back when the finger leaves the button, and also on a pause or a lost window. */
function releaseStarter() { if (S?._starterBtn) { S._starterBtn = false; S.sw.find((w) => w.hold)?.set(false); } }
const TAB = { ELECTRICAL: 'Power', 'ELECTRICAL / APU': 'Power', ENGINE: 'Engine', ENGINES: 'Engines', FLIGHT: 'Flight', 'LIGHTS / OTHER': 'Lights' };
function swTab(i) { for (const box of [$('swTabs'), $('swBody')]) [...box.children].forEach((e, k) => e.classList.toggle('sel', k === i)); }
function buildSwitches(s) {
  const body = $('swBody'), tabs = $('swTabs'); body.innerHTML = ''; tabs.innerHTML = '';
  s.sw = switchList(s.ac);
  let grid = null;
  for (const w of s.sw) {
    if (w.group || !grid) {   // one tab for each group of switches
      const i = tabs.children.length, t = document.createElement('button');
      t.textContent = TAB[w.group] || w.group || 'Panel'; t.onclick = () => swTab(i); tabs.append(t);
      grid = document.createElement('div'); grid.className = 'swgrid'; body.append(grid);
    }
    if (w.danger && !grid.querySelector('h6')) { const h = document.createElement('h6'); h.textContent = 'Guarded'; grid.append(h); }
    // one switch: rocker, name, state
    const b = document.createElement('button'); b.className = 'sw' + (w.danger ? ' danger' : ''); b.dataset.id = w.id; w.el = b; w.tab = tabs.children.length - 1;
    b.innerHTML = '<i></i><span></span><b class="lamp">OFF</b>';
    b.children[1].textContent = w.label.replace(' (hold)', ''); w.lamp = b.lastChild;
    b.onmouseenter = () => { $('swTip').textContent = w.tip; };
    if (w.hold) {
      b.onpointerdown = (e) => { if (S.ai || S.paused) return; S._starterBtn = true; w.set(true); if (e.isTrusted) b.setPointerCapture(e.pointerId); };
      b.onpointerup = b.onpointercancel = b.onlostpointercapture = releaseStarter;
    } else b.onclick = () => { if (S.ai || S.paused || S.incap) return; w.set(!w.get()); audio.event('click'); };
    grid.append(b);
  }
  swTab(0);
}
function highlightSwitches(ids) {
  if (!S) return;
  const want = new Set();
  for (const w of S.sw) { const hi = !!ids && ids.includes(w.id); w.el.classList.toggle('hi', hi); if (hi) want.add(w.tab); }
  [...$('swTabs').children].forEach((t, k) => t.classList.toggle('want', want.has(k)));
  if (want.size) { swTab(Math.min(...want)); if (S.ui.switchesOpen) $('swBody').querySelector('.swgrid.sel .sw.hi')?.scrollIntoView({ block: 'nearest' }); }
}
/** The checklist of the flight phase now. next = true: the first one that is still to do (for a flight that starts in the air). */
function phaseIdx(s, next) {
  const ac = s.ac, jet = ac.type === 'a320', f = s.flags;
  if (s.flight) return routeList(s, next);   // route:
  if (ac.onGround) return f.landed ? s.cl.lists.length - 1 : 2;             // up to BEFORE TAKE-OFF, or all of them after a landing
  const app = s.atc.clear.land || ['final', 'pattern'].includes(s.atc.state);
  return jet ? (app ? 4 : 3) : app || next ? 3 : 2;                         // a320: AFTER TAKE-OFF, LANDING. c172: BEFORE LANDING
}
/** Shows or hides the checklist. During a failure the emergency procedure takes its place, on a route also the decision to divert. */
function syncChecklist(s) { $('checklist').classList.toggle('open', s.cl.open && !s.urgent && !s.lane?.choice); }
let transcript = false;   // the words of the voice, shown on request (K)
function toggleTranscript() { transcript = !transcript; if (transcript) primer.hide(); if (S) updateUI(S, true); }
function renderChecklist(s) {
  $('clPrev').disabled = s.cl.idx === 0; $('clNext').disabled = s.cl.idx === s.cl.lists.length - 1;
  const l = s.cl.lists[s.cl.idx];
  $('clName').textContent = l.name; $('clCount').textContent = `${s.cl.idx + 1} / ${s.cl.lists.length}`;
  $('clProg').innerHTML = '<i></i>'.repeat(l.items.length);
  // item ..... RESPONSE
  $('clItems').innerHTML = l.items.map((i) => { const [c, r = ''] = i.text.split(' — '); return `<li><span>${c}</span><span class="r">${r}</span></li>`; }).join('');
}
$('clPrev').onclick = () => { if (S) { S.cl.idx = Math.max(0, S.cl.idx - 1); S.cl.auto = false; renderChecklist(S); } };
$('clNext').onclick = () => { if (S) { S.cl.idx = Math.min(S.cl.lists.length - 1, S.cl.idx + 1); S.cl.auto = false; renderChecklist(S); } };
$('coachBtn').onclick = () => S?.ai && (S.aftermath ? S.aftermath.skip() : takeControl(S));

// ---------------------------------------------------------------------------- simulation step
function simulate(s, dtReal) {
  if (s.hold) return;   // the scenery of a real airport still loads
  const dtSim = Math.min(dtReal, 0.1) * s.rate;   // below 10 frames per second the simulation runs slower than real time
  const n = Math.max(1, Math.ceil(dtSim * 60 - 1e-6)), h = dtSim / n;
  const ac = s.ac;
  primer.tick(dtReal);
  for (let i = 0; i < n && !s.ended; i++) {
    s.dt = h; s.t += h;
    if (aftermath(s, h)) break;
    if (s.ai && ac.crashed) s.ai.narration.length = 0;   // nobody flies a wreck
    else if (s.ai) {
      s.ai.update(h);
      for (const m of s.ai.narration.splice(0)) { if (m.kind === 'pilot') { s.coach.text = m.text; if (m.card && !s.flight /* route: s.watch */) [s.coach.title, s.coach.hint] = m.card.split(' | '); audio.say(m.text, { voice: 'instructor', priority: 0 }); } else s.radio(m.text, m.kind === 'gpws' ? 'gpws' : m.kind); }
      s.coach.step = s.ai.label.toUpperCase();
    } else {
      applyInput(s, h);
      if (s.ap.on) s.ap.update(h); else { ac.external = false; ac.autotrim = false; }
    }
    for (const t of s.traffic) t.update(h);
    if (real?.on) real.step(ac);
    if (s.people?.evac && !s.cabinStatus?.done) cabinStep(s, h);   // people who leave follow the time of the simulation
    ac.step(h, s.wx); if (s.flight) moveRoute(s);   // route:
    const evs = ac.events.splice(0);
    for (const e of evs) onAcEvent(s, e);
    s.cabin.update(h);
    s.out.feed(h, { t: s.t, ac, events: evs, seatBelt: s.cabin.seatBelt, cabinSecure: s.cabin.secure, braceCalled: s.cabin.braceCalled, evac: s.cabin.evac, remainSeated: s.cabin.remainSeated, cabinStatus: s.cabinStatus || null, smoke: s.cabin.smoke, wx: s.wx, items: s.mon.items, unstable: s.mon._unstable, mayday: s.mayday, pan: s.pan, depress: !!s.flags.cabin, incap: s.incap?.why });
    if (ac.crashed) continue;
    book(s, h);
    if (!s.aftermath) s.atc.update(h);   // aftermath() does it then
    if (!s.ai || s.cfg.grade) s.mon.update();   // cfg.grade: the examiner also marks the AI captain (used by the checks)
    s.rules?.update();   // route:
    s.tcas.update(); s.callouts.update();
    scenario(s, h);
    if (s.flight && routeStep(s, h)) i = n;   // route: the time goes slower from here
    if (s.endRes && !s.aftermath) { s.endT += h; if (s.endT > 2.5) finish(s, s.endRes); }
  }
}

/**
 * After the accident. Survivable: the player stays in the cockpit and does the captain's duties until the evacuation is over and the fire service is there.
 * Not survivable: a short hold with the outside view. s.aftermath = { t, stopT, arrivalT, skip() }. Returns true when the session is over.
 */
function aftermath(s, h) {
  const ac = s.ac, w = ac.wreck, cab = s.cabin;
  if (ac.crashed) s.crashT += h;
  if (ac.crashed && !w?.survivable) {
    if (ac.dead) s.deadT = (s.deadT || 0) + h;
    if (s.deadT > 6 || s.crashT > (ac._wingGone ? 45 : 12)) { finish(s, { ok: false, text: ac.crashReason }); return true; }   // a broken aircraft falls first; one without a conscious crew flies on
    return false;
  }
  let a = s.aftermath;
  // an emergency lesson without an accident ends by its own rule
  if (!a && ((ac.crashed && w) || ((w?.stoppedAt != null || s.out.state.evac.seconds > 0) && s.mode !== 'emergency') || cab.evac.ordered)) {   // evac.seconds: the crew started it
    a = s.aftermath = { t: 0, stopT: 0, arrivalT: 150, done: false, skip() { this.done = true; } };
    s.ap.disengage?.(); s.rate = 1;
  }
  if (!a) return false;
  a.t += h; a.arrivalT = s.out.arrivalT; s.atc.update(h);
  if (ac.crashed && s._bannerT > 0) { s._bannerT -= h; if (s._bannerT <= 0) $('banner').className = ''; }
  if ((a.t > 5 || a.stopT > 1.5) && !a.calm) { a.calm = true; clearMoment(); }   // the card comes now
  if (cab.stopped) a.stopT += h;
  if (a.stopT > 2 && !a.crew && ac.type === 'a320') {   // the crew looks out of the windows: an outside fire is not on the warning display
    a.crew = true; const f = ac.wreck?.fire?.where;
    if (!cab.evac.ordered) s.crew(ac.ditched ? 'Captain, water comes in at the rear.' : ac.wreck?.fire?.kind === 'brake' ? `Captain, smoke from the ${f === 'left' || f === 'right' ? f + ' ' : ''}wheels.` : f ? `Captain, fire ${f === 'both' || f === 'all' ? 'on both sides' : f === 'nose' ? 'at the nose' : `on the ${f} side`}!` : cab.fire ? 'Captain, the engine burns!' : cab.smoke > 0.12 ? 'Captain, there is smoke in the cabin.' : 'Captain, no fire and no smoke in the cabin.');
  }
  if (a.stopT > 4 && !a.tower) { a.tower = true; s.atc.queue.push({ t: 0, text: stopCall(s), short: 'Fire service on its way' }); }
  if (a.stopT > a.arrivalT && !a.arrived) { a.arrived = true; s.atc.queue.push({ t: 0, text: `${s.atc.cs}, ${towerName()}, the fire service is at your aircraft.`, short: 'Fire service at the aircraft' }); }
  const ev = s.out.state.evac, open = cab.evac.ordered || ev.needed;   // people still have to get out
  if (a.done || a.stopT > 420 || a.t > 600 || (open && !ev.done ? false : ev.done ? a.stopT > Math.min(a.arrivalT, 180) + 5 : a.stopT > (cab.remainSeated ? Math.min(a.arrivalT, 180) + 5 : 180))) {
    finish(s, ac.crashed ? { ok: false, text: ac.crashReason } : s.endRes || { ok: false, text: '' });
    return true;
  }
  return false;
}

function onAcEvent(s, e) {
  const ac = s.ac;
  fx.onEvent(e, ac); if (e.type === 'impact' || e.type === 'crash') rescue.alarm(ac, s);
  if (e.type === 'crash') {
    if (cam.view === 'cockpit' && !ac.wreck?.survivable) setView('chase');   // survivable: the captain stays in the seat
    s.ap.disengage?.(); $('banner').className = ''; s._moment = true; moment('bad', 'Accident', ac.crashReason);
    return;
  }
  if (e.kind === 'brake-fire') s.radio(`${towerName()}: we see fire at your wheels. The fire service is on its way.`, 'atc');
  if (e.type === 'tyresFlat') s.banner('TYRES FLAT — hot brakes melted the fuse plugs', 'caution', 5);
  if (e.type === 'touchdown') {
    audio.event('touchdown', e.fpm);
    if (s.flags.flew) { if (!s.flags.landed) s.td = e; s.flags.landed = true; s.landings++; s.rules?.touchdown(e) /* route: */; if (!s.ai || s.cfg.grade) s.mon.onEvent(e); }
    return;
  }
  if (e.type === 'damage') { if (!s.ai || s.cfg.grade) s.mon.onEvent(e); s.banner(e.what === 'tailstrike' ? 'TAIL STRIKE' : e.what === 'hard' ? 'HARD LANDING' : 'DAMAGE', 'warn', 3); return; }
  if (e.type === 'impact') { if (e.kind === 'overrun' || e.kind === 'veer-off') s.banner('OFF THE RUNWAY', 'warn', 3); return; }
  if (e.type === 'gearLocked') audio.event('gearLocked');
  if (e.type === 'ditched') { s.banner('DITCHED ON WATER', 'caution', 5); s.flags.landed = true; }
  if (e.type === 'fireOut') s.toast(`Engine ${e.index + 1} fire is out.`, 'good');
}

/** The fire banner follows the engines: it stays as long as one burns, goes when the fire is out, and gives way to a new warning (PULL UP) only for the time of that one. */
function keepFire(s) {
  const n = s.ac.engines.flatMap((e, i) => (e.fire ? [i + 1] : [])).join(' + '), b = $('banner'), was = s.fireText;
  s.fireText = !n || s.ac.crashed ? '' : s.ac.type === 'a320' ? `ENG ${n} FIRE` : 'ENGINE FIRE';
  if (was) s.hadFire = true;
  if (s.fireText && !was) { const w = s.sw.find((x) => x.id === 'fire1'); if (w) swTab(w.tab); }   // the overhead panel shows the lit fire switches first
  if (was && was !== s.fireText && b.textContent.startsWith(was)) { b.className = ''; s._bannerT = 0; }
  if (s.fireText && (!b.className || b.textContent === s.fireText)) { if (b.textContent !== s.fireText) b.textContent = s.fireText; if (!b.className) b.className = 'warn'; s._bannerT = 0; }
}

const MASS = { a320: 62000, c172: 1000 };   // kg, a normal weight of the other aircraft (model)
/** Flight phase flags, autopilot limits, collisions, random failures. */
function book(s, h) {
  const ac = s.ac, f = s.flags;
  if (!ac.onGround && ac.airTime > 3 && ac.ra > 30) {
    if (f.landed && ac.ra > 150) { f.landed = false; s.atc.clear.land = false; s.atc.clear.taxiIn = false; s.td = null; }   // went around
    f.flew = true;
  }
  f.rollout = f.landed && onRunway(ac.x, ac.z);
  f.vacated = f.landed && ac.onGround && !insideRunwayArea(ac.x, ac.z);
  if (s._bannerT > 0) { s._bannerT -= h / s.rate; if (s._bannerT <= 0) $('banner').className = ''; }
  keepFire(s);
  if (s._apWarn > 0) s._apWarn -= h;
  // autopilot limits
  if (s.ap.on && !s.ai) {
    if (ac.onGround) disengageAP(s, 'AUTOPILOT OFF');
    else if (ac.ra < 200 && ac.vs < -100 && (s.ap.vert === 'GS' || ac.ra < 150)) disengageAP(s, 'AUTOPILOT OFF — land by hand');
    else if (ac.stallWarn || Math.abs(ac.roll) > 50 || !ac.powered || ac.fail.gyro) disengageAP(s, 'AUTOPILOT OFF');
  }
  // collisions with other aircraft
  const myR = ac.type === 'a320' ? 18 : 5.5;
  const hit = (x, z, y, r) => Math.hypot(ac.x - x, ac.z - z) < (myR + r) * 0.8 && Math.abs(ac.y - y) < 10;
  if (world === skyWorld) for (const p of parked) if (ac.y < 14 && hit(p.x, p.z, 3, p.r)) ac.collide({ what: 'aircraft', reason: 'Collision with a parked aircraft.', id: p, x: p.x, z: p.z, mass: MASS[p.type] });
  for (const t of s.traffic) if (hit(t.x, t.z, t.y, t.r)) ac.collide({ what: 'aircraft', reason: t.air ? 'Mid-air collision with another aircraft.' : 'Collision with another aircraft on the runway.', id: t, x: t.x, z: t.z, mass: MASS[t.type], vx: t.air ? t.vx : t.path?.[t.i + 1] ? Math.sin(t.hdg * DEG) * t.speed : 0, vz: t.air ? t.vz : t.path?.[t.i + 1] ? -Math.cos(t.hdg * DEG) * t.speed : 0 });
  for (const r of net.remote.values()) if (hit(r.pos.x, r.pos.z, r.pos.y, r.type === 'a320' ? 18 : 5.5)) ac.collide({ what: 'aircraft', reason: `Collision with ${r.name}.`, id: r, x: r.pos.x, z: r.pos.z, mass: MASS[r.type], vx: r.vel.x, vz: r.vel.z });
  // random failure in free flight
  if (s.failAt && f.flew && s.t > s.failAt && !ac.onGround) {
    s.failAt = 0;
    freeFailure(s);
  }
  for (let i = s.later.length - 1; i >= 0; i--) if (s.t >= s.later[i][0]) s.later.splice(i, 1)[0][1]();
}

function scenario(s, h) {
  const it = s.item;
  if (s.endRes) return;
  if (s.mode === 'lesson') {
    const st = it.steps[s.stepIdx]; if (!st) return;
    s.stepSt.t += h;
    const bad = it.fail && it.fail(s);
    if (bad) { s.endRes = { ok: false, text: bad }; return; }
    if (st.check(s, s.stepSt, h)) {
      s.stepIdx++; s.stepSt = { t: 0 };
      audio.event('success');
      if (s.stepIdx >= it.steps.length) { s.coach.hint = ''; s.endRes = { ok: true, text: typeof it.done === 'function' ? it.done(s) : it.done }; highlightSwitches(null); }
      else announceStep(s);
    }
  } else if (s.mode === 'emergency') {
    it.update(s, s.st, h);
    if (s.st.active) it.tasks.forEach((t, i) => { const d = !!t.done(s, s.st); s.taskDone[i] = t.live ? d : (s.taskDone[i] || d); });
    const r = it.end(s, s.st);
    if (r) s.endRes = r;
  } else if (s.mode === 'exam') {
    if (s.mon.critical) s.endRes = { ok: false, text: s.mon.result(75).cause };   // a dangerous error ends the test at once
    else if (examFinished(s)) s.endRes = { ok: true };
  } else if (s.mode === 'watch') {
    if (s.ai && s.ai.done) s.endRes = { ok: true, text: 'The demonstration flight is complete. Now it is your turn: go to Flight School.' };
  }
}

/** Puts the investigation report on the debrief. An accident is never a pass, also when the aircraft still rolls. */
function accident(s, r, res, crashed) {
  const p = r.report = s.out.report(); if (!p) return;
  const lesson = s.mode === 'emergency' && !crashed;   // a trained emergency that ended as planned (gear-up landing, ditching) keeps its own result
  if (crashed && p.class !== 'accident') r.grade = 'INCIDENT — AIRCRAFT DAMAGED';
  if (lesson || (p.class !== 'accident' && !crashed && !s.ac.wreck)) return;
  r.text = p.summary;
  if (p.class === 'serious incident' && s.ac.wreck && !(s.cfg.mode === 'watch' && s.ai)) { r.pass = false; r.grade = `SERIOUS INCIDENT — ${p.title.toUpperCase()}`; delete r.next; delete r.nextCfg; }
  if (p.class === 'accident' && !(s.cfg.mode === 'watch' && s.ai)) { r.pass = false; r.grade = `ACCIDENT — ${p.injuries.fatal ? `${p.injuries.fatal} OF ${p.souls.total} PEOPLE DIED` : p.injuries.serious ? `${p.injuries.serious} BADLY HURT, NOBODY DIED` : 'NOBODY DIED'}`; delete r.next; delete r.nextCfg; }
}

// flights-ui: the name of a route flight, and "again" without a second attempt at the flight of the day
const routeTitle = (s) => (s.cfg.route ? `${ROUTES[s.cfg.route].flightNo || 'Kilo Alpha'} to ${SITES[ROUTES[s.cfg.route].to].short}` : '');
const again = () => (lastCfg.daily ? { ...lastCfg, daily: false } : lastCfg);

function finish(s, res) {
  if (s.ended) return;
  s.ended = true; $('vignette').style.opacity = 0;
  const ac = s.ac, it = s.item, m = s.mon.result(75);
  const crashed = ac.crashed;
  let r = { title: it ? it.title : { free: 'Free flight', watch: routeTitle(s) || 'Demonstration flight', multi: 'Shared sky', route: routeTitle(s) }[s.cfg.mode], items: m.items, good: m.good, score: m.score, pass: m.pass, grade: m.grade, text: lead(res.text || '') };
  if (crashed) r.text = ac.crashReason;
  if (s.cfg.mode === 'lesson') {
    r.pass = !!res.ok && !crashed;
    r.grade = crashed ? 'ACCIDENT' : r.pass ? (m.score >= 90 ? 'LESSON COMPLETE — EXCELLENT' : 'LESSON COMPLETE') : 'NOT COMPLETE';
    const nx = LESSONS[LESSONS.indexOf(it) + 1];
    if (r.pass && nx) { r.next = nx.title; r.nextCfg = { mode: 'lesson', id: nx.id, aircraft: nx.aircraft, wx: nx.wx || 'clear', time: 'day' }; }
  } else if (s.cfg.mode === 'emergency') {
    r.tasks = it.tasks.map((t, i) => ({ text: t.text, ok: !!s.taskDone[i] && !(crashed && i === it.tasks.length - 1) }));
    const okN = r.tasks.filter((t) => t.ok).length;
    r.score = Math.round(okN / r.tasks.length * 100);
    r.pass = !!res.ok && !crashed && r.score >= 60;
    r.grade = crashed ? 'ACCIDENT' : s.incap ? 'UNCONSCIOUS — NO OXYGEN MASK' : r.pass ? 'SURVIVED — CORRECT PROCEDURE' : 'SURVIVED — WITH ERRORS';
    r.items = m.items.filter((i) => i.critical || i.pts >= 8);
  } else if (s.cfg.mode === 'exam') {
    r.text = crashed ? r.text : m.pass ? `Checkride passed. ${it.licence === 'PPL' ? 'You are now a private pilot.' : 'You are now type rated on the Airbus A320.'}` : m.critical ? m.cause : 'Checkride failed: below 75 points. Train the weak items and fly it again.';
  } else if (s.cfg.mode === 'watch' && !crashed && s.ai) {
    r.grade = 'DEMONSTRATION COMPLETE'; r.pass = true; r.score = null; r.items = []; r.good = [];
  } else {
    r.pass = !crashed && !m.critical;
    if (m.critical && !crashed) r.text = m.cause;
    r.grade = crashed ? 'ACCIDENT' : m.critical ? 'UNSAFE FLIGHT' : m.score >= 90 ? 'PROFESSIONAL' : m.score >= 75 ? 'SAFE FLIGHT' : 'NEEDS TRAINING';
  }
  accident(s, r, res, crashed);
  const mm = `${Math.floor(s.t / 60)} min ${Math.floor(s.t % 60)} s`;
  r.stats = [['Flight time', mm], ['Landings', String(s.mon.landings)]];
  if (m.landing) r.stats.push(['Touchdown', `${Math.round(m.landing.fpm)} fpm, ${Math.round(m.landing.kt)} kt, ${m.landing.dev.toFixed(1)} m off centre`]);
  if (r.report) {   // the short form of the investigation report; the whole object is in r.report
    const p = r.report, i = p.injuries, n = p.souls;
    r.stats.push(['Class', p.class.charAt(0).toUpperCase() + p.class.slice(1)], ['On board', `${n.total}: ${n.pilots} pilot${n.pilots > 1 ? 's' : ''}${n.cabinCrew ? `, ${n.cabinCrew} cabin crew` : ''}, ${n.passengers} passenger${n.passengers === 1 ? '' : 's'}`], ['Injuries', i.fatal + i.serious + i.minor ? `${i.fatal} fatal, ${i.serious} serious, ${i.minor} minor` : 'None'], ['Damage', p.damage.charAt(0).toUpperCase() + p.damage.slice(1)]);
    if (p.class !== 'normal') r.stats.push(['Probable cause', p.probableCause]);
    if (p.contributing.length) r.stats.push(['Contributing', p.contributing.join(' ')]);
    if (p.licence.action !== 'none') r.stats.push(['Licence', p.licence.text]);
    p.session = { mode: s.cfg.mode, id: it?.id, pass: r.pass, date: new Date().toISOString().slice(0, 16).replace('T', ' ') };
    if (s.flight) r.route = closeRoute(s, p);   // route: the one result. null when it did not end at the stand
    if (!s.cfg.mode.match(/watch/) || !s.ai) recordFlight(store.data, p, r.route);   // store.record saves it
  }
  if (!s.cfg.mode.match(/watch/) || !s.ai) store.record({ mode: s.cfg.mode, id: it?.id, aircraft: ac.type, minutes: s.t / 60, landings: s.mon.landings, fpm: m.landing && !crashed ? m.landing.fpm : null, pass: r.pass, score: r.score ?? 0, grade: r.grade, title: r.title });
  // the reason stands first: the longer comment, and a high score of a flight that failed for another reason, go to the flight details
  if (!crashed && (res.text || '').trim() !== lead(res.text || '')) r.stats.push(['Comment', res.text]);
  if (!r.pass && /lesson|exam/.test(s.cfg.mode) && r.score >= 75) { r.stats.push(['Flight score', `${r.score} / 100`]); r.score = null; }
  if (!(crashed && fx.state.burning)) audio.setPaused(true);   // the fire and the sirens go on behind the report
  if (!crashed) audio.event(r.pass ? 'success' : 'fail');   // no tune after an accident
  $('moment').className = 'ui'; primer.hide();
  showModal(debriefHTML(r), (act) => {
    if (act === 'retry') startSession(again());
    else if (act === 'next') startSession(r.nextCfg);
    else { endSession(); closeModal(); showMenu('home'); }
  });
}

function togglePause() {
  const s = S; if (!s || s.ended) return;
  if (s.paused) { s.paused = false; closeModal(); audio.setPaused(false); return; }
  s.paused = true; audio.setPaused(true); releaseStarter();
  showModal(pauseHTML(s.item ? s.item.title : routeTitle(s) || 'Free flight', s.cfg.mode === 'free' || s.cfg.mode === 'multi' || (s.cfg.mode === 'watch' && !s.ai), !!s.cfg.daily), (act) => {
    if (act === 'resume') togglePause();
    else if (act === 'retry') startSession(lastCfg);
    else if (act === 'end') { s.paused = false; finish(s, { ok: true }); }
    else { endSession(); closeModal(); showMenu('home'); }
  });
  const now = [s.rate > 1 && `Time ×${s.rate}`, mouseYoke && 'Mouse flying', net.on && net.status].filter(Boolean).join(' · ');   // the cabin strip has not always room for these
  if (now) { const p = document.createElement('p'); p.className = 'pstate'; p.textContent = now; $('modalBox').querySelector('.stack')?.after(p); }
}

// ---------------------------------------------------------------------------- views
function setView(v) {
  if (v === 'cabin' && S?.ac.type !== 'a320') v = 'cockpit';   // the Cessna has one room only
  if (S && v !== cam.view) fadeFrom(0.6, 220);
  cam.view = v; cam.yaw = 0; cam.pitch = v === 'cockpit' || v === 'cabin' ? 0 : 0.17; cam.dist = 1; cam.fly = null;
  document.body.className = v === 'cockpit' || v === 'cabin' ? v : 'external';
  if (S) S.model.userData.setCockpitView?.(v === 'cockpit');
  panel.resize?.();
}

function placeModel(s, dt) {
  const ac = s.ac, o = ac.toWorld(tmp);
  vP.set(o.p[0], o.p[1], o.p[2]); vR.set(o.r[0], o.r[1], o.r[2]); vU.set(o.u[0], o.u[1], o.u[2]); vF.set(o.f[0], o.f[1], o.f[2]);
  m4.makeBasis(vR, vU, vA.copy(vF).negate());
  s.model.position.copy(vP);
  s.model.quaternion.setFromRotationMatrix(m4);
  const jet = ac.type === 'a320', on = ac.sys.battery && ac.batteryCharge > 0, L = ac.sys.lights;
  s.mstate ??= { engines: ac.engines.map(() => ({})), lights: {}, gearComp: [0, 0, 0] };
  const ms = s.mstate;
  ms.elevator = ac.surf.elevator; ms.aileron = ac.surf.aileron; ms.rudder = ac.surf.rudder; ms.trim = ac.ctl.trim;
  ms.flaps = ac.flapFrac; ms.gear = ac.surf.gearPos; ms.gearNose = ac.fail.gearStuck === 'nose' ? 0 : undefined;   // the nose leg stays in its bay ms.steer = ac.surf.steer; ms.wheelRot = ac.wheelRot;
  ms.gearComp[0] = ac.gearComp[0]; ms.gearComp[1] = ac.gearComp[1]; ms.gearComp[2] = ac.gearComp[2];
  ms.spoilers = ac.surf.spoilerPos; ms.reverse = ac.surf.reversePos;
  ac.engines.forEach((e, i) => { const m = ms.engines[i]; m.n = jet ? e.n1 / 100 : e.rpm / 2700; m.running = e.running; m.fire = e.fire; m.smoke = e.smoke; });
  ms.propAngle = ac.propAngle; ms.propRpm = ac.engines[0].rpm;
  ms.lights.beacon = on && L.beacon; ms.lights.nav = on && L.nav; ms.lights.strobe = on && L.strobe; ms.lights.landing = on && L.landing; ms.lights.taxi = on && L.taxi; ms.lights.cabin = on;
  ms.time = s.t; ms.night = world.isNight;
  s.model.userData.update?.(ms, dt);
  castFake(shadow, ac.type, ac.x, ac.z, ac.hdg, ac.agl, s.wx.cloudCover);   // ground shadow (the world may draw real ones instead)
}

function updateCamera(s, dt) {
  const ac = s.ac, spec = ac.spec;
  const size = spec.dims.length;
  const hd = ac.hdg * Math.PI / 180;
  const gyAt = (x, z) => groundHeight(x, z) + 1.5;
  camera.clearViewOffset();
  let fov = 55;
  // a short establishing move after the start: picture only, it uses the wall clock, the simulation never waits for it
  const intro = calm ? 0 : 1 - easeOut(clamp((performance.now() - cam.t0) / 520, 0, 1));
  if (cam.view === 'cockpit') {
    const eye = s.model.userData.eye || vA.set(0, 0.5, -0.3);
    camera.position.copy(eye).applyQuaternion(s.model.quaternion).add(vP);
    eLook.set(cam.pitch, cam.yaw, 0);
    camera.quaternion.copy(s.model.quaternion).multiply(qLook.setFromEuler(eLook));
    // shake: ground roll, stall buffet, turbulence
    const amp = (ac.onGround ? Math.min(0.012, ac.gs * 0.00016) * (ac.surface === 'grass' ? 4 : 1) : 0) + ac.stallSigma * 0.035 + s.wx.turbulence * 0.006 + (ac.engines[0].rough || 0) * 0.004;
    if (amp > 0) camera.position.add(vA.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(amp * 2));
    fov = cam.fov + 8 * intro;
    const ph = $('panel').clientHeight;
    camera.setViewOffset(window.innerWidth, window.innerHeight, 0, ph * 0.42, window.innerWidth, window.innerHeight);
  } else if (cam.view === 'cabin' && cabin) {
    fov = cam.fov; cabin.setView(camera, cam.place, cam.yaw, cam.pitch);
  } else if (cam.view === 'chase' || cam.view === 'orbit') {
    const d = (size * (cam.view === 'chase' ? 1.25 : 1.6) * cam.dist * fx.stand() + 7) * (1 + 0.5 * intro);
    const yaw = (cam.view === 'chase' ? hd + fx.swing() : 0) + Math.PI - cam.yaw + 0.35 * intro;
    const el = clamp(cam.pitch + 0.12 * intro, -0.3, 1.4);
    vT.set(vP.x + Math.sin(yaw) * Math.cos(el) * d, vP.y + Math.sin(el) * d + size * 0.08, vP.z - Math.cos(yaw) * Math.cos(el) * d);
    vT.y = Math.max(vT.y, gyAt(vT.x, vT.z));
    if (cam.view === 'chase' && camera.position.distanceTo(vT) < 400) camera.position.lerp(vT, 1 - Math.exp(-dt * 7)); else camera.position.copy(vT);
    camera.lookAt(vA.set(vP.x + Math.sin(hd) * size * 0.3, vP.y + size * 0.05, vP.z - Math.cos(hd) * size * 0.3));
  } else if (cam.view === 'tower') {
    camera.position.set(...AIRPORT.towerView);
    camera.lookAt(vP);
    fov = clamp(Math.atan(size * 2.2 / camera.position.distanceTo(vP)) * 2 * 180 / Math.PI, 1.8, 45);
  } else if (cam.view === 'flyby') {
    if (!cam.fly || cam.fly.distanceTo(vP) > Math.max(500, ac.gs * 9)) {
      const side = (Math.random() < 0.5 ? -1 : 1) * (size * 1.3 + 12);
      cam.fly = new THREE.Vector3(vP.x + ac.vel[1] * 4.5 + Math.cos(hd) * side, 0, vP.z - ac.vel[0] * 4.5 + Math.sin(hd) * side);
      cam.fly.y = Math.max(gyAt(cam.fly.x, cam.fly.z) + 0.5, vP.y - ac.vel[2] * 4.5 - size * 0.25);
    }
    camera.position.copy(cam.fly);
    camera.lookAt(vP);
    fov = clamp(Math.atan(size * 1.6 / camera.position.distanceTo(vP)) * 2 * 180 / Math.PI, 6, 50);
  }
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  // the captain's card covers the right side: the picture moves to the left, so that the aircraft stays in sight
  const aside = duty.on && document.body.className === 'external' ? 0.14 : 0;
  cam.aside += (aside - cam.aside) * (calm ? 1 : 1 - Math.exp(-dt * 5));
  if (cam.aside > 0.001 && document.body.className === 'external') camera.setViewOffset(window.innerWidth, window.innerHeight, cam.aside * window.innerWidth, 0, window.innerWidth, window.innerHeight);
}

function flash(a) { const f = $('flash'); f.style.transition = 'none'; f.style.opacity = a; requestAnimationFrame(() => { f.style.transition = 'opacity .7s'; f.style.opacity = 0; }); }

// ---------------------------------------------------------------------------- instrument data
/** Heading on the instruments. A real airport shows its real magnetic course. */
const mag = (h) => (AIRPORT.hdgOffset ? wrap360(h + AIRPORT.hdgOffset) : h);
const D = { speeds: {}, ap: {}, ils: {}, engines: [], fuel: {}, flaps: {}, gear: {}, wind: {}, map: { route: [], traffic: [] } };
/** Cabin pressure of the A320 (model). The controller holds the cabin low: 8,000 ft at 39,000 ft, the field height for the landing. With the pressure lost the cabin goes to the altitude of the aircraft. */
const psi = (ft) => 14.696 * (1 - 6.8756e-6 * ft) ** 5.2559;
function cabinPressure(s) {
  const ac = s.ac, c = s._cab ??= { t: s.t, out: {} }, dt = Math.max(0, s.t - c.t); c.t = s.t; c.lost ||= !!s.flags.cabin;
  const want = c.lost ? ac.altFt : Math.min(ac.altFt, Math.max(ac.altFt * 8000 / 39000, MSL_OFFSET / FT));
  const old = c.alt ??= want, max = (c.lost ? (s.item?.id === 'e11' ? 180000 : 3000) : want > old ? 800 : 500) * dt / 60;   // ft in this step. e11: the cabin is at 35,000 ft in about 10 seconds
  c.alt = old + clamp(want - old, -max, max);
  if (dt > 0) c.vs = (c.vs ?? 0) + ((c.alt - old) / dt * 60 - (c.vs ?? 0)) * Math.min(1, dt * 2);
  return Object.assign(c.out, { altFt: c.alt, vsFpm: c.vs ?? 0, dpPsi: psi(c.alt) - psi(ac.altFt) });
}
function panelData(s) {
  const ac = s.ac, sp = ac.spec, ap = s.ap, jet = ac.type === 'a320', c = ac.ctl;
  const d = D;
  d.type = ac.type; d.powered = ac.powered; d.onGround = ac.onGround;
  d.ias = ac.iasInd; d.iasTrend = ac.accelKt * 10; d.iasFailed = false;
  d.tas = ac.tas / KT; d.gs = ac.gs / KT; d.mach = ac.mach;
  d.alt = ac.altInd; d.ra = ac.ra; d.vs = ac.vsInd; d.hdg = mag(ac.hdgInd); d.trk = mag(ac.track);
  d.pitch = ac.pitchInd; d.roll = ac.rollInd; d.slip = clamp(-ac.ny / 0.12, -1, 1);
  d.alpha = ac.alpha * 57.3; d.nz = ac.nz; d.turnRate = ac.turnRate;
  const stall = ac.stallSpeedKt(Math.max(1, ac.nz));
  const S2 = d.speeds;
  if (jet) {
    const fi = Math.ceil(ac.surf.flapPos - 0.02);
    Object.assign(S2, { vs0: stall, vs1: stall, vls: stall * 1.23, vmax: Math.min(fi > 0 ? sp.flaps[fi].vfe : 999, ac.surf.gearPos > 0 ? sp.limits.vle : 999, sp.limits.vmo), v1: sp.speeds.v1, vr: sp.speeds.vr, v2: sp.speeds.v2, greenDot: sp.speeds.greenDot, vapp: sp.speeds.vapp, vne: sp.limits.vmo, vno: sp.limits.vmo, vfe: fi > 0 ? sp.flaps[fi].vfe : null });
  } else Object.assign(S2, { vs0: sp.speeds.vs0, vs1: sp.speeds.vs1, vfe: 85, vno: sp.limits.vno, vne: sp.limits.vne, vr: sp.speeds.vr, vapp: sp.speeds.vapp });
  d.stall = ac.stallWarn; d.qnh = ac.baro; d.std = s.std;   // route:
  const apOn = ap.on && !(ap.visual && ap.apprArmed);   // flown by eye: the hands of the pilot, no autopilot mode on the displays
  Object.assign(d.ap, { on: apOn, athr: ap.athr, lat: apOn ? ap.lat : '', vert: apOn ? (ap.vert === 'SPD' ? 'CLB' : ap.vert) : '', spdSel: ap.spdSel, hdgSel: mag(ap.hdgSel), altSel: ap.altSel, vsSel: ap.vsSel, apprArmed: apOn && ap.apprArmed, locCaptured: apOn && ap.locCaptured, gsCaptured: apOn && ap.gsCaptured });
  d.fd = apOn ? (d._fd ??= {}) : null;
  if (d.fd) { d.fd.pitch = ap.pitchT; d.fd.roll = ap.bankT; }
  const g = approachGeometry(ap.ilsEnd, ac.x, ac.y - sp.cgHeight, ac.z);
  const e = AIRPORT.runway.ends[ap.ilsEnd];
  const tuned = !!e.ilsId /* route: */ && g.dist > -3200 && g.dist < 46000 && Math.abs(g.locDeg) < 35;
  if (tuned) { d.ils = d._ils ??= {}; Object.assign(d.ils, { tuned: true, id: e.ilsId, freq: e.ilsFreq, crs: mag(e.hdg), loc: clamp(-g.locDeg / 0.8, -2.6, 2.6), gs: g.dist > 0 ? clamp(-g.gsDeg / 0.35, -2.6, 2.6) : 0, dmeNm: g.dmeNm }); }
  else d.ils = null;
  d.marker = Math.abs(g.xtk) < 500 && ac.ra < 3000 ? (Math.abs(g.along + 7400) < 350 ? 'OM' : Math.abs(g.along + 1050) < 180 ? 'MM' : null) : null;
  d.engines.length = ac.engines.length;
  ac.engines.forEach((en, i) => { const o = d.engines[i] ??= {}; o.n1 = en.n1; o.n2 = en.n2; o.egt = en.egt; o.ff = en.ff; o.oilP = en.oilP; o.oilT = en.oilT; o.rpm = en.rpm; o.running = en.running; o.failed = en.failed; o.fire = en.fire; o.starting = en.starting; o.reverse = ac.surf.reversePos > 0.5; });
  d.fuel.kg = ac.fuelKg; d.fuel.tanks = ac.tanks; d.fuel.sel = ac.sys.fuelSel; d.fuel.shutoff = ac.sys.fuelShutoff; d.fuel.capKg = sp.fuelCapKg;
  // displays of the abnormal situations
  const tc = s.tcas, th = (tc.ra || tc.ta) && tc.threat;
  if (th) { d.tcas = d._tcas ??= { intruder: {} }; d.tcas.ra = tc.ra ? (tc.ra.sense > 0 ? 'climb' : 'descend') : null; d.tcas.vsT = tc.ra?.vsT; Object.assign(d.tcas.intruder, { x: th.t.x, z: th.t.z, relAltFt: th.dh, trend: Math.abs(th.t.vs) < 500 ? 0 : Math.sign(th.t.vs) }); }
  else d.tcas = null;
  const fl = d.fail ??= {}; fl.spdLim = jet && ac.fail.pitotBlocked; fl.com = !jet && !!ac.fail.radio;   // blocked pitot or static port: the real display shows a wrong value and no flag
  d.brakeT = jet ? ac.brakeT : null; d.gear.gravity = ac.sys.gravityGear; d.cabin = jet ? cabinPressure(s) : null;
  if (jet) d.elec = null;
  else {      // model: the alternator holds 28 V; on the battery alone the bus is below 24.5 V (LOW VOLTS) and falls with the charge
    const chg = ac.anyEngine && ac.sys.alternator && !ac.fail.alternator, el = d.elec ??= {};
    el.volts = chg ? 28 : 20.5 + 3.9 * ac.batteryCharge; el.amps = chg ? Math.round((1 - ac.batteryCharge) * 20) : -Math.round(ac.elecLoad * 35);
  }
  d.flaps.index = c.flapIndex; d.flaps.count = sp.flaps.length; d.flaps.label = sp.flaps[c.flapIndex].label; d.flaps.pos = ac.flapFrac;
  d.gear.pos = ac.surf.gearPos; d.gear.retractable = sp.gear.retractable;
  // each leg has its own downlock: left, nose, right (as on the display). A leg that is stuck or broken is never green.
  const lk = d.gear.locked ??= [false, false, false];
  [1, 0, 2].forEach((leg, i) => { lk[i] = ac.surf.gearPos >= 0.99 && !ac.damage.gear[leg] && !(leg === 0 && ac.fail.gearStuck === 'nose'); });
  d.spoilers = ac.surf.spoilerPos; d.spoilersArmed = c.spoilersArmed;
  d.trim = c.trim; d.throttle = c.throttle; d.brakes = c.brake; d.parkBrake = c.parkBrake;
  d.wind.dir = mag(s.wx.windDir); d.wind.kt = s.wx.windKt; d.oat = s.wx.tempC - 0.0065 * ac.y;
  const w = s._warn;
  d.warnings = w.list; d.masterWarn = w.masterWarn; d.masterCaut = w.masterCaut;
  d.time = s.t;
  const hr = (s.wx.hour + s.t / 3600) % 24;
  d.clock = `${String(Math.floor(hr)).padStart(2, '0')}:${String(Math.floor(hr * 60 % 60)).padStart(2, '0')}:${String(Math.floor(s.t % 60)).padStart(2, '0')}`;
  d.xpdr = ac.sys.xpdr; d.com = s.atc.station.freq;
  const m = d.map; m.x = ac.x; m.z = ac.z; m.hdg = ac.hdg; m.rangeNm = s.rangeNm; m.ilsEnd = ap.ilsEnd;
  if (s.flight) { routePanel(s, d); d.route.nav = ap.on && ap.lat === 'NAV'; } else { d.route = null; m.route = []; m.site = null; }   // route:
  m.traffic.length = 0;
  for (const t of s.traffic) m.traffic.push({ x: t.x, z: t.z, altFt: t.altFt, name: t.name });
  for (const r of net.remote.values()) m.traffic.push({ x: r.pos.x, z: r.pos.z, altFt: (r.pos.y + MSL_OFFSET) / FT, name: r.name });
  return d;
}

// ---------------------------------------------------------------------------- DOM panels (a few times per second)
let uiLast = 0;
const uiC = {};   // what the DOM shows now: write only on a change (a write restarts CSS animations)
const setText = (id, t) => { if (uiC[id] !== t) { uiC[id] = t; $(id).textContent = t; } };
const setHTML = (id, h) => { if (uiC[id] !== h) { uiC[id] = h; $(id).innerHTML = h; } };
const setClass = (id, c) => { if (uiC['.' + id] !== c) { uiC['.' + id] = c; $(id).className = c; } };
const setHidden = (id, v) => { if (uiC['?' + id] !== v) { uiC['?' + id] = v; $(id).hidden = v; } };
function setBody(k, v) { if (uiC['@' + k] !== v) { uiC['@' + k] = v; document.body.toggleAttribute('data-' + k, v); } }
const LAMP = { ON: 'on', RUN: 'on', AVAIL: 'on', START: 'trans', LO: 'sel', MED: 'sel', MAX: 'sel' };
const VIEW_NAME = { cockpit: 'Cockpit', chase: 'Chase', tower: 'Tower', flyby: 'Fly-by', orbit: 'Orbit' };
const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const num = (n) => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US');
/** Card title and the rest of the words. Praise at the start ("Good.") is not a title. */
// ponytail: the title is the first short sentence of the voice text. Upgrade: a real `title` on each lesson step (scenarios.js).
function headline(text) {
  let rest = text, m;
  while ((m = /^(.+?[.!?]+)\s+(.*)$/s.exec(rest)) && /^(good|see|well done|yes|ok(ay)?)\W*$/i.test(m[1])) rest = m[2];
  const h = (m ? m[1] : rest).replace(/[.!]+$/, '');
  return h.length <= 44 ? [h, m ? m[2] : ''] : ['', text];
}
// ---- the captain's duties: cabin strip, and the card after the stop
const PLACE = { window: 'Window seat', aisle: 'Aisle', galley: 'Galley', lav: 'Lavatory', door: 'Door' };
const CALL = { 'Request landing clearance': 'Request landing', 'Call the tower: inbound for landing': 'Inbound for landing', 'Report "ready for departure"': 'Ready for departure', 'Report "runway vacated"': 'Runway vacated', 'Report "going around"': 'Going around', 'Report "TCAS RA"': 'TCAS RA', 'Report "clear of conflict"': 'Clear of conflict' };   // short words for the compact radio
const duty = { on: false, need: [] };   // on: the card is open. need: the switches that the step still needs
/** People who are outside now. Never more than the people who can leave. */
const outside = (s) => Math.min(Math.max(s.cabinStatus?.out || 0, s.out.people.reduce((n, p) => n + (p.out ? 1 : 0), 0)), s.out.state.alive ?? s.out.souls.total);
const leaving = (s) => s.cabin.evac.ordered || s.out.state.evac.seconds > 0;
/** What the cabin does now, the most important thing first: [words, colour]. */
function cabinWords(s, call) {
  const ac = s.ac, cab = s.cabin, p = s.people || {}, jet = ac.type === 'a320', n = s.out.souls.total;
  if (leaving(s)) return [`Evacuating ${outside(s)} / ${n}`, ''];
  if (p.brace) return ['Brace', 'amber'];
  if (!jet) return [`${n} on board`, ''];
  if (p.masks) return ['Masks down', 'amber'];
  if (cab.smoke > 0.02) return ['Smoke in cabin', 'amber'];
  if (cab.work) return [{ help: 'Crew in cockpit', ask: 'Checking for injuries', seated: 'Crew sitting down' }[cab.work.kind] || 'Preparing', ''];
  if (cab.secure) return ['Cabin secure', 'good'];
  if (cab.medical) return ['Medical case', ''];   // the green word stays more important: the landing needs it
  if (!ac.onGround) return [!call && cab.seatBelt && cabin?.life?.crew.every((c) => c.pilot || c.sits) ? 'Cabin crew seated' : 'Service', ''];
  return [p.phase === 'gate' ? 'At the gate' : p.phase === 'boarding' && (!p.pax || cabin?.status.standing) ? 'Boarding' : 'Boarded', ''];
}
/** The steps after the stop that apply here. ok: the aircraft confirms it. A brake fire: no parking brake on hot brakes, and the engines do not burn. */
function dutySteps(s) {
  const ac = s.ac, y = ac.sys, id = (n) => s.sw.find((w) => w.id === n), step = (head, what, ids, on) => { const need = ids.filter((n) => id(n).get() !== on); return { head, key: 'O', what, ids, need, ok: !need.length }; };
  const w = ac.wreck?.fire, L = ac.ditched || w?.kind === 'brake' ? [] : [{ head: 'Set the parking brake', key: 'B', what: 'Parking brake', ids: [], need: [], ok: ac.ctl.parkBrake }];
  if (ac.type !== 'a320') return [...L, step('Cut the mixture', 'Overhead · Engine', ['mixture'], false)];
  if (ac.engines.some((e) => e.fire) || (w && w.kind !== 'brake')) s._fireDuty = true;   // it stays a duty when the flames are out
  L.push(step('Switch off both engine masters', 'Overhead · Engines', ['eng1', 'eng2'], false));
  if (s._fireDuty) L.push(step('Press both FIRE push-buttons', 'Overhead · Engines', ['fire1', 'fire2'], true));
  return L;
}
/** What the crew (Cessna: the pilot) sees now: [words, colour]. */
function crewSees(s) {
  const ac = s.ac, jet = ac.type === 'a320', f = ac.wreck?.fire, hot = f?.kind === 'brake', w = hot ? '' : f?.where, smoke = s.cabin.smoke || 0, [l, r] = ac.engines.map((e) => e.fire), who = jet ? 'Crew · ' : '';
  if (leaving(s) && ac.anyEngine) return ['Engine still running.', ''];
  if (ac.ditched) return [who + 'Water comes in at the rear.', ''];
  if (jet && s.aftermath && !s.aftermath.crew && !leaving(s)) return [who + 'Checking the cabin.', 'quiet'];
  if (f && !fx.state.burning && rescue.status.foam > 0.2 && smoke <= 0.12) return [who + 'The fire is out.', 'quiet'];
  if (w || l || r) return [who + 'Fire ' + (w === 'nose' || !jet && !w ? 'at the nose.' : w === 'left' || w === 'right' ? `on the ${w} side.` : w || (l && r) ? 'on both sides.' : `on the ${l ? 'left' : 'right'} side.`), ''];
  if (smoke > 0.02) return [who + (smoke > 0.12 ? 'Smoke in the cabin.' : 'A little smoke in the cabin.'), smoke > 0.12 ? '' : 'amber'];
  if (hot) return [who + `Smoke from the ${f.where === 'left' || f.where === 'right' ? f.where + ' ' : ''}wheels.`, 'amber'];   // not a reason to evacuate by itself: the fire service first
  return [who + (jet ? 'No fire or smoke in the cabin.' : 'No fire or smoke.'), 'quiet'];
}
/** Opens the tab with the controls of the step, and puts the focus on the first one. */
function dutyPanel() {
  const el = duty.need.length ? S.sw.find((w) => w.id === duty.need[0]) : null; if (el) swTab(el.tab);
  (el?.el || $('swTabs').querySelector('.sel'))?.focus({ preventScroll: true });
}
/** After the stop Tab is "skip": the arrows and Enter work the open overhead panel. Returns true when the key was for the panel. */
function panelKey(e) {
  const box = $('switches'), at = document.activeElement; if (!box.classList.contains('open') || !box.contains(at)) return false;
  if (e.code === 'Enter') { e.preventDefault(); if (!e.repeat) at.click(); return true; }
  if (!e.code.startsWith('Arrow')) return false;
  const all = [...box.querySelectorAll('button')].filter((b) => b.offsetParent); all[clamp(all.indexOf(at) + (/Left|Up/.test(e.code) ? -1 : 1), 0, all.length - 1)]?.focus();
  return true;
}
function updateDuty(s) {
  const ac = s.ac, cab = s.cabin, a = s.aftermath, lost = ac.crashed && !ac.wreck?.survivable;
  if (!s.ended) {   // the report hides everything: no change then
    // no aftermath: a normal stop after an engine fire. A trained emergency keeps its procedure card and gets the call in the cabin strip
    const said = cab.pa.at(-1), asked = a ? a.calm || !s._moment : s.mode !== 'emergency' && !s.endRes && (cab.decision || (cab.remainSeated && s.t - said?.t < 5));
    duty.on = !s.ai && !lost && !!asked && (a ? a.stopT > 0 && ac.gs < 2 : cab.stopped);
    setBody('quiet', lost); setBody('post', duty.on);
  }
  if (duty.on && !s._duty) primer.hide();
  const gone = leaving(s), all = duty.on ? dutySteps(s) : [], no = gone ? all.findIndex((t) => t.need.length && ac.anyEngine) : all.findIndex((t) => !t.ok), step = all[no], ids = step?.ids || [];
  const k = duty.on ? (step?.head || '-') + step?.need : '';
  if (s._duty !== k && (duty.on || s._duty)) {   // the panel shows the controls of this step
    const was = s._duty; s._duty = k; duty.need = step?.need || [];
    for (const w of s.sw) w.el.classList.toggle('step', ids.includes(w.id));
    for (const g of $('swBody').children) g.classList.toggle('step', !!g.querySelector('.sw.step'));
    const inside = $('switches').contains(document.activeElement); highlightSwitches(duty.on ? duty.need : s.mode === 'lesson' ? s.item.steps[s.stepIdx]?.hi : null);
    if (duty.on && s.ui.switchesOpen && (inside || !was)) dutyPanel();
  }
  if (!duty.on) return;
  const sure = !gone && !cab.danger && s.t - cab._sure <= 5, [sees, look] = crewSees(s), eta = a ? Math.ceil(a.arrivalT - a.stopT) : 0, n = outside(s), total = s.out.souls.total, seated = cab.remainSeated;
  setHidden('afFire', !a); setText('afEta', eta > 0 ? `ETA  ${String(Math.floor(eta / 60)).padStart(2, '0')}:${String(eta % 60).padStart(2, '0')}` : 'On scene');
  setText('afCrew', sees); setClass('afCrew', look);
  setText('afHead', gone ? (s.out.state.evac.done ? 'Evacuation complete' : 'Evacuating') : sure ? 'Confirm evacuation' : seated ? 'Remain seated' : step ? step.head : 'Give the cabin an order');
  const say = sure ? 'Press 9 again within five seconds.' : seated && !gone ? (ac.type === 'a320' ? 'The cabin crew received your order.' : 'The people on board stay in their seats.') : '';
  setHidden('afText', !say); setText('afText', say);
  const task = !!step && !sure; setHidden('afTask', !task); setHidden('afProg', !task || gone);
  if (task) { setText('afKey', step.key); setText('afWhat', step.what); setText('afNo', `${String(no + 1).padStart(2, '0')} / ${String(all.length).padStart(2, '0')}`); setHTML('afProg', all.map((t, i) => `<i class="${t.ok ? 'done' : i === no ? 'now' : ''}"></i>`).join('')); }
  // the two orders have the same weight. A new danger after "remain seated" brings the other order back
  setHidden('afChoice', gone || !(sure || (seated ? cab.danger : !step))); setHidden('afStay', seated); setText('afGoT', sure ? 'Confirm' : 'Evacuate');
  setText('afOut', String(n)); setText('afAll', '/ ' + total); setHidden('afBar', !gone);
  if (gone && uiC.afK !== n) { uiC.afK = n; $('afBar').style.setProperty('--k', (n / total).toFixed(3)); }
  setHidden('afSkip', !a);
}
// ---- route-hud: the screens of a flight from airport to airport. Data: s.route and s.watch (route-session.js). s.lane = what the player opened: { time, baro, log, choice, ... }
const mmss = (sec) => (sec == null ? '--:--' : [sec / 60, sec % 60].map((v) => String(Math.floor(v)).padStart(2, '0')).join(':'));
const kg = (v) => num(Math.round(v)) + ' kg';
/** A new speed of time from a key or a button. The row under the strip says why it cannot go faster; without the strip the banner says it. */
function stepRate(s, rate) { const L = s.lane; L.time = true; L.timeT = performance.now(); closeBaro(s); s.setRate($('route').offsetParent ? Math.min(rate, s.accel.max) : rate); }
/** The altimeter box: left and right 1 hPa, up STD, down the last QNH, Enter keeps, Escape brings the old setting back. The arrows fly the aircraft again after 6 quiet seconds. */
function openBaro(s) {
  const L = s.lane; if (L.baro) return closeBaro(s); if (!L.strip) return s.banner('Close the checklist first', 'info', 2);
  L.baro = { std: s.std, hPa: s.ac.baro }; L.baroT = performance.now(); L.time = false; K.ArrowLeft = K.ArrowRight = K.ArrowUp = K.ArrowDown = false;
  updateUI(s, true); $('rtSet').focus({ preventScroll: true });
}
function closeBaro(s, undo) { const L = s.lane; if (!L.baro) return; if (undo) { if (L.baro.std) s.setStd(); else s.setBaro(L.baro.hPa); } L.baro = null; $('rtSet').blur(); }
function turnBaro(s, k) { if (s.std) s.setStd(false); else s.setBaro(s.ac.baro + k); s.lane.baroT = performance.now(); }
/** Shift N. False: this flight has no log. */
function toggleLog(s) { if (!s.flight?.route.vfr || s.ai) return false; const L = s.lane, open = !!$('navlog').offsetParent; if (s.cl.open) { s.cl.open = false; syncChecklist(s); } L.log = !open; L.leg = null; if (open && $('navlog').contains(document.activeElement)) document.activeElement.blur(); updateUI(s, true); return true; }
/** Keys for the part that is open. True: the aircraft does not get this key. */
function routeKey(e, s) {
  const L = s.lane, c = e.code, at = document.activeElement; if (!L) return false;
  if (L.baro && at === $('rtSet') && /^(Arrow|Enter)/.test(c)) { if (c === 'Enter') closeBaro(s); else if (/Left|Right/.test(c)) turnBaro(s, c === 'ArrowLeft' ? -1 : 1); else { s.setStd(c === 'ArrowUp'); L.baroT = performance.now(); } updateUI(s, true); return true; }
  if (c === 'Escape' && !e.repeat) { if (L.baro) { closeBaro(s, true); updateUI(s, true); return true; } if ($('navlog').offsetParent) return toggleLog(s); }
  if (/^Arrow(Up|Down)/.test(c) && $('navlog').contains(at)) { $('nlLegs').scrollBy({ top: c === 'ArrowUp' ? -60 : 60 }); return true; }
  if (L.choice && c === 'Tab') { const b = [$('dvGo'), $('dvStay')], i = b.indexOf(at) + (e.shiftKey ? (at === b[0] ? -1 : at === b[1] ? -1 : 2) : 1); if (b[i]) b[i].focus(); else at.blur(); return true; }   // Divert, Stay, then the aircraft again
  if (c === 'Enter' && $('divert').contains(at)) { if (!e.repeat) at.click(); return true; }
  return false;
}
/** The navigation log: heading and time of each leg, worked out one time for each plan, as a pilot does on the ground: planned speed, height and forecast wind. */
const CLIMB_FPM = 640;   // Cessna, mean of the climb to 3,500 ft (dev/check/route-hud.mjs compares the times with a flight)
function navLog(s) {
  const F = s.flight, R = F.route, P = F.plan, wx = s.wx, sp = s.ac.spec.speeds, name = (id) => (SITES[id].def?.runway.ends['09'].name || '09'), rwy = name(F.dest), A = wx.dep, B = wx.arr;
  const WORDS = { CLIMB: `Runway ${name(R.from)} departure`, XWIND: 'Cross the runway', DWIND: 'Runway on your left', BASE: 'Turn towards final', FINAL: `Align with runway ${rwy}` };
  let kt = R.cruiseKt, up = Math.max(0, R.cruiseFt - s.ac.altFt) / CLIMB_FPM / 60;   // up: hours of climb still to fly
  return { plan: P, rwy, legs: P.legs.map((l) => {
    kt = l.from.kt || kt; const a = l.from, b = l.to, X = (a.X + b.X) / 2, Z = (a.Z + b.Z) / 2, ft = F.path.alt((l.after + l.m / 2) / NM), k = wx.share(X, Z);
    const v = (b.rwy ? sp.final : b.id === 'FINAL' ? 72 : kt) * (1 + 0.02 * ft / 1000);   // true airspeed: 2 % more for each 1,000 ft
    const w = (A.windKt + (B.windKt - A.windKt) * k) * (1 + clamp((ft * FT - 300) / 6000, 0, 1)), dir = wrap360(A.windDir + wrap180(B.windDir - A.windDir) * k), rel = (dir - l.crs) * DEG;
    const wca = Math.asin(clamp(w * Math.sin(rel) / v, -0.9, 0.9)), gs = Math.max(20, v * Math.cos(wca) - w * Math.cos(rel)), slow = Math.max(20, gs - Math.max(0, v - sp.vy * 1.04)), nm = l.m / NM;
    const h = Math.min(up, nm / slow); up -= h;
    return { id: b.id, hdg: l.crs + wca / DEG, sec: (h + (nm - h * slow) / gs) * 3600, wind: [dir, w], kt, text: b.mark ? b.mark.replace(/^The (\w)(\w*)( of \w+,)?/, (_, c, d) => c.toUpperCase() + d) : b.id === 'JOIN' ? `Join crosswind at ${num(b.alt.at)} ft` : b.rwy ? `Runway ${rwy}` : WORDS[b.id] || '' };
  }) };
}
/** The parts of a route flight on the screen. In all the other sessions they are hidden and the instructor card is there. */
function updateRoute(s, hint, now, force) {
  const F = s.flight, r = s.route, ac = s.ac, jet = ac.type === 'a320'; setBody('route', !!F);
  const L = F ? s.lane ??= { at: 0, rate: s.rate } : {}, fly = !!F && !duty.on && !s.aftermath && !ac.crashed, mine = fly && !s.ai && !s.endRes;
  const st = AIRPORT.stands[jet ? 'R1' : 'G1'], home = jet ? Math.hypot(ac.x - st.x, ac.z - st.z) < 25 : ac.surface === 'apron';   // the same rule as parked() in route-session.js
  const choice = mine && !!r.divert && !r.divert.stay, gate = mine && !!(r.onBlocks || (r.shutdown && home));
  if (F && L.choice !== choice) { L.choice = choice; syncChecklist(s); if (!choice && $('divert').contains(document.activeElement)) document.activeElement.blur(); }
  if (F?.route.vfr && L.plan?.plan !== F.plan) { L.plan = navLog(s); L.leg = null; }
  const list = $('checklist').classList.contains('open'), free = fly && !list && !choice && !gate, log = free && !!L.log && !s.ai; L.strip = free && !log;
  setHidden('coach', fly && (!list || !!r.radio.ask || gate && !r.onBlocks)); setHidden('route', !L.strip); setHidden('navlog', !log); setHidden('divert', !choice); setHidden('gate', !gate || list); setBody('gate', gate && !list); setBody('choice', choice);
  // the centre: a warning, then the descent
  const td = mine && !choice && !gate && !!r.descent && !/warn|caution/.test($('banner').className); setHidden('td', !td);
  if (td) {
    const d = r.descent, ft = d.ft && num(Math.round(d.ft)); setText('tdHead', d.state === 'now' ? 'Descend now' : d.state === 'await' ? 'Await clearance' : `${d.nm.toFixed(1)} NM ahead`);
    setText('tdText', d.state === 'now' ? (r.vfr ? `Descend slowly to ${ft} ft.` : `Set ${ft} ft on the autopilot.`) : d.state === 'ready' ? (r.vfr ? `Then descend slowly to ${ft} ft.` : `You are cleared to ${ft} ft. Wait for the point.`)
      : r.radio.state === 'wait' ? `Wait for ${d.station}.` : d.state === 'await' ? `Stay at ${num(r.planFt)} ft. Request descent from ${d.station}.` : `Request descent from ${d.station}.`);
  }
  if (!F) return setHidden('radio', false);
  const call = r.flightNo || 'Kilo Alpha', sep = '\u2003/\u2003';
  if (L.rate !== s.rate) { if (s.rate > 1) L.time = true; L.rate = s.rate; L.timeT = now; }
  if (L.time && s.rate === 1 && now - L.timeT > 3000 && !$('rtTime').matches(':hover')) L.time = false;
  if (L.baro && (now - L.baroT > 6000 || !L.strip)) closeBaro(s);
  if (L.strip) {
    const w = s.ai && s.watch; setText('rtName', s.ai ? `Watch a pilot\u2002/\u2002${call}` : call + sep + r.toId); setHidden('rtDaily', !r.daily || !!s.ai); setText('rtRate', `${s.rate}× time`); setClass('rtRate', s.rate > 1 ? 'fast' : '');
    setHidden('rtSay', !w); if (w) { setText('rtHead', w.title); setText('rtLine', w.line); }
    if (force || now - L.at > 240 || L.next !== r.next || L.tod !== r.tod) {   // figures: four times a second, a new state at once
      L.at = now; L.next = r.next; L.tod = r.tod; setText('rtNext', r.next); setText('rtNm', r.distNm.toFixed(1)); setText('rtEte', mmss(r.eteNext)); setText('rtTod', r.tod === 'ahead' ? r.todNm.toFixed(1) : r.tod.toUpperCase());
    }
    setText('rtFtL', r.vfr ? 'Plan ft' : 'Cleared ft'); setText('rtFt', r.vfr ? num(r.planFt) : r.clearedFt == null ? '—' : num(r.clearedFt)); setClass('rtFt', r.vfr ? '' : 'set'); setText('rtRep', String(r.qnhReport));
    setHidden('rtTime', !L.time); $('rtRate').setAttribute('aria-expanded', !!L.time); setHidden('rtBaro', !L.baro); $('rtQnh').setAttribute('aria-expanded', !!L.baro);
    if (L.time) {
      for (const b of $('rtTime').querySelectorAll('button')) { const v = +b.dataset.rate, k = v === s.rate ? 'sel' : ''; if (b.className !== k) b.className = k; if (b.disabled !== v > s.accel.max) b.disabled = v > s.accel.max; }
      const why = s.accel.why || (s.rate > 1 ? 'Clock and fuel use run faster.' : ''); setText('rtWhy', why);
    }
    if (L.baro) { setText('rtSet', s.std ? 'STD' : String(ac.baro)); $('rtSet').setAttribute('aria-valuenow', ac.baro); $('rtSet').setAttribute('aria-valuetext', s.std ? 'Standard' : `${ac.baro} hectopascal`); setClass('rtStd', s.std ? 'sel' : ''); }
    // one line of help: the reason that stays after "stay on route", else the hint of the instructor (H). Never next to a decision or a call that says the same
    const stay = !s.ai && r.divert?.stay, open = L.time || L.baro, tip = s.ai ? (transcript ? esc(s.coach.text) : '') : open || r.radio.ask || r.descent || !s.hints ? '' : /altimeter/.test(hint) ? `${hint} <kbd>Shift B</kbd>` : hint;
    const note = stay && !open ? `${esc(r.divert.why)} <kbd>F7</kbd> divert.` : tip; setHidden('rtNote', !note); setHTML('rtNote', note); setClass('rtNote', stay && !open ? 'amber' : '');
    setHidden('rtLog', !r.vfr || !!s.ai || !!open); setHidden('rtTab', !s.ai);
  }
  if (!log) L.leg = null;   // a hidden list loses its place
  else {
    const P = L.plan, i = F.plan.i - 1; setText('nlName', `${F.route.from}\u2002/\u2002${F.dest}`);
    if (L.leg !== i) {   // the leg before, this one and the next one are in sight
      L.leg = i; setHTML('nlLegs', P.legs.map((l, k) => `<li class="${k === i ? 'now' : k < i ? 'past' : ''}"><div class="leg"><b>${esc(l.id)}</b><span>${pad3(l.hdg)}°</span><span>${mmss(l.sec)}</span></div><small>${esc(l.text)}</small></li>`).join(''));
      const box = $('nlLegs'); box.scrollTop = box.children[Math.max(0, i - 1)].offsetTop - box.children[0].offsetTop;
      const [d, kt] = P.legs[i].wind; setText('nlNote', `${kt < 0.5 ? 'Still air' : `Wind ${pad3(d)}° ${Math.round(kt)} kt`} · ${P.legs[i].kt} kt${sep}Left circuit ${P.rwy}`);
    }
  }
  if (choice) {
    const d = r.divert, brakes = /brake/.test(d.reason); setText('dvTag', call + sep + (brakes ? 'Brakes' : 'Weather')); setText('dvHead', brakes ? 'Weak brakes' : 'Below minimum'); setText('dvWhy', d.why);
    setText('dvAlt', 'Alternate' + sep + d.altId); setText('dvTo', d.alt); setText('dvNm', d.distNm.toFixed(1) + ' NM'); setText('dvLand', kg(d.landFuelKg)); setClass('dvLand', d.landFuelKg < d.reserveKg ? 'low' : ''); setText('dvRes', kg(d.reserveKg));
  }
  const step = gate && !r.onBlocks ? r.shutdown.step : '';
  if (L.step !== step) { if (L.step || step) highlightSwitches(step === 'engines' ? (jet ? ['eng1', 'eng2'] : ['mixture']) : null); L.step = step; if (step && !jet) { s.cl.idx = phaseIdx(s); renderChecklist(s); } }   // the overhead panel opens at these switches
  if (gate) {
    const b = r.onBlocks, brake = step === 'brake', key = b ? '' : brake ? 'B' : jet ? 'O' : 'C', busy = !!r.radio.ask || r.radio.state === 'wait';
    setText('gtTag', r.to + sep + (!home ? ac.surface : jet ? 'Stand R1' : 'Parking')); setText('gtHead', b ? 'On blocks' : 'Shut down');
    setText('gtText', b ? b.time + sep + (b.lateMin ? `${b.lateMin} min late` : 'On time') : brake ? `Parking brake first, then the engine${jet ? 's' : ''}.` : jet ? 'Parking brake set. Switch off both engine masters.' : 'Parking brake set. Use the shutdown checklist.');
    setHidden('gtTask', !!b); if (!b) { $('gtTask').dataset.key = key; setHTML('gtTask', `<kbd>${key}</kbd>${brake ? 'Set parking brake' : jet ? 'Overhead · Engines' : 'Checklist · Shutdown'}`); }
    setHidden('gtOk', !b); if (b) { setText('gtOk', b.diverted ? `Diverted to ${r.to}` : b.inTime ? 'Within 15 minutes' : 'More than 15 minutes late'); setClass('gtOk', b.diverted || !b.inTime ? 'amber' : ''); }
    setHidden('gtGo', !b); setHidden('gtKey', busy);   // Enter belongs to the radio until it has nothing to do
  }
}
/** The radio card of a route: the last instruction, or the call that waits for an answer. The other words are behind K. */
function routeRadio(s, now) {
  const r = s.route.radio, log = [...$('radioLog').children], cs = s.route.flightNo || 'Kilo Alpha', said = (re) => log.findLast((d) => re.test(d.className))?.lastChild.textContent, late = r.state === 'noanswer';
  const again = r.toName ? `Contact ${r.toName} ${r.toFreq}.` : r.last.replace(/^[^,]*, /, '').replace(/^./, (c) => c.toUpperCase());
  setText('comTalk', (late ? `No answer from ${cs}. ${again}` : r.state === 'wait' ? said(/radio/) : s.ai ? said(/atc/) || said(/radio/) : r.last) || 'Monitoring frequency'); setClass('comTalk', late ? 'late' : '');
  const d = log.at(-1), crew = d && /crew|gpws/.test(d.className) && now < s.spk.radio + 4000; setText('comCrew', crew ? `${d.firstChild.textContent} · ${d.lastChild.textContent}` : '');
  setHidden('radio', document.body.hasAttribute('data-gate') && !r.ask && r.state !== 'wait' && !crew);
}
function updateUI(s, force) {
  const ac = s.ac, c = ac.ctl, jet = ac.type === 'a320';
  // control position display: every frame
  const auto = !!(s.ai || s.ap.on);
  const stickP = auto ? ac.surf.elevator : c.pitch, stickR = auto ? ac.surf.aileron : c.roll, rud = auto ? ac.surf.rudder : c.yaw;
  const yd = $('yokeDot').style; yd.setProperty('--x', stickR.toFixed(3)); yd.setProperty('--y', stickP.toFixed(3));
  $('rudDot').style.setProperty('--x', rud.toFixed(3));
  $('thrFill').style.transform = `scaleY(${c.throttle.toFixed(3)})`; $('revFill').style.transform = `scaleY(${(c.reverse * 0.4).toFixed(3)})`;
  $('brkFill').style.transform = `scaleY(${Math.max(c.brake, c.parkBrake ? 1 : 0).toFixed(3)})`;
  $('vignette').style.opacity = s.ended ? 0 : clamp((s.flags.hypoxia || 0) * 1.15, 0, 0.97);
  const now = performance.now(); if (now - uiLast < 110 && !force) return; uiLast = now;

  s._warn = buildWarnings(s);
  // ---- instructor card: who, step, title, what to do (keys), the words of the voice
  const co = s.coach;
  let text = co.text, hint = co.hint, name = co.name, step = co.step;
  if ((s.mode === 'free' || s.mode === 'multi' || s.mode === 'route' /* route: */) && !s.ai) {
    name = 'INSTRUCTOR'; step = s.hints ? (s.flight ? 'ROUTE FLIGHT' : 'FREE FLIGHT') : 'HINTS OFF'; text = '';
    hint = s.hints ? (s.hint || smartHint)(s) : 'Press <kbd>H</kbd> for hints.';
  }
  let title = co.title || '', job = -1;   // job: the task of the emergency procedure that comes now
  if (s.mode === 'emergency') {
    const on = !!s.st.active, card = on ? s.item.card?.active : s.item.card?.wait, T = s.item.tasks, broken = ac.engines.some((e) => e.fire || e.failed) || !!s.flags.cabin || Object.values(ac.fail).some(Boolean);
    if (on) job = T.findIndex((t, i) => !t.live && !s.taskDone[i]);
    step = on ? 'PROCEDURE' : 'STAND BY';
    title = !on ? card?.title || '' : s.fireText ? s.fireText.replace('ENG ', 'Engine ').replace('FIRE', 'fire') : s.hadFire ? 'Fire is out' : card?.title || s.item.title.split(':')[0];
    hint = !s.hints ? '' : on ? T[job]?.act || card?.act || '' : card?.act || hint;
    // during a failure the procedure takes the place of the normal checklist, until the only thing left is to land
    const urgent = on && !s.endRes && broken && (!!s.fireText || (job >= 0 && !/\b(land|soft|touch|stop)/i.test(T[job].text)));
    if (urgent !== !!s.urgent) { s.urgent = urgent; syncChecklist(s); }
  }
  if (s.mode === 'exam') step = 'NO HELP';
  if (s.mode === 'lesson') { if (!s.hints) hint = ''; if (s.endRes) step = s.endRes.ok ? 'COMPLETE' : 'STOPPED'; }
  const src = (s.item?.id || '') + '|' + text;
  if (uiC.coachSrc !== src) {
    uiC.coachSrc = src;
    [uiC.head, uiC.rest] = text ? headline(text) : ['', ''];
    uiC.rest = lead(uiC.rest, 100);
    if (!uiC.head && s.mode === 'lesson') uiC.head = s.item.title.replace(/^\d+\.\s*/, '').split(':')[0];
  }
  updateDuty(s);
  if (s.aftermath) {   // an accident: hold the aircraft first. The card of updateDuty() comes after the stop
    name = 'CAPTAIN'; step = ''; text = '';
    title = s.aftermath.stopT <= 0 ? 'Keep it straight' : leaving(s) ? 'Evacuating' : 'After the stop'; hint = s.aftermath.stopT > 0 ? '' : 'Brakes. Hold the centreline until the aircraft stops.';
  }
  if (ac.crashed && !ac.wreck?.survivable) { title = ''; hint = ''; text = ''; }   // no advice after this
  updateRoute(s, hint, now, force);   // route-hud: strip, commentary, navigation log, descent, decision, stand
  setText('coachName', name); setText('coachStep', step); setText('coachHead', title || uiC.head); setHTML('coachHint', hint || (s.ai ? esc(uiC.rest) : ''));
  // the words of the voice: in full, and only when the player asks for them
  const more = text.length > (title || uiC.head).length + 2;
  setText('coachText', transcript && more ? text : ''); $('coachMore').hidden = !more; $('coachMore').setAttribute('aria-expanded', transcript);
  setClass('coach', 'glass' + (now < s.spk.coach ? ' speaking' : '') + (s.mode === 'emergency' && s.st.active ? ' alert' : ''));
  // step n of m as a row of segments
  const prog = $('coachProg'), nSteps = s.mode === 'lesson' ? s.item.steps.length : 0;
  if (prog.children.length !== nSteps) prog.innerHTML = '<i></i>'.repeat(nSteps);
  for (let i = 0; i < nSteps; i++) { const k = i < s.stepIdx ? 'done' : i === s.stepIdx ? 'now' : ''; if (prog.children[i].className !== k) prog.children[i].className = k; }
  const tasks = $('coachTasks');
  if (s.mode === 'emergency' && s.st.active) {
    if (tasks.children.length !== s.item.tasks.length) tasks.innerHTML = s.item.tasks.map((t) => `<li>${t.text}</li>`).join('');
    s.item.tasks.forEach((t, i) => { const k = s.taskDone[i] ? 'ok' : t.live ? 'bad' : i === job ? 'cur' : ''; if (tasks.children[i].className !== k) tasks.children[i].className = k; });
    if (uiC.job !== job) { uiC.job = job; tasks.children[job]?.scrollIntoView({ block: 'nearest' }); }
  } else if (tasks.children.length) tasks.innerHTML = '';
  const cb = $('coachBtn'); cb.style.display = s.ai ? 'flex' : 'none'; if (s.aftermath) setHTML('coachBtn', 'Skip to report <kbd>Tab</kbd>'); else if (s.ai) setHTML('coachBtn', 'I have control <kbd>Tab</kbd>');
  // the key primer goes when the card needs its room
  if (primer.on && $('primer').getBoundingClientRect().bottom > $('inputs').getBoundingClientRect().top - 4) primer.hide();
  // ---- cabin strip: belt sign, cabin, the captain's next call. No calls in a demonstration and in a checkride
  const cp = s.ai || (s.cfg.mode === 'exam' && !s.aftermath) || s.endRes || leaving(s) ? null : s.cabin.prompt(), [cabText, cabKind] = cabinWords(s, cp);
  setHTML('cabPrompt', [cp, cp?.alt].filter(Boolean).map((k) => `<kbd>${k.key}</kbd><span>${k.text.replace(' (zero)', '')}</span>`).join(''));
  setText('cabState', cabText); setClass('cabState', cabKind);
  setHidden('belt', !jet); setText('beltT', ac.sys.seatbelts ? 'ON' : 'OFF'); setClass('belt', ac.sys.seatbelts ? 'on' : '');
  setText('viewName', VIEW_NAME[cam.view] || 'Cabin');
  if (cam.view === 'cabin') setText('placeName', PLACE[cabin?.place] || 'Loading');
  setHidden('chipRate', s.rate <= 1 || !!$('rtRate').offsetParent /* route-hud: the strip shows it */); setText('chipRate', '×' + s.rate); setHidden('chipMouse', !mouseYoke);
  setHidden('chipNet', !net.on); setText('chipNet', net.status); setClass('chipNet', 'chip ' + (net.status.startsWith('ONLINE') ? 'green' : net.status === 'CONNECTING' ? '' : 'amber'));
  // ---- radio: the only place for Enter
  const pr = s.ai || s.aftermath ? '' : s.atc.prompt(), waiting = pr.startsWith('Wait'), rr = s.flight && s.route.radio;   // rr: route-hud
  const stn = s.atc.station, call = (t) => (!pr ? '' : waiting ? 'Waiting for ' + (rr ? 'reply' : stn.name.toLowerCase()) : `<kbd>Enter</kbd><span>${t}</span>`), last = s.atc.last, short = rr?.toName ? `Contact ${rr.toName.split(' ').pop()} ${rr.toFreq}` : CALL[pr] || pr;
  setText('comName', stn.name); setText('comFreq', stn.freq);
  if (rr) routeRadio(s, now);
  setHTML('radioPrompt', call(rr ? short : pr)); setClass('radioPrompt', waiting ? 'waiting' : '');
  // the overhead panel covers the radio: the last clearance and the next call stay under the cabin strip
  const cover = s.ui.switchesOpen && !s.endRes, said = cover && last ? `${last.tag} · ${last.short || last.text}` : '';
  if (uiC.stripText !== said) $('strip').title = said && last.text;   // the full words
  setText('stripText', said); setHTML('stripPrompt', cover ? call(short) : ''); setClass('stripPrompt', waiting ? 'waiting' : ''); setClass('strip', 'glass' + (said || (cover && pr) ? ' on' : ''));
  setText('xpdr', 'XPDR ' + ac.sys.xpdr); setClass('xpdr', 'mono' + (/^7[67]00$/.test(ac.sys.xpdr) ? ' emer' : ''));
  setClass('radio', 'glass' + (now < s.spk.radio ? ' speaking' : '') + (rr && transcript ? ' log' : '') /* route-hud: K = all the words */);
  // ---- the end of the flight, said once
  if (s.endRes && !s._moment) {
    s._moment = true;
    const ok = !!s.endRes.ok;
    const title = { lesson: ok ? 'Lesson complete' : 'Lesson stopped', emergency: ok ? 'Aircraft safe' : 'Training stopped', exam: ok ? 'Checkride complete' : 'Checkride stopped', watch: 'Flight complete' }[s.mode] || 'Flight complete';
    moment(ok ? 'good' : 'caution', title, ok ? 'Debrief follows.' : lead(s.endRes.text || ''));
  }
  // ---- flight strip (external views)
  const vs = Math.round(ac.vsInd / 50) * 50, gp = ac.surf.gearPos;
  setText('hIas', String(Math.round(ac.iasInd))); setText('hAlt', num(Math.round(ac.altInd / 10) * 10)); setText('hVs', (vs > 0 ? '+' : '') + num(vs)); setText('hHdgL', s.flight ? 'Track' : 'Hdg'); setText('hHdg', pad3(mag(s.flight && ac.gs > 5 ? ac.track : ac.hdgInd)) + '°'); setText('hFuel', num(Math.round(ac.fuelKg)));   // route-hud: true track, fuel
  setClass('hIasC', ac.stallWarn || ac.ias > Math.min(ac.spec.limits.vne, ac.spec.limits.vmo) + 3 ? 'warn' : '');
  setText('hPwrL', jet ? 'N1' : 'RPM'); setText('hPwr', jet ? Math.round(Math.max(...ac.engines.map((e) => e.n1))) + '%' : String(Math.round(ac.engines[0].rpm / 10) * 10));
  setText('hFlap', ac.spec.flaps[c.flapIndex].label);
  const unsafe = gp === 1 && ac.spec.gear.retractable && (ac.fail.gearStuck === 'nose' || ac.damage.gear.some(Boolean));   // one leg is not down and locked: never "DN"
  setText('hGear', s.flight && !ac.spec.gear.retractable ? 'FIXED' : unsafe ? 'UNSAFE' : gp === 1 ? 'DN' : gp === 0 ? 'UP' : 'MOV'); setClass('hGearC', unsafe ? 'warn' : gp === 1 || gp === 0 ? '' : 'caution');
  setText('hBrk', c.parkBrake ? 'PARK' : c.brake > 0.1 ? 'ON' : 'OFF'); setClass('hBrkC', c.parkBrake ? 'caution' : '');
  setClass('inputs', 'ui glass' + (auto ? ' auto' : ''));
  // ---- autopilot (flight control unit): green = engaged, cyan = armed
  const ap = s.ap;
  const byEye = ap.visual && ap.apprArmed, ends = AIRPORT.runway.ends, noIls = !ends['09'].ilsId && !ends['27'].ilsId;   // by eye: no mode is lit. An airport without ILS has no approach buttons
  setClass('apOn', ap.on && !byEye ? 'on' : ''); setClass('apThr', ap.athr ? 'on' : '');
  setClass('apAppr', byEye ? '' : ap.locCaptured ? 'on' : ap.apprArmed ? 'armed' : ''); setText('apAppr', byEye ? 'APPR' : ap.gsCaptured ? 'LOC G/S' : ap.locCaptured ? 'LOC' : 'APPR');
  setHidden('apAppr', noIls); setHidden('apIls', noIls); setText('apIls', 'ILS ' + ends[ap.ilsEnd].name);
  setClass('apNav', ap.on && ap.lat === 'NAV' ? 'on' : '');   // route-hud: green only while it follows the plan
  setText('apHdg', s.flight && ap.on && !byEye && /NAV|LOC/.test(ap.lat) ? '---' : pad3(mag(ap.hdgSel))); setText('apAlt', String(Math.round(ap.altSel))); setText('apVs', ap.on && ap.vert === 'VS' ? (ap.vsSel > 0 ? '+' : '') + ap.vsSel : '---'); setText('apSpd', String(Math.round(ap.spdSel)));
  // ---- overhead panel: rocker position and state of each switch
  if (s.ui.switchesOpen) {
    for (const w of s.sw) {
      const on = !!w.get(), txt = (w.status && w.status()) || (/^fire\d/.test(w.id) ? (on ? 'OUT' : 'IN') : on ? (w.hold ? 'START' : 'ON') : 'OFF');
      // a burning engine lights its FIRE switch; a failed alternator shows FAULT
      const alert = (w.id === 'fire1' && ac.engines[0].fire) || (w.id === 'fire2' && ac.engines[1]?.fire), fault = w.id === 'alternator' && on && ac.fail.alternator;
      const k = (on ? 'on ' : '') + (alert ? 'alert' : fault ? 'fault' : LAMP[txt] || '');
      if (w._k !== k) { w._k = k; w.el.classList.toggle('on', on); w.lamp.className = 'lamp ' + (alert ? 'alert' : fault ? 'fault' : LAMP[txt] || ''); }
      const t = alert ? 'FIRE' : fault ? 'FAULT' : txt; if (w._t !== t) { w._t = t; w.lamp.textContent = t; }
    }
    const sb = $('swBody'); setClass('swBody', sb.scrollHeight - sb.scrollTop - sb.clientHeight > 4 ? 'more' : '');   // more switches below
  }
  // ---- checklist
  const cl = s.cl, list = cl.lists[cl.idx]; let all = true, cur = -1;
  $('checklist').classList.toggle('next', cl.idx > phaseIdx(s));   // a list for a later phase says so
  const lis = $('clItems').children, segs = $('clProg').children;
  list.items.forEach((it, i) => { const ok = !!it.ok(s); all = all && ok; if (!ok && cur < 0) cur = i; const k = ok ? 'ok' : i === cur ? 'cur' : ''; if (lis[i] && lis[i].className !== k) { lis[i].className = k; segs[i].className = ok ? 'done' : ''; } });
  const at = cl.idx + ':' + cur + $('checklist').className;   // a short window: keep the open item in view
  if (cl._at !== at) { cl._at = at; lis[cur < 0 ? lis.length - 1 : cur]?.scrollIntoView({ block: 'nearest' }); }
  if (all && cl.auto && cl.idx < cl.lists.length - 1 && cl.doneIdx !== cl.idx) { cl.doneIdx = cl.idx; if ($('checklist').classList.contains('open')) s.toast(`${list.name} checklist complete.`, 'good'); cl.idx++; renderChecklist(s); }
}

// ---------------------------------------------------------------------------- multiplayer client
const net = {
  id: Math.random().toString(36).slice(2, 12), remote: new Map(), status: 'OFFLINE', on: false, t: 0, since: 0, busy: false, outbox: null, name: '', type: 'c172',
  start(name, type) { this.on = true; this.name = name; this.type = type; this.status = 'CONNECTING'; },
  stop() { this.on = false; for (const r of this.remote.values()) scene.remove(r.model, r.label); this.remote.clear(); $('chatLog').innerHTML = ''; },
  async join(name, type) {
    try { const r = await fetch('/mp', { method: 'POST', body: JSON.stringify({ id: this.id, name, type }) }); const j = await r.json(); return j.slot || 0; } catch { return 0; }
  },
  tick(s, dt) {
    if (!this.on) return;
    for (const r of this.remote.values()) {
      r.pos.addScaledVector(r.vel, dt).lerp(r.tpos, 1 - Math.exp(-dt * 6)); r.tpos.addScaledVector(r.vel, dt);
      r.model.position.copy(r.pos); r.model.quaternion.slerp(r.tq, 1 - Math.exp(-dt * 8));
      r.label.position.set(r.pos.x, r.pos.y + (r.type === 'a320' ? 9 : 3.5), r.pos.z);
    }
    this.t -= dt; if (this.t > 0 || this.busy) return; this.t = 0.1; this.busy = true;
    const ac = s.ac, q = s.model.quaternion;
    const body = { id: this.id, name: this.name, type: this.type, since: this.since, s: netOut([ac.x, ac.y, ac.z, q.x, q.y, q.z, q.w, ac.vel[1], -ac.vel[2], -ac.vel[0]]) /* route: */.map((v) => +v.toFixed(3)) };
    if (this.outbox) { body.msg = this.outbox; this.outbox = null; }
    fetch('/mp', { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json()).then((j) => {
      this.busy = false; if (!this.on || j.error) { this.status = j.error === 'full' ? 'SERVER FULL' : 'OFFLINE'; return; }
      this.status = `ONLINE · ${j.players.length + 1} PILOT${j.players.length ? 'S' : ''}`;
      const seen = new Set();
      for (const p of j.players) {
        seen.add(p.id); p.s = netIn(p.s);   // route: the server speaks the frame of Skyhaven
        let r = this.remote.get(p.id);
        if (!r) {
          const model = createAircraftModel(p.type, { lowDetail: true, livery: { primary: '#ffffff', accent: '#0f8a5f' } });
          const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const cx = cv.getContext('2d');
          cx.font = '600 34px sans-serif'; cx.textAlign = 'center'; cx.fillStyle = 'rgba(0,0,0,.55)'; cx.fillRect(0, 8, 256, 48); cx.fillStyle = '#7dffb0'; cx.fillText(p.name, 128, 44);
          const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, sizeAttenuation: false }));
          label.scale.set(0.11, 0.0275, 1);
          r = { model, label, name: p.name, type: p.type, pos: new THREE.Vector3(p.s[0], p.s[1], p.s[2]), tpos: new THREE.Vector3(), vel: new THREE.Vector3(), tq: new THREE.Quaternion() };
          scene.add(model, label); this.remote.set(p.id, r);
          S?.toast(`${p.name} joined in a ${p.type.toUpperCase()}.`, 'good');
        }
        r.tpos.set(p.s[0], p.s[1], p.s[2]); r.tq.set(p.s[3], p.s[4], p.s[5], p.s[6]); r.vel.set(p.s[7], p.s[8], p.s[9]);
      }
      for (const [id, r] of this.remote) if (!seen.has(id)) { scene.remove(r.model, r.label); this.remote.delete(id); S?.toast(`${r.name} left.`, 'warn'); }
      for (const c of j.chat) { const d = document.createElement('div'); const b = document.createElement('b'); b.textContent = c.name; d.append(b, c.text); const log = $('chatLog'); log.append(d); while (log.children.length > 5) log.firstChild.remove(); }
      this.since = j.chatN;
    }).catch(() => { this.busy = false; this.status = 'OFFLINE — start the game with "npm start"'; this.t = 2; });
  },
};
function chatSubmit(send) { const i = $('chatInput'); if (send && i.value.trim()) net.outbox = i.value.trim(); i.value = ''; i.blur(); }

// ---------------------------------------------------------------------------- main loop
let last = performance.now();
const audioState = { engines: [{}, {}] };
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const s = S;
  if (s) {
    if (!s.paused && !s.ended) simulate(s, dt);
    const ac = s.ac, wx = s.wx;
    placeModel(s, dt);
    const dtFx = s.paused || s.hold ? 0 : s.ended ? dt : dt * s.rate;   // the fire goes on behind the report
    fx.pose(s.model, ac, dtFx); vP.copy(s.model.position);              // a ditched aircraft floats
    cabinStep(s, dt, true);
    updateCamera(s, dt);
    if (s.mayday && !s._alarm) { s._alarm = true; rescue.alarm(ac, s); }
    fx.update(dtFx, { ac, s, camera }); rescue.update(dtFx, { ac, s });
    net.tick(s, dt);
    Object.assign(env, { hour: (wx.hour + s.t / 3600) % 24, visibility: wx.visibility, cloudCover: wx.cloudCover, cloudBase: wx.cloudBase, cloudTop: wx.cloudTop, rain: wx.rain, lightning: wx.lightning, windDir: wx.windDir, windKt: wx.windKt + wx.gustKt * 0.5, time: s.t });
    if (real?.on) env.hour = Math.min(18.9, env.hour);   // no night there
    if (s.flight) routeData(s);   // route:
    updateUI(s);
    if (cam.view === 'cockpit') panel.draw(panelData(s));
    if (!s.paused && !s.ended && !s.hold) {
      const a = audioState, jet = ac.type === 'a320';
      a.type = ac.type; a.view = cam.view === 'cockpit' || cam.view === 'cabin' ? 'cockpit' : 'external';
      a.engines.length = ac.engines.length;
      ac.engines.forEach((e, i) => { const o = a.engines[i] ??= {}; o.n = jet ? e.n1 / 100 : e.rpm / 2700; o.running = e.running; o.starting = e.starting; });
      a.propRpm = ac.engines[0].rpm; a.ias = ac.ias; a.onGround = ac.onGround; a.groundSpeed = ac.gs; a.surface = ac.surface;
      a.flapsMoving = Math.abs(ac.surf.flapPos - ac.ctl.flapIndex) > 0.01; a.gearMoving = ac.surf.gearPos > 0 && ac.surf.gearPos < 1;
      a.rain = wx.rain; a.stall = ac.stallWarn; a.overspeed = ac.ias > Math.min(ac.spec.limits.vne, ac.spec.limits.vmo) + 3;
      a.masterWarn = !!s._warn?.masterWarn && !ac.stallWarn; a.apDisconnect = s._apWarn > 0;
      a.brakes = ac.onGround ? Math.max(ac.ctl.brake, ac._autoBrake || 0) : 0; a.spoilers = ac.surf.spoilerPos; a.reverse = ac.surf.reversePos * ac.ctl.reverse; a.buffet = ac.stallSigma;
      a.apu = jet ? Math.min(1, ac.apuT / 6) : 0;
      a.gearPos = ac.surf.gearPos;
      a.s = s;   // sound: warnings, side-sticks, door, masks, gear crank, fuel selector, rough engine, brake fans
      audio.update(a, dt);
    }
    env.focus.copy(s.model.position);   // for the world: where real shadows must be sharp
  } else if (!modalOpen()) {             // captain-ui: a report from the logbook stands still
    hero.frame(dt);                     // the menu is open: hero scene
    env.time += dt;
  }
  updateParkedShadows();
  world.update(dt, camera, env); followFrame();   // route-world
  if (s && real?.on) real.frame(s);
  renderer.render(scene, camera);
  firstFrame = true;
}

// ---------------------------------------------------------------------------- boot
initMenu(async (cfg) => {
  if (cfg.route) cfg = { aircraft: ROUTES[cfg.route].type, ...cfg };   // flights-ui: { mode: 'route' | 'watch', route, extraFuelKg, daily }
  if (cfg.mode === 'multi') cfg.slot = await net.join(cfg.name, cfg.aircraft);
  startSession(cfg);
});
$('comFreq').textContent = AIRPORT.towerFreq;
hero.request({ page: 'home' });   // the menu sends its own "sky:menu" after this
showMenu('home');
requestAnimationFrame(frame);
loadUI.done();
// test hook: step(sec) runs the simulation fast without drawing (used by the browser checks)
window.__sim = { get S() { return S; }, get world() { return world; }, env, startSession, cam, setView, net, hero, SHOTS, fx, rescue, renderer, scene, camera, step(sec) { for (let i = 0; i < sec * 20 && S && !S.ended && !S.paused; i++) simulate(S, 0.05); } };
Object.defineProperties(window.__sim, { realWorldAvailable: { get: () => !!mapsKey }, real: { get: () => real } });   // a key is there: the menu can offer Innsbruck (event 'sky:realworld' = the answer is known)
