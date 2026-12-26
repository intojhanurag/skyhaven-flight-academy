// "Be a Pilot" ground school: six chapters as short interactive lessons, and the Controls keyboard.
// Everything is an html string. All behaviour is delegated from one root (initSchool), so the html can be
// inserted with innerHTML again and again.
//
// How a step works
//   <div class="lab" data-lab="aoa">       one interactive picture; its definition is LABS.aoa
//     <div data-dyn="view">                filled by LABS.aoa.view(state) after every state change
//     <button data-set='{"a":12}'>         merges into the state (data-glide: moves there smoothly)
//     <input type="range" data-bind="a">   writes the state
//     <button data-do="fly" data-arg="1">  runs LABS.aoa.do.fly(state, arg) and merges the result
//     <g data-pick="x">, [data-info="x"]   point at a part, read about it

// ============================================================================ drawing helpers
const { PI, sin, cos, tan, asin, atan2, abs, min, max, round, hypot, sign, sqrt } = Math;
const RAD = PI / 180;
const clamp = (v, a, b) => min(b, max(a, v));
const n1 = (v) => round(v * 10) / 10;
const pad = (v, n = 3) => String(round(v)).padStart(n, '0');
const range = (n) => Array.from({ length: n }, (_, i) => i);
let seq = 0;
const uid = () => `sk${++seq}`;

const V = (w, h, label, body, cls = '') => `<svg viewBox="0 0 ${w} ${h}" class="${cls}" role="img" aria-label="${label}">${body}</svg>`;
const G = (tr, body, attr = '') => `<g${tr ? ` transform="${tr}"` : ''} ${attr}>${body}</g>`;
const P = (d, cls = 'o', attr = '') => `<path d="${d}" class="${cls}" ${attr}/>`;
const L = (x1, y1, x2, y2, cls = 'o') => `<line x1="${n1(x1)}" y1="${n1(y1)}" x2="${n1(x2)}" y2="${n1(y2)}" class="${cls}"/>`;
const R = (x, y, w, h, cls = 'o', rx = 0, attr = '') => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${rx}" class="${cls}" ${attr}/>`;
const C = (x, y, r, cls = 'o', attr = '') => `<circle cx="${n1(x)}" cy="${n1(y)}" r="${r}" class="${cls}" ${attr}/>`;
const E = (x, y, rx, ry, cls = 'o') => `<ellipse cx="${n1(x)}" cy="${n1(y)}" rx="${n1(rx)}" ry="${n1(ry)}" class="${cls}"/>`;
const T = (x, y, s, cls = 't', a = 'middle') => `<text x="${n1(x)}" y="${n1(y)}" class="${cls}" text-anchor="${a}">${/big|mono|freq/.test(cls) ? String(s).replace(/(\d)\.(\d)/, '$1<tspan dx="-.02em">.</tspan><tspan dx="-.26em">$2</tspan>') : s}</text>`; // the point of the mono font is very wide
const poly = (pts, cls = 'o', close = true) => `<path d="M${pts.map((p) => `${n1(p[0])} ${n1(p[1])}`).join('L')}${close ? 'Z' : ''}" class="${cls}"/>`;
/** clockwise from the top, like a clock or a compass */
const pol = (x, y, r, deg) => [x + r * sin(deg * RAD), y - r * cos(deg * RAD)];
const arc = (x, y, r, a0, a1, cls) => { const p = pol(x, y, r, a0), q = pol(x, y, r, a1); return P(`M${n1(p[0])} ${n1(p[1])}A${r} ${r} 0 ${abs(a1 - a0) > 180 ? 1 : 0} ${a1 > a0 ? 1 : 0} ${n1(q[0])} ${n1(q[1])}`, cls); };
const arrow = (x1, y1, x2, y2, col, w = 5, head = 14) => {
  const d = hypot(x2 - x1, y2 - y1); if (d < 3) return '';
  const h = min(head, d), ux = (x2 - x1) / d, uy = (y2 - y1) / d, bx = x2 - ux * h, by = y2 - uy * h, s = h * 0.56;
  return `<g class="arw ${col}"><line x1="${n1(x1)}" y1="${n1(y1)}" x2="${n1(bx + ux)}" y2="${n1(by + uy)}" stroke-width="${w}"/><path d="M${n1(x2)} ${n1(y2)}L${n1(bx - uy * s)} ${n1(by + ux * s)}L${n1(bx + uy * s)} ${n1(by - ux * s)}Z"/></g>`;
};
const clip = (shape, body) => { const id = uid(); return `<clipPath id="${id}">${shape}</clipPath><g clip-path="url(#${id})">${body}</g>`; };
/** a part of a drawing that can be pointed at */
const hot = (k, label, body, tr = '') => `<g class="hot" data-pick="${k}" tabindex="0" role="button" aria-label="${label}"${tr ? ` transform="${tr}"` : ''}>${body}</g>`;
/** numbered callout, as in a flight manual */
const num = (x, y, n) => `<g class="num">${C(x, y, 11, '')}${T(x, y + 4.5, n, '')}</g>`;
const kbd = (...k) => k.map((x) => `<kbd>${x}</kbd>`).join(' ');
/** speed (kt) and angle of attack in level flight for the Cessna 172 of this simulator (src/aircraft-data.js) */
const C172 = { W: 1015 * 9.81, S: 16.2, CL0: 0.31, CLa: 5.143 };
const alphaFor = (kt) => ((C172.W / (0.6125 * (kt * 0.5144) ** 2 * C172.S)) - C172.CL0) / C172.CLa / RAD;

// ============================================================================ aircraft drawings
/** Cessna 172, side view, nose to the right. 50 units = 1 m; origin: centre of gravity. prop: spinning disc or stopped */
const cessnaSide = (o = {}) => G('translate(-262 70)', [
  // far side: strut and main gear
  P('M243 -34L236 -13', 'o'),
  // fin and rudder
  P('M0 -135L30 -136Q36 -136 40 -131L84 -84Q98 -76 132 -74L132 -60L46 -52L28 -50Z', 'o f'),
  P('M22 -135.6L49 -52', 'o2'),
  // fuselage
  P('M28 -50Q60 -76 132 -75L172 -80L203 -106Q209 -110 220 -110L284 -110Q292 -109 297 -104L322 -78L386 -70Q398 -68 402 -58L402 -42Q396 -35 380 -33L330 -31L226 -31Q150 -33 28 -50Z', 'o f'),
  P('M330 -31L330 -77M386 -70L388 -34', 'o2'),
  P('M340 -47Q352 -40 374 -40M344 -62L372 -60', 'o2'),
  // windows
  P('M175 -79L204 -102L216 -103L216 -79Z', 'o3 gl'), P('M222 -103L270 -103L270 -78L222 -78Z', 'o3 gl'), P('M276 -103L286 -103Q291 -102 294 -98L313 -78L276 -78Z', 'o3 gl'),
  P('M220 -78L220 -38L268 -38L274 -78', 'o2'),
  // tailplane
  P('M18 -73Q22 -78 34 -78L74 -75Q80 -72 74 -70L34 -68Q20 -69 18 -73Z', 'o f'), L(40, -78, 40, -68, 'o2'),
  // wing and strut
  P('M252 -36L262 -108', 'o'), P('M256 -36L266 -108', 'o'),
  P('M198 -112Q236 -124 268 -123Q286 -121 286 -114Q284 -108 268 -108Z', 'o f'),
  // gear
  P('M238 -32L246 -13', 'o'), P('M338 -31L336 -12M332 -31L332 -20', 'o'),
  C(246, -10, 10, 'o f'), C(246, -10, 3.5, 'o2'), C(336, -9, 9, 'o f'), C(336, -9, 3, 'o2'),
  P('M232 -14Q236 -22 248 -21Q262 -19 264 -12', 'o2'), P('M322 -12Q326 -20 338 -19Q350 -17 351 -11', 'o2'),
  // propeller
  P('M402 -58Q414 -55 415 -50Q414 -45 402 -42Z', 'o f'),
  o.stop ? P('M403 -50Q396 -72 402 -96Q408 -72 406 -50Q404 -28 408 -4Q398 -28 403 -50Z', 'o f') : E(405, -50, 3.5, 47, 'disc'),
].join(''));

/** Airbus A320, seen from above, nose up. 10 units = 1 m, 341 wide, 376 high, origin at the nose. */
const wingR = 'M19 120L171 200L172 215L118 205L64 196L19 194Z';
const tailR = 'M8 312L62 341L63 354L10 352Z';
const engR = 'M47 112Q57 107 68 112L70 140L66 152L49 152L45 140Z';
const mirror = (d) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, y) => `${-x} ${y}`);
const a320Top = (o = {}) => [
  P(engR, `o f ${o.e2 || ''}`), P(mirror(engR), `o f ${o.e1 || ''}`),
  P(wingR, 'o f'), P(mirror(wingR), 'o f'),
  P('M70 187L110 194L113 204M118 197L160 205M70 187L69 196', 'o2'), P(mirror('M70 187L110 194L113 204M118 197L160 205M70 187L69 196'), 'o2'),
  P('M24 134L163 203', 'o2'), P(mirror('M24 134L163 203'), 'o2'),
  P(tailR, 'o f'), P(mirror(tailR), 'o f'), P('M20 343L58 349', 'o2'), P(mirror('M20 343L58 349'), 'o2'),
  P('M0 0Q17 8 19.500 40L19.500 270Q17 330 3 374L-3 374Q-17 330 -19.500 270L-19.500 40Q-17 8 0 0Z', 'o f'),
  P('M-12 20Q0 12 12 20L14 27Q0 20 -14 27Z', 'o3 gl'),
  P('M0 288Q3 300 2 366L-2 366Q-3 300 0 288Z', 'o f'),
  P('M-19.500 52L-15 52M19.500 52L15 52M-19.500 262L-15 262M19.500 262L15 262', 'o2'),
].join('');

/** Airbus A320, side view, nose to the right, about 150 x 47, origin: main wheels on the ground */
const a320Side = (gear = true) => [
  gear ? `${P('M-2 -14L-2 -4M50 -14L50 -4', 'o')}${C(-2, -3, 3, 'o f')}${C(50, -2.500, 2.500, 'o f')}` : '',
  P('M-66 -25L-76 -47L-66 -47L-50 -27Z', 'o f'),
  P('M-72 -23Q-60 -28 -48 -28L52 -28Q64 -27 70 -18Q68 -13 52 -12L-28 -12Q-50 -13 -72 -23Z', 'o f'),
  P('M55 -26L62 -23L56 -22Z', 'o3 gl'), P('M-44 -22L46 -22', 'o2', 'stroke-dasharray="2 2.500"'),
  P('M-74 -25L-60 -26L-56 -23L-68 -22Z', 'o f'),
  P('M4 -14L-26 -19L-22 -14Z', 'o f'), P('M2 -12L18 -12Q21 -9 18 -5L4 -5Q0 -8 2 -12Z', 'o f'),
].join('');

