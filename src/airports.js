// The airports of the Skyhaven world. Data only. World coordinates: see nav.js.
// def = what setAirport() takes (same shape as AIRPORT in airport.js, in the LOCAL frame: the runway is on the X axis, end '09' = landing direction +X).
// End keys stay '09' and '27' in the code for every airport. `name` is what the pilot sees and hears.
// Headings are true. The world has no magnetic variation (simplification).
import { makeFrame, HOME_MSL } from './nav.js';
import { FT } from './aircraft-data.js';

const end = (name, hdg, thr, dir, aim, ils) => ({ name, hdg, thr: [thr, 0], aim: [thr + dir * aim, 0], dir: [dir, 0], ilsId: ils?.[0] ?? null, ilsFreq: ils?.[1] ?? null });
const runway = (x1, x2, width, shoulder, a, b) => ({ x1, x2, z: 0, width, length: x2 - x1, shoulder, ends: { '09': a, '27': b } });

// ---------------------------------------------------------------------------- B: Varnholt International
const B = {
  name: 'Varnholt International', icao: 'VSVH', elevationFt: 1200, real: false,
  towerFreq: '118.70', groundFreq: '121.75', atis: '127.15', hdgOffset: -38, towerView: [570, 60, 388],
  runway: runway(-1500, 1200, 45, 7.5, end('05', 90, -1500, 1, 300, ['IVHE', '109.50']), end('23', 270, 1200, -1, 300)),
  taxiways: [
    { name: 'A', width: 23, pts: [[-1440, 190], [1140, 190]] },
    { name: 'A1', width: 30, pts: [[-1440, 190], [-1440, 0]] },
    { name: 'A2', width: 23, pts: [[-200, 190], [-200, 0]] },
    { name: 'A3', width: 23, pts: [[600, 190], [600, 0]] },
    { name: 'A4', width: 30, pts: [[1140, 190], [1140, 0]] },
    { name: 'B', width: 23, pts: [[100, 190], [100, 240]] },
    { name: 'C', width: 15, pts: [[-700, 190], [-700, 240]] },
  ],
  holdLines: [['A1', -1440], ['A2', -200], ['A3', 600], ['A4', 1140]].map(([name, x]) => ({ name, x, z: 75 })),
  aprons: [{ name: 'MAIN', x1: -450, x2: 450, z1: 225, z2: 470 }, { name: 'GA', x1: -950, x2: -560, z1: 225, z2: 400 }],
  stands: { R1: { x: 100, z: 300, hdg: 0, kind: 'jet' }, G1: { x: -700, z: 300, hdg: 0, kind: 'ga' }, G2: { x: -760, z: 300, hdg: 0, kind: 'ga' }, G3: { x: -820, z: 300, hdg: 0, kind: 'ga' } },
  gates: [-300, -200, -100, 0, 200].map((x, i) => ({ name: 'T' + (i + 1), x, z: 428, hdg: 180 })),
  buildings: [
    { kind: 'terminal', x: -50, z: 525, w: 680, d: 90, h: 24 },
    { kind: 'tower', x: 570, z: 400, w: 16, d: 16, h: 62 },
    { kind: 'hangar', x: 740, z: 330, w: 130, d: 90, h: 28 },
    { kind: 'fire', x: 900, z: 300, w: 50, d: 30, h: 10 },
    { kind: 'cargo', x: 1040, z: 330, w: 120, d: 70, h: 16 },
    { kind: 'hangar', x: -700, z: 450, w: 50, d: 44, h: 12 },
    { kind: 'hangar', x: -780, z: 450, w: 50, d: 44, h: 12 },
    { kind: 'club', x: -905, z: 445, w: 40, d: 26, h: 8 },
    // drawn by world-sites.js; here only so that an aircraft hits them (hotel, car park, offices, fuel farm, radar)
    { kind: 'solid', x: 330, z: 668, w: 74, d: 26, h: 30 }, { kind: 'solid', x: -290, z: 640, w: 96, d: 58, h: 11 }, { kind: 'solid', x: 470, z: 545, w: 46, d: 20, h: 14 },
    { kind: 'solid', x: 1283, z: 331, w: 90, d: 66, h: 14 }, { kind: 'solid', x: -1262, z: 560, w: 13, d: 7, h: 25 },
  ],
  exits09: [{ name: 'A2', x: -200 }, { name: 'A3', x: 600 }, { name: 'A4', x: 1140 }],
};

