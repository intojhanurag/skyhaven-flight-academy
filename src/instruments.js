// Glass-cockpit instrument panel, Canvas 2D. No libraries, no assets.
//   c172 -> Garmin G1000 style:  [PFD + HSI] [moving map] [engine / systems / annunciations]
//   a320 -> Airbus style:        [PFD]       [ND, rose]   [E/WD: engines / systems / warnings]
//
// export function createPanel(canvas) -> { draw(d), resize() }
//
// Each screen is drawn in fixed "design units" (400 high) and scaled to the canvas, so every
// coordinate below is a constant. Sign conventions follow the display data contract:
//   roll + = right wing down, slip + = index to the right, ils.loc + = course to the RIGHT,
//   ils.gs + = glidepath ABOVE, trim + = nose up. World: x east, z south, metres.
//
// Route and failure fields (all optional: a missing field gives the picture without it):
//   map.route [[x, z, id], ...] local metres, map.leg = index of the point that we fly to, map.tod [x, z] | null
//   route { next, distNm, ete (s to next | null), dtk (deg, same reference as hdg), xtkNm (+ = right of the leg), toGoNm, todNm (< 0 = passed), nav (autopilot follows the plan) }
//   qnh (hPa in the window), std (bool)
//   fail { ahrs, adc, pitot, static: the computer marks this data as invalid = flag or red X; spdLim (A320): characteristic speeds lost; com (C172): radio 1 }
//   tcas { ra: 'climb' | 'descend' | null, vsMin, vsMax (fpm, the green band), intruder { x, z, relAltFt, trend (1 | 0 | -1) } | null }, or the older { sense, vsT }
//   fuel.tanks [left, right] kg, fuel.sel 'L' | 'R' | 'BOTH', fuel.shutoff; elec { volts, amps } (C172)
//   cabin { altFt, vsFpm, dpPsi }, brakeT [left, right] deg C, gear.gravity (A320)
import { AIRPORT } from './airport.js';
import { TRANSITION_FT } from './nav.js';

const FONT = '"B612 Mono","Roboto Mono",Menlo,Consolas,monospace';
const D2R = Math.PI / 180, TAU = Math.PI * 2, NM = 1852;
const AVGAS_KG_PER_GAL = 2.72;

const WHITE = '#f4f4f4', GREEN = '#1fe34f', CYAN = '#33d6ff', MAGENTA = '#ff5cff', AMBER = '#ffa81f',
  RED = '#ff3030', YELLOW = '#ffe41f', GREY = '#8d949e', TAPE = '#3b414a', BLACK = '#000';
const A_SKY = '#2d8bd8', A_GND = '#7a4c20', G_SKY = '#2a6fdc', G_GND = '#76501f';

const ROUTE = '#ff6ad5', PAST = '#bdc6cb';      // flight plan: active leg, passed fixes

const NONE = Object.freeze({}), NOLIST = Object.freeze([]);
const NODASH = [], DASH = [6, 5], DASH_S = [4, 3];
const BANK = [10, 20, 30, 45, 60];
const ROSE_A = ['0', '3', '6', '9', '12', '15', '18', '21', '24', '27', '30', '33'];
const ROSE_G = ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'];
const RE_CLIMB = /^(V\/S|FPA|CLB|DES|OP CLB|OP DES|SRS|FLC|PIT|VS)$/;
const RE_THR_CLB = /CLB|SRS/, RE_THR_IDLE = /DES/;
const VS_MARKS = [500, 1000, 1500, 2000, 4000, 6000];
const FUEL_SEL = { L: 'LEFT', R: 'RIGHT', BOTH: 'BOTH' };
const LEVELS = ['warning', 'caution', 'memo'];
const LEVEL_COL = { warning: RED, caution: AMBER, memo: GREEN };

// ------------------------------------------------------------------ small helpers
const has = (v) => typeof v === 'number' && isFinite(v);
const N = (v, def = 0) => (has(v) ? v : def);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap360 = (a) => ((a % 360) + 360) % 360;
const dAng = (a, b) => (((a - b) % 360) + 540) % 360 - 180;       // a - b, in -180..180
const pad2 = (n) => (n < 10 ? '0' + n : '' + n);
const pad3 = (n) => (n < 10 ? '00' + n : n < 100 ? '0' + n : '' + n);
const hdgTxt = (v) => pad3(Math.round(wrap360(v)) % 360 || 360);
const signed = (v) => (v < 0 ? '-' : '+') + Math.abs(Math.round(v));
const str = (v, dash) => (v === null || v === undefined || v === '' ? dash : String(v));

const fonts = new Map();
function F(px, bold) {
  const k = bold ? -px : px;
  let f = fonts.get(k);
  if (!f) { f = (bold ? 'bold ' : '') + px + 'px ' + FONT; fonts.set(k, f); }
  return f;
}
function T(c, s, x, y, px, col, align, bold) {
  c.font = F(px, bold); c.fillStyle = col; c.textAlign = align || 'left'; c.textBaseline = 'middle';
  c.fillText(s, x, y);
}
/** Text on a black plate, so it stays readable over the map or the horizon. */
function TB(c, s, x, y, px, col, align, bold) {
  s = String(s);
  const w = s.length * px * 0.62 + 4;
  const x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w + 2 : x - 2;
  c.fillStyle = 'rgba(0,0,0,0.72)'; c.fillRect(x0, y - px * 0.62, w, px * 1.24);
  T(c, s, x, y, px, col, align, bold);
}
/** Text on its baseline, with an optional halo in the colour of the screen. */
function TA(c, s, x, y, px, col, align, halo) {
  c.font = F(px); c.textAlign = align || 'left'; c.textBaseline = 'alphabetic';
  if (halo) { c.strokeStyle = halo; c.lineWidth = 6; c.lineJoin = 'round'; c.strokeText(s, x, y); c.lineJoin = 'miter'; }   // 6: 3 px outside the letter
  c.fillStyle = col; c.fillText(s, x, y);
}
/** Garmin: the data is not valid. Red X and yellow words. */
function failX(c, x0, y0, x1, y1, l1, l2, px) {
  c.strokeStyle = RED; c.lineWidth = 3; line(c, x0, y0, x1, y1); line(c, x1, y0, x0, y1);
  const x = (x0 + x1) / 2, y = (y0 + y1) / 2;
  TB(c, l1, x, l2 ? y - px * 0.8 : y, px, YELLOW, 'center'); if (l2) TB(c, l2, x, y + px * 0.6, px, YELLOW, 'center');
}
/** Airbus: the scale goes away, a red flag stays. */
function flagBox(c, x0, y0, x1, y1, txt, px) {
  c.strokeStyle = RED; c.lineWidth = 2; c.strokeRect(x0, y0, x1 - x0, y1 - y0);
  T(c, txt, (x0 + x1) / 2, (y0 + y1) / 2, px, RED, 'center', true);
}
function line(c, x1, y1, x2, y2) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); }
function tri(c, x1, y1, x2, y2, x3, y3) { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.lineTo(x3, y3); c.closePath(); }
function diamond(c, x, y, hw, hh) { c.beginPath(); c.moveTo(x, y - hh); c.lineTo(x + hw, y); c.lineTo(x, y + hh); c.lineTo(x - hw, y); c.closePath(); }
function rrect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
/** Rolling drum digits. The caller clips. dir = 1: larger numbers come from above. */
function drum(c, x, yc, val, step, mod, two, lineH, px, col, dir) {
  const base = Math.floor(val / step), frac = val / step - base;
  for (let i = -2; i <= 3; i++) {
    const n = ((((base + i) * step) % mod) + mod) % mod;
    T(c, two ? pad2(n) : n, x, yc - dir * (i - frac) * lineH, px, col, 'right');
  }
}
/** Coloured strip between two tape positions. */
function vband(c, x, w, ya, yb, col) {
  c.fillStyle = col;
  if (ya > yb) c.fillRect(x, yb, w, ya - yb); else c.fillRect(x, ya, w, yb - ya);
}
function onGroundOf(d) {
  if (d.onGround !== undefined && d.onGround !== null) return !!d.onGround;
  return has(d.ra) && d.ra < 5;
}

/** The tuned ILS. An airport without an ILS has the identifier null. */
const ilsOf = (d) => (d.ils && d.ils.tuned !== false && d.ils.id !== null ? d.ils : null);
/** The autopilot follows the flight plan now. */
const coupled = (d, ap) => !!(ap.on && d.route && d.route.nav && !ap.locCaptured);
const latMode = (d, ap, nav) => (ap.locCaptured ? 'LOC' : coupled(d, ap) ? nav : !ap.lat || ap.lat === 'NAV' ? '' : String(ap.lat));
const mmss = (s) => { s = Math.round(s); return s < 6000 ? pad2(Math.floor(s / 60)) + ':' + pad2(s % 60) : Math.floor(s / 3600) + '+' + pad2(Math.floor(s / 60) % 60); };
/** Time to the next fix, or '' when the aircraft is too slow for a number. */
const eteTxt = (d) => { const t = d.route.eteNext !== undefined ? d.route.eteNext : d.route.ete; return has(t) && N(d.gs) >= 5 ? mmss(t) : ''; };   // the session gives eteNext (to the next point); ete there is to the destination

// ------------------------------------------------------------------ attitude (shared)
/** Sky, ground and pitch ladder. The ladder is clipped to (lx, ly, lw, lh). */
function drawHorizon(c, cx, cy, pitch, roll, ppd, sky, gnd, lx, ly, lw, lh) {
  c.save();
  c.translate(cx, cy); c.rotate(-roll * D2R); c.translate(0, pitch * ppd);
  c.fillStyle = sky; c.fillRect(-1200, -1800, 2400, 1800);
  c.fillStyle = gnd; c.fillRect(-1200, 0, 2400, 1800);
  c.strokeStyle = WHITE; c.lineWidth = 1.6; line(c, -1200, 0, 1200, 0);
  c.restore();

  c.save();
  c.beginPath(); c.rect(lx, ly, lw, lh); c.clip();
  c.translate(cx, cy); c.rotate(-roll * D2R); c.translate(0, pitch * ppd);
  c.strokeStyle = WHITE; c.lineWidth = 1.6;
  const lo = Math.ceil((pitch - 30) / 2.5), hi = Math.floor((pitch + 30) / 2.5);
  for (let i = lo; i <= hi; i++) {
    if (i === 0 || i > 36 || i < -36) continue;
    const y = -i * 2.5 * ppd;
    const hw = i % 4 === 0 ? 30 : i % 2 === 0 ? 16 : 8;      // 10 / 5 / 2.5 degree bars
    line(c, -hw, y, hw, y);
    if (i % 4 === 0) {
      const v = Math.abs(i * 2.5);
      T(c, v, -hw - 4, y, 12, WHITE, 'right'); T(c, v, hw + 4, y, 12, WHITE, 'left');
    }
  }
  c.restore();
}
function bankTicks(c, R) {
  c.strokeStyle = WHITE; c.lineWidth = 1.6;
  for (let s = -1; s <= 1; s += 2) {
    for (let i = 0; i < BANK.length; i++) {
      const a = BANK[i], len = a === 30 || a === 60 ? 11 : a === 45 ? 5 : 7;
      c.save(); c.rotate(s * a * D2R); line(c, 0, -R, 0, -R - len); c.restore();
    }
  }
}
/** ILS deviation scale: four dots, a centre mark and a magenta diamond (hollow and parked past 2.5 dots). */
function devScale(c, cx, cy, horiz, dev, sp, markCol) {
  c.strokeStyle = WHITE; c.lineWidth = 1.3;
  for (let i = -2; i <= 2; i++) {
    if (!i) continue;
    c.beginPath();
    if (horiz) c.arc(cx + i * sp, cy, 3, 0, TAU); else c.arc(cx, cy + i * sp, 3, 0, TAU);
    c.stroke();
  }
  c.strokeStyle = markCol; c.lineWidth = 2.5;
  if (horiz) line(c, cx, cy - 7, cx, cy + 7); else line(c, cx - 7, cy, cx + 7, cy);
  if (!has(dev)) return;
  const v = clamp(dev, -2.5, 2.5);
  diamond(c, horiz ? cx + v * sp : cx, horiz ? cy : cy - v * sp, 7, 7);
  c.strokeStyle = MAGENTA; c.lineWidth = 2;
  if (Math.abs(dev) > 2.5) { c.fillStyle = BLACK; c.fill(); c.stroke(); } else { c.fillStyle = MAGENTA; c.fill(); }
}
/** Course pointer and CDI bar. Origin = centre of the rose, heading-up. */
function hsiCourse(c, R, rel, loc, cdi, col) {
  c.save(); c.rotate(rel * D2R);
  const a = R * 0.5;
  c.strokeStyle = col; c.fillStyle = col; c.lineWidth = 2.5;
  line(c, 0, -R + 12, 0, -a); line(c, 0, a, 0, R - 4);
  tri(c, 0, -R + 3, -6, -R + 15, 6, -R + 15); c.fill();
  if (cdi) {
    const sp = R * 0.17;
    c.strokeStyle = WHITE; c.lineWidth = 1.2;
    for (let i = -2; i <= 2; i++) { if (!i) continue; c.beginPath(); c.arc(i * sp, 0, 2.5, 0, TAU); c.stroke(); }
    if (has(loc)) {
      const dx = clamp(loc, -2.5, 2.5) * sp;
      c.strokeStyle = col; c.lineWidth = 3;
      if (Math.abs(loc) > 2.5) c.setLineDash(DASH_S);
      line(c, dx, -a + 3, dx, a - 3);
      c.setLineDash(NODASH);
    }
  }
  c.restore();
}

// ================================================================== AIRBUS PFD (500 x 400)
function a320Fma(c, d, ap, ils) {
  c.strokeStyle = '#7a8088'; c.lineWidth = 1;
  for (let i = 1; i < 5; i++) line(c, i * 100, 6, i * 100, 58);
  const r1 = 15, r2 = 33, r3 = 51, f = 14;
  const guid = !!ap.on || !!d.fd;
  let v = ap.gsCaptured ? 'G/S' : ap.vert ? String(ap.vert) : '';
  if (v === 'VS') v = 'V/S'; else if (v === 'GS') v = 'G/S';
  // 1: thrust
  if (ap.athr) {
    T(c, RE_THR_CLB.test(v) ? 'THR CLB' : RE_THR_IDLE.test(v) ? 'THR IDLE' : 'SPEED', 50, r1, f, GREEN, 'center');
  } else if (N(d.throttle) > 0.95) {
    T(c, 'MAN', 50, r1, f, WHITE, 'center'); T(c, 'TOGA', 50, r2, f, WHITE, 'center');
    c.strokeStyle = WHITE; c.lineWidth = 1.2; c.strokeRect(22, 6, 56, 37);
  }
  if (guid) {
    // 2: vertical
    if (v === 'V/S' && has(ap.vsSel)) { T(c, 'V/S', 108, r1, f, GREEN); T(c, signed(ap.vsSel), 196, r1, f, CYAN, 'right'); }
    else if (v) T(c, v, 150, r1, f, GREEN, 'center');
    if (ap.apprArmed && !ap.gsCaptured) T(c, 'G/S', 150, r2, f, CYAN, 'center');
    else if (RE_CLIMB.test(v)) T(c, 'ALT', 150, r2, f, CYAN, 'center');
    // 3: lateral
    const l = latMode(d, ap, 'NAV');
    if (l) T(c, l, 250, r1, f, GREEN, 'center');
    if (ap.apprArmed && !ap.locCaptured) T(c, 'LOC', 250, r2, f, CYAN, 'center');
  }
  // 4: approach capability
  if (ils && (ap.apprArmed || ap.locCaptured || ap.gsCaptured)) T(c, 'CAT 1', 350, r1, f, WHITE, 'center');
  // 5: engagement status
  if (ap.on) T(c, 'AP1', 450, r1, f, WHITE, 'center');
  if (d.fd) T(c, '1FD2', 450, r2, f, WHITE, 'center');
  if (ap.athr) T(c, 'A/THR', 450, r3, f, WHITE, 'center');
}

