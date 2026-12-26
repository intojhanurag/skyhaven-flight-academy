// Data for dev/test-instruments.html and dev/check/instruments.mjs: the plain object that panelData() of main.js gives to the panel.
// The route points, distances, courses and the top of descent come from the real modules, not from numbers typed here.
import { RouteFlight, activate } from '../src/route-flight.js';
import { SITES } from '../src/airports.js';
import { AIRPORT } from '../src/airport.js';
import { frame } from '../src/terrain.js';
import { KT, NM } from '../src/aircraft-data.js';
import { toLocal, hdgToLocal, pickFrame, wrap360 } from '../src/nav.js';

const speeds = (A) => (A
  ? { vs0: 104, vs1: 143, vfe: 230, vno: 350, vne: 350, vr: 138, v1: 132, v2: 142, vapp: 135, vls: 128, vmax: 350, greenDot: 205 }
  : { vs0: 40, vs1: 48, vfe: 85, vno: 129, vne: 163, vr: 55, v1: null, v2: null, vapp: 65, vls: null, vmax: 163, greenDot: null });

function engineOf(A, o) {
  return Object.assign(A
    ? { n1: 22, n2: 60, egt: 420, ff: 0.1, oilP: 48, oilT: 85, rpm: 0, running: true, failed: false, fire: false, starting: false, reverse: false }
    : { n1: 0, n2: 0, egt: 610, ff: 0.0025, oilP: 62, oilT: 82, rpm: 900, running: true, failed: false, fire: false, starting: false, reverse: false }, o);
}

