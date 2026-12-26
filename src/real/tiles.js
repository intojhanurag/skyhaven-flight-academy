// Google Photorealistic 3D Tiles in the game's scene: session, streaming settings, shader (light, haze, night, airfield cut).
import * as THREE from 'three';
import { TilesRenderer } from '3d-tiles-renderer/three';
import { GLTFExtensionsPlugin, GoogleCloudAuthPlugin, TilesFadePlugin } from '3d-tiles-renderer/plugins';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const GOOGLE_ROOT = 'https://tile.googleapis.com/v1/3dtiles/root.json';
const CACHE = 1.2 * 2 ** 30, LIB = '/node_modules/three/examples/jsm/libs/';

const SESSION_MS = 3 * 3600e3;      // Google keeps a session open for at least 3 hours

/** Google sign-in for the tiles. A long flight opens a new session when the old one is over, one time in 3 hours. */
class Auth extends GoogleCloudAuthPlugin {
  born = 0; token = null; failed = 0;
  async fetchData(url, options) {
    // Refresh only an old session. Not on every refused tile: each refresh is a billed root request.
    this.auth.autoRefreshToken = !this.shared && this.token !== null && performance.now() - this.born > SESSION_MS;
    const res = await this.auth.fetch(url, options);
    if (this.auth.sessionToken !== this.token) { this.token = this.auth.sessionToken; this.born = performance.now(); }
    if (res instanceof Response && !res.ok) this.failed++;
    return res;
  }
}

/** shared: the development root of our own server (/tiles/root.json). Otherwise the player's own root, straight from Google. */
export function createTiles({ key, shared, renderer, camera, frame, uniforms, onFail }) {
  const tiles = new TilesRenderer(shared ? new URL('/tiles/root.json', location.href).href : GOOGLE_ROOT);
  const auth = new Auth({ apiToken: key, useRecommendedSettings: false });
  auth.shared = shared;
  tiles.registerPlugin(auth);
  auth.auth.authURL = GOOGLE_ROOT;                        // the key and the session go to Google only, never to our own server
  const draco = new DRACOLoader().setDecoderPath(LIB + 'draco/gltf/');
  const ktx = new KTX2Loader().setTranscoderPath(LIB + 'basis/').detectSupport(renderer);
  tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco, ktxLoader: ktx, meshoptDecoder: MeshoptDecoder }));
  tiles.registerPlugin({ name: 'SKYHAVEN_LOOK', processTileModel: (scene) => { scene.traverse((o) => { if (o.isMesh) dress(o, uniforms, renderer); }); } });
  tiles.registerPlugin(new TilesFadePlugin({ fadeDuration: 350, maximumFadeOutTiles: 80 }));

  tiles.lruCache.minBytesSize = CACHE * 0.75; tiles.lruCache.maxBytesSize = CACHE;
  tiles.lruCache.minSize = 0; tiles.lruCache.maxSize = Infinity;    // bytes are the limit
  tiles.downloadQueue.maxJobsPerOrigin = 32;                        // HTTP/2 or 3: many small files at the same time
  tiles.parseQueue.maxJobs = 6;
  tiles.addEventListener('load-error', (e) => { if (!e.tile || !e.tile.parent) onFail(); });

  frame.toLocal.decompose(tiles.group.position, tiles.group.quaternion, tiles.group.scale);
  tiles.group.updateMatrixWorld(true);
  tiles.setCamera(camera);
  return { tiles, auth, dispose() { tiles.group.removeFromParent(); tiles.dispose(); draco.dispose(); ktx.dispose(); } };
}

// ---------------------------------------------------------------- shader
/** Uniforms shared by every tile. */
export function lookUniforms(weather) {
  return {
    ...weather,
    tGain: { value: 1.12 }, tContrast: { value: 1.18 }, tSat: { value: 1.16 },
    tNight: { value: 0 },
    tMask: { value: null }, tBox: { value: new THREE.Vector4(0, 0, 1, 1) }, tCut: { value: 0 },   // box: x0, z0, 1/w, 1/h
  };
}