function a320Att(c, d, pitch, roll, ra, t) {
  const cx = 236, cy = 210, ppd = 5.2, R = 104;
  c.save();
  c.beginPath(); c.rect(128, 92, 216, 236); c.clip();
  c.beginPath(); c.arc(cx, cy, 138, 0, TAU); c.clip();
  if ((d.fail || NONE).ahrs) { T(c, 'ATT', cx, cy, 28, RED, 'center', true); c.translate(cx, cy); }
  else {
    drawHorizon(c, cx, cy, pitch, roll, ppd, A_SKY, A_GND, cx - 72, cy - 84, 144, 164);
    c.translate(cx, cy);
    // fixed bank scale, moving sky pointer with the sideslip trapezoid under it
    bankTicks(c, R);
    c.strokeStyle = YELLOW; c.lineWidth = 2; tri(c, 0, -R - 1, -5, -R - 10, 5, -R - 10); c.stroke();
    c.save(); c.rotate(-roll * D2R);
    c.fillStyle = BLACK;
    tri(c, 0, -R + 1, -8, -R + 13, 8, -R + 13); c.fill(); c.stroke();
    const sx = clamp(N(d.slip), -1, 1) * 16;
    c.beginPath(); c.moveTo(sx - 8, -R + 15); c.lineTo(sx + 8, -R + 15); c.lineTo(sx + 11, -R + 21); c.lineTo(sx - 11, -R + 21); c.closePath();
    c.fill(); c.stroke();
    c.restore();
    // aircraft symbol: black, yellow outline
    c.fillStyle = BLACK; c.strokeStyle = YELLOW; c.lineWidth = 2;
    for (let s = -1; s <= 1; s += 2) {
      c.beginPath(); c.moveTo(s * 82, -4); c.lineTo(s * 36, -4); c.lineTo(s * 36, 14); c.lineTo(s * 43, 14); c.lineTo(s * 43, 3); c.lineTo(s * 82, 3); c.closePath();
      c.fill(); c.stroke();
    }
    c.beginPath(); c.rect(-4, -4, 8, 8); c.fill(); c.stroke();
    // flight director crossbars (green on the Airbus)
    const fd = d.fd;
    if (fd) {
      c.strokeStyle = GREEN; c.lineWidth = 3;
      if (has(fd.pitch)) { const y = clamp(-(fd.pitch - pitch) * ppd, -80, 80); line(c, -58, y, 58, y); }
      if (has(fd.roll)) { const x = clamp((fd.roll - roll) * 2.4, -60, 60); line(c, x, -58, x, 58); }
    }
  }
  // radio altitude
  if (ra !== null && ra < 2500) {
    const v = ra > 50 ? Math.round(ra / 10) * 10 : ra > 5 ? Math.round(ra / 5) * 5 : Math.round(ra);
    TB(c, v, 0, 99, 19, ra < 400 ? AMBER : GREEN, 'center', true);
  }
  const mk = d.marker ? String(d.marker) : '';
  if (mk && Math.floor(t * 4) % 2 === 0) TB(c, mk, 72, 86, 15, mk === 'OM' ? CYAN : mk === 'MM' ? AMBER : WHITE, 'center', true);
  if (d.stall) {
    c.fillStyle = BLACK; c.fillRect(-48, -66, 96, 30);
    c.strokeStyle = RED; c.lineWidth = Math.floor(t * 4) % 2 === 0 ? 3 : 1.5; c.strokeRect(-48, -66, 96, 30);
    T(c, 'STALL', 0, -50, 23, RED, 'center', true);
  }
  c.restore();
}

function a320Spd(c, d, sp, ap, onGround) {
  const x0 = 18, x1 = 78, y0 = 92, y1 = 328, yc = 210, k = 2.8, xm = (x0 + x1) / 2;
  const fail = d.fail || NONE;
  if (d.iasFailed || fail.pitot || fail.adc) { flagBox(c, x0, y0, x1, y1, 'SPD', 22); return; }
  if (fail.spdLim) sp = NONE;        // the computers cannot agree on the speed: no VLS, green dot, VMAX, V1, VR
  c.fillStyle = TAPE; c.fillRect(x0, y0, x1 - x0, y1 - y0);
  const v = Math.max(N(d.ias), 30);
  c.save(); c.beginPath(); c.rect(x0 - 2, y0, x1 - x0 + 22, y1 - y0); c.clip();
  c.strokeStyle = WHITE; c.lineWidth = 1.6;
  for (let s = Math.ceil((v - 44) / 10) * 10; s <= v + 44; s += 10) {
    if (s < 30) continue;
    const y = yc - (s - v) * k;
    line(c, x1 - 9, y, x1, y);
    if (s % 20 === 0) T(c, pad3(s), x1 - 13, y, 17, WHITE, 'right');
  }
  // VMAX barber pole
  if (has(sp.vmax)) {
    const yb = yc - (sp.vmax - v) * k;
    if (yb > y0) {
      c.fillStyle = RED; c.fillRect(x1 + 1, y0, 7, yb - y0);
      c.fillStyle = BLACK;
      for (let y = yb - 12; y > y0 - 6; y -= 12) c.fillRect(x1 + 1, y, 7, 6);
    }
  }
  if (!onGround) {
    // amber VLS bar, red stall strip
    if (has(sp.vls)) {
      const stall = has(sp.vs1) && sp.vs1 < sp.vls ? sp.vs1 : has(sp.vs0) && sp.vs0 < sp.vls ? sp.vs0 : sp.vls / 1.23;
      const yv = yc - (sp.vls - v) * k, ys = yc - (stall - v) * k;
      c.fillStyle = AMBER; c.fillRect(x1 + 1, yv, 2.5, ys - yv); c.fillRect(x1 + 1, yv - 1, 7, 2);
      c.fillStyle = RED; c.fillRect(x1 + 1, ys, 6, y1 - ys + 400);
    }
    if (has(sp.greenDot)) {
      c.strokeStyle = GREEN; c.lineWidth = 2; c.beginPath(); c.arc(x1 + 6, yc - (sp.greenDot - v) * k, 4, 0, TAU); c.stroke();
    }
  } else {
    // take-off bugs
    if (has(sp.v1)) { const y = yc - (sp.v1 - v) * k; c.strokeStyle = CYAN; c.lineWidth = 2; line(c, x1, y, x1 + 7, y); T(c, '1', x1 + 9, y, 14, CYAN); }
    if (has(sp.vr)) { c.strokeStyle = CYAN; c.lineWidth = 2; c.beginPath(); c.arc(x1 + 5, yc - (sp.vr - v) * k, 4, 0, TAU); c.stroke(); }
  }
  // speed trend arrow (speed in 10 s)
  const tr = N(d.iasTrend);
  if (Math.abs(tr) > 2) {
    const yt = clamp(yc - tr * k, y0 + 4, y1 - 4), s = tr > 0 ? 1 : -1;
    c.strokeStyle = YELLOW; c.fillStyle = YELLOW; c.lineWidth = 2;
    line(c, x1 - 20, yc, x1 - 20, yt + s * 6);
    tri(c, x1 - 20, yt, x1 - 24, yt + s * 8, x1 - 16, yt + s * 8); c.fill();
  }
  // selected speed bug
  let yb = null;
  if (has(ap.spdSel)) {
    yb = yc - (ap.spdSel - v) * k;
    if (yb >= y0 && yb <= y1) { c.strokeStyle = CYAN; c.lineWidth = 2; tri(c, x1 + 1, yb, x1 + 15, yb - 8, x1 + 15, yb + 8); c.stroke(); }
  }
  c.restore();
  c.strokeStyle = WHITE; c.lineWidth = 1.6;
  line(c, x0, y0, x1 + 16, y0); line(c, x0, y1, x1 + 16, y1); line(c, x1, y0, x1, y1);
  if (fail.spdLim) { T(c, 'SPD', 111, y1 - 22, 14, RED, 'center', true); T(c, 'LIM', 111, y1 - 7, 14, RED, 'center', true); }
  if (yb !== null && yb < y0) T(c, Math.round(ap.spdSel), xm, y0 - 11, 15, CYAN, 'center');
  if (yb !== null && yb > y1) T(c, Math.round(ap.spdSel), xm, y1 + 11, 15, CYAN, 'center');
  // current speed reference
  c.strokeStyle = YELLOW; c.fillStyle = YELLOW; c.lineWidth = 2.5;
  line(c, x1 - 12, yc, x1 + 18, yc);
  tri(c, x1 + 1, yc, x1 + 10, yc - 5, x1 + 10, yc + 5); c.fill();
  if (N(d.mach) >= 0.5) T(c, '.' + pad2(Math.round(d.mach * 100)), xm, y1 + 28, 16, GREEN, 'center');
}

function a320Alt(c, d, ap, ra, t) {
  const x0 = 376, x1 = 428, y0 = 92, y1 = 328, yc = 210, k = 0.2145;
  const alt = N(d.alt), std = d.std === true, fail = d.fail || NONE;
  if (has(ap.altSel)) T(c, std ? 'FL' + pad3(Math.round(ap.altSel / 100)) : Math.round(ap.altSel), x0 + 26, y0 - 12, 16, CYAN, 'center');
  // on a flight between airports the setting pulses while it is the wrong one for this side of the transition altitude
  const wrong = d.route && has(d.alt) && d.std !== undefined && (std ? alt < TRANSITION_FT : alt > TRANSITION_FT);
  if (!wrong || Math.floor(t * 2) % 2 === 0) {
    if (std) T(c, 'STD', x0 + 26, y1 + 16, 15, CYAN, 'center');
    else { T(c, 'QNH', x0 - 8, y1 + 16, 12, WHITE); T(c, has(d.qnh) ? Math.round(d.qnh) : '----', x0 + 22, y1 + 16, 15, CYAN); }
  }
  if (fail.adc || fail.static) { flagBox(c, x0, y0, x1, y1, 'ALT', 22); return; }
  c.fillStyle = TAPE; c.fillRect(x0, y0, x1 - x0, y1 - y0);
  c.save(); c.beginPath(); c.rect(x0 - 12, y0, x1 - x0 + 22, y1 - y0); c.clip();
  c.strokeStyle = WHITE; c.lineWidth = 1.6;
  for (let a = Math.ceil((alt - 560) / 100) * 100; a <= alt + 560; a += 100) {
    const y = yc - (a - alt) * k;
    line(c, x1 - 7, y, x1, y);
    if (a % 500 === 0) T(c, (a < 0 ? '-' : '') + pad3(Math.abs(a) / 100), x1 - 10, y, 15, WHITE, 'right');
  }
  // ground reference ribbon
  if (ra !== null && ra < 570) { const yg = yc + ra * k; c.fillStyle = RED; c.fillRect(x1 + 1, yg, 6, y1 - yg + 2); }
  if (has(ap.altSel)) {
    const y = yc - (ap.altSel - alt) * k;
    if (y > y0 - 20 && y < y1 + 20) {
      c.strokeStyle = CYAN; c.lineWidth = 2;
      c.beginPath(); c.moveTo(x0 - 9, y - 18); c.lineTo(x0 + 2, y - 18); c.lineTo(x0 + 2, y - 6); c.lineTo(x0 - 4, y);
      c.lineTo(x0 + 2, y + 6); c.lineTo(x0 + 2, y + 18); c.lineTo(x0 - 9, y + 18); c.closePath(); c.stroke();
    }
  }
  c.restore();
  c.strokeStyle = WHITE; c.lineWidth = 1.6;
  line(c, x0, y0, x1 + 8, y0); line(c, x0, y1, x1 + 8, y1); line(c, x1, y0, x1, y1);
  // current altitude window with a rolling drum for the last two digits
  c.fillStyle = BLACK; c.strokeStyle = YELLOW; c.lineWidth = 1.6;
  c.beginPath(); c.moveTo(x0 - 4, yc - 13); c.lineTo(x1 + 1, yc - 13); c.lineTo(x1 + 1, yc - 20); c.lineTo(x1 + 24, yc - 20);
  c.lineTo(x1 + 24, yc + 20); c.lineTo(x1 + 1, yc + 20); c.lineTo(x1 + 1, yc + 13); c.lineTo(x0 - 4, yc + 13); c.closePath();
  c.fill(); c.stroke();
  const a = Math.abs(alt);
  T(c, Math.floor((a + 10) / 100), x1 - 1, yc, 21, GREEN, 'right');
  if (alt < 0) T(c, 'NEG', x0 - 2, yc, 9, WHITE);
  c.save(); c.beginPath(); c.rect(x1 + 2, yc - 19, 21, 38); c.clip();
  drum(c, x1 + 23, yc, a, 20, 100, true, 17, 15, GREEN, alt < 0 ? -1 : 1);
  c.restore();
}

