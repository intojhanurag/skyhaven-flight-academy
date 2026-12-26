// The routes of the Skyhaven world. Data only; world metres (see nav.js), altitudes in feet above mean sea level.
// alt: at = cross at, min = at or above, max = at or below. msa: lowest safe altitude on the leg that ENDS at this point
// (highest ground within 5 nm + 1,000 ft, or + 2,000 ft over mountains: the ICAO rule). test/route.mjs checks every one against the terrain.
import { SITES } from './airports.js';
import { toWorld } from './nav.js';
import { FT } from './aircraft-data.js';

const at = (id, icao, x, z, o) => { const [X, Z] = toWorld(SITES[icao].frame, x, z); return { id, X, Z, ...(o.rwy && { elevFt: Math.round(SITES[icao].frame.msl / FT) }), ...o }; };
const p = (id, X, Z, o) => ({ id, X, Z, ...o });
const FINAL = 24076 + 1500;   // local x of the point 13 nm before the threshold of a '09' end

export const ROUTES = {
  // ---- A320, instrument flight. Levels: odd to the east, even to the west (semicircular rule).
  'VSKH-VSVH': {
    from: 'VSKH', to: 'VSVH', alternate: 'VSKH', type: 'a320', flightNo: 'SKY 214', cruiseFt: 11000, climbKt: 280, cruiseKt: 280, app: 'ILS', sid: 'RIDGO 1A', star: 'TORVA 1B',
    points: [
      at('RW09', 'VSKH', -1500, 0, { rwy: true }), p('KOVAN', 13000, 0, { msa: 1600 }), p('RIDGO', 24000, 21000, { alt: { min: 7000 }, msa: 7000 }), p('TORVA', 38000, 55000, { msa: 7000 }),
      p('PELUN', 44000, 88000, { alt: { min: 5000 }, msa: 7000 }), at('SARIK', 'VSVH', -FINAL, 0, { alt: { at: 4200 }, kt: 190, msa: 2500 }), at('RW05', 'VSVH', -1500, 0, { rwy: true, msa: 2500 }),
    ],
  },
  'VSVH-VSKH': {
    from: 'VSVH', to: 'VSKH', alternate: 'VSVH', type: 'a320', flightNo: 'SKY 215', cruiseFt: 12000, climbKt: 280, cruiseKt: 280, app: 'ILS', sid: 'TORVA 1C', star: 'NORVA 1A',
    points: [
      at('RW05', 'VSVH', -1500, 0, { rwy: true }), at('ELVIN', 'VSVH', 9000, 0, { msa: 2500 }), p('TORVA', 38000, 55000, { alt: { min: 7000 }, msa: 7000 }), p('RIDGO', 24000, 21000, { msa: 7000 }),
      p('NORVA', 5000, -11000, { alt: { min: 5000 }, msa: 7000 }), at('WESKO', 'VSKH', -FINAL, -11000, { kt: 210, msa: 1600 }), at('SARNO', 'VSKH', -FINAL, 0, { alt: { at: 3000 }, kt: 190, msa: 1600 }), at('RW09', 'VSKH', -1500, 0, { rwy: true, msa: 1600 }),
    ],
  },
  // ---- Cessna, visual flight by day. mark = what the pilot sees there. The flight ends in the normal left circuit.
  'VSKH-VSMY': {
    from: 'VSKH', to: 'VSMY', alternate: 'VSKH', type: 'c172', flightNo: null, cruiseFt: 3500, cruiseKt: 105, app: 'VISUAL', vfr: true,
    points: [
      at('RW09', 'VSKH', -1500, 0, { rwy: true }), p('OSTWICK', 20000, 500, { msa: 1600, mark: 'The town of Ostwick, on the coast road' }), p('SARN', 43000, 1200, { msa: 1600, mark: 'The bridge over the river Sarn' }),
      ...circuit('VSMY', 1085, -500),
    ],
  },
  'VSMY-VSKH': {
    from: 'VSMY', to: 'VSKH', alternate: 'VSMY', type: 'c172', flightNo: null, cruiseFt: 2500, cruiseKt: 105, app: 'VISUAL', vfr: true,
    points: [
      at('RW12', 'VSMY', -1500, 0, { rwy: true }), at('CLIMB', 'VSMY', 1500, 0, { msa: 1600 }), p('SARN', 43000, 1200, { msa: 1600, mark: 'The bridge over the river Sarn' }), p('OSTWICK', 20000, 500, { msa: 1600, mark: 'The town of Ostwick, on the coast road' }),
      ...circuit('VSKH', 1013, 2300),
    ],
  },
};
/** Crosswind join from the south side: over the upwind end of the runway at circuit height, then left downwind, base, final (the circuit of AIPilot). */
function circuit(icao, ft, x) {
  return [
    at('JOIN', icao, x, 3500, { alt: { at: ft }, kt: 90, msa: 1085 }), at('XWIND', icao, x, 0, { msa: 1085 }), at('DWIND', icao, x, -1900, { msa: 1085 }),
    at('BASE', icao, -4800, -1900, { msa: 1085 }), at('FINAL', icao, -4800, 0, { msa: 1085 }), at(icao === 'VSKH' ? 'RW09' : 'RW12', icao, -1500, 0, { rwy: true, msa: 1085 }),
  ];
}

/** The way back to the approach after a go-around: straight ahead first. Then jets fly a left downwind 11 km from the runway, the Cessna a left circuit. */
export function missedApproach(R) {
  const k = R.points.findIndex((q) => q.alt?.at); const alt = R.points[k].alt, msa = R.points[k].msa;
  if (R.vfr) return [at('XWIND', R.to, 2300, 0, { alt, msa }), at('DWIND', R.to, 2300, -1900, { msa }), ...R.points.slice(k + 3)];
  return [at('AHEAD', R.to, 9000, 0, { msa }), at('DWIND', R.to, 9000, -11000, { msa }), at('MISAP', R.to, -FINAL, -11000, { kt: 210, msa }), ...R.points.slice(k)];
}

/** Things that the pilot can see from the air and that are not there today (package W3 builds them). World metres. */
export const LANDMARKS = [
  { kind: 'town', name: 'Ostwick', X: 20000, Z: 500, r: 900 },
  { kind: 'bridge', name: 'Sarn bridge', X: 43260, Z: 1200, len: 1500, hdg: 90 },
  { kind: 'town', name: 'Merrowby', X: 47600, Z: 7600, r: 600 },
  { kind: 'town', name: 'Varnholt', X: 66500, Z: 101500, r: 2200 },
];