/** wing section; flap in degrees; chord 100, leading edge at 0,0, y up is negative */
function foil(flap = 0, t = 0.12, m = 0.03) {
  const up = [], lo = [], hx = 0.72;
  for (const i of range(21)) {
    const x = (1 - cos(i / 20 * PI)) / 2;
    const yt = 5 * t * (0.2969 * sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    const yc = x < 0.4 ? m / 0.16 * (0.8 * x - x * x) : m / 0.36 * (0.2 + 0.8 * x - x * x);
    up.push([x, yc + yt]); lo.push([x, yc - yt]);
  }
  const bend = ([x, y]) => { if (x < hx || !flap) return [x * 100, -y * 100]; const a = flap * RAD, dx = x - hx, c = cos(a), s = sin(a); return [(hx + dx * c + y * s) * 100, -(y * c - dx * s) * 100]; };
  return [...up.map(bend), ...lo.reverse().map(bend)];
}

// ---------------------------------------------------------------------------- Cessna 172 as a small 3D model
// metres: x forward, y right, z up. Drawn with hidden faces removed, far parts first.
const RINGS = [[2.3, 0.10, -0.12, 0.1], [2.1, 0.42, -0.36, 0.27], [1.25, 0.5, -0.5, 0.38], [0.72, 0.53, -0.56, 0.46], [0.12, 0.55, -0.56, 0.98], [-1.15, 0.53, -0.54, 0.98], [-2.2, 0.38, -0.4, 0.55], [-3.8, 0.21, -0.18, 0.4], [-5.4, 0.06, 0.02, 0.28]];
const ringPts = ([x, w, a, b]) => { const h = b - a; return [[x, w * 0.6, b], [x, w, b - h * 0.28], [x, w, a + h * 0.28], [x, w * 0.6, a], [x, -w * 0.6, a], [x, -w, a + h * 0.28], [x, -w, b - h * 0.28], [x, -w * 0.6, b]]; };
const hinge = (pts, axis, ang) => { // turn the free edge about the hinge line pts[0]-pts[1]; axis: which way the free edge moves
  const s = sin(ang * RAD), c = cos(ang * RAD);
  return pts.map((p, i) => { if (i < 2) return p; const h = i === 2 ? pts[1] : pts[0], d = h[0] - p[0]; const q = [h[0] - d * c, p[1], p[2]]; q[axis] = p[axis] + d * s; return q; });
};
/** att: pitch, roll, yaw in degrees (nose up, right wing down, nose right). ctl: elevator, aileron, rudder -1..1 (repo convention).
 *  view: az (camera to the side), el (camera height), f (scale), front: camera in front */
function cessna3D(att, ctl = {}, view = {}) {
  const { az = -24, el = 17, f = 52, dist = 17, front = false } = view;
  const [cp, sp, cr, sr, cy, sy] = [att.p, att.r, att.y].flatMap((a) => [cos((a || 0) * RAD), sin((a || 0) * RAD)]);
  const [ca, sa, ce, se] = [cos(az * RAD), sin(az * RAD), cos(el * RAD), sin(el * RAD)];
  const world = ([x, y, z]) => { // roll (right wing down), pitch (nose up), yaw (nose right)
    const y1 = y * cr + z * sr, z1 = -y * sr + z * cr;
    const x2 = x * cp - z1 * sp, z2 = x * sp + z1 * cp;
    return [x2 * cy - y1 * sy, x2 * sy + y1 * cy, z2];
  };
  const cam = (p) => { let [x, y, z] = world(p); if (front) { x = -x; y = -y; } const a = x * ca + y * sa, b = -x * sa + y * ca; const d = a * ce - z * se, u = a * se + z * ce; const k = dist / (dist + d); return [b * f * k, -u * f * k, d]; };
  const face = (pts, cls, two = true) => { const q = pts.map(cam); if (!two) { let ar = 0; q.forEach((p, i) => { const n = q[(i + 1) % q.length]; ar += p[0] * n[1] - n[0] * p[1]; }); if (ar > 0) return null; } return { d: q.reduce((s, p) => s + p[2], 0) / q.length, s: poly(q, cls) }; };
  const line = (a, b, cls) => { const p = cam(a), q = cam(b); return L(p[0], p[1], q[0], q[1], cls); };
  const sortS = (a) => a.filter(Boolean).sort((p, q) => q.d - p.d).map((x) => x.s).join('');
  const body = [];
  for (const i of range(RINGS.length - 1)) {
    const a = ringPts(RINGS[i]), b = ringPts(RINGS[i + 1]);
    for (const j of range(8)) {
      const k = (j + 1) % 8, glass = (i === 3 && (j === 7 || j === 0 || j === 6)) || (i === 4 && (j === 0 || j === 6)) || (i === 5 && (j === 0 || j === 6 || j === 7));
      body.push(face([a[j], a[k], b[k], b[j]], glass ? 'm3 gl' : 'm3', false));
    }
  }
  body.push(face(ringPts(RINGS[RINGS.length - 1]), 'm3'));
  const S2 = (y) => [y, -y];
  const wing = [], ail = [], tail = [];
  for (const s of [1, -1]) {
    const zt = (y) => 1.02 + abs(y) * 0.03;
    const w = (x, y) => [x, s * y, zt(y)];
    wing.push(face([w(0.32, 0), w(0.32, 2.6), w(0.16, 5.4), w(0.02, 5.5), w(-0.92, 5.5), w(-0.95, 5.35), w(-0.93, 5.3), w(-0.98, 2.7), w(-1.3, 2.6), w(-1.3, 0)], 'm1'));
    const a = -(ctl.a || 0) * s; // right aileron goes UP for a roll to the right
    ail.push(face(hinge([w(-0.98, 2.72), w(-0.72, 5.28), w(-0.93 - 0.12, 5.28), w(-1.3, 2.72)].map((p, i) => (i < 2 ? [i ? -0.74 : -0.98, p[1], p[2]] : p)), 2, -a * 28), ctl.a ? 'm1 on' : 'm2'));
    wing.push({ d: -99, s: line(w(-0.98, 0.6), w(-0.98, 2.68), 'm3') });
    const h = (x, y) => [x, s * y, 0.32];
    tail.push(face([h(-4.3, 0.05), h(-4.62, 1.7), h(-4.95, 1.72), h(-4.95, 0.05)], 'm1'));
    tail.push(face(hinge([h(-4.95, 0.06), h(-4.95, 1.72), h(-5.36, 1.66), h(-5.45, 0.14)], 2, (ctl.e || 0) * 28), ctl.e ? 'm1 on' : 'm2')); // pull back = elevator up
  }
  const fin = face([[-3.9, 0, 0.42], [-4.9, 0, 1.68], [-5.3, 0, 1.68], [-5.05, 0, 0.3]], 'm1').s
    + face(hinge([[-5.05, 0, 0.3], [-5.3, 0, 1.68], [-5.8, 0, 1.66], [-5.5, 0, 0.18]], 1, (ctl.r || 0) * 28), ctl.r ? 'm1 on' : 'm2').s; // right pedal = rudder to the right
  const gear = S2(1).map((s) => line([-0.35, s * 0.45, -0.5], [-0.4, s * 1.2, -1.05], 'm1') + sortS([face(range(10).map((i) => [-0.4 + 0.2 * cos(i * 36 * RAD), s * 1.27, -1.0 + 0.2 * sin(i * 36 * RAD)]), 'm1')])).join('')
    + line([1.25, 0, -0.5], [1.25, 0, -1.0], 'm1') + face(range(10).map((i) => [1.25 + 0.18 * cos(i * 36 * RAD), 0, -1.0 + 0.18 * sin(i * 36 * RAD)]), 'm1').s;
  const strut = S2(1).map((s) => line([-0.2, s * 0.52, -0.42], [-0.35, s * 2.55, 1.06], 'm1') + line([-0.05, s * 0.52, -0.42], [-0.15, s * 2.55, 1.06], 'm1')).join('');
  const disc = face(range(28).map((i) => [2.2, 0.95 * cos(i / 28 * 2 * PI), 0.95 * sin(i / 28 * 2 * PI)]), 'disc').s;
  const wings = sortS(wing) + sortS(ail);
  const parts = front ? [fin, sortS(tail), sortS(body), strut, gear, wings, disc] : el < 0 ? [disc, wings, gear, strut, sortS(body), sortS(tail), fin] : [disc, gear, strut, sortS(body), wings, sortS(tail), fin];
  return parts.join('');
}

// ============================================================================ instruments
const SKY = 'sky', GND = 'gnd';
const ball = (x, y, r, p, b, k = 4) => clip(C(x, y, r, ''), G(`rotate(${-b} ${x} ${y})`, R(x - r * 3, y - r * 4 + p * k, r * 6, r * 4, SKY) + R(x - r * 3, y + p * k, r * 6, r * 4, GND) + L(x - r * 2, y + p * k, x + r * 2, y + p * k, 'w1')
  + [-20, -10, 10, 20].map((a) => L(x - (abs(a) > 10 ? 16 : 11), y + (p - a) * k, x + (abs(a) > 10 ? 16 : 11), y + (p - a) * k, 'w1')).join('')));

/** round dial: rim, ticks, numbers. map(v) = angle */
const dial = (x, y, r, ticks, map, body) => C(x, y, r, 'rim') + ticks.map(([v, t, big]) => { const a = map(v), p = pol(x, y, r - 4, a), q = pol(x, y, r - (big === false ? 8 : 11), a), n = pol(x, y, r - 20, a); return L(p[0], p[1], q[0], q[1], 'w1') + (t !== '' ? T(n[0], n[1] + 3.8, t, 'dn') : ''); }).join('') + body + C(x, y, 3.2, 'hub');
const needle = (x, y, r, a, cls = 'nd') => { const p = pol(x, y, r, a), b = pol(x, y, -9, a); return L(b[0], b[1], p[0], p[1], cls); };
const mini = (x, y, s = 1) => G(`translate(${x} ${y}) scale(${s})`, P('M-26 0L-9 0L-5 5M26 0L9 0L5 5', 'yl') + C(0, 0, 1.8, 'ylf'));
const planeTop = (x, y, s = 1, a = 0, cls = 'pl') => `<path class="${cls}" transform="translate(${n1(x)} ${n1(y)}) rotate(${n1(a)}) scale(${s})" d="M0 -12Q2 -11 2 -7L2 -3L14 3L14 6L2 3L1.500 9L5 12L5 13.500L0 12.500L-5 13.500L-5 12L-1.500 9L-2 3L-14 6L-14 3L-2 -3L-2 -7Q-2 -11 0 -12Z"/>`;
const asiA = (v) => (v < 40 ? v * 0.75 : 30 + (v - 40) * 1.875);
const gauges = {
  asi: (x, y, r, v = 90) => dial(x, y, r, [[40, 40], [60, 60], [80, 80], [100, 100], [120, 120], [140, 140], [160, 160], [180, '', false], [50, '', false], [70, '', false], [90, '', false]], asiA,
    arc(x, y, r - 3, asiA(48), asiA(129), 'ag') + arc(x, y, r - 3, asiA(129), asiA(163), 'ay') + arc(x, y, r - 7, asiA(40), asiA(85), 'aw') + arc(x, y, r - 4, asiA(162), asiA(165), 'ar') + T(x, y + r * 0.34, 'KT', 'dl') + needle(x, y, r - 12, asiA(v))),
  ai: (x, y, r, p = 3, b = 0) => C(x, y, r, 'rim') + ball(x, y, r - 7, p, b, 1.9) + G(`rotate(${-b} ${x} ${y})`, P(`M${x} ${y - r + 9}l-4 8h8z`, 'ylf')) + [-60, -30, -20, -10, 10, 20, 30, 60].map((a) => { const q = pol(x, y, r - 7, a), z = pol(x, y, r - 1, a); return L(q[0], q[1], z[0], z[1], 'w1'); }).join('') + mini(x, y, r / 46),
  alt: (x, y, r, v = 1500) => dial(x, y, r, range(10).map((i) => [i, i]), (i) => i * 36, T(x, y + r * 0.36, 'FEET', 'dl') + needle(x, y, r * 0.5, v / 10000 * 360, 'nd wide') + needle(x, y, r - 13, (v % 1000) / 1000 * 360)),
  tc: (x, y, r, b = 0, sl = 0) => C(x, y, r, 'rim') + [-90, 90, -110, 110].map((a) => { const p = pol(x, y, r - 4, a), q = pol(x, y, r - 11, a); return L(p[0], p[1], q[0], q[1], 'w1'); }).join('') + T(x - r * 0.62, y + 21, 'L', 'dl') + T(x + r * 0.62, y + 21, 'R', 'dl')
    + G(`rotate(${b} ${x} ${y - 4})`, P(`M${x - r + 14} ${y - 4}L${x + r - 14} ${y - 4}M${x} ${y - 14}L${x} ${y - 4}`, 'w2') + C(x, y - 4, 4, 'wf')) + P(`M${x - 18} ${y + r * 0.46}Q${x} ${y + r * 0.64} ${x + 18} ${y + r * 0.46}`, 'tube') + C(x + sl * 13, y + r * 0.55 - abs(sl) * 2, 4, 'wf'),
  hi: (x, y, r, h = 90) => C(x, y, r, 'rim') + range(36).map((i) => { const a = i * 10 - h, p = pol(x, y, r - 4, a), q = pol(x, y, r - (i % 3 ? 8 : 11), a), n = pol(x, y, r - 19, a); return L(p[0], p[1], q[0], q[1], 'w1') + (i % 3 ? '' : `<text x="${n1(n[0])}" y="${n1(n[1])}" class="dn" text-anchor="middle" dy=".35em" transform="rotate(${a} ${n1(n[0])} ${n1(n[1])})">${{ 0: 'N', 9: 'E', 18: 'S', 27: 'W' }[i] || i}</text>`); }).join('') + planeTop(x, y, r / 34) + P(`M${x} ${y - r + 2}l-4 -7h8z`, 'ylf'),
  vsi: (x, y, r, v = 0) => dial(x, y, r, [[0, 0], [5, 5], [10, 10], [15, 15], [20, ''], [-5, 5], [-10, 10], [-15, 15]], (i) => 270 + i * 8.6, T(x + r * 0.4, y - r * 0.12, 'UP', 'dl') + T(x + r * 0.36, y + r * 0.32, 'DN', 'dl') + needle(x, y, r - 12, 270 + v / 100 * 8.6)),
  tach: (x, y, r, v = 2300) => dial(x, y, r, [[5, 5], [10, 10], [15, 15], [20, 20], [25, 25], [30, 30], [35, 35]], (i) => -120 + i * 240 / 35, arc(x, y, r - 3, -120 + 21 * 6.857, -120 + 27 * 6.857, 'ag') + arc(x, y, r - 4, -120 + 26.8 * 6.857, -120 + 27.3 * 6.857, 'ar') + T(x, y + r * 0.42, 'RPM', 'dl') + T(x, y + r * 0.68, 'x100', 'dl') + needle(x, y, r - 12, -120 + v / 100 * 6.857)),
};

/** Airbus-style primary flight display, 460 x 420. hotspots: wrap the parts so that they can be pointed at */
function pfd(o = {}) {
  const { p = 2.5, b = 0, v = 135, alt = 2000, vs = -700, h = 90, loc = 0, gs = 0, ils = true, vmin = 118, vmax = 177, sel = 135, hots = false } = o;
  const H = hots ? hot : (_k, _l, body) => body;
  const cx = 222, cy = 196, k = 6.4, ky = 4.2;
  const win = `<rect x="112" y="66" width="220" height="260" rx="34"/>`;
  const ladder = range(17).map((i) => (i - 8) * 2.5).filter(Boolean).map((a) => { const y = cy + (p - a) * k, w = a % 10 === 0 ? 34 : a % 5 === 0 ? 18 : 8; return L(cx - w, y, cx + w, y, 'w1') + (a % 10 === 0 ? T(cx - 46, y + 4, abs(a), 'dn') + T(cx + 46, y + 4, abs(a), 'dn') : ''); }).join('');
  const att = clip(win, G(`rotate(${-b} ${cx} ${cy})`, R(-200, cy - 700 + p * k, 850, 700, SKY) + R(-200, cy + p * k, 850, 700, GND) + L(-200, cy + p * k, 650, cy + p * k, 'w1')) + clip(`<rect x="132" y="104" width="180" height="188"/>`, G(`rotate(${-b} ${cx} ${cy})`, ladder)) + G(`rotate(${-b} ${cx} ${cy})`, P(`M${cx} ${cy - 109}l-7 12h14z`, 'yl')))
    + [-45, -30, -20, -10, 10, 20, 30, 45].map((a) => { const q = pol(cx, cy, 111, a), z = pol(cx, cy, abs(a) % 30 ? 117 : 121, a); return L(q[0], q[1], z[0], z[1], 'w1'); }).join('') + P(`M${cx} ${cy - 111}l-6 -10h12z`, 'ylf')
    + P(`M${cx - 78} ${cy - 3}h36v14h-6v-8h-30zM${cx + 78} ${cy - 3}h-36v14h6v-8h30z`, 'sym') + R(cx - 4, cy - 4, 8, 8, 'sym');
  const vy = (s) => cy + (v - s) * ky;
  const speed = R(26, 66, 62, 260, 'tape') + clip('<rect x="20" y="66" width="84" height="260"/>',
    range(60).map((i) => i * 10).filter((s) => abs(s - v) < 40 && s >= 30).map((s) => L(80, vy(s), 88, vy(s), 'w1') + (s % 20 ? '' : T(76, vy(s) + 5, pad(s), 'dt', 'end'))).join('')
    + (vmin ? P(`M91 ${n1(vy(vmin))}V400`, 'red') : '') + (vmax ? P(`M91 ${n1(vy(vmax))}V-300`, 'red') : '') + (sel ? P(`M90 ${n1(clamp(vy(sel), 70, 322))}l12 -7v14z`, 'sel') : ''))
    + L(88, 66, 88, 326, 'w1') + L(20, cy, 84, cy, 'yl') + P(`M96 ${cy}l-10 -5v10z`, 'ylf');
  const ay = (a) => cy + (alt - a) * 0.16;
  const altT = R(362, 66, 44, 260, 'tape') + clip('<rect x="356" y="66" width="60" height="260"/>', range(400).map((i) => i * 100).filter((a) => abs(a - alt) < 850).map((a) => L(362, ay(a), 368, ay(a), 'w1') + (a % 500 ? '' : T(400, ay(a) + 5, pad(a / 100), 'dt', 'end'))).join(''))
    + R(358, cy - 14, 58, 28, 'box') + T(412, cy + 6, pad(alt, 1), 'dg', 'end');
  const vz = clamp(vs, -2000, 2000), vyy = cy - sign(vz) * (abs(vz) <= 1000 ? abs(vz) * 0.075 : 75 + (abs(vz) - 1000) * 0.03);
  const vsT = P('M424 82L436 82L448 130V262L436 310H424Z', 'tape') + [500, 1000, 2000].flatMap((s) => [s, -s]).map((s) => { const y = cy - sign(s) * (abs(s) <= 1000 ? abs(s) * 0.075 : 105); return L(425, y, 431, y, 'w1'); }).join('') + L(426, vyy, 458, cy + (vyy - cy) * 0.55, 'gl2') + (abs(vs) >= 200 ? R(429, vyy + (vs < 0 ? 5 : -20), 26, 16, 'boxn') + T(442, vyy + (vs < 0 ? 17 : -8), pad(abs(vs) / 100, 2), 'dg s') : '');
  const hx = (a) => cx + (((a - h + 540) % 360) - 180) * 4.6;
  const hdg = R(112, 366, 220, 34, 'tape') + clip('<rect x="112" y="360" width="220" height="42"/>', range(72).map((i) => i * 5).filter((a) => abs(hx(a) - cx) < 118).map((a) => L(hx(a), 366, hx(a), a % 10 ? 371 : 376, 'w1') + (a % 10 ? '' : T(hx(a), 392, a / 10, 'dt'))).join('')) + L(cx, 356, cx, 377, 'yl');
  const dia = (x, y) => P(`M${n1(x)} ${n1(y)}m-6 0l6 -8l6 8l-6 8z`, 'mag');
  const diaH = (x, y) => P(`M${n1(x)} ${n1(y)}m-8 0l8 -6l8 6l-8 6z`, 'mag');
  const lz = [-70, -35, 35, 70].map((d) => C(cx + d, 342, 3, 'w1')).join('') + L(cx, 334, cx, 350, 'yl') + diaH(cx + clamp(loc, -1, 1) * 70, 342);
  const gz = [-70, -35, 35, 70].map((d) => C(346, cy + d, 3, 'w1')).join('') + L(339, cy, 353, cy, 'yl') + dia(346, cy + clamp(gs, -1, 1) * 70);
  const pad8 = (x, y, w, hh) => R(x, y, w, hh, 'pad', 4);
  return H('att', 'Attitude', att) + H('spd', 'Speed tape', pad8(18, 60, 86, 272) + speed) + H('alt', 'Altitude tape', pad8(356, 60, 62, 272) + altT) + H('vs', 'Vertical speed', pad8(420, 76, 38, 240) + vsT)
    + H('hdg', 'Heading', pad8(106, 356, 232, 50) + hdg) + (ils ? H('ils', 'ILS diamonds', pad8(140, 331, 164, 22) + pad8(336, 112, 19, 168) + lz + gz) : '');
}

// ============================================================================ building blocks for the text column
const LABS = {};
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const ABC = 'ABCDEFGH';
/** a "what would you do?" choice. opts: [text, right?, why]. The reader can try again. */
const ask = (ans, opts) => `<div class="ask">${opts.map(([t, ok], i) => `<button class="ans${i === ans ? (ok ? ' ok' : ' no') : ''}" data-set='{"ans":${i}}'><i>${ABC[i]}</i><span>${t}</span></button>`).join('')}</div>`
  + `<div class="fb${ans < 0 ? '' : opts[ans][1] ? ' ok' : ' no'}" aria-live="polite">${ans < 0 ? '' : opts[ans][2]}</div>`;
/** reveal text for [data-pick]. items: { key: [title, text, tag] } */
const info = (items) => `<div class="info" aria-live="polite">${Object.entries(items).map(([k, [t, d, tag]]) => `<div data-info="${k}"><b>${t}</b>${tag ? `<em>${tag}</em>` : ''}<p>${d}</p></div>`).join('')}</div>`;
const btns = (list, cls = '') => `<div class="btns ${cls}">${list.map(([t, set, glide]) => `<button class="seg" data-set='${JSON.stringify(set)}'${glide ? ' data-glide' : ''}>${t}</button>`).join('')}</div>`;
const slider = (key, a, b, val, label, l, r, step = 1) => `<label class="sl"><span>${label}</span><input type="range" min="${a}" max="${b}" step="${step}" value="${val}" data-bind="${key}" aria-label="${label}" style="--p:${(val - a) / (b - a) * 100}%"><small><i>${l}</i><i>${r}</i></small></label>`;
const read = (x, y, label, val, cls = '', a = 'start') => T(x, y, label, 'lab', a) + T(x, y + 30, val, `${/\d/.test(val) ? 'big' : 'bigw'} ${cls}`, a);
const dyn = (lab, name, cls = '') => `<div data-dyn="${name}" class="${cls}">${LABS[lab][name](LABS[lab].s)}</div>`;
/** one step: words on the left, picture on the right */
const step = (lab, h, p, side = '', cls = '') => {
  const html = `<section class="st" hidden><div class="lab ${cls}" data-lab="${lab}"><div class="say"><h3>${h}</h3><p class="lede">${p}</p>${side}</div><div class="fig" data-dyn="view">${LABS[lab].view(LABS[lab].s)}</div></div></section>`, k = LABS[lab].s.pick;
  return k ? html.replace(`class="hot" data-pick="${k}"`, `class="hot on" data-pick="${k}"`).replace(`data-info="${k}"`, `class="on" data-info="${k}"`) : html;
};

// ============================================================================ 1. PATH
const LADDER = [
  ['med', 'Doctor and classroom', '0 h', 'A medical: Class 2 for private, Class 1 for airlines. Then theory and written exams, before your solo.'],
  ['first', 'First flights', 'with an instructor', 'You fly straight and level at a safe height. The instructor does the take-off and the landing.'],
  ['one', 'One new thing per lesson', 'the circuit', 'Climbs and turns. Slow flight and stalls. Take-offs. Then landings: 50, 100, 150 of them.'],
  ['emer', 'Emergencies', 'before solo', 'The instructor closes the throttle without warning. You practise until the right action is automatic.'],
  ['solo', 'First solo', '15–25 h', 'A calm day. Three good landings. Then the instructor gets out, and you fly one circuit alone.'],
  ['ppl', 'Private licence, PPL', '40–50 h', 'A flight test with an examiner. Now you may fly friends, by day, in good weather. No money.'],
  ['cpl', 'Commercial licence, CPL', '200 h', 'Night, cloud, a harder test. <u>In India: from the DGCA, with Physics and Maths in class 12.</u>'],
  ['type', 'Type rating', '40–50 h simulator', 'Each airliner type has its own course of several weeks: first the classroom, then the full-flight simulator.'],
  ['line', 'Line training', '100+ flights', 'Real flights with passengers. You are the First Officer. A training captain next to you is in command.'],
  ['capt', 'Captain', '3000–5000 h', 'From about 1500 h: the airline licence, ATPL. After 3000 to 5000 h and many checks: captain.'],
];
LABS.ladder = {
  s: { pick: 'med' },
  view(s) {
    const pt = (i) => [66 + i * 43, 452 - i * 43];
    const at = max(0, LADDER.findIndex((l) => l[0] === s.pick));
    const [ax, ay] = pt(at);
    return V(680, 500, 'Ten steps from the classroom to captain', [
      L(30, 476, 650, 476, 'o2'),
      T(34, 52, LADDER[at][2].match(/\d/) ? LADDER[at][2] : LADDER[at][1], LADDER[at][2].match(/\d/) ? 'huge' : 'huge w', 'start'),
      T(36, 80, LADDER[at][2].match(/\d/) ? LADDER[at][1] : LADDER[at][2], 'lab', 'start'),
      poly(LADDER.map((_, i) => pt(i)), 'way', false),
      poly(LADDER.slice(0, at + 1).map((_, i) => pt(i)), 'way done', false),
      LADDER.map(([k, name, hrs], i) => { const [x, y] = pt(i); return hot(k, name, R(x - 20, y - 20, 226, 40, 'hit', 6) + C(x, y, 13, `stop${i < at ? ' done' : ''}`) + T(x, y + 4.5, i + 1, 'stopn') + T(x + 26, y - 1, name, 'rowt', 'start') + T(x + 26, y + 15, hrs, 'rowm', 'start')); }).join(''),
      planeTop(ax - 26, ay - 26, 1.5, 45, 'pl hi'),
    ].join(''));
  },
};

const yoke = (x, y, s, a, cls) => { const d = 'M-55 -36L-62 -8Q-65 14 -44 14L44 14Q65 14 62 -8L55 -36'; return G(`translate(${x} ${y}) scale(${s}) rotate(${a})`, `<g class="yokeb ${cls}"><path class="ya" d="${d}"/><path class="yb" d="${d}"/><rect x="-24" y="0" width="48" height="28" rx="6"/><path class="yc" d="M-12 9H12M-12 19H12"/></g>`); };
LABS.dual = {
  s: { ans: -1, sw: 0 },
  opts: [
    ['Let go, and say “You have control”', true, 'Right. Hands off, and say it out loud. Now both of you know who flies.'],
    ['Keep holding, to help', false, 'No. Two people pull in two directions. One pilot flies, never two.'],
    ['Say nothing and look outside', false, 'No. The instructor must hear that you understood. Say the words.'],
  ],
  ask(s) { return ask(s.ans, this.opts); },
  view(s) {
    const ok = s.ans === 0, win = 'M40 214Q52 66 128 34Q340 8 552 34Q628 66 640 214Z', sm = (g) => g.replace(/<text.*?<\/text>/g, '');
    return V(680, 500, 'Training aircraft with two sets of controls, seen from behind the seats', [
      clip(`<path d="${win}"/>`, R(40, 10, 600, 112, 'dusk') + R(40, 122, 600, 110, 'field') + P('M40 122L110 108L170 118L250 102L330 120L430 106L520 118L590 104L640 114V126H40Z', 'hill') + P('M284 214L334 124H346L396 214Z', 'rw') + P('M340 134V146M340 156V174M340 186V206', 'w2')),
      P(win, 'o'),
      P('M20 226Q340 168 660 226V416Q640 424 610 424H70Q40 424 20 416Z', 'o f'), P('M20 226Q340 168 660 226L652 212Q340 152 28 212Z', 'shade'),
      ['asi', 'ai', 'alt', 'tc', 'hi', 'vsi'].map((k, i) => sm(gauges[k](110 + (i % 3) * 52, 254 + (i > 2 ? 52 : 0), 23, ...[[90], [2, 0], [1800], [0], [90], [0]][i]))).join(''),
      R(300, 232, 84, 30, 'scr', 3), T(342, 252, '118.10', 'mono fg'), R(300, 268, 84, 22, 'scr', 3), R(300, 296, 84, 22, 'scr', 3), R(420, 236, 60, 82, 'o2', 3), L(500, 250, 590, 250, 'o2'), L(500, 264, 590, 264, 'o2'),
      L(162, 356, 518, 356, 'o2 dash'), T(340, 346, 'the two yokes are joined', 'rowm'),
      yoke(162, 380, 1, 0, ok ? '' : 'live'), yoke(518, 380, 1, 0, 'live'),
      T(162, 452, 'YOU', 'lab'), T(518, 452, 'INSTRUCTOR', 'lab'),
      T(162, 479, ok ? '“You have control”' : s.ans < 0 ? 'your hands are on' : s.ans === 1 ? 'still holding' : 'silent', `say1 ${ok ? 'fg' : s.ans > 0 ? 'fa' : 'fd'}`),
      T(518, 479, '“I have control”', 'say1 fg'),
    ].join(''));
  },
};

const LEGS = { climb: 'M490 360H545Q590 360 590 315V175Q590 130 545 130', down: 'M545 130H135', land: 'M135 130Q90 130 90 175V315Q90 360 135 360H200' };
LABS.circuit = {
  s: { pick: 'level' },
  view(s) {
    const on = (k) => (s.pick === k ? 'way now' : 'way thin');
    return V(680, 500, 'The circuit around the airport, seen from above', [
      R(190, 344, 300, 32, 'rw o'), P('M272 360H430', 'w2', 'stroke-dasharray="16 12"'), T(244, 367, '09', 'rwn'), T(458, 367, '27', 'rwn'),
      R(250, 402, 180, 44, 'o2 f', 2), T(340, 429, 'AIRPORT', 'rowm'),
      P(LEGS.climb, on('turn')), P(LEGS.down, on('level')), P(LEGS.land, on('ldg')), P('M200 360H490', s.pick === 'to' ? 'way now' : 'none'),
      T(340, 116, 'DOWNWIND', 'lab'), T(604, 250, 'CROSSWIND', 'lab', 'start').replace('<text', '<text transform="rotate(90 604 250)"').replace('text-anchor="start"', 'text-anchor="middle"'),
      T(76, 250, 'BASE', 'lab').replace('<text', '<text transform="rotate(-90 76 250)"'), T(150, 394, 'FINAL', 'lab'), T(534, 394, 'CLIMB', 'lab'),
      R(196, 178, 288, 118, s.pick === 'stall' ? 'zone now' : 'zone', 4), T(340, 200, 'PRACTICE AREA, HIGH UP', 'lab'),
      P('M222 262Q262 262 282 246Q306 224 322 232Q338 244 346 266Q360 284 386 262Q400 250 458 250', s.pick === 'stall' ? 'way now' : 'way thin'),
      s.pick === 'stall' ? T(300, 222, 'too slow', 'rowm fa') + T(410, 284, 'recover', 'rowm fg') : '',
      `<g>${CALM ? '' : `<animateMotion dur="16s" repeatCount="indefinite" rotate="auto" path="M200 360H545Q590 360 590 315V175Q590 130 545 130H135Q90 130 90 175V315Q90 360 135 360Z"/>`}${planeTop(CALM ? 340 : 0, CALM ? 130 : 0, 1.5, 90, 'pl hi')}</g>`,
    ].join(''));
  },
};

LABS.sudden = {
  s: { ans: -1 },
  opts: [
    ['Nose down. Keep the speed. Fly to a field.', true, 'Right. Fly first. You practise this until you do it without thinking. The radio can wait.'],
    ['Call for help on the radio', false, 'Not first. While you talk, nobody flies. The speed drops and the wing stalls.'],
    ['Pull up to stay high', false, 'No. Without power, nose up makes you slow. Then the wing stops flying.'],
  ],
  ask(s) { return ask(s.ans, this.opts); },
  view(s) {
    const a = s.ans, path = ['M196 158Q250 160 300 200L520 398Q540 414 566 416', 'M196 158Q300 160 336 232Q356 290 360 418', 'M196 150Q262 118 296 96Q330 80 344 130Q362 230 366 418'][a];
    return V(680, 500, 'Aircraft with a stopped engine above fields', [
      P('M0 420H680', 'o'), R(500, 412, 150, 8, 'o fgreen'), T(575, 446, 'OPEN FIELD', 'lab'),
      range(14).map((i) => P(`M${60 + i * 26} 420q5 -${14 + (i * 7) % 11} 10 0`, 'o2')).join(''), T(240, 446, 'TREES', 'lab'),
      path ? P(path, a === 0 ? 'way now' : 'way bad') : P('M210 160H640', 'way thin'),
      G(`translate(140 156) rotate(${a === 0 ? 7 : a === 2 ? -16 : 0}) scale(.42)`, cessnaSide({ stop: true })),
      a > 0 ? P(`M${a === 1 ? 360 : 366} 418m-9 -9l18 18m0 -18l-18 18`, 'red') : '',
      read(40, 44, 'ENGINE', 'STOPPED', 'fr'), read(230, 44, 'SPEED', a < 0 ? '75\u00a0kt' : a === 0 ? '68\u00a0kt' : '48\u00a0kt', a > 0 ? 'fr' : a === 0 ? 'fg' : ''), read(390, 44, 'WING', a > 0 ? 'STALLED' : 'FLYING', a > 0 ? 'fr' : 'fg'),
    ].join(''));
  },
};

LABS.sim = {
  s: { sc: 0, t: 0, dx: 0, dy: 0, a: 0 },
  tick(s, dt) {
    if (CALM) { Object.assign(s, [{ a: 0, dy: 0 }, { a: -5, dy: 0 }, { a: 6, dy: 4 }, { a: -9, dy: -10 }][s.sc]); return false; }
    s.t += dt; const t = s.t, w = [0.5, 0.8, 1, 1][s.sc];
    const goal = [
      { a: -3 + 1.5 * sin(t * 0.8), dx: 0, dy: 3 * sin(t * 0.7) },
      { a: -4 + sin(t * 1.4) * 1.5 + sin(t * 21) * 0.5, dx: sin(t * 23) * 1.2, dy: 2 * sin(t * 1.3) },
      { a: 5 + sin(t * 1.1) * 3, dx: 8 * sin(t * 0.9), dy: 4 * sin(t * 1.2) },
      { a: sin(t * 2.1) * 7 + sin(t * 3.7) * 3, dx: 9 * sin(t * 1.7), dy: 17 * sin(t * 2.6) + 6 * sin(t * 5.1) },
    ][s.sc];
    const k = 1 - Math.exp(-dt * 6 * w);
    for (const q in goal) s[q] += (goal[q] - s[q]) * k;
    return true;
  },
  view(s) {
    const cx = 330, cy = 306, rot = (x, y) => { const c = cos(s.a * RAD), n = sin(s.a * RAD); return [cx + s.dx + x * c - y * n, cy + s.dy + x * n + y * c]; };
    const legs = [[-170, -116], [-66, -116], [-66, 0], [66, 0], [66, 116], [170, 116]].map(([b, t]) => { const q = rot(t, 0), p = [cx + b, 440], m = [p[0] + (q[0] - p[0]) * 0.55, p[1] + (q[1] - p[1]) * 0.55]; return L(p[0], p[1], q[0], q[1], 'leg1') + L(p[0], p[1], m[0], m[1], 'leg2') + C(p[0], p[1], 5, 'o f') + C(q[0], q[1], 4, 'o f'); }).join('');
    const msg = [['FLIGHT', 'NORMAL', 'fg'], ['ENG 1', 'FIRE', 'fr'], ['ENG 1', 'FAIL', 'fa'], ['WINDSHEAR', 'AHEAD', 'fr']][s.sc];
    return V(680, 500, 'Full-flight simulator on six moving legs', [
      L(40, 446, 640, 446, 'o'), range(30).map((i) => L(44 + i * 20, 456, 54 + i * 20, 446, 'o2')).join(''),
      legs,
      G(`translate(${n1(cx + s.dx)} ${n1(cy + s.dy)}) rotate(${n1(s.a)})`, [
        R(-134, -12, 268, 12, 'o f', 2),
        P('M-130 -12L-130 -150Q-130 -166 -114 -166L10 -166Q30 -196 74 -196Q150 -190 156 -106Q156 -50 128 -12Z', 'o f'),
        P('M10 -166Q0 -90 14 -12M28 -176Q18 -90 30 -12', 'o2'), P('M-60 -12L-60 -102L-24 -102L-24 -12', 'o2'), C(-32, -56, 2.5, 'o2'),
        P('M-130 -132H4M-130 -40H-60M-24 -40H8', 'o2'), P('M74 -196Q56 -104 76 -12M116 -178Q104 -100 112 -12', 'o2'),
        T(-68, -116, 'COCKPIT', 'rowm'),
      ].join('')),
      P('M40 446V210H118M40 250H118M60 210V446M100 250V446', 'o2'), T(80, 198, 'BRIDGE', 'lab'), T(330, 484, 'SIX MOVING LEGS', 'lab'),
      R(500, 28, 152, 74, 'scr', 6), T(516, 58, msg[0], `mono ${msg[2]}`, 'start'), T(516, 84, msg[1], `mono ${msg[2]}`, 'start'),
    ].join(''));
  },
};

const CAN = [[0, 'Fly with an instructor', 'day one'], [15, 'Fly one circuit alone', '15–25 h'], [40, 'Fly friends, by day, good weather', '40–50 h'], [200, 'Fly for money', '200 h'], [250, 'Second pilot in an airliner', '200 h + type rating'], [1500, 'Get the airline licence, ATPL', '1500 h'], [3000, 'Be the captain', '3000–5000 h']];
LABS.hours = {
  s: { v: 0 },
  view(s) {
    const h = round(5000 * (s.v / 100) ** 3), X = (q) => 40 + q / 5000 * 600;
    return V(680, 500, 'What a pilot may do after a number of flight hours', [
      T(38, 78, h, 'giant', 'start'), T(40, 104, 'FLIGHT HOURS', 'lab', 'start'),
      CAN.map(([q, t, hh], i) => { const on = h >= q, y = 146 + i * 38; return L(40, y + 20, 640, y + 20, 'o3') + C(52, y, 7, on ? 'lamp on' : 'lamp') + T(74, y + 5, t, on ? 'row on' : 'row', 'start') + T(640, y + 5, hh, on ? 'mono fg' : 'mono fd', 'end'); }).join(''),
      R(40, 440, 600, 12, 'bar', 2), R(40, 440, X(h) - 40, 12, 'bar on', 2),
      [200, 1500, 3000, 5000].map((q) => L(X(q), 436, X(q), 456, 'w1') + T(X(q), 474, q, 'rowm', q ? (q === 5000 ? 'end' : 'middle') : 'start')).join(''), T(640, 428, 'true scale', 'rowm', 'end'),
    ].join(''));
  },
};

// ============================================================================ 2. SAFE
const LAYERS = [
  ['Two pilots', 'One flies. The other checks every action and calls out every error. Each can fly the aircraft alone.'],
  ['Checklists', 'First the actions from memory, a “flow”. Then the checklist. A captain with 20 000 hours reads it.'],
  ['Standard words', 'Every airline pilot works in the same way. Two strangers can fly together safely on day one.'],
  ['Simulator checks', 'Every 6 months, for the whole career: engine failures, fires, go-arounds. If you fail, you do not fly.'],
  ['Spare systems', 'Two engines: it can take off and climb on one. Three hydraulic systems. Several computers and generators.'],
  ['Spoken warnings', 'The aircraft tells you: too low, “PULL UP”. Too slow, “STALL”. Another aircraft, “TRAFFIC”. Also windshear.'],
  ['Air traffic control', 'Controllers keep aircraft apart. Nobody enters a runway, takes off or lands without a clearance.'],
  ['Safety margins', 'Extra fuel. Extra speed above the stall. Weather limits. Maximum duty hours, so that pilots are not tired.'],
  ['Go-around rule', 'Not stable at 1000 feet? You go around. Nobody is punished for a go-around.'],
  ['Every accident studied', 'The result is public, and the procedures change for everyone. Aviation learns from each error only once.'],
];
const THREATS = [['A switch is forgotten', [0, 1]], ['An engine stops', [3, 4]], ['Too low on approach', [0, 5, 8]], ['Another aircraft is near', [5, 6]]];
LABS.layers = {
  s: { t: 0, off: '', pick: '', run: 0 },
  at: (s) => { const c = THREATS[s.t][1].filter((i) => !s.off.includes(i)); return c.length ? c[0] : 10; },
  do: {
    threat: (s, a) => ({ t: +a, off: '', pick: '', run: s.run + 1 }),
    cut: (s, a) => ({ off: s.off + a, pick: '', run: s.run + 1 }),
    reset: (s) => ({ off: '', pick: '', run: s.run + 1 }),
    see: (s, a) => ({ pick: a }),
  },
  msg(s) {
    const hit = this.at(s), i = s.pick === '' ? hit : +s.pick;
    if (i === 10) return `<div class="info solo"><div class="on"><b class="fr">Through every layer</b><p>You had to remove ${s.off.length} layers first. In real life all of them are there, on every flight.</p></div></div><button class="btn ghost sm" data-do="reset">Put the layers back</button>`;
    return `<div class="info solo"><div class="on"><b>${i + 1}. ${LAYERS[i][0]}</b>${i === hit ? '<em class="fg">Caught here</em>' : ''}<p>${LAYERS[i][1]}</p></div></div>${i === hit ? `<button class="btn ghost sm" data-do="cut" data-arg="${i}">Take this layer away</button>` : ''}`;
  },
  threats: (s) => `<div class="btns two">${THREATS.map((t, i) => `<button class="seg${i === s.t ? ' on' : ''}" data-do="threat" data-arg="${i}">${t[0]}</button>`).join('')}</div>`,
  view(s) {
    const hit = this.at(s), px = (i) => 104 + i * 50, end = hit === 10 ? 632 : px(hit) + 6;
    return V(680, 500, 'Ten safety layers. The error stops at the first layer that can catch it.', [
      T(56, 196, 'ERROR', 'lab fr'), T(640, 158, 'ACCIDENT', `lab ${hit === 10 ? 'fr' : ''}`), R(612, 170, 56, 90, hit === 10 ? 'crash on' : 'crash', 4), P('M626 201l28 28m0 -28l-28 28', hit === 10 ? 'red' : 'o2'),
      `<g class="trace" style="--n:${s.run}"><line x1="40" y1="215" x2="${end}" y2="215"/></g>`,
      LAYERS.map(([name], i) => {
        const x = px(i), job = THREATS[s.t][1].includes(i), off = s.off.includes(i), sel = s.pick === '' ? i === hit : +s.pick === i;
        const plate = `M${x} 128L${x + 24} 98L${x + 24} 302L${x} 332Z`, hole = `M${x + 12} 190a7 26 0 1 0 0.010 0Z`;
        return `<g class="hot plate${off ? ' off' : ''}${job ? ' job' : ''}${i === hit ? ' hit' : ''}${sel ? ' on' : ''}" data-do="see" data-arg="${i}" tabindex="0" role="button" aria-label="${name}">${R(x - 8, 90, 42, 340, 'hit')}<path fill-rule="evenodd" d="${plate}${job && !off ? '' : hole}" class="pt"/>${T(x + 12, 122, i + 1, 'pn')}<text class="pname" transform="translate(${x + 14} 350) rotate(52)">${name}</text></g>`;
      }).join(''),
      `<g class="shot" style="--to:${end - 40}px"><circle cx="40" cy="215" r="8"/></g>`,
    ].join(''));
  },
};

const CALLS = [[0, '', '', 'Drag the slider. The aircraft speeds up on the runway.'], [40, 'pm', 'V1', '<b>“V1”</b> The decision speed. From now on we continue, even if an engine fails.'], [50, 'pm', 'Rotate', '<b>“Rotate”</b> Fast enough. The pilot flying pulls back gently.'], [66, 'pm', 'Positive climb', '<b>“Positive climb”</b> The instruments show that we really go up.'], [76, 'pf', 'Gear up', '<b>“Gear up”</b> The pilot flying orders it. The pilot monitoring moves the lever.']];
LABS.takeoff = {
  s: { v: 0 },
  at: (s) => CALLS.filter((c) => s.v >= c[0]).length - 1,
  note(s) { const i = this.at(s); return `<div class="info solo"><div class="on"><p>${CALLS[i][3]}</p></div></div>`; },
  view(s) {
    const i = this.at(s), v = s.v / 100;
    const pos = (q) => [104 + q * 500, q < 0.55 ? 396 : 396 - ((q - 0.55) * 26) ** 2 * 1.65];
    const [x, y] = pos(v), pitch = v < 0.5 ? 0 : clamp((v - 0.5) * 150, 0, 15);
    const kt = round(v < 0.5 ? sqrt(v / 0.5) * 138 : 138 + (v - 0.5) * 34);
    const who = (k, x0, name, job) => { const on = CALLS[i][1] === k; return R(x0, 26, 300, 92, on ? 'crew on' : 'crew', 4) + T(x0 + 18, 52, name, 'lab', 'start') + T(x0 + 18, 74, job, 'rowm', 'start') + (on ? T(x0 + 18, 104, `“${CALLS[i][2]}”`, 'say2 fg', 'start') : ''); };
    return V(680, 500, 'Take-off with the standard callouts', [
      who('pf', 24, 'PILOT FLYING', 'flies the aircraft'), who('pm', 356, 'PILOT MONITORING', 'checks everything'),
      L(20, 400, 660, 400, 'o'), R(40, 401, 380, 9, 'rw o'), poly(range(41).map((q) => pos(q / 40)), 'way thin', false),
      CALLS.slice(1).map(([q, , t], j) => { const [px, py] = pos(q / 100); const c = i > j ? 'rowt fg' : 'rowt'; return C(px, py + 4, 5, i > j ? 'lamp on' : 'lamp') + (j < 2 ? L(px, 412, px, 434, 'o2') + T(px, 452, t, c) : T(px + 16, py + 14, t, c, 'start')); }).join(''),
      G(`translate(${n1(x)} ${n1(y)}) rotate(${-n1(pitch)}) scale(1.05)`, a320Side(i < 4)),
      read(24, 160, 'SPEED', `${kt}\u00a0kt`),
      read(180, 160, 'GEAR', i < 4 ? 'DOWN' : 'UP', 'fg'),
    ].join(''));
  },
};

const SPARE = {
  eng: ['Engines', 2, 'One engine fails? It can still take off and climb on the other one.'],
  hyd: ['Hydraulics', 3, 'Oil under pressure moves the flaps, gear and tail. Three systems. One is lost, two still work.'],
  cmp: ['Flight computers', 7, 'Several computers do the same job and check each other. One stops, another takes over.'],
  gen: ['Generators', 3, 'One on each engine, one in the tail unit (APU). Any of them keeps the screens alive.'],
  ins: ['Screens', 6, 'One screen goes dark? Its picture moves to the next screen.'],
  crew: ['Pilots', 2, 'One pilot is ill? Each can fly the aircraft alone.'],
};
LABS.spares = {
  s: { pick: 'eng' },
  view(s) {
    const st = (k) => (s.pick === k ? 'bad' : ''), good = (k) => (s.pick === k ? 'good' : '');
    const label = (k, x, y, a, lx, ly) => { const [name, n] = SPARE[k]; const w = n * 17; const x0 = a === 'end' ? x - w : x; return hot(k, name, R(a === 'end' ? x - 116 : x - 12, y - 22, 134, 54, 'hit', 6) + P(`M${a === 'end' ? x + 8 : x - 8} ${y + 8}L${lx} ${ly}`, 'o2 lead') + T(x, y, name, 'rowt', a) + range(n).map((i) => R(x0 + i * 17, y + 10, 13, 13, `pip ${s.pick === k ? (i ? 'good' : 'bad') : ''}`, 2)).join('')); };
    return V(680, 500, 'Airbus A320 from above with its spare systems', [
      G('translate(340 34) scale(1.16)', a320Top({ e1: st('eng'), e2: good('eng') })
        + (s.pick === 'hyd' ? P('M-4 60V340M-4 150L-150 208M-4 330L-56 346', 'pipe bad') + P('M0 60V340M0 156L150 212M0 334L56 350', 'pipe good') + P('M4 60V340M4 144L140 194M4 326L54 342', 'pipe good') : '')
        + (s.pick === 'cmp' ? range(7).map((i) => R(-12 + (i % 2) * 13, 46 + (i >> 1) * 13, 10, 10, i ? 'pip good' : 'pip bad', 1)).join('') : '')
        + (s.pick === 'gen' ? C(-57, 128, 8, 'pip bad') + C(57, 128, 8, 'pip good') + C(0, 352, 7, 'pip good') : '')
        + (s.pick === 'ins' || s.pick === 'crew' ? range(SPARE[s.pick][1]).map((i, _, a) => R((i - a.length / 2) * (s.pick === 'ins' ? 5.6 : 14) + 0.5, 30, s.pick === 'ins' ? 4.600 : 11, s.pick === 'ins' ? 5 : 11, i ? 'pip good' : 'pip bad', s.pick === 'ins' ? 0.5 : 5)).join('') : '')),
      label('crew', 150, 58, 'end', 326, 74), label('ins', 530, 58, 'start', 354, 72), label('cmp', 530, 150, 'start', 356, 112),
      label('eng', 120, 150, 'end', 262, 176), label('hyd', 120, 394, 'end', 314, 350), label('gen', 530, 394, 'start', 348, 440),
      T(340, 490, 'ONE OF THEM FAILED.  STILL FLYING.', 'lab fg'),
    ].join(''));
  },
};

LABS.margins = {
  s: { pick: 'fuel', u: 0 },
  ctl: (s) => (s.pick === 'fuel' ? slider('u', 0, 100, s.u, 'Fly the route', 'take-off', 'landed') : ''),
  view(s) {
    if (s.pick === 'speed') {
      const X = (v) => 60 + (v - 30) * 9.4;
      return V(680, 500, 'Speed margin above the stall', [
        T(340, 70, 'CESSNA 172, FULL FLAPS, ON APPROACH', 'lab'), G('translate(389 190) rotate(-4) scale(.5)', cessnaSide()),
        R(X(30), 270, X(40) - X(30), 34, 'zr'), R(X(40), 270, X(65) - X(40), 34, 'zg'), R(X(65), 270, X(90) - X(65), 34, 'zd'),
        [30, 40, 50, 60, 70, 80, 90].map((v) => L(X(v), 304, X(v), 312, 'w1') + T(X(v), 330, v, 'rowm')).join(''),
        T((X(30) + X(40)) / 2, 292, 'STALL', 'lab nh'), T((X(40) + X(65)) / 2, 292, 'MARGIN', 'lab nh'), P(`M${X(65)} 262l-8 -14h16z`, 'sel'), L(X(65), 262, X(65), 310, 'cy'),
        read(X(65) - 32, 366, 'APPROACH SPEED', '65\u00a0kt', 'fc'), read(X(40) - 60, 366, 'WING STOPS FLYING', '40\u00a0kt', 'fr'),
      ].join(''));
    }
    if (s.pick === 'wx') return V(680, 500, 'Weather limits', [
      P('M20 90Q60 60 110 78Q150 46 210 70Q270 44 330 72Q390 46 440 74Q510 50 560 78Q620 62 660 92L660 190Q620 210 570 194Q500 214 440 196Q380 214 320 196Q250 214 200 196Q140 212 90 196Q50 206 20 190Z', 'cloud'), T(120, 140, 'CLOUD', 'lab nh'),
      L(20, 430, 660, 430, 'o'), R(430, 431, 220, 9, 'rw o'), T(540, 464, 'RUNWAY', 'lab'),
      P('M150 118L470 424', 'way thin'), P('M308 268Q350 306 390 290Q450 262 520 170', 'way now'), L(60, 268, 640, 268, 'lim'), T(640, 258, 'MINIMUM HEIGHT', 'lab fa', 'end'),
      G('translate(306 262) rotate(8) scale(.9)', a320Side(true)),
      T(532, 214, 'runway not seen:', 'rowm', 'start'), T(532, 232, 'go around', 'rowm fg', 'start'), T(440, 372, 'runway seen: land', 'rowm', 'start'),
    ].join(''));
    if (s.pick === 'rest') return V(680, 500, 'Duty and rest in one day', [
      arc(340, 240, 150, 0, 359.9, 'ring'), arc(340, 240, 150, 90, 270, 'ring work'), arc(340, 240, 150, 285, 435, 'ring rest'),
      range(24).map((i) => { const p = pol(340, 240, 172, i * 15), q = pol(340, 240, i % 6 ? 178 : 184, i * 15), n = pol(340, 240, i % 12 ? 212 : 202, i * 15); return L(p[0], p[1], q[0], q[1], 'w1') + (i % 6 ? '' : T(n[0], n[1] + 5, `${pad(i, 2)}:00`, 'rowm')); }).join(''),
      T(340, 220, 'DUTY', 'lab fa'), T(340, 244, 'has a maximum', 'rowm'), T(340, 282, 'REST', 'lab fg'), T(340, 306, 'is the law', 'rowm'),
    ].join(''));
    const u = s.u / 100, a = [90, 190], b = [400, 120], c = [590, 220], k = 0.62, e = 0.85;
    const f = u * e, p = f < k ? [a[0] + (b[0] - a[0]) * f / k, a[1] + (b[1] - a[1]) * f / k] : [b[0] + (c[0] - b[0]) * (f - k) / (e - k), b[1] + (c[1] - b[1]) * (f - k) / (e - k)];
    const ang = f < k ? 77 : 118;
    return V(680, 500, 'Fuel for the flight, for a second airport and 30 minutes more', [
      P(`M${a}L${b}L${c}`.replace(/,/g, ' '), 'way thin'), [a, b, c].map(([x, y], i) => C(x, y, 9, i === 1 && f >= k * 0.8 ? 'lamp bad' : 'lamp on')).join(''),
      T(a[0], a[1] + 48, 'TAKE-OFF', 'lab'), T(b[0], b[1] - 42, 'DESTINATION', 'lab'), T(b[0], b[1] - 22, f >= k * 0.8 ? 'runway closed' : 'open', `rowm ${f >= k * 0.8 ? 'fr' : 'fg'}`), T(c[0], c[1] + 34, 'SECOND AIRPORT', 'lab'),
      planeTop(p[0], p[1], 1.8, ang, 'pl hi'),
      T(60, 318, 'FUEL IN THE TANKS', 'lab', 'start'),
      R(60, 334, 560, 48, 'tank'),
      [[0, 1 - e, 'fu3'], [1 - e, 1 - k, 'fu2'], [1 - k, 1, 'fuel']].map(([q0, q1, c]) => (1 - f > q0 ? R(60 + q0 * 560, 334, (min(q1, 1 - f) - q0) * 560, 48, c) : '')).join(''),
      [1 - k, 1 - e].map((q) => L(60 + q * 560, 326, 60 + q * 560, 390, 'w1')).join(''),
      T(60 + (1 - k / 2) * 560, 412, 'the flight', 'rowm'), T(60 + ((1 - k) + (1 - e)) / 2 * 560, 412, 'second airport', 'rowm'), T(60 + (1 - e) / 2 * 560, 412, '30 min', 'rowm fg'),
      T(340, 456, u > 0.985 ? 'LANDED, WITH 30 MINUTES OF FUEL LEFT' : '', 'lab fg'),
    ].join(''));
  },
};

LABS.captain = {
  s: { ans: -1 },
  opts: [
    ['Straight through. We are late.', false, 'No. Late is only late. Inside that storm all your layers are under attack at once.'],
    ['Turn early. Go around it.', true, 'Right. Think ahead and make the safe decision. That is the job, more than moving the stick.'],
    ['Wait, and hope that it moves', false, 'Hope is not a plan. The captain decides early, while there is still space.'],
  ],
  ask(s) { return ask(s.ans, this.opts); },
  view(s) {
    const cx = 340, cy = 440, blob = (x, y, k, cls) => P(`M${x - 70 * k} ${y}Q${x - 78 * k} ${y - 38 * k} ${x - 36 * k} ${y - 44 * k}Q${x - 10 * k} ${y - 70 * k} ${x + 26 * k} ${y - 46 * k}Q${x + 74 * k} ${y - 40 * k} ${x + 66 * k} ${y + 2 * k}Q${x + 60 * k} ${y + 40 * k} ${x + 14 * k} ${y + 38 * k}Q${x - 58 * k} ${y + 44 * k} ${x - 70 * k} ${y}Z`, cls);
    return V(680, 500, 'Navigation display with a storm on the route', [
      R(70, 14, 540, 472, 'scr', 14),
      clip('<rect x="70" y="14" width="540" height="472" rx="14"/>', blob(350, 236, 1.35, 'wx1') + blob(352, 238, 0.95, 'wx2') + blob(354, 238, 0.55, 'wx3') + arc(cx, cy, 370, -50, 50, 'w1') + arc(cx, cy, 190, -70, 70, 'w1 dash')
        + range(21).map((i) => { const a = (i - 10) * 5, p = pol(cx, cy, 370, a), q = pol(cx, cy, i % 2 ? 376 : 382, a), n = pol(cx, cy, 396, a); return L(p[0], p[1], q[0], q[1], 'w1') + (i % 2 ? '' : T(n[0], n[1] + 4, pad(((9 + (i - 10) / 2) + 36) % 36, 2), 'dt')); }).join('')),
      P(`M${cx} ${cy - 24}V112`, s.ans === 0 ? 'way bad' : 'way thin'), s.ans === 1 ? P(`M${cx} ${cy - 24}V390Q340 350 300 326L206 262Q184 244 192 216L212 160Q220 146 246 138L340 112`, 'way now') : '',
      s.ans === 2 ? T(340, 330, '?', 'huge fa') : '',
      C(cx, 112, 5, 'mag'), T(cx + 14, 118, 'AIRPORT', 'mono fm', 'start'), planeTop(cx, cy, 2, 0, 'pl yel'), T(464, 230, 'STORM', 'lab fr', 'start'), T(92, 42, 'GS 420', 'mono', 'start'), T(588, 42, '38 NM', 'mono', 'end'),
    ].join(''));
  },
};

// ============================================================================ 3. HABITS
const ORDER = [['Navigate', 'Where am I going?'], ['Aviate', 'Attitude, speed, height'], ['Communicate', 'Now talk']];
LABS.order = {
  s: { n: 0, bad: -1 },
  do: { tap: (s, a) => { const want = [1, 0, 2][s.n]; return +a === want ? { n: s.n + 1, bad: -1 } : { bad: +a }; }, again: () => ({ n: 0, bad: -1 }) },
  msg(s) {
    const m = !s.n && s.bad < 0 ? ['', 'Tap the three jobs in the right order.'] : s.bad >= 0 ? ['no', s.n === 0 ? (s.bad === 2 ? 'The radio can wait. Nobody is flying the aircraft.' : 'Not yet. A route does not help if you lose control.') : 'Not yet. First know where you go.']
      : [['', ''], ['ok', 'Yes. The aircraft is level again. What is second?'], ['ok', 'Good. Now you know where you go.'], ['ok', 'Always in this order. In many accidents the crew worked on a small problem and nobody flew.']][s.n];
    return `<div class="fb ${m[0]}" aria-live="polite">${m[1]}</div>${s.n === 3 ? '<button class="btn ghost sm" data-do="again">Do it again</button>' : ''}`;
  },
  view(s) {
    const tile = (i, art) => { const x = 20 + i * 220, want = [1, 0, 2].indexOf(i), done = s.n > want; return `<g class="hot tile${done ? ' done' : ''}${s.bad === i ? ' bad' : ''}" data-do="tap" data-arg="${i}" tabindex="0" role="button" aria-label="${ORDER[i][0]}">${R(x, 70, 200, 330, 'tl', 4)}${art(x + 100)}${T(x + 100, 322, ORDER[i][0].toUpperCase(), 'ttl')}${T(x + 100, 350, ORDER[i][1], 'rowm')}${done ? C(x + 100, 376, 13, 'stop done') + T(x + 100, 380.5, want + 1, 'stopn') : C(x + 100, 376, 13, 'stop')}</g>`; };
    const ok1 = s.n > 0, ok2 = s.n > 1, ok3 = s.n > 2;
    return V(680, 500, 'Three jobs of the pilot', [
      T(340, 40, ok3 ? 'EVERYTHING UNDER CONTROL' : ok1 ? 'AIRCRAFT STABLE' : 'NOSE DROPPING.  BANK 35°.  RADIO CALLING.', `lab ${ok1 ? 'fg' : 'fa'}`),
      tile(0, (x) => R(x - 76, 104, 152, 152, 'scr', 6) + clip(`<rect x="${x - 76}" y="104" width="152" height="152"/>`, arc(x, 236, 104, -46, 46, 'w1') + arc(x, 236, 54, -60, 60, 'w1 dash') + P(`M${x} 224L${x + 4} 186L${x + 40} 148`, ok2 ? 'way done' : 'way thin') + C(x + 40, 148, 4, 'mag')) + planeTop(x, 234, 1.2, ok2 ? 6 : 0, 'pl yel') + (ok2 ? '' : T(x - 40, 140, '?', 'big fa'))),
      tile(1, (x) => gauges.ai(x, 180, 74, ok1 ? 0 : -12, ok1 ? 0 : 35)),
      tile(2, (x) => R(x - 80, 118, 160, 124, 'scr', 6) + T(x - 64, 146, 'COM 1', 'lab', 'start') + T(x, 184, '118.10', 'freq') + range(9).map((i) => { const h = [6, 14, 24, 12, 30, 18, 26, 10, 5][i] * (ok3 ? 0.25 : 1); return L(x - 48 + i * 12, 214 - h / 2, x - 48 + i * 12, 214 + h / 2, ok3 ? 'cgl' : 'cam'); }).join('')),
      T(340, 446, ok3 ? '' : `TAP WHAT YOU DO ${['FIRST', 'SECOND', 'THIRD'][s.n] || ''}`, 'lab fc'),
    ].join(''));
  },
};

const SCAN = ['att', 'spd', 'att', 'alt', 'att', 'hdg'];
const SPOT = { att: [222, 196, 'Attitude'], spd: [50, 150, 'Speed'], alt: [388, 150, 'Altitude'], hdg: [222, 383, 'Heading'] };
LABS.scan = {
  s: { n: 0, bad: 0, auto: 0, t: 0 },
  do: { hit: (s, a) => (s.n > 5 ? { n: a === 'att' ? 1 : 0, auto: 0 } : a === SCAN[s.n] ? { n: s.n + 1, bad: 0, auto: 0 } : { bad: 1, auto: 0 }), show: () => ({ n: 0, bad: 0, auto: 1, t: 0 }) },
  tick(s, dt) { if (!s.auto) return false; s.t += dt; if (s.t > 0.8) { s.t = 0; s.n = s.n >= 6 ? 0 : s.n + 1; } return true; },
  msg(s) { return `<div class="fb ${s.bad ? 'no' : s.n > 5 ? 'ok' : ''}" aria-live="polite">${s.bad ? 'Go back to the pink ring. Attitude comes between all the others.' : s.n > 5 ? 'That is one scan. Do it again every few seconds. On the approach add: outside, PAPI, speed.' : `Look at: <b>${SPOT[SCAN[s.n]][2]}</b>`}</div>`; },
  view(s) {
    const box = { att: [112, 66, 220, 260], spd: [18, 60, 86, 272], alt: [356, 60, 104, 272], hdg: [106, 356, 232, 50] };
    return V(680, 500, 'Primary flight display with the scan path', G('translate(100 24) scale(1.07)', pfd({ ils: false, p: 2.5, v: 135, alt: 3000, vs: 0 })
      + SCAN.slice(0, s.n).map((k, i) => (i ? L(SPOT[SCAN[i - 1]][0], SPOT[SCAN[i - 1]][1], SPOT[k][0], SPOT[k][1], 'eye') : '')).join('')
      + (s.n && s.n < 7 ? C(SPOT[SCAN[s.n - 1]][0], SPOT[SCAN[s.n - 1]][1], 9, 'eyed') : '')
      + (s.n < 6 ? R(...box[SCAN[s.n]], 'next', 4) : '')
      + Object.entries(box).map(([k, b]) => `<g class="hot plain" data-do="hit" data-arg="${k}" tabindex="0" role="button" aria-label="${SPOT[k][2]}">${R(...b, 'hit', 4)}</g>`).join('')));
  },
};

const FLOW = ['Fuel pump', 'Beacon', 'Strobes', 'Landing lights', 'Flaps', 'Trim'];
LABS.flow = {
  s: { r: 0, fix: 0 },
  do: { next: (s) => (s.r === 3 && !s.fix ? { fix: 1 } : { r: min(6, s.r + 1) }), again: () => ({ r: 0, fix: 0 }) },
  msg(s) {
    const miss = s.r === 3 && !s.fix;
    return `<ol class="chk">${FLOW.map((f, i) => `<li class="${i < s.r ? (i === 2 && miss ? 'bad' : 'ok') : i === s.r ? 'cur' : ''}"><span>${f}</span><i></i><b>${i < s.r ? (i === 2 && miss ? 'OFF' : i > 3 ? 'SET' : 'ON') : '···'}</b></li>`).join('')}</ol>
<div class="fb ${miss ? 'no' : s.r === 6 ? 'ok' : ''}">${miss ? 'The checklist caught it. Your hand forgot this one.' : s.r === 6 ? 'Nothing forgotten. Flow first, then checklist.' : ''}</div>
<button class="btn ghost sm" data-do="${s.r === 6 ? 'again' : 'next'}">${miss ? 'Switch it on' : s.r === 6 ? 'Do it again' : 'Read the next line'}</button>`;
  },
  view(s) {
    const pos = [[130, 170], [250, 170], [370, 170], [490, 170], [490, 350], [250, 350]];
    return V(680, 500, 'Panel with the flow path and one forgotten switch', [
      P('M40 96Q340 60 640 96L640 450L40 450Z', 'o f'), T(340, 116, 'BEFORE TAKE-OFF', 'lab'),
      P('M96 170H336', 'way now'), P('M404 170H456Q560 170 560 260Q560 350 500 350H290', 'way now'), P('M336 170Q370 130 404 170', 'way thin'),
      pos.map(([x, y], i) => {
        const miss = i === 2 && !s.fix, on = !miss, look = i === s.r - 1 || (s.r === 0 && false);
        const art = i < 4 ? R(x - 17, y - 30, 34, 60, `rock ${on ? 'on' : miss && s.r >= 3 ? 'bad' : ''}`, 5) + (on ? R(x - 11, y - 24, 22, 24, 'rk', 3) : R(x - 11, y, 22, 24, 'rk', 3)) : i === 4 ? R(x - 9, y - 36, 18, 72, 'slot', 4) + R(x - 22, y - 34, 44, 14, 'knob', 3) + T(x - 30, y - 22, 'UP', 'rowm', 'end') + T(x - 30, y + 34, '30°', 'rowm', 'end') : R(x - 15, y - 34, 30, 68, 'slot', 6) + range(6).map((j) => L(x - 12, y - 25 + j * 10, x + 12, y - 25 + j * 10, 'o2')).join('') + P(`M${x + 21} ${y}l9 -5v10z`, 'ylf');
        return (look ? R(x - 40, y - 48, 80, 124, 'next', 4) : '') + art + T(x, y + 62, FLOW[i], `rowt ${miss && s.r >= 3 ? 'fr' : ''}`);
      }).join(''),
    ].join(''));
  },
};

LABS.early = {
  s: { d: 12 },
  view(s) {
    const d = s.d / 100, X0 = 50, W = 580, dx = 0.12 + d * 0.5, A = dx * 210, k = 5.2 - d * 4.2, w = 9 + d * 5;
    const y = (x) => (x < dx ? -x * 210 : -A * cos((x - dx) * w) * Math.exp(-(x - dx) * k) - (x - dx) * 40 * Math.exp(-(x - dx) * 14));
    const pts = range(121).map((i) => [X0 + i / 120 * W, 270 + y(i / 120) * 0.98]);
    const end = pts[120], off = abs(y(1)) > 12;
    const f = pts[104], g = pts[106];
    return V(680, 500, 'Flight path to the runway with an early or a late correction', [
      P('M40 270H470', 'w2 dash'), P('M470 236H660V304H470Z', 'rw o'), P('M500 270H650', 'w2', 'stroke-dasharray="14 10"'), range(4).map((i) => L(478, 244 + i * 6.5, 494, 244 + i * 6.5, 'w2') + L(478, 277 + i * 6.5, 494, 277 + i * 6.5, 'w2')).join(''),
      poly(pts, `way ${off ? 'bad' : 'done'}`, false), C(X0 + dx * W, 270 + y(dx) * 0.98, 8, 'lamp cor'), T(X0 + dx * W, 270 + y(dx) * 0.98 - 22, 'YOU CORRECT', 'lab fc'),
      planeTop(f[0], f[1], 1.7, 90 + atan2(g[1] - f[1], g[0] - f[0]) / RAD, 'pl hi'),
      T(60, 296, 'CENTRELINE', 'lab', 'start'), T(660, 326, 'RUNWAY', 'lab', 'end'), C(end[0], end[1], 0, 'none'),
      read(60, 420, 'CORRECTION', d < 0.3 ? 'SMALL' : d < 0.6 ? 'BIG' : 'VERY BIG', d < 0.3 ? 'fg' : 'fa'), read(330, 420, 'AT THE RUNWAY', off ? 'UNSTABLE' : 'ON THE LINE', off ? 'fr' : 'fg'),
    ].join(''));
  },
};

LABS.sterile = {
  s: { v: 0 },
  view(s) {
    const alt = round((18000 - s.v * 180) / 100) * 100, low = alt < 10000, Y = (a) => 400 - a / 18000 * 330, x = 110 + s.v * 4.3, y = Y(alt);
    const say = (yy, t, ok) => R(300, yy, 356, 40, `line ${ok ? '' : 'mute'}`, 6) + T(318, yy + 26, t, 'row on', 'start') + (ok ? C(634, yy + 20, 6, 'lamp on') : P(`M628 ${yy + 14}l12 12m0 -12l-12 12`, 'red'));
    return V(680, 500, 'Below 10 000 feet the cockpit is sterile', [
      R(20, Y(10000), 640, 400 - Y(10000), low ? 'zone now' : 'zone'), L(20, Y(10000), 660, Y(10000), 'lim'), T(30, Y(10000) - 10, '10 000 FEET', 'lab fa', 'start'), T(30, Y(10000) + 24, 'STERILE COCKPIT', 'lab', 'start'),
      L(20, 400, 660, 400, 'o'), P(`M110 ${Y(18000)}L540 ${Y(0)}`, 'way thin'),
      G(`translate(${n1(x)} ${n1(y - 2)}) rotate(${s.v > 97 ? 0 : 8}) scale(.8)`, a320Side(alt < 3000)),
      say(26, '“How was your holiday?”', !low), say(72, '“Flaps one.”', true),
      read(30, 436, 'ALTITUDE', alt ? `${alt} ft` : 'ON GROUND', low ? 'fa' : ''), read(330, 436, 'TALK ABOUT', low ? 'THE FLIGHT ONLY' : 'ANYTHING', low ? 'fa' : 'fg'),
    ].join(''));
  },
};

// speed, path (dots high), gear, flaps, land?
const GATE = [
  [135, 0, 1, 1, true, 'Stable. Everything is set and quiet. Continue.'],
  [158, 0, 1, 1, false, 'Much too fast. You will float past the touchdown point. Go around and try again.'],
  [136, 0.9, 1, 1, false, 'Too high. A steep dive to the runway is not stable. Go around.'],
  [134, 0, 0, 1, false, 'Three green gear lights are missing. Go around, then fix it with time.'],
];
LABS.gate = {
  s: { c: 0, a: -1, ok: 0 },
  do: { say: (s, a) => ({ a: +a, ok: s.ok + ((+a === 1) === GATE[s.c][4] && s.a < 0 ? 1 : 0) }), next: (s) => (s.c === 3 ? { c: 0, a: -1, ok: 0 } : { c: s.c + 1, a: -1 }) },
  ctl(s) {
    const g = GATE[s.c], right = s.a >= 0 && (s.a === 1) === g[4];
    return `<div class="btns two"><button class="seg big${s.a === 1 ? (g[4] ? ' ok' : ' no') : ''}" data-do="say" data-arg="1">Land</button><button class="seg big${s.a === 0 ? (g[4] ? ' no' : ' ok') : ''}" data-do="say" data-arg="0">Go around</button></div>
<div class="fb ${s.a < 0 ? '' : right ? 'ok' : 'no'}" aria-live="polite">${s.a < 0 ? '' : (right ? '' : 'Look again. ') + g[5]}</div>${s.a >= 0 ? `<button class="btn ghost sm" data-do="next">${s.c === 3 ? 'Start again' : 'Next approach'}</button>` : ''}`;
  },
  view(s) {
    const [v, hi, gear, flap] = GATE[s.c], x = 250, yr = (q) => 396 - (600 - q) * 0.42, y = yr(x) - hi * 70;
    const row = (i, k, val, ok) => { const w = 152, X0 = 24 + i * (w + 8); return R(X0, 24, w, 64, 'line', 6) + T(X0 + 14, 48, k, 'lab', 'start') + T(X0 + 14, 74, val, `mono b ${s.a < 0 ? '' : ok ? 'fg' : 'fr'}`, 'start') + (s.a < 0 ? '' : C(X0 + w - 18, 56, 5, ok ? 'lamp on' : 'lamp bad')); };
    return V(680, 500, 'Approach at the 1000 feet gate', [
      row(0, 'SPEED (135)', `${v}\u00a0kt`, abs(v - 135) < 10), row(1, 'PATH', hi ? 'HIGH' : 'ON PATH', !hi), row(2, 'GEAR', gear ? 'DOWN' : 'UP', gear), row(3, 'FLAPS', flap ? 'FULL' : '1', flap),
      T(24, 124, `APPROACH ${s.c + 1} OF 4`, 'rowm', 'start'),
      L(20, 400, 660, 400, 'o'), R(560, 401, 100, 9, 'rw o'), P(`M60 ${yr(60)}L600 396`, 'way thin'), L(x, 150, x, 400, 'lim'), T(x + 12, 170, '1000 FEET GATE', 'lab fa', 'start'), T(x + 12, 190, 'stable, or go around', 'rowm', 'start'),
      s.a === 0 ? P(`M${x} ${y}Q330 ${y + 36} 420 ${y - 10}T640 ${y - 110}`, 'way now') : s.a === 1 ? P(`M${x} ${y}L${hi ? 560 : 600} 396`, `way ${GATE[s.c][4] ? 'done' : 'bad'}`) : '',
      G(`translate(${x} ${n1(y)}) rotate(${hi ? 9 : 2}) scale(1.05)`, a320Side(gear)),
      T(610, 432, 'RUNWAY', 'lab'),
    ].join(''));
  },
};

const DECK = [
  ['Trim', 'You must push the stick all the time.', ['Trim the force away', 'Push harder'], 'Trim. A trimmed aircraft flies itself, and your brain is free.', () => G('translate(210 210) rotate(-5) scale(.66)', cessnaSide()) + arrow(350, 224, 350, 290, 'cr', 5, 16) + T(350, 314, 'force on the stick', 'rowm') + R(500, 100, 74, 230, 'slot', 14) + range(10).map((i) => L(506, 121 + i * 21, 568, 121 + i * 21, 'o2')).join('') + P('M590 215l18 -10v20z', 'ylf') + T(537, 84, 'NOSE DOWN', 'lab') + T(537, 354, 'NOSE UP', 'lab') + T(537, 384, 'trim wheel', 'rowm')],
  ['Think ahead', 'You are ready for take-off.', ['Go now', 'First say what you will do if the engine fails'], 'What is next, and what if it goes wrong? Brief every take-off and approach before you fly it.', () => P('M80 350H270Q360 350 420 260L560 130', 'way now') + [[270, 350, 'NOW'], [420, 260, 'NEXT'], [560, 130, 'AND IF NOT?']].map(([x, y, t], i) => C(x, y, 10, i ? 'lamp cor' : 'lamp on') + (i ? T(x + 22, y + 26, t, 'lab', 'start') : T(x, y - 24, t, 'lab fg'))).join('') + L(60, 362, 640, 362, 'o') + G('translate(176 339) scale(.36)', cessnaSide())],
  ['Speed is life', 'On approach the speed falls below 65.', ['Pull the nose up', 'Add power at once'], 'Never below the approach speed. Speed drops, power comes, at once.', () => gauges.asi(340, 230, 130, 58).replace(/class="dn"/g, 'class="dn xl"') + T(340, 400, '58\u00a0kt.  APPROACH SPEED 65.', 'mono fa')],
  ['Read back', 'You did not understand the controller.', ['Say “say again”', 'Do what you think they said'], 'Repeat every clearance. Not sure? “Say again.” Never guess.', () => R(180, 130, 320, 190, 'scr', 4) + T(210, 170, 'TOWER 118.10', 'lab', 'start') + T(210, 220, '“…Kilo Alpha, runway', 'say1', 'start') + T(210, 250, '— — — — cleared —”', 'say1 fa', 'start') + T(210, 296, '“Say again.”', 'say1 fg', 'start')],
  ['Slow on the ground', 'You taxi and you are not sure where you are.', ['Stop', 'Keep rolling and look for a sign'], 'Stop if you are not sure where you are. And taxi at walking speed in turns.', () => P('M80 330H380Q440 330 440 270V90M80 270H340Q380 270 380 230V90', 'o') + P('M80 300H350Q410 300 410 240V90', 'twy') + planeTop(270, 300, 3, 90, 'pl hi') + R(470, 210, 60, 40, 'sgn', 3) + T(500, 238, 'A1', 'sgnt')],
  ['Never rush', 'The checklist is not finished. The runway is close.', ['Read faster', 'Ask for more time'], 'Slow is smooth, smooth is fast. Extend downwind, enter a hold, or go around.', () => P('M220 170H460A65 65 0 0 1 460 300H220A65 65 0 0 1 220 170Z', 'way now') + planeTop(330, 170, 2.2, 90, 'pl hi') + T(340, 243, 'HOLD', 'ttl') + T(340, 350, 'fly a racetrack until you are ready', 'rowm')],
  ['Fit to fly', 'You slept two hours. The flight is in one hour.', ['Coffee, then fly', 'Say that you are not fit'], 'Tired, sick, stressed? A professional pilot says no.', () => P('M90 240H230L252 200L280 300L312 150L340 262L356 240H590', 'cgl w3') + T(340, 350, 'THE PILOT IS A SYSTEM TOO.  CHECK IT.', 'lab')],
  ['Know your numbers', 'The speed instrument fails in flight.', ['Set the known nose attitude and power', 'Guess the speed'], 'Pitch + power = performance. The same attitude and power always give the same speed. Know these numbers.', () => gauges.ai(230, 220, 96, 5, 0) + R(408, 124, 40, 192, 'slot', 6) + R(414, 176, 28, 134, 'fuel') + R(396, 168, 64, 14, 'knob', 3) + T(230, 348, 'NOSE 5° UP', 'lab') + T(428, 348, 'POWER SET', 'lab') + T(362, 232, '+', 'huge') + T(498, 232, '=', 'huge') + T(526, 214, 'A SPEED', 'ttl fg', 'start') + T(526, 240, 'YOU CAN', 'ttl fg', 'start') + T(526, 266, 'TRUST', 'ttl fg', 'start')],
];
DECK.forEach((c) => { c.right = { 'Think ahead': 1, 'Speed is life': 1, 'Never rush': 1, 'Fit to fly': 1 }[c[0]] || 0; });
LABS.deck = {
  s: { c: 0, a: -1, seen: '' },
  do: { card: (s, a) => ({ c: +a, a: -1 }), pickA: (s, a) => ({ a: +a, seen: +a === DECK[s.c].right && !s.seen.includes(s.c) ? s.seen + s.c : s.seen }), next: (s) => ({ c: (s.c + 1) % DECK.length, a: -1 }) },
  ctl(s) {
    const c = DECK[s.c];
    return `<p class="sit">${c[1]}</p><div class="ask">${c[2].map((t, i) => `<button class="ans${s.a === i ? (i === c.right ? ' ok' : ' no') : ''}" data-do="pickA" data-arg="${i}"><i>${ABC[i]}</i><span>${t}</span></button>`).join('')}</div><div class="fb ${s.a < 0 ? '' : s.a === c.right ? 'ok' : 'no'}" aria-live="polite">${s.a < 0 ? '' : s.a === c.right ? c[3] : 'Think again. What is the calm, safe thing?'}</div>${s.a === c.right ? '<button class="btn ghost sm" data-do="next">Next situation</button>' : ''}`;
  },
  view(s) {
    return `<div class="tabs">${DECK.map((c, i) => `<button class="tab${i === s.c ? ' on' : ''}${s.seen.includes(i) ? ' seen' : ''}" data-do="card" data-arg="${i}">${c[0]}</button>`).join('')}</div>` + V(680, 430, DECK[s.c][0], DECK[s.c][4]());
  },
};

// ============================================================================ 4. WING
/** a value that follows another one, for the live pictures */
const follow = (v, to, dt, tau) => v + (to - v) * (1 - Math.exp(-dt / tau));
LABS.forces = {
  s: { th: 50, v2: 50, moving: false },
  tick(s, dt) { s.v2 = CALM ? s.th : follow(s.v2, s.th, dt, 1.1); s.moving = abs(s.th - s.v2) > 0.8; if (!s.moving) s.v2 = +s.th; return s.moving; },
  note(s) { return s.moving ? (s.th > s.v2 ? '<div class="fb">More thrust than drag: the aircraft speeds up. Watch the drag grow.</div>' : '<div class="fb">Less thrust than drag: it slows down. The drag gets smaller.</div>') : '<div class="fb ok">In balance. The speed stays the same.</div>'; },
  view(s) {
    const cx = 340, cy = 250, len = (q) => 36 + q * 0.68, kt = round(sqrt(0.35 + s.v2 / 100 * 1.15) * 113.5 / 5) * 5;
    const f = (name, x1, y1, x2, y2, col, tx, ty, a) => arrow(x1, y1, x2, y2, col, 7, 22) + T(tx, ty, name, 'ttl', a);
    return V(680, 500, 'Four forces on an aircraft in flight', [
      range(6).map((i) => `<line x1="${660 - (i * 97) % 120}" y1="${70 + i * 72}" x2="${600 - (i * 97) % 120}" y2="${70 + i * 72}" class="o3 wind" style="--d:${(2.6 - s.v2 / 70).toFixed(1)}s;animation-delay:-${(i * 0.37).toFixed(2)}s"/>`).join(''),
      G(`translate(${cx} ${cy}) scale(.82)`, cessnaSide()),
      f('LIFT', cx - 6, cy - 62, cx - 6, cy - 190, 'cg', cx + 14, cy - 176, 'start'),
      f('WEIGHT', cx - 6, cy + 48, cx - 6, cy + 176, 'cw', cx + 14, cy + 172, 'start'),
      f('THRUST', cx + 134, cy + 16, cx + 134 + len(s.th), cy + 16, 'cc', cx + 140, cy + 48, 'start'),
      f('DRAG', cx - 226, cy + 16, cx - 226 - len(s.v2), cy + 16, 'ca', cx - 226, cy + 48, 'end'),
      read(30, 40, 'SPEED', `${kt}\u00a0kt`), T(30, 92, s.moving ? (s.th > s.v2 ? 'speeding up' : 'slowing down') : 'steady', `mono ${s.moving ? 'fc' : 'fg'}`, 'start'),
    ].join(''));
  },
};

// exact flow around a wing section (Joukowski): complex numbers as [re, im]
const cm = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]], cd = (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; }, ex = (t) => [cos(t), sin(t)];
const MU = [-0.1, 0.08], RJ = hypot(1 - MU[0], MU[1]), BETA = asin(MU[1] / RJ);
const zeta2z = (q) => { const r = cd([1, 0], q); return [q[0] + r[0], q[1] + r[1]]; };
function flow(deg, stalled) {
  const al = deg * RAD, back = ex(-al), gam = 2 * RJ * sin((stalled ? min(deg, 9) : deg) * RAD + BETA);
  const wing = range(73).map((i) => { const e = ex(i * 5 * RAD); return cm(zeta2z([MU[0] + RJ * e[0], MU[1] + RJ * e[1]]), back); });
  const lines = range(19).map((i) => {
    let z = cm([-4.6, -2.15 + i * 0.24], ex(al)), r = cd([1, 0], z), q = [z[0] - r[0], z[1] - r[1]];
    const pts = [];
    for (let k = 0; k < 170; k++) {
      const p = cm(zeta2z(q), back); pts.push(p); if (p[0] > 4.8) break;
      const w = [q[0] - MU[0], q[1] - MU[1]], w2 = cm(w, w), t = cd([RJ * RJ * cos(al), RJ * RJ * sin(al)], w2), g = cd([0, gam], w);
      const u = cos(al) - t[0] + g[0], v = -(-sin(al) - t[1] + g[1]), m = hypot(u, v) || 1;
      q = [q[0] + u / m * 0.06, q[1] + v / m * 0.06];
      const d = hypot(q[0] - MU[0], q[1] - MU[1]); if (d < RJ * 1.004) { q = [MU[0] + (q[0] - MU[0]) / d * RJ * 1.004, MU[1] + (q[1] - MU[1]) / d * RJ * 1.004]; }
    }
    return pts;
  });
  return { wing, lines };
}
const clOf = (a) => (a <= 11 ? 0.31 + 5.143 * a * RAD : a <= 15 ? 1.297 + 0.0898 * (a - 11) - 0.01122 * (a - 11) ** 2 : 0.93 + 0.547 * (0.5 + 0.5 * cos(min(1, (a - 15) / 2.6) * PI)));
LABS.aoa = {
  s: { a: 4 },
  note: (s) => (s.a > 15 ? '<div class="fb no"><b>Stall.</b> The air leaves the wing. The engine is fine. <b>Lower the nose</b>, then add power.</div>' : s.a > 12 ? '<div class="fb">Near the limit. A little more, and the air lets go.</div>' : '<div class="fb ok">The air follows the wing. More angle, more lift.</div>'),
  view(s) {
    const st = s.a > 15, k = 66, cx = 330, cy = 176, { wing, lines } = flow(s.a, st), px = (p) => [cx + p[0] * k, cy - p[1] * k];
    const le = wing.reduce((m, p) => (p[0] < m[0] ? p : m)), top = wing.reduce((m, p) => (p[1] > m[1] ? p : m)), te = wing[0];
    const sep = clamp((s.a - 14.500) / 2.5, 0, 1);
    const draw = lines.map((pts) => {
      const mid = pts.find((p) => p[0] > top[0]); const over = mid && mid[1] > top[1] - 0.05;
      let ref = null; const q = pts.map((p) => { if (!st || !over || p[0] < top[0]) return p; if (ref === null) ref = p[1]; return [p[0], max(p[1], p[1] + (ref - p[1]) * sep)]; });
      return P(`M${q.map((p) => px(p).map(n1).join(' ')).join('L')}`, 'air');
    }).join('');
    const eddy = (x, y, r, f) => P(`M${n1(x)} ${n1(y)}c${r * 0.5} ${-r * 0.9 * f} ${r * 1.7} ${-r * 0.5 * f} ${r * 1.4} ${r * 0.4 * f}c${-r * 0.2} ${r * 0.8 * f} ${-r * 1.4} ${r * 0.6 * f} ${-r * 1.1} ${-r * 0.2 * f}c${r * 0.2} ${-r * 0.4 * f} ${r * 0.8} ${-r * 0.2 * f} ${r * 0.6} ${r * 0.1 * f}`, 'eddy');
    const gx = (a) => 380 + a / 20 * 250, gy = (c) => 474 - c / 1.6 * 120;
    const lift = round(clOf(s.a) / 1.477 * 100);
    const L0 = px([0.1, top[1] + 0.12]);
    return V(680, 500, 'Air around a wing and the lift curve', [
      clip('<rect x="0" y="0" width="680" height="322"/>', draw),
      poly(wing.map(px), 'o f w'),
      st ? range(7).map((i) => { const x = top[0] + 0.45 + i * 0.52, f = (x - top[0]) / (te[0] - top[0]), y = f < 1 ? top[1] + (te[1] - top[1]) * f + 0.2 : te[1] + 0.35 + (i % 2) * 0.32; const p = px([x, y + (f < 1 ? f * 0.12 : 0)]); return eddy(p[0], p[1], 10 + i * 1.6, i % 2 ? 1 : -1); }).join('') : '',
      arrow(L0[0], L0[1], L0[0], L0[1] - lift * 0.86, st ? 'cr' : 'cg', 6, 18), T(L0[0] + 14, max(26, L0[1] - lift * 0.86 + 14), 'LIFT', `ttl ${st ? 'fr' : 'fg'}`, 'start'),
      L(px(le)[0], px(le)[1], px(le)[0] + 270, px(le)[1], 'cy dash') + L(px(le)[0], px(le)[1], px(te)[0], px(te)[1], 'cy'), s.a > 2 ? arc(px(le)[0], px(le)[1], 236, 90, 90 + s.a, 'cy w') : '',
      L(0, 322, 680, 322, 'o3'),
      read(30, 356, 'ANGLE OF ATTACK', `${n1(s.a)}°`, 'fc'), read(200, 356, 'LIFT', `${lift} %`, st ? 'fr' : 'fg'), read(30, 432, 'AIRFLOW', st ? 'BROKEN' : 'SMOOTH', st ? 'fr' : 'fg'),
      P(`M380 346V474H640`, 'o2'), T(640, 494, 'angle', 'rowm', 'end'), T(372, 358, 'lift', 'rowm', 'end'), L(gx(15), 350, gx(15), 474, 'lim'), T(gx(15), 494, '15°', 'rowm fa'),
      poly(range(101).map((i) => [gx(i / 5), gy(clOf(i / 5))]), 'w2', false), C(gx(s.a), gy(clOf(s.a)), 7, st ? 'lamp bad' : 'lamp on'),
    ].join(''));
  },
};