/** The old cases: one aircraft at Skyhaven, invented numbers. */
function basic(type, kase, t) {
  const A = type === 'a320', engine = (o) => engineOf(A, o);
  const w = Math.sin(t * 0.5);          // slow wobble so the tapes move
  const d = {
    type, powered: true, time: t, clock: '14:32:' + String(Math.floor(t) % 60).padStart(2, '0'), xpdr: '7000', com: '118.10',
    ias: 0, iasTrend: 0, iasFailed: false, tas: 0, gs: 0, mach: 0, alt: 13, ra: 0, vs: 0, hdg: 0, trk: 0, pitch: 0, roll: 0, slip: 0,
    alpha: 0, nz: 1, turnRate: 0, speeds: speeds(A), stall: false, qnh: 1013,
    ap: { on: false, athr: false, lat: 'HDG', vert: 'ALT', spdSel: A ? 210 : 90, hdgSel: 90, altSel: 3000, vsSel: 0, apprArmed: false, locCaptured: false, gsCaptured: false },
    fd: null, ils: null, marker: null,
    engines: A ? [engine({}), engine({})] : [engine({})],
    fuel: A ? { kg: 5400, capKg: 19000 } : { kg: 110, capKg: 144 },
    flaps: { index: 0, count: A ? 5 : 4, label: A ? '0' : 'UP', pos: 0 },
    gear: { pos: 1, retractable: A },
    spoilers: 0, spoilersArmed: false, trim: 0.05, throttle: 0, brakes: 0, parkBrake: false,
    wind: { dir: 270, kt: 12 }, oat: 15, warnings: [], masterWarn: false, masterCaut: false,
    map: { x: A ? 100 : -700, z: 300, hdg: 0, rangeNm: 0.5, route: [], traffic: [], ilsEnd: '09' },
    messages: [],
  };
  const eng = (o) => d.engines.forEach((e) => Object.assign(e, o));

  if (kase === 'cold') { d.powered = false; d.parkBrake = true; d.masterWarn = true; }
  else if (kase === 'parked') {
    d.parkBrake = true; d.brakes = 1;
    d.warnings = [{ level: 'memo', text: 'PARK BRK ON' }, { level: 'memo', text: A ? 'APU AVAIL' : 'DOORS CLOSED' }];
    d.ils = { tuned: true, id: 'ISKE', freq: '110.30', crs: 90, loc: 3, gs: 3, dmeNm: 0.5 };
  } else if (kase === 'taxi') {
    d.ias = 0; d.gs = 12; d.hdg = 270 + w * 4; d.trk = 270; d.throttle = 0.12;
    d.map = { x: -200 - t * 6, z: 190, hdg: d.hdg, rangeNm: 0.5, route: [], traffic: [{ x: -900, z: 190, altFt: 13, name: 'VT-ABC' }], ilsEnd: '09' };
    d.messages = ['TAXI TO HOLDING POINT A1 RWY 09'];
  } else if (kase === 'takeoff') {
    d.ias = (A ? 96 : 42) + w * 4; d.iasTrend = A ? 22 : 9; d.tas = d.ias + 1; d.gs = d.ias - 8; d.hdg = 89.5; d.trk = 90; d.pitch = 0.5;
    d.throttle = 1; eng(A ? { n1: 88.4, n2: 96.2, egt: 780, ff: 1.2 } : { rpm: 2480, ff: 0.0105, egt: 760 });
    d.flaps = { index: 1, count: A ? 5 : 4, label: A ? '1' : '10', pos: A ? 0.25 : 0.33 };
    d.spoilersArmed = A; d.fd = { pitch: A ? 12 : 8, roll: 0 };
    d.ap.lat = A ? 'RWY' : 'HDG'; d.ap.vert = A ? 'SRS' : 'PIT'; d.ap.spdSel = A ? 152 : 74;
    d.map = { x: -900 + t * 20, z: 0, hdg: 89.5, rangeNm: 1.5, route: [[1500, 0], [9000, 0], [9000, 6000]], traffic: [], ilsEnd: '09' };
  } else if (kase === 'climb') {
    d.ias = (A ? 212 : 76) + w * 2; d.iasTrend = 4; d.tas = d.ias * 1.05; d.gs = d.ias + 6; d.mach = A ? 0.34 : 0.12;
    d.alt = 2480 + t * 20; d.ra = 2467 + t * 20; d.vs = A ? 2400 : 720; d.hdg = (87.5 + t * 3) % 360; d.trk = d.hdg + 3;
    d.pitch = 10; d.roll = 25; d.slip = 0.2; d.turnRate = 3;
    d.throttle = A ? 0.86 : 1; eng(A ? { n1: 84.2, n2: 92, egt: 640, ff: 1.1 } : { rpm: 2400, ff: 0.0098, egt: 740 });
    d.gear = { pos: A ? 0.4 : 1, retractable: A };
    d.flaps = { index: 0, count: A ? 5 : 4, label: A ? '0' : 'UP', pos: 0.12 };
    d.ap = { on: true, athr: A, lat: 'HDG', vert: A ? 'OP CLB' : 'VS', spdSel: A ? 220 : 80, hdgSel: 180, altSel: 5000, vsSel: 700, apprArmed: false, locCaptured: false, gsCaptured: false };
    d.fd = { pitch: 11, roll: 22 };
    d.map = { x: 4000, z: 800 + t * 30, hdg: d.hdg, rangeNm: 5, route: [[1500, 0], [9000, 0], [9000, 6000], [-12000, 6000]],
      traffic: [{ x: 7000, z: -2500, altFt: 3200, name: 'AIC301' }, { x: 1500, z: 6000, altFt: 1300, name: 'VT-ABC' }], ilsEnd: '09' };
    d.warnings = [{ level: 'memo', text: 'LDG LT ON' }];
  } else if (kase === 'approach') {
    d.ias = (A ? 138 : 67) + w * 2; d.iasTrend = -3; d.tas = d.ias + 3; d.gs = d.ias - 9; d.mach = 0.2;
    d.alt = 1840 - t * 10; d.ra = d.alt - 13; d.vs = A ? -720 : -380; d.hdg = 92 + w; d.trk = 90; d.pitch = A ? 2.5 : -1.5; d.roll = -4 + w * 2; d.slip = -0.15;
    d.throttle = 0.38; eng(A ? { n1: 54.8, n2: 81.3, egt: 520, ff: 0.34 } : { rpm: 1750, ff: 0.0052, egt: 660 });
    d.flaps = { index: A ? 4 : 3, count: A ? 5 : 4, label: 'FULL', pos: 1 }; d.spoilersArmed = A;
    d.ap = { on: true, athr: A, lat: 'LOC', vert: 'GS', spdSel: A ? 135 : 65, hdgSel: 90, altSel: 3000, vsSel: -700, apprArmed: true, locCaptured: true, gsCaptured: kase === 'approach' && t > 1 };
    d.fd = { pitch: d.pitch + 1, roll: 2 };
    d.ils = { tuned: true, id: 'ISKE', freq: '110.30', crs: 90, loc: -0.4 + w * 0.3, gs: 0.7, dmeNm: 6.2 - t * 0.02 };
    d.marker = 'OM';
    d.map = { x: -11500 + t * 60, z: 90, hdg: d.hdg, rangeNm: 10, route: [[-20000, 4000], [-16000, 0], [-1500, 0]],
      traffic: [{ x: -4000, z: -2500, altFt: 2500, name: 'AIC301' }, { x: -15000, z: 500, altFt: 600, name: 'VT-ABC' }], ilsEnd: '09' };
    d.messages = ['CLEARED ILS APPROACH RWY 09', 'CONTACT TOWER 118.10'];
  } else if (kase === 'steep') {
    d.ias = (A ? 118 : 44) + w; d.iasTrend = -12; d.tas = d.ias; d.gs = d.ias; d.alt = 3120 - t * 40; d.ra = 3100; d.vs = -1900;
    d.hdg = (200 + t * 12) % 360; d.trk = d.hdg; d.pitch = -6; d.roll = 60; d.slip = 0.8; d.turnRate = 9; d.stall = true;
    d.throttle = 0.2; eng(A ? { n1: 38, n2: 70, egt: 480, ff: 0.2 } : { rpm: 1400, ff: 0.004, egt: 640 });
    d.gear = { pos: 0, retractable: A };
    d.warnings = [{ level: 'warning', text: 'STALL' }, { level: 'caution', text: 'BANK ANGLE' }];
    d.masterWarn = true;
    d.map = { x: -3000, z: -4000, hdg: d.hdg, rangeNm: 5, route: [], traffic: [], ilsEnd: '09' };
  } else if (kase === 'fire') {
    d.ias = (A ? 250 : 105) + w; d.tas = d.ias * 1.1; d.gs = d.ias * 1.1 + 5; d.mach = A ? 0.62 : 0.16; d.alt = 12480 + w * 30; d.ra = 12400; d.vs = w * 300;
    d.hdg = 268; d.trk = 266; d.pitch = 2.5; d.roll = -12; d.slip = A ? 0.4 : 0; d.turnRate = -1.5;
    d.throttle = 0.6; d.spoilers = A ? 0.5 : 0; d.gear = { pos: 0, retractable: A };
    d.engines = A
      ? [engine({ n1: 0.0, n2: 12, egt: 960, ff: 0, fire: true, failed: true, running: false }), engine({ n1: 101.5, n2: 99, egt: 930, ff: 1.25 })]
      : [engine({ rpm: 2760, ff: 0.011, egt: 880, oilP: 14, oilT: 124, fire: true })];
    d.fuel = A ? { kg: 2380, capKg: 19000 } : { kg: 22, capKg: 144 };
    d.warnings = [
      { level: 'caution', text: A ? 'HYD G ENG 1 PUMP LO PR' : 'LOW VOLTS' }, { level: 'warning', text: A ? 'ENG 1 FIRE' : 'ENGINE FIRE' },
      { level: 'warning', text: A ? '-THR LEVER 1.......IDLE' : 'OIL PRESSURE' }, { level: 'caution', text: A ? 'ENG 1 FAIL' : 'LOW FUEL L' },
      { level: 'caution', text: 'FUEL LO LVL' }, { level: 'memo', text: 'LAND ASAP' }, { level: 'memo', text: 'SEAT BELTS' },
      { level: 'memo', text: 'NO SMOKING' }, { level: 'memo', text: 'EXTRA LINE' },
    ];
    d.masterWarn = true; d.masterCaut = true;
    d.ap = { on: false, athr: false, lat: 'HDG', vert: 'ALT', spdSel: A ? 250 : 110, hdgSel: 300, altSel: 12500, vsSel: 0 };
    d.map = { x: 30000, z: -9000, hdg: 268, rangeNm: 40, route: [[30000, -9000], [5000, -9000], [-20000, 0], [-1500, 0]], traffic: [{ x: 20000, z: -20000, altFt: 14500, name: 'IGO22' }], ilsEnd: '09' };
  } else if (kase === 'iasfail') {
    d.iasFailed = true; d.ias = 0; d.alt = -180 + w * 60; d.ra = 2600; d.vs = 7000 * w; d.hdg = 359 + w * 3; d.trk = 2; d.pitch = 32 * w; d.roll = 5;
    d.throttle = 0.7; eng(A ? { n1: 70, n2: 88, egt: 600, ff: 0.7, reverse: true } : { rpm: 2300, ff: 0.008 });
    d.gear = { pos: 0, retractable: A };
    d.ils = { tuned: true, id: 'ISKW', freq: '111.70', crs: 270, loc: -4, gs: null, dmeNm: 14.4 };
    d.ap.hdgSel = 200; d.ap.altSel = 200; d.ap.on = true; d.ap.apprArmed = true; d.ap.vert = 'VS'; d.ap.vsSel = -500; d.marker = 'MM';
    d.warnings = [{ level: 'caution', text: A ? 'NAV ADR 1 FAULT' : 'AIRSPEED FAIL' }]; d.masterCaut = true;
    d.map = { x: 9000, z: 1200, hdg: d.hdg, rangeNm: 2.5, route: null, traffic: null, ilsEnd: '27' };
  }
  return kase === 'empty' ? {} : d;
}