function vsY(v) {     // non-linear scale: 0..1000 -> 50, ..2000 -> 78, ..6000 -> 100 units
  const a = Math.min(Math.abs(v), 6000);
  return a <= 1000 ? a * 0.05 : a <= 2000 ? 50 + (a - 1000) * 0.028 : 78 + (a - 2000) * 0.0055;
}
const vsPos = (v) => (v < 0 ? vsY(v) : -vsY(v));   // from the middle of the scale, down is +
/** TCAS resolution advisory on the scale: red = do not be here, green = fly here. */
function vsAdvisory(c, x, yc, a) {
  const up = a.ra ? a.ra === 'climb' : a.sense > 0, dn = a.ra ? a.ra === 'descend' : a.sense < 0;
  if (!up && !dn) return;
  const lo = N(a.vsMin, up ? N(a.vsT, 1500) : -2000), hi = N(a.vsMax, up ? 2000 : N(a.vsT, -1500));
  vband(c, x, 18, yc + vsPos(up ? lo : 6000), yc + vsPos(up ? -6000 : hi), RED);
  vband(c, x, 18, yc + vsPos(hi), yc + vsPos(lo), GREEN);
}
function a320Vs(c, d, ra) {
  const x0 = 458, yc = 210, vs = N(d.vs);
  if ((d.fail || NONE).adc || (d.fail || NONE).static) { T(c, 'V/S', x0 + 20, yc, 16, RED, 'center', true); return; }
  c.save();
  c.fillStyle = TAPE;
  c.beginPath(); c.moveTo(x0, yc - 108); c.lineTo(x0 + 18, yc - 108); c.lineTo(x0 + 40, yc - 66); c.lineTo(x0 + 40, yc + 66);
  c.lineTo(x0 + 18, yc + 108); c.lineTo(x0, yc + 108); c.closePath(); c.fill(); c.clip();
  if (d.tcas) vsAdvisory(c, x0, yc, d.tcas);
  c.strokeStyle = WHITE;
  for (let i = 0; i < VS_MARKS.length; i++) {
    const m = VS_MARKS[i], major = m === 1000 || m === 2000 || m === 6000, dy = vsY(m);
    for (let s = -1; s <= 1; s += 2) {
      c.lineWidth = major ? 2 : 1.2;
      line(c, x0 + (major ? 11 : 14), yc - s * dy, x0 + 18, yc - s * dy);
      if (major) T(c, m / 1000, x0 + 2, yc - s * dy, 12, WHITE);
    }
  }
  c.strokeStyle = YELLOW; c.lineWidth = 2; line(c, x0 + 6, yc, x0 + 18, yc);
  const yv = yc - (vs >= 0 ? 1 : -1) * vsY(vs);
  const bad = Math.abs(vs) > 6000 || (ra !== null && ((vs < -2000 && ra < 2500) || (vs < -1200 && ra < 1000)));
  const col = bad ? AMBER : GREEN;
  c.strokeStyle = col; c.lineWidth = 2.5; line(c, x0 + 18, yv, x0 + 64, yc);
  c.restore();
  if (Math.abs(vs) >= 200) {
    const ty = clamp(yv + (vs > 0 ? -10 : 10), yc - 98, yc + 98);
    c.fillStyle = BLACK; c.fillRect(x0 + 20, ty - 8, 19, 16);
    T(c, pad2(Math.min(99, Math.round(Math.abs(vs) / 100))), x0 + 38, ty, 13, col, 'right');
  }
}

function a320Hdg(c, d, ap, ils, hdg) {
  const x0 = 128, x1 = 344, y0 = 364, y1 = 392, xc = 236, k = 4.3;
  if ((d.fail || NONE).ahrs) { flagBox(c, x0, y0, x1, y1, 'HDG', 20); return; }
  c.fillStyle = TAPE; c.fillRect(x0, y0, x1 - x0, y1 - y0);
  c.save(); c.beginPath(); c.rect(x0, y0 - 14, x1 - x0, y1 - y0 + 14); c.clip();
  c.strokeStyle = WHITE; c.lineWidth = 1.6;
  for (let h = Math.ceil((hdg - 27) / 5) * 5; h <= hdg + 27; h += 5) {
    const x = xc + (h - hdg) * k, big = h % 10 === 0;
    line(c, x, y0, x, y0 + (big ? 8 : 4));
    if (big) { const w = wrap360(h); T(c, w / 10, x, y0 + 19, w % 30 === 0 ? 15 : 12, WHITE, 'center'); }
  }
  if (ils && has(ils.crs)) {
    const dx = dAng(ils.crs, hdg) * k;
    if (Math.abs(dx) < 104) {
      c.strokeStyle = MAGENTA; c.lineWidth = 2.5; line(c, xc + dx, y0 + 1, xc + dx, y1 - 2); line(c, xc + dx - 6, y0 + 7, xc + dx + 6, y0 + 7);
    } else TB(c, hdgTxt(ils.crs), dx < 0 ? x0 + 3 : x1 - 3, y1 - 8, 12, MAGENTA, dx < 0 ? 'left' : 'right');
  }
  if (has(d.trk)) {
    const dx = dAng(d.trk, hdg) * k;
    if (Math.abs(dx) < 106) { c.strokeStyle = GREEN; c.lineWidth = 2; diamond(c, xc + dx, y0 + 5, 4, 5); c.stroke(); }
  }
  if (has(ap.hdgSel)) {
    const dx = dAng(ap.hdgSel, hdg) * k;
    if (Math.abs(dx) < 104) { c.strokeStyle = CYAN; c.lineWidth = 2; tri(c, xc + dx, y0, xc + dx - 7, y0 - 11, xc + dx + 7, y0 - 11); c.stroke(); }
    else T(c, hdgTxt(ap.hdgSel), dx < 0 ? x0 + 3 : x1 - 3, y0 - 7, 13, CYAN, dx < 0 ? 'left' : 'right');
  }
  c.restore();
  c.strokeStyle = WHITE; c.lineWidth = 1.6;
  line(c, x0, y0, x1, y0); line(c, x0, y0, x0, y1); line(c, x1, y0, x1, y1);
  c.strokeStyle = YELLOW; c.lineWidth = 3; line(c, xc, y0 - 11, xc, y0 + 9);
}

function pfdA320(c, d, t) {
  const ap = d.ap || NONE, sp = d.speeds || NONE;
  const pitch = clamp(N(d.pitch), -90, 90), roll = N(d.roll), hdg = wrap360(N(d.hdg));
  const ra = has(d.ra) ? d.ra : null;
  const ils = ilsOf(d);
  const onGround = onGroundOf(d);
  a320Fma(c, d, ap, ils);
  a320Att(c, d, pitch, roll, ra, t);
  a320Spd(c, d, sp, ap, onGround);
  a320Alt(c, d, ap, ra, t);
  a320Vs(c, d, ra);
  a320Hdg(c, d, ap, ils, hdg);
  if (ils) {
    devScale(c, 236, 344, true, ils.loc, 40, YELLOW);
    devScale(c, 360, 210, false, ils.gs, 40, YELLOW);
    T(c, str(ils.id, '----'), 18, 352, 14, MAGENTA);
    T(c, str(ils.freq, ''), 18, 368, 13, MAGENTA);
    if (has(ils.dmeNm)) { T(c, ils.dmeNm.toFixed(1), 18, 384, 14, MAGENTA); T(c, 'NM', 58, 385, 11, CYAN); }
  }
}

// ================================================================== G1000 PFD (500 x 400)
function g1Spd(c, d, sp, ap, onGround) {
  const x0 = 70, x1 = 134, y0 = 52, y1 = 248, yc = 150, k = 3.2;
  c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(x0, y0, x1 - x0, y1 - y0);
  if (has(ap.spdSel)) {
    c.fillStyle = BLACK; c.fillRect(x0, y0 - 18, x1 - x0, 18);
    T(c, Math.round(ap.spdSel) + 'KT', x1 - 4, y0 - 9, 13, CYAN, 'right');
  }
  c.fillStyle = BLACK; c.fillRect(x0, y1, x1 - x0, 16);
  T(c, 'TAS', x0 + 3, y1 + 8, 10, WHITE);
  const fail = d.fail || NONE;
  T(c, has(d.tas) && !fail.adc ? Math.round(d.tas) + 'KT' : '---', x1 - 3, y1 + 8, 12, WHITE, 'right');
  if (d.iasFailed || fail.pitot || fail.adc) { failX(c, x0, y0, x1, y1, 'AIRSPEED', 'FAIL', 10); return; }
  const ias = N(d.ias), v = Math.max(ias, 20), bx = x1 - 7;
  c.save(); c.beginPath(); c.rect(x0, y0, x1 - x0 + 20, y1 - y0); c.clip();
  // colour bands: red below VS0, white VS0-VFE, green VS1-VNO, yellow VNO-VNE, barber pole above VNE
  if (has(sp.vs0)) vband(c, bx, 7, yc - (20 - v) * k, yc - (sp.vs0 - v) * k, RED);
  if (has(sp.vs1) && has(sp.vno)) vband(c, bx, 7, yc - (sp.vs1 - v) * k, yc - (sp.vno - v) * k, '#16c83c');
  if (has(sp.vs0) && has(sp.vfe)) vband(c, bx, 3.5, yc - (sp.vs0 - v) * k, yc - (sp.vfe - v) * k, WHITE);
  if (has(sp.vno) && has(sp.vne)) vband(c, bx, 7, yc - (sp.vno - v) * k, yc - (sp.vne - v) * k, YELLOW);
  if (has(sp.vne)) {
    const yn = yc - (sp.vne - v) * k;
    if (yn > y0) {
      c.fillStyle = RED; c.fillRect(bx, y0, 7, yn - y0);
      c.fillStyle = WHITE; for (let y = yn - 12; y > y0 - 6; y -= 12) c.fillRect(bx, y, 7, 6);
    }
  }
  c.strokeStyle = WHITE; c.lineWidth = 1.5;
  for (let s = Math.ceil((v - 32) / 5) * 5; s <= v + 32; s += 5) {
    if (s < 20) continue;
    const y = yc - (s - v) * k, big = s % 10 === 0;
    line(c, bx - (big ? 10 : 5), y, bx, y);
    if (big) T(c, s, bx - 13, y, 15, WHITE, 'right');
  }
  // trend vector (G1000 shows 6 s; the data is the 10 s change)
  const tr = N(d.iasTrend) * 0.6;
  if (Math.abs(tr) > 0.5) { c.strokeStyle = MAGENTA; c.lineWidth = 3; line(c, x1 + 3, yc, x1 + 3, clamp(yc - tr * k, y0, y1)); }
  if (has(ap.spdSel)) {
    const y = clamp(yc - (ap.spdSel - v) * k, y0, y1);
    c.fillStyle = CYAN;
    c.beginPath(); c.moveTo(x1 - 7, y - 9); c.lineTo(x1, y - 9); c.lineTo(x1, y + 9); c.lineTo(x1 - 7, y + 9); c.lineTo(x1 - 7, y + 4);
    c.lineTo(x1 - 3, y); c.lineTo(x1 - 7, y - 4); c.closePath(); c.fill();
  }
  if (onGround && has(sp.vr)) {
    const y = yc - (sp.vr - v) * k;
    c.fillStyle = BLACK; c.fillRect(x1 + 6, y - 7, 12, 14); T(c, 'R', x1 + 12, y, 12, CYAN, 'center');
  }
  c.restore();
  // readout with a rolling last digit
  const col = has(sp.vne) && ias > sp.vne ? RED : WHITE;
  c.fillStyle = BLACK; c.strokeStyle = GREY; c.lineWidth = 1;
  c.beginPath(); c.moveTo(x0 + 2, yc - 13); c.lineTo(x1 - 28, yc - 13); c.lineTo(x1 - 28, yc - 21); c.lineTo(x1 - 9, yc - 21); c.lineTo(x1 - 9, yc - 6);
  c.lineTo(x1 - 1, yc); c.lineTo(x1 - 9, yc + 6); c.lineTo(x1 - 9, yc + 21); c.lineTo(x1 - 28, yc + 21); c.lineTo(x1 - 28, yc + 13); c.lineTo(x0 + 2, yc + 13);
  c.closePath(); c.fill(); c.stroke();
  if (ias < 20) { T(c, '---', x1 - 12, yc, 20, WHITE, 'right'); return; }
  T(c, Math.floor((ias + 0.5) / 10), x1 - 28, yc, 21, col, 'right');
  c.save(); c.beginPath(); c.rect(x1 - 27, yc - 20, 17, 40); c.clip();
  drum(c, x1 - 11, yc, ias, 1, 10, false, 25, 21, col, 1);
  c.restore();
}

/** Selected altitude above the tape, altimeter setting below it. */
function g1AltBoxes(c, d, ap) {
  const x0 = 366, x1 = 436, y0 = 52, y1 = 248;
  c.fillStyle = BLACK; c.fillRect(x0, y0 - 18, x1 - x0, 18); c.fillRect(x0, y1, x1 - x0, 16);
  if (has(ap.altSel)) {
    c.fillStyle = CYAN; c.fillRect(x0 + 4, y0 - 14, 5, 10); c.fillStyle = BLACK; tri(c, x0 + 4, y0 - 12, x0 + 7, y0 - 9, x0 + 4, y0 - 6); c.fill();
    T(c, Math.round(ap.altSel), x1 - 4, y0 - 9, 15, CYAN, 'right');
  } else T(c, '-----', x1 - 4, y0 - 9, 15, CYAN, 'right');
  T(c, d.std === true ? 'STD' : has(d.qnh) ? 'QNH ' + Math.round(d.qnh) : 'QNH ----', (x0 + x1) / 2, y1 + 8, 12, CYAN, 'center');
}
function g1Alt(c, d, ap) {
  const x0 = 366, x1 = 436, y0 = 52, y1 = 248, yc = 150, k = 0.32;
  const alt = N(d.alt), fail = d.fail || NONE;
  c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(x0, y0, x1 - x0, y1 - y0);
  if (fail.adc || fail.static) { failX(c, x0, y0, x1, y1, 'ALTITUDE', 'FAIL', 10); g1AltBoxes(c, d, ap); return; }
  c.save(); c.beginPath(); c.rect(x0, y0, x1 - x0, y1 - y0); c.clip();
  c.strokeStyle = WHITE; c.lineWidth = 1.5;
  for (let a = Math.ceil((alt - 320) / 20) * 20; a <= alt + 320; a += 20) {
    const y = yc - (a - alt) * k, big = a % 100 === 0;
    line(c, x0, y, x0 + (big ? 10 : 5), y);
    if (big) T(c, a, x1 - 4, y, 14, WHITE, 'right');
  }
  if (has(ap.altSel)) {
    const y = clamp(yc - (ap.altSel - alt) * k, y0 + 2, y1 - 2);
    c.fillStyle = CYAN;
    c.beginPath(); c.moveTo(x0, y - 10); c.lineTo(x0 + 7, y - 10); c.lineTo(x0 + 7, y - 4); c.lineTo(x0 + 2, y); c.lineTo(x0 + 7, y + 4);
    c.lineTo(x0 + 7, y + 10); c.lineTo(x0, y + 10); c.closePath(); c.fill();
  }
  c.restore();
  g1AltBoxes(c, d, ap);
  // readout
  c.fillStyle = BLACK; c.strokeStyle = GREY; c.lineWidth = 1;
  c.beginPath(); c.moveTo(x0 + 1, yc); c.lineTo(x0 + 8, yc - 6); c.lineTo(x0 + 8, yc - 13); c.lineTo(x1 - 22, yc - 13); c.lineTo(x1 - 22, yc - 21);
  c.lineTo(x1 + 1, yc - 21); c.lineTo(x1 + 1, yc + 21); c.lineTo(x1 - 22, yc + 21); c.lineTo(x1 - 22, yc + 13); c.lineTo(x0 + 8, yc + 13); c.lineTo(x0 + 8, yc + 6);
  c.closePath(); c.fill(); c.stroke();
  const a = Math.abs(alt);
  T(c, (alt < 0 ? '-' : '') + Math.floor((a + 10) / 100), x1 - 23, yc, 20, WHITE, 'right');
  c.save(); c.beginPath(); c.rect(x1 - 21, yc - 20, 21, 40); c.clip();
  drum(c, x1 - 1, yc, a, 20, 100, true, 18, 15, WHITE, alt < 0 ? -1 : 1);
  c.restore();
}