LABS.slow = {
  s: { v: 110 },
  note(s) { const a = alphaFor(s.v); return a > 15 ? '<div class="fb no">Too slow. The angle goes past 15° and the wing stalls. Nose down, then power.</div>' : `<div class="fb ${s.v > 95 ? '' : 'ok'}">${s.v > 95 ? 'Fast air. A small angle is enough. Now slow down.' : s.v > 62 ? 'Slower air gives less lift. So the nose comes up.' : 'Half the speed, a quarter of the lift. The angle does the rest.'}</div>`; },
  view(s) {
    const a = clamp(alphaFor(s.v), -1, 19), st = a > 15;
    const X = (v) => 60 + (v - 40) * 5.6;
    return V(680, 500, 'The slower the aircraft, the higher the nose', [
      range(7).map((i) => `<line x1="${650 - (i * 83) % 140}" y1="${40 + i * 38}" x2="${650 - (i * 83) % 140 - s.v * 0.7}" y2="${40 + i * 38}" class="o3 wind" style="--d:${(150 / s.v).toFixed(1)}s;animation-delay:-${(i * 0.31).toFixed(2)}s"/>`).join(''),
      G(`translate(330 170) rotate(${n1(st ? 9 : -a)}) scale(.92)`, cessnaSide()),
      st ? T(330, 60, 'STALL', 'ttl fr') : '',
      
      P('M60 316V440H480', 'o2'), T(480, 462, 'speed, kt', 'rowm', 'end'), T(66, 312, 'angle needed', 'rowm', 'start'),
      L(60, 440 - 15 * 6.2, 480, 440 - 15 * 6.2, 'lim'), T(476, 440 - 15 * 6.2 - 8, 'stall, 15°', 'rowm fa', 'end'),
      poly(range(72).map((i) => [X(44.8 + i), 440 - clamp(alphaFor(44.8 + i), 0, 19.8) * 6.2]).filter((p) => p[0] <= 480), 'w2', false), [50, 70, 90, 110].map((v) => T(X(v), 460, v, 'rowm')).join('').replace(/>110</, '><'),
      C(X(s.v), 440 - clamp(alphaFor(s.v), 0, 19.8) * 6.2, 7, st ? 'lamp bad' : 'lamp on'),
      read(540, 356, 'SPEED', `${s.v}\u00a0kt`, 'fc'), read(540, 424, 'ANGLE', `${round(max(0, a))}°`, st ? 'fr' : 'fg'),
    ].join(''));
  },
};