// ---------------------------------------------------------------------------- flights from A to B
/** route, leg (index of the point we fly to), left: nautical miles before that point, off: metres right of the leg. The rest is d. */
export const MOMENTS = {
  dep: { type: 'a320', route: 'VSKH-VSVH', leg: 1, left: 3.4, ias: 235, alt: 3400, vs: 2300, pitch: 9, drift: 0, range: 10, qnh: 1016, vert: 'CLB', altSel: 7000, thr: 0.85 },
  ridgo: { type: 'a320', route: 'VSKH-VSVH', leg: 2, left: 6.1, off: 420, ias: 250, alt: 7600, vs: 1900, pitch: 6, drift: -2, range: 20, qnh: 1016, vert: 'CLB', altSel: 11000, thr: 0.85 },
  cruise: { type: 'a320', route: 'VSKH-VSVH', leg: 3, left: 13.3, ias: 280, alt: 11000, vs: 0, pitch: 2.5, drift: 0, range: 20, qnh: 1013, std: true, vert: 'ALT', altSel: 11000, thr: 0.62 },
  descent: { type: 'a320', route: 'VSKH-VSVH', leg: 4, left: 9.5, ias: 250, alt: 8300, vs: -1500, pitch: -1, drift: 2, range: 20, qnh: 1009, vert: 'DES', altSel: 5000, thr: 0.02 },
  ils: { type: 'a320', route: 'VSKH-VSVH', leg: 6, left: 6.2, ias: 138, alt: 3130, vs: -720, pitch: 2.5, drift: 1, range: 10, qnh: 1009, loc: true, vert: 'GS', altSel: 4200, thr: 0.4, flaps: 4 },
  sarn: { type: 'c172', route: 'VSKH-VSMY', leg: 2, left: 11.7, ias: 99, alt: 3500, vs: 0, pitch: 1, drift: 0, range: 20, qnh: 1013, vert: 'ALT', altSel: 3500, thr: 0.78 },
  join: { type: 'c172', route: 'VSKH-VSMY', leg: 3, left: 1.6, off: -300, ias: 92, alt: 1300, vs: -400, pitch: -1, drift: -3, range: 5, qnh: 1009, vert: 'VS', altSel: 1100, thr: 0.45, nav: false },
  home: { type: 'c172', route: 'VSMY-VSKH', leg: 3, left: 8.4, off: 2600, ias: 99, alt: 2500, vs: 0, pitch: 1, drift: 4, range: 20, qnh: 1013, vert: 'ALT', altSel: 2500, thr: 0.7, nav: false },
};
/** o.frame: the airport frame to use (default: the one that the game would have there). */
export function moment(name, t = 2.6, o = {}) {
  const M = { ...MOMENTS[name], ...o }, A = M.type === 'a320', F = new RouteFlight(M.route), P = F.plan; P.i = M.leg;
  const L = P.leg, rad = L.crs * Math.PI / 180, e = Math.sin(rad), n = Math.cos(rad), off = M.off || 0;
  const X = L.to.X - e * M.left * NM + n * off, Z = L.to.Z + n * M.left * NM + e * off;      // right of the course: (cos, sin) in (east, south)
  const from = SITES[F.route.from].frame, to = SITES[F.route.to].frame, f = M.frame ? SITES[M.frame].frame : pickFrame(from, [from, to], X, Z, false);
  activate(f.id);
  const [x, z] = toLocal(f, X, Z), hdg = wrap360(L.crs + M.drift + (M.turn || 0)), tas = M.ias * (1 + M.alt / 1000 * 0.0165), gs = tas - (A ? 6 : 0);
  const ac = { x, z, gs: gs * KT, altFt: M.alt }; F.locate(ac);
  const q = F.data(ac), nav = !M.loc && M.nav !== false, d = basic(M.type, 'climb', t);
  let left = F.path.tod * NM, tod = null;      // the same place as todNm: metres back from the end of the plan
  if (q.todNm > 0) for (let k = P.legs.length - 1; k >= 0; k--) { const l = P.legs[k]; if (left <= l.m) { const u = left / l.m; tod = toLocal(frame, l.to.X + (l.from.X - l.to.X) * u, l.to.Z + (l.from.Z - l.to.Z) * u); break; } left -= l.m; }
  Object.assign(d, {
    ias: M.ias, iasTrend: 0, tas, gs, mach: tas / 661, alt: M.alt, ra: Math.max(0, M.alt - SITES[f.id].frame.msl / 0.3048), vs: M.vs, hdg, trk: wrap360(L.crs + (M.turn || 0)), pitch: M.pitch, roll: 0, slip: 0, turnRate: 0, onGround: false,
    qnh: M.qnh, std: !!M.std, throttle: M.thr, spoilersArmed: !!M.loc, warnings: [], oat: 15 - M.alt * 0.00198, fd: { pitch: M.pitch, roll: 0 },
    ap: { on: true, athr: A, lat: nav ? 'NAV' : M.loc ? 'LOC' : 'HDG', vert: M.vert, spdSel: M.ias, hdgSel: Math.round(hdg), altSel: M.altSel, vsSel: M.vs, apprArmed: !!M.loc, locCaptured: !!M.loc, gsCaptured: !!M.loc },
    ils: M.loc ? { tuned: true, id: AIRPORT.runway.ends['09'].ilsId, freq: AIRPORT.runway.ends['09'].ilsFreq, crs: wrap360(90 + AIRPORT.hdgOffset), loc: 0.1, gs: -0.2, dmeNm: M.left } : null, marker: null,
    gear: { pos: M.loc || !A ? 1 : 0, retractable: A, locked: [!!M.loc, !!M.loc, !!M.loc] }, wind: { dir: 240, kt: 12 },
    fuel: A ? { kg: 5400, capKg: 19000 } : { kg: 104, tanks: [51, 53], sel: 'BOTH', capKg: 144 },
    map: { x, z, hdg: hdgToLocal(frame, hdg), rangeNm: M.range, ilsEnd: '09', traffic: [], route: F.local(), leg: P.i, tod },
    route: { next: q.id, distNm: q.distNm, ete: q.eteNext, dtk: q.dtk, xtkNm: q.xtkNm, toGoNm: q.toGoNm, todNm: q.todNm, nav },
  });
  d.flaps = M.flaps ? { index: 4, count: 5, label: 'FULL', pos: 1 } : { index: 0, count: A ? 5 : 4, label: A ? '0' : 'UP', pos: 0 };
  d.engines.forEach((en) => Object.assign(en, A ? { n1: M.loc ? 54 : 30 + 58 * M.thr, n2: 88, egt: 610, ff: 0.2 + 0.7 * M.thr } : { rpm: 1500 + 1050 * M.thr, ff: 0.0085 }));
  if (A) { d.cabin = { altFt: Math.min(M.alt * 0.2, 8000), vsFpm: M.vs > 0 ? 350 : M.vs < 0 ? -300 : 0, dpPsi: Math.min(8, M.alt * 0.00039) }; d.brakeT = [55, 60]; } else d.elec = { volts: 28, amps: 1 };
  return d;
}