function g1Vs(c, d, ap) {
  const x0 = 440, yc = 150, k = 0.0375, vs = N(d.vs);
  c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(x0, yc - 84, 26, 168);
  if ((d.fail || NONE).adc || (d.fail || NONE).static) { failX(c, x0, yc - 84, x0 + 54, yc + 84, 'VERT SPEED', 'FAIL', 9); return; }
  c.strokeStyle = WHITE; c.lineWidth = 1.5;
  for (let v = -2000; v <= 2000; v += 500) {
    if (!v) continue;
    const y = yc - v * k, big = v % 1000 === 0;
    line(c, x0, y, x0 + (big ? 9 : 5), y);
    if (big) T(c, Math.abs(v) / 1000, x0 + 13, y, 12, WHITE);
  }
  if ((ap.vert === 'VS' || ap.vert === 'V/S') && has(ap.vsSel)) {
    const y = yc - clamp(ap.vsSel, -2000, 2000) * k;
    c.fillStyle = CYAN; c.fillRect(x0, y - 5, 4, 10);
  }
  const yv = yc - clamp(vs, -2000, 2000) * k;
  c.fillStyle = BLACK; c.strokeStyle = GREY; c.lineWidth = 1;
  c.beginPath(); c.moveTo(x0 + 1, yv); c.lineTo(x0 + 9, yv - 9); c.lineTo(x0 + 54, yv - 9); c.lineTo(x0 + 54, yv + 9); c.lineTo(x0 + 9, yv + 9); c.closePath();
  c.fill(); c.stroke();
  if (Math.abs(vs) >= 100) T(c, Math.round(vs / 50) * 50, x0 + 52, yv, 12, WHITE, 'right');
}

function g1Hsi(c, d, ap, ils, hdg) {
  const cx = 250, cy = 312, R = 66;
  // course source: the flight plan (GPS) while no ILS is in use, full scale 1 NM (terminal mode)
  const r = d.route && has(d.route.dtk) && (!ils || coupled(d, ap)) ? d.route : null, crs = r ? r.dtk : ils ? ils.crs : null, noHdg = !!(d.fail || NONE).ahrs;
  c.fillStyle = 'rgba(0,0,0,0.5)'; c.beginPath(); c.arc(cx, cy, R + 3, 0, TAU); c.fill();
  c.save(); c.translate(cx, cy);
  // fixed marks: 45 degree ticks, standard-rate turn marks (6 s of turn)
  c.strokeStyle = WHITE; c.lineWidth = 1.5;
  for (let a = 45; a < 360; a += 45) { c.save(); c.rotate(a * D2R); line(c, 0, -R - 3, 0, -R - 9); c.restore(); }
  for (let s = -1; s <= 1; s += 2) {
    c.save(); c.rotate(s * 9 * D2R); line(c, 0, -R - 3, 0, -R - 7); c.rotate(s * 9 * D2R); line(c, 0, -R - 3, 0, -R - 9); c.restore();
  }
  if (!noHdg) {
    const tr = clamp(N(d.turnRate) * 6, -30, 30);
    if (Math.abs(tr) > 0.5) {
      c.strokeStyle = MAGENTA; c.lineWidth = 3; c.beginPath();
      c.arc(0, 0, R + 4, -90 * D2R, (-90 + tr) * D2R, tr < 0); c.stroke();
    }
    // rotating rose
    c.save(); c.rotate(-hdg * D2R);
    c.strokeStyle = WHITE; c.lineWidth = 1.4;
    for (let a = 0; a < 360; a += 5) {
      c.save(); c.rotate(a * D2R);
      line(c, 0, -R, 0, -R + (a % 10 === 0 ? 8 : 4));
      if (a % 30 === 0) T(c, ROSE_G[a / 30], 0, -R + 17, a % 90 === 0 ? 13 : 11, WHITE, 'center', a % 90 === 0);
      c.restore();
    }
    c.restore();
    if (has(crs)) hsiCourse(c, R - 24, dAng(crs, hdg), r ? (has(r.xtkNm) ? -2 * r.xtkNm : null) : ils.loc, true, MAGENTA);
    if (has(d.trk)) { c.save(); c.rotate(dAng(d.trk, hdg) * D2R); c.fillStyle = MAGENTA; diamond(c, 0, -R + 4, 3.5, 4.5); c.fill(); c.restore(); }
    if (has(ap.hdgSel)) {
      c.save(); c.rotate(dAng(ap.hdgSel, hdg) * D2R); c.fillStyle = CYAN;
      c.beginPath(); c.moveTo(-8, -R - 6); c.lineTo(8, -R - 6); c.lineTo(8, -R + 1); c.lineTo(4, -R + 1); c.lineTo(0, -R - 3); c.lineTo(-4, -R + 1); c.lineTo(-8, -R + 1);
      c.closePath(); c.fill(); c.restore();
    }
  }
  // lubber and aircraft symbol
  c.fillStyle = WHITE; tri(c, 0, -R + 1, -5, -R - 8, 5, -R - 8); c.fill();
  c.strokeStyle = WHITE; c.lineWidth = 2.2; line(c, 0, -9, 0, 9); line(c, -8, -2, 8, -2); line(c, -4, 7, 4, 7);
  c.restore();
  // heading readout and selected values
  c.fillStyle = BLACK; c.strokeStyle = GREY; c.lineWidth = 1; c.beginPath(); c.rect(cx - 24, cy - R - 28, 48, 18); c.fill(); c.stroke();
  if (noHdg) failX(c, cx - 24, cy - R - 28, cx + 24, cy - R - 10, 'HDG', '', 11);
  else T(c, hdgTxt(hdg) + '°', cx + 1, cy - R - 19, 15, WHITE, 'center', true);
  c.fillStyle = BLACK; c.fillRect(146, 240, 70, 16);
  T(c, 'HDG', 149, 248, 10, WHITE); T(c, has(ap.hdgSel) ? hdgTxt(ap.hdgSel) + '°' : '---°', 213, 248, 13, CYAN, 'right');
  if (r || ils) {
    c.fillStyle = BLACK; c.fillRect(284, 240, 70, 16);
    T(c, r ? 'DTK' : 'CRS', 287, 248, 10, WHITE); T(c, has(crs) ? hdgTxt(crs) + '°' : '---°', 351, 248, 13, MAGENTA, 'right');
  }
  if (r) {
    TB(c, str(r.next, ''), 76, 292, 12, MAGENTA);
    if (has(r.distNm)) TB(c, r.distNm.toFixed(1) + 'NM', 76, 308, 12, MAGENTA);
    TB(c, 'TERM', 76, 324, 12, MAGENTA);
    // off the scale: the number takes the place of the needle
    if (Math.abs(N(r.xtkNm)) > 1) TB(c, 'XTK ' + Math.min(99.9, Math.abs(r.xtkNm)).toFixed(1) + 'NM ' + (r.xtkNm > 0 ? 'R' : 'L'), 76, 340, 12, MAGENTA);
  } else if (ils) {
    TB(c, 'LOC1 ' + str(ils.id, ''), 76, 292, 12, MAGENTA);
    TB(c, str(ils.freq, ''), 76, 308, 12, MAGENTA);
    if (has(ils.dmeNm)) TB(c, ils.dmeNm.toFixed(1) + 'NM', 76, 324, 12, MAGENTA);
  }
}

function g1Afcs(c, d, ap, ils) {
  c.fillStyle = BLACK; c.fillRect(0, 0, 500, 22);
  c.strokeStyle = '#555c66'; c.lineWidth = 1; line(c, 0, 22, 500, 22); line(c, 128, 0, 128, 22); line(c, 372, 0, 372, 22);
  T(c, 'NAV1', 4, 11, 10, WHITE); T(c, ils ? str(ils.freq, '---.--') : '---.--', 124, 11, 13, ils ? MAGENTA : WHITE, 'right');
  T(c, str(d.com, '---.--'), 376, 11, 13, GREEN); T(c, 'COM1', 496, 11, 10, WHITE, 'right');
  if ((d.fail || NONE).com) { c.strokeStyle = RED; c.lineWidth = 2.5; line(c, 374, 1, 498, 21); line(c, 498, 1, 374, 21); c.strokeStyle = '#555c66'; c.lineWidth = 1; }
  if (!ap.on && !d.fd) return;
  const f = 12;
  line(c, 198, 3, 198, 19); line(c, 226, 3, 226, 19);
  const lat = latMode(d, ap, 'GPS');
  if (ap.apprArmed && !ap.locCaptured) T(c, 'LOC', 134, 11, f, WHITE);
  if (lat) T(c, lat, 194, 11, f, GREEN, 'right');
  if (ap.on) T(c, 'AP', 212, 11, f, GREEN, 'center');
  let v = ap.gsCaptured ? 'GS' : ap.vert ? String(ap.vert) : '';
  if (v === 'V/S') v = 'VS'; else if (v === 'G/S') v = 'GS';
  let ref = '';
  if (v === 'ALT' && has(ap.altSel)) ref = ' ' + Math.round(ap.altSel) + 'FT';
  else if (v === 'VS' && has(ap.vsSel)) ref = ' ' + Math.round(ap.vsSel) + 'FPM';
  else if (v === 'FLC' && has(ap.spdSel)) ref = ' ' + Math.round(ap.spdSel) + 'KT';
  if (v) T(c, v + ref, 231, 11, f, GREEN);
  if (ap.apprArmed && !ap.gsCaptured) T(c, 'GS', 368, 11, f, WHITE, 'right');
  else if (RE_CLIMB.test(v)) T(c, 'ALTS', 368, 11, f, WHITE, 'right');
}

function pfdG1000(c, d, t) {
  const ap = d.ap || NONE, sp = d.speeds || NONE;
  const pitch = clamp(N(d.pitch), -90, 90), roll = N(d.roll), hdg = wrap360(N(d.hdg));
  const ils = ilsOf(d);
  const cx = 250, cy = 150, ppd = 6, R = 100;
  if ((d.fail || NONE).ahrs) failX(c, 142, 30, 340, 200, 'ATTITUDE', 'FAIL', 14);
  else {
    drawHorizon(c, cx, cy, pitch, roll, ppd, G_SKY, G_GND, cx - 66, cy - 72, 132, 122);
    c.save(); c.translate(cx, cy);
    // roll scale turns with the horizon, the pointer and slip bar stay with the aircraft
    c.save(); c.rotate(-roll * D2R);
    c.strokeStyle = WHITE; c.lineWidth = 1.6; c.beginPath(); c.arc(0, 0, R, -150 * D2R, -30 * D2R); c.stroke();
    bankTicks(c, R);
    c.fillStyle = WHITE; tri(c, 0, -R, -6, -R - 11, 6, -R - 11); c.fill();
    c.restore();
    c.fillStyle = WHITE; c.strokeStyle = BLACK; c.lineWidth = 1;
    tri(c, 0, -R + 1, -7, -R + 13, 7, -R + 13); c.fill(); c.stroke();
    const sx = clamp(N(d.slip), -1, 1) * 18;
    c.beginPath(); c.moveTo(sx - 9, -R + 15); c.lineTo(sx + 9, -R + 15); c.lineTo(sx + 11, -R + 20); c.lineTo(sx - 11, -R + 20); c.closePath(); c.fill(); c.stroke();
    // aircraft symbol
    c.fillStyle = YELLOW; c.strokeStyle = BLACK; c.lineWidth = 1;
    for (let s = -1; s <= 1; s += 2) {
      tri(c, 0, 0, s * 48, 22, s * 22, 22); c.fill(); c.stroke();
      c.beginPath(); c.rect(s < 0 ? -112 : 80, -3, 32, 6); c.fill(); c.stroke();
    }
    // flight director command bars
    const fd = d.fd;
    if (fd && has(fd.pitch) && has(fd.roll)) {
      c.save();
      c.translate(0, clamp(-(fd.pitch - pitch) * ppd, -70, 70)); c.rotate(clamp(fd.roll - roll, -30, 30) * D2R);
      c.fillStyle = MAGENTA; c.strokeStyle = BLACK; c.lineWidth = 1;
      for (let s = -1; s <= 1; s += 2) { tri(c, 0, 0, s * 62, 15, s * 62, 23); c.fill(); c.stroke(); }
      c.restore();
    }
    c.restore();
  }

  g1Afcs(c, d, ap, ils);
  g1Spd(c, d, sp, ap, onGroundOf(d));
  g1Alt(c, d, ap);
  g1Vs(c, d, ap);
  if (ils) {
    c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(346, 82, 16, 136); c.fillRect(190, 205, 120, 16);
    T(c, 'G', 354, 76, 11, MAGENTA, 'center', true);
    devScale(c, 354, 150, false, ils.gs, 24, WHITE);
    devScale(c, 250, 213, true, ils.loc, 22, WHITE);
  }
  const mk = d.marker ? String(d.marker) : '';
  if (mk) {
    c.fillStyle = mk === 'OM' ? CYAN : mk === 'MM' ? AMBER : WHITE; c.fillRect(342, 54, 20, 16);
    if (Math.floor(t * 4) % 2 === 0) T(c, mk.charAt(0), 352, 62, 13, BLACK, 'center', true);
  }
  if (has(d.ra) && d.ra < 2500) {
    c.fillStyle = BLACK; c.fillRect(300, 224, 62, 16);
    T(c, 'RA', 303, 232, 10, WHITE);
    T(c, d.ra > 50 ? Math.round(d.ra / 10) * 10 : Math.round(d.ra), 359, 232, 13, d.ra < 400 ? YELLOW : GREEN, 'right');
  }
  g1Hsi(c, d, ap, ils, hdg);
  if (d.stall) {
    c.fillStyle = BLACK; c.fillRect(cx - 46, 92, 92, 28);
    c.strokeStyle = RED; c.lineWidth = Math.floor(t * 4) % 2 === 0 ? 3 : 1.5; c.strokeRect(cx - 46, 92, 92, 28);
    T(c, 'STALL', cx, 107, 22, RED, 'center', true);
  }
  // bottom bar
  c.fillStyle = BLACK; c.fillRect(0, 382, 500, 18);
  c.strokeStyle = '#555c66'; c.lineWidth = 1; line(c, 0, 382, 500, 382);
  T(c, 'OAT', 6, 391, 10, WHITE); T(c, has(d.oat) ? Math.round(d.oat) + '°C' : '--°C', 30, 391, 12, WHITE);
  T(c, 'XPDR', 180, 391, 10, WHITE); T(c, str(d.xpdr, '----') + ' ALT', 208, 391, 12, GREEN);
  T(c, 'UTC', 400, 391, 10, WHITE); T(c, str(d.clock, '--:--:--'), 494, 391, 12, WHITE, 'right');
}

