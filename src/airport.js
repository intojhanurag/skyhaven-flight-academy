// Airport layout data and pure geometry helpers. No THREE.
// World space: +X east, +Y up, +Z south. Metres. Airport ground is y = 0.
// Headings are degrees, 0 = north (-Z), 90 = east (+X), 180 = south (+Z), 270 = west (-X).
import { isWater } from './terrain.js';

export const GLIDE_DEG = 3;

export const AIRPORT = {
  name: 'Skyhaven International',
  icao: 'VSKH',
  elevationFt: 13,
  towerFreq: '118.10',
  groundFreq: '121.90',
  atis: '126.40',
  real: false,                  // true: 3D tiles of a real place (no invented terrain, no water test)
  hdgOffset: 0,                 // shown heading = world heading + this (real airports: the runway is always the X axis)
  towerView: [570, 60, 388],    // camera of the tower view

  // One runway, 09/27, 3000 m x 45 m, centreline on the X axis.
  runway: {
    x1: -1500, x2: 1500, z: 0, width: 45, length: 3000, shoulder: 7.5,
    ends: {
      '09': { name: '09', hdg: 90, thr: [-1500, 0], aim: [-1200, 0], dir: [1, 0], ilsId: 'ISKE', ilsFreq: '110.30' },
      '27': { name: '27', hdg: 270, thr: [1500, 0], aim: [1200, 0], dir: [-1, 0], ilsId: 'ISKW', ilsFreq: '111.70' },
    },
  },

  // Taxiway centrelines. Each: name, width, points [[x,z],[x,z]].
  taxiways: [
    { name: 'A', width: 23, pts: [[-1440, 190], [1440, 190]] },
    { name: 'A1', width: 30, pts: [[-1440, 190], [-1440, 0]] },
    { name: 'A2', width: 23, pts: [[-500, 190], [-500, 0]] },
    { name: 'A3', width: 23, pts: [[500, 190], [500, 0]] },
    { name: 'A4', width: 30, pts: [[1440, 190], [1440, 0]] },
    { name: 'B', width: 23, pts: [[100, 190], [100, 240]] },
    { name: 'C', width: 15, pts: [[-700, 190], [-700, 240]] },
  ],

  // Runway holding positions (yellow hold-short lines) on each connector.
  holdLines: [
    { name: 'A1', x: -1440, z: 75 },
    { name: 'A2', x: -500, z: 75 },
    { name: 'A3', x: 500, z: 75 },
    { name: 'A4', x: 1440, z: 75 },
  ],

  // Paved aprons (rectangles).
  aprons: [
    { name: 'MAIN', x1: -450, x2: 450, z1: 225, z2: 470 },
    { name: 'GA', x1: -950, x2: -560, z1: 225, z2: 400 },
  ],

  // Parking positions. hdg = direction the nose points.
  stands: {
    R1: { x: 100, z: 300, hdg: 0, kind: 'jet' },   // player airliner stand (remote, nose to the runway)
    G1: { x: -700, z: 300, hdg: 0, kind: 'ga' },   // player Cessna parking
    G2: { x: -760, z: 300, hdg: 0, kind: 'ga' },
    G3: { x: -820, z: 300, hdg: 0, kind: 'ga' },
    G4: { x: -880, z: 300, hdg: 0, kind: 'ga' },
  },
  // Terminal gates (nose-in, facing the terminal to the south). Used for parked scenery aircraft.
  gates: [-300, -200, -100, 0, 200, 300].map((x, i) => ({ name: 'T' + (i + 1), x, z: 428, hdg: 180 })),

  // Buildings. Axis-aligned boxes: centre x,z, size w (along X), d (along Z), height h.
  // The world draws them. Physics uses them for collision.
  buildings: [
    { kind: 'terminal', x: 0, z: 525, w: 780, d: 90, h: 24 },
    { kind: 'tower', x: 570, z: 400, w: 16, d: 16, h: 62 },
    { kind: 'hangar', x: 760, z: 330, w: 130, d: 90, h: 28 },
    { kind: 'cargo', x: 980, z: 330, w: 160, d: 70, h: 16 },
    { kind: 'fire', x: 1180, z: 300, w: 50, d: 30, h: 10 },
    { kind: 'hangar', x: -610, z: 450, w: 50, d: 44, h: 12 },
    { kind: 'hangar', x: -680, z: 450, w: 50, d: 44, h: 12 },
    { kind: 'hangar', x: -750, z: 450, w: 50, d: 44, h: 12 },
    { kind: 'hangar', x: -820, z: 450, w: 50, d: 44, h: 12 },
    { kind: 'club', x: -905, z: 445, w: 40, d: 26, h: 8 },
    { kind: 'fuel', x: 1330, z: 330, w: 60, d: 60, h: 14 },
  ],

  // Runway exits when landing on 09 (rolling east), in order.
  exits09: [
    { name: 'A2', x: -500 },
    { name: 'A3', x: 500 },
    { name: 'A4', x: 1440 },
  ],
};

