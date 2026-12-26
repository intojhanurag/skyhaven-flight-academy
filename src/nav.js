// Navigation maths: airport frames, flight plan, lateral and vertical guidance. No THREE, no DOM.
//
// WORLD = the Skyhaven frame: +X east, +Z south, y = 0 at the Skyhaven runway (4 m above mean sea level), metres.
// Each airport has its own LOCAL frame, the one that all of the game uses: runway on the X axis, landing direction +X, field at y = 0.
// off = true runway heading - 90 (the same number as AIRPORT.hdgOffset). Skyhaven: off = 0, so local = world, bit for bit.
import { KT, FT, NM, G, DEG } from './aircraft-data.js';

export const HOME_MSL = 4;
export const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
export const wrap360 = (d) => ((d % 360) + 360) % 360;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ---------------------------------------------------------------------------- frames
/** x, z: world position of the local origin. hdg: true heading of local +X. msl: height of local y = 0 above the sea, metres. */
export function makeFrame({ id, x, z, hdg, msl }) {
  const off = hdg - 90, a = off * DEG;
  return { id, x, z, off, msl, dy: msl - HOME_MSL, c: off === 0 ? 1 : Math.cos(a), s: off === 0 ? 0 : Math.sin(a) };
}
export const toWorld = (f, x, z) => [f.x + x * f.c - z * f.s, f.z + x * f.s + z * f.c];
export const toLocal = (f, X, Z) => { const dx = X - f.x, dz = Z - f.z; return [dx * f.c + dz * f.s, dz * f.c - dx * f.s]; };
export const hdgToWorld = (f, h) => wrap360(h + f.off);
export const hdgToLocal = (f, h) => wrap360(h - f.off);

/** Moves a point from the local frame a to the local frame b. */
export function rebase(a, b, x, y, z) { const [X, Z] = toWorld(a, x, z), [u, w] = toLocal(b, X, Z); return [u, y + a.dy - b.dy, w]; }
/** Turns a horizontal vector (x, z) from frame a to frame b. */
export function rebaseVec(a, b, vx, vz) { const d = (b.off - a.off) * DEG, c = Math.cos(d), s = Math.sin(d); return [vx * c + vz * s, vz * c - vx * s]; }
/** For three.js: where a group that is built in frame `site` stands while `active` is the active frame: group.position.set(x, y, z); group.rotation.y = ry. */
export function placeOf(active, site) { const [x, y, z] = rebase(site, active, 0, 0, 0); return { x, y, z, ry: (active.off - site.off) * DEG }; }

/** The aircraft (physics.js) from frame a to frame b. It does not move in the world. */
export function rebaseAircraft(ac, a, b) {
  const [x, y, z] = rebase(a, b, ac.x, ac.y, ac.z);
  ac.pos = [-z, x, -y];
  const [vx, vz] = rebaseVec(a, b, ac.vel[1], -ac.vel[0]);
  ac.vel[1] = vx; ac.vel[0] = -vz;
  const h = -(b.off - a.off) * DEG / 2, c = Math.cos(h), s = Math.sin(h), [w, i, j, k] = ac.q;   // turn about the vertical axis, in front of body -> NED
  ac.q = [c * w - s * k, c * i - s * j, c * j + s * i, c * k + s * w];
  ac._updateR();
  for (const key of ['hdg', 'track', 'hdgInd']) if (typeof ac[key] === 'number') ac[key] = wrap360(ac[key] + a.off - b.off);
}

/**
 * Which frame has to be active now. list = the frames of the flight (departure, destination, alternate). Never on the ground.
 * 0.8: the other airport must be clearly nearer, so that it cannot change back and forth.
 */
export function pickFrame(active, list, X, Z, onGround) {
  if (onGround) return active;
  const d = (f) => Math.hypot(X - f.x, Z - f.z);
  let best = active, bd = d(active) * 0.8;
  for (const f of list) if (f.id !== active.id && d(f) < bd) { best = f; bd = d(f); }
  return best;
}

// ---------------------------------------------------------------------------- flat geometry (world, metres)
// The Earth is flat here. At 120 km the great circle is 1.8 m longer than the straight line of the chord: nothing to see on any instrument.
export const bearing = (X, Z, tX, tZ) => wrap360(Math.atan2(tX - X, Z - tZ) / DEG);
export const distNm = (X, Z, tX, tZ) => Math.hypot(tX - X, tZ - Z) / NM;