const FLAPS = [['UP', 0, 48, 1, 'Clean wing. Little drag. For cruise.'], ['10°', 10, 45, 1.25, 'A bit more curve. More lift at low speed.'], ['20°', 20, 43, 1.6, 'More lift and more drag. The approach.'], ['FULL', 30, 40, 2.2, 'Most lift, most drag. Land slower, on a shorter runway.']];
LABS.flaps = {
  s: { i: 0, f: 0 },
  tick(s, dt) { const to = FLAPS[s.i][1]; s.f = CALM ? to : follow(s.f, to, dt, 0.18); if (abs(s.f - to) < 0.1) { s.f = to; return false; } return true; },
  note(s) { return `<div class="fb ok">${FLAPS[s.i][4]}</div>`; },
  view(s) {
    const f = s.f, q = f / 30, k = 3.7, w = foil(f, 0.13, 0.035).map(([x, y]) => [150 + x * k, 190 + y * k - 0]), d = q * 62;
    const up = (o, b) => `M20 ${190 - o}C100 ${190 - o - b} 180 ${170 - o - b * 1.3 - q * 14} 300 ${176 - o - b * 0.8 - q * 10}S500 ${196 - o + d * 0.5} 660 ${206 - o + d}`;
    const dn = (o) => `M20 ${200 + o}C120 ${208 + o} 220 ${214 + o} 340 ${212 + o + q * 6}S520 ${214 + o + d * 0.7} 660 ${212 + o + d}`;
    const v = FLAPS[s.i][2], bar = (y, l, val, cls, txt) => T(40, y + 13, l, 'lab', 'start') + R(200, y, 330, 16, 'bar', 3) + R(200, y, 330 * val, 16, `bar ${cls}`, 3) + T(546, y + 13, txt, 'mono', 'start');
    return V(680, 500, 'Wing section with flaps', [
      [150, 118, 88, 60, 36].map((o, i) => P(up(o, 26 - i * 5), 'air')).join(''), [48, 76, 104].map((o) => P(dn(o), 'air')).join(''),
      poly(w, 'o f w'), P(`M${150 + 72 * k} ${190 - 7.5 * k}V${190 + 3 * k}`, 'o2'), T(150 + 88 * k, 190 + 26 + f * 1.25, 'FLAP', 'lab fc'),
      arrow(150 + 32 * k, 190 - 10 * k, 150 + 32 * k, 190 - 10 * k - 70 - q * 44, 'cg', 6, 18),
      T(40, 356, 'SLOWEST SPEED', 'lab', 'start'), T(200, 362, `${v}\u00a0kt`, 'big fg', 'start'),
      bar(384, 'LIFT AT LOW SPEED', 0.5 + q * 0.5, 'on', ''), bar(416, 'DRAG', FLAPS[s.i][3] / 2.4, 'am', ''), bar(448, 'RUNWAY NEEDED', (v / 48) ** 2, 'wh', ''),
    ].join(''));
  },
};