const RW = AIRPORT.runway;

const HOME = { ...AIRPORT, runway: structuredClone(RW) };
/** Puts the data of another airport in place (null = Skyhaven). `runway` and its ends stay the same objects: other modules hold them. */
export function setAirport(def) {
  const { runway: { ends, ...rw }, ...rest } = def || HOME;
  for (const k in AIRPORT) if (!(k in HOME)) delete AIRPORT[k];   // an optional key of the last airport (uncontrolled) must not stay
  Object.assign(AIRPORT, rest); Object.assign(RW, rw);
  for (const k in ends) Object.assign(RW.ends[k], ends[k]);
}

function distToSeg(px, pz, a, b) {
  const vx = b[0] - a[0], vz = b[1] - a[1];
  const l2 = vx * vx + vz * vz || 1;
  let t = ((px - a[0]) * vx + (pz - a[1]) * vz) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - a[0] - vx * t, pz - a[1] - vz * t);
}

function inside(pts, x, z) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [d, e] = pts[j]; if ((b > z) !== (e > z) && x < (d - a) * (z - b) / (e - b) + a) c = !c; }
  return c;
}

/** What is under this point: 'runway' | 'taxiway' | 'apron' | 'grass' | 'water'. */
export function surfaceAt(x, z) {
  if (AIRPORT.real || (Math.abs(x) < 3000 && z > -400 && z < 700)) {
    const halfW = RW.width / 2 + RW.shoulder;
    if (x >= RW.x1 - 60 && x <= RW.x2 + 60 && Math.abs(z - RW.z) <= halfW) return 'runway';
    for (const t of AIRPORT.taxiways) {
      if (distToSeg(x, z, t.pts[0], t.pts[1]) <= t.width / 2 + 2) return 'taxiway';
    }
    for (const a of AIRPORT.aprons) {
      if (x >= a.x1 && x <= a.x2 && z >= a.z1 && z <= a.z2 && (!a.pts || inside(a.pts, x, z))) return 'apron';
    }
    return 'grass';
  }
  return isWater(x, z) ? 'water' : 'grass';
}

/** True when the point is on the runway itself (inside the edge lines). */
export function onRunway(x, z) {
  return x >= RW.x1 && x <= RW.x2 && Math.abs(z - RW.z) <= RW.width / 2;
}

/** True when the point is past a hold-short line, inside the runway protected area. */
export function insideRunwayArea(x, z) {
  return x >= RW.x1 - 60 && x <= RW.x2 + 60 && Math.abs(z - RW.z) < 72;
}

/** Height of a building at this point, or 0. */
export function buildingHeightAt(x, z) {
  for (const b of AIRPORT.buildings) {
    if (Math.abs(x - b.x) <= b.w / 2 && Math.abs(z - b.z) <= b.d / 2) return b.h;
  }
  return 0;
}

/**
 * ILS / approach geometry for a runway end ('09' or '27').
 * y is world height in metres (airport ground = 0).
 * Returns:
 *  along  - metres from the threshold along the runway direction (negative = before the threshold)
 *  xtk    - cross-track metres, + = aircraft is right of the centreline (as seen flying the approach)
 *  dist   - metres to the aiming point, measured along the approach (positive before it)
 *  locDeg - localizer angle, + = aircraft is right of course (fly left)
 *  gsDeg  - glideslope angle error, + = aircraft is above the 3 degree path (fly down)
 *  gpAlt  - height of the 3 degree path at this distance (metres above the airport)
 *  dmeNm  - distance to the threshold in nautical miles
 */
export function approachGeometry(endName, x, y, z) {
  const e = RW.ends[endName];
  const [dx, dz] = e.dir;
  const rx = x - e.thr[0], rz = z - e.thr[1];
  const along = rx * dx + rz * dz;
  // Right of course when looking along dir: right vector = (-dz, dx) in (x,z) with +Z south.
  const xtk = rx * -dz + rz * dx;
  const aimAlong = Math.abs(e.aim[0] - e.thr[0]);   // 300 m on the large runways, 180 m on the short one
  const dist = aimAlong - along;
  const farEnd = RW.length + 300 - along; // distance to the localizer antenna past the far end
  const locDeg = Math.atan2(xtk, Math.max(farEnd, 1)) * 180 / Math.PI;
  const gpAlt = Math.max(0, dist) * Math.tan(GLIDE_DEG * Math.PI / 180);
  const angle = Math.atan2(y, Math.max(dist, 1)) * 180 / Math.PI;
  const gsDeg = angle - GLIDE_DEG;
  const dmeNm = Math.hypot(rx, rz) / 1852;
  return { along, xtk, dist, locDeg, gsDeg, gpAlt, dmeNm, hdg: e.hdg };
}