// ---------------------------------------------------------------------------- flight plan
/**
 * route.points: [{ id, X, Z, alt?: { at | min | max } feet MSL, kt?, fly?: 'over' }] in world metres. The first point is the departure runway end,
 * the last one the landing threshold.
 */
export class FlightPlan {
  constructor(route) {
    this.route = route; this.pts = route.points; this.i = 1;     // i: the point that we fly to
    this.legs = this.pts.slice(1).map((b, k) => { const a = this.pts[k]; return { from: a, to: b, crs: bearing(a.X, a.Z, b.X, b.Z), m: Math.hypot(b.X - a.X, b.Z - a.Z) }; });
    let left = 0; for (let k = this.legs.length - 1; k >= 0; k--) { this.legs[k].after = left; left += this.legs[k].m; }   // after: metres from the end of this leg to the threshold
    this.totalNm = left / NM;
  }
  get leg() { return this.legs[this.i - 1]; }
  get next() { return this.pts[this.i]; }
  get last() { return this.i >= this.pts.length - 1; }

  /** Metres before the next point where the turn has to begin (fly-by turn), with 3 s to roll in. */
  turnLead(gs, bank = 25) {
    const n = this.legs[this.i]; if (!n || this.next.fly === 'over') return 0;
    const d = Math.min(120, Math.abs(wrap180(n.crs - this.leg.crs)));
    return Math.min(gs * gs / (G * Math.tan(bank * DEG)) * Math.tan(d / 2 * DEG) + gs * 3 * Math.min(1, d / 30), 0.8 * Math.min(this.leg.m, n.m));
  }
  /** Position on the plan. xtk + = right of the leg. toGoNm: along the plan to the threshold. ete: seconds. */
  where(X, Z, gs = 0) {
    const L = this.leg, c = Math.cos(L.crs * DEG), s = Math.sin(L.crs * DEG), dx = L.to.X - X, dz = Z - L.to.Z;   // dx east, dz north
    const left = dx * s + dz * c, xtk = dz * s - dx * c;
    const toGo = Math.max(0, left) + L.after;
    return { id: L.to.id, dtk: L.crs, brg: bearing(X, Z, L.to.X, L.to.Z), distNm: Math.hypot(dx, dz) / NM, leftM: left, xtk, xtkNm: xtk / NM, toGoNm: toGo / NM, ete: gs > 5 ? toGo / gs : null, eteNext: gs > 5 ? Math.max(0, left) / gs : null };
  }
  /** Goes to the next leg at the right moment. True when it changed. */
  sequence(X, Z, gs, bank) {
    if (this.last) return false;
    if (this.where(X, Z).leftM > this.turnLead(gs, bank)) return false;
    this.i++; return true;
  }
  /** From here straight to point k (ATC "direct to", or the GPS direct-to key). */
  directTo(k, X, Z) {
    const to = this.pts[k], here = { id: 'PPOS', X, Z };
    this.pts = [...this.pts.slice(0, k), here, ...this.pts.slice(k)]; this.i = k + 1;
    const o = new FlightPlan({ ...this.route, points: this.pts }); this.legs = o.legs; this.totalNm = o.totalNm;
    return to;
  }
}

/**
 * Lateral guidance: the true heading to fly. Same law as the localizer mode of autopilot.js, for any leg.
 * The autopilot turns it into bank: err = wrap180(hdgToLocal(frame, steer(...)) - ac.hdg).
 */
export function steer(plan, X, Z, gs, hdgTrue, trkTrue) {
  const w = plan.where(X, Z), Lk = Math.max(350, gs * 13);
  const cut = clamp(Math.atan2(w.xtk, Lk) / DEG, -40, 40), drift = gs > 10 ? wrap180(hdgTrue - trkTrue) : 0;
  return wrap360(w.dtk - cut + drift);
}