// ================================================================== MAP / ND (440 x 400)
function drawAirport(c, m, rng, s, a320) {
  const px = 1 / s, rw = AIRPORT.runway;
  if (rng <= 1.5) {
    c.fillStyle = '#33373d';
    for (const a of AIRPORT.aprons) { c.beginPath(); if (a.pts) a.pts.forEach((p) => c.lineTo(p[0], p[1])); else c.rect(a.x1, a.z1, a.x2 - a.x1, a.z2 - a.z1); c.fill(); }
    c.strokeStyle = '#555b63'; c.lineCap = 'square';
    for (const tw of AIRPORT.taxiways) {
      c.lineWidth = Math.max(tw.width, 2.5 * px);
      line(c, tw.pts[0][0], tw.pts[0][1], tw.pts[1][0], tw.pts[1][1]);
    }
    c.lineCap = 'butt';
    c.fillStyle = '#16242f'; c.strokeStyle = '#3f6f8c'; c.lineWidth = px;
    for (const b of AIRPORT.buildings) { c.beginPath(); c.rect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d); c.fill(); c.stroke(); }
    c.strokeStyle = YELLOW; c.lineWidth = 1.6 * px;
    for (const h of AIRPORT.holdLines) line(c, h.x - 16, h.z, h.x + 16, h.z);
  }
  // localizer feather: dashed extended centreline, 12 nm
  const e = m.ilsEnd !== undefined && m.ilsEnd !== null ? rw.ends[m.ilsEnd] : null;
  if (e && e.ilsId !== null) {        // null: a runway without an ILS
    const len = 12 * NM, fx = e.thr[0] - e.dir[0] * len, fz = e.thr[1] - e.dir[1] * len, hw = len * 0.035;
    c.strokeStyle = MAGENTA; c.lineWidth = 1.5 * px;
    c.setLineDash([9 * px, 6 * px]); line(c, e.thr[0], e.thr[1], fx, fz); c.setLineDash(NODASH);
    c.globalAlpha = 0.45; c.lineWidth = px;
    c.beginPath(); c.moveTo(e.thr[0], e.thr[1]); c.lineTo(fx - e.dir[1] * hw, fz + e.dir[0] * hw); c.lineTo(fx + e.dir[1] * hw, fz - e.dir[0] * hw); c.closePath(); c.stroke();
    c.globalAlpha = 1;
  }
  const wpx = rw.width * s, lpx = rw.length * s, mid = (rw.x1 + rw.x2) / 2;
  if (wpx >= 2) {
    c.fillStyle = '#ececec'; c.fillRect(rw.x1, rw.z - rw.width / 2, rw.length, rw.width);
    if (wpx >= 7) { c.strokeStyle = '#5b5b5b'; c.lineWidth = Math.max(1, px); c.setLineDash([30, 30]); line(c, rw.x1 + 60, rw.z, rw.x2 - 60, rw.z); c.setLineDash(NODASH); }
  } else if (lpx >= 10) {
    c.strokeStyle = WHITE; c.lineWidth = 3 * px; line(c, rw.x1, rw.z, rw.x2, rw.z);
  } else {
    c.strokeStyle = a320 ? MAGENTA : WHITE; c.lineWidth = 1.6 * px;
    c.beginPath(); c.arc(mid, rw.z, 6 * px, 0, TAU); c.stroke();
    line(c, mid - 10 * px, rw.z, mid + 10 * px, rw.z);
  }
}

function windArrow(c, x, y, wind, hdg) {
  if (!wind || !has(wind.dir) || !has(wind.kt) || wind.kt < 1) return;
  c.save(); c.translate(x, y); c.rotate((wind.dir + 180 - hdg) * D2R);   // points where the wind blows to
  c.strokeStyle = GREEN; c.fillStyle = GREEN; c.lineWidth = 2;
  line(c, 0, 9, 0, -4); tri(c, 0, -10, -4.5, -3, 4.5, -3); c.fill();
  c.restore();
}

// Flight plan on the map. Scratch buffers in screen units: filled again for each picture, nothing is allocated and nothing is remembered.
// ponytail: 48 points and 96 boxes, the longest route has 11 points. More points than that are not drawn.
const MAP_W = 440, MAP_H = 400, MCX = 220, MCY = 214, MR = 140;
const MAXP = 48, PX = new Float64Array(MAXP), PY = new Float64Array(MAXP), ORDER = new Int16Array(MAXP), SHOWN = new Uint8Array(MAXP);
const MAXB = 96, BOX = new Float64Array(MAXB * 4);
let nPts = 0, nBox = 0;
/** Keeps the labels out of this rectangle. */
function boxAdd(x0, y0, x1, y1) { if (nBox < MAXB) { const i = nBox++ * 4; BOX[i] = x0; BOX[i + 1] = y0; BOX[i + 2] = x1; BOX[i + 3] = y1; } }
/** TB in bold on the map: a label that the names of the fixes keep away from. inside: only in the compass circle. */
function mapTag(c, s, x, y, px, col, inside) {
  s = String(s); const w = s.length * px * 0.62 + 4;
  if (inside && !inRose(x, y, MR - 14)) return;
  TB(c, s, x, y, px, col, 'center', true); boxAdd(x - w / 2, y - px * 0.62, x + w / 2, y + px * 0.62);
}
/** Does a line of the route cross the rectangle? */
function legHits(x0, y0, x1, y1) {
  for (let i = 1; i < nPts; i++) {
    const ax = PX[i - 1], ay = PY[i - 1], dx = PX[i] - ax, dy = PY[i] - ay;
    if (!(Math.min(ax, ax + dx) < x1 && Math.max(ax, ax + dx) > x0 && Math.min(ay, ay + dy) < y1 && Math.max(ay, ay + dy) > y0)) continue;
    const a = dx * (y0 - ay) - dy * (x0 - ax), b = dx * (y0 - ay) - dy * (x1 - ax), e = dx * (y1 - ay) - dy * (x0 - ax), f = dx * (y1 - ay) - dy * (x1 - ax);
    if ((a > 0 || b > 0 || e > 0 || f > 0) && (a < 0 || b < 0 || e < 0 || f < 0)) return true;      // corners on both sides of the line
  }
  return false;
}
function roomFor(x0, y0, x1, y1) {
  if (Math.hypot(Math.max(MCX - x0, x1 - MCX), Math.max(MCY - y0, y1 - MCY)) > MR - 3) return false;      // the compass
  for (let i = 0; i < nBox * 4; i += 4) if (x0 < BOX[i + 2] && x1 > BOX[i] && y0 < BOX[i + 3] && y1 > BOX[i + 1]) return false;
  return true;
}
/** Name of a point: right, then left, then above. First the places where no line goes through the name. False: no room. */
function mapLabel(c, s, x, y, dy, px, col, halo, strict) {
  const w = s.length * px * 0.62;
  for (let pass = 0; pass < (strict ? 1 : 2); pass++) for (let i = 0; i < 3; i++) {
    const x0 = i === 0 ? x + 13 : i === 1 ? x - 13 - w : x - w / 2, y1 = i === 2 ? y - 11 : y + dy, y0 = y1 - px * 0.78;
    if (!roomFor(x0 - 1, y0 - 1, x0 + w + 1, y1 + 1) || (!pass && legHits(x0 - 3, y0 - 3, x0 + w + 3, y1 + 3))) continue;
    TA(c, s, x0, y1, px, col, 'left', halo); boxAdd(x0 - 2, y0 - 2, x0 + w + 2, y1 + 2);
    return true;
  }
  return false;
}
const inRose = (x, y, r) => Math.hypot(x - MCX, y - MCY) <= r;
/** One line of the route from point a to point b. */
function routeLine(c, a, b, col, w) {
  if (b <= a) return;
  c.strokeStyle = col; c.lineWidth = w; c.beginPath();
  for (let i = a, on = false; i <= b; i++) { if (PX[i] !== PX[i]) continue; if (on) c.lineTo(PX[i], PY[i]); else c.moveTo(PX[i], PY[i]); on = true; }
  c.stroke();
}
/** The points of the route in screen units. x, z of the aircraft; s, ch, sh: the same scale and turn as the ground under it. */
function placeRoute(route, mx, mz, s, ch, sh) {
  nPts = route ? Math.min(route.length, MAXP) : 0;
  for (let i = 0; i < nPts; i++) {
    const p = route[i], dx = p ? p[0] - mx : NaN, dz = p ? p[1] - mz : NaN;
    PX[i] = MCX + s * (dx * ch + dz * sh); PY[i] = MCY + s * (-dx * sh + dz * ch); SHOWN[i] = 0;
  }
}
/** The range numbers stand at the lower left. A leg goes through them there and not at the lower right: they change the side. */
const rangeHit = (q) => legHits(MCX + q * MR * 0.707 - (q < 0 ? 6 : 51), MCY + MR * 0.707 - 20, MCX + q * MR * 0.707 + (q < 0 ? 51 : 6), MCY + MR * 0.707 + 8) || legHits(MCX + q * MR * 0.3535 - (q < 0 ? 6 : 36), MCY + MR * 0.3535 - 17, MCX + q * MR * 0.3535 + (q < 0 ? 36 : 6), MCY + MR * 0.3535 + 9);
function drawRoute(c, d, m, mx, mz, s, ch, sh, a320, rwPx) {
  const route = m.route, n = nPts, bg = a320 ? BLACK : '#06120c', leg = clamp(Math.round(N(m.leg, 1)), 1, n - 1), rw = AIRPORT.runway, r = d.route;
  // lines: passed, coming, and the active one on top
  c.save();
  c.beginPath(); c.arc(MCX, MCY, MR, 0, TAU); c.clip(); c.lineJoin = 'round';
  routeLine(c, 0, leg - 1, GREY, 1.5); routeLine(c, leg, n - 1, WHITE, 2); routeLine(c, leg - 1, leg, ROUTE, 3);
  c.restore();
  // the important ones first: active, the next two, the last one, then away from the aircraft
  let k = 0;
  for (let i = leg; i < Math.min(leg + 3, n); i++) ORDER[k++] = i;
  ORDER[k++] = leg - 1;
  for (let i = leg + 3; i < n; i++) ORDER[k++] = i;
  for (let i = leg - 2; i >= 0; i--) ORDER[k++] = i;
  c.lineWidth = 2; c.fillStyle = bg;
  for (let j = 0; j < n; j++) {
    const i = ORDER[j], p = route[i]; if (!p || p[2] === 'PPOS' || !inRose(PX[i], PY[i], MR - 6)) continue;   // PPOS: the place where a new plan began, not a fix
    let near = false;
    for (let q = 0; q < j && !near; q++) near = SHOWN[ORDER[q]] === 1 && Math.hypot(PX[ORDER[q]] - PX[i], PY[ORDER[q]] - PY[i]) < 15;
    if (near) continue;
    SHOWN[i] = 1; c.strokeStyle = i === leg ? ROUTE : i < leg ? PAST : WHITE;
    diamond(c, PX[i], PY[i], 5, 5); c.fill(); c.stroke(); boxAdd(PX[i] - 6, PY[i] - 6, PX[i] + 6, PY[i] + 6);
  }
  // top of descent: a distance along the plan, counted back from its end
  let tx = NaN, ty = NaN;
  if (r && has(r.todNm) && has(r.toGoNm)) {
    let left = (r.toGoNm - r.todNm) * NM * s;
    if (r.todNm > 0 && left >= 0) for (let i = n - 1; i > 0; i--) {
      const L = Math.hypot(PX[i] - PX[i - 1], PY[i] - PY[i - 1]);
      if (left <= L && L > 0) { tx = PX[i] + (PX[i - 1] - PX[i]) * left / L; ty = PY[i] + (PY[i - 1] - PY[i]) * left / L; break; }
      left -= L;
    }
  } else if (m.tod) { const dx = m.tod[0] - mx, dz = m.tod[1] - mz; tx = MCX + s * (dx * ch + dz * sh); ty = MCY + s * (-dx * sh + dz * ch); }
  const tod = inRose(tx, ty, MR - 8);
  if (tod) {
    c.strokeStyle = CYAN; c.lineWidth = 2; c.lineJoin = 'miter';
    line(c, tx, ty - 6, tx, ty + 5); c.beginPath(); c.moveTo(tx - 7, ty); c.lineTo(tx, ty + 6); c.lineTo(tx + 7, ty); c.stroke();
    boxAdd(tx - 8, ty - 7, tx + 8, ty + 8);
  }
  // names
  const mid = (rw.x1 + rw.x2) / 2;
  for (let j = 0; j < n; j++) {
    const i = ORDER[j], p = route[i];
    if (j === 1) {
      if (tod) mapLabel(c, 'T/D', tx, ty, 6, 13, CYAN, bg, false);
      const ax = mid - mx, az = rw.z - mz, x = MCX + s * (ax * ch + az * sh), y = MCY + s * (-ax * sh + az * ch);
      if (rwPx < 40 && inRose(x, y, MR - 6)) mapLabel(c, AIRPORT.icao, x, y, 5, 12, a320 ? MAGENTA : CYAN, bg, false);
    }
    if (!SHOWN[i] || !p[2]) continue;
    if (i !== leg && rwPx >= 40 && /^RW/.test(p[2]) && Math.hypot(p[0] - mid, p[1] - rw.z) < rw.length) continue;      // the runway has its own number there
    mapLabel(c, p[2], PX[i], PY[i], 5, i === leg ? 15 : 13, i === leg ? ROUTE : i < leg ? PAST : WHITE, bg, j > 3);
  }
}
/** TCAS threat: amber circle = traffic advisory, red square = resolution advisory. Outside of the range it stays at the edge, in its direction. */
function drawIntruder(c, d, o, x, y) {
  const ra = !!d.tcas.ra, col = ra ? RED : AMBER, k = Math.hypot(x - MCX, y - MCY) / (MR - 9);
  if (k > 1) { x = MCX + (x - MCX) / k; y = MCY + (y - MCY) / k; }
  c.fillStyle = col; c.beginPath(); if (ra) c.rect(x - 6, y - 6, 12, 12); else c.arc(x, y, 6.5, 0, TAU); c.fill();
  if (has(o.relAltFt)) { const v = Math.round(o.relAltFt / 100); TB(c, (v < 0 ? '-' : '+') + pad2(Math.abs(v)), x, y + (k > 0.85 ? Math.sign(MCY - y || 1) : v < 0 ? 1 : -1) * 16, 13, col, 'center', true); }      // at the edge: on the inner side
  const q = Math.sign(N(o.trend));
  if (q) { c.strokeStyle = col; c.lineWidth = 2; line(c, x + 13, y + 7 * q, x + 13, y - 6 * q); tri(c, x + 13, y - 9 * q, x + 9, y - 3 * q, x + 17, y - 3 * q); c.fill(); }
}
/** Airbus without heading: no compass and no map. */
function ndNoHeading(c, d) {
  c.strokeStyle = WHITE; c.lineWidth = 1.3; c.beginPath(); c.arc(MCX, MCY, MR, 0, TAU); c.stroke();
  T(c, 'HDG', MCX, 32, 20, RED, 'center', true); T(c, 'MAP NOT AVAIL', MCX, MCY - 50, 17, RED, 'center', true);
  c.strokeStyle = YELLOW; c.lineWidth = 3; line(c, MCX, MCY - 13, MCX, MCY + 14); line(c, MCX - 13, MCY - 2, MCX + 13, MCY - 2); line(c, MCX - 5, MCY + 11, MCX + 5, MCY + 11);
  T(c, 'GS', 8, 13, 11, WHITE); T(c, has(d.gs) ? Math.round(d.gs) : '---', 28, 13, 14, GREEN);
}