// ---------------------------------------------------------------------------- C: Merrowby Airfield. No ILS, no tower: one radio operator who gives information, not clearances.
const C = {
  name: 'Merrowby Airfield', icao: 'VSMY', elevationFt: 85, real: false,
  towerFreq: '122.50', groundFreq: '122.50', atis: null, uncontrolled: true, hdgOffset: 28, towerView: [-1010, 14, 380],
  runway: runway(-1500, -650, 18, 0, end('12', 90, -1500, 1, 180), end('30', 270, -650, -1, 180)),
  taxiways: [
    { name: 'A', width: 15, pts: [[-1440, 190], [-710, 190]] },
    { name: 'A1', width: 18, pts: [[-1440, 190], [-1440, 0]] },
    { name: 'A1', width: 18, pts: [[-1440, 36], [-1396, 0]] },   // the wide corner where you turn onto the narrow runway
    { name: 'A2', width: 15, pts: [[-1010, 190], [-1010, 0]] },
    { name: 'A3', width: 15, pts: [[-850, 190], [-850, 0]] },
    { name: 'A4', width: 18, pts: [[-710, 190], [-710, 0]] },
    { name: 'C', width: 15, pts: [[-1100, 190], [-1100, 260]] },
  ],
  holdLines: [['A1', -1440], ['A2', -1010], ['A3', -850], ['A4', -710]].map(([name, x]) => ({ name, x, z: 75 })),
  aprons: [{ name: 'GA', x1: -1230, x2: -1000, z1: 250, z2: 340 }],
  // R1 is the same place as G1: code that asks for a jet stand finds one (no jet is ever sent here).
  stands: { G1: { x: -1100, z: 300, hdg: 0, kind: 'ga' }, G2: { x: -1140, z: 300, hdg: 0, kind: 'ga' }, G3: { x: -1180, z: 300, hdg: 0, kind: 'ga' }, R1: { x: -1100, z: 300, hdg: 0, kind: 'ga' } },
  gates: [],
  buildings: [
    { kind: 'club', x: -1040, z: 372, w: 40, d: 26, h: 8 },
    { kind: 'hangar', x: -1120, z: 380, w: 50, d: 44, h: 12 },
    { kind: 'hangar', x: -1190, z: 380, w: 50, d: 44, h: 12 },
    { kind: 'fuel', x: -960, z: 300, w: 20, d: 20, h: 5 },
  ],
  exits09: [{ name: 'A2', x: -1010 }, { name: 'A3', x: -850 }, { name: 'A4', x: -710 }],
};

const site = (def, x, z, pad, o) => ({ id: def.icao, name: def.name, def, pad, frame: makeFrame({ id: def.icao, x, z, hdg: 90 + def.hdgOffset, msl: def.elevationFt * FT }), ...o });
/** pad: the flat rectangle in the local frame. Flat to `near` metres around it, natural ground again at `far`. Skyhaven has its own in the terrain formula (pad: null). */
export const SITES = {
  VSKH: { id: 'VSKH', name: 'Skyhaven International', short: 'Skyhaven', def: null, pad: null, frame: makeFrame({ id: 'VSKH', x: 0, z: 0, hdg: 90, msl: HOME_MSL }), jet: true, vor: ['SKH', '113.40'] },
  VSVH: site(B, 72000, 96000, { x1: -2700, x2: 2400, z1: -700, z2: 950, near: 200, far: 3500 }, { short: 'Varnholt', jet: true, vor: ['VHT', '115.20'] }),
  VSMY: site(C, 49500, 5500, { x1: -1900, x2: -250, z1: -300, z2: 500, near: 120, far: 1800 }, { short: 'Merrowby', jet: false }),
};