LABS.turn = {
  s: { b: 0, pull: 1 },
  note(s) { return s.b < 5 ? '<div class="fb">Wings level. All the lift holds you up.</div>' : !s.pull ? '<div class="fb no">Part of the lift now turns you, so less holds you up. You sink. Pull back a little.</div>' : s.b > 44 ? '<div class="fb no">A steep bank needs much more lift. At low speed the wing can stall.</div>' : '<div class="fb ok">The tilted lift pulls the aircraft around. You pull back a little and hold the height.</div>'; },
  view(s) {
    const cx = 330, cy = 262, W = 118, c = cos(s.b * RAD), Lf = s.pull ? W / c : W, lx = Lf * sin(s.b * RAD), ly = Lf * c, sink = !s.pull && s.b >= 5;
    return V(680, 500, 'Aircraft from behind in a banked turn', [
      L(30, 300, 650, 300, 'hz'), arc(cx, cy, 218, -60, 60, 'o3'), [-60, -45, -30, 0, 30, 45, 60].map((a) => { const p = pol(cx, cy, 218, a), q = pol(cx, cy, 226, a), n = pol(cx, cy, 240, a); return L(p[0], p[1], q[0], q[1], 'o2') + T(n[0], n[1] + 4, abs(a), 'rowm'); }).join(''), (() => { const p = pol(cx, cy, 214, s.b); return C(p[0], p[1], 5, 'lamp cor'); })(),
      G(`translate(${cx} ${cy})`, cessna3D({ p: 3, r: s.b, y: 0 }, {}, { az: 0, el: 4, f: 36 })),
      s.b > 4 ? P(`M${cx} ${cy}V${n1(cy - ly)}H${n1(cx + lx)}V${cy}`, 'w2 dash') : '',
      arrow(cx, cy, cx, cy + W, 'cw', 6, 18), T(cx + 20, cy + W - 4, 'WEIGHT', 'ttl', 'start'),
      s.b > 12 ? arrow(cx, cy, cx + lx, cy, 'cc', 5, 15) + T(cx + lx + 10, cy + 6, 'TURN', 'ttl fc', 'start') : '',
      s.b > 4 ? arrow(cx, cy, cx, cy - ly, sink ? 'cr' : 'cgd', 5, 15) : '',
      arrow(cx, cy, cx + lx, cy - ly, 'cg', 7, 20), T(cx + lx + 16, cy - ly + 6, 'LIFT', 'ttl fg', 'start'),
      read(30, 440, 'BANK', `${s.b}°`, 'fc'), read(190, 440, 'HEIGHT', sink ? 'SINKING' : 'HELD', sink ? 'fr' : 'fg'), read(400, 440, 'STALL SPEED', `${round(48 * sqrt(s.pull ? 1 / c : 1))}\u00a0kt`, s.pull && s.b > 44 ? 'fa' : ''),
    ].join(''));
  },
};

const AXES = [['e', 'S', 'Pull', 'W', 'Push', 'Elevator', 'nose up', 'nose down', 1], ['a', 'A', 'Left', 'D', 'Right', 'Ailerons', 'roll left', 'roll right', -1], ['r', 'Q', 'Left', 'E', 'Right', 'Rudder', 'nose left', 'nose right', -1]];
LABS.surfaces = {
  s: { e: 0, a: 0, r: 0, ie: 0, ia: 0, ir: 0, p: 0, b: 0, y: 0 }, // i.. = held by the reader
  live: true,
  tick(s, dt) {
    let busy = false; const go = (k, to, tau) => { s[k] = follow(s[k], to, dt, tau); if (abs(s[k] - to) < 0.004 * (tau > 0.2 ? 20 : 1)) s[k] = to; else busy = true; };
    for (const k of ['e', 'a', 'r']) go(k, s['i' + k], 0.09);
    go('p', s.e * 24, 0.35); go('b', s.a * 42, 0.35); go('y', s.r * 26, 0.35);
    return busy;
  },
  view(s) {
    const cx = 340, cy = 276, f = 51, dist = 17, el = 15, az = -20;
    const w = ([x, y, z]) => { const ca = cos(az * RAD), sa = sin(az * RAD), ce = cos(el * RAD), se = sin(el * RAD), a = x * ca + y * sa, b = -x * sa + y * ca, d = a * ce - z * se, u = a * se + z * ce, k = dist / (dist + d); return [cx + b * f * k, cy - u * f * k]; };
    const ln = (p, q) => { const d = ([x, y, z]) => (x * cos(az * RAD) + y * sin(az * RAD)) * cos(el * RAD) - z * sin(el * RAD) + dist - 3, a = d(p), b = d(q); if (a < 0 && b < 0) return ''; const m = (u, v, t) => u.map((e, i) => e + (v[i] - e) * t), P0 = w(a < 0 ? m(p, q, a / (a - b)) : p), P1 = w(b < 0 ? m(q, p, b / (b - a)) : q); return L(P0[0], P0[1], P1[0], P1[1], 'gridl'); }; // cut at the camera
    const hzY = cy - tan(el * RAD) * dist * f;
    const acts = AXES.filter(([k]) => abs(s[k]) > 0.15).map(([k, , , , , name, neg, pos, dir]) => [name, (k === 'e' ? s.e > 0 : s[k] < 0) ? neg : pos, k]);
    return V(680, 500, 'Line drawing of a Cessna 172 that moves with the controls', [
      '<linearGradient id="sch-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#17344d" stop-opacity="0"/><stop offset="1" stop-color="#2a5578" stop-opacity=".75"/></linearGradient>', R(-600, -60, 1880, hzY + 60, 'skyf'), L(-600, hzY, 1280, hzY, 'hz'),
      range(15).map((i) => ln([-20, (i - 7) * 7, -7], [900, (i - 7) * 7, -7])).join(''), range(9).map((i) => { const x = -8 + i * i * 2.6 + i * 5; return ln([x, -70 - x, -7], [x, 70 + x, -7]); }).join(''),
      G(`translate(${cx} ${cy})`, cessna3D({ p: s.p, r: s.b, y: s.y }, { e: abs(s.e) < 0.02 ? 0 : s.e, a: abs(s.a) < 0.02 ? 0 : s.a, r: abs(s.r) < 0.02 ? 0 : s.r }, { az, el, f, dist })),
      acts.length ? acts.map(([n, t], i) => read(28, 440 - i * 62, n, t)).join('').replace(/"lab"/g, '"lab fc"') : T(28, 470, 'STRAIGHT AND LEVEL', 'lab', 'start'),
      G('translate(576 434)', R(-84, -86, 168, 140, 'scr', 4) + `<g transform="translate(0 ${n1(s.e * 16 - 4)}) scale(.7)">${yoke(0, 0, 1, s.a * 45, 'live')}</g>`), T(576, 372, 'YOUR YOKE', 'lab'),
    ].join(''), 'grab');
  },
  keys(s) {
    return `<div class="axes">${AXES.map(([k, k1, t1, k2, t2, name, , , d]) => `<div class="axis${abs(s['i' + k]) > 0.1 ? ' on' : ''}"><b>${name}</b><button data-hold="${k}" data-v="${d}"${s['i' + k] * d > 0.1 ? ' class="down"' : ''}><kbd>${k1}</kbd>${t1}</button><button data-hold="${k}" data-v="${-d}"${s['i' + k] * d < -0.1 ? ' class="down"' : ''}><kbd>${k2}</kbd>${t2}</button></div>`).join('')}</div>`;
  },
};

const PERF = [
  ['Climb', 8, 100, 74, 700, 'Nose 8° up, full power: 74\u00a0kt and up. Every time.'],
  ['Cruise', 2, 72, 110, 0, 'Nose near level, cruise power: 110\u00a0kt, height stays.'],
  ['Approach', -3, 35, 65, -400, 'Flaps full, nose a little down, some power: 65\u00a0kt, 400 feet per minute down.'],
  ['Nose up only', 11, 72, 58, 0, 'No extra power. The aircraft gets slower, not higher.'],
];
LABS.perf = {
  s: { i: 1, p: 2, w: 72, v: 110, vs: 0 },
  tick(s, dt) { const [, p, w, v, vs] = PERF[s.i]; let busy = false; for (const [k, to, tau, eps] of [['p', p, 0.25, 0.05], ['w', w, 0.2, 0.5], ['v', v, 0.7, 0.4], ['vs', vs, 0.5, 8]]) { s[k] = CALM ? to : follow(s[k], to, dt, tau); if (abs(s[k] - to) < eps) s[k] = to; else busy = true; } return busy; },
  note(s) { return `<div class="fb ${s.i === 3 ? 'no' : 'ok'}">${PERF[s.i][5]}</div>`; },
  view(s) {
    const g = clamp(s.vs / 700, -1, 1) * 24, y = 330 - s.w * 2.2;
    return V(680, 500, 'Attitude and power give speed and climb', [
      G('translate(8 60) scale(.86)', pfd({ p: s.p, v: s.v, alt: 2000, vs: round(s.vs / 50) * 50, ils: false, vmin: 48, vmax: 129, sel: 0 })),
      T(196, 46, 'PITCH: NOSE POSITION', 'lab'), T(560, 46, 'POWER', 'lab'),
      R(540, 84, 40, 262, 'slot', 4), R(546, y + 14, 28, 326 - y, 'fuel'), R(520, y, 80, 20, 'knob', 4), T(612, 100, 'FULL', 'rowm', 'start'), T(612, 340, 'IDLE', 'rowm', 'start'), T(560, 380, `${round(s.w)} %`, 'mono fc'),
      L(30, 420, 650, 420, 'o3'), G(`translate(330 458) rotate(${-n1(g * 0.7)})`, L(-170, 0, 170, 0, 'way thin') + arrow(60, 0, 190, 0, 'cm', 4, 14) + G(`rotate(${-n1(s.p - g * 0.7)}) scale(.22)`, cessnaSide())),
      T(30, 462, s.vs > 100 ? 'CLIMB' : s.vs < -100 ? 'DESCENT' : 'LEVEL', 'ttl', 'start'), T(650, 462, `${round(s.v)}\u00a0kt`, `big ${s.i === 3 ? 'fr' : 'fg'}`, 'end'),
    ].join(''));
  },
};

LABS.ground = {
  s: { h: 60 },
  note: (s) => (s.h < 14 ? '<div class="fb ok">Now it floats. Close the throttle in the flare, and wait.</div>' : s.h < 36 ? '<div class="fb">The ground begins to stop the swirling air.</div>' : '<div class="fb">High up, air swirls around the wing tips. That costs energy.</div>'),
  view(s) {
    const g = 416, y = g - 50 - s.h * 3.6, ry = 62, squash = clamp((g - y + 26) / 100, 0.42, 1), cut = clamp(s.h / 40, 0, 1);
    const swirl = (x, d) => range(3).map((i) => { const r = (18 + i * 16) * (0.72 + 0.28 * cut); return `<path class="air sw" d="M${x + d * r} ${y - 44}A${r} ${n1(r * squash)} 0 1 ${d > 0 ? 0 : 1} ${x} ${n1(y - 44 + r * squash)}" style="opacity:${n1(0.25 + 0.65 * cut)}"/><path class="airf" d="M${x + d * 9} ${n1(y - 44 + r * squash)}l${-d * 11} -4.500v9z" style="opacity:${n1(0.25 + 0.65 * cut)}"/>`; }).join('');
    return V(680, 500, 'Aircraft from the front, close to the runway', [
      L(20, g, 660, g, 'o'), R(150, g + 1, 380, 10, 'rw o'), T(340, g + 40, 'RUNWAY', 'lab'),
      swirl(108, -1), swirl(572, 1),
      [172, 222, 458, 508].map((x) => { const a = 26 + 40 * cut; return arrow(x, y - 14, x, min(g - 4, y - 14 + a), s.h < 14 ? 'cg' : 'cdim', 4, 12); }).join(''),
      G(`translate(340 ${n1(y)})`, cessna3D({ p: 3, r: 0, y: 0 }, {}, { az: 0, el: 3, f: 44, front: true })),
      L(626, y + 46, 626, g, 'cy'), T(616, (y + 46 + g) / 2 + 4, `${s.h} ft`, 'mono fc', 'end'),
      s.h < 14 ? T(340, 60, 'CUSHION OF AIR', 'ttl fg') : '',
    ].join(''));
  },
};

// ============================================================================ 5. COCKPIT
const SIX = {
  asi: ['Airspeed', 'Speed in knots. White arc: flaps allowed. Green: normal. Yellow: only in calm air. Red line: never faster.'],
  ai: ['Attitude', 'Blue is sky, brown is ground. It shows nose up or down, and bank. Your most important instrument.'],
  alt: ['Altimeter', 'Feet above sea level. The long hand counts hundreds, the short one thousands. 1 metre = 3.3 feet.'],
  tc: ['Turn coordinator', 'The little aircraft shows how fast you turn. Keep the ball in the middle with the rudder.', kbd('Q', 'E')],
  hi: ['Heading', 'Where the nose points. N is 360, E is 090, S is 180, W is 270.'],
  vsi: ['Vertical speed', 'Climb or descent, in hundreds of feet per minute. A normal approach is 400 down.'],
  tach: ['Engine speed', 'Turns of the propeller per minute. This is your power number.'],
  mag: ['Magnetos and starter', 'Two magnetos make the sparks. Key to BOTH to fly, to START to turn the engine.', kbd('I') + ' hold = starter'],
  bat: ['Master switch', 'Battery and generator. Electrical power: first ON, last OFF.', kbd('O') + ' switches'],
  thr: ['Throttle', 'Push in: more power. Pull out: less.', kbd('R') + ' more ' + kbd('F') + ' less'],
  mix: ['Mixture', 'The red knob. How much fuel goes with the air. Pulled out, the engine stops.', kbd('O') + ' switches'],
  flp: ['Flaps lever', 'Up, 10, 20, full. One step each time. Each step has a speed limit.', kbd('[') + ' up ' + kbd(']') + ' down'],
  trm: ['Trim wheel', 'Holds the nose for you, so that you do not have to push or pull.', kbd('U') + ' up ' + kbd('J') + ' down'],
  yok: ['Yoke', 'Pull: nose up. Push: nose down. Turn it: the wings roll.', kbd('W', 'A', 'S', 'D')],
};
LABS.sixpack = {
  s: { pick: 'ai' },
  view() {
    const g = (k, x, y, ...a) => hot(k, SIX[k][0], gauges[k](x, y, 52, ...a));
    return V(680, 500, 'Instrument panel of a Cessna 172', [
      P('M10 74Q340 14 670 74L670 414Q640 424 600 424L80 424Q30 424 10 414Z', 'o f'), P('M10 74Q340 14 670 74L664 58Q340 -4 16 58Z', 'shade'),
      g('asi', 160, 132, 96), g('ai', 276, 132, 2, 0), g('alt', 392, 132, 1800), g('tc', 160, 250, 0), g('hi', 276, 250, 90), g('vsi', 392, 250, 0),
      hot('tach', SIX.tach[0], gauges.tach(520, 132, 46, 2350)),
      R(478, 200, 170, 88, 'o2', 4), R(488, 210, 150, 30, 'scr', 3), T(496, 230, '118.10', 'mono fg', 'start'), T(630, 230, '121.90', 'mono fd', 'end'), R(488, 248, 150, 30, 'scr', 3), T(496, 268, 'XPDR', 'rowm', 'start'), T(630, 268, '7000', 'mono fg', 'end'),
      hot('bat', SIX.bat[0], R(20, 330, 66, 74, 'hit', 6) + R(29, 340, 22, 40, 'rock red2', 3) + R(55, 340, 22, 40, 'rock red2', 3) + T(53, 398, 'MASTER', 'dl')),
      hot('mag', SIX.mag[0], C(144, 362, 25, 'rim') + ['OFF', 'R', 'L', 'BOTH', 'START'].map((t, i) => { const p = pol(144, 362, 36, -78 + i * 39); return T(p[0], p[1] + 4, t, 'dl', i < 2 ? 'end' : i > 2 ? 'start' : 'middle'); }).join('') + G('rotate(39 144 362)', R(140, 342, 8, 40, 'knob', 3))),
      hot('yok', SIX.yok[0], L(296, 318, 296, 372, 'col') + yoke(296, 382, .9, 0, '')),
      hot('thr', SIX.thr[0], R(392, 330, 40, 74, 'hit', 6) + L(412, 330, 412, 352, 'col') + C(412, 364, 15, 'knobk') + T(412, 400, 'THROTTLE', 'dl')),
      hot('mix', SIX.mix[0], R(452, 330, 48, 74, 'hit', 6) + L(476, 330, 476, 352, 'col') + C(476, 364, 13, 'knobr') + C(476, 364, 7, 'knobr2') + T(478, 400, 'MIXTURE', 'dl')),
      hot('flp', SIX.flp[0], R(540, 306, 96, 98, 'hit', 6) + R(560, 312, 14, 76, 'slot', 4) + R(550, 312, 34, 12, 'knob', 3) + ['UP', '10', '20', 'FULL'].map((t, i) => T(592, 322 + i * 21, t, 'dl', 'start')).join('') + T(566, 404, 'FLAPS', 'dl')),
      hot('trm', SIX.trm[0], P('M340 424V490H470V424', 'o f') + R(384, 434, 44, 50, 'slot', 6) + range(6).map((i) => L(388, 440 + i * 8, 424, 440 + i * 8, 'o2')).join('') + P('M436 459l9 -5v10z', 'ylf') + T(374, 463, 'TRIM', 'dl', 'end')),
    ].join(''));
  },
};

const PFDI = {
  att: ['Attitude', 'Blue is sky, brown is ground. The lines show pitch. The top pointer shows bank. Look here first.'],
  spd: ['Speed tape', 'Speed in knots. Red at the bottom: stall. Red at the top: too fast. Cyan: your target.'],
  alt: ['Altitude tape', 'Feet above sea level. 1 metre = 3.3 feet.'],
  vs: ['Vertical speed', 'Feet per minute, up or down. A normal approach is −700 for a jet, −400 for the Cessna.'],
  hdg: ['Heading', '360 is north, 090 east, 180 south, 270 west. Runway 09 points to 090.'],
  ils: ['ILS diamonds', 'Bottom: runway centreline, left or right. Right: glidepath, above or below. Fly towards the diamond.'],
};
LABS.pfd = { s: { pick: 'att' }, view: () => V(680, 500, 'Primary flight display', R(78, 10, 524, 480, 'bezel', 18) + G('translate(98 6) scale(1.08)', pfd({ hots: true, p: 2.5, b: 0, v: 137, alt: 1800, vs: -700, h: 90, loc: 0.35, gs: -0.3 }))) };