function dress(mesh, uniforms, renderer) {
  mesh.receiveShadow = false; mesh.castShadow = false;
  let mat = mesh.material;
  if (!mat.isMeshBasicMaterial) { mat = new THREE.MeshBasicMaterial({ map: mat.map, side: mat.side }); mesh.material.dispose(); mesh.material = mat; }
  mat.toneMapped = false;                                 // the photos are already "developed"; ACES on top makes them dark and dirty
  if (mat.map) { mat.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); }
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vL; uniform sampler2D tMask; uniform vec4 tBox; uniform float tCut;`)
      .replace('#include <project_vertex>', `
        vL = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);
        if (tCut > 0.5) {
          vec2 muv = (vL.xz - tBox.xy) * tBox.zw;
          if (all(greaterThan(muv, vec2(0.0))) && all(lessThan(muv, vec2(1.0)))) {
            // press the ground of the airfield flat (y = -0.15), keep everything taller than a van; the edge blends to the real ground
            float w = texture2D(tMask, muv).g * (1.0 - smoothstep(3.0, 7.0, abs(vL.y)));
            float dy = w * (-0.15 - vL.y);
            vL.y += dy;
            mvPosition.xyz += (viewMatrix * vec4(0.0, dy, 0.0, 0.0)).xyz;
          }
        }
        gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vL; uniform sampler2D tMask, wCloud, wNoise; uniform vec4 tBox;
        uniform vec3 wSun, wFog, wLight; uniform vec2 wDrift; uniform float wCover, wBase, wWet;
        uniform float tCut, tGain, tContrast, tSat, tNight;
        float th(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }`)
      .replace('#include <map_fragment>', `
        if (tCut > 0.5) {
          vec2 muv = (vL.xz - tBox.xy) * tBox.zw;
          if (all(greaterThan(muv, vec2(0.0))) && all(lessThan(muv, vec2(1.0))) && vL.y < 25.0 && texture2D(tMask, muv).r > 0.5) discard;
        }
        #include <map_fragment>
        {
          vec3 photo = diffuseColor.rgb;
          // grade in a perceptual space: contrast round the mid grey, a little more colour
          vec3 g = pow(photo, vec3(1.0 / 2.2));
          g = mix(vec3(0.42), g, tContrast) * tGain;
          float l = dot(g, vec3(0.299, 0.587, 0.114));
          g = max(vec3(0.0), mix(vec3(l), g, tSat));
          g = g / (1.0 + max(vec3(0.0), g - 0.82) * 0.75);        // soft shoulder, keeps white roofs from clipping
          vec3 c = pow(g, vec3(2.2));
          // moving cloud shadows (the photo has the sun's own shadows baked in)
          vec2 sh = (vL.xz - wDrift + wSun.xz * wBase / max(0.18, wSun.y)) / 18600.0;
          float cs = smoothstep(0.64 - 0.27 * wCover, 0.94 - 0.27 * wCover, texture2D(wCloud, sh).r);
          c *= 1.0 - 0.34 * cs * smoothstep(0.0, 0.35, wSun.y) * (1.0 - step(0.75, wCover));
          c *= mix(vec3(1.0), wLight, 0.92) * mix(1.0, 0.72, wWet);
          vec3 nrm = normalize(cross(dFdx(vL), dFdy(vL)));
          // night: moonlit ground + lamps. The lamps are invented (hash of the position), placed where the photo looks built-up.
          if (tNight > 0.01) {
            float lum = dot(photo, vec3(0.3, 0.6, 0.1));
            float mx = max(photo.r, max(photo.g, photo.b)), mn = min(photo.r, min(photo.g, photo.b));
            float grey = 1.0 - smoothstep(0.16, 0.42, (mx - mn) / max(mx, 0.02));
            // rock is grey too: no lamps on steep ground or far above the airfield. Lamps come in clusters, like towns.
            float flatG = smoothstep(0.80, 0.93, abs(nrm.y)), low = 1.0 - smoothstep(220.0, 420.0, vL.y);
            float town = smoothstep(0.40, 0.62, texture2D(wNoise, vL.xz / 5200.0).r * 0.6 + texture2D(wNoise, vL.zx / 1300.0).g * 0.4);
            float built = grey * smoothstep(0.03, 0.10, lum) * low * (0.25 + 0.75 * town);
            vec3 moon = photo * vec3(0.022, 0.030, 0.055);
            float dist = length(vL - cameraPosition);
            float px = max(fwidth(vL.x), fwidth(vL.z)) * 0.7;
            vec3 lamps = vec3(0.0);
            for (int k = 0; k < 2; k++) {                          // street lamps, then fewer and stronger yard lights
              float cell = k == 0 ? 46.0 : 170.0, seed = float(k) * 17.0;
              vec2 q = vL.xz / cell + 0.35 * sin(vL.zx / 310.0 + seed), id = floor(q);
              vec2 off = vec2(th(vec3(id, 1.0 + seed)), th(vec3(id, 2.0 + seed))) * 0.76 + 0.12;
              float r = length(fract(q) - off) * cell, on = step(k == 0 ? 0.35 : 0.5, th(vec3(id, 3.0 + seed)));
              vec3 tint = k == 0 ? mix(vec3(1.0, 0.50, 0.16), vec3(1.0, 0.80, 0.50), th(vec3(id, 4.0))) : vec3(0.95, 0.97, 1.0);
              float core = max(k == 0 ? 0.8 : 1.2, px * 0.75);
              float point = exp(-r * r / (core * core)) * clamp(5.0 / core, 0.12, 1.6);
              float pool = exp(-r * r / (k == 0 ? 90.0 : 260.0)) * 0.22 * (0.25 + lum);
              float smear = smoothstep(cell * 0.16, cell * 0.5, px);        // lamps closer than a few pixels: a steady glow
              lamps += tint * built * flatG * mix(on * (point + pool), k == 0 ? 0.045 : 0.01, smear);
            }
            // lit windows on steep faces
            if (abs(nrm.y) < 0.45 && low > 0.0) {
              vec2 f = vec2(abs(nrm.x) > abs(nrm.z) ? vL.z : vL.x, vL.y) / vec2(3.2, 3.3); vec2 wi = floor(f), wf = fract(f);
              float lit = step(0.80, th(vec3(wi, 7.0))) * step(0.2, wf.x) * step(wf.x, 0.8) * step(0.3, wf.y) * step(wf.y, 0.85);
              vec3 warm = mix(vec3(1.0, 0.66, 0.32), vec3(0.95, 0.92, 0.85), th(vec3(wi, 9.0)));
              lamps += warm * mix(lit, 0.075, smoothstep(0.6, 2.0, px)) * 0.5 * grey * low;
            }
            c = mix(c, moon + lamps * smoothstep(20000.0, 6000.0, dist * 0.6), tNight);
          }
          diffuseColor.rgb = c;
        }`)
      .replace('#include <fog_fragment>', `
        // slant-range haze with a thinner layer above, same formula as the game's own ground
        float path = length(vL - cameraPosition);
        float airDepth = path * fogDensity * (0.48 + 0.52 * exp(-max(cameraPosition.y, 0.0) / 2800.0));
        float transmission = exp(-1.0 * airDepth - 0.77 * airDepth * airDepth);
        // short wavelengths scatter first: far hills turn blue before they turn white
        vec3 tr = pow(vec3(transmission), vec3(0.86, 1.0, 1.22));
        gl_FragColor.rgb = mix(fogColor, gl_FragColor.rgb, tr);`);
  };
}