// ---------------------------------------------------------------------------- vertical profile
const FT_PER_NM = NM / FT * Math.tan(3 * DEG);   // 318 ft for each nautical mile: a 3 degree path
/**
 * The descent path backwards from the end of the plan. Practice: 3 degrees, and 1 nm level for each 10 kt of speed to lose.
 * fast = descent speed, slow = speed at the first approach point. Gives { tod (nm to go), alt(nmToGo), first: [nm to go, feet] of the first approach point }.
 */
export function descentProfile(plan, cruiseFt, { fast = 250, slow = 210 } = {}) {
  const P = [];   // [nm to go, feet], from the runway outwards
  const cum = plan.legs.map((l) => l.after / NM);
  let k = plan.pts.findLastIndex((p) => p.alt?.at !== undefined && !p.rwy);
  let d = 0, h = plan.pts.at(-1).elevFt + 50;
  P.push([0, h]);
  const level = (nm) => { if (nm > 0) P.push([d += nm, h]); }, climbTo = (alt) => { if (alt > h) { P.push([d += (alt - h) / FT_PER_NM, alt]); h = alt; } };
  const first = [cum[k - 1], plan.pts[k].alt.at];   // the first approach point: level from there to the 3 degree path of the landing
  climbTo(first[1]); level(first[0] - d);
  level((Math.min(250, fast) - slow) / 10);
  for (let j = k - 1; j > 0 && h < cruiseFt; j--) {
    const at = cum[j - 1], c = plan.pts[j].alt; if (!c) continue;
    const lid = c.max ?? c.at ?? Infinity, floor = c.min ?? c.at ?? 0, free = h + (at - d) * FT_PER_NM;   // free: a plain 3 degree path at that point
    if (free > lid) { climbTo(lid); if (at > d) P.push([d = at, h]); }
    else if (floor > free && at > d) P.push([d = at, h = Math.min(cruiseFt, floor)]);   // the point asks for more height: steeper from here
  }
  if (cruiseFt > 10000 && fast > 250 && h <= 10000) { climbTo(10000); level((fast - 250) / 10); }
  climbTo(cruiseFt);
  const alt = (nm) => { if (nm >= P.at(-1)[0]) return cruiseFt; if (nm <= P[0][0]) return P[0][1]; const i = P.findIndex((p) => p[0] >= nm), [a, u] = P[i - 1], [b, v] = P[i]; return b === a ? v : u + (v - u) * (nm - a) / (b - a); };
  return { tod: P.at(-1)[0], alt, first, points: P };
}

// ---------------------------------------------------------------------------- altimeter
/** What the altimeter shows. set = pressure in the window (hPa), qnh = real pressure. About 27 ft for each hPa. */
export const indicatedFt = (altFt, set, qnh) => altFt + (set - qnh) * 27.3;
export const TRANSITION_FT = 10000;   // above it: standard setting 1013 (assumed value, each country has its own)

// ---------------------------------------------------------------------------- time acceleration
/** q: { apOn, nav, vert, altErr, vs, roll, warn, turbulence, atcBusy, todNm, nextTurnS, gs, ok }. Gives { max, why }. The clock and the fuel run faster too. */
export function accelLimit(q) {
  const no = (why) => ({ max: 1, why });
  if (q.warn) return no('Warning active');
  if (q.ok === false) return no('Not in this flight');
  if (!q.apOn || !q.nav) return no('Autopilot must follow the route');
  if (q.vert !== 'ALT' || Math.abs(q.altErr) > 100 || Math.abs(q.vs) > 200) return no('Level flight only');
  if (Math.abs(q.roll) > 5) return no('Turn in progress');
  if (q.turbulence > 0.3) return no('Rough air');
  if (q.atcBusy) return no('Answer the radio');
  if (q.todNm < 0) return no('Descent has started');
  const left = q.todNm * NM / Math.max(q.gs, 1);   // simulated seconds to the top of descent
  if (left < 120) return no('Top of descent is near');
  if (q.nextTurnS < 20) return no('Turn is near');
  const s = Math.min(left - 120, q.nextTurnS - 20);   // at least 5 real seconds at the higher speed, or it is not worth it
  return { max: s > 40 ? 8 : s > 20 ? 4 : s > 10 ? 2 : 1, why: s > 40 ? '' : left - 120 < q.nextTurnS - 20 ? 'Top of descent is near' : 'Turn is near' };
}