const DECKA = {
  ovh: ['Overhead panel', 'Electricity, fuel, lights, air. The switches of the systems.', kbd('O') + ' switches'],
  fire: ['Fire button', 'Cuts everything to a burning engine. Then the agent button fires the extinguisher.', kbd('O') + ' switches'],
  fcu: ['Autopilot panel', 'Set heading, altitude and speed here. APPR follows the ILS to the runway.', kbd('Z') + ' autopilot ' + kbd('T') + ' autothrust'],
  pfd: ['Flight display', 'Attitude, speed, altitude, heading. You look here most of the time.'],
  nd: ['Navigation display', 'The map: your route, airports and weather.', kbd('N') + ' map range'],
  ecam: ['Engines and warnings', 'Engine power, fuel, flaps. When something fails, it says what, and what to do.'],
  sys: ['System pages', 'Pictures of hydraulics, electricity, doors, wheels.'],
  gear: ['Landing gear lever', 'Up after take-off, down before landing. Three green lights: the wheels are locked.', kbd('G')],
  stick: ['Sidestick', 'Back: nose up. Forward: nose down. Left and right: roll.', kbd('W', 'A', 'S', 'D')],
  thr: ['Thrust levers', 'Forward: more thrust. On the ground at idle, keep holding F for reverse thrust.', kbd('R') + ' more ' + kbd('F') + ' less'],
  spb: ['Speed brakes', 'Panels on the wing that add drag. Armed, they open by themselves at touchdown.', kbd('X')],
  flp: ['Flaps lever', '0, 1, 2, 3, full. One step each time, with a speed limit for each step.', kbd('[') + ' up ' + kbd(']') + ' down'],
  brk: ['Parking brake', 'Holds the aircraft when you stand. The wheel brakes are on the pedals.', kbd('B') + ' parking ' + kbd('Space') + ' brakes'],
  ped: ['Rudder pedals', 'On the ground they steer the nose wheel. In the air they align the nose, as in crosswind.', kbd('Q', 'E')],
};
LABS.deckmap = {
  s: { pick: 'pfd' },
  view() {
    const H = (k, b, tr) => hot(k, DECKA[k][0], b, tr), scr = (x, y, w, h, b) => R(x, y, w, h, 'scr', 5) + b;
    const pf = (x) => scr(x, 214, 76, 84, R(x + 20, 226, 36, 26, SKY) + R(x + 20, 252, 36, 24, GND) + R(x + 8, 224, 7, 54, 'tape') + R(x + 61, 224, 7, 54, 'tape') + R(x + 20, 284, 36, 6, 'tape') + P(`M${x + 28} 252h7m6 0h7`, 'yl'));
    const nd = (x) => scr(x, 214, 76, 84, arc(x + 38, 286, 56, -38, 38, 'w1') + arc(x + 38, 286, 30, -50, 50, 'w1 dash') + P(`M${x + 38} 282V252L${x + 54} 234`, 'mag2') + planeTop(x + 38, 286, 0.55, 0, 'pl yel'));
    const stick = (x) => P(`M${x - 20} 412h40l-6 14h-28zM${x - 5} 412Q${x - 9} 388 ${x - 7} 372Q${x - 6} 358 ${x + 2} 358Q${x + 11} 359 ${x + 9} 374Q${x + 6} 390 ${x + 6} 412`, 'o f');
    return V(680, 500, 'Cockpit of an Airbus A320', [
      // overhead
      P('M206 8H474L500 128H180Z', 'o f'),
      H('ovh', P('M206 8H474L500 128H180Z', 'hit') + range(4).map((r) => range(8).map((i) => (r === 0 && (i === 3 || i === 4 || i === 2 || i === 5) ? '' : R(212 + i * 33.5 - r * 2.2 + (i - 3.5) * r * 1.2, 20 + r * 27, 20, 14, 'pb', 2))).join('')).join('')),
      H('fire', R(272, 14, 136, 27, 'hit') + R(280, 18, 30, 18, 'pb red2', 2) + R(370, 18, 30, 18, 'pb red2', 2) + T(340, 32, 'FIRE', 'lab fr')),
      // windows
      P('M22 146L166 140L176 164L30 180Z', 'o3 gl'), P('M658 146L514 140L504 164L650 180Z', 'o3 gl'), P('M174 138H506L496 158H184Z', 'o3 gl'),
      // glareshield + FCU
      P('M20 196Q340 158 660 196L660 206L20 206Z', 'shade'),
      H('fcu', R(226, 162, 228, 38, 'o f', 5) + ['SPD', 'HDG', 'ALT', 'V/S'].map((t, i) => R(236 + i * 56, 168, 40, 14, 'lcd', 2) + T(256 + i * 56, 179, ['135', '090', '3000', '−700'][i], 'dl fc') + C(256 + i * 56, 191, 4.500, 'knob')).join('')),
      // main panel
      P('M20 206H660L640 338H40Z', 'o f'),
      H('pfd', pf(56)), H('nd', nd(142)), pf(548), nd(462),
      H('ecam', scr(262, 212, 104, 72, [288, 338].map((x) => arc(x, 240, 15, -110, 90, 'w1') + needle(x, 240, 14, 30, 'cgl')).join('') + T(314, 272, 'FLAPS 1', 'dl fg'))),
      H('sys', scr(262, 292, 104, 68, P('M286 306V346M314 306V346M342 306V346', 'cgl') + [286, 314, 342].map((x) => R(x - 6, 318, 12, 12, 'pip good', 1)).join(''))),
      H('gear', R(380, 210, 70, 128, 'hit', 4) + [0, 1, 2].map((i) => R(388 + i * 19, 216, 15, 12, 'pip good', 1)).join('') + R(408, 240, 14, 82, 'slot', 5) + L(415, 266, 415, 306, 'col') + C(415, 308, 13, 'knobk') + C(415, 308, 5, 'o2')),
      // pedestal
      P('M250 366H458L472 492H236Z', 'o f'),
      H('thr', R(312, 372, 72, 70, 'hit', 4) + R(326, 378, 8, 58, 'slot', 3) + R(362, 378, 8, 58, 'slot', 3) + R(318, 396, 24, 14, 'knob', 3) + R(354, 396, 24, 14, 'knob', 3) + T(348, 392, '', 'dl')),
      H('spb', R(256, 390, 46, 78, 'hit', 4) + R(276, 396, 8, 58, 'slot', 3) + R(268, 398, 24, 11, 'knob', 3) + T(280, 466, 'SPD BRK', 'dl')),
      H('flp', R(400, 390, 54, 78, 'hit', 4) + R(416, 396, 8, 58, 'slot', 3) + R(408, 398, 24, 11, 'knob', 3) + [0, 1, 2, 3, 'F'].map((t, i) => T(440, 404 + i * 12.5, t, 'dl')).join('') + T(424, 466, 'FLAPS', 'dl')),
      H('brk', R(318, 452, 60, 36, 'hit', 4) + C(348, 464, 9, 'rim') + R(345, 456, 6, 16, 'knob', 2) + T(348, 485, 'PARK BRK', 'dl')),
      H('stick', R(38, 344, 70, 96, 'hit', 6) + stick(72)), stick(608),
      H('ped', R(120, 366, 104, 64, 'hit', 6) + P('M130 374h34l-3 44h-28zM180 374h34l-3 44h-28z', 'o f') + P('M134 386h26M134 396h26M184 386h26M184 396h26', 'o2')), P('M466 374h34l-3 44h-28zM516 374h34l-3 44h-28z', 'o f') + P('M470 386h26M470 396h26M520 386h26M520 396h26', 'o2'),
      T(72, 456, 'CAPTAIN', 'lab'), T(608, 456, 'FIRST OFFICER', 'lab'),
    ].join(''));
  },
};

const LIT = {
  bat: ['Battery', 'Electrical power. First ON, last OFF. Without it, no switch here works.'],
  bcn: ['Beacon', 'Red flashing light. “The engines run or will run. Stay away.”'],
  nav: ['Nav lights', 'Red left, green right, white on the tail. Other pilots see which way you fly.'],
  str: ['Strobes', 'White flashes. ON when you are on a runway or in the air.'],
  ldg: ['Landing lights', 'ON for take-off and landing, so that others see you.', kbd('L')],
  pit: ['Probe heat', 'Keeps ice out of the airspeed sensor.'],
};
LABS.lights = {
  s: { bat: 0, bcn: 0, nav: 0, str: 0, ldg: 0, pit: 0, last: 'bat' },
  do: { sw: (s, a) => ({ [a]: s[a] ? 0 : 1, last: a }) },
  panel(s) {
    const [t, d, k] = LIT[s.last];
    return `<div class="sws">${Object.keys(LIT).map((q) => `<button class="sw2${s[q] ? ' on' : ''}${s[q] && !s.bat ? ' dead' : ''}" data-do="sw" data-arg="${q}" aria-pressed="${!!s[q]}"><i></i>${LIT[q][0]}</button>`).join('')}</div><div class="info solo"><div class="on"><b>${t}</b>${k ? `<em>${k}</em>` : ''}<p>${d}</p></div></div>`;
  },
  view(s) {
    const on = (k) => s.bat && s[k], lamp = (x, y, c, cls = '') => `<g class="${cls}">${C(x, y, 15, `halo ${c}`)}${C(x, y, 5, `bulb ${c}`)}</g>`;
    return V(680, 500, 'Aircraft from above with its lights', [
      G('translate(340 78) scale(1.08)', [
        on('ldg') ? '<path class="beam" d="M-24 122L-92 -70H20Z"/><path class="beam" d="M24 122L92 -70H-20Z"/>' : '',
        a320Top(),
        on('nav') ? lamp(-172, 204, 'lr') + lamp(172, 204, 'lg') + lamp(0, 374, 'lw') : '',
        on('bcn') ? lamp(0, 160, 'lr', 'blink') : '', on('str') ? lamp(-172, 214, 'lw', 'flash') + lamp(172, 214, 'lw', 'flash') : '',
        on('pit') ? lamp(-13, 14, 'la') + lamp(13, 14, 'la') : '',
        s.bat ? P('M-12 20Q0 12 12 20L14 27Q0 20 -14 27Z', 'lit') : '',
      ].join('')),
      on('nav') ? T(150, 270, 'RED: LEFT', 'lab fr', 'end') + T(534, 270, 'GREEN: RIGHT', 'lab fg', 'start') : '',
      T(30, 44, 'BATTERY', 'lab', 'start'), T(30, 74, s.bat ? 'ON' : 'OFF', `big ${s.bat ? 'fg' : 'fd'}`, 'start'), !s.bat && ['bcn', 'nav', 'str', 'ldg', 'pit'].some((k) => s[k]) ? T(30, 96, 'no power, no light', 'rowm fa', 'start') : '',
    ].join(''));
  },
};

const START = {
  pump: ['Fuel pump', 'Cessna. Pushes fuel to the piston engine.'], mixt: ['Mixture', 'Cessna. Fuel and air together. In: rich, the engine can run.'], magn: ['Magnetos', 'Cessna. They make the sparks. Two of them, so that one can fail.'], strt: ['Starter', 'Cessna. Hold it until the engine runs.', kbd('I')],
  apu: ['APU', 'Airbus. A small engine in the tail. It gives air and power before the big engines run.'], mst: ['Engine masters', 'Airbus. One switch starts each engine.'], fir: ['Fire button and agent', 'Airbus. The button cuts everything to a burning engine. The agent then fires the extinguisher.'], xpd: ['Transponder 7700', 'The emergency code. Every radar screen shows you in red.'],
};
LABS.start = {
  s: { pick: 'pump' },
  view() {
    const X = [100, 258, 418, 578], A = 176, B = 392, box = (k, i, y, b, l) => hot(k, START[k][0], R(X[i] - 72, y - 78, 144, 150, 'tl', 4) + b(X[i], y - 18) + T(X[i], y + 56, l, 'rowt'));
    return V(680, 500, 'Switches of the Cessna and of the Airbus', [
      T(28, 74, 'CESSNA 172', 'ttl', 'start'), L(140, 68, 650, 68, 'o3'), T(28, 290, 'AIRBUS A320', 'ttl', 'start'), L(148, 284, 650, 284, 'o3'),
      box('pump', 0, A, (x, y) => R(x - 15, y - 32, 30, 60, 'rock on', 5) + R(x - 9, y - 26, 18, 24, 'rk', 3) + T(x + 24, y - 14, 'ON', 'rowm', 'start') + T(x + 24, y + 22, 'OFF', 'rowm', 'start'), 'Fuel pump'),
      box('mixt', 1, A, (x, y) => L(x - 46, y, x - 4, y, 'col') + R(x - 54, y - 14, 10, 28, 'o f', 2) + C(x + 16, y, 24, 'knobr') + C(x + 16, y, 14, 'knobr2'), 'Mixture'),
      box('magn', 2, A, (x, y) => C(x, y, 26, 'rim') + ['OFF', 'R', 'L', 'BOTH', 'START'].map((t, i) => { const p = pol(x, y, 40, -96 + i * 48); return T(p[0] + (i === 4 ? 4 : i === 0 ? -2 : 0), p[1] + 4, t, 'dl'); }).join('') + G(`rotate(48 ${x} ${y})`, R(x - 4, y - 20, 8, 40, 'knob', 3)), 'Magnetos'),
      box('strt', 3, A, (x, y) => C(x, y, 30, 'o f') + E(x, y, 5, 40, 'o f') + arc(x, y, 46, 30, 130, 'way now') + P(`M${pol(x, y, 46, 134).map(n1).join(' ')}l10 -3l-3 -9z`, 'mag'), 'Starter'),
      box('apu', 0, B, (x, y) => R(x - 26, y - 28, 52, 52, 'pb2', 4) + T(x, y - 7, 'APU', 'dl') + R(x - 18, y + 2, 36, 14, 'avail', 2) + T(x, y + 13, 'AVAIL', 'dl fg'), 'APU'),
      box('mst', 1, B, (x, y) => [-28, 28].map((d, i) => R(x + d - 5, y - 26, 10, 48, 'slot', 3) + R(x + d - 12, y - 26, 24, 14, 'knob', 3) + T(x + d, y + 36, `ENG ${i + 1}`, 'dl')).join(''), 'Engine masters'),
      box('fir', 2, B, (x, y) => R(x - 56, y - 26, 54, 44, 'pb2 red2', 4) + T(x - 29, y + 1, 'FIRE', 'dl fr') + R(x + 10, y - 26, 44, 18, 'pb2', 3) + T(x + 32, y - 13, 'AGENT 1', 'dl xs') + R(x + 10, y, 44, 18, 'pb2', 3) + T(x + 32, y + 13, 'AGENT 2', 'dl xs'), 'Fire and agent'),
      box('xpd', 3, B, (x, y) => R(x - 48, y - 28, 96, 52, 'scr', 5) + T(x, y + 8, '7700', 'freq fr'), 'Transponder'),
    ].join(''));
  },
};

const PAPI = [2.5, 2.83, 3.17, 3.5];
LABS.papi = {
  s: { g: 3 },
  lamps: (g) => PAPI.map((a) => g > a), // true = white; first = outer light
  note(s) { const n = this.lamps(+s.g).filter(Boolean).length; return `<div class="fb ${n === 2 ? 'ok' : 'no'}">${['Four red: much too low. <b>“All red, you’re dead.”</b> Climb now.', 'Three red: a little low. Add some power.', '<b>“Red over white, you’re all right.”</b> Two and two: on the 3 degree path.', 'Three white: a little high. Reduce power.', 'Four white: much too high.'][n]}</div>`; },
  view(s) {
    const g = +s.g, w = this.lamps(g), t = (g - 2) / 2, top = 96, hgt = 74 + t * 96, bot = top + hgt, wt = 15, wb = 104;
    const rx = (y, k) => 400 + k * (wt + (wb - wt) * (y - top) / hgt), g0 = 456, thr = 590, x = 120, y = g0 - (thr - x) * tan(g * RAD) * 3.1, on = g0 - (thr - x) * tan(3 * RAD) * 3.1;
    return V(680, 500, 'PAPI lights seen from the cockpit, and the approach from the side', [
      clip('<rect x="24" y="24" width="632" height="268" rx="4"/>', R(24, 24, 632, 62, 'dusk') + P('M24 86L120 70L210 82L300 66L420 80L520 64L656 80V88H24Z', 'hill') + R(24, 86, 632, 210, 'field') + L(24, 86, 656, 86, 'hz') + P(`M${400 - wt} ${top}H${400 + wt}L${400 + wb} ${bot}H${400 - wb}Z`, 'rw o') + P(`M400 ${top + 8}V${bot - 34}`, 'w2', 'stroke-dasharray="10 9"') + range(8).map((i) => { const k = (i - 3.5) / 4.6; return L(rx(bot - 20, k), bot - 20, rx(bot - 6, k), bot - 6, 'w2'); }).join('')
        + w.map((q, i) => { const X = rx(bot - hgt * 0.3, -1) - 58 - (3 - i) * 44, Yy = bot - hgt * 0.3; return C(X, Yy, 20, `halo ${q ? 'lw' : 'lr'}`) + C(X, Yy, 10, `bulb ${q ? 'lw' : 'lr'}`); }).join('')),
      T(40, 50, 'WHAT YOU SEE', 'lab nh', 'start'), T(40, 330, 'WHERE YOU ARE', 'lab', 'start'),
      L(24, g0, 656, g0, 'o'), R(thr - 20, g0 + 1, 86, 8, 'rw o'), L(x, on, thr, g0, 'way thin'), T(330, g0 - (thr - 330) * tan(3 * RAD) * 3.1 + (g > 3.1 ? 24 : -14), 'path: 3°', 'rowm'), L(x, y, thr, g0, abs(g - 3) < 0.18 ? 'way done' : 'way bad'),
      G(`translate(${x} ${n1(y - 2)}) rotate(4) scale(.24)`, cessnaSide()), T(656, 330, `${g.toFixed(1)}°`, `big ${w.filter(Boolean).length === 2 ? 'fg' : 'fr'}`, 'end'),
    ].join(''));
  },
};

const RWY = {
  num: ['Runway number', 'The heading divided by 10. Runway 09 = heading 090. The other end is 27.'],
  hold: ['Hold-short lines', 'Two solid and two dashed yellow lines. Solid on your side: stop and ask.'],
  sock: ['Windsock', 'It points away from the wind. Straight out: 15 knots or more. Try the slider.'],
  papi: ['PAPI', 'Four lights on the left of the runway. Two white, two red: on the path.'],
};
LABS.runway = {
  s: { pick: 'hold', w: 15 },
  ctl: (s) => (s.pick === 'sock' ? slider('w', 0, 20, s.w, 'Wind', '0\u00a0kt', '20\u00a0kt') : ''),
  view(s) {
    const lift = clamp(s.w / 15, 0, 1), an = 86 - lift * 84, sock = G(`translate(544 336) rotate(${n1(an)})`, range(5).map((i) => { const a = 13 - i * 1.7, b = 13 - (i + 1) * 1.7; return P(`M${i * 17} ${-a}L${i * 17 + 17} ${-b}V${b}L${i * 17} ${a}Z`, i % 2 ? 'sockw' : 'socko'); }).join(''));
    const cx = 566, cy = 92;
    return V(680, 500, 'The beginning of runway 09 seen from above, runway direction up', [
      R(130, 14, 92, 470, 'rw'), L(134, 14, 134, 484, 'w2'), L(218, 14, 218, 484, 'w2'),
      range(8).map((i) => L(144 + i * 9.2, 426, 144 + i * 9.2, 470, 'w3')).join(''), P('M176 330V14', 'w2', 'stroke-dasharray="34 22"'),
      hot('num', RWY.num[0], R(136, 346, 80, 66, 'hit', 6) + T(176, 398, '09', 'rwnum')),
      hot('papi', RWY.papi[0], R(18, 168, 104, 44, 'hit', 6) + ['lw', 'lw', 'lr', 'lr'].map((c, i) => C(36 + i * 23, 190, 12, `halo ${c}`) + C(36 + i * 23, 190, 6, `bulb ${c}`)).join('')),
      P('M222 176L262 196H500V262H262L222 282Z', 'rw'), P('M222 178L262 196H500M222 280L262 262H500', 'yline'), P('M500 229H330', 'yline'),
      hot('hold', RWY.hold[0], R(272, 184, 54, 90, 'hit', 4) + P('M284 196V262M292 196V262', 'yline w2', 'stroke-dasharray="9 5"') + P('M304 196V262M312 196V262', 'yline w2')),
      planeTop(412, 229, 3, -90, 'pl hi'), T(412, 292, 'YOU', 'lab'),
      T(322, 292, 'SOLID: STOP', 'lab fa', 'start').replace('322', '300'), T(292, 172, 'dashed: runway side', 'rowm', 'start'),
      hot('sock', RWY.sock[0], R(516, 310, 140, 128, 'hit', 6) + L(544, 330, 544, 430, 'col') + sock), T(586, 462, `WIND ${s.w}\u00a0kt`, 'mono fc'), s.w > 2 ? arrow(440, 400, 460 + s.w * 2.4, 400, 'cc', 3, 10) : '', L(516, 432, 572, 432, 'o2'),
      C(cx, cy, 62, 'rim') + range(12).map((i) => { const a = i * 30 - 90, p = pol(cx, cy, 58, a), q = pol(cx, cy, 51, a), n = pol(cx, cy, 39, a); return L(p[0], p[1], q[0], q[1], 'w1') + T(n[0], n[1] + 4, ['N', 3, 6, 'E', 12, 15, 'S', 21, 24, 'W', 30, 33][i], i === 3 ? 'dn fm' : 'dn'); }).join('') + planeTop(cx, cy, 1.2, 0, 'pl') + P(`M${cx} ${cy - 63}l-5 -9h10z`, 'mag'),
      T(486, 80, 'HEADING', 'lab', 'end'), T(486, 108, '090', 'big fm', 'end'), T(486, 130, 'east', 'rowm', 'end'),
    ].join(''));
  },
};

// ============================================================================ 6. RADIO
const line = (who, text, cls = '') => `<div class="rl ${cls}"><b>${who}</b><p>${text}</p></div>`;
const radio = (head, body) => `<div class="rt"><div class="rth"><span>COM 1</span><b>118<i>.</i>10</b><span>${head}</span></div>${body}</div>`;
const CALLP = [
  [['Who you call', 'Skyhaven Tower'], ['Who you are', 'Skyhawk Kilo Alpha'], ['Where you are', 'holding point Alpha 1'], ['What you want', 'ready for departure'], [2, 0, 3, 1], 'Skyhawk Kilo Alpha, Skyhaven Tower, runway 09, cleared for take-off.'],
  [['Who you call', 'Skyhaven Tower'], ['Who you are', 'Skyhawk Kilo Alpha'], ['Where you are', '8 miles from the airport, 2000 feet'], ['What you want', 'inbound for landing'], [1, 3, 0, 2], 'Skyhawk Kilo Alpha, Skyhaven Tower. Join left downwind runway 09.'],
];
LABS.build = {
  s: { c: 0, n: 0, bad: -1 },
  do: { put: (s, a) => (+a === s.n ? { n: s.n + 1, bad: -1 } : { bad: +a }), next: (s) => ({ c: 1 - s.c, n: 0, bad: -1 }) },
  chips(s) {
    const c = CALLP[s.c];
    return `<div class="ask">${c[4].map((i) => `<button class="ans chip${i < s.n ? ' used' : ''}${i === s.bad ? ' no' : ''}" ${i < s.n ? 'disabled' : ''} data-do="put" data-arg="${i}"><span>${c[i][1]}</span></button>`).join('')}</div><div class="fb ${s.bad >= 0 ? 'no' : s.n === 4 ? 'ok' : ''}" aria-live="polite">${s.bad >= 0 ? `Not yet. Next is: ${c[s.n][0].toLowerCase()}.` : s.n === 4 ? 'A perfect call. Short, and in the right order.' : ''}</div>${s.n === 4 ? `<button class="btn ghost sm" data-do="next">${s.c ? 'First call again' : 'Another call'}</button>` : ''}`;
  },
  view(s) {
    const c = CALLP[s.c];
    return radio('SKYHAVEN TOWER', `<ol class="slots">${range(4).map((i) => `<li class="${i < s.n ? 'full' : i === s.n ? 'cur' : ''}"><small>${i + 1}. ${c[i][0]}</small><b>${i < s.n ? c[i][1] : '&nbsp;'}</b></li>`).join('')}</ol>${s.n === 4 ? line('TOWER', c[5], 'atc') : '<div class="rl ghosted"><b>TOWER</b><p>waiting for your call</p></div>'}`);
  },
};

