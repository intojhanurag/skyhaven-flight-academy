// A real airport in free flight: Google Photorealistic 3D Tiles round the game's own runway, sky, weather, aircraft and physics.
// main.js loads this file only when a real airport is chosen. One site (world, tiles, layout) is built once and kept between flights.
import * as THREE from 'three';
import { createWorld } from '../world.js';
import { AIRPORT, setAirport } from '../airport.js';
import { setTerrainSource, setMsl, setFrame, MSL_OFFSET } from '../terrain.js';
import { START } from '../scenarios.js';
import { FT, NM } from '../aircraft-data.js';
import { AIRPORTS } from './airports.js';
import { makeFrame, THR_X } from './frame.js';
import { createTiles, lookUniforms } from './tiles.js';
import { createField } from './field.js';
import { createGround } from './ground.js';
import { RealATC, RealCallouts, hint } from './crew.js';

const { smoothstep } = THREE.MathUtils;
const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOME_MSL = MSL_OFFSET, SLOW_MS = 20000;
const QUALITY = { low: 24, normal: 16, high: 12 };       // allowed error of the scenery in pixels: lower = sharper and more download

/** game = what main.js lends: { scene, renderer, camera, env, key, shared, begin(cfg), release(s), drop(), useWorld(w), startSession(cfg), menu() }. */
export function createReal(game) {
  const { scene, renderer, camera, env } = game;
  let site = null, on = false, run = 0, creditAt = 0;

  async function build(apt) {
    const frame = makeFrame(apt), res = await fetch(`/assets/real/${apt.icao}.json`);
    if (!res.ok) throw new Error('no airfield layout');
    const x2 = THR_X + frame.length;
    const st = { apt, frame, osm: await res.json(), world: null, look: null, tiles: null, failed: false };
    st.def = {
      real: true, name: apt.name, icao: apt.icao, elevationFt: apt.from.ft, towerFreq: apt.towerFreq, hdgOffset: apt.magHdg - 90, towerView: apt.towerView,
      runway: { x1: THR_X, x2, length: frame.length, ends: {
        '09': { name: apt.from.name, ilsId: apt.from.ils[0], ilsFreq: apt.from.ils[1] },
        '27': { name: apt.to.name, thr: [x2, 0], aim: [x2 - 300, 0], ilsId: apt.to.ils[0], ilsFreq: apt.to.ils[1] } } },
      taxiways: [], holdLines: [], aprons: [], stands: {}, gates: [], buildings: [], exits09: [],
    };
    st.ground = createGround(() => st.tiles.tiles, st.def.runway);
    return st;
  }

  function enter() {
    setFrame(null); setAirport(site.def);       // route-world: a real airport has no frame of the Skyhaven world
    if (site.world) game.useWorld(site.world);
    else {
      game.useWorld(() => (site.world = createWorld(scene, renderer, { real: true })));
      site.look = lookUniforms(site.world.weather);
      const { pave, ...layout } = createField(site);
      site.pave = pave; Object.assign(site.def, layout);
      setAirport(site.def);
    }
    if (!site.tiles) {
      site.failed = false;
      site.tiles = createTiles({ key: game.key, shared: game.shared, renderer, camera, frame: site.frame, uniforms: site.look, onFail: () => { site.failed = true; } });
      site.world.group.add(site.tiles.tiles.group);
    }
    setTerrainSource(site.ground.height);
    env.worldTurn = site.frame.turn;
    $('comFreq').textContent = AIRPORT.towerFreq;
    const c = $('credit'); if (!c.firstChild) { const img = new Image(); img.src = '/assets/real/google-maps-logo.svg'; img.alt = 'Google Maps'; c.append(img, document.createElement('span')); }
    document.documentElement.dataset.real = site.apt.icao;
    on = true;
  }

  // ---------------------------------------------------------------- the loading screen: progress, slow, failed
  const el = $('scenery');
  function screen(cfg) {
    const apt = AIRPORTS[cfg.airport];
    $('scName').textContent = apt.name; $('scSub').textContent = `Runway ${apt.from.name} · ${apt.icao}`;
    $('scStep').textContent = 'Loading the real scenery'; $('scTip').textContent = 'High mountains stand on both sides. Stay in the valley.';
    el.className = ''; el.hidden = false; bar(0);
    $('scHome').onclick = () => { close(); game.startSession({ ...cfg, airport: 'SKYHAVEN' }); };
    $('scMenu').onclick = () => { close(); game.menu(); };
  }
  const bar = (p) => el.style.setProperty('--p', p.toFixed(3));
  const close = () => { run++; el.hidden = true; };
  /** state: 'slow' (still loading, a way out) or 'failed'. */
  function offer(state, step, tip) { el.className = state; $('scStep').textContent = step; $('scTip').textContent = tip; $('scHome').focus(); }
  addEventListener('keydown', (e) => {
    if (el.hidden) return;
    e.stopImmediatePropagation();                         // no key goes to the aircraft or to the menu below
    if (e.code === 'Escape') $('scMenu').click();
    else if (e.code === 'Tab') { e.preventDefault(); if (el.className) (document.activeElement === $('scHome') ? $('scMenu') : $('scHome')).focus(); }
  }, true);

  /** The scenery did not come: throw the tile session away, so that the next try starts clean. */
  function fail(why) {
    game.drop(); api.leave(true);
    if (site?.tiles) { site.tiles.dispose(); site.tiles = null; }
    offer('failed', 'No real scenery', why);
    return false;
  }

  const api = {
    get on() { return on; }, get site() { return site; },

    /** Starts a flight. The clock starts when the scenery is sharp. Gives true, or false when the player or a failure stopped it. */
    async start(cfg) {
      const dusk = cfg.time === 'night' || cfg.time === 'dawn'; if (dusk) cfg = { ...cfg, time: 'dusk' };
      screen(cfg);
      const me = ++run, t0 = performance.now();
      if (!game.key) return fail('This copy of the game has no Google Maps key.');
      let s, p = 0, calm = 0, empty = 0;
      try {
        site ??= await build(AIRPORTS[cfg.airport]);
        await sleep(50);                                  // let the browser draw the screen before the heavy part
        if (me !== run) return false;
        enter();
        s = game.begin(cfg);
      } catch (e) { console.error(e); return me === run && fail('The airport could not start.'); }
      for (;;) {
        await sleep(100);
        if (me !== run) return false;
        const t = site.tiles.tiles, n = t.visibleTiles.size;
        if (site.failed) return fail('No internet, or the scenery service is at its limit for today.');
        calm = n > 20 && !t.isLoading ? calm + 1 : 0;
        if (calm > 3) break;
        empty = t.rootTileset && !t.isLoading && n <= 20 ? empty + 1 : 0;
        if (empty > 50) return fail('The scenery service sends no pictures now.');
        // the list of pictures grows at first: the share counts only when the list is long
        bar(p = Math.max(p, t.stats.inCacheSinceLoad > 100 ? 0.08 + 0.9 * t.loadProgress : 0.08));
        if (!el.className && performance.now() - t0 > SLOW_MS) offer('slow', 'Still loading', 'The internet connection is slow. You can wait.');
      }
      bar(1); close();
      game.release(s);
      if (dusk) s.toast('Innsbruck has day and sunset only. It is sunset now.', 'warn');
      return true;
    },

    /** Back to Skyhaven. The site stays in memory for the next flight. */
    leave(keepScreen) {
      if (!keepScreen) close();
      if (!on) return;
      on = false;
      game.useWorld(null);
      setFrame(null); setAirport(null); setTerrainSource(null); setMsl(HOME_MSL);      // route-world: back in the frame of Skyhaven
      env.worldTurn = 0;
      $('comFreq').textContent = AIRPORT.towerFreq;
      $('credit').hidden = true; delete document.documentElement.dataset.real;
    },

    /** Position of a new session: on runway 26, or on final. */
    place(s) {
      const { cfg, ac } = s, jet = ac.type === 'a320', final = cfg.start === 'final' || cfg.start === 'air';
      s.atc = new RealATC(s); s.callouts = new RealCallouts(s, site.ground); s.hint = hint;
      s.realQuality = cfg.realQuality in QUALITY ? cfg.realQuality : 'normal';
      if (s.wx.visibility >= 40000) s.wx.visibility = 60000;   // mountain air: the far peaks belong to the picture
      const x = final ? THR_X - 4 * NM : -1330;
      setMsl(site.frame.msl(x, 0));
      if (!final) START.runway(s);
      else {
        const h = (THR_X + 300 - x) * Math.tan(3 * Math.PI / 180);
        ac.placeInAir(x, 0, (h + ac.spec.cgHeight + MSL_OFFSET) / FT, 90, jet ? 140 : 68, { flapIndex: jet ? 4 : 3, gearDown: true, vsFpm: jet ? -700 : -350 });
        if (jet) { ac.ctl.spoilersArmed = true; ac.sys.autobrake = 'MED'; }
        s.atc.reset('final');
      }
      s.ap.altSel = jet ? 9000 : 5000;
    },

    /** Before each physics step: the altimeter follows the curve of the Earth. */
    step(ac) { setMsl(site.frame.msl(ac.x, ac.z)); },

    /** Once per frame, after world.update. */
    frame(s) {
      const w = site.world, y = w.sunDir.y, t = site.tiles?.tiles;
      // Hundreds of runway lamps in a few pixels add up to a white bar: dimmer from far away and in daylight.
      const c = camera.position, far = Math.hypot(Math.max(site.def.runway.x1 - c.x, 0, c.x - site.def.runway.x2), c.y, c.z);
      const lv = w.lightMat.uniforms.uLv.value, dim = 1 - 0.9 * smoothstep(far, 600, 4500);
      lv.x *= (0.6 - 0.35 * smoothstep(y, -0.12, 0.10)) * dim; lv.y *= dim;
      // The photos stay bright when the sun is low, the pavement gets its light at a flat angle: lift it with them.
      const lift = 1 + 0.7 * (1 - smoothstep(y, 0.1, 0.6));
      for (const m of site.pave) m.material.color.setScalar(m.userData.pale * lift);
      site.look.tNight.value = 1 - smoothstep(y, -0.13, 0.03);
      if (!t) return;
      t.errorTarget = QUALITY[s.realQuality] ?? QUALITY.normal;
      t.setResolutionFromRenderer(camera, renderer);
      t.update();
      site.ground.refresh(s.ac, camera.position);
      const now = performance.now();
      if (now - creditAt > 500) {
        creditAt = now;
        const a = []; t.getAttributions(a);
        const el = $('credit'); el.hidden = !a.length;
        el.lastChild.textContent = [...a.filter((x) => x.type === 'string').map((x) => x.value), 'Airfield layout © OpenStreetMap contributors'].filter(Boolean).join(' · ');
      }
    },
  };
  return api;
}