function mapDisplay(c, d, t, a320) {
  const W = MAP_W, H = MAP_H, cx = MCX, cy = MCY, R = MR;
  const m = d.map || NONE, ap = d.ap || NONE, fail = d.fail || NONE;
  let side = -1;
  if (fail.ahrs && a320) return ndNoHeading(c, d);
  const trk = fail.ahrs ? N(d.trk) : null;                     // no heading (Garmin): the map turns with the ground track
  const mh = wrap360(trk !== null ? trk - N(AIRPORT.hdgOffset) : N(m.hdg, N(d.hdg))), hdg = trk !== null ? wrap360(trk) : wrap360(N(d.hdg, mh));   // mh turns the ground, hdg is the compass (they differ at a real airport)
  const route = m.route && m.route.length > 1 ? m.route : null, plan = d.route && d.route.next ? d.route : null, tc = a320 && d.tcas && d.tcas.intruder && has(d.tcas.intruder.x) && has(d.tcas.intruder.z) ? d.tcas.intruder : null;
  const rng = Math.max(N(m.rangeNm, 5), 0.05);
  const s = R / (rng * NM), ch = Math.cos(mh * D2R), sh = Math.sin(mh * D2R);
  const ils = ilsOf(d);
  const lab = a320 ? WHITE : '#d6dbe0';
  if (!a320) { c.fillStyle = '#06120c'; c.fillRect(0, 0, W, H); }

  if (has(m.x) && has(m.z)) {
    const mx = m.x, mz = m.z, rw = AIRPORT.runway;
    c.save();
    c.translate(cx, cy); c.rotate(-mh * D2R); c.scale(s, s); c.translate(-mx, -mz);
    if (route) { c.beginPath(); c.arc(mx, mz, R / s, 0, TAU); c.clip(); }      // with a flight plan the corners have other numbers
    drawAirport(c, m, rng, s, a320);
    c.restore();

    // upright labels: screen x = cx + s (dx cos h + dz sin h), y = cy + s (-dx sin h + dz cos h)
    // places that the names of the fixes keep free: ownship, range numbers, cross-track error, traffic
    nBox = 0; placeRoute(route, mx, mz, s, ch, sh);
    side = rangeHit(-1) && !rangeHit(1) ? 1 : -1;
    boxAdd(cx - 18, cy - 18, cx + 18, cy + 18);
    const rx = cx + side * R * 0.707, qx = cx + side * R * 0.3535;
    boxAdd(rx - (side < 0 ? 0 : 48), cy + R * 0.707 - 15, rx + (side < 0 ? 48 : 0), cy + R * 0.707 + 3); boxAdd(qx - (side < 0 ? 0 : 34), cy + R * 0.3535 - 12, qx + (side < 0 ? 34 : 0), cy + R * 0.3535 + 4);
    const xtk = a320 && route && plan && !onGroundOf(d) && Math.abs(N(plan.xtkNm)) >= 0.05 ? Math.min(99.9, Math.abs(plan.xtkNm)).toFixed(1) + (plan.xtkNm > 0 ? 'R' : 'L') : '';
    if (xtk) boxAdd(cx + 20, cy + 6, cx + 24 + xtk.length * 8.1, cy + 20);
    if (route && m.traffic) for (let i = 0; i < m.traffic.length; i++) {
      const o = m.traffic[i]; if (!o || !has(o.x) || !has(o.z)) continue;
      const dx = o.x - mx, dz = o.z - mz, x = cx + s * (dx * ch + dz * sh), y = cy + s * (-dx * sh + dz * ch);
      boxAdd(x - 11, y - 22, x + 11 + (o.name ? o.name.length * 5.6 : 0), y + 22);
    }
    if (route && tc) { const dx = tc.x - mx, dz = tc.z - mz, x = cx + s * (dx * ch + dz * sh), y = cy + s * (-dx * sh + dz * ch); boxAdd(x - 16, y - 26, x + 18, y + 26); }
    const lpx = rw.length * s;
    if (lpx >= 40) {
      for (const k in rw.ends) {
        const e = rw.ends[k], dx = e.thr[0] - e.dir[0] * 14 / s - mx, dz = e.thr[1] - e.dir[1] * 14 / s - mz;
        mapTag(c, e.name, cx + s * (dx * ch + dz * sh), cy + s * (-dx * sh + dz * ch), 12, WHITE, route);
      }
    } else if (!route) {
      const dx = (rw.x1 + rw.x2) / 2 - mx, dz = rw.z - mz;
      T(c, AIRPORT.icao, cx + s * (dx * ch + dz * sh) + 12, cy + s * (-dx * sh + dz * ch) + 12, 12, a320 ? MAGENTA : CYAN);
    }
    if (rng <= 0.6) {
      for (const tw of AIRPORT.taxiways) if (tw.name) {
        const dx = (tw.pts[0][0] + tw.pts[1][0]) / 2 - mx, dz = (tw.pts[0][1] + tw.pts[1][1]) / 2 - mz;
        mapTag(c, tw.name, cx + s * (dx * ch + dz * sh), cy + s * (-dx * sh + dz * ch), 10, YELLOW, route);
      }
      if (rng <= 0.3) for (const k in AIRPORT.stands) {
        const p = AIRPORT.stands[k], dx = p.x - mx, dz = p.z - mz;
        T(c, k, cx + s * (dx * ch + dz * sh), cy + s * (-dx * sh + dz * ch) + 10, 9, CYAN, 'center');
      }
    }
    if (route) {
      drawRoute(c, d, m, mx, mz, s, ch, sh, a320, lpx);
      if (xtk) TA(c, xtk, cx + 22, cy + 18, 13, GREEN, 'left', BLACK);
    }
    // traffic
    const tf = m.traffic;
    if (tf) {
      const col = a320 ? WHITE : CYAN, alt = N(d.alt);
      for (let i = 0; i < tf.length; i++) {
        const o = tf[i];
        if (!o || !has(o.x) || !has(o.z) || (tc && Math.hypot(o.x - tc.x, o.z - tc.z) < 60)) continue;      // the threat has its own symbol
        const dx = o.x - mx, dz = o.z - mz, x = cx + s * (dx * ch + dz * sh), y = cy + s * (-dx * sh + dz * ch);
        if (x < 8 || x > W - 8 || y < 8 || y > H - 8 || (route && !inRose(x, y, R - 6))) continue;
        const rel = has(o.altFt) ? Math.round((o.altFt - alt) / 100) : null;
        const near = rel !== null && Math.abs(rel) <= 12 && Math.hypot(dx, dz) < 6 * NM;
        diamond(c, x, y, 6, 7);
        c.strokeStyle = col; c.lineWidth = 1.6; c.fillStyle = near ? col : BLACK; c.fill(); c.stroke();
        if (rel !== null) T(c, (rel < 0 ? '-' : '+') + pad2(Math.abs(rel)), x, y + (rel < 0 ? 15 : -15), 11, col, 'center');
        if (o.name) T(c, o.name, x + 9, y, 9, col);
      }
    }
  }

  // compass rose, heading-up
  c.save(); c.translate(cx, cy);
  c.strokeStyle = lab; c.lineWidth = 1.3;
  c.beginPath(); c.arc(0, 0, R, 0, TAU); c.stroke();
  c.setLineDash(DASH); c.beginPath(); c.arc(0, 0, R / 2, 0, TAU); c.stroke(); c.setLineDash(NODASH);
  c.save(); c.rotate(-hdg * D2R);
  const names = a320 ? ROSE_A : ROSE_G;
  for (let a = 0; a < 360; a += 5) {
    c.save(); c.rotate(a * D2R);
    line(c, 0, -R, 0, -R - (a % 10 === 0 ? 9 : 5));
    if (a % 30 === 0) T(c, names[a / 30], 0, -R - 18, a % 90 === 0 ? 14 : 12, lab, 'center');
    c.restore();
  }
  c.restore();
  // with a flight plan the ILS course comes when the approach mode is in use
  if (ils && a320 && has(ils.crs) && (!route || ap.apprArmed || ap.locCaptured || ap.gsCaptured)) hsiCourse(c, R, dAng(ils.crs, hdg), ils.loc, rng > 1.5, MAGENTA);
  if (has(d.trk)) {
    c.save(); c.rotate(dAng(d.trk, hdg) * D2R);
    c.strokeStyle = a320 ? GREEN : MAGENTA; c.lineWidth = 2; c.fillStyle = BLACK; diamond(c, 0, -R + 6, 4, 6); c.fill(); c.stroke();
    c.restore();
  }
  if (has(ap.hdgSel)) {
    c.save(); c.rotate(dAng(ap.hdgSel, hdg) * D2R);
    c.strokeStyle = CYAN; c.lineWidth = 2; tri(c, 0, -R - 1, -7, -R - 12, 7, -R - 12); c.stroke();
    c.restore();
  }
  // lubber and aircraft symbol
  c.fillStyle = a320 ? YELLOW : WHITE; tri(c, 0, -R - 25, -6, -R - 33, 6, -R - 33); c.fill();
  c.strokeStyle = a320 ? YELLOW : WHITE; c.lineWidth = 3;
  line(c, 0, -13, 0, 14); line(c, -13, -2, 13, -2); line(c, -5, 11, 5, 11);
  c.restore();

  if (tc && has(m.x)) { const dx = tc.x - m.x, dz = tc.z - m.z; drawIntruder(c, d, tc, cx + s * (dx * ch + dz * sh), cy + s * (-dx * sh + dz * ch)); }
  if (fail.ahrs) TA(c, 'TRACK UP', 10, 345, 11, WHITE);

  if (plan) mapData(c, d, plan, ap, ils, hdg, rng, side, a320);
  else {
    // heading readout
    c.fillStyle = BLACK; c.strokeStyle = GREY; c.lineWidth = 1; c.beginPath(); c.rect(cx - 27, cy - R - 53, 54, 20); c.fill(); c.stroke();
    T(c, hdgTxt(hdg) + '°', cx + 1, cy - R - 42, 16, a320 ? GREEN : WHITE, 'center', true);
    rangeLabels(c, rng, side);
    // speeds and wind, top left
    T(c, 'GS', 8, 13, 11, WHITE); T(c, has(d.gs) ? Math.round(d.gs) : '---', 28, 13, 14, GREEN);
    T(c, 'TAS', 64, 13, 11, WHITE); T(c, has(d.tas) && !fail.adc ? Math.round(d.tas) : '---', 92, 13, 14, GREEN);
    const w = d.wind;
    T(c, w && has(w.dir) && has(w.kt) ? hdgTxt(w.dir) + '°/' + Math.round(w.kt) : '---/--', 8, 31, 13, GREEN);
    windArrow(c, 86, 31, w, hdg);
    if (!a320 && has(d.oat)) { T(c, 'OAT', 8, 48, 10, WHITE); T(c, Math.round(d.oat) + '°C', 34, 48, 12, WHITE); }
    // tuned ILS, top right
    if (ils) {
      T(c, (a320 ? 'ILS1 ' : 'LOC1 ') + str(ils.id, ''), W - 8, 13, 13, MAGENTA, 'right');
      T(c, str(ils.freq, '') + (has(ils.crs) ? '  CRS ' + hdgTxt(ils.crs) + '°' : ''), W - 8, 30, 12, MAGENTA, 'right');
      if (has(ils.dmeNm)) T(c, ils.dmeNm.toFixed(1) + ' NM', W - 8, 46, 13, MAGENTA, 'right');
    }
  }
  // scratch lines (the line of the flight plan has this place on the Garmin)
  const msg = d.messages;
  if (msg && msg.length && (a320 || !plan)) {
    const n = Math.min(msg.length, 2);
    for (let i = 0; i < n; i++) TB(c, String(msg[msg.length - n + i]).slice(0, 44), cx, H - 8 - (n - 1 - i) * 15, 12, WHITE, 'center');
  }
}
function rangeLabels(c, rng, q) {      // q: -1 lower left, 1 lower right
  const al = q < 0 ? 'left' : 'right';
  TB(c, +rng.toFixed(2) + 'NM', MCX + q * (MR * 0.707 - 5), MCY + MR * 0.707 - 6, 12, CYAN, al);
  TB(c, +(rng / 2).toFixed(2), MCX + q * (MR * 0.3535 - 4), MCY + MR * 0.3535 - 4, 11, CYAN, al);
}
/** The numbers around the map while a flight plan is active. The next fix has the corner at the top right, the ILS goes to the bottom, as on the real display. */
function mapData(c, d, r, ap, ils, hdg, rng, side, a320) {
  const w = d.wind, nav = coupled(d, ap), tas = has(d.tas) && !(d.fail || NONE).adc;
  rangeLabels(c, rng, side);
  TA(c, hdgTxt(hdg) + '°', MCX, 32, 18, a320 ? GREEN : WHITE, 'center');
  TA(c, 'GS ' + (has(d.gs) ? Math.round(d.gs) : '---'), 10, 19, 15, GREEN); TA(c, 'TAS ' + (tas ? Math.round(d.tas) : '---'), 78, 19, 15, GREEN);
  if (nav) TA(c, a320 ? 'NAV' : 'GPS', 10, 39, 15, a320 ? GREEN : ROUTE);
  TA(c, w && has(w.dir) && has(w.kt) ? hdgTxt(w.dir) + '°/' + Math.round(w.kt) : '---/--', 10, 59, 13, GREEN);
  windArrow(c, 86, 55, w, hdg);
  if (!a320 && has(d.oat)) TA(c, 'OAT ' + Math.round(d.oat) + '°C', 10, 77, 12, WHITE);
  const ete = eteTxt(d), dist = has(r.distNm) ? r.distNm.toFixed(1) + ' NM' : '--.- NM';
  TA(c, String(r.next), 430, 19, 17, ROUTE, 'right'); TA(c, dist, 430, 39, 15, WHITE, 'right'); if (ete) TA(c, ete, 430, 59, 15, WHITE, 'right');
  if (ils) {
    TA(c, (a320 ? 'ILS1 ' : 'LOC1 ') + str(ils.id, ''), 430, 336, 13, MAGENTA, 'right'); TA(c, str(ils.freq, ''), 430, 351, 12, MAGENTA, 'right');
    if (has(ils.crs)) TA(c, 'CRS ' + hdgTxt(ils.crs) + '°', 430, 366, 12, MAGENTA, 'right'); if (has(ils.dmeNm)) TA(c, ils.dmeNm.toFixed(1) + ' NM', 430, 381, 12, MAGENTA, 'right');
  }
  if (!a320) TA(c, 'DTK ' + (has(r.dtk) ? hdgTxt(r.dtk) + '°' : '---°') + '   DIS ' + dist + '   ETE ' + (ete || '--:--'), MCX, 393, 15, ROUTE, 'center');
}
const ndA320 = (c, d, t) => mapDisplay(c, d, t, true);
const mapG1000 = (c, d, t) => mapDisplay(c, d, t, false);