const NATO = 'Alpha Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu'.split(' ');
LABS.alpha = {
  s: { w: 'SKA' },
  do: { add: (s, a) => ({ w: (s.w.length >= 8 ? '' : s.w) + a }), clear: () => ({ w: '' }), say: (s) => { const y = globalThis.speechSynthesis; if (y && s.w) { const u = new SpeechSynthesisUtterance([...s.w].map((c) => NATO[c.charCodeAt(0) - 65]).join(', ')); u.lang = 'en-GB'; u.rate = 0.9; y.cancel(); y.speak(u); } return {}; } },
  strip(s) { return `<div class="spell"><b>${s.w || '&nbsp;'}</b><p>${[...s.w].map((c) => NATO[c.charCodeAt(0) - 65]).join(' ') || 'tap the letters'}</p></div><div class="btns two"><button class="btn ghost sm" data-do="say">Hear it</button><button class="btn ghost sm" data-do="clear">Clear</button></div>`; },
  view(s) { return `<div class="abc">${NATO.map((w) => `<button data-do="add" data-arg="${w[0]}" class="${s.w.includes(w[0]) ? 'on' : ''}"><b>${w[0]}</b><span>${w}</span></button>`).join('')}</div>`; },
};

LABS.readback = {
  s: { ans: -1 },
  opts: [['“Roger.”', false, 'Not enough. The controller cannot hear what you understood.'], ['“Cleared for take-off runway 09, Skyhawk Kilo Alpha.”', true, 'Right. You repeat the clearance and say who you are. An error is heard at once.'], ['“OK, we go now.”', false, 'No. Which runway? Which aircraft? Use the standard words.']],
  ask(s) { return ask(s.ans, this.opts); },
  view: (s) => radio('SKYHAVEN TOWER', line('TOWER', 'Skyhawk Kilo Alpha, runway <u>09</u>, <u>cleared for take-off</u>.', 'atc') + (s.ans < 0 ? '<div class="rl me ghosted"><b>YOU</b><p>your turn</p></div>' : line('YOU', LABS.readback.opts[s.ans][0].slice(1, -1), s.ans === 1 ? 'me good' : 'me wrong')) + (s.ans < 0 ? '' : s.ans === 1 ? line('TOWER', 'The controller hears it and compares every word.', 'note') : line('TOWER', 'Skyhawk Kilo Alpha, read back.', 'atc')) + '<div class="rtip"><b>“Say again”</b> You did not understand. Never guess.</div>'),
};

LABS.word = {
  s: { ans: -1 },
  opts: [['“Ready for take-off”', false, 'No. If the radio is bad, somebody hears only “take-off”, and rolls.'], ['“Ready for departure”', true, 'Right. “Take-off” is said only in the take-off clearance. This rule came from the worst accident in history.']],
  ask(s) { return ask(s.ans, this.opts); },
  view(s) {
    const ok = s.ans === 1;
    return V(680, 500, 'Aircraft waiting before the runway', [
      R(20, 70, 640, 70, 'rw o'), P('M116 105H640', 'w2', 'stroke-dasharray="30 20"'), T(70, 116, '09', 'rwnum sm'),
      P('M140 140V250H60V330H620V250H220V140', 'none'), R(150, 140, 74, 150, 'rw'), P('M150 176H224M150 183H224', 'yline w2', 'stroke-dasharray="9 5"'), P('M150 193H224M150 200H224', 'yline w2'),
      planeTop(187, 244, 3, 0, 'pl hi'), T(240, 202, 'HOLD SHORT', 'lab fa', 'start'), T(240, 248, 'YOU ARE HERE', 'lab', 'start'),
      s.ans === 0 ? planeTop(420, 105, 3, 90, 'pl bad') + T(420, 60, 'ANOTHER AIRCRAFT ON THE RUNWAY', 'lab fr') : '',
      L(40, 372, 640, 372, 'way thin'), P('M400 372H640', 'way done'), C(400, 372, 9, 'lamp on'), T(400, 348, 'CLEARANCE', 'lab fg'),
      T(210, 408, 'BEFORE', 'lab'), T(210, 442, '“departure”', `say2 ${ok ? 'fg' : ''}`), T(530, 408, 'ONLY HERE', 'lab'), T(530, 442, '“take-off”', 'say2 fg'),
    ].join(''));
  },
};

const URG = [['The only engine stops.', 0, 'Life is in danger. MAYDAY, three times. You get priority over everyone.'], ['A passenger feels ill. The aircraft flies normally.', 1, 'Urgent, but not yet life-threatening. PAN-PAN, three times.'], ['There is a fire on board.', 0, 'Fire is always MAYDAY. Say it early.'], ['You are lost. You have a lot of fuel.', 1, 'You need help, and you have time. PAN-PAN.']];
LABS.urgent = {
  s: { i: 0, a: -1 },
  do: { tap: (s, a) => ({ a: +a }), next: (s) => ({ i: (s.i + 1) % URG.length, a: -1 }) },
  ctl(s) { const u = URG[s.i], ok = s.a === u[1]; return `<p class="sit"><small>Situation ${s.i + 1} of ${URG.length}</small>${u[0]}</p><div class="fb ${s.a < 0 ? '' : ok ? 'ok' : 'no'}" aria-live="polite">${s.a < 0 ? '' : ok ? u[2] : 'Think: is life in danger right now?'}</div>${ok ? '<button class="btn ghost sm" data-do="next">Next situation</button>' : ''}`; },
  view(s) {
    const card = (i, w, t, d, cls, k) => `<button class="urg ${cls}${s.a === i ? (URG[s.i][1] === i ? ' ok' : ' no') : ''}" data-do="tap" data-arg="${i}"><b>${w}</b><i>${w} &nbsp; ${w}</i><span>${t}</span><small>${d}</small>${k}</button>`;
    return `<div class="urgs">${card(0, 'MAYDAY', 'Life is in danger', 'Engine failure, fire. Priority over everyone.', 'red', `<em>in this simulator ${kbd('M')}</em>`)}${card(1, 'PAN-PAN', 'Urgent', 'You need help. Not yet life-threatening.', 'amb', '')}</div>`;
  },
};

const SQK = [['Your engine burns.', '7700', 'EMERGENCY'], ['Your radio is dead.', '7600', 'RADIO FAIL'], ['Somebody takes the aircraft by force.', '7500', 'HIJACK']];
LABS.squawk = {
  s: { i: 0, c: '' },
  do: { key: (s, a) => ({ c: (s.c.length >= 4 ? '' : s.c) + a }), next: (s) => ({ i: (s.i + 1) % 3, c: '' }) },
  ctl(s) {
    const full = s.c.length === 4, ok = s.c === SQK[s.i][1];
    return `<p class="sit"><small>Situation ${s.i + 1} of 3</small>${SQK[s.i][0]}</p><div class="xp"><output class="${full ? (ok ? 'ok' : 'no') : ''}">${s.c.padEnd(4, '–')}</output><div>${range(8).map((n) => `<button data-do="key" data-arg="${n}">${n}</button>`).join('')}</div></div>
<div class="fb ${full ? (ok ? 'ok' : 'no') : ''}" aria-live="polite">${full ? (ok ? 'Every radar screen now shows it.' : `Not this one. Use ${SQK[s.i][1]}.`) : 'Find the code under the radar. Dial it.'}</div>${ok ? '<button class="btn ghost sm" data-do="next">Next situation</button>' : ''}`;
  },
  view(s) {
    const hit = SQK.find((q) => q[1] === s.c), cx = 340, cy = 236, r = 212;
    return V(680, 500, 'Radar screen of the controller', [
      C(cx, cy, r, 'scr'), [70, 141].map((q) => C(cx, cy, q, 'rad')).join(''), L(cx - r, cy, cx + r, cy, 'rad'), L(cx, cy - r, cx, cy + r, 'rad'),
      range(36).map((i) => { const p = pol(cx, cy, r, i * 10), q = pol(cx, cy, r - (i % 3 ? 5 : 10), i * 10); return L(p[0], p[1], q[0], q[1], 'rad'); }).join(''),
      `<g class="sweep"><path d="M${cx} ${cy}L${cx} ${cy - r}A${r} ${r} 0 0 0 ${n1(cx - r * 0.5)} ${n1(cy - r * 0.866)}Z"/><line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - r}"/></g>`,
      [[238, 150, 'SKY 214', '3400'], [452, 330, 'SKY 58', '1200']].map(([x, y, a, b]) => R(x - 4, y - 4, 8, 8, 'blip') + T(x + 14, y, a, 'rowm fg', 'start') + T(x + 14, y + 16, b, 'rowm fg', 'start')).join(''),
      `<g class="${hit ? 'blink slow' : ''}">${hit ? C(420, 176, 24, 'blipr') : ''}${R(414, 170, 12, 12, hit ? 'blip bad' : 'blip')}</g>`, T(456, 172, 'VT-SKA', `mono ${hit ? 'fr' : 'fg'}`, 'start'), T(456, 194, hit ? hit[2] : s.c.length === 4 ? s.c : '7000', `mono ${hit ? 'fr' : 'fg'}`, 'start'),
      T(340, 484, '7700 EMERGENCY     7600 RADIO     7500 HIJACK'.replace(/ {5}/g, ' &#160; · &#160; '), 'lab'),
    ].join(''));
  },
};

LABS.unable = {
  s: { ans: -1 },
  opts: [['Turn left. The controller said so.', false, 'No. The controller cannot see what you see. You are responsible for the aircraft.'], ['“Unable, storm on the left.”', true, 'Right. A normal word. The pilot has the final decision.'], ['Say nothing, fly straight on', false, 'No. The controller thinks that you turn. Say what you do.']],
  ask(s) { return ask(s.ans, this.opts); },
  view: (s) => radio('SKYHAVEN APPROACH', line('CONTROL', 'Skyhawk Kilo Alpha, turn left heading 040.', 'atc') + (s.ans < 0 ? '<div class="rl me ghosted"><b>YOU</b><p>there is a big storm on the left</p></div>' : line('YOU', ['Left heading 040, Skyhawk Kilo Alpha.', 'Unable, storm on the left, Skyhawk Kilo Alpha.', '…'][s.ans], s.ans === 1 ? 'me good' : 'me wrong')) + (s.ans === 1 ? line('CONTROL', 'Skyhawk Kilo Alpha, roger, continue present heading.', 'atc') : '')
    + '<div class="rtip"><b>“Unable”</b> You cannot do what the controller asked.</div><div class="rtip"><b>“Going around”</b> You stop the landing and climb away.</div>'),
};

// ============================================================================ chapters
/** a cut-out of a lesson picture, for the quick checks */
const cut = (lab, st, box) => LABS[lab].view({ ...LABS[lab].s, ...st }).replace(/viewBox="[^"]*"/, `viewBox="${box}"`);
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h17m-7-7 7 7-7 7"/></svg>'; // from .work/design/icons.html
const icon = (body) => `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const CHAPTERS = [
  {
    id: 'path', title: 'How does anyone fly for the first time?', short: 'From your first lesson to captain', minutes: 5,
    icon: icon('<path d="M2 21h5v-5h5v-5h5V6h5M3 12l8-8M6 4h5v5"/>'),
    steps: () => [
      step('ladder', 'Ten small steps', 'Nobody flies alone on day one. The risk is removed step by step. Tap each one.', info(Object.fromEntries(LADDER.map(([k, t, , d]) => [k, [t, d]])))),
      step('dual', 'Two sets of controls', 'The instructor can take over in one second. They say “I have control”. What do you do?', dyn('dual', 'ask')),
      step('circuit', 'One new thing per lesson', 'You fly round and round the airport. This is the “circuit”. Choose a lesson.', btns([['Straight and level', { pick: 'level' }], ['Climbs and turns', { pick: 'turn' }], ['Slow flight, stalls', { pick: 'stall' }], ['Take-offs', { pick: 'to' }], ['Landings', { pick: 'ldg' }]], 'many') + info({ level: ['Lesson one', 'Only this, at a safe height. The instructor does the take-off and the landing.'], turn: ['Climbs and turns', 'One thing at a time. Up, down, left, right.'], stall: ['Slow flight and stalls', 'At a safe height, again and again, until the recovery is automatic.'], to: ['Take-offs', 'You know how to fly now. So you may leave the ground yourself.'], ldg: ['Landings', '50, 100, 150 of them. This is the hard part, so you do it the most.'] })),
      step('sudden', 'The surprise before solo', 'The instructor closes the throttle without warning: “Engine failure!” What first?', dyn('sudden', 'ask')),
      step('sim', 'The room that flies', 'A full-flight simulator is a real cockpit on moving legs. Try what nobody tries in the air.', btns([['Normal flight', { sc: 0 }], ['Engine fire', { sc: 1 }], ['Engine failure', { sc: 2 }], ['Storm', { sc: 3 }]], 'two') + '<div class="info solo"><div class="on"><b>40 to 50 hours for each airliner type</b><p>After it, a new airline pilot needs only a few practice landings in the real jet.</p></div></div>'),
      step('hours', 'What may you do, and when?', 'Slowly, and never alone until you have proved it many times. Drag your flight hours.', slider('v', 0, 100, 0, 'Your flight hours', 'day one', '5000 h') + '<div class="info solo"><div class="on"><p>You learn to ride a bike by falling. In aviation, the training removes the fall.</p></div></div>'),
    ],
    quiz: [
      ['When do you fly alone for the first time?', ['On the first day', 'After about 15 to 25 hours', 'After 200 hours'], 1, 'On a calm day, after three good landings.', () => cut('circuit', { pick: 'ldg' }, '50 100 580 300')],
      ['You have a commercial licence. May you fly an Airbus now?', ['Yes, all aircraft', 'Only by day', 'No, first a type rating'], 2, 'Each airliner type has its own course and simulator hours.', () => V(400, 170, 'Airbus A320', L(20, 140, 380, 140, 'o2') + G('translate(200 140) scale(2.3)', a320Side()))],
      ['Who is in command on your first airline flights?', ['A training captain', 'You', 'The autopilot'], 0, 'You are the First Officer, for years.', () => cut('dual', { ans: 0 }, '20 150 640 340')],
    ],
    end: 'This simulator follows the same order. It teaches habits. It does not replace a real instructor and aircraft.',
  },
  {
    id: 'safe', title: 'Why is it safe to carry 180 people?', short: 'Ten layers that catch every mistake', minutes: 5,
    icon: icon('<path d="M12 3 2 8l10 5 10-5ZM2 12.500l10 5 10-5M2 17l10 5 10-5"/>'),
    steps: () => [
      step('layers', 'Nobody is perfect', 'So flying never depends on one person. Send an error. Then take away the layer that stops it.', dyn('layers', 'threats') + dyn('layers', 'msg')),
      step('takeoff', 'The same words, every flight', 'Two pilots, two jobs. One flies, one checks. Drag, and hear what they say.', slider('v', 0, 100, 0, 'Take-off', 'brakes off', 'airborne') + dyn('takeoff', 'note')),
      step('spares', 'A spare for everything', 'One failure never ends the flight. Tap a system to break one part of it.', info(Object.fromEntries(Object.entries(SPARE).map(([k, [t, , d]]) => [k, [t, d]])))),
      step('margins', 'Never at the limit', 'The rules keep space between you and the danger.', btns([['Fuel', { pick: 'fuel' }], ['Speed', { pick: 'speed' }], ['Weather', { pick: 'wx' }], ['Rest', { pick: 'rest' }]], 'two') + info({ fuel: ['Extra fuel', 'Enough for the flight, for a second airport, and 30 minutes more.'], speed: ['Extra speed', 'You always fly well above the speed where the wing stops flying.'], wx: ['Weather limits', 'If you do not see the runway at the minimum height, you do not land.'], rest: ['Duty hours', 'There is a maximum, so that pilots are not tired.'] }) + dyn('margins', 'ctl')),
      step('captain', 'What a captain really does', 'A storm is on your route. The passengers want to arrive on time. You decide.', dyn('captain', 'ask')),
    ],
    quiz: [
      ['At 1000 feet the approach is not stable. What do you do?', ['Continue carefully', 'Go around', 'Ask the cabin crew'], 1, 'Nobody is punished for a go-around.', () => cut('gate', { c: 1 }, '20 144 640 296')],
      ['How often must an airline pilot pass a simulator check?', ['Once in the career', 'Every 5 years', 'Every 6 months'], 2, 'Twice a year, for the whole career. If you fail, you do not fly.', () => cut('sim', { sc: 3, a: -9, dy: -10 }, '30 90 600 370')],
      ['One of two engines fails after take-off.', ['It can still climb', 'It must land on a road', 'It can only fly down'], 0, 'It can take off and climb on one engine.', () => cut('spares', { pick: 'eng' }, '130 100 420 250')],
    ],
    end: 'The captain’s real job: manage these layers, think ahead, and make the safe decision.',
  },
  {
    id: 'habits', title: 'The habits of a real pilot', short: 'Fly first. Then navigate. Then talk.', minutes: 7,
    icon: icon('<path d="M5 4h14v17H5ZM9 5.500V2h6v3.500M8 10.500 9.500 12l2.500-3M8 16.500 9.500 18l2.500-3M14.500 11h2M14.500 17h2"/>'),
    steps: () => [
      step('order', 'What first?', 'A warning light. The nose drops. The radio calls you. Everything at once.', dyn('order', 'msg')),
      step('scan', 'Do not stare. Scan.', 'Your eyes move all the time, and always come back to attitude. Follow the pink ring.', dyn('scan', 'msg') + '<button class="btn ghost sm" data-do="show">Show me the rhythm</button>'),
      step('flow', 'Hand first, then paper', 'You set the switches from memory, in a fixed path: the “flow”. Then you read the checklist.', dyn('flow', 'msg')),
      step('early', 'Small and early', 'Look, make a small correction, wait, look again. What if you wait too long?', slider('d', 0, 100, 12, 'When do you correct?', 'early', 'late') + '<div class="info solo"><div class="on"><p>Big late corrections are how approaches go unstable.</p></div></div>'),
      step('sterile', 'The quiet cockpit', 'Below 10 000 feet and on the ground: no talk, except about the flight. Fly down.', slider('v', 0, 100, 0, 'Descend', '18 000 ft', 'ground') + '<div class="info solo"><div class="on"><b>Why?</b><p>The busy part of the flight is near the ground. This rule is the “sterile cockpit”.</p></div></div>'),
      step('gate', 'Land, or go around?', 'At 1000 feet everything must be stable. Four approaches. You decide.', dyn('gate', 'ctl')),
      step('deck', 'Eight more habits', 'Small situations from real flights.', dyn('deck', 'ctl'), 'deck'),
    ],
    quiz: [
      ['A warning light comes on. What is your first job?', ['Fly the aircraft', 'Find the light in the book', 'Call the tower'], 0, 'Aviate, navigate, communicate. Always in this order.', () => V(400, 180, 'Attitude indicator, banked', gauges.ai(200, 90, 84, -8, 28))],
      ['A go-around means that…', ['you failed', 'you broke a rule', 'your judgement works'], 2, 'A go-around is a success.', () => cut('gate', { c: 1, a: 0 }, '20 144 640 296')],
      ['You go down through 9000 feet. Your colleague tells a joke.', ['Laugh and answer', '“Later.” Only the flight now.', 'Tell a better one'], 1, 'Below 10 000 feet the cockpit is sterile.', () => cut('sterile', { v: 50 }, '20 60 640 350')],
    ],
    end: 'Slow is smooth, smooth is fast. These habits are what makes a pilot, more than quick hands.',
  },
  {
    id: 'wing', title: 'How an aeroplane flies', short: 'Four forces, one wing, three controls', minutes: 8,
    icon: icon('<path d="M2 14c3-6 9-6 13-4 3 1.500 5 3 7 4-7 1.500-14 2-20 0ZM3 7c5-3.500 10-2.500 18 1M3 19c6 1.500 12 1.500 18 0"/>'),
    steps: () => [
      step('forces', 'Four forces', 'Lift up, weight down, thrust forward, drag back. In steady flight they are in balance. Change the thrust.', slider('th', 0, 100, 50, 'Thrust', 'idle', 'full') + dyn('forces', 'note')),
      step('aoa', 'The angle makes the lift', '“Angle of attack” is the angle between the wing and the air. Go past 15°.', slider('a', 0, 20, 4, 'Angle of attack', '0°', '20°', 0.5) + dyn('aoa', 'note')),
      step('slow', 'Slow means nose up', 'Lift also grows with speed: double the speed, four times the lift. Now fly slower.', slider('v', 44, 110, 110, 'Speed', '44\u00a0kt', '110\u00a0kt') + dyn('slow', 'note')),
      step('surfaces', 'Three controls, three moves', 'Hold a key, or drag the aircraft. Pull back, and the nose goes up.', dyn('surfaces', 'keys') + '<div class="info solo"><div class="on"><p>The rudder does not turn you. It aligns the nose with the air, and steers on the runway.</p></div></div>'),
      step('turn', 'How a turn works', 'An aircraft turns by banking. Tilt the lift and look at the height.', slider('b', 0, 60, 0, 'Bank angle', 'level', '60°') + btns([['Pull back a little', { pull: 1 }], ['Do not pull', { pull: 0 }]], 'two') + dyn('turn', 'note')),
      step('flaps', 'Flaps: fly slowly, safely', 'Flaps change the shape of the wing. More lift at low speed, and more drag.', btns(FLAPS.map(([t], i) => [t, { i }]), 'four') + dyn('flaps', 'note') + `<p class="keyline">In flight: ${kbd('[')} up ${kbd(']')} down</p>`),
      step('perf', 'Pitch + power = performance', 'In a propeller trainer, pitch sets your speed and power sets climb or descent.', btns(PERF.map(([t], i) => [t, { i }]), 'two') + dyn('perf', 'note')),
      step('ground', 'The floating feeling', 'Very close to the runway the wing works better. This is “ground effect”. Come down.', slider('h', 0, 60, 60, 'Height', '0 ft', '60 ft') + dyn('ground', 'note')),
    ],
    quiz: [
      ['The wing stalls. What do you do first?', ['Pull the nose up', 'Lower the nose', 'Restart the engine'], 1, 'A stall is not an engine problem. Less angle, then add power.', () => cut('aoa', { a: 18 }, '90 30 480 290')],
      ['You fly twice as fast at the same angle. The lift is…', ['the same', 'two times more', 'four times more'], 2, 'Double the speed, four times the lift.', () => cut('aoa', { a: 5 }, '90 30 480 290')],
      ['What does the rudder do in the air?', ['Keeps the nose in line with the air', 'Turns you like a car', 'Makes you climb'], 0, 'You turn with bank. The rudder keeps the flight coordinated.', () => cut('surfaces', { r: 1, y: 14 }, '100 110 480 280')],
    ],
    end: 'Remember the cure for every stall: lower the nose to reduce the angle, then add power.',
  },
  {
    id: 'cockpit', title: 'The cockpit: what each thing does', short: 'Point at any part. Learn its name.', minutes: 7,
    icon: icon('<path d="M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0ZM3.500 15q8.500-2 17 0M7 11h3l2 2 2-2h3M12 3v2.500M6.500 5l1 2M17.500 5l-1 2"/>'),
    steps: () => [
      step('sixpack', 'The Cessna 172 panel', 'Six round instruments and a few levers. Point at any part.', info(SIX)),
      step('pfd', 'The main screen of a jet', 'The same six instruments, in one picture. Point at a part.', info(PFDI)),
      step('deckmap', 'The Airbus A320 cockpit', 'It looks like a lot. But each area has one job.', info(DECKA)),
      step('lights', 'The light switches', 'Start with the battery. Then try the others.', dyn('lights', 'panel')),
      step('start', 'Engines and emergencies', 'Switches that you use to start, and one that you hope never to use.', info(START)),
      step('papi', 'Lights that show the way', 'The PAPI is four lights left of the runway. Fly high, then low.', slider('g', 2.2, 3.8, 3, 'Your path', 'low', 'high', 0.05) + dyn('papi', 'note')),
      step('runway', 'Read the ground', 'The runway and the taxiway talk to you. Point at a sign.', info(RWY) + dyn('runway', 'ctl')),
    ],
    quiz: [
      ['You see four red lights. You are…', ['on the path', 'too high', 'much too low'], 2, '“All red, you’re dead.” Climb now.', () => cut('papi', { g: 2.3 }, '24 24 632 268')],
      ['What does this instrument show?', ['Height above the sea', 'Speed', 'The time'], 0, 'The altimeter. Long hand hundreds, short hand thousands.', () => V(400, 190, 'Round instrument', gauges.alt(200, 95, 88, 3400).replace(/>FEET</, '><'))],
      ['Runway 27. Which heading do you fly?', ['027', '270', '207'], 1, 'The number is the heading divided by 10. 270 is west.', () => V(400, 170, 'Runway number 27', R(20, 30, 360, 110, 'rw o') + T(330, 98, '27', 'rwnum').replace('<text', '<text transform="rotate(-90 330 85)"') + range(5).map((i) => L(362, 42 + i * 9, 376, 42 + i * 9, 'w3') + L(362, 92 + i * 9, 376, 92 + i * 9, 'w3')).join('') + P('M280 85H40', 'w2', 'stroke-dasharray="30 20"'))],
    ],
    end: 'In flight, press O for the switch panel. Every switch there also tells you what it does.',
  },
  {
    id: 'radio', title: 'Radio and emergency words', short: 'Say the right thing in few words', minutes: 6,
    icon: icon('<path d="M5 14v-3a7 7 0 0 1 14 0v3M2.500 14H6v6H2.500ZM18 14h3.500v6H18ZM20 20q0 2-3 2h-3"/>'),
    steps: () => [
      step('build', 'Build a radio call', 'Four parts, always in the same order. Tap them.', dyn('build', 'chips')),
      step('alpha', 'The pilot alphabet', 'On a bad radio, B sounds like D. “Bravo” and “Delta” do not. Spell your name.', dyn('alpha', 'strip')),
      step('readback', 'Read it back', 'Repeat every clearance. The controller checks your words.', dyn('readback', 'ask')),
      step('word', 'The word you must not say', 'You wait before the runway. You want to go. What do you say?', dyn('word', 'ask')),
      step('urgent', 'MAYDAY or PAN-PAN?', 'Two calls for help. Say it three times. Choose the right one.', dyn('urgent', 'ctl')),
      step('squawk', 'The secret number', 'Every aircraft sends a four-digit code to the radar: the “squawk”.', dyn('squawk', 'ctl')),
      step('unable', 'You may say no', 'The controller asks for something that is not safe for you.', dyn('unable', 'ask')),
    ],
    quiz: [
      ['Your only engine stops. What do you say, three times?', ['PAN-PAN', 'MAYDAY', 'HELP'], 1, 'Life is in danger. You get priority over everyone.', () => cut('sudden', { ans: 0 }, '20 92 640 368')],
      ['Your radio is dead. Which code?', ['7500', '7700', '7600'], 2, '7600 is radio failure. 7700 emergency, 7500 hijack.', () => V(400, 150, 'Transponder', R(90, 25, 220, 100, 'scr', 4) + T(200, 90, '7 ? 0 0', 'huge'))],
      ['You did not understand the controller.', ['“Say again”', '“Roger”', 'Guess'], 0, 'Never guess. Asking is professional.', () => V(400, 150, 'Radio', R(70, 20, 260, 110, 'scr', 4) + T(90, 52, 'COM 1   118.10', 'lab', 'start') + range(26).map((i) => { const h = 6 + ((i * 37) % 48); return L(92 + i * 8.6, 88 - h / 2, 92 + i * 8.6, 88 + h / 2, 'cam'); }).join(''))],
    ],
    end: '“Going around” and “Unable” are normal words. The pilot has the final decision.',
  },
];

const quizHTML = (ch, i) => {
  const nx = CHAPTERS[i + 1];
  return `<section class="st quiz" hidden data-n="0" data-ok="0"><div class="lab"><div class="say"><h3>Quick check</h3><p class="lede">Three questions. No points lost: you can try again.</p><ol class="dots">${ch.quiz.map((_, k) => `<li class="${k ? '' : 'cur'}">${k + 1}</li>`).join('')}</ol></div>