// ---------------------------------------------------------------------------- the failures. Each one changes a good flight.
const near = (d, ahead, right, relAltFt, trend) => { const h = d.map.hdg * Math.PI / 180, s = Math.sin(h), c = Math.cos(h); return { x: d.map.x + (s * ahead + c * right) * NM, z: d.map.z + (-c * ahead + s * right) * NM, relAltFt, trend }; };
const warn = (d, level, ...text) => { d.warnings = text.map((x) => ({ level, text: x })); if (level === 'warning') d.masterWarn = true; else if (level === 'caution') d.masterCaut = true; };
export const FAILS = {
  a320: {
    qnh1030: (d) => { d.qnh = 1030; }, std: (d) => { d.std = true; d.qnh = 1013; },
    ta: (d) => { d.tcas = { ra: null, intruder: near(d, 3.1, 0.6, 200, 0) }; },
    raClimb: (d) => { d.tcas = { ra: 'climb', vsMin: 1500, vsMax: 2000, intruder: near(d, 1.6, 0.4, -300, 1) }; d.map.rangeNm = 5; d.ap.on = false; d.fd = null; d.vs = -200; warn(d, 'warning', 'TCAS: CLIMB'); },
    raDescend: (d) => { d.tcas = { ra: 'descend', vsMin: -2000, vsMax: -1500, intruder: near(d, 14, -9, 400, -1) }; d.map.rangeNm = 10; d.ap.on = false; d.fd = null; d.vs = -1700; warn(d, 'warning', 'TCAS: DESCEND'); },
    raOld: (d) => { d.tcas = { t0: 1, sense: 1, vsT: 1500 }; d.ap.on = false; warn(d, 'warning', 'TCAS: CLIMB'); },
    speedWrong: (d) => { d.fail = { spdLim: true }; d.ias = 312; warn(d, 'caution', 'NAV ADR DISAGREE', 'F/CTL ALTN LAW (PROT LOST)'); },
    speedLost: (d) => { d.fail = { pitot: true }; warn(d, 'caution', 'NAV ADR DISAGREE'); },
    adc: (d) => { d.fail = { adc: true }; }, ahrs: (d) => { d.fail = { ahrs: true }; }, static: (d) => { d.fail = { static: true }; },
    cabin: (d) => { d.cabin = { altFt: 12350, vsFpm: 4800, dpPsi: 0.9 }; warn(d, 'warning', 'CAB PR EXCESS CAB ALT'); },
    brakesHot: (d) => { d.brakeT = [285, 412]; d.gear = { pos: 1, retractable: true, locked: [true, true, true] }; warn(d, 'caution', 'BRAKES HOT'); },
    gravity: (d) => { d.gear = { pos: 1, retractable: true, locked: [true, false, true], gravity: true }; warn(d, 'caution', 'HYD G+Y SYS LO PR', 'L/G NOSE NOT DOWNLOCKED'); },
  },
  c172: {
    qnh1030: (d) => { d.qnh = 1030; }, std: (d) => { d.std = true; d.qnh = 1013; },
    wrongTank: (d) => { d.fuel = { kg: 60.5, tanks: [0.55, 60], sel: 'L', capKg: 144 }; d.engines[0].rpm = 1920; warn(d, 'caution', 'LOW FUEL L'); },
    rightTank: (d) => { d.fuel = { kg: 48, tanks: [36, 12], sel: 'R', capKg: 144 }; }, shutoff: (d) => { d.fuel.shutoff = true; d.engines[0].rpm = 700; },
    lowVolts: (d) => { d.elec = { volts: 23.6, amps: -18 }; warn(d, 'caution', 'LOW VOLTS'); },
    ahrs: (d) => { d.fail = { ahrs: true }; }, adc: (d) => { d.fail = { adc: true }; }, pitot: (d) => { d.fail = { pitot: true }; }, static: (d) => { d.fail = { static: true }; },
    radio: (d) => { d.fail = { com: true }; }, magneto: (d) => { d.engines[0].rpm = 1980; d.engines[0].egt = 690; },
  },
};
export const CASES = ['cold', 'parked', 'takeoff', 'climb', 'approach', 'steep', 'fire', 'iasfail', 'taxi', 'empty'];
/** o: { fail, range, qnh, std, frame } on top of a case. */
export function make(type, kase, t, o = {}) {
  if (MOMENTS[kase]) type = MOMENTS[kase].type; else activate(o.frame || 'VSKH');
  const d = MOMENTS[kase] ? moment(kase, t, o.frame ? { frame: o.frame } : {}) : basic(type, kase, t);
  if (o.fail) FAILS[type][o.fail](d);
  if (o.range) d.map.rangeNm = +o.range;
  if (o.qnh) d.qnh = +o.qnh; if (o.std) d.std = true;
  return d;
}