// ================================================================== engine / systems / warnings (380 x 400)
function warnList(c, list, x, y, lineH, px, max, maxChars) {
  if (!list) return;
  let n = 0, more = 0;
  for (let l = 0; l < LEVELS.length; l++) {          // warnings first, then cautions, then memos
    for (let i = 0; i < list.length; i++) {
      const w = list[i];
      if (!w || (w.level || 'memo') !== LEVELS[l]) continue;
      if (n >= max) { more++; continue; }
      const s = String(w.text === undefined || w.text === null ? '' : w.text);
      T(c, s.length > maxChars ? s.slice(0, maxChars) : s, x, y + n * lineH, px, LEVEL_COL[LEVELS[l]], 'left', l === 0);
      n++;
    }
  }
  if (more) T(c, '▼', x + maxChars * px * 0.6, y + (max - 1) * lineH, px, GREEN, 'right');
}
/** Label + horizontal bar 0..1, optional note text at the right. */
function sysBar(c, x, y, w, label, frac, col, note, noteCol) {
  T(c, label, x, y, 11, WHITE);
  const xs = x + 38, xe = x + w - (note ? 34 : 0);
  c.strokeStyle = GREY; c.lineWidth = 1; c.strokeRect(xs, y - 4, xe - xs, 8);
  c.fillStyle = col; c.fillRect(xs, y - 4, (xe - xs) * clamp(N(frac), 0, 1), 8);
  if (note) T(c, note, x + w, y, 11, noteCol || WHITE, 'right');
}
/** Pitch trim scale, nose down at the left, green take-off band from lo to hi. */
function trimScale(c, x, y, w, trim, lo, hi) {
  const xm = x + w / 2, k = w / 2;
  c.strokeStyle = GREY; c.lineWidth = 1.5; line(c, x, y, x + w, y);
  line(c, x, y - 4, x, y + 4); line(c, x + w, y - 4, x + w, y + 4); line(c, xm, y - 3, xm, y + 3);
  c.fillStyle = GREEN; c.fillRect(xm + lo * k, y - 2.5, (hi - lo) * k, 5);
  T(c, 'DN', x, y + 11, 8, GREY); T(c, 'UP', x + w, y + 11, 8, GREY, 'right'); T(c, 'T.O', xm + (lo + hi) / 2 * k, y + 11, 8, GREEN, 'center');
  if (has(trim)) { const px = xm + clamp(trim, -1, 1) * k; c.fillStyle = WHITE; tri(c, px, y - 2, px - 5, y - 11, px + 5, y - 11); c.fill(); }
}

const n1Ang = (v) => (140 + clamp(v, 0, 110) * (230 / 110)) * D2R;
const egtAng = (v) => (180 + clamp(v, 0, 1000) * 0.18) * D2R;
function n1Gauge(c, cx, cy, r, e) {
  c.lineWidth = 2; c.strokeStyle = WHITE; c.beginPath(); c.arc(cx, cy, r, n1Ang(0), n1Ang(100)); c.stroke();
  c.lineWidth = 4; c.strokeStyle = AMBER; c.beginPath(); c.arc(cx, cy, r, n1Ang(100), n1Ang(104)); c.stroke();
  c.strokeStyle = RED; c.beginPath(); c.arc(cx, cy, r, n1Ang(104), n1Ang(110)); c.stroke();
  c.strokeStyle = WHITE; c.lineWidth = 1.5;
  for (let v = 0; v <= 100; v += 50) {
    const a = n1Ang(v), ca = Math.cos(a), sa = Math.sin(a);
    line(c, cx + ca * (r - 6), cy + sa * (r - 6), cx + ca * r, cy + sa * r);
    if (v) T(c, v / 10, cx + ca * (r - 15), cy + sa * (r - 15), 11, WHITE, 'center');
  }
  c.fillStyle = BLACK; c.strokeStyle = GREY; c.lineWidth = 1; c.beginPath(); c.rect(cx + 1, cy + 8, r + 5, 19); c.fill(); c.stroke();
  if (!e) { T(c, 'XX', cx + r * 0.6, cy + 18, 15, AMBER, 'center'); return; }
  const n1 = N(e.n1), col = n1 > 104 ? RED : n1 > 100 || e.failed ? AMBER : GREEN, a = n1Ang(n1);
  c.strokeStyle = col; c.lineWidth = 2.5; line(c, cx, cy, cx + Math.cos(a) * (r + 3), cy + Math.sin(a) * (r + 3));
  T(c, n1.toFixed(1), cx + r + 4, cy + 18, 15, col, 'right');
  if (e.reverse) { c.fillStyle = BLACK; c.fillRect(cx - 16, cy - 28, 32, 15); c.strokeStyle = GREEN; c.strokeRect(cx - 16, cy - 28, 32, 15); T(c, 'REV', cx, cy - 20, 12, GREEN, 'center'); }
  const flag = e.fire ? 'FIRE' : e.failed ? 'FAIL' : e.starting ? 'START' : '';
  if (flag) T(c, flag, cx - 4, cy + r - 4, 13, e.fire ? RED : e.failed ? AMBER : WHITE, 'center', true);
}
function egtGauge(c, cx, cy, r, e) {
  c.lineWidth = 2; c.strokeStyle = WHITE; c.beginPath(); c.arc(cx, cy, r, egtAng(0), egtAng(915)); c.stroke();
  c.lineWidth = 4; c.strokeStyle = AMBER; c.beginPath(); c.arc(cx, cy, r, egtAng(915), egtAng(950)); c.stroke();
  c.strokeStyle = RED; c.beginPath(); c.arc(cx, cy, r, egtAng(950), egtAng(1000)); c.stroke();
  if (!e) { T(c, 'XX', cx, cy, 14, AMBER, 'center'); return; }
  const v = N(e.egt), col = v > 950 ? RED : v > 915 ? AMBER : GREEN, a = egtAng(v);
  c.strokeStyle = col; c.lineWidth = 2.5;
  line(c, cx + Math.cos(a) * r * 0.62, cy + Math.sin(a) * r * 0.62, cx + Math.cos(a) * (r + 2), cy + Math.sin(a) * (r + 2));
  T(c, Math.round(v), cx, cy, 14, col, 'center');
}

function ewdA320(c, d, t) {
  const eng = d.engines || NOLIST, e1 = eng[0], e2 = eng[1];
  n1Gauge(c, 72, 60, 42, e1); n1Gauge(c, 192, 60, 42, e2);
  T(c, 'N1', 132, 48, 12, WHITE, 'center'); T(c, '%', 132, 62, 11, CYAN, 'center');
  egtGauge(c, 72, 152, 28, e1); egtGauge(c, 192, 152, 28, e2);
  T(c, 'EGT', 132, 138, 12, WHITE, 'center'); T(c, '°C', 132, 152, 11, CYAN, 'center');
  T(c, 'N2', 132, 182, 12, WHITE, 'center'); T(c, '%', 132, 194, 9, CYAN, 'center');
  T(c, 'FF', 132, 210, 12, WHITE, 'center'); T(c, 'KG/H', 132, 222, 9, CYAN, 'center');
  for (let i = 0; i < 2; i++) {
    const e = eng[i], x = i ? 192 : 72;
    if (!e) { T(c, 'XX', x, 186, 15, AMBER, 'center'); T(c, 'XX', x, 214, 15, AMBER, 'center'); continue; }
    if (e.starting) { c.fillStyle = '#4a5058'; c.fillRect(x - 26, 176, 52, 20); }
    T(c, N(e.n2).toFixed(1), x, 186, 15, e.failed ? AMBER : GREEN, 'center');
    T(c, Math.round(N(e.ff) * 360) * 10, x, 214, 15, GREEN, 'center');       // kg/s -> kg/h, to the nearest 10
  }
  // right column: fuel, flaps, gear, trim, thrust lever, spoilers, brakes
  const X = 262, XR = 374;
  c.strokeStyle = '#4a5058'; c.lineWidth = 1; line(c, 252, 6, 252, 228);
  const fuel = d.fuel;
  T(c, 'FOB', X, 14, 12, WHITE);
  T(c, fuel && has(fuel.kg) ? Math.round(fuel.kg / 10) * 10 : '----', XR - 22, 32, 17, GREEN, 'right'); T(c, 'KG', XR, 33, 11, CYAN, 'right');
  const fl = d.flaps;
  T(c, 'FLAPS', X, 56, 12, WHITE);
  c.strokeStyle = WHITE; c.lineWidth = 1.5; line(c, X + 4, 78, XR - 4, 78);
  if (fl) {
    const cnt = Math.max(2, N(fl.count, 5)), span = XR - X - 8, pos = clamp(N(fl.pos), 0, 1);
    const moving = has(fl.index) && Math.abs(pos - fl.index / (cnt - 1)) > 0.02;
    for (let i = 0; i < cnt; i++) line(c, X + 4 + span * i / (cnt - 1), 74, X + 4 + span * i / (cnt - 1), 78);
    T(c, str(fl.label, ''), XR, 56, 16, moving ? CYAN : GREEN, 'right');
    if (moving) { c.fillStyle = CYAN; c.fillRect(X + 2 + span * fl.index / (cnt - 1), 68, 4, 6); }
    c.fillStyle = GREEN; tri(c, X + 4 + span * pos, 80, X - 1 + span * pos, 89, X + 9 + span * pos, 89); c.fill();
  }
  // landing gear. With brake temperatures or a gravity extension the row has a second line and moves up a little
  const g = d.gear, bt = d.brakeT, two = !!(bt && has(bt[0]) && has(bt[1])) || !!(g && g.gravity), gy = two ? 102 : 108;
  T(c, 'L/G', X, gy, 12, WHITE);
  if (g && g.retractable !== false && has(g.pos) && g.pos > 0.01) {
    c.fillStyle = GREEN; c.strokeStyle = RED; c.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const x = 312 + i * 24, down = g.locked ? g.locked[i] : g.pos >= 0.99;   // left, nose, right
      tri(c, x - 8, gy - 7, x + 8, gy - 7, x, gy + 7);
      if (down) c.fill(); else c.stroke();
    }
    if (g.gravity) { c.strokeStyle = AMBER; c.lineWidth = 2.5; for (let i = 0; i < 3; i++) line(c, 324 + i * 24, gy - 7, 324 + i * 24, gy + 5); }      // the doors stay open after a gravity extension
  }
  if (g && g.gravity) T(c, 'GRVTY', X, 118, 10, AMBER);
  if (two && bt && has(bt[0]) && has(bt[1])) {
    for (let i = 0; i < 2; i++) T(c, Math.round(bt[i] / 5) * 5, 312 + i * 48, 118, 11, bt[i] > 300 ? AMBER : GREEN, 'center');
    T(c, '°C', 336, 118, 10, CYAN, 'center');
  }
  const ty = two ? 138 : 134;
  T(c, 'TRIM', X, ty, 11, WHITE); trimScale(c, X + 40, ty, XR - X - 42, d.trim, -0.15, 0.25);
  const thr = N(d.throttle);
  sysBar(c, X, 162, XR - X, 'THR', thr, CYAN, Math.round(thr * 100) + '%', CYAN);
  const spl = N(d.spoilers);
  sysBar(c, X, 186, XR - X, 'SPLR', spl, spl > 0.02 ? GREEN : GREY, d.spoilersArmed ? 'ARM' : spl > 0.02 ? Math.round(spl * 100) + '%' : '', d.spoilersArmed ? CYAN : GREEN);
  sysBar(c, X, 210, XR - X, 'BRK', d.brakes, GREEN, d.parkBrake ? 'PARK' : '', AMBER);

  // warnings and memos
  c.strokeStyle = '#7a8088'; c.lineWidth = 1; line(c, 6, 232, 374, 232); line(c, 6, 370, 374, 370);
  const cab = d.cabin && has(d.cabin.altFt) ? d.cabin : null;
  warnList(c, d.warnings, 8, 246, 17.5, 13, cab ? 6 : 7, 30);
  if (cab) {      // the line of the CRUISE page: cabin altitude, its rate, pressure difference
    line(c, 6, 346, 374, 346);
    T(c, 'CAB ALT', 8, 358, 11, WHITE); T(c, Math.round(cab.altFt / 50) * 50, 112, 358, 14, cab.altFt >= 9550 ? RED : GREEN, 'right'); T(c, 'FT', 116, 358, 10, CYAN);
    T(c, 'V/S', 146, 358, 11, WHITE); T(c, has(cab.vsFpm) ? Math.round(cab.vsFpm / 50) ? signed(Math.round(cab.vsFpm / 50) * 50) : '0' : '----', 220, 358, 14, GREEN, 'right'); T(c, 'FT/MN', 224, 358, 10, CYAN);
    T(c, 'ΔP', 276, 358, 11, WHITE); T(c, has(cab.dpPsi) ? cab.dpPsi.toFixed(1) : '-.-', 344, 358, 14, cab.dpPsi >= 8.5 || cab.dpPsi <= -0.4 ? AMBER : GREEN, 'right'); T(c, 'PSI', XR, 358, 10, CYAN, 'right');
  }
  let y = 246;
  if (d.parkBrake) { T(c, 'PARK BRK', XR, y, 12, GREEN, 'right'); y += 17.5; }
  if (d.spoilersArmed) { T(c, 'GND SPLRS ARMED', XR, y, 12, GREEN, 'right'); y += 17.5; }
  if (spl > 0.05) { T(c, 'SPEED BRK', XR, y, 12, thr > 0.6 && Math.floor(t * 4) % 2 ? AMBER : GREEN, 'right'); y += 17.5; }
  // status line
  T(c, 'SAT', 8, 386, 10, WHITE); T(c, has(d.oat) ? signed(d.oat) + '°C' : '--°C', 32, 386, 12, GREEN);
  T(c, str(d.clock, '--:--:--'), 132, 386, 12, GREEN, 'center');
  T(c, 'COM', 186, 386, 10, WHITE); T(c, str(d.com, '---.--'), 210, 386, 12, GREEN);
  T(c, 'XPDR', 290, 386, 10, WHITE); T(c, str(d.xpdr, '----'), XR, 386, 12, GREEN, 'right');
}

/** G1000 style bar gauge: label, value, bar with a green band, red zones and a pointer. */
function g1Bar(c, x, y, w, label, val, text, lo, hi, g0, g1, redLo, redHi) {
  const k = w / (hi - lo), by = y + 15;
  const bad = has(val) && ((redLo !== null && val < redLo) || (redHi !== null && val > redHi));
  T(c, label, x, y, 11, WHITE); T(c, text, x + w, y, 14, bad ? RED : WHITE, 'right');
  c.fillStyle = '#59606a'; c.fillRect(x, by, w, 4);
  if (g0 !== null) { c.fillStyle = '#16c83c'; c.fillRect(x + (g0 - lo) * k, by - 1, (g1 - g0) * k, 6); }
  c.fillStyle = RED;
  if (redLo !== null) c.fillRect(x, by - 1, (redLo - lo) * k, 6);
  if (redHi !== null) c.fillRect(x + (redHi - lo) * k - 1.5, by - 4, 3, 12);
  if (has(val)) {
    const px = x + (clamp(val, lo, hi) - lo) * k;
    c.fillStyle = bad ? RED : WHITE; c.strokeStyle = BLACK; c.lineWidth = 1; tri(c, px, by + 2, px - 5, by - 7, px + 5, by - 7); c.fill(); c.stroke();
  }
}
const rpmAng = (v) => (150 + clamp(v, 0, 3000) * 0.08) * D2R;