<div class="fig">${ch.quiz.map(([q, a, ok, why, fig], k) => `<div class="q" ${k ? 'hidden' : ''}><div class="qf">${fig()}</div><h4>${q}</h4><div class="ask">${a.map((t, j) => `<button class="ans" data-qa="${j === ok ? 1 : 0}"><i>${ABC[j]}</i><span>${t}</span></button>`).join('')}</div><div class="fb" aria-live="polite" data-why="${why}"></div><button class="btn sm" data-qnext hidden>${k < 2 ? 'Next question' : 'Finish'}${ARROW}</button></div>`).join('')}
<div class="q done" hidden><div class="badge">${ch.icon}<span>Chapter ${i + 1} complete</span></div><h4>${ch.title}</h4><p class="score"></p><p>${ch.end}</p><div class="acts">${nx ? `<button class="btn" data-go="school:${nx.id}">Next chapter: ${{ safe: 'Safety', habits: 'Habits', wing: 'The wing', cockpit: 'The cockpit', radio: 'The radio' }[nx.id]}${ARROW}</button><button class="btn ghost" data-go="lessons">Go fly</button>` : `<button class="btn" data-go="lessons">Go fly${ARROW}</button><button class="btn ghost" data-go="school">All chapters</button>`}</div></div></div></div></section>`;
};

const chapterHTML = (ch, i) => {
  const st = ch.steps(), n = st.length + 1;
  st[0] = st[0].replace(' hidden', '');
  return `<div class="school" data-chapter="${ch.id}" data-step="0"><div class="pl">
<header class="ph"><h2>${ch.title}</h2><div class="prog" role="group" aria-label="Steps">${range(n).map((k) => `<button data-step-to="${k}" class="${k ? '' : 'cur'}" aria-label="Step ${k + 1} of ${n}"><i></i></button>`).join('')}</div><span class="cnt"><b>1</b> / ${n}</span></header>
<div class="pb">${st.join('')}${quizHTML(ch, i)}</div>
<footer class="pf"><button class="btn ghost" data-nav="-1" disabled>Back</button><span class="arrows">${kbd('←', '→')} to move</span><button class="btn" data-nav="1"><span>Next step</span>${ARROW}</button></footer>
</div></div>`;
};

export const SCHOOL = CHAPTERS.map((ch, i) => ({ id: ch.id, title: ch.title, short: ch.short, minutes: ch.minutes, icon: ch.icon, html: chapterHTML(ch, i) }));

// ============================================================================ controls keyboard
// Every binding is the one in the key handlers of src/main.js.
const GROUPS = { fly: 'Flight controls', thr: 'Thrust', cfg: 'Flaps, gear, brakes', ap: 'Autopilot', sys: 'Radio and systems', cab: 'Captain', view: 'Views', sim: 'Simulator' };
// code: [group, word on the key, what it does]
const BIND = {
  KeyW: ['fly', 'Nose down', 'Push the yoke or sidestick: nose down.'], KeyS: ['fly', 'Nose up', 'Pull the yoke or sidestick back: nose up.'], KeyA: ['fly', 'Roll left', 'Bank to the left.'], KeyD: ['fly', 'Roll right', 'Bank to the right.'],
  ArrowUp: ['fly', 'Nose down', 'Same as W: nose down.'], ArrowDown: ['fly', 'Nose up', 'Same as S: nose up.'], ArrowLeft: ['fly', 'Roll left', 'Same as A: roll left.'], ArrowRight: ['fly', 'Roll right', 'Same as D: roll right.'],
  KeyQ: ['fly', 'Rudder L', 'Left pedal. On the ground it steers the nose wheel.'], KeyE: ['fly', 'Rudder R', 'Right pedal. On the ground it steers the nose wheel.'],
  KeyU: ['fly', 'Trim up', 'Trim nose up (hold).'], KeyJ: ['fly', 'Trim down', 'Trim nose down (hold).'], KeyY: ['fly', 'Mouse', 'Fly with the mouse, on or off.'],
  KeyR: ['thr', 'Power +', 'More power (hold).'], KeyF: ['thr', 'Power −', 'Less power (hold). On the jet, on the ground at idle: reverse thrust.'], Equal: ['thr', 'Power +', 'Same as R: more power.'], Minus: ['thr', 'Power −', 'Same as F: less power.'], KeyI: ['thr', 'Starter', 'Starter of the Cessna (hold until the engine runs).'],
  BracketLeft: ['cfg', 'Flaps up', 'Flaps up, one step.'], BracketRight: ['cfg', 'Flaps down', 'Flaps down, one step.'], KeyG: ['cfg', 'Gear', 'Landing gear up or down (jet).'], KeyX: ['cfg', 'Air brake', 'Speed brakes: half, full, closed (jet).'], Space: ['cfg', 'Brakes', 'Wheel brakes (hold).'], KeyB: ['cfg', 'Park brake', 'Parking brake on or off. With Shift: altimeter setting.'],
  KeyZ: ['ap', 'Autopilot', 'Autopilot on or off. Not below 150 feet.'], KeyT: ['ap', 'Autothrust', 'Autothrust on or off (jet).'],
  Enter: ['sys', 'Radio', 'Radio: ask for the next clearance.'], KeyM: ['sys', 'Mayday', 'Declare an emergency: MAYDAY.'], KeyO: ['sys', 'Switches', 'Open or close the switch panel.'], KeyC: ['sys', 'Checklist', 'Open or close the checklist.'], KeyL: ['sys', 'Lights', 'Landing lights on or off.'], KeyN: ['sys', 'Map', 'Change the map range. With Shift: navigation log (Cessna on a route).'], Slash: ['sys', 'Chat', 'Chat, when you fly with friends.'],
  Digit7: ['cab', 'Prepare', 'Tell the cabin crew to prepare for take-off or landing.'], Semicolon: ['cab', 'Belts', 'Seat-belt sign on or off (jet).'], Digit8: ['cab', 'Brace', 'Tell everyone to brace for impact.'], Digit9: ['cab', 'Evacuate', 'Order the evacuation after stopping.'], Digit0: ['cab', 'Stay', 'Tell everyone to remain seated.'], Backslash: ['cab', 'PAN PAN', 'Report an urgent situation: PAN PAN.'],
  Backquote: ['view', 'Zoom', 'Cockpit: one display large. Again: the next display, then off.'], Digit1: ['view', 'Cockpit', 'Cockpit view.'], Digit2: ['view', 'Chase', 'Chase view, from behind.'], Digit3: ['view', 'Tower', 'View from the tower.'], Digit4: ['view', 'Fly-by', 'Fly-by view.'], Digit5: ['view', 'Orbit', 'Orbit view, around the aircraft.'], Digit6: ['view', 'Cabin', 'Cabin view. Left and right arrow: next place.'], KeyV: ['view', 'Next', 'Next view.'],
  Escape: ['sim', 'Pause', 'Pause and menu.'], KeyP: ['sim', 'Pause', 'Pause and menu.'], Comma: ['sim', 'Slower', 'Time slower (not in exams or with friends).'], Period: ['sim', 'Faster', 'Time faster: 2, 4, 8 times (not in exams or with friends).'], Tab: ['sim', 'Take over', '“I have control”: take over from the AI pilot.'], KeyH: ['sim', 'Hints', 'Instructor hints on or off.'], KeyK: ['sim', 'Transcript', 'Show or hide the full words of the instructor.'],
};
const ROWS = [
  [['Escape', 'esc', 1], ...'1234567890'.split('').map((d) => [`Digit${d}`, d, 1]), ['Minus', '−', 1], ['Equal', '=', 1], ['Backspace', 'delete', 2]],
  [['Tab', 'tab', 1.5], ...'QWERTYUIOP'.split('').map((d) => [`Key${d}`, d, 1]), ['BracketLeft', '[', 1], ['BracketRight', ']', 1], ['Backslash', '\\', 1.5]],
  [['CapsLock', 'caps', 1.75], ...'ASDFGHJKL'.split('').map((d) => [`Key${d}`, d, 1]), ['Semicolon', ';', 1], ['Quote', '’', 1], ['Enter', 'enter', 2.25]],
  [['ShiftLeft', 'shift', 2.25], ...'ZXCVBNM'.split('').map((d) => [`Key${d}`, d, 1]), ['Comma', ',', 1], ['Period', '.', 1], ['Slash', '/', 1], ['ShiftRight', 'shift', 1.75], ['ArrowUp', '↑', 1]],
  [['ControlLeft', 'ctrl', 1.25], ['AltLeft', 'alt', 1.25], ['MetaLeft', 'cmd', 1.25], ['Space', 'space', 6.25], ['MetaRight', 'cmd', 1], ['AltRight', 'alt', 1], ['ArrowLeft', '←', 1], ['ArrowDown', '↓', 1], ['ArrowRight', '→', 1]],
];
const LIST = {
  fly: [['W S', 'nose down, up'], ['A D', 'roll left, right'], ['Q E', 'rudder and nose wheel'], ['U J', 'trim nose up, down'], ['Y', 'fly with the mouse']],
  thr: [['R F', 'more, less power'], ['F', 'hold at idle on the ground: reverse (jet)'], ['I', 'starter (Cessna, hold)']],
  cfg: [['[ ]', 'flaps up, down'], ['G', 'landing gear (jet)'], ['X', 'speed brakes (jet)'], ['Space', 'brakes'], ['B', 'parking brake']],
  ap: [['Z', 'autopilot'], ['T', 'autothrust (jet)']],
  sys: [['Enter', 'radio: next clearance'], ['M', 'MAYDAY'], ['O', 'switch panel'], ['C', 'checklist'], ['L', 'landing lights'], ['N', 'map range'], ['/', 'chat with friends']],
  cab: [['7', 'prepare for take-off or landing'], [';', 'seat-belt sign (jet)'], ['8', 'brace for impact'], ['9', 'evacuate'], ['0', 'remain seated'], ['\\', 'PAN PAN'], ['M', 'MAYDAY']],
  view: [['1 2 3', 'cockpit, chase, tower'], ['4 5', 'fly-by, orbit'], ['6', 'cabin (jet). Left and right arrow: next place'], ['V', 'next view']],
  sim: [['P Esc', 'pause and menu'], [', .', 'time slower, faster'], ['Tab', 'take over from the AI pilot'], ['H', 'instructor hints'], ['K', 'full words of the instructor']],
  mouse: [['Drag', 'look around'], ['Wheel', 'zoom'], ['Double click', 'look ahead'], ['Gamepad', 'left stick flies, right stick is rudder']],
};
const keyInfo = (code) => { const b = BIND[code]; return `<i class="g-${b[0]}"></i><kbd>${ROWS.flat().find((k) => k[0] === code)[1]}</kbd><span>${b[2]}</span><em>${GROUPS[b[0]]}</em>`; };
const kgroup = (g) => `<div class="kg g-${g}"><h4>${GROUPS[g] || 'Mouse and gamepad'}</h4><div>${LIST[g].map(([k, d]) => `<p><span>${kbd(...(g === 'mouse' ? [k] : k.split(' ')))}</span>${d}</p>`).join('')}</div></div>`;
export const CONTROLS_HTML = `<div class="school controls"><div class="kb">
<div class="kbd-in" aria-live="polite">${keyInfo('KeyS')}</div>
<div class="board">${ROWS.map((r) => `<div class="krow">${r.map(([code, t, w]) => { const b = BIND[code]; return b ? `<button class="key g-${b[0]}${code === 'KeyS' ? ' on' : ''}" style="--w:${w}" data-key="${code}" aria-label="${t}: ${b[2]}"><b>${t}</b><span>${b[1]}</span></button>` : `<div class="key off" style="--w:${w}" aria-hidden="true"><b>${t}</b></div>`; }).join('')}</div>`).join('')}</div>
<div class="klist"><div class="kone" aria-live="polite">${kgroup('fly')}</div>
<details><summary><span>Show all bindings</span><span>Show one group</span></summary><div class="kall">${['fly', 'thr', 'cfg', 'view', 'sys', 'ap', 'cab', 'sim', 'mouse'].map(kgroup).join('')}</div></details></div>
</div></div>`;

// ============================================================================ behaviour
const states = new WeakMap();
const stateOf = (lab) => { if (!states.has(lab)) states.set(lab, { ...LABS[lab.dataset.lab].s }); return states.get(lab); };
const FOCUS = ['pick', 'set', 'do', 'arg', 'hold', 'v'];

function paint(lab) {
  const def = LABS[lab.dataset.lab], s = stateOf(lab);
  for (const el of lab.querySelectorAll('[data-dyn]')) {
    const h = def[el.dataset.dyn](s);
    if (el._h === h) continue;
    const a = document.activeElement, keep = a && a !== el && el.contains(a) ? a : null;
    el.innerHTML = h; el._h = h;
    if (keep) { const q = FOCUS.filter((k) => keep.dataset[k] !== undefined).map((k) => `[data-${k}='${keep.dataset[k]}']`).join(''); if (q) el.querySelector(q)?.focus({ preventScroll: true }); }
  }
  for (const b of lab.querySelectorAll('[data-set]')) { const on = Object.entries(JSON.parse(b.dataset.set)).every(([k, v]) => s[k] === v); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
  if (s.pick !== undefined) {
    for (const e of lab.querySelectorAll('[data-pick]')) e.classList.toggle('on', e.dataset.pick === s.pick);
    for (const e of lab.querySelectorAll('[data-info]')) e.classList.toggle('on', e.dataset.info === s.pick);
  }
  for (const r of lab.querySelectorAll('input[data-bind]')) { const v = s[r.dataset.bind]; if (+r.value !== +v) r.value = v; r.style.setProperty('--p', `${(r.value - r.min) / (r.max - r.min) * 100}%`); }
}

const running = new Map(); let raf = 0;
function frame(now) {
  raf = 0;
  for (const [lab, last] of running) {
    if (!lab.isConnected || !lab.getClientRects().length) { running.delete(lab); continue; }
    const more = LABS[lab.dataset.lab].tick(stateOf(lab), clamp((now - last) / 1000, 0.001, 0.05));
    paint(lab);
    if (more) running.set(lab, now); else running.delete(lab);
  }
  if (running.size && !raf) raf = requestAnimationFrame(frame);
}
function wake(lab) {
  if (!LABS[lab.dataset.lab]?.tick || running.has(lab)) return;
  running.set(lab, performance.now());
  if (!raf) raf = requestAnimationFrame(frame);
}
function put(lab, patch) { Object.assign(stateOf(lab), patch); paint(lab); wake(lab); }

function goStep(ch, n, quiet) {
  const st = [...ch.querySelectorAll('.st')]; n = clamp(n, 0, st.length - 1);
  if (n === +ch.dataset.step) return;
  const dir = n > +ch.dataset.step ? 1 : -1;
  st.forEach((e, i) => { e.hidden = i !== n; e.classList.remove('in'); });
  if (!quiet) { st[n].style.setProperty('--dir', dir); st[n].classList.add('in'); }
  ch.dataset.step = n; ch.dataset.max = max(+(ch.dataset.max || 0), n);
  ch.querySelectorAll('[data-step-to]').forEach((b, i) => { b.classList.toggle('cur', i === n); b.classList.toggle('seen', i !== n && i <= +ch.dataset.max); if (i === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
  ch.querySelector('.cnt b').textContent = n + 1;
  const [back, next] = ch.querySelectorAll('[data-nav]');
  back.disabled = n === 0; next.hidden = n === st.length - 1; next.firstChild.textContent = n === st.length - 2 ? 'Quick check' : 'Next step';
  const lab = st[n].querySelector('[data-lab]'); if (lab) { paint(lab); wake(lab); }
}

function quizClick(b) {
  const sec = b.closest('.quiz'), q = b.closest('.q'), n = +sec.dataset.n, dots = sec.querySelectorAll('.dots li');
  if (b.dataset.qa !== undefined) {
    if (q.classList.contains('ok')) return;
    const ok = b.dataset.qa === '1', fb = q.querySelector('.fb');
    if (!q.dataset.tried) { q.dataset.tried = 1; if (ok) sec.dataset.ok = +sec.dataset.ok + 1; }
    q.querySelectorAll('.ans').forEach((x) => x.classList.remove('no'));
    b.classList.add(ok ? 'ok' : 'no'); fb.className = `fb ${ok ? 'ok' : 'no'}`; fb.textContent = ok ? fb.dataset.why : 'Not this one. Try again.';
    if (ok) { q.classList.add('ok'); dots[n].className = 'ok'; q.querySelector('[data-qnext]').hidden = false; }
    return;
  }
  const all = sec.querySelectorAll('.q'); q.hidden = true; all[n + 1].hidden = false; sec.dataset.n = n + 1;
  if (dots[n + 1]) dots[n + 1].classList.add('cur');
  if (n + 1 === dots.length) {
    const ch = sec.closest('.school');
    sec.classList.add('fin'); all[n + 1].querySelector('.score').textContent = +sec.dataset.ok ? `${sec.dataset.ok} of ${dots.length} right at the first try` : `All ${dots.length} answered`;
    ch.dispatchEvent(new CustomEvent('sky:chapter-done', { bubbles: true, detail: { id: ch.dataset.chapter } }));
  }
}

const showKey = (c, code) => { c.querySelectorAll('.key.on').forEach((k) => k.classList.remove('on')); c.querySelector(`[data-key="${code}"]`).classList.add('on'); c.querySelector('.kbd-in').innerHTML = keyInfo(code); const g = BIND[code][0], one = c.querySelector('.kone'); if (!one.querySelector(`.g-${g}`)) one.innerHTML = kgroup(g); };
const seen = (e) => !!e && e.getClientRects().length > 0;
/** the chapter on the screen, only while the menu is open and nothing covers it */
function openChapter() {
  if (!document.body.classList.contains('idle') || document.getElementById('menu')?.classList.contains('hidden') || document.getElementById('modal')?.classList.contains('open')) return null;
  return [...document.querySelectorAll('.school[data-chapter]')].find(seen) || null;
}

const roots = [];
/** Adds the listeners once. Safe to call again, also for a part of a root that is already active. */
export function initSchool(root) {
  if (!root || roots.some((r) => r === root || r.contains(root))) return;
  roots.push(root);
  const on = (type, fn, o) => root.addEventListener(type, fn, o);
  const near = (e, q) => { const x = e.target.closest?.(q); return x && x.closest('.school') ? x : null; };
  const pressed = { lab: null, drag: null };
  const release = () => { if (pressed.lab) { put(pressed.lab, { ie: 0, ia: 0, ir: 0 }); pressed.lab = pressed.drag = null; } };

  const act = (e) => {
    const b = near(e, '[data-nav],[data-step-to],[data-set],[data-do],[data-pick],[data-qa],[data-qnext],[data-key]'); if (!b) return;
    const d = b.dataset, ch = b.closest('.school');
    if (d.nav) return goStep(ch, +ch.dataset.step + +d.nav);
    if (d.stepTo) return goStep(ch, +d.stepTo);
    if (d.qa !== undefined || d.qnext !== undefined) return quizClick(b);
    if (d.key) return showKey(ch, d.key);
    const lab = b.closest('[data-lab]'); if (!lab) return;
    if (d.set) put(lab, JSON.parse(d.set));
    else if (d.do) put(lab, LABS[lab.dataset.lab].do[d.do](stateOf(lab), d.arg));
    else if (d.pick) put(lab, { pick: d.pick });
  };
  on('click', act);
  on('input', (e) => { const r = near(e, 'input[data-bind]'); if (r) put(r.closest('[data-lab]'), { [r.dataset.bind]: +r.value }); });

  let hover = 0, mx = -1, my = -1;
  on('pointerover', (e) => {
    if (e.clientX === mx && e.clientY === my) return; // the picture changed under a mouse at rest: not a hover
    mx = e.clientX; my = e.clientY;
    clearTimeout(hover); if (e.pointerType === 'touch') return;
    const k = near(e, '.key[data-key]'); if (k) return showKey(k.closest('.school'), k.dataset.key);
    const h = near(e, '.hot[data-pick]'); if (!h) return;
    hover = setTimeout(() => { if (h.isConnected) put(h.closest('[data-lab]'), { pick: h.dataset.pick }); }, 70);
  });

  on('pointerdown', (e) => {
    const h = near(e, '[data-hold]'), g = near(e, 'svg.grab'); if (!h && !g) return;
    const lab = (h || g).closest('[data-lab]'); pressed.lab = lab;
    if (h) put(lab, { ['i' + h.dataset.hold]: +h.dataset.v }); else { pressed.drag = [e.clientX, e.clientY]; e.preventDefault(); }
  });
  on('pointermove', (e) => { if (pressed.drag) put(pressed.lab, { ia: clamp((e.clientX - pressed.drag[0]) / 110, -1, 1), ie: clamp((e.clientY - pressed.drag[1]) / 110, -1, 1) }); });
  on('pointerup', release); on('pointercancel', release);

  const HOLD = { KeyS: ['ie', 1], KeyW: ['ie', -1], KeyA: ['ia', -1], KeyD: ['ia', 1], KeyQ: ['ir', -1], KeyE: ['ir', 1] };
  on('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const c = [...document.querySelectorAll('.school.controls')].find(seen);
    // Tab and Esc, and Enter or Space on a button, work the page here. They do not ask about the key.
    const works = e.code === 'Tab' || e.code === 'Escape' || (/^(Enter|Space)$/.test(e.code) && e.target.closest?.('button, summary'));
    if (c && BIND[e.code] && !works && !c.closest('[inert]')) showKey(c, e.code);
    const ch = openChapter(); if (!ch) return;
    const inside = near(e, '.school');
    if (inside || e.code === 'Tab') e.stopPropagation(); // the flight keys on window block Tab, Space and arrows; in a lesson they are normal keys
    if (!inside && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (inside && e.target.tagName === 'INPUT') return;
    if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') { e.preventDefault(); return goStep(ch, +ch.dataset.step + (e.code === 'ArrowRight' ? 1 : -1), true); }
    if ((e.code === 'Enter' || e.code === 'Space') && e.target.closest?.('g.hot')) { e.preventDefault(); return act(e); }
    const lab = ch.querySelector('[data-lab="surfaces"]');
    if (HOLD[e.code] && seen(lab)) { const [k, v] = HOLD[e.code]; put(lab, { [k]: v }); }
  });
  on('keyup', (e) => { if (!HOLD[e.code]) return; const lab = [...document.querySelectorAll('[data-lab="surfaces"]')].find(seen); if (lab) put(lab, { [HOLD[e.code][0]]: 0 }); });
  globalThis.addEventListener?.('blur', () => { release(); const lab = [...document.querySelectorAll('[data-lab="surfaces"]')].find(seen); if (lab) put(lab, { ie: 0, ia: 0, ir: 0 }); });
}
if (typeof document !== 'undefined') initSchool(document);
