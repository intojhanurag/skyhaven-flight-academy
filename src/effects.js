// What an accident looks like: sparks, tyre smoke, dust, ruts, skid and scorch marks, fuel fire, black smoke, fireball, debris, splash, foam.
// The rule (REALISM.md, table 1.1): fire only when the event says so (an open tank or hot oil). A belly landing gives sparks, not a blast.
// Everything is drawn in 5 draw calls (cards, streaks, ground marks, foam, fragments), plus the broken aircraft.
// Pictures: assets/effects/ (Unity flipbooks, CC0). World axes: +X east, +Y up, +Z south.
import * as THREE from 'three';
import { groundHeight, isWater } from './terrain.js';
import { surfaceAt } from './airport.js';
import { rebaseThing } from './route-flight.js';
import { AIRCRAFT, KT, bodyToThree } from './aircraft-data.js';

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const R = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const PM = (a) => (Math.random() * 2 - 1) * a;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const SOUND = 340;                                      // m/s: the far blast is seen first and heard later
export const surfAt = (x, z) => (isWater(x, z) ? 'water' : surfaceAt(x, z));
const PAVED = { runway: 1, taxiway: 1, apron: 1, building: 1, aircraft: 1 };

// ------------------------------------------------------------------ cards: all smoke, fire, dust, spray in one sorted draw call
const PUFF = 0, BLAST = 1, FLAME = 2, WISP = 3, GLOW = 4;
const GRID = [[5, 5], [5, 5], [16, 4], [8, 8], [1, 1]];
// share of the cell that the smoke fills in each frame: the size of a card means the size of the smoke
const FILL = [[0.40, 0.44, 0.49, 0.54, 0.57, 0.62, 0.64, 0.67, 0.70, 0.72, 0.74, 0.75, 0.75, 0.75, 0.76, 0.77, 0.78, 0.79, 0.80, 0.80, 0.8, 0.8, 0.8, 0.8, 0.8], [0.36, 0.42, 0.47, 0.52, 0.56, 0.60, 0.65, 0.70, 0.74, 0.75, 0.77, 0.78, 0.8, 0.82, 0.84, 0.86, 0.87, 0.88, 0.89, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9]];
const MAX_CARDS = 520;
const CARD = {
  type: PUFF, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, wait: 0, s0: 1, s1: 1, pow: 0.6, aspect: 1, rot: 0, vr: 0, f0: 0, f1: 24, fpow: 1, fps: 0, flip: 1,
  r: 1, g: 1, b: 1, a: 1, fin: 0.08, fout: 0.4, em: 0, em1: 0, glow: 0, drag: 0, wind: 0, up: 0, grav: 0, gy: -1e4, soft: 1, ax: 0, ay: 0, az: 0, hold: false, on: false, size: 1, fade: 1, depth: 0, big: false, len: 0, thin: 0, part: 1,   // len: at least so long along (ax, ay, az). thin: how much it loses when it gets wider. part: how much of the frame is left after it came out
};
const CARD_VS = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec3 iPos, iAxis; attribute vec4 iShape, iAnim, iCol, iFx;
  uniform vec3 uR, uU;
  varying vec2 vQ; varying vec3 vW; varying vec4 vAnim, vCol, vFx; varying vec2 vNear;
  void main() {
    vec2 q = position.xy; vec3 w;
    vQ = q * 2.0; vAnim = iAnim; vCol = iCol; vFx = iFx;
    vNear.y = iShape.z;
    if ( dot( iAxis, iAxis ) > 0.0 && abs( iAnim.x - 2.0 ) > 0.5 ) {   // smoke of a fast source: long along its way, as long as it looks from here
      vec3 c = normalize( cameraPosition - iPos ), a = normalize( iAxis ); float k = dot( a, c ); a -= c * k; a = normalize( a + uU * 1e-4 );
      w = iPos + cross( a, c ) * q.x * iShape.x + a * q.y * max( abs( iShape.x ), iShape.y * sqrt( max( 0.0, 1.0 - k * k ) ) ); vNear.y = atan( - dot( a, uR ), dot( a, uU ) ) + iShape.z;
      float s = sin( iShape.z ), e = cos( iShape.z ); vQ = vec2( vQ.x * e + vQ.y * s, vQ.y * e - vQ.x * s );   // the picture is turned inside the long card: no two are the same
    } else if ( dot( iAxis, iAxis ) > 0.0 ) {              // a flame stands on its base and leans along iAxis
      vec3 c = normalize( cameraPosition - iPos ), a = normalize( iAxis ); float k = abs( dot( a, c ) ); a = normalize( mix( a, uU, k * k * k * 0.85 ) );
      w = iPos + normalize( cross( a, c ) ) * q.x * iShape.x + a * ( q.y + 0.5 ) * iShape.y;
    } else {
      float s = sin( iShape.z ), c = cos( iShape.z ); vec2 p = vec2( q.x * c - q.y * s, q.x * s + q.y * c ) * iShape.xy;
      w = iPos + uR * p.x + uU * p.y;
    }
    vNear.x = clamp( abs( iShape.x ) * 0.32, 0.5, 10.0 ); vW = w;
    gl_Position = projectionMatrix * viewMatrix * vec4( w, 1.0 );
    #include <logdepthbuf_vertex>
  }`;
const CARD_FS = /* glsl */`
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform sampler2D tPuff, tBlast, tFlame, tWisp;
  uniform vec3 uR, uU, uSun, uSunC, uAmb, uFog; uniform float uFogD;
  varying vec2 vQ; varying vec3 vW; varying vec4 vAnim, vCol, vFx; varying vec2 vNear;
  vec4 cell( sampler2D t, float f, vec2 g, vec2 q, vec2 dx, vec2 dy ) {
    vec2 c = vec2( mod( f, g.x ), floor( f / g.x + 0.001 ) ), u = ( c + vec2( q.x, 1.0 - q.y ) ) / g; u.y = 1.0 - u.y;
    return textureGrad( t, u, dx / g, dy / g );
  }
  vec4 anim( sampler2D t, vec2 g, vec2 q, vec2 dx, vec2 dy ) { return mix( cell( t, vAnim.y, g, q, dx, dy ), cell( t, vAnim.z, g, q, dx, dy ), vAnim.w ); }   // two frames blended: smooth motion
  void main() {
    #include <logdepthbuf_fragment>
    vec2 q = clamp( vQ * 0.5 + 0.5, 0.006, 0.994 ), dx = dFdx( vQ * 0.5 ), dy = dFdy( vQ * 0.5 );
    if ( vCol.a < 0.002 ) discard;
    float ty = vAnim.x, add = 0.0; vec4 t; vec3 col; float a;
    if ( ty > 3.5 ) {                                      // soft light (halo, hot metal, lamp)
      float r = length( vQ ); a = pow( max( 0.0, 1.0 - r ), 2.4 ); col = vCol.rgb * vFx.x; add = 1.0;
    } else {
      if ( ty < 0.5 ) t = anim( tPuff, vec2( 5.0 ), q, dx, dy ); else if ( ty < 1.5 ) t = anim( tBlast, vec2( 5.0 ), q, dx, dy );
      else if ( ty < 2.5 ) t = anim( tFlame, vec2( 16.0, 4.0 ), q, dx, dy ); else t = anim( tWisp, vec2( 8.0 ), q, dx, dy );
      a = t.a; if ( a < 0.003 ) discard;
      vec3 s = t.rgb / a, lin = s * s * ( 0.75 * s + 0.25 );   // sRGB to linear, close enough and cheap
      float cs = cos( vNear.y ), sn = sin( vNear.y ); vec2 qr = vec2( vQ.x * cs - vQ.y * sn, vQ.x * sn + vQ.y * cs );
      vec3 n = normalize( uR * qr.x + uU * qr.y + normalize( cross( uR, uU ) ) * sqrt( max( 0.05, 1.0 - dot( vQ, vQ ) ) ) );
      float sun = clamp( dot( n, uSun ) * 0.62 + 0.38, 0.0, 1.0 ), sky = 0.72 + 0.28 * n.y;
      if ( ty > 1.5 && ty < 2.5 ) {                        // fuel flame: deep orange, only the root is yellow-white, sooty at the tip
        float l = dot( lin, vec3( 0.4, 0.5, 0.1 ) );
        col = mix( vec3( 1.0, 0.12, 0.008 ), vec3( 1.0, 0.33, 0.045 ), smoothstep( 0.05, 0.8, l ) ) * ( 0.03 + 1.25 * l * l + 0.35 * l ) * vFx.x * vCol.rgb;
        a *= smoothstep( 0.0, 0.16, q.y ) * smoothstep( 0.0, 0.1, q.x ) * smoothstep( 1.0, 0.9, q.x ); add = 0.12 * smoothstep( 0.1, 0.6, l );
      } else {
        float lum = dot( s, vec3( 0.333 ) );
        float body = ty < 0.5 ? 0.42 + 2.6 * lum : ty > 2.5 ? 0.55 + 1.1 * lum : 0.6 + 1.4 * min( lum, 0.3 );
        col = vCol.rgb * body * ( uAmb * sky + uSunC * sun );
        col += vec3( 1.0, 0.30, 0.055 ) * vFx.y * max( 0.0, 0.42 - 0.75 * qr.y ) * ( 0.1 + 2.6 * lum );                     // lit from the fire below
        if ( ty > 0.5 && ty < 1.5 ) { float hot = smoothstep( 0.02, 0.2, lin.r - 0.6 * lin.b ) + smoothstep( 0.5, 0.9, lum ); col += pow( lin, vec3( 1.0, 1.3, 1.6 ) ) * vec3( 1.0, 0.62, 0.30 ) * min( hot, 1.0 ) * vFx.x; add = 0.0; }
      }
    }
    if ( ty < 1.5 ) a *= smoothstep( 1.0, 0.8, max( abs( vQ.x ), abs( vQ.y ) ) ); else if ( ty > 2.5 && ty < 3.5 ) a *= smoothstep( 1.0, 0.55, abs( vQ.x ) ) * smoothstep( 1.0, 0.55, abs( vQ.y ) );   // no straight edge of a picture cell
    a *= vCol.a;
    a *= smoothstep( 0.0, vFx.z, vW.y - vFx.w );           // soft where the card goes into the ground
    float d = distance( vW, cameraPosition ); a *= smoothstep( 0.12, 1.0, d / vNear.x );    // no wall of smoke in front of the lens
    if ( a < 0.003 ) discard;
    float air = d * uFogD, tr = exp( - air * 0.85 - air * air * 0.65 );
    gl_FragColor = vec4( mix( uFog, col, add > 0.9 ? 1.0 : tr ), 1.0 );
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor = vec4( gl_FragColor.rgb * a * ( add > 0.9 ? tr : 1.0 ), a * ( 1.0 - add ) );
  }`;

function createCards(scene, renderer) {
  const load = (n) => { const t = new THREE.TextureLoader().load(new URL(`../assets/effects/${n}.webp`, import.meta.url).href); t.premultiplyAlpha = true; t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 2; return t; };
  const geo = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1);
  geo.index = q.index; geo.setAttribute('position', q.attributes.position);
  const at = (n, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CARDS * k), k).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, a); return a; };
  const A = { pos: at('iPos', 3), axis: at('iAxis', 3), shape: at('iShape', 4), anim: at('iAnim', 4), col: at('iCol', 4), fx: at('iFx', 4) }, all = Object.values(A);
  const U = { uR: { value: V() }, uU: { value: V() }, uSun: { value: V(0, 1, 0) }, uSunC: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uFogD: { value: 0 },
    tPuff: { value: load('puff') }, tBlast: { value: load('blast') }, tFlame: { value: load('flame') }, tWisp: { value: load('wisp') } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: CARD_VS, fragmentShader: CARD_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.visible = false; scene.add(mesh);
  const pool = Array.from({ length: MAX_CARDS }, () => ({ ...CARD })), live = [], fwd = V();
  const api = {
    U, live, mesh, cap: MAX_CARDS,
    add(o) {
      let p = live.length < api.cap ? pool.pop() : null;
      if (!p) { let j = -1, m = 0; for (let i = 0; i < live.length; i++) { const c = live[i], k = c.age / c.life; if (!c.hold && k > m) { m = k; j = i; } } if (j < 0) return null; p = live[j]; live.splice(j, 1); }   // full: the oldest one goes
      Object.assign(p, CARD, o, { on: true }); if (!o.rot && !p.ay) p.rot = R(6.28); p.flip = Math.random() < 0.5 ? -1 : 1; live.push(p); return p;
    },
    free(p) { p.on = false; p.hold = false; },
    /** Moves every card, sorts far to near, fills the buffers. */
    update(dt0, cam, wx, wz) {
      const e = cam.matrixWorld.elements; U.uR.value.set(e[0], e[1], e[2]); U.uU.value.set(e[4], e[5], e[6]); fwd.set(-e[8], -e[9], -e[10]);
      let n = 0;
      for (let i = 0; i < live.length; i++) {
        const p = live[i];
        if (p.on && !p.hold) {
          if (p.wait > 0) { p.wait -= dt0; } else {
            const dt = dt0 * p.part; p.part = 1; p.age += dt; if (p.age >= p.life) p.on = false;
            const h = p.y - (p.gy > -1e3 ? p.gy : p.y), gr = 0.6 + 0.8 * clamp(h / 150), k = p.wind ? 1 - Math.exp(-dt * p.wind) : 0;
            p.vx += (wx * gr - p.vx) * k; p.vz += (wz * gr - p.vz) * k;
            const d = p.drag ? Math.exp(-dt * p.drag) : 1; p.vy = p.up + (p.vy - p.up) * d - p.grav * dt; if (!p.wind) { p.vx *= d; p.vz *= d; }
            p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt;
          }
        }
        if (!p.on) { pool.push(p); continue; }
        p.depth = (p.x - cam.position.x) * fwd.x + (p.y - cam.position.y) * fwd.y + (p.z - cam.position.z) * fwd.z;
        live[n++] = p;
      }
      live.length = n;
      for (let i = 1; i < n; i++) { const p = live[i]; let j = i - 1; while (j >= 0 && live[j].depth < p.depth) { live[j + 1] = live[j]; j--; } live[j + 1] = p; }   // nearly sorted: insertion is the fast way
      let c = 0;
      for (let i = 0; i < n; i++) {
        const p = live[i]; if (p.wait > 0) continue;
        const k = p.hold ? 0 : p.age / p.life, [gx, gy] = GRID[p.type], N = gx * gy, f = p.fps ? (p.f0 + p.age * p.fps) % N : Math.min(lerp(p.f0, p.f1, p.fpow === 1 ? k : Math.pow(k, p.fpow)), N - 1), fa = Math.floor(f), fi = FILL[p.type], full = fi ? lerp(fi[fa], fi[Math.min(fa + 1, 24)], f - fa) : p.type === WISP ? 0.62 : 1, s = (p.hold ? p.size : lerp(p.s0, p.s1, Math.pow(k, p.pow))) / full, len = p.len / full;
        if (p.depth < -Math.max(s, len)) continue;
        const a = p.a * p.fade * (p.hold ? 1 : clamp(p.age / p.fin) * clamp((1 - k) / p.fout)) * (p.thin ? Math.min(1, p.s0 / (s * full)) ** p.thin : 1); if (a < 0.004) continue;   // a plume that gets wider gets thinner
        const i3 = c * 3, i4 = c * 4;
        A.pos.array[i3] = p.x; A.pos.array[i3 + 1] = p.y; A.pos.array[i3 + 2] = p.z;
        A.axis.array[i3] = p.ax; A.axis.array[i3 + 1] = p.ay; A.axis.array[i3 + 2] = p.az;
        A.shape.array[i4] = s * p.flip; A.shape.array[i4 + 1] = len ? Math.max(s, len) : s * p.aspect; A.shape.array[i4 + 2] = p.rot;
        A.anim.array[i4] = p.type; A.anim.array[i4 + 1] = fa; A.anim.array[i4 + 2] = p.fps ? (fa + 1) % N : Math.min(fa + 1, N - 1); A.anim.array[i4 + 3] = f - fa;
        A.col.array[i4] = p.r; A.col.array[i4 + 1] = p.g; A.col.array[i4 + 2] = p.b; A.col.array[i4 + 3] = a;
        A.fx.array[i4] = p.hold ? p.em : lerp(p.em, p.em1, k); A.fx.array[i4 + 1] = p.glow; A.fx.array[i4 + 2] = Math.max(0.02, p.soft, fi || p.type === WISP ? s * 0.13 : 0); A.fx.array[i4 + 3] = p.gy;
        c++;
      }
      geo.instanceCount = c; mesh.visible = c > 0;
      if (c) for (const a of all) { a.clearUpdateRanges(); a.addUpdateRange(0, c * a.itemSize); a.needsUpdate = true; }
    },
    clear() { for (const p of live) { p.on = p.hold = false; pool.push(p); } live.length = 0; mesh.visible = false; },
    warm() { for (const k of ['tPuff', 'tBlast', 'tFlame', 'tWisp']) if (U[k].value.image?.complete) renderer.initTexture(U[k].value); },
    dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); for (const k of ['tPuff', 'tBlast', 'tFlame', 'tWisp']) U[k].value.dispose(); },
  };
  return api;
}

// ------------------------------------------------------------------ streaks: sparks, burning drops, water drops, clods
const MAX_STREAKS = 1500;
function createStreaks(scene) {
  const geo = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(1, 1); geo.index = q.index; geo.setAttribute('position', q.attributes.position);
  const at = (n, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_STREAKS * k), k).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, a); return a; };
  const A = { p: at('iP', 4), d: at('iD', 4), c: at('iC', 4) }, all = Object.values(A), U = { uPix: { value: 0.001 } };
  const mat = new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: `#include <common>
      #include <logdepthbuf_pars_vertex>
      attribute vec4 iP, iD, iC; uniform float uPix; varying vec4 vC; varying vec2 vQ; varying float vS;
      void main() {
        vec3 c = cameraPosition - iP.xyz, d = iD.xyz; float l = length( d ), dist = length( c ), w = max( iP.w, dist * uPix * 1.3 );   // never thinner than about one pixel
        vec3 a = l > 1e-4 ? d / l : vec3( 0.0, 1.0, 0.0 ), s = normalize( cross( a, c ) + vec3( 1e-6 ) );
        vec3 p = iP.xyz - a * ( position.y + 0.5 ) * max( l, w ) + s * position.x * w;
        vC = iC; vC.rgb *= iP.w / w; vQ = position.xy; vS = iD.w; if ( vS > 0.5 ) vC.a *= iP.w / w;
        gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <logdepthbuf_pars_fragment>
      varying vec4 vC; varying vec2 vQ; varying float vS;
      void main() {
        #include <logdepthbuf_fragment>
        float a = ( 1.0 - smoothstep( 0.15, 0.5, abs( vQ.x ) ) ) * ( vS > 0.5 ? 1.0 : 1.0 - smoothstep( -0.5, 0.5, vQ.y ) );
        gl_FragColor = vec4( vC.rgb, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4( gl_FragColor.rgb * a * vC.a, vS * a * vC.a );
      }` });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.visible = false; scene.add(mesh);
  const S = Array.from({ length: MAX_STREAKS }, () => ({ on: false })); let head = 0, live = 0;
  return {
    get live() { return live; }, mesh,
    /** kind 0 = glowing, 1 = lit drop or clod with colour (r, g, b). */
    add(x, y, z, vx, vy, vz, life, w, kind = 0, r = 1, g = 1, b = 1) { const p = S[head]; head = (head + 1) % MAX_STREAKS; p.on = true; p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.age = 0; p.life = life; p.w = w; p.k = kind; p.r = r; p.g = g; p.b = b; p.gy = groundHeight(x, z); },
    update(dt, cam, h, light) {
      if (!live && !S[(head + MAX_STREAKS - 1) % MAX_STREAKS].on) { mesh.visible = false; return; }
      U.uPix.value = 2 * Math.tan(cam.fov * Math.PI / 360) / h; let c = 0; const drag = Math.exp(-dt * 0.9);
      for (const p of S) {
        if (!p.on) continue; if ((p.age += dt) > p.life) { p.on = false; continue; }
        p.vy -= 9.8 * dt; p.vx *= drag; p.vz *= drag; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        if (p.y < p.gy + 0.02) { if (p.k) { p.on = false; continue; } p.y = p.gy + 0.02; p.vy = Math.abs(p.vy) * R(0.2, 0.5); p.vx *= 0.75; p.vz *= 0.75; }
        const k = 1 - p.age / p.life, i = c * 4, ex = p.k ? 0.02 : 0.03;                                                  // the length is the way of about 1/30 s, like a video frame
        A.p.array[i] = p.x; A.p.array[i + 1] = p.y; A.p.array[i + 2] = p.z; A.p.array[i + 3] = p.w;
        A.d.array[i] = p.vx * ex; A.d.array[i + 1] = p.vy * ex; A.d.array[i + 2] = p.vz * ex; A.d.array[i + 3] = p.k;
        if (p.k) { A.c.array[i] = p.r * light.r; A.c.array[i + 1] = p.g * light.g; A.c.array[i + 2] = p.b * light.b; A.c.array[i + 3] = 0.85 * Math.min(1, k * 4); }
        else { const e = 26 * k * k; A.c.array[i] = e + 0.5; A.c.array[i + 1] = e * (0.26 + 0.42 * k); A.c.array[i + 2] = e * 0.32 * k * k; A.c.array[i + 3] = Math.min(1, k * 5); }   // white-yellow, orange, dull red
        c++;
      }
      live = c; geo.instanceCount = c; mesh.visible = c > 0;
      if (c) for (const a of all) { a.clearUpdateRanges(); a.addUpdateRange(0, c * 4); a.needsUpdate = true; }
    },
    clear() { for (const p of S) p.on = false; live = 0; mesh.visible = false; },
    dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}

// ------------------------------------------------------------------ marks on the ground: strips behind contact points, burn and foam patches
const STRIPS = 3600, PATCHES = 220;
function markTexture() {                                  // left half: a streaky strip. Right half: a round blotch with a torn edge.
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d'), im = g.createImageData(512, 256), d = im.data;
  const n1 = Array.from({ length: 64 }, () => Math.random()), noise = []; for (let i = 0; i < 1024; i++) noise.push(Math.random());
  const vn = (x, y) => { const f = (i, j) => noise[((i & 31) + (j & 31) * 32)], x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v); return lerp(lerp(f(x0, y0), f(x0 + 1, y0), s), lerp(f(x0, y0 + 1), f(x0 + 1, y0 + 1), s), t); };
  for (let y = 0; y < 256; y++) for (let x = 0; x < 512; x++) {
    const i = (y * 512 + x) * 4; let a;
    if (x < 256) { const e = Math.min(x, 255 - x) / 255, s = n1[x >> 2], w = vn(x / 9, y / 32); a = smooth(0.02, 0.16, e) * (0.45 + 0.35 * s + 0.3 * w); }
    else { const px = (x - 384) / 127, py = (y - 128) / 127, r = Math.hypot(px, py), t = Math.atan2(py, px), w = vn(x / 26, y / 26) * 0.5 + vn(x / 9, y / 9) * 0.3 + vn(x / 3, y / 3) * 0.2; a = smooth(1.0, 0.35, r + (w - 0.5) * 0.9 + 0.06 * Math.sin(t * 5)); if (r > 0.98) a = 0; }
    d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = 255 * clamp(a);
  }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
}
function createMarks(scene) {
  const N = STRIPS + PATCHES, geo = new THREE.BufferGeometry(), pos = new Float32Array(N * 12), nor = new Float32Array(N * 12), col = new Float32Array(N * 16), uv = new Float32Array(N * 8), idx = new Uint32Array(N * 6);
  for (let i = 0; i < N; i++) { const v = i * 4; idx.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6); for (let k = 0; k < 4; k++) nor[(v + k) * 3 + 1] = 1; }
  const A = [['position', pos, 3], ['normal', nor, 3], ['color', col, 4], ['uv', uv, 2]].map(([n, a, k]) => { const b = new THREE.BufferAttribute(a, k); if (n !== 'normal') b.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(n, b); return b; });
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.MeshLambertMaterial({ map: markTexture(), vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.receiveShadow = true; mesh.visible = false; scene.add(mesh);
  const tracks = new Map(); let head = 0, used = 0, patch = 0;
  const touch = (i, n = 1) => { for (const a of [A[0], A[2], A[3]]) { a.addUpdateRange(i * 4 * a.itemSize, n * 4 * a.itemSize); a.needsUpdate = true; } mesh.visible = true; };
  const quad = (i, P, uvs, c, a0, a1) => { for (let k = 0; k < 4; k++) { const v = i * 4 + k; pos.set(P[k], v * 3); uv.set(uvs[k], v * 2); col.set([c[0], c[1], c[2], k === 0 || k === 1 ? a0 : a1], v * 4); } touch(i); };
  return {
    mesh, get strips() { return used; }, get patches() { return patch; },
    /** Goes on with the strip `key` at (x, z). width in metres, c = [r, g, b], a = 0..1. */
    strip(key, x, z, width, c, a, lift = 0.05) {
      const t = tracks.get(key); if (!t || Math.hypot(x - t.x, z - t.z) > 25) { tracks.set(key, { x, z, a: 0, v: 0, L: null }); return; }
      const dx = x - t.x, dz = z - t.z, l = Math.hypot(dx, dz); if (l < 0.7) return;
      const nx = -dz / l * width / 2, nz = dx / l * width / 2, L = [x + nx, groundHeight(x + nx, z + nz) + lift, z + nz], Q = [x - nx, groundHeight(x - nx, z - nz) + lift, z - nz];
      const L0 = t.L || [t.x + nx, groundHeight(t.x, t.z) + lift, t.z + nz], Q0 = t.Q || [t.x - nx, groundHeight(t.x, t.z) + lift, t.z - nz], v = t.v + l / 6;
      quad(head, [L0, Q0, Q, L], [[0.002, t.v], [0.498, t.v], [0.498, v], [0.002, v]], c, t.a, a);
      head = (head + 1) % STRIPS; used = Math.min(STRIPS, used + 1); t.x = x; t.z = z; t.a = a; t.v = v; t.L = L; t.Q = Q;
    },
    lift(key) { tracks.delete(key); },
    /** A round mark. Give the number that came back to change the same one (it grows). */
    patch(id, x, z, rx, rz, turn, c, a, lift = 0.06) {
      if (id < 0) { if (patch >= PATCHES) return PATCHES - 1; id = patch++; }
      const s = Math.sin(turn), k = Math.cos(turn), P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, w]) => { const px = x + u * rx * k - w * rz * s, pz = z + u * rx * s + w * rz * k; return [px, groundHeight(px, pz) + lift + id * 0.0004, pz]; });
      quad(STRIPS + id, P, [[0.502, 0], [0.998, 0], [0.998, 1], [0.502, 1]], c, a, a); return id;
    },
    clear() { tracks.clear(); head = used = patch = 0; col.fill(0); pos.fill(0); for (const a of A) { a.clearUpdateRanges(); a.addUpdateRange(0, a.array.length); a.needsUpdate = true; } mesh.visible = false; },
    dispose() { scene.remove(mesh); geo.dispose(); mat.map.dispose(); mat.dispose(); },
  };
}

// ------------------------------------------------------------------ foam blanket: flat, lumpy, white, like wet snow
const MAX_FOAM = 340;
function createFoam(scene) {
  const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, P0 = V(); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 1 + 0.13 * Math.sin(x * 5 + z * 3) + 0.09 * Math.sin(z * 9 - x * 4 + 2) + 0.05 * Math.sin(x * 17 + y * 11 + z * 13); p.setXYZ(i, x * n, Math.max(y, -0.05) * n, z * n); }
  for (let i = 0; i < p.count; i++) { P0.fromBufferAttribute(p, i).normalize(); g.attributes.normal.setXYZ(i, P0.x, P0.y, P0.z); }   // round lumps: this geometry has no shared corners, computed normals would be flat faces
  const mat = new THREE.MeshStandardMaterial({ color: 0xc9cfd1, roughness: 0.95 }), mesh = new THREE.InstancedMesh(g, mat, MAX_FOAM), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V(0, 1, 0), P = V(), S = V();
  // a torn, holey edge and small lumps, not a slab
  mat.onBeforeCompile = (h) => {
    h.vertexShader = h.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFo; varying vec2 vFw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFo = position; vFw = ( modelMatrix * instanceMatrix * vec4( position, 1.0 ) ).xz;');
    h.fragmentShader = h.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vFo; varying vec2 vFw;
      float fh( vec2 p ) { return fract( sin( dot( mod( p, 512.0 ), vec2( 12.99, 78.23 ) ) ) * 43758.5 ); }
      float fn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( fh( i ), fh( i + vec2( 1, 0 ) ), f.x ), mix( fh( i + vec2( 0, 1 ) ), fh( i + 1.0 ), f.x ), f.y ); }`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
      float f1 = fn( vFw * 1.3 ), f2 = fn( vFw * 4.1 ), f3 = fn( vFw * 13.0 );
      if ( length( vFo.xz ) + 0.62 * f1 + 0.34 * f2 + 0.16 * f3 > 1.34 ) discard;
      diffuseColor.rgb *= 0.74 + 0.16 * f1 + 0.14 * f2 + 0.12 * f3;`);
  };
  mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.receiveShadow = true; scene.add(mesh); const L = [];
  return {
    mesh, get count() { return L.length; },
    add(x, z, r) { if (L.length < MAX_FOAM) L.push({ x, z, r, a: R(6.28), s: 0.12, h: R(0.10, 0.2), y: groundHeight(x, z) }); mesh.count = L.length; mesh.visible = true; },
    update(dt) { if (!L.length) return; let ch = false; L.forEach((f, i) => { if (f.s >= 1) return; f.s = Math.min(1, f.s + dt / 5); ch = true; const e = Math.sqrt(f.s); m.compose(P.set(f.x, f.y - 0.03, f.z), q.setFromAxisAngle(up, f.a), S.set(f.r * e, f.r * f.h * e, f.r * e * 0.85)); mesh.setMatrixAt(i, m); }); if (ch) mesh.instanceMatrix.needsUpdate = true; },
    clear() { L.length = 0; mesh.count = 0; mesh.visible = false; }, dispose() { scene.remove(mesh); g.dispose(); mat.dispose(); mesh.dispose(); },
  };
}

// ------------------------------------------------------------------ small torn pieces
const MAX_BITS = 90;
function createBits(scene) {
  const g = new THREE.PlaneGeometry(1, 1, 3, 3), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.75 + 0.4 * Math.sin(i * 7.1)), p.getY(i) * (0.8 + 0.35 * Math.sin(i * 3.7 + 1)), 0.18 * Math.sin(i * 5.3) + 0.12 * p.getX(i) ** 2);
  const f = g.toNonIndexed(); f.computeVertexNormals(); g.dispose();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.45, side: THREE.DoubleSide }), mesh = new THREE.InstancedMesh(f, mat, MAX_BITS), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), P = V(), S = V(), C = new THREE.Color();
  mesh.setColorAt(0, C); mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh); const L = [];
  return {
    mesh, get count() { return L.length; },
    add(x, y, z, vx, vy, vz, size, color, trail = 0) {
      if (L.length >= MAX_BITS) return; const b = { x, y, z, vx, vy, vz, sx: size * R(0.5, 1.3), sy: size * R(0.4, 1.1), a: R(6), b: R(6), c: R(6), wa: PM(9), wb: PM(9), still: false, trail };
      mesh.setColorAt(L.length, C.set(color)); mesh.instanceColor.needsUpdate = true; L.push(b); mesh.count = L.length; mesh.visible = true;
    },
    update(dt, smoke) {
      if (!L.length) return; let ch = false;
      L.forEach((b, i) => {
        if (b.still) return; ch = true; const d = Math.exp(-dt * 0.35); b.vx *= d; b.vz *= d; b.vy -= 9.8 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.a += b.wa * dt; b.b += b.wb * dt;
        const gy = groundHeight(b.x, b.z) + 0.06;
        if (b.y < gy) { b.y = gy; if (surfAt(b.x, b.z) === 'water') { b.still = true; b.y -= 9; } b.vy = Math.abs(b.vy) * 0.32; b.vx *= 0.62; b.vz *= 0.62; b.wa *= 0.5; b.wb *= 0.5; if (Math.hypot(b.vx, b.vz) + b.vy < 1.2) { b.still = true; b.a = Math.PI / 2 + PM(0.12); b.b = PM(0.12); } }
        if (b.trail > 0 && (b.trail -= dt) > 0) smoke(b, i);
        e.set(b.a, b.b, b.c); m.compose(P.set(b.x, b.y, b.z), q.setFromEuler(e), S.set(b.sx, b.sy, 1)); mesh.setMatrixAt(i, m);
      });
      if (ch) mesh.instanceMatrix.needsUpdate = true;
    },
    clear() { L.length = 0; mesh.count = 0; mesh.visible = false; }, dispose() { scene.remove(mesh); f.dispose(); mat.dispose(); mesh.dispose(); },
  };
}

// ------------------------------------------------------------------ the broken aircraft
// Triangles go to a part by their place in model space (+X right, +Y up, +Z aft, metres). A wavy border gives torn edges.
const CUT = {
  a320(x, y, z) {
    const ax = Math.abs(x), w = 0.35 * Math.sin(Math.atan2(y - 0.6, x) * 5) + 0.22 * Math.sin(Math.atan2(y - 0.6, x) * 11 + 1);
    if (ax > 4.1 && ax < 7.4 && y < -0.62 && z > -7.5 && z < 1.5) return x < 0 ? 'engineL' : 'engineR';
    if (ax > 2.35 && z < 9 && y < 2.4) return x < 0 ? 'wingL' : 'wingR';
    return z + w < -7.2 ? 'nose' : z + w > 8.6 ? 'tail' : 'mid';
  },
  c172(x, y, z) {
    const w = 0.09 * Math.sin(Math.atan2(y, x) * 6);
    if (Math.abs(x) > 0.72 && z < 2.6 && y > 0.1) return x < 0 ? 'wingL' : 'wingR';
    return z + w < -0.95 ? 'nose' : z + w > 1.9 ? 'tail' : 'mid';
  },
};
const PARTS = { a320: ['nose', 'mid', 'tail', 'wingL', 'wingR', 'engineL', 'engineR'], c172: ['nose', 'mid', 'tail', 'wingL', 'wingR'] };
const GEAR = { noseGear: /^NLG/, leftGear: /^(MLG|SideStay)\w*L\d?$/, rightGear: /^(MLG|SideStay)\w*R\d?$/ };
const soot = { uBurn: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uAll: { value: 0 }, uFoamed: { value: 0 } };
const sootOf = new Map(), splits = new WeakMap();
/** The same material with soot where it burns, white foam on top of it, and a dark inside. One copy for each source material, kept. */
function sootMat(src) {
  let m = sootOf.get(src); if (m) return m;
  m = src.clone(); m.shadowSide = src.shadowSide ?? [THREE.BackSide, THREE.FrontSide, THREE.DoubleSide][src.side]; m.side = THREE.DoubleSide;   // the same shadow program as before: a new one stops the picture for 0.2 s
   const key = src.customProgramCacheKey(); m.name = src.name;
  m.onBeforeCompile = (s, r) => {
    src.onBeforeCompile(s, r); Object.assign(s.uniforms, soot);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSoot, vSootN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoot = position; vSootN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vSoot, vSootN; uniform vec4 uBurn[ 4 ]; uniform float uAll, uFoamed;
      float sh( vec3 p ) { return fract( sin( dot( p, vec3( 12.9, 78.2, 37.7 ) ) ) * 43758.5 ); }
      float sn( vec3 p ) { vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( mix( sh( i ), sh( i + vec3( 1, 0, 0 ) ), f.x ), mix( sh( i + vec3( 0, 1, 0 ) ), sh( i + vec3( 1, 1, 0 ) ), f.x ), f.y ), mix( mix( sh( i + vec3( 0, 0, 1 ) ), sh( i + vec3( 1, 0, 1 ) ), f.x ), mix( sh( i + vec3( 0, 1, 1 ) ), sh( i + vec3( 1 ) ), f.x ), f.y ), f.z ); }`)
      .replace('#include <alphamap_fragment>', `#include <alphamap_fragment>
      float sN = sn( vSoot * vec3( 0.55, 0.4, 0.55 ) ) * 0.6 + sn( vSoot * 2.3 ) * 0.28 + sn( vSoot * 9.0 ) * 0.12, sA = uAll * smoothstep( 0.18, 0.62, sN ), wet = 0.0;
      for ( int i = 0; i < 4; i ++ ) if ( uBurn[ i ].w > 0.0 ) { vec3 q = ( vSoot - uBurn[ i ].xyz ) * vec3( 1.0, 0.62, 1.0 ); float k = 1.0 - length( q ) / uBurn[ i ].w; sA = max( sA, smoothstep( 0.0, 0.42, k + ( sN - 0.5 ) * 0.9 ) ); wet = max( wet, k ); }
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.013, 0.012, 0.011 ) * ( 0.6 + sN ), sA * 0.965 );
      float fo = uFoamed * smoothstep( 0.05, 0.5, wet + 0.25 ) * smoothstep( 0.15, 0.55, normalize( vSootN ).y + ( sN - 0.5 ) * 0.7 ) * smoothstep( 1.0 - uFoamed, 1.25 - uFoamed, sN + 0.42 );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.82, 0.85, 0.86 ), fo ); sA = max( sA, fo );
      if ( ! gl_FrontFacing ) { diffuseColor.rgb = vec3( 0.035, 0.034, 0.03 ) * ( 0.5 + sN ); sA = 1.0; }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix( roughnessFactor, 0.96, sA );').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor *= 1.0 - sA;');
    if (s.fragmentShader.includes('material.clearcoat = clearcoat')) s.fragmentShader = s.fragmentShader.replace('material.clearcoat = clearcoat', 'material.clearcoat = clearcoat * ( 1.0 - sA )');
    else s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat *= 1.0 - sA;\n#endif');
  };
  m.customProgramCacheKey = () => 'soot|' + key;
  sootOf.set(src, m); sootOf.set(m, m); return m;
}
const solid = (o) => o.isMesh && o.visible && o.renderOrder < 900 && o.material.isMeshStandardMaterial && !['blur', 'cabin'].includes(o.material.name) && !o.isInstancedMesh;
/** Big merged meshes: one index list for each part. The points stay shared, so this is small. Kept for the next accident. */
function split(geo, type) {
  let s = splits.get(geo); if (s) return s; s = {};
  const p = geo.attributes.position, ix = geo.index, n = (ix ? ix.count : p.count), cut = CUT[type], L = {};
  for (let i = 0; i < n; i += 3) {
    const a = ix ? ix.getX(i) : i, b = ix ? ix.getX(i + 1) : i + 1, c = ix ? ix.getX(i + 2) : i + 2;
    (L[cut((p.getX(a) + p.getX(b) + p.getX(c)) / 3, (p.getY(a) + p.getY(b) + p.getY(c)) / 3, (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3)] ??= []).push(a, b, c);
  }
  for (const k in L) { const g = new THREE.BufferGeometry(); for (const n2 in geo.attributes) g.setAttribute(n2, geo.attributes[n2]); g.setIndex(p.count > 65535 ? new THREE.Uint32BufferAttribute(L[k], 1) : new THREE.Uint16BufferAttribute(L[k], 1)); g.boundingSphere = geo.boundingSphere; s[k] = g; }
  splits.set(geo, s); return s;
}
const DIRS = Array.from({ length: 26 }, (_, i) => { const y = 1 - (2 * i + 1) / 26, r = Math.sqrt(1 - y * y), a = i * 2.39996; return V(r * Math.cos(a), y, r * Math.sin(a)); });
/** Parts of the aircraft as groups in world space, all in their place. Each: { name, group, pivot, hull }. */
function breakUp(model, type) {
  const root = model.children[0], inv = new THREE.Matrix4(), M = new THREE.Matrix4(), v = V(), out = {}, wide = type === 'a320' ? 2.4 : 0.8;
  model.updateMatrixWorld(true); inv.copy(model.matrixWorld).invert();
  const part = (k) => (out[k] ??= { name: k, group: new THREE.Group(), hull: DIRS.map(() => V()), far: DIRS.map(() => -1e9), list: [], mid: V(), n: 0 });
  root.traverseVisible((o) => {
    if (!solid(o)) return; M.multiplyMatrices(inv, o.matrixWorld);
    const bs = o.geometry.boundingSphere ?? (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere), mat = sootMat(o.material);
    if (bs.radius < (type === 'a320' ? 0.45 : 0.12)) return;
    const put = (k, g) => { const P = part(k), m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; m.matrix.copy(M); m.castShadow = o.castShadow; m.receiveShadow = true; m.renderOrder = o.renderOrder; P.list.push(m); };
    if (bs.radius < wide) { v.copy(bs.center).applyMatrix4(M); put(CUT[type](v.x, v.y, v.z), o.geometry); } else { const s = split(o.geometry, type); for (const k in s) put(k, s[k]); }
  });
  for (const k in out) {                                                          // outermost points: the part rests on them, never above the ground
    const P = out[k];
    for (const m of P.list) { const p = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : p.count, st = Math.max(1, Math.floor(n / 900)); for (let i = 0; i < n; i += st) { v.fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(m.matrix); P.mid.add(v); P.n++; for (let d = 0; d < 26; d++) { const h = v.dot(DIRS[d]); if (h > P.far[d]) { P.far[d] = h; P.hull[d].copy(v); } } } }
    P.mid.divideScalar(P.n || 1); P.pivot = P.mid.clone(); for (const h of P.hull) h.sub(P.pivot);
    for (const m of P.list) { m.matrix.premultiply(M.makeTranslation(-P.pivot.x, -P.pivot.y, -P.pivot.z)); P.group.add(m); }
    P.group.position.copy(P.pivot).applyMatrix4(model.matrixWorld); P.group.quaternion.copy(model.quaternion);
  }
  return out;
}

// ------------------------------------------------------------------ geometry of the parts that burn or scrape, model space
const AT = {
  a320: { left: V(-6.2, -3, 1.5), right: V(6.2, -3, 1.5), front: V(0, -2.4, -9), rear: V(0, -2.2, 10), nose: V(0, -2.9, -11.5), engL: V(-5.7, -1.3, -2.6), engR: V(5.7, -1.3, -2.6), brakeL: V(-3.8, -2.75, 1.25), brakeR: V(3.8, -2.75, 1.25), pool: 6.6 },
  c172: { left: V(-1.9, -0.9, 0.1), right: V(1.9, -0.9, 0.1), front: V(0, -0.7, -1.4), rear: V(0, -0.6, 2.4), nose: V(0, -0.5, -1.7), engL: V(0, -0.25, -1.5), engR: V(0, -0.25, -1.5), brakeL: V(-1.27, -1, 0.4), brakeR: V(1.27, -1, 0.4), pool: 2.3 },
};
const PARTPOS = { noseGear: 'nose', leftGear: 'left', rightGear: 'right', leftWing: 'wingtipL', rightWing: 'wingtipR', leftEngine: 'engineL', rightEngine: 'engineR', tail: 'tail', fuselage: 'belly' };

// ================================================================== public
/** hooks: { audio, flash(a) }. getWorld() => { world, env }: the world on the screen and its weather (windDir, windKt, rain). */
export function createEffects({ scene, renderer, camera, getWorld, hooks = {} }) {
  const cards = createCards(scene, renderer), streaks = createStreaks(scene), marks = createMarks(scene), foam = createFoam(scene), bits = createBits(scene);
  // One light for all fires. It is always in the scene, dark: another number of lights would compile every material again (a stop of seconds).
  const light = new THREE.PointLight(0xff7a2a, 0, 0, 1.8); light.position.set(0, -500, 0); scene.add(light);
  const state = { fire: { left: false, right: false, nose: false, front: false, rear: false }, smoke: 0, burning: false, heat: 0 };
  const stats = { fireballs: 0, splashes: 0, sounds: [], bursts: 0 };
  const fires = [], later = [], jets = [], wreck = { on: false, parts: [], model: null }, seen = {}, W = { x: 0, z: 0, rain: 0, night: false };
  const lit = new THREE.Color(), v = V(), v2 = V(), q = new THREE.Quaternion(), qa = new THREE.Quaternion(), eu = new THREE.Euler();
  let mode = 'full', t = 0, ac = null, model = null, shake = 0, flashL = 0, flashC = 0, lights = null, lightsOf = null, prepared = null, gone = [], ditch = null, sooty = false, foamed = 0, flat = 0, flatT = 0.3, wet = 0, cut = null, engineOld = null, inside = false, warm = 0, warmG = null, swing = 0, side = 0, burst = [], skidT = 0, slide = 0, level = 0, fireKey = '';
  const k = () => (mode === 'full' ? 1 : 0.6), spec = () => AIRCRAFT[ac.type], jet = () => ac.type === 'a320', at = () => AT[ac.type];

  // ---------------------------------------------------------------- sound: the picture first, the noise after (distance / 340 m/s)
  function sound(name, x, z, o = {}) {
    const dist = Math.hypot(camera.position.x - x, camera.position.z - z, camera.position.y - (o.y || 0)), delay = dist / SOUND;
    stats.sounds.push({ name, dist, delay, t }); if (stats.sounds.length > 60) stats.sounds.shift(); hooks.audio?.event?.(name, { dist, delay, vol: o.vol ?? 1 }); return delay;
  }
  const after = (dt, fn) => later.push({ t: t + dt, fn });
  const bump = (a, x, z) => { const d = Math.hypot(camera.position.x - x, camera.position.z - z); after(d / SOUND, () => { shake = Math.max(shake, a * clamp(90 / (d + 25), 0, 1.4) * (mode === 'full' ? 1 : 0.35)); }); };

  // ---------------------------------------------------------------- small sources
  function puff(x, y, z, o = {}) { const g = groundHeight(x, z); return cards.add({ type: PUFF, x, y, z, gy: g - 0.1, soft: 0.8, f0: 2, f1: 23, wind: 0.8, drag: 0.8, vr: PM(0.3), ...o }); }
  const GREY = (g) => ({ r: g, g, b: g });
  /** A source that goes on (fire, scrape, brakes). It gives `rate` puffs each second, and more when it moves through the air: the way from the last place to this one is filled,
   *  with not more than 0.6 of a puff (`size`, metres) between two of them. So frame rate, speed and time rate make no gaps. `cap`: the most puffs in a second; a faster source gives longer puffs.
   *  fn(x, y, z, way, speed): `way` goes into the card. A source that was off for a frame starts again at its new place. */
  const flows = new Map();
  function flow(key, x, y, z, dt, rate, size, cap, fn) {
    while (flows.get(key)?.t === t) key += '+';   // two contact points with the same name
    let o = flows.get(key); if (!o) flows.set(key, o = { x, y, z, acc: Math.random(), t: -9 }); if (t - o.t > dt * 1.01 + 1e-6 || Math.hypot(x - o.x, y - o.y, z - o.z) > 30 + 400 * dt) { o.x = x; o.y = y; o.z = z; }
    const dx = x - o.x, dy = y - o.y, dz = z - o.z, ax = W.x * dt - dx, az = W.z * dt - dz, d = Math.hypot(ax, dy, az), sp = d / dt, gap = Math.max(size * 0.6, sp / cap), n = Math.max(rate * dt, d / gap), step = d / (n || 1), a0 = o.acc; o.acc += n;
    const len = step > size * 0.35 ? step * 3.2 : 0, back = len * 0.42 / (d || 1);   // a long puff lies behind its source, not in front of it
    for (let i = 1; i <= o.acc; i++) { const u = clamp((i - a0) / n); fn(o.x + dx * u + ax * back, o.y + dy * u - dy * back, o.z + dz * u + az * back, len ? { part: 1 - u, len, rot: R(6.28), ax: ax / d, ay: -dy / d, az: az / d } : { part: 1 - u }, sp); }
    o.acc %= 1; o.x = x; o.y = y; o.z = z; o.t = t;
  }
  function tyreSmoke(x, z, vx, vz, n, size, dark = 0.5, way) { for (let i = 0; i < n; i++) puff(x + PM(0.6), groundHeight(x, z) + 0.4 + R(0.4), z + PM(0.6), { type: Math.random() < 0.5 ? WISP : PUFF, f0: R(0, 6), f1: 24, fps: 0, vx: vx * R(0.1, 0.45) + PM(1), vz: vz * R(0.1, 0.45) + PM(1), vy: R(0.4, 1.6), up: 0.5, s0: size * 0.5, s1: size * R(2, 3.2), life: R(1.6, 3.4), a: 0.5, ...GREY(dark), fin: 0.05, fout: 0.75, wind: 1.1, ...way }); }
  function sparks(x, y, z, vx, vz, n, power = 1) { for (let i = 0; i < n; i++) { const f = R(0.35, 0.95); streaks.add(x + PM(0.35), y + 0.06, z + PM(0.35), vx * f + PM(2.2 + 2.4 * power), R(0.2, 1 + 4.4 * power * Math.random()), vz * f + PM(2.2 + 2.4 * power), R(0.25, 0.6 + 0.75 * power), R(0.02, 0.045)); } }
  function dust(x, z, vx, vz, n, size, wetG, way) { const g = groundHeight(x, z), pv = PAVED[surfAt(x, z)], c = pv ? [0.30, 0.295, 0.285] : wetG ? [0.15, 0.115, 0.08] : [0.30, 0.235, 0.155]; if (pv) n = Math.ceil(n / 2); for (let i = 0; i < n; i++) {
    if (!wetG || pv || i % 2 || Math.random() < 0.45) puff(x + PM(1), g + 0.4, z + PM(1), { vx: vx * R(0.05, 0.35) + PM(2.5), vz: vz * R(0.05, 0.35) + PM(2.5), vy: R(0.8, wetG ? 2 : 3.6), up: 0.25, s0: size * 0.6, s1: size * R(wetG ? 1.6 : 2.6, wetG ? 2.2 : 4.4), life: R(1.6, wetG ? 2.2 : 5.5), a: wetG ? 0.34 : 0.55, r: c[0], g: c[1], b: c[2], fin: 0.1, fout: 0.75, ...way });
    if (!pv && Math.random() < 0.7) for (let j = wetG ? -5 : 0; j < 3; j++) { const m = Math.random() < 0.55; streaks.add(x + PM(0.8), g + 0.2, z + PM(0.8), vx * R(0.2, 0.6) + PM(3), R(2, 6.5), vz * R(0.2, 0.6) + PM(3), 1.6, R(0.05, 0.16), 1, m ? 0.055 : 0.06, m ? 0.04 : 0.085, m ? 0.025 : 0.025); }
  } }
  /** White water behind the hull: torn patches that spread and go away in about a minute. */
  const wake = [], wakeAt = {}; let wakeI = 0, wakeN = 0;
  /** Foam on the water behind each part. It lies there at once (no gap to the hull); when all places are in use the oldest one moves. */
  function froth(key, x, z, r, a) {
    const w = wakeAt[key], gap = r * (ac.gs > 12 ? 1.05 : 0.5); if (w && Math.hypot(x - w[0], z - w[1]) < gap || a <= 0.04) return; wakeAt[key] = [x, z]; if (ac.gs > 12) r *= 1.3;
    const o = wake.length < 190 ? null : wake[wakeN++ % 190], n = { id: o ? o.id : -1, x: x + PM(r * 0.2), z: z + PM(r * 0.2), r: r * R(0.8, 1.4), q: R(0.7, 1.2), turn: R(6.28), a: a * R(0.6, 1.1), t }; if (o) wake[(wakeN - 1) % 190] = n; else wake.push(n); lay(n);
  }
  const lay = (w) => { const g = t - w.t, z = w.r * (1 + 0.9 * smooth(0, 40, g)); w.id = marks.patch(w.id, w.x, w.z, z, z * w.q, w.turn, [1.35, 1.95, 2.7], w.a * Math.exp(-g / 22), 0.12); };
  function wakeStep() { for (let i = Math.min(4, wake.length); i > 0; i--) { const w = wake[wakeI++ % wake.length]; if (t - w.t < 80) lay(w); } }
  function spray(x, z, vx, vz, n, size, way) { const g = groundHeight(x, z); for (let i = 0; i < n; i++) {
    const side = PM(1), l = Math.hypot(vx, vz) || 1, nx = -vz / l, nz = vx / l, out = side * R(3, 11);
    puff(x + nx * side * 1.2, g + 0.3, z + nz * side * 1.2, { type: Math.random() < 0.2 ? PUFF : WISP, f0: R(8, 30), f1: 60, vx: vx * R(0.25, 0.7) + nx * out, vz: vz * R(0.25, 0.7) + nz * out, vy: R(3, 9) * Math.sqrt(size / 4), grav: 6.5, drag: 0.35, s0: size * 0.45, s1: size * R(1.6, 2.6), life: R(1.2, 2.3), a: 0.8, r: 1.35, g: 1.4, b: 1.42, fin: 0.06, fout: 0.65, wind: 0.25, soft: 0.5, part: way?.part ?? 1 });
    for (let j = 0; j < 4; j++) streaks.add(x + nx * side, g + 0.3, z + nz * side, vx * R(0.2, 0.8) + nx * out * R(0.8, 1.8), R(3, 13) * Math.sqrt(size / 5), vz * R(0.2, 0.8) + nz * out * R(0.8, 1.8), 2.6, R(0.03, 0.09), 1, 0.8, 0.86, 0.9);
  } }

  /** Fine water from the tyres on a wet runway: a low veil that stays behind. */
  function mist(x, z, vx, vz, dt, n, size, key) {
    const g = groundHeight(x, z); flow(key, x, g, z, dt, n / dt, 2.6 * size, 26, (x, y, z, way) => puff(x + PM(0.6), g + 0.5, z + PM(0.6), { type: WISP, f0: R(4, 34), f1: 60, vx: vx * R(0.15, 0.4) + PM(1.5), vz: vz * R(0.15, 0.4) + PM(1.5), vy: R(0.6, 2.2), s0: 1.3 * size, s1: R(5.5, 8.5) * size, life: R(1.4, 2.4), a: 0.3, ...GREY(0.8), fin: 0.12, fout: 0.85, wind: 0.6, soft: 1.4, ...way }));
    for (let j = 0; j < 3; j++) if (Math.random() < n) streaks.add(x + PM(0.5), g + 0.15, z + PM(0.5), vx * R(0.3, 0.8) + PM(4), R(0.8, 4), vz * R(0.3, 0.8) + PM(4), 0.8, R(0.015, 0.04), 1, 0.5, 0.54, 0.57);
  }

  // ---------------------------------------------------------------- fire
  /** where: left | right | nose | front | rear | brakeL | engL | w0.. (a piece of the wreck). kind: pool | trail | brake | engine | nose. */
  function ignite(where, kind, o = {}) {
    let f = fires.find((x) => x.where === where); if (f) { if (kind === 'pool') { f.kind = 'pool'; f.max = Math.max(f.max, o.max ?? 1); } return f; }
    const P = at(), sc = jet() ? 1 : 0.36, r = o.r ?? { pool: P.pool, trail: P.pool * 0.62, engine: 1.7 * sc, brake: 0.78 * sc + 0.08, nose: 0.95 * sc + 0.1 }[kind];
    f = { where, kind, local: o.local || (o.pos ? null : (P[where] || P.left).clone()), pos: V(), r, heat: o.heat ?? (kind === 'pool' ? 0.35 : 0.4), max: o.max ?? 1, t: 0, foam: 0, foamT: 0, burn: 0, flames: [], part: o.part || null, patch: -1, out: false };
    if (o.pos) f.pos.copy(o.pos); const n = Math.round(clamp(kind === 'pool' || kind === 'trail' ? 4 + r * 1.35 : 3, 3, mode === 'full' ? 13 : 7));
    for (let i = 0; i < n; i++) { const a = i * 2.4 + R(0.6), d = Math.sqrt((i + 0.4) / n); f.flames.push({ c: null, dx: Math.cos(a) * d, dz: Math.sin(a) * d, w: R(0.62, 1.05) * (1 - 0.35 * d), h: R(1.05, 1.9) * (1.1 - 0.5 * d), ph: R(64), sp: R(22, 34) }); }
    fires.push(f); if (kind !== 'brake') hooks.audio?.loop && (level = level || 0.001); return f;
  }
  /** Many fires share the smoke cards: the large ones get more. */
  const share = (f) => { if (fires.length < 4) return 1; let n = 0; for (const x of fires) n += Math.sqrt(x.r); return Math.min(1, 4.4 * Math.sqrt(f.r) / n); };
  function fireStep(f, dt) {
    f.t += dt; const sliding = slide > 2.5 && !!f.local;
    if (f.part) f.pos.copy(f.part.group.position); else if (f.local) v.copy(f.local).applyQuaternion(model.quaternion).add(model.position), f.pos.copy(v);
    const high = f.pos.y - groundHeight(f.pos.x, f.pos.z) > 7, pool = (f.kind === 'pool' || f.kind === 'trail') && !high;   // high: it burns in the air (a wing came off)
    const gy = groundHeight(f.pos.x, f.pos.z); if (pool || f.kind === 'nose') f.pos.y = gy;
    // growth; foam brings it down by 90 % in about one minute (REALISM 1.5)
    if (f.foamT > 0) { f.foamT -= dt; f.heat *= Math.exp(-f.foam * dt); if (f.heat < 0.035) f.out = true; }
    else if (f.kind === 'brake') f.heat += ((f.t < 280 ? f.max : 0) - f.heat) * dt * 0.05;   // the tyres and the grease burn for some minutes
    else if (!f.out) f.heat += (f.max - f.heat) * (1 - Math.exp(-dt / (pool ? 16 : 7))) * (f.t > 540 ? -0.05 : 1);
    if (f.kind === 'brake' && f.t > 280 && f.heat < 0.06) f.out = true;
    if (f.out) f.heat = Math.max(0, f.heat - dt * 0.03);
    const h = f.heat, big = pool || f.kind === 'brake' ? 1 : 0.8, wl = Math.hypot(W.x, W.z), lean = Math.min(0.9, wl * 0.07), jl = f.kind === 'engine' || high ? clamp((Math.hypot(ac.gs, ac.vel[2]) - 20) / 50) : 0;
    // flames: cards that stay, two frames blended
    for (const c of f.flames) {
      const hh = f.r * c.h * (0.35 + 0.9 * h) * big, on = h > 0.03;
      if (!on) { if (c.c) { cards.free(c.c); c.c = null; } continue; }
      if (!c.c) { c.c = cards.add({ type: FLAME, hold: true, life: 1e9, ay: 1, f0: c.ph, fps: c.sp, em: 2.4 }); if (!c.c) continue; c.c.hold = true; }
      const p = c.c; p.age += dt; const spread = f.r * (0.45 + 0.55 * Math.min(1, h * 1.4)); let bx = c.dx * spread, bz = c.dz * spread;
      if (sliding && pool) { v2.set(-ac.vel[1], 0, ac.vel[0]).normalize(); const s = (c.dx * 0.5 + 0.5) * f.r * 1.8; bx = v2.x * s + c.dz * f.r * 0.35 * -v2.z; bz = v2.z * s + c.dz * f.r * 0.35 * v2.x; }
      p.x = f.pos.x + bx; p.z = f.pos.z + bz; p.y = (pool || f.kind === 'nose' ? groundHeight(p.x, p.z) - hh * 0.06 : f.pos.y + c.dz * f.r * 0.25 - hh * 0.12);
      p.size = f.r * c.w * (0.5 + 0.6 * h) * 1.7; p.aspect = Math.max(0.9, hh / p.size); p.gy = pool ? gy - 0.1 : -1e4; p.soft = 0.12 * hh; p.fade = clamp(h * 5); p.a = 0.96; p.em = 1.2 + 0.4 * h;
      p.ax = W.x / (wl || 1) * lean + (sliding ? -ac.vel[1] * 0.02 : 0); p.az = W.z / (wl || 1) * lean + (sliding ? ac.vel[0] * 0.02 : 0); p.ay = 1;
      if (jl > 0) { p.ax = lerp(p.ax, -ac.vel[1], jl); p.ay = lerp(1, ac.vs * 0.00508 * -1, jl); p.az = lerp(p.az, ac.vel[0], jl); }
    }
    // smoke: a jet-fuel fire makes thick black smoke; foam and brakes make it grey and white. A fast source in the air leaves a long thin plume in place of a column (j: 0 = column, 1 = plume)
    const sc = clamp(f.r / 6.6, 0.12, 1.6), white = f.foamT > 0 ? clamp((1 - h) * 1.1) : f.kind === 'brake' ? 0.5 : f.out && f.kind === 'engine' ? clamp(0.9 - h * 2.6) : 0, full = mode === 'full' ? 1 : 0.6, part = share(f), body = high || f.kind === 'engine';
    if (f.out && h <= 0 && f.foamT <= 0 && f.steam === undefined) f.steam = t;
    const alive = h > 0.02 || f.foamT > 0 ? 1 : f.out ? (body && jl > 0 ? 0.35 * Math.exp(-(t - (f.steam ?? t)) / 40) : 0.35) : 0, size = f.r * 1.2 * (0.6 + 0.55 * h);
    if (alive > 0.02) flow('fire' + f.where, f.pos.x, f.pos.y, f.pos.z, dt, (0.9 + 1.7 * Math.sqrt(h)) * (sc < 0.4 ? 1.6 : 1) * full * part * (body ? 1 : alive), size, Math.max(3, 30 * full * part), (x, y, z, way, sp) => {
      const j = body ? smooth(12, 45, sp) : 0, g = lerp(f.kind === 'nose' ? 0.16 : 0.028, 0.62, white * white), s0 = size * R(0.67, 1.33), tall = (f.out ? 0.35 : 0.45 + 0.75 * h) * Math.sqrt(sc), rate = Math.min(30 * full * part, sp / (size * 0.6)), hot = Math.sqrt(sc);
      const life = (sliding ? 16 : 26 + 78 * tall) * (sc < 0.4 ? 0.45 : wreck.on ? 0.62 : 1) * R(0.85, 1.15), long = Math.min(life, Math.max(lerp(9, 5.5, j), (sc < 0.4 ? 160 : 250) * part / Math.max(1, rate)));   // many puffs each second: they live shorter, so the number of cards has a limit
      cards.add({ type: PUFF, big: j < 0.5, x: x + PM(f.r * 0.45) * (1 - j * 0.8) + W.x * 0.15 * (1 - j), y: y + (f.r * (0.35 + 0.35 * h)) * (1 - j), z: z + PM(f.r * 0.45) * (1 - j * 0.8) + W.z * 0.15 * (1 - j),
        s0: lerp(s0, f.r * R(0.8, 1.05), j), s1: lerp(s0 + (12 + 78 * tall) * hot * R(0.8, 1.2) * Math.min(1, 0.3 + long / life), 58 * sc * R(0.85, 1.15), j), pow: 0.72,
        life: lerp(long, long * R(0.92, 1.08), j), a: (f.kind === 'nose' ? 0.42 : f.out && !body ? 0.45 : 0.62 + 0.36 * h) * (body ? alive * clamp(0.25 + h * 2.5) : 1), ...GREY(g), f0: R(3, 7), f1: lerp(R(15, 18), 23, j), vy: ((5 + 6 * h) * hot + 1.2) * (1 - j), up: lerp(1.3 * hot + 0.5, 0.6, j), drag: lerp(0.055, 0.6, j), wind: lerp(0.22, 1.5, j), vr: PM(0.09), fin: f.kind === 'brake' ? 0.03 : lerp(0.3, 0.01, Math.min(1, sp / 25)), fout: lerp(0.55, 0.85, j), gy: gy - 0.2, soft: 2.5 * sc, thin: 0.4 * j,
        vx: sliding ? ac.vel[1] * 0.25 : lerp(W.x * 0.2, ac.vel[1] * 0.12, j), vz: sliding ? -ac.vel[0] * 0.25 : lerp(W.z * 0.2, -ac.vel[0] * 0.12, j), ...way });
    });
    // not all of it rises: a thin part stays low, goes round the body and past the windows with the wind
    if ((pool || f.kind === 'nose') && !sliding && !wreck.on && h > 0.12) flow('low' + f.where, f.pos.x, gy, f.pos.z, dt, 2.6 * Math.sqrt(h) * part, 1.2 + f.r * 0.25, 5 * part, (x, y, z, way) => { const u = wl || 1, d = f.r * 0.6; puff(x + W.x / u * d + PM(f.r * 0.8), gy + R(1, 4.5) * Math.sqrt(sc) + 0.5, z + W.z / u * d + PM(f.r * 0.8), { type: PUFF, f0: R(4, 9), f1: R(18, 26), vx: W.x * 0.6, vz: W.z * 0.6, vy: 0.4, up: 0.35, wind: 0.8, drag: 0.4, s0: 1.2 + f.r * 0.25, s1: 3 + f.r * R(0.8, 1.3), life: R(9, 15), a: 0.34, ...GREY(f.foamT > 0 ? 0.4 : 0.05), fin: 0.12, fout: 0.75, soft: 1.5, ...way }); });
    // glowing drops now and then
    if (pool && h > 0.3 && Math.random() < dt * 9 * h) streaks.add(f.pos.x + PM(f.r * 0.6), gy + R(1, f.r), f.pos.z + PM(f.r * 0.6), W.x * 0.6 + PM(1.5), R(3, 8), W.z * 0.6 + PM(1.5), R(1, 2.2), 0.03);
    // while it slides the tank leaves a burning line on the ground
    if (sliding && pool) { flow('line' + f.where, f.pos.x, 0, f.pos.z, dt, 0, 3.8, 1e3, (x, y, z) => { const s = f.r * R(0.25, 0.95); cards.add({ type: FLAME, x: x + PM(1.8), y: groundHeight(x, z) - 0.25, z: z + PM(1.8), ax: W.x * 0.05, ay: 1, az: W.z * 0.05, s0: s, s1: s * 0.55, aspect: 1.5, life: R(3.5, 8), f0: R(64), fps: 28, em: 1.8, em1: 1.2, a: 0.95, fin: 0.15, fout: 0.5, soft: 0.6, gy }); }); marks.strip('burn' + f.where, f.pos.x, f.pos.z, f.r * 0.85, [0.02, 0.018, 0.016], 0.85); }
    // burnt ground
    if (pool && !sliding && f.t > 0.4) { f.burn = Math.min(1, f.burn + dt * 0.03 * (0.3 + h)); f.patch = marks.patch(f.patch, f.pos.x, f.pos.z, f.r * (0.9 + f.burn * 0.8), f.r * (0.8 + f.burn * 0.75), 0.4, [0.014, 0.013, 0.012], 0.55 + 0.4 * f.burn); }
  }

  // ---------------------------------------------------------------- fireball. Size and time of a hydrocarbon fireball: D = 5.8 m^(1/3) metres, T = 0.45 m^(1/3) s (m = fuel in kg that takes part)
  function fireball(x, y, z, kg, vx = 0, vz = 0) {
    stats.fireballs++; const c = Math.cbrt(kg), D = 5.8 * c * (mode === 'full' ? 1 : 0.62), T = Math.max(1.7, 0.62 * c), g = groundHeight(x, z), s = D * 1.28;
    const ball = (dx, dy, dz, k2, wait, l = 1) => cards.add({ type: BLAST, x: x + dx * D, y: y + dy * D, z: z + dz * D, vx: vx * 0.16 * k2, vz: vz * 0.16 * k2, vy: D * 0.2 / Math.sqrt(T), up: D * 0.045, drag: 0.35, s0: s * k2 * 0.3, s1: s * k2 * 1.15, pow: 0.2, life: T * 2.3 * l, f0: 0, f1: 24, fpow: 0.55, em: 0.62, em1: 3.1, a: 1, r: 0.05, g: 0.047, b: 0.043, fin: 0.015, fout: 0.3, wait, soft: D * 0.05, gy: g - 0.3, vr: PM(0.12), wind: 0.06, big: true });
    ball(0, 0.15, 0, 1, 0); const l = Math.hypot(vx, vz) || 1, fx = vx / l, fz = vz / l;
    ball(fx * 0.34, 0.16, fz * 0.34, 0.74, 0.1); ball(-fz * 0.32, 0.14, fx * 0.32, 0.62, 0.05, 0.9); ball(fz * 0.33, 0.12, -fx * 0.33, 0.66, 0.13, 0.95); ball(fx * 0.75, 0.13, fz * 0.75, 0.56, 0.24, 0.9); ball(PM(0.1), 0.42, PM(0.1), 0.76, 0.22); ball(fx * 1.12, 0.1, fz * 1.12, 0.42, 0.4, 0.85);
    cards.add({ type: GLOW, x, y: y + D * 0.25, z, s0: D * 2.6, s1: D * 3.4, life: 0.32, fin: 0.01, fout: 0.9, r: 1, g: 0.72, b: 0.42, em: 1.5, em1: 0.8, a: W.night ? 0.7 : 0.3, soft: 0.1, gy: -1e4 });
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283 + R(0.4), sp = D * R(0.28, 0.5); puff(x + Math.cos(a) * D * 0.15, g + D * 0.03, z + Math.sin(a) * D * 0.15, { vx: Math.cos(a) * sp + vx * 0.1, vz: Math.sin(a) * sp + vz * 0.1, vy: D * 0.02, drag: 1.1, up: 0.4, s0: D * 0.1, s1: D * R(0.35, 0.5), life: R(5, 9), a: 0.7, r: 0.15, g: 0.12, b: 0.09, fin: 0.12, fout: 0.7, wind: 0.35, wait: 0.05 }); }
    for (let i = 0; i < 15 * k(); i++) { const a = R(6.283), d = R(0.05, 0.4) * D; cards.add({ type: PUFF, big: true, x: x + Math.cos(a) * d + fx * D * 0.3, y: g + D * R(0.15, 0.6), z: z + Math.sin(a) * d + fz * D * 0.3, vy: D * R(0.09, 0.2), up: 1.8, drag: 0.08, s0: D * 0.32, s1: D * R(1.1, 1.7), pow: 0.6, life: R(40, 75), a: 0.93, ...GREY(0.03), f0: 2, f1: 18, fin: 1.6, fout: 0.5, wind: 0.14, wait: T * R(0.5, 1), vr: PM(0.08), gy: g - 0.3, soft: 3 }); }
    for (let i = 0; i < 170 * k(); i++) { const a = R(6.283), e = R(0.15, 1.2), sp = D * R(0.2, 0.62); streaks.add(x, y + 2, z, Math.cos(a) * Math.cos(e) * sp + vx * 0.25, Math.sin(e) * sp, Math.sin(a) * Math.cos(e) * sp + vz * 0.25, R(1, 3.4), R(0.05, 0.16)); }
    flashL = 1; light.position.set(x, g + D * 0.3, z); flashC = D;
    const d = Math.hypot(camera.position.x - x, camera.position.z - z); if (mode === 'full') hooks.flash?.((W.night ? 0.32 : 0.16) * clamp(1.5 * D / (d + 1) - 0.12)); bump(1.3, x, z);
    sound(d > 1400 ? 'boom-far' : 'boom-near', x, z); marks.patch(-1, x + fx * D * 0.2, z + fz * D * 0.2, D * 0.42, D * 0.3, Math.atan2(fz, fx), [0.03, 0.026, 0.021], 0.86);
    return D;
  }

  // ---------------------------------------------------------------- the aircraft breaks
  function shatter(e, energy) {
    if (wreck.on || !model) return; const lost = cut?.how; if (cut) { for (const n in cut.parts) scene.remove(cut.parts[n].group); cut = null; model.children[0].visible = true; }
    const type = ac.type, parts = breakUp(model, type), had = new Set(wreck.parts.map((b) => b.name)), vx = ac.vel[1], vz = -ac.vel[0], sp = Math.hypot(vx, vz), steep = clamp(-ac.vs * 0.00508 / (sp + 1)), J = jet();
    wreck.on = true; wreck.t0 = t; wreck.model = model; model.children[0].visible = false; soot.uAll.value = e.fire ? 0.95 : 0.25;
    for (const name of PARTS[type]) {
      const P = parts[name]; if (!P || had.has(name) && lost?.startsWith('wing')) continue; const wing = /wing/.test(name), eng = /engine/.test(name);
      if (name === 'nose' && energy > 0.75 && steep + energy > 1.1) continue;                                   // a steep fast impact leaves no nose
      const f = { nose: 0.34, mid: 0.27, tail: 0.17, wingL: 0.3, wingR: 0.3, engineL: 0.5, engineR: 0.44 }[name] * (0.35 + 0.9 * energy) * (1 - 0.6 * steep), s = name.endsWith('L') ? -1 : name.endsWith('R') ? 1 : 0;
      v.set(s * (wing ? 0.12 : 0.16) * Math.min(sp, 70) * energy, 0, 0).applyQuaternion(model.quaternion);
      const b = { ...P, vel: V(vx * f + v.x + PM(2), R(1, 4 + (eng ? 9 : 4) * energy), vz * f + v.z + PM(2)), spin: V(PM(eng ? 5 : 0.8), PM(eng ? 3 : 0.7), PM(eng ? 5 : 0.9)).multiplyScalar(energy * (J ? 1 : 1.7)), rest: false, turn: 0, trail: e.fire ? 3 : 0 };
      // the way it will lie: wings flat, body on its side or belly, a new heading
      eu.set(0, -ac.hdg * Math.PI / 180 + PM(name === 'tail' ? 0.5 : 0.9) * energy, 0, 'YXZ'); b.goal = new THREE.Quaternion().setFromEuler(eu); eu.set(wing ? PM(0.05) : name === 'tail' ? 0.09 : PM(0.05), 0, name === 'mid' ? PM(0.35) : name === 'nose' ? PM(1.2) : name === 'tail' ? PM(0.3) : wing ? s * 0.06 + (Math.random() < 0.3 ? Math.PI : 0) : PM(1.5), 'YXZ'); b.goal.multiply(q.setFromEuler(eu));
      scene.add(b.group); wreck.parts.push(b);
    }
    const n = Math.round(62 * k()), cols = ['#d9dcde', '#c8ccd0', '#2b2d30', '#8f9498', '#0b2f6e', '#3a3c3e', '#6f6a55'];
    for (let i = 0; i < n; i++) { const a = R(6.283), sp2 = R(4, 26) * (0.4 + energy) * (J ? 1 : 0.6), up = R(3, 20) * (0.4 + energy); bits.add(ac.x + PM(J ? 5 : 1.2), ac.y + R(0, 2), ac.z + PM(J ? 5 : 1.2), vx * R(0.1, 0.75) + Math.cos(a) * sp2, up, vz * R(0.1, 0.75) + Math.sin(a) * sp2, (J ? R(0.35, 1.5) : R(0.15, 0.6)), cols[Math.floor(R(cols.length))], e.fire && i < 14 ? R(1.5, 3) : 0); }
  }
  function partsStep(dt) {
    for (const b of wreck.parts) {
      if (b.rest) continue; const G = b.group, w = b.spin.length();
      b.vel.y -= 9.8 * dt; G.position.addScaledVector(b.vel, dt); if (w > 1e-3) G.quaternion.premultiply(qa.setFromAxisAngle(v.copy(b.spin).divideScalar(w), w * dt)).normalize();
      let low = 1e9, lx = 0, lz = 0; for (const h of b.hull) { v.copy(h).applyQuaternion(G.quaternion).add(G.position); const y = v.y - groundHeight(v.x, v.z); if (y < low) { low = y; lx = v.x; lz = v.z; } }
      if (low < 0) {
        const wat = surfAt(lx, lz) === 'water', sp = Math.hypot(b.vel.x, b.vel.z); G.position.y -= low; if (b.vel.y < -4 && !b.turn) { if (wat) spray(lx, lz, b.vel.x * 0.4, b.vel.z * 0.4, 4, jet() ? 5 : 2); else dust(lx, lz, b.vel.x, b.vel.z, 3, jet() ? 3 : 1.4, W.rain > 0.1); } if (b.vel.y < 0) b.vel.y *= -0.18;
        const f = Math.exp(-dt * (wat ? 2.4 : 0.85)); b.vel.x *= f; b.vel.z *= f; b.spin.multiplyScalar(Math.exp(-dt * 2.2)); b.turn = Math.min(1, b.turn + dt * 0.7);
        G.quaternion.slerp(b.goal, 1 - Math.exp(-dt * 2.6 * b.turn));
        if (!wat && sp > 3) { marks.strip('w' + b.name, G.position.x, G.position.z, jet() ? 1.8 : 0.6, PAVED[surfAt(lx, lz)] ? [0.05, 0.05, 0.05] : [0.05, 0.037, 0.024], 0.8); if (PAVED[surfAt(lx, lz)]) sparks(lx, groundHeight(lx, lz), lz, b.vel.x, b.vel.z, Math.ceil(dt * 90), 0.7); else flow('drag' + b.name, G.position.x, 0, G.position.z, dt, 14, jet() ? 2.4 : 1, 16, (x, y, z, way) => dust(x, z, b.vel.x, b.vel.z, 1, jet() ? 2.4 : 1, W.rain > 0.1, way)); }
        if (wat) { if (sp > 4) flow('drag' + b.name, G.position.x, 0, G.position.z, dt, 10, 6, 14, (x, y, z, way) => spray(x, z, b.vel.x, b.vel.z, 1, 3, way)); b.sink = (b.sink || 0) + dt * 0.1; G.position.y -= Math.min(b.sink, 1.4); }
        else if (sp < 0.35 && b.turn >= 1 && G.quaternion.angleTo(b.goal) < 0.02) { b.rest = true; G.position.y -= jet() ? 0.12 : 0.05; }
      }
      if (b.trail > 0) { b.trail -= dt; const s0 = jet() ? 3 : 1; flow('part' + b.name, G.position.x, G.position.y, G.position.z, dt, 13, s0, 16, (x, y, z, way) => puff(x, y, z, { s0, s1: jet() ? 12 : 4, life: R(3, 6), ...GREY(0.035), a: 0.8, vx: b.vel.x * 0.2, vz: b.vel.z * 0.2, up: 2, ...way })); }
    }
  }
  /** The gear leg that broke stays behind: hidden on the aircraft, one wheel set rolls away. */
  function dropGear(parts) {
    if (!jet() || !model || wreck.on) return; for (const p of parts || []) { const re = GEAR[p]; if (!re || gone.some((g) => g.p === p)) continue; const L = []; model.children[0].traverse((o) => { if (re.test(o.name)) L.push(o); }); if (!L.length) continue; gone.push({ p, L });
      const wh = L.find((o) => /Wheels/.test(o.name)), m = wh?.children.find((c) => c.isMesh); if (!m) continue;
      model.updateMatrixWorld(true); const c = V().copy(m.geometry.boundingSphere.center), M = m.matrixWorld.clone(), g = new THREE.Group(), me = new THREE.Mesh(m.geometry, m.material); me.position.copy(c).negate(); me.castShadow = true; g.add(me); M.decompose(g.position, g.quaternion, v2); g.position.copy(c).applyMatrix4(M); scene.add(g);
      const hull = DIRS.map((d) => d.clone().multiplyScalar(0.56)); wreck.parts.push({ name: p, group: g, hull, pivot: c, vel: V(ac.vel[1] * 0.62 + PM(4), R(2, 5), -ac.vel[0] * 0.62 + PM(4)), spin: V(PM(3), PM(1), PM(6)), goal: g.quaternion.clone(), rest: false, turn: 0, trail: 0 }); }
  }

  // ---------------------------------------------------------------- water
  function splash(e) {
    stats.splashes++; const sc = (jet() ? 1 : 0.4) * (0.55 + 0.7 * e.severity), vx = ac.vel[1], vz = -ac.vel[0], g = groundHeight(ac.x, ac.z), hd = ac.hdg * Math.PI / 180, fx = Math.sin(hd), fz = -Math.cos(hd);
    for (let i = 0; i < 46 * k(); i++) { const s = i % 2 ? 1 : -1, a = R(-0.9, 0.5) * 12 * sc, out = s * R(7, 21) * sc; puff(ac.x + fx * a - fz * s * 1.8 * sc, g + 0.3, ac.z + fz * a + fx * s * 1.8 * sc, { type: i % 5 ? WISP : PUFF, f0: R(6, 24), f1: 60, vx: vx * R(0.25, 0.7) - fz * out, vz: vz * R(0.25, 0.7) + fx * out, vy: R(5, 15) * Math.sqrt(sc), grav: 7.5, drag: 0.3, s0: 3.2 * sc, s1: R(9, 17) * sc, life: R(1.7, 3.6), a: 0.92, r: 1.35, g: 1.4, b: 1.42, wait: R(0.35) * (i / 46), fin: 0.08, fout: 0.6, wind: 0.2, soft: 0.6 }); }
    for (let i = 0; i < 420 * k(); i++) { const s = PM(1), a = R(6.28); streaks.add(ac.x + PM(6 * sc), g + 0.3, ac.z + PM(6 * sc), vx * R(0.2, 0.8) + Math.cos(a) * 9 * sc - fz * s * 12, R(4, 19) * Math.sqrt(sc), vz * R(0.2, 0.8) + Math.sin(a) * 9 * sc + fx * s * 12, 3.4, R(0.04, 0.12), 1, 0.8, 0.86, 0.9); }
    sound('splash', ac.x, ac.z, { vol: 0.6 + 0.4 * e.severity }); bump(0.7 * e.severity + 0.2, ac.x, ac.z); if (!ditch) ditch = { t: 0, hard: e.severity > 0.6, still: 0, x: 0, roll: PM(0.02) };
  }
  /** Before the camera is placed: a ditched aircraft floats nose high, moves with the swell and settles slowly. The physics gives only the place. */
  function pose(m, a, dt) {
    if (m && !wreck.on) flatTyres(m, a, dt);
    if (wreck.on && m) { const b = wreck.parts.find((x) => x.name === 'mid'); if (b) m.position.lerp(v.copy(b.group.position), smooth(0, 4, t - wreck.t0)); return; }   // the camera looks at the largest piece
    if (!ditch || !m) return; const slow = clamp(1 - a.gs / 12); ditch.t += dt * slow; const J = a.type === 'a320', n = ditch.t;
    if (hooks.ownFloat) return;                                       // the physics sinks the aircraft itself
    const sink = (J ? 1.15 : 0.42) * smooth(0, 25, n) + Math.min(J ? 1.6 : 1.1, n * (ditch.hard ? 0.008 : 0.0035)), up = (J ? 3.4 : -4) * smooth(2, 45, n) + (ditch.hard ? 2.2 * smooth(20, 140, n) : 0);
    m.position.y += slow * (Math.sin(n * 0.9) * 0.10 + Math.sin(n * 0.53 + 1) * 0.07) - sink;
    eu.set((up + Math.sin(n * 0.7) * 0.35 * slow) * Math.PI / 180, 0, (ditch.roll * 57 + Math.sin(n * 0.61 + 2) * 0.7) * slow * Math.PI / 180, 'YXZ'); m.quaternion.multiply(q.setFromEuler(eu));
  }

  /** Main tyres without air: the aircraft stands on the rims, a little nose up. The flat part of the tyre is in the ground, so the wheel needs no other shape. */
  function flatTyres(m, a, dt) {
    if (a.damage?.tyre) flat = Math.min(1, flat + dt / flatT); if (!flat || !a.onGround || a.ditched || a._body) return; const G = (a.spec || spec()).gear, n = G.nose[0], l = n - G.left[0], drop = (a.type === 'a320' ? 0.19 : 0.06) * flat;
    m.position.y -= drop * n / l; m.quaternion.multiply(q.setFromAxisAngle(v.set(1, 0, 0), drop / l)); m.updateMatrixWorld();
  }
  /** Smoke of a fire inside the cabin comes out where there is a hole: first the outflow valve under the tail, then the upper half of the open doors. */
  function cabinSmoke(dt, s) {
    const c = s?.cabin, k0 = clamp((c?.smoke || 0) * 1.4); if (!jet() || k0 < 0.08 || !ac.onGround || !model) return; const open = c.evac?.ordered ? s.t - c.evac.t - 10 : -1, k = k0 * (open > 0 ? Math.exp(-open / 150) : 1), hd = ac.hdg * Math.PI / 180, rx = Math.cos(hd), rz = Math.sin(hd);
    const out = (x, y, z, side, rate, a, s1) => { v.set(x, y, z).applyMatrix4(model.matrixWorld); flow('cabin' + x + z, v.x, v.y, v.z, dt, rate, 0.9, Math.max(8, rate), (x, y, z, way) => puff(x + PM(0.2), y + PM(0.15), z + PM(0.3), { type: PUFF, f0: R(4, 9), f1: R(18, 26), vx: rx * side * R(0.5, 1.1), vz: rz * side * R(0.5, 1.1), vy: 0.35, up: 0.9, drag: 0.5, wind: 0.5, s0: 0.75, s1: s1 * R(0.8, 1.2), pow: 0.7, life: R(5, 8), a: a * k, ...GREY(0.42), fin: 0.03, fout: 0.8, soft: 0.5, ...way })); };
    if (open < 0) return out(0.9, -1.75, 9.3, 1, 2.5, 0.22, 2.2);
    for (const [x, z] of [[-1, -11.55], [1, -11.55], [-1, 13.09], [1, 13.09]]) if (!state.fire[x < 0 ? 'left' : 'right']) out(x * 1.95, 1.75, z, x, 6 * clamp(open / 3), 0.36, 3.6);   // no door opens on the side of a fuel fire
  }

  // ---------------------------------------------------------------- events
  const wheel = (i) => { const p = spec().gear[['nose', 'left', 'right'][i]]; return v.set(...bodyToThree(p)).applyQuaternion(q.setFromEuler(eu.set(ac.pitch * Math.PI / 180, -ac.hdg * Math.PI / 180, -ac.roll * Math.PI / 180, 'YXZ'))).add(v2.set(ac.x, ac.y, ac.z)); };
  const partPos = (p) => { const S = spec(), key = PARTPOS[p] || 'belly', c = S.contact.find((x) => x.name === key) || S.contact.find((x) => x.name === 'belly'), b = GEAR[p] ? S.gear[{ noseGear: 'nose', leftGear: 'left', rightGear: 'right' }[p]] : c.p; return v.set(...bodyToThree(b)).applyQuaternion(q.setFromEuler(eu.set(ac.pitch * Math.PI / 180, -ac.hdg * Math.PI / 180, -ac.roll * Math.PI / 180, 'YXZ'))).add(v2.set(ac.x, ac.y, ac.z)); };
  const lights3 = (fire) => {
    if (!fire) return; const wh = { left: ['left'], right: ['right'], nose: ['nose'], both: ['left', 'right'], all: ['left', 'right', 'front'] }[fire.where] || ['left'];
    for (const w of wh) {
      if (fire.kind === 'brake') ignite(w === 'right' ? 'brakeR' : 'brakeL', 'brake', { max: 0.6 }); else if (fire.kind === 'engine') ignite(w === 'right' ? 'engR' : 'engL', 'engine');
      else if (w === 'nose') ignite('nose', 'nose', { max: 0.7 }); else ignite(w, fire.kind === 'trail' ? 'trail' : 'pool', { heat: fire.kind === 'fireball' ? 0.8 : 0.35 });
    }
  };
  function impact(e) {
    if (seen[e.kind] !== undefined && t - seen[e.kind] < 1.2) return; seen[e.kind] = t;
    const sev = clamp(e.severity ?? 0.5), x = e.pos?.x ?? ac.x, z = e.pos?.z ?? ac.z, vx = ac.vel[1], vz = -ac.vel[0], paved = PAVED[e.surface], J = jet(), sc = J ? 1 : 0.45, ends = e.survivable === false;
    const each = (fn) => (e.parts?.length ? e.parts : ['fuselage']).forEach((p) => { const w = partPos(p); fn(w.x, w.z, p); });
    const scrape = (n, power, secs) => { if (paved) each((a, b, p) => burst.push({ p, n, power, t: secs })); };
    switch (e.kind) {
      case 'hard-landing': for (const i of [1, 2]) { const w = wheel(i); tyreSmoke(w.x, w.z, vx, vz, J ? 7 : 3, 1.5 * sc + 0.3, 0.55); } if (sev > 0.5) sound('metal-crash', x, z, { vol: 0.25 * sev }); bump(0.35 * sev + 0.1, x, z); break;
      case 'tail-strike': scrape(130, 0.9, 0.9 + sev); each((a, b) => tyreSmoke(a, b, vx, vz, 3, 1.2 * sc, 0.6)); sound('scrape-hit', x, z, { vol: 0.5 + 0.4 * sev }); bump(0.2, x, z); break;
      case 'wing-strike': case 'pod-strike': scrape(120, 0.8, 0.7 + sev); if (!paved) each((a, b) => dust(a, b, vx, vz, 4, 2 * sc, W.rain > 0.1)); sound('metal-crash', x, z, { vol: 0.3 + 0.5 * sev }); bump(0.3 * sev + 0.1, x, z); if (sev > 0.5) for (let i = 0; i < 6; i++) each((a, b) => bits.add(a, 1, b, vx * R(0.4, 0.8) + PM(4), R(2, 6), vz * R(0.4, 0.8) + PM(4), 0.4 * sc, '#cfd3d6')); break;
      case 'nose-gear': case 'belly': scrape(170, 1, 0.5); if (!paved) each((a, b) => dust(a, b, vx, vz, 5, 2.6 * sc, W.rain > 0.1)); sound('scrape-hit', x, z, { vol: 0.7 }); bump(0.35 * sev + 0.1, x, z); break;
      case 'gear-collapse': dropGear(e.parts); scrape(220, 1.1, 0.6); each((a, b) => dust(a, b, vx, vz, paved ? 2 : 7, 3 * sc, W.rain > 0.1)); for (let i = 0; i < 16; i++) bits.add(x + PM(2), 1.2, z + PM(2), vx * R(0.3, 0.8) + PM(5), R(2, 8), vz * R(0.3, 0.8) + PM(5), R(0.2, 0.7) * sc, i % 3 ? '#777c80' : '#2a2b2d'); sound('metal-crash', x, z, { vol: 0.6 + 0.4 * sev }); bump(0.7 * sev + 0.2, x, z); break;
      case 'tyre-burst': each((a, b) => { tyreSmoke(a, b, vx, vz, 9, 1.5 * sc + 0.4, 0.16); for (let i = 0; i < 9; i++) bits.add(a, 0.5, b, vx * R(0.2, 0.7) + PM(6), R(2, 8), vz * R(0.2, 0.7) + PM(6), R(0.12, 0.42) * (J ? 1 : 0.6), '#121212'); }); sound('tyre-burst', x, z); bump(0.18, x, z); stats.bursts++; break;
      case 'overrun': case 'veer-off': for (const i of [1, 2]) { const w = wheel(i); dust(w.x, w.z, vx, vz, 4, 2.2 * sc, W.rain > 0.1); } bump(0.2 * sev + 0.05, x, z); break;
      case 'taxi-contact': scrape(50, 0.5, 0.25); for (let i = 0; i < 5; i++) each((a, b) => bits.add(a, J ? 4.4 : 2, b, PM(2.5), R(0, 2), PM(2.5), 0.35 * sc, '#d9dcde')); sound('metal-crash', x, z, { vol: 0.3 }); bump(0.12, x, z); break;
      case 'ditching': splash(e); if (e.severity > 0.6 && !ends) after(0.4, () => tear('sea')); break;
      case 'collision': sound('metal-crash', x, z); for (let i = 0; i < 24; i++) bits.add(x + PM(2), ac.y + R(0, 2), z + PM(2), vx * R(0.1, 0.7) + PM(9), R(2, 12), vz * R(0.1, 0.7) + PM(9), R(0.2, 1) * sc, i % 3 ? '#d5d8da' : '#33363a'); dust(x, z, vx, vz, 8, 4 * sc, W.rain > 0.1); bump(0.8, x, z); if (paved) sparks(x, groundHeight(x, z) + 1, z, vx, vz, 160, 1.2); break;
      case 'high-energy': if (!ends) { scrape(260, 1.2, 0.8); for (let i = 0; i < 26; i++) bits.add(x + PM(4), 1.5, z + PM(4), vx * R(0.2, 0.8) + PM(7), R(2, 10), vz * R(0.2, 0.8) + PM(7), R(0.2, 1) * sc, i % 3 ? '#d5d8da' : '#33363a'); each((a, b) => dust(a, b, vx, vz, paved ? 2 : 6, 3.4 * sc, W.rain > 0.1)); sound('metal-crash', x, z); bump(1, x, z); if (J) after(0.15, () => tear('land')); } break;
    }
    if (ends) destroy(e, x, z, vx, vz, sev);
    else { if (e.fire?.kind === 'fireball') fireball(x, ac.y, z, Math.min(ac.fuelKg, 9000) * 0.12, vx, vz); lights3(e.fire?.kind === 'fireball' ? { ...e.fire, kind: 'trail' } : e.fire); }
  }
  /** Nobody can live through this one: the aircraft comes apart. Fuel decides if there is a fireball; water gives a splash. */
  function destroy(e, x, z, vx, vz, sev) {
    const water = e.surface === 'water', sp = Math.hypot(vx, vz, ac.vel[2]);
    if (water && e.kind !== 'ditching') splash({ ...e, severity: 1 }); shatter(e, clamp(0.35 + sev * 0.4 + sp / 260)); sound('metal-crash', x, z); bump(1, x, z);
    if (!water) { for (let i = 0; i < 16; i++) dust(x + PM(8), z + PM(8), vx, vz, 1, jet() ? 7 : 3, W.rain > 0.1); marks.patch(-1, x, z, jet() ? 11 : 3.4, jet() ? 7 : 2.2, Math.atan2(vz, vx), [0.045, 0.034, 0.024], 0.95); }
    if (!e.fire) return;
    if (e.fire.kind === 'fireball') { const D = fireball(x, ac.y, z, Math.max(20, Math.min(ac.fuelKg, 9000) * (water ? 0.12 : 0.42)), vx, vz); if (water) { ignite('w9', 'pool', { pos: V(x, groundHeight(x, z), z), r: D * 0.09, max: 0.7, heat: 0.7 }); return; } }
    after(0.2, () => { const J = jet(); for (const b of wreck.parts) { const r = { mid: 1, wingL: 0.85, wingR: 0.9, engineL: 0.35, tail: 0.3 }[b.name]; if (r) ignite('w' + b.name, 'pool', { pos: b.group.position, part: b, r: (J ? 7.5 : 2.4) * r, heat: 0.55, max: r > 0.5 ? 1 : 0.6 }); } state.fire.left = state.fire.right = true; });
    // the fuel lies between the pieces: one wide fire
    if (e.fire.kind === 'fireball') after(3.5, () => { const m = wreck.parts.find((b) => b.name === 'mid'); if (!m) return; const p = m.group.position, r0 = jet() ? 11 : 3; for (const [n, k2, r2] of [['wa', 0.86, 1], ['wb', 0.6, 0.75]]) ignite(n, 'pool', { pos: V(lerp(x, p.x, k2) + PM(r0 * 0.4), 0, lerp(z, p.z, k2) + PM(r0 * 0.4)), r: r0 * r2, heat: 0.4 }); });
  }
  /** The body breaks but stays together. how: 'sea' (hard ditching: the tail hangs in the water), 'land' (three pieces, still in line), 'wingL' | 'wingR' (that wing comes off in the air and falls). */
  function tear(how) {
    if (cut || wreck.on || !model) return; const parts = breakUp(model, ac.type); cut = { how, parts, t: 0 };
    for (const n in parts) scene.add(parts[n].group);
    const P = parts[how]; if (!P) return; delete parts[how]; const eng = parts['engine' + how.slice(-1)], s = how === 'wingL' ? -1 : 1;
    v.set(s * 9, 6, 3).applyQuaternion(model.quaternion); wreck.parts.push({ ...P, vel: V(ac.vel[1] * 0.8 + v.x, -ac.vel[2] + v.y, -ac.vel[0] * 0.8 + v.z), spin: V(PM(1.5), PM(1), -s * 2.4), goal: model.quaternion.clone(), rest: false, turn: 0, trail: 4 });
    if (eng) { delete parts['engine' + how.slice(-1)]; wreck.parts.push({ ...eng, vel: V(ac.vel[1] * 0.9 + v.x * 0.5, -ac.vel[2] + 1, -ac.vel[0] * 0.9 + v.z * 0.5), spin: V(PM(2), PM(1), PM(2)), goal: model.quaternion.clone(), rest: false, turn: 0, trail: 6 }); }
    for (let i = 0; i < 22; i++) bits.add(P.group.position.x + PM(3), P.group.position.y + PM(1), P.group.position.z + PM(3), ac.vel[1] * R(0.5, 0.9) + PM(9), -ac.vel[2] + PM(7), -ac.vel[0] * R(0.5, 0.9) + PM(9), R(0.3, 1.2) * (jet() ? 1 : 0.5), '#cfd3d6'); sound('metal-crash', ac.x, ac.z, { y: ac.y });
  }
  /** Today's plain "crash" event has only a reason. This makes an impact of it, so that the picture fits what happened. */
  function fromCrash(a, reason = '') {
    const g = Math.hypot(...a.vel), kt = g / KT, fpm = -a.vs, surf = surfAt(a.x, a.z), J = a.type === 'a320', fuel = a.fuelKg > (J ? 300 : 10), wat = surf === 'water';
    const base = { type: 'impact', speedKt: kt, vsFpm: fpm, g: 0, pos: { x: a.x, y: a.y, z: a.z }, hdg: a.hdg, surface: surf, parts: ['fuselage'], tankOpen: null, fire: null, survivable: false, sliding: false };
    const hitting = /Collision with (a building|a parked|another|\w)/i.test(reason), hot = fuel && kt > (J ? 90 : 62), ball = { where: 'all', kind: 'fireball' }, pool = { where: 'both', kind: 'pool' };
    if (wat) return { ...base, kind: kt > 170 || fpm > 3500 ? 'high-energy' : 'ditching', severity: clamp(kt / 200, 0.65, 1), fire: null };
    if (hitting) return kt < 30 ? { ...base, kind: 'taxi-contact', severity: 0.3, survivable: true, parts: ['rightWing'] } : { ...base, kind: 'collision', severity: clamp(kt / 140, 0.4, 1), surface: PAVED[surf] ? surf : 'building', tankOpen: 'both', fire: hot ? ball : fuel ? pool : null, survivable: kt < 60 };
    if (/landing gear collapsed|hit the ground hard/.test(reason) && fpm < (J ? 2600 : 1500)) return { ...base, kind: 'gear-collapse', severity: clamp(fpm / 2400, 0.4, 0.9), survivable: true, parts: ['leftGear', 'rightGear'], tankOpen: fpm > 1500 && J ? 'left' : null, fire: fuel && fpm > 1500 && J ? { where: 'left', kind: 'pool' } : null };
    if (/wingtip/.test(reason)) return { ...base, kind: 'wing-strike', severity: 0.9, parts: ['leftWing'], fire: hot && J ? ball : fuel && !J && kt > 50 ? { where: 'left', kind: 'pool' } : null };
    return { ...base, kind: 'high-energy', severity: clamp(kt / 220, 0.3, 1), tankOpen: 'both', fire: hot || (fuel && fpm > 3000) ? ball : fuel && J ? pool : null };
  }

  function onEvent(e, a) {
    ac = a; model ??= null;
    if (e.type === 'impact') return impact(e);
    if (e.type === 'crash' && a.contact) { const g = a._wingGone; if (g) tear(g < 0 ? 'wingL' : 'wingR'); return; }   // the new physics tells of each impact itself; a fire comes from ac.wreck
    if (e.type === 'tyresFlat') { flatT = 16; return sound('tyre-hiss', a.x, a.z); }
    if (a.contact && (e.type === 'damage' || e.type === 'ditched')) return;
    if (e.type === 'crash') { if (seen.any === undefined || t - seen.any > 1.5 || !wreck.on && !Object.keys(seen).some((n) => n !== 'any' && t - seen[n] < 1.5)) impact(fromCrash(a, a.crashReason || e.reason)); return; }
    const as = (kind, o = {}) => impact({ type: 'impact', kind, severity: 0.4, pos: { x: a.x, y: a.y, z: a.z }, surface: surfAt(a.x, a.z), parts: [], survivable: true, fire: null, ...o });
    if (e.type === 'touchdown' && !e.belly) { const w = wheel(1), n = clamp(Math.abs(e.fpm) / 260, 0.35, 1.5); if (PAVED[surfAt(w.x, w.z)]) for (const i of [1, 2]) { const p = wheel(i); tyreSmoke(p.x, p.z, a.vel[1], -a.vel[0], Math.round((jet() ? 4 : 1.4) * n), jet() ? 1.1 : 0.45, 0.6); } skidT = 0.35 + 0.3 * n; }
    if (e.type === 'damage') { if (e.what === 'tailstrike') as('tail-strike', { parts: ['tail'] }); else if (e.what === 'hard') as('hard-landing'); else if (e.what === 'gear') as('gear-collapse', { parts: ['leftGear'], severity: 0.6 }); else if (e.what === 'scrape') as('belly', { parts: ['fuselage'] }); }
    if (e.type === 'ditched') { const s = clamp((Math.abs(e.fpm) - 150) / 600, 0.15, 1); as('ditching', { severity: s, surface: 'water' }); }
  }

  // ---------------------------------------------------------------- contact points: from the new physics (ac.contact), or worked out from the old one
  const own = { points: [], slideKt: 0, stopped: false }, ownP = Array.from({ length: 10 }, () => ({ part: '', x: 0, y: 0, z: 0, load: 0, surface: '' }));
  const NAME = { nose: 'fuselage', tail: 'tail', belly: 'fuselage', engineL: 'leftEngine', engineR: 'rightEngine', wingtipL: 'leftWing', wingtipR: 'rightWing' };
  function contacts() {
    if (ac.contact) return ac.contact; own.points.length = 0; own.slideKt = ac.gs / KT; own.stopped = ac.gs < 0.3; if (ac.crashed) return own;
    for (const c of spec().contact) { if (!ac._contactWas?.[c.name]) continue; const p = ownP[own.points.length]; v.set(...bodyToThree(c.p)).applyQuaternion(model.quaternion).add(model.position); p.part = NAME[c.name]; p.x = v.x; p.y = v.y; p.z = v.z; p.load = c.tip ? 0.35 : 0.7; p.surface = surfAt(v.x, v.z); own.points.push(p); }
    return own;
  }
  function groundWork(dt) {
    const C = contacts(), sp = ac.gs, vx = ac.vel[1], vz = -ac.vel[0], pw = clamp(sp / 32), J = jet(), wetG = W.rain > 0.1; let scrape = 0, soft = 0; slide = 0;
    for (const p of C.points) {
      const gear = !!GEAR[p.part], up = gear && !gone.some((g) => g.p === p.part) && !/collapse|nose-gear/.test(ac.wreck?.kind || ''); if (up || sp < 0.7) continue; slide = sp;
      const L = p.load ?? 0.6, g = groundHeight(p.x, p.z);
      if (p.surface === 'water') { soft = Math.max(soft, pw); flow('spray' + p.part, p.x, g, p.z, dt, 34 * pw, 9, 40, (x, y, z, way) => spray(x, z, vx, vz, 1, (J ? 5 : 2) * (0.4 + pw), way)); froth(p.part, p.x, p.z, (J ? 4.2 : 1.5) * (0.6 + 0.4 * pw), 0.55 * clamp(0.3 + pw * 1.4)); continue; }
      if (PAVED[p.surface]) {
        scrape = Math.max(scrape, L * pw); const n = dt * 620 * L * pw * pw * k(); sparks(p.x, g, p.z, vx, vz, Math.floor(n + Math.random()), 0.45 + 0.7 * L); flow('scrape' + p.part, p.x, g, p.z, dt, 20 * L * pw, J ? 1.5 : 0.7, 20, (x, y, z, way) => tyreSmoke(x, z, vx, vz, 1, J ? 1.5 : 0.7, 0.42, way));
        if (Math.random() < dt * 40 * L * pw) cards.add({ type: GLOW, x: p.x, y: g + 0.25, z: p.z, s0: J ? 4.5 : 1.8, s1: J ? 3 : 1.2, life: 0.09, fin: 0.01, fout: 0.6, r: 1, g: 0.62, b: 0.25, em: 2.2 * L, em1: 1.5 * L, a: W.night ? 0.8 : 0.45, soft: 0.1, gy: g - 0.5, vx: vx * 0.9, vz: vz * 0.9 });
        marks.strip(p.part, p.x, p.z, /Wing/.test(p.part) ? 0.25 : /Engine/.test(p.part) ? 0.8 : J ? 1.5 : 0.5, [0.055, 0.053, 0.05], 0.5 + 0.35 * L);
      } else { soft = Math.max(soft, L * pw); { const s = (J ? 2.6 : 1.1) * (0.5 + pw); flow('dust' + p.part, p.x, g, p.z, dt, 22 * pw, s, 24, (x, y, z, way) => dust(x, z, vx, vz, 1, s, wetG, way)); } marks.strip(p.part, p.x, p.z, J ? 1.9 : 0.6, [0.05, 0.037, 0.022], 0.9); }
    }
    // wheels: ruts in the grass, rubber at the touch
    for (let i = 0; i < 3; i++) {
      if (!ac.gearWow[i] || gone.some((g) => g.p === ['noseGear', 'leftGear', 'rightGear'][i])) { marks.lift('g' + i); marks.lift('g' + i + 'b'); continue; } if (sp < 1) continue;
      const w = wheel(i), s = surfAt(w.x, w.z), x = w.x, z = w.z, br = ac.ctl.brake > 0.85 && sp > 6 && i > 0;
      if (s === 'grass') { marks.strip('g' + i, x, z, J ? (i ? 1.25 : 0.7) : 0.22, [0.055, 0.04, 0.024], J ? 0.92 : 0.7); const d = (J ? 1.8 : 0.6) * (0.5 + pw); if (sp > 5) flow('rut' + i, x, 0, z, dt, (J ? 13 : 4) * clamp(sp / 25), d, J ? 14 : 8, (x, y, z, way) => dust(x, z, vx, vz, 1, d, wetG, way)); }
      else if (skidT > 0 && i || br) { marks.strip('g' + i, x, z, J ? 1.0 : 0.2, [0.03, 0.03, 0.03], (skidT > 0 ? 0.5 : 0.18) * (wetG ? 0.4 : 1)); if (br && ac.damage?.tyre) flow('flat' + i, x, 0, z, dt, 10, 1, 14, (x, y, z, way) => tyreSmoke(x, z, vx, vz, 1, 1, 0.3, way)); }
      else marks.lift('g' + i);
      if (i && wetG && PAVED[s] && sp > 16) mist(x, z, vx, vz, dt, dt * 20 * pw, (J ? 1 : 0.4) * pw, 'mist' + i);
    }
    skidT -= dt;
    for (let i = burst.length - 1; i >= 0; i--) { const b = burst[i]; b.t -= dt; if (b.t < 0) { burst.splice(i, 1); continue; } const w = partPos(b.p); sparks(w.x, groundHeight(w.x, w.z), w.z, vx, vz, Math.ceil(b.n * dt * 2.2 * k()), b.power); }
    // hot brakes (ac.brakeT, degrees): grease and dust smoke thinly from 300; the discs are dull red from 550
    if (J && ac.brakeT) for (let i = 0; i < 2; i++) {
      const T = ac.brakeT[i]; if (T < 300 || !ac.gearWow[i + 1]) continue; const w = wheel(i + 1), burns = fires.some((f) => f.kind === 'brake' && f.heat > 0.1), h = clamp((T - 300) / 500) * (burns ? 0.35 : 1), g = clamp((T - 550) / 350); if (sp > 12) continue;
      flow('brake' + i, w.x, w.y + 0.55, w.z, dt, 1.5 + 6 * h, 0.9, 8, (x, y, z, way) => puff(x + PM(0.6), y, z + PM(0.6), { type: WISP, f0: R(60), fps: 9, s0: 0.7, s1: 2.6 + 1.6 * h, life: R(2, 4), a: 0.04 + 0.2 * h, ...GREY(0.6), up: 0.9, wind: 0.6, fin: 0.4, ...way }));
      if (g > 0 && Math.random() < dt * 22) cards.add({ type: GLOW, x: w.x, y: w.y + 0.5, z: w.z, s0: 1.2, s1: 1.2, life: 0.12, r: 1, g: 0.18, b: 0.03, em: 1.1, em1: 1.1, a: 0.5 * g * (W.night ? 1 : 0.35), fin: 0.03, fout: 0.4, soft: 0.05, gy: groundHeight(w.x, w.z) });
    }
    hooks.audio?.loop?.('scrape', scrape, { dist: camera.position.distanceTo(model.position), rate: 0.75 + 0.45 * pw }); hooks.audio?.loop?.('water', ditch ? Math.max(0.25, soft) : 0, { dist: camera.position.distanceTo(model.position) });
    if (scrape + soft > 0) shake = Math.max(shake, 0.10 * (scrape + soft) * pw * (camera.position.distanceTo(model.position) < 40 ? 1 : 0.15));
  }

  /** An engine that burns: real flames and a black trail in place of the model's two light sprites. */
  function engines() {
    ac.engines.forEach((e, i) => {
      const w = i ? 'engR' : 'engL', f = fires.find((x) => x.where === w);
      if (e.fire && !f && !wreck.on) ignite(w, 'engine').auto = true; if (f?.auto && !e.fire) { f.out = true; f.heat = Math.min(f.heat, 0.35); }
      if ((e.fire || engineOld) && model) { if (engineOld?.model !== model) { engineOld = { model, L: [] }; model.traverse((o) => { if (o.isSprite && (o.renderOrder === 6 || o.renderOrder === 4)) engineOld.L.push(o); }); if (!engineOld.L.length) engineOld = null; } if (engineOld) for (const o of engineOld.L) o.visible = false; }
    });
  }

  // ---------------------------------------------------------------- soot on the aircraft that burns but stays in one piece
  function paintSoot(dt) {
    if (wreck.on || !model || cut) { if (cut) { let n = 0; for (const f of fires) if (f.local && n < 4) soot.uBurn.value[n++].set(f.local.x, f.local.y + f.r * 0.45, f.local.z, f.r * (0.4 + Math.min(1.2, f.t * 0.03))); } return; } let n = 0;
    for (const f of fires) { if (!f.local || f.kind === 'brake' || n > 3) continue; const b = soot.uBurn.value[n++]; f.soot = Math.min(1, (f.soot || 0) + dt * 0.035 * f.heat); b.set(f.local.x, f.local.y + f.r * 0.45, f.local.z, f.r * (0.4 + 1.25 * f.soot) * (f.kind === 'nose' ? 1.6 : 1)); }
    for (; n < 4; n++) soot.uBurn.value[n].w = 0;
    if (fires.length && !sooty && model.children[0]) { sooty = model.children[0]; sooty.traverse((o) => { if (solid(o) && o.material.name && o.material.name !== 'glass') { o.userData.clean = o.material; if (!inside) o.material = sootMat(o.material); } }); }
  }

  // ---------------------------------------------------------------- once for each model: draw the soot materials and cut the big meshes at the start, so that the accident does not stop the picture
  function prepare() {
    const r = model?.children[0]; if (!r || prepared === r) return; prepared = r; cards.warm(); const g = new THREE.Group(), done = new Set();
    r.traverse((o) => { if (!solid(o)) return; const m = sootMat(o.material); if (!done.has(m)) { done.add(m); const x = new THREE.Mesh(o.geometry, m); x.receiveShadow = true; g.add(x); } if ((o.geometry.boundingSphere?.radius || 0) > 2.4) split(o.geometry, ac.type); });
    g.traverse((o) => { o.frustumCulled = false; o.castShadow = o.isMesh; }); g.scale.setScalar(1e-5); g.position.copy(camera.position); scene.add(g); warmG = g;   // drawn for one picture, as small as a point
  }

  /** The physics holds the fire in ac.wreck: a tank that opens later, or a wing that burns through, needs no event. */
  function syncFire() { const f = ac.wreck?.fire; if (!f || !ac.contact || wreck.on) return; const key2 = f.where + f.kind; if (key2 !== fireKey) { fireKey = key2; lights3(f.kind === 'fireball' ? { ...f, kind: 'trail' } : f); } }

  function world() {
    const { world: w, env } = getWorld(), d = (env?.windDir ?? 0) * Math.PI / 180, s = (env?.windKt ?? 0) * KT; W.x = -Math.sin(d) * s * 0.85; W.z = Math.cos(d) * s * 0.85; W.rain = env?.rain || 0; W.night = !!w?.isNight;
    if (lightsOf !== w) { lightsOf = w; lights = { hemi: w?.group?.children.find((o) => o.isHemisphereLight), dir: w?.group?.children.filter((o) => o.isDirectionalLight) || [] }; }
    const U = cards.U, h = lights.hemi, [sun, moon] = lights.dir, day = (sun?.intensity || 0) > 0.05, L = day ? sun : moon;
    if (h) U.uAmb.value.copy(h.color).multiplyScalar(h.intensity / Math.PI * 1.05); else U.uAmb.value.setScalar(0.4);
    if (L) { U.uSunC.value.copy(L.color).multiplyScalar(L.intensity / Math.PI); if (day && w.sunDir) U.uSun.value.copy(w.sunDir); else U.uSun.value.copy(L.position).normalize(); } else U.uSunC.value.setScalar(0);
    if (w?.weather) { U.uFog.value.copy(w.weather.wFog.value); U.uFogD.value = w.weather.wDensity.value; }
    lit.copy(U.uAmb.value).add(U.uSunC.value);
  }

  const api = {
    state, stats, onEvent, pose, foamAt(x, z, r) { foam.add(x, z, r); if (foam.count % 2 && marks.patches < 180) marks.patch(-1, x, z, r * 1.7, r * R(1.3, 1.8), R(6.28), [1.45, 1.52, 1.56], 0.62, 0.07); }, puff, wreck, fires, wind: W, lit, light,
    /** A lamp: a soft light card that stays until `lamp.on = false`. Change its x, y, z, fade. */
    lamp(size, r2, g, b, em) { const p = cards.add({ type: GLOW, hold: true, life: 1e9, size, r: r2, g, b, em, a: 1, soft: 0.05 }); if (p) p.hold = true; return p; },
    count: () => ({ cards: cards.live.length, flames: cards.live.filter((p) => p.type === FLAME).length, smoke: cards.live.filter((p) => p.type === PUFF && p.big).length, top: cards.live.reduce((m, p) => (p.big ? Math.max(m, p.y) : m), 0), streaks: streaks.live, strips: marks.strips, patches: marks.patches, bits: bits.count, parts: wreck.parts.length, foam: foam.count, fires: fires.length, fireballs: stats.fireballs, splashes: stats.splashes }),
    /** Foam (or water) on a fire. where: a name of fx.state.fire, or 'all'. rate: share that goes each second (0.038 = 90 % in one minute). water: nothing white stays on the aircraft. */
    extinguish(where, rate = 0.038, water = false) { for (const f of fires) if (where === 'all' || f.where === where || (where === 'left' && /engL|brakeL/.test(f.where)) || (where === 'right' && /engR|brakeR/.test(f.where))) { f.foam = rate; f.foamT = 0.4; f.water = water; } if (!water) foamed = Math.min(1, foamed + 0.00035); },
    /** Water on the ground: a dark wet place. */
    wetAt(x, z, r) { if (wet < 14) { wet++; marks.patch(-1, x, z, r * 1.5, r * R(1.1, 1.5), R(6.28), [0.03, 0.032, 0.035], 0.2, 0.05); } },
    setIntensity(m) { mode = m === 'reduced' ? 'reduced' : 'full'; cards.cap = mode === 'full' ? MAX_CARDS : 300; },
    get intensity() { return mode; },
    /** How far back an outside camera should stand (share of its normal distance), so that a fireball is in the picture and not round the lens. */
    stand: () => (stats.fireballs ? lerp(jet() ? 4.2 : 3.4, 2.4, smooth(9, 20, t - (wreck.t0 || t))) : wreck.on ? 2 : 1),
    /** An outside camera goes round to the side that the wind comes from (radians): else it flies in the smoke. */
    swing: () => swing,
    update(dt, { ac: a, s, camera: cam = camera }) {
      if (!a) return; ac = a; model = s?.model || model; if (!model) return;
      if (warmG) { scene.remove(warmG); warmG = null; } if (dt > 0) t += dt; world(); if (!a.crashed && !a.wreck) prepare();
      if (dt > 0) {
        for (let i = later.length - 1; i >= 0; i--) if (later[i].t <= t) later.splice(i, 1)[0].fn();
        if (!wreck.on) groundWork(dt); else { slide = 0; hooks.audio?.loop?.('scrape', 0); }
        if (!side && state.burning && slide + (wreck.on ? 9 : 0) > 2) { const h = ac.hdg * Math.PI / 180 + Math.PI, up = (q2) => Math.sin(h + q2) * W.x - Math.cos(h + q2) * W.z; side = up(1) <= up(-1) ? 1 : -1; } swing += (side * 0.95 - swing) * (1 - Math.exp(-dt * 0.8));
        syncFire(); engines(); if (!wreck.on) cabinSmoke(dt, s); partsStep(dt); bits.update(dt, (b, i) => flow('bit' + i, b.x, b.y, b.z, dt, 14, 0.7, 14, (x, y, z, way) => puff(x, y, z, { s0: 0.6, s1: 3.2, life: 2.6, ...GREY(0.04), a: 0.7, up: 1.2, ...way })));
        for (const f of fires) { if (f.kind === 'trail' && slide < 2.5 && f.t > 1) { f.kind = 'pool'; f.r = at().pool; } fireStep(f, dt); }
        spread(); wakeStep(); foam.update(dt); paintSoot(dt); for (const f of fires) if (f.foamT > 0 && !f.water) foamed = Math.min(1, foamed + dt * 0.016); soot.uFoamed.value = foamed;
      }
      for (const g of gone) for (const o of g.L) o.visible = false; if (wreck.on && model.children[0]) model.children[0].visible = false;
      if (cut && !wreck.on) torn(Math.max(0, dt));
      // from the pilot seat: the clean model with its windows, not the soot copy (that one is dark on the inside)
      const E = model.userData.eye, was = inside; inside = !!E && !wreck.on && v.copy(E).applyMatrix4(model.matrixWorld).distanceTo(cam.position) < (jet() ? 2 : 0.9);
      if (cut && !wreck.on) { model.children[0].visible = inside; for (const n in cut.parts) cut.parts[n].group.visible = !inside; }
      if (inside !== was && sooty) sooty.traverse((o) => { if (o.userData.clean) o.material = inside ? o.userData.clean : sootMat(o.userData.clean); });
      heat(dt, cam); cards.update(Math.max(0, dt), cam, W.x, W.z); streaks.update(Math.max(0, dt), cam, renderer.domElement.clientHeight || 720, lit);
      // the first pictures of a flight draw all of it, empty: a shader stops the picture for 0.2 s at its first use, and that must not be the moment of the impact
      if (warm < 3) { warm++; for (const o of [cards, streaks, marks, foam, bits]) o.mesh.visible = warm < 3 || (o.live?.length ?? o.live ?? o.strips ?? o.count) > 0; }
      if (shake > 0.002 && dt > 0) { const a2 = shake * (cam.fov < 20 ? cam.fov / 60 : 1); cam.position.x += PM(0.35) * a2; cam.position.y += PM(0.35) * a2; cam.rotateZ(PM(0.012) * a2); cam.rotateX(PM(0.012) * a2); shake *= Math.exp(-dt * 3.2); }
    },
    reset() {
      if (warmG) { scene.remove(warmG); warmG = null; }
      flows.clear(); cards.clear(); streaks.clear(); marks.clear(); foam.clear(); bits.clear(); for (const b of wreck.parts) scene.remove(b.group); if (cut) for (const n in cut.parts) scene.remove(cut.parts[n].group); if (wreck.model?.children[0]) wreck.model.children[0].visible = true;
      if (sooty) sooty.traverse((o) => { if (o.userData.clean) { o.material = o.userData.clean; delete o.userData.clean; } });
      wreck.on = false; wreck.parts.length = 0; wreck.model = null; fires.length = later.length = gone.length = burst.length = 0; for (const n in seen) delete seen[n]; wake.length = wakeN = 0; for (const n in wakeAt) delete wakeAt[n]; wreck.t0 = swing = side = 0; cut = ditch = model = engineOld = null; inside = false; warm = 0; fireKey = ''; sooty = false; prepared = null; foamed = shake = flashL = slide = level = skidT = flat = wet = 0; flatT = 0.3; t = 0;
      stats.fireballs = stats.splashes = stats.bursts = 0; stats.sounds.length = 0; soot.uAll.value = soot.uFoamed.value = 0; for (const b of soot.uBurn.value) b.w = 0; light.intensity = 0; for (const n in state.fire) state.fire[n] = false; state.smoke = state.heat = 0; state.burning = false;
      for (const n of ['fire', 'scrape', 'water', 'siren']) hooks.audio?.loop?.(n, 0);
    },
    /** route: another airport frame. Smoke in the air goes on at the same place of the world; what lies on the old airport goes. */
    swap(a, b) { for (const p of cards.live) { const y = p.y; rebaseThing(p, a, b); p.gy += p.y - y; } for (const o of flows.values()) rebaseThing(o, a, b); streaks.clear(); marks.clear(); foam.clear(); bits.clear(); wake.length = 0; for (const n in wakeAt) delete wakeAt[n]; },
    dispose() { api.reset(); scene.remove(light); for (const o of [cards, streaks, marks, foam, bits]) o.dispose(); },
  };
  function torn(dt) {                                                              // the pieces go with the model; the torn ones hang a little out of line
    model.children[0].visible = false; model.updateMatrixWorld(); cut.t += dt; const J = jet(), sea = cut.how === 'sea', drop = sea ? smooth(0, 40, ditch?.t || 0) : cut.how === 'land' ? smooth(0, 1.4, cut.t) : 0;
    for (const n in cut.parts) {
      const P = cut.parts[n], g = P.group, aft = n === 'tail' ? 1 : n === 'nose' ? -1 : 0; v.copy(P.pivot); qa.identity();
      if (aft && (sea ? aft > 0 : drop > 0)) {
        eu.set((sea ? 3 + 7 * drop : aft > 0 ? 2.2 * drop : -1.6 * drop) * Math.PI / 180, (sea ? 0 : 5.5 * drop) * Math.PI / 180, 0.02, 'YXZ'); qa.setFromEuler(eu);
        const hz = aft > 0 ? (J ? 8.6 : 1.9) : (J ? -7.2 : -0.95); v.z -= hz; v.applyQuaternion(qa); v.z += hz + aft * 0.35 * (sea ? 1 : drop); v.y -= 0.15;
      }
      g.quaternion.copy(model.quaternion).multiply(qa); g.position.copy(v).applyMatrix4(model.matrixWorld);
    }
  }
  /** Without foam a fuel fire goes on: along the body on the downwind side first, then to the other wing. */
  function spread() {
    const f = fires.find((x) => x.kind === 'pool' && x.local && x.heat > 0.8 && x.foamT <= 0 && x.t > 70); if (!f || wreck.on) return; const hd = ac.hdg * Math.PI / 180, tail = W.x * Math.sin(hd) - W.z * Math.cos(hd) <= 0;
    const w = tail ? 'rear' : 'front'; if (!fires.some((x) => x.where === w)) ignite(w, 'pool', { r: at().pool * 0.62, heat: 0.08, max: 0.8 }); else if (f.t > 190 && /left|right/.test(f.where)) { const o = f.where === 'left' ? 'right' : 'left'; if (!fires.some((x) => x.where === o)) ignite(o, 'pool', { heat: 0.08, max: 0.85 }); }
  }
  function heat(dt, cam) {
    let h = 0, sum = 0, top = 0, lx = 0, ly = 0, lz = 0, lw = 0, near = 1e9; for (const n in state.fire) state.fire[n] = false; const wr = wreck.on && fires.length;
    for (const f of fires) {
      if (f.heat > h) h = f.heat; const w = f.heat * f.r; sum += w; if (!wreck.on) { lx += f.pos.x * w; ly += f.pos.y * w; lz += f.pos.z * w; lw += w; } else if (w > top) { top = w; lx = f.pos.x * w; ly = f.pos.y * w; lz = f.pos.z * w; lw = w; }   // pieces far apart: the light stands in the largest fire
      if (f.heat > 0.05) near = Math.min(near, cam.position.distanceTo(f.pos));
      if (f.heat > 0.07) { const n = { engL: 'left', engR: 'right', brakeL: 'left', brakeR: 'right' }[f.where] || f.where; if (n in state.fire && f.kind !== 'brake') state.fire[n] = true; }
    }
    if (wr && h > 0.07) state.fire.left = state.fire.right = state.fire.front = true;
    state.heat = h; state.burning = h > 0.04; const n = (jet() ? 6.6 : 2.3); state.smoke = clamp(sum / n * 0.8); const fl = 1 + 0.16 * Math.sin(t * 17) + 0.11 * Math.sin(t * 31 + 1) + 0.07 * Math.sin(t * 53);
    const dim = 1 - clamp((lit.r + lit.g) * 0.75); // 0 = bright day, 1 = night: the eye and the camera see a fire stronger in the dark
    if (flashL > 0) { flashL -= dt * (flashL > 0.35 ? 2.6 : 0.22); light.color.setRGB(1, lerp(0.42, 0.86, clamp(flashL)), lerp(0.13, 0.7, clamp(flashL))); light.intensity = (120 + 300 * dim) * flashC * Math.max(0, flashL) ** 2; }
    else light.intensity = 0;
    if (lw > 0.001) { const I = (W.night ? 330 : 22 + 290 * dim) * Math.min(sum, 14) * fl; if (I > light.intensity) { light.intensity = I; light.color.setRGB(1, 0.40, 0.11); light.position.set(lx / lw, ly / lw + 2.6 + n * 0.45, lz / lw); } }
    // smoke near the fire is lit from below. By day the sun wins.
    if (sum > 0.01 || flashL > 0) for (const p of cards.live) { if (!p.big && p.type !== PUFF) continue; if (p.hold) continue; const e = lw > 0 ? Math.hypot(p.x - lx / lw, (p.y - ly / lw) * 0.6, p.z - lz / lw) : 1e3, z = 4 + 4.6 * Math.sqrt(sum); p.glow = (0.02 + 0.24 * dim) * Math.min(1.6, sum / 5) * fl * Math.exp(-((e / z) ** 1.4)) + (flashL > 0.3 ? flashL * 0.5 : 0); }
    hooks.audio?.loop?.('fire', clamp(sum / n) ** 0.6 * (h > 0.05 ? 1 : 0), { dist: near });
  }
  return api;
}