function engG1000(c, d, t) {
  const e = (d.engines || NOLIST)[0];
  // RPM arc gauge
  const cx = 100, cy = 84, r = 60;
  c.strokeStyle = WHITE; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, r, rpmAng(0), rpmAng(3000)); c.stroke();
  c.strokeStyle = '#16c83c'; c.lineWidth = 6; c.beginPath(); c.arc(cx, cy, r - 4, rpmAng(2100), rpmAng(2700)); c.stroke();
  c.strokeStyle = WHITE; c.lineWidth = 1.5;
  for (let v = 0; v <= 3000; v += 500) {
    const a = rpmAng(v), ca = Math.cos(a), sa = Math.sin(a);
    line(c, cx + ca * (r - 8), cy + sa * (r - 8), cx + ca * r, cy + sa * r);
    if (v % 1000 === 0) T(c, v / 100, cx + ca * (r - 18), cy + sa * (r - 18), 10, WHITE, 'center');
  }
  { const a = rpmAng(2700), ca = Math.cos(a), sa = Math.sin(a); c.strokeStyle = RED; c.lineWidth = 3; line(c, cx + ca * (r - 11), cy + sa * (r - 11), cx + ca * (r + 4), cy + sa * (r + 4)); }
  const rpm = e ? N(e.rpm) : 0;
  if (e) {
    const a = rpmAng(rpm);
    c.strokeStyle = WHITE; c.lineWidth = 3; line(c, cx, cy, cx + Math.cos(a) * (r - 10), cy + Math.sin(a) * (r - 10));
    c.fillStyle = WHITE; c.beginPath(); c.arc(cx, cy, 4, 0, TAU); c.fill();
  }
  T(c, 'RPM', cx, cy + 27, 11, WHITE, 'center');
  T(c, e ? Math.round(rpm / 10) * 10 : '----', cx, cy + 46, 20, rpm > 2700 ? RED : WHITE, 'center', true);
  if (e && (e.fire || e.failed || e.starting)) T(c, e.fire ? 'FIRE' : e.failed ? 'FAIL' : 'START', cx, cy + 65, 13, e.fire ? RED : e.failed ? AMBER : WHITE, 'center', true);
  const thr = N(d.throttle);
  sysBar(c, 8, 170, 182, 'THR', thr, WHITE, Math.round(thr * 100) + '%');

  const el = d.elec;
  if (el) {
    const low = N(el.volts, 28) < 24.5;
    T(c, 'BUS VOLTS', 8, 187, 11, WHITE); T(c, has(el.volts) ? el.volts.toFixed(1) : '--.-', 190, 187, 14, low ? RED : WHITE, 'right');
    T(c, 'BATT AMPS', 8, 203, 11, WHITE); T(c, has(el.amps) ? signed(el.amps) : '--', 190, 203, 14, N(el.amps) < -1.5 ? AMBER : WHITE, 'right');
  }

  // bar gauges
  const X = 204, BW = 168;
  const gph = e && has(e.ff) ? e.ff * 3600 / AVGAS_KG_PER_GAL : null;
  g1Bar(c, X, 12, BW, 'FFLOW GPH', gph, gph === null ? '--.-' : gph.toFixed(1), 0, 20, 0, 12, null, null);
  g1Bar(c, X, 50, BW, 'OIL PRES', e ? e.oilP : null, e && has(e.oilP) ? Math.round(e.oilP) : '--', 0, 120, 50, 90, 20, 115);
  g1Bar(c, X, 88, BW, 'OIL TEMP °C', e ? e.oilT : null, e && has(e.oilT) ? Math.round(e.oilT) : '--', 0, 130, 38, 118, null, 118);
  g1Bar(c, X, 126, BW, 'EGT °C', e ? e.egt : null, e && has(e.egt) ? Math.round(e.egt) : '---', 300, 900, null, null, null, null);
  // fuel, left and right tank, and the position of the selector (one total without the tanks: half each)
  const fuel = d.fuel, tanks = fuel && fuel.tanks && has(fuel.tanks[0]) && has(fuel.tanks[1]) ? fuel.tanks : null;
  const cap = fuel && has(fuel.capKg) && fuel.capKg > 0 ? fuel.capKg / AVGAS_KG_PER_GAL / 2 : 26.5;
  T(c, 'FUEL QTY GAL', X, 164, 11, WHITE);
  if (fuel && fuel.shutoff) T(c, 'SHUTOFF', X + BW, 164, 11, RED, 'right', true);
  else if (fuel && FUEL_SEL[fuel.sel]) T(c, 'SEL ' + FUEL_SEL[fuel.sel], X + BW, 164, 11, WHITE, 'right');
  for (let i = 0; i < 2; i++) {
    const y = 181 + i * 16, gal = tanks ? tanks[i] / AVGAS_KG_PER_GAL : fuel && has(fuel.kg) ? fuel.kg / AVGAS_KG_PER_GAL / 2 : null;
    T(c, i ? 'R' : 'L', X, y, 11, WHITE);
    c.strokeStyle = GREY; c.lineWidth = 1; c.strokeRect(X + 14, y - 4, 112, 8);
    if (gal !== null) { c.fillStyle = gal < 1.5 ? RED : gal < 5 ? AMBER : '#16c83c'; c.fillRect(X + 14, y - 4, 112 * clamp(gal / cap, 0, 1), 8); }
    T(c, gal === null ? '--.-' : gal.toFixed(1), X + BW, y, 13, gal !== null && gal < 5 ? AMBER : WHITE, 'right');
  }

  // systems row: flaps, trim, brakes
  c.strokeStyle = '#555c66'; c.lineWidth = 1; line(c, 6, 212, 374, 212); line(c, 6, 296, 374, 296);
  const fl = d.flaps;
  T(c, 'FLAPS', 8, 226, 11, WHITE);
  c.strokeStyle = GREY; c.lineWidth = 5; line(c, 14, 252, 66, 252);
  if (fl) {
    const cnt = Math.max(2, N(fl.count, 4)), pos = clamp(N(fl.pos), 0, 1);
    const moving = has(fl.index) && Math.abs(pos - fl.index / (cnt - 1)) > 0.02;
    T(c, str(fl.label, ''), 122, 226, 15, moving ? CYAN : WHITE, 'right', true);
    c.strokeStyle = GREY; c.lineWidth = 1.2;
    for (let i = 0; i < cnt; i++) { const a = i / (cnt - 1) * 35 * D2R; line(c, 68 + Math.cos(a) * 40, 252 + Math.sin(a) * 40, 68 + Math.cos(a) * 46, 252 + Math.sin(a) * 46); }
    const a = pos * 35 * D2R;
    c.strokeStyle = WHITE; c.lineWidth = 5; line(c, 68, 252, 68 + Math.cos(a) * 36, 252 + Math.sin(a) * 36);
  }
  T(c, 'ELEV TRIM', 138, 226, 11, WHITE); trimScale(c, 142, 256, 100, d.trim, -0.1, 0.1);
  T(c, 'BRAKES', 264, 226, 11, WHITE);
  c.strokeStyle = GREY; c.lineWidth = 1; c.strokeRect(264, 240, 108, 8);
  c.fillStyle = WHITE; c.fillRect(264, 240, 108 * clamp(N(d.brakes), 0, 1), 8);
  c.strokeStyle = d.parkBrake ? AMBER : '#4a5058'; c.lineWidth = 1.5; c.strokeRect(264, 260, 108, 22);
  T(c, 'PARK BRAKE', 318, 271, 12, d.parkBrake ? AMBER : '#4a5058', 'center', !!d.parkBrake);

  warnList(c, d.warnings, 8, 308, 13.5, 12, 7, 48);
}

// ================================================================== panel
const SCREEN_W = [500, 440, 380], SCREEN_H = 400, STRIP = 0.2;

export function createPanel(canvas) {
  const ctx = canvas.getContext('2d'), cx0 = ctx;
  const bezel = document.createElement('canvas');
  const scr = [{ x: 0, y: 0, w: 0, h: 0, k: 1 }, { x: 0, y: 0, w: 0, h: 0, k: 1 }, { x: 0, y: 0, w: 0, h: 0, k: 1 }];
  const lamp = { x: 0, w: 0, h: 0, y1: 0, y2: 0 };
  const logged = [false, false, false];
  let cw = 0, ch = 0, dpr = 0;
  // Reading mode: one display again, large, over the view. A click on a display (or the key in main.js) opens it. A click on the large one closes it.
  const big = document.createElement('canvas'), bx = big.getContext('2d'); big.id = 'panelZoom'; canvas.after(big);
  let zoomed = -1;
  function zoom(i = (zoomed + 2) % 4 - 1) { zoomed = i === zoomed ? -1 : i; big.classList.toggle('on', zoomed >= 0); return zoomed; }
  canvas.addEventListener('click', (e) => { const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; zoom(scr.findIndex((s) => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h)); });
  big.addEventListener('click', () => zoom(-1));

  function lampDraw(c, y, col, dark, lit, l1, l2) {
    rrect(c, lamp.x, y, lamp.w, lamp.h, 3);
    c.fillStyle = lit ? col : dark; c.fill();
    c.strokeStyle = lit ? '#fff' : '#3a3e45'; c.lineWidth = 1; c.stroke();
    const px = clamp(lamp.w * 0.2, 6, 13), tc = lit ? '#fff' : col;
    c.globalAlpha = lit ? 1 : 0.45;
    T(c, l1, lamp.x + lamp.w / 2, y + lamp.h / 2 - px * 0.6, px, tc, 'center', true);
    T(c, l2, lamp.x + lamp.w / 2, y + lamp.h / 2 + px * 0.6, px, tc, 'center', true);
    c.globalAlpha = 1;
  }

  function setSize(w, h, r) {
    cw = w; ch = h; dpr = r;
    const bw = Math.max(1, Math.round(w * r)), bh = Math.max(1, Math.round(h * r));
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    // three screens + a lamp strip, as tall as the canvas allows, centred
    const pad = Math.max(5, Math.round(h * 0.03)), gap = Math.max(10, Math.round(h * 0.035));
    const units = (SCREEN_W[0] + SCREEN_W[1] + SCREEN_W[2]) / SCREEN_H + STRIP;
    let sh = h - 2 * pad;
    if (sh * units + 3 * gap > w - 2 * pad) sh = (w - 2 * pad - 3 * gap) / units;
    sh = Math.max(sh, 20);
    const k = sh / SCREEN_H;
    let x = (w - (sh * units + 3 * gap)) / 2;
    const y = (h - sh) / 2;
    lamp.x = x; lamp.w = sh * STRIP - 2; lamp.h = sh * 0.19; lamp.y1 = y + sh * 0.27; lamp.y2 = y + sh * 0.54;
    x += sh * STRIP + gap;
    for (let i = 0; i < 3; i++) {
      const s = scr[i];
      s.x = Math.round(x); s.y = Math.round(y); s.w = SCREEN_W[i] * k; s.h = sh; s.k = k;
      x += s.w + gap;
    }
    // static layer: bezel, screen wells, unlit lamps
    bezel.width = bw; bezel.height = bh;
    const b = bezel.getContext('2d');
    b.setTransform(r, 0, 0, r, 0, 0);
    const g = b.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#24272c'); g.addColorStop(1, '#0f1114');
    b.fillStyle = g; b.fillRect(0, 0, w, h);
    for (let i = 0; i < 3; i++) {
      const s = scr[i];
      rrect(b, s.x - 4, s.y - 4, s.w + 8, s.h + 8, 5);
      b.fillStyle = '#060708'; b.fill(); b.strokeStyle = '#3d4148'; b.lineWidth = 1; b.stroke();
      b.fillStyle = BLACK; b.fillRect(s.x, s.y, s.w, s.h);
    }
    lampDraw(b, lamp.y1, RED, '#2a0c0c', false, 'MASTER', 'WARN');
    lampDraw(b, lamp.y2, AMBER, '#2a1c06', false, 'MASTER', 'CAUT');
  }

  function check() {
    let w = canvas.clientWidth, h = canvas.clientHeight, r = 1;
    if (w > 0 && h > 0) r = Math.min(window.devicePixelRatio || 1, 3);
    else { w = cw || canvas.width || 300; h = ch || canvas.height || 150; r = dpr || 1; }   // not laid out: keep the backing store
    if (w !== cw || h !== ch || r !== dpr) setSize(w, h, r);
  }

  function screen(i, fn, d, t, ctx = cx0, s = scr[i]) {
    ctx.save();
    ctx.beginPath(); ctx.rect(s.x, s.y, s.w, s.h); ctx.clip();
    ctx.translate(s.x, s.y); ctx.scale(s.k, s.k);
    try {
      fn(ctx, d, t);
    } catch (err) {
      // Never break the game loop for a display. Report once, unwind the canvas state.
      if (!logged[i]) { logged[i] = true; console.error('instruments: screen ' + i + ' failed', err); }
      for (let n = 0; n < 32; n++) ctx.restore();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return;
    }
    ctx.restore();
  }

  function draw(d) {
    d = d || NONE;
    check();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(bezel, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (d.powered === false) return;                 // cold and dark: bezel only
    const t = has(d.time) ? d.time : performance.now() / 1000;
    const flash = Math.floor(t * 4) % 2 === 0;       // 2 Hz
    if (d.masterWarn && flash) lampDraw(ctx, lamp.y1, RED, '#2a0c0c', true, 'MASTER', 'WARN');
    if (d.masterCaut && flash) lampDraw(ctx, lamp.y2, AMBER, '#2a1c06', true, 'MASTER', 'CAUT');
    const a320 = d.type === 'a320';
    screen(0, a320 ? pfdA320 : pfdG1000, d, t);
    screen(1, a320 ? ndA320 : mapG1000, d, t);
    screen(2, a320 ? ewdA320 : engG1000, d, t);
    if (zoomed >= 0) {   // 12 units of text are 12 pixels or more here
      const h = Math.max(300, Math.min(window.innerHeight - 48, (window.innerWidth - 48) * SCREEN_H / SCREEN_W[zoomed], 720)), k = h / SCREEN_H, w = SCREEN_W[zoomed] * k;
      const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
      if (big.width !== bw || big.height !== bh) { big.width = bw; big.height = bh; big.style.width = w + 'px'; big.style.height = h + 'px'; }
      bx.setTransform(dpr, 0, 0, dpr, 0, 0); bx.globalAlpha = 1; bx.fillStyle = BLACK; bx.fillRect(0, 0, w, h);
      screen(zoomed, [a320 ? pfdA320 : pfdG1000, a320 ? ndA320 : mapG1000, a320 ? ewdA320 : engG1000][zoomed], d, t, bx, { x: 0, y: 0, w, h, k });
    }
  }

  function resize() { cw = 0; ch = 0; dpr = 0; check(); }

  check();
  return { draw, resize, zoom };
}
