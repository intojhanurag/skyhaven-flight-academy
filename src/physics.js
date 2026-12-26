// Flight dynamics: 6 degrees of freedom rigid body, real aerodynamic coefficients,
// spring-damper landing gear, engines, fuel, systems, failures. Pure maths, no THREE,
// so the same code runs in the browser and in the Node self-check.
//
// Internal frame: NED (north, east, down). World frame for everyone else:
//   x = east, y = up, z = south  ->  n = -z, e = x, d = -y.
// Body axes: x forward, y right, z down.
import { AIRCRAFT, KT, FT, G, DEG } from './aircraft-data.js';
import { groundHeight, isWater, terrainHeight, MSL_OFFSET } from './terrain.js';
import { AIRPORT, surfaceAt, buildingHeightAt } from './airport.js';

const H = 1 / 240;           // physics sub-step, seconds
const RHO0 = 1.225;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const toward = (v, target, maxStep) => (Math.abs(target - v) <= maxStep ? target : v + Math.sign(target - v) * maxStep);
export const wrap180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
export const wrap360 = (d) => ((d % 360) + 360) % 360;

/** International Standard Atmosphere. h in metres above sea level. */
export function atmosphere(h, tempOffset = 0) {
  const hc = clamp(h, -500, 20000);
  let T, rho;
  if (hc < 11000) {
    T = 288.15 - 0.0065 * hc;
    rho = RHO0 * Math.pow(T / 288.15, 4.256);
  } else {
    T = 216.65;
    rho = 0.3639 * Math.exp(-(hc - 11000) / 6341.6);
  }
  return { rho, T: T + tempOffset, a: Math.sqrt(1.4 * 287.05 * T) };
}

/**
 * What an impact does. One table for all limits. Speeds in m/s; v = speed at right angles to the surface.
 * Sources: REALISM = .work/scout2/REALISM.md. FAR = US certification rules 14 CFR, quoted from memory: check them before you show them to a player.
 * "model" = our own value, chosen so that the known accidents come out right. Never print a "model" value as real data.
 *  - gear collapse: aircraft-data limits.crashVS (A320 1100 fpm = 5.6 m/s, about 5 g; the rule asks for 10 ft/s = 3 m/s normal, 12 ft/s without failure: FAR 25.473, 25.723)
 */
export const IMPACT = {
  a320: {
    tankG: 5,            // main gear breaks at more than this peak g: it goes up through the wing tank (REALISM 1.1, Aeroflot 1492)
    scrape: 3.2,         // body, pod or wing touches slower than this: sparks and smoke, tanks stay closed (REALISM 1.1, LOT 16; value: model, about the 10 ft/s of the gear rule)
    crush: 6.1,          // 20 ft/s: the body breaks and both tanks open (model)
    fatal: 10.7,         // 35 ft/s: the speed change of the seat test, FAR 25.562. Above it: not survivable
    fatalKt: 200,        // body contact faster than this with more than a scrape: not survivable (model)
    seatDv: 13.4,        // 44 ft/s forward: seat test FAR 25.562. A larger speed change in a collision is not survivable
    gearAbs: 3.66,       // 12 ft/s: what the gear takes before it breaks, FAR 25.723
    softNose: 25, softMain: 40,   // rolling on soft ground faster than this: nose leg / main legs break backwards, tanks stay closed (model; REALISM 1.1 "gear can break")
    ditchMax: 6.1,       // controlled ditching: 1.07 (3.5 ft/s) = test value, 3.81 (12.5 ft/s) broke the rear floor of US Airways 1549 (REALISM 3.1); above 6.1 the body breaks (model)
    fuelMin: 60,         // kg: less fuel than this does not feed a fire (model)
  },
  c172: {
    tankG: 99,           // the tanks are in the high wing, the gear cannot reach them
    scrape: 3.2, crush: 6.1, fatal: 9.4,   // 31 ft/s: seat test for small aircraft, FAR 23.562
    fatalKt: 110, seatDv: 12.8, gearAbs: 3.1, softNose: 99, softMain: 99, ditchMax: 3.15, fuelMin: 3,
  },
};
// A ditched aircraft floats on four points. draft: metres of the body under water at first; it gains `sink` metres each second (water comes in) up to `max`. deep: this point lies deeper.
// Model values: an A320 floats low, about level, tail slightly lower (US Airways 1549); a high-wing Cessna goes nose down until the wing lies on the water.
const FLOAT = {
  a320: { z: 1.65, x: 9, y: 6, fore: 1, aft: 1.25, draft: 1.1, sink: 1 / 900, max: 2.6 },
  c172: { z: 0.6, x: 2, y: 3, fore: 1.2, aft: 0.85, draft: 0.5, sink: 1 / 150, max: 1.6 },
};
// Carbon brakes of the A320, one value for each side. heat: J for 1 degree. ECAM shows BRAKES HOT above 300 degrees (Airbus). plugs and fire: model values.
const BRAKE = { heat: 1.1e5, hot: 300, plugs: 600, plugsAfter: 180, fire: 800, cool: 1500 };
const TAXI_HIT = 30 * KT;   // slower than this a collision is a taxi contact: bent metal, no fire (model)
const PART = { nose: 'fuselage', belly: 'fuselage', bellyAft: 'fuselage', tail: 'tail', engineL: 'leftEngine', engineR: 'rightEngine', wingtipL: 'leftWing', wingtipR: 'rightWing' };
const GEAR = ['noseGear', 'leftGear', 'rightGear'];

// ---------------------------------------------------------------------------- Weather
export class Weather {
  constructor(o = {}) {
    this.windDir = 90;       // degrees the wind comes FROM
    this.windKt = 5;
    this.gustKt = 0;         // extra knots in gusts
    this.turbulence = 0;     // 0..1
    this.shear = null;       // microburst { x, z, radius, strength (m/s) }
    this.qnh = 1013;         // hPa, pressure at sea level
    this.tempC = 15;         // at the airport
    this.rain = 0;           // 0..1
    this.icing = false;      // ice builds in cloud / rain when cold
    this.visibility = 30000;
    this.cloudCover = 0.2;
    this.cloudBase = 1400;
    this.cloudTop = 2000;
    this.lightning = false;
    this.grip = null;        // braking friction of a wet runway, 0..1 (null: normal wet value). Low = standing water
    this.bump = null;        // one hard vertical gust pair { t0, T, up, down } (s, s, m/s): clear-air or wake turbulence
    this.hour = 14;
    Object.assign(this, o);
  }
  get wet() { return this.rain > 0.25; }

  /** Wind vector in NED m/s at a world position. t = time in seconds. */
  windAt(x, y, z, t, out) {
    const hAgl = Math.max(0, y);
    const grad = clamp(0.55 + 0.45 * (hAgl / 120), 0.55, 1) * (1 + clamp((hAgl - 300) / 6000, 0, 1));
    const gust = this.gustKt * (0.5 + 0.5 * Math.sin(t * 0.31) * Math.sin(t * 0.127 + 1.1)) * (Math.sin(t * 0.83) > -0.3 ? 1 : 0.3);
    const spd = (this.windKt + gust) * KT * grad;
    const dir = (this.windDir + 6 * Math.sin(t * 0.09) * Math.min(1, this.gustKt / 8)) * DEG;
    let wn = -spd * Math.cos(dir), we = -spd * Math.sin(dir), wd = 0;
    if (this.turbulence > 0) {
      const s = this.turbulence * 5.5 * clamp(0.4 + hAgl / 200, 0.4, 1);
      const px = x * 0.004, pz = z * 0.004;
      wn += s * (Math.sin(t * 1.7 + px) * 0.5 + Math.sin(t * 3.9 + 1.3 + pz) * 0.3 + Math.sin(t * 0.63 + 2.1) * 0.4);
      we += s * (Math.sin(t * 1.3 + 4.0 + pz) * 0.5 + Math.sin(t * 4.3 + px) * 0.3 + Math.sin(t * 0.71 + 0.4) * 0.4);
      wd += s * 0.8 * (Math.sin(t * 2.1 + 0.9 + px) * 0.5 + Math.sin(t * 5.1 + 2.2) * 0.3 + Math.sin(t * 0.9 + pz) * 0.4);
    }
    if (this.shear) {
      const m = this.shear;
      const dx = x - m.x, dz = z - m.z;
      const r = Math.hypot(dx, dz) || 1;
      const k = r / m.radius;
      if (k < 3.5) {
        const down = m.strength * Math.exp(-k * k) * clamp(hAgl / 250, 0, 1);
        const out2 = m.strength * 1.5 * k * Math.exp(0.5 * (1 - k * k)) * clamp(1 - hAgl / 900, 0, 1);
        wd += down;
        we += out2 * (dx / r);
        wn += out2 * (-dz / r);
      }
    }
    if (this.bump && t > this.bump.t0 && t < this.bump.t0 + this.bump.T) { const b = this.bump, k = Math.sin(2 * Math.PI * (t - b.t0) / b.T); wd -= k * (k > 0 ? b.up : b.down); }
    out[0] = wn; out[1] = we; out[2] = wd;
    return out;
  }
}

// ---------------------------------------------------------------------------- Aircraft
export class Aircraft {
  constructor(type) {
    this.type = type;
    this.spec = AIRCRAFT[type];
    const s = this.spec;
    this.pos = [0, 0, 0];          // NED
    this.vel = [0, 0, 0];          // NED m/s
    this.q = [1, 0, 0, 0];         // body -> NED, [w, x, y, z]
    this.w = [0, 0, 0];            // body rates p, q, r (rad/s)
    this.R = new Float64Array(9);

    // Pilot controls (inputs).
    this.ctl = {
      pitch: 0, roll: 0, yaw: 0,   // stick / yoke / pedals, -1..1
      throttle: 0,                 // 0..1
      reverse: 0,                  // 0..1 (jet, on the ground only)
      brake: 0, parkBrake: true,
      flapIndex: 0, gearDown: true,
      speedbrake: 0, spoilersArmed: false,
      trim: 0,                     // -1..1, + = nose up
      starter: false,              // C172 key held in START
    };
    // Surface commands after the control law, and real surface positions.
    this.cmd = { elevator: 0, aileron: 0, rudder: 0 };
    this.surf = { elevator: 0, aileron: 0, rudder: 0, flapPos: 0, gearPos: 1, spoilerPos: 0, reversePos: 0, steer: 0 };
    this.external = false;         // true: autopilot / AI pilot writes this.cmd directly
    this.autoRudder = true;        // C172 turn-coordination assist
    this.autotrim = false;         // autopilot trims for you

    this.sys = {
      battery: false, alternator: false, avionics: false, fuelPump: false,
      mixture: false, magnetos: false,          // C172
      apu: false, engMaster: [false, false],    // A320
      fireBtn: [false, false], agent: [false, false],
      pitotHeat: false, antiIce: false, seatbelts: false, masks: false,
      autobrake: 'OFF',
      lights: { beacon: false, nav: false, strobe: false, landing: false, taxi: false },
      xpdr: type === 'c172' ? '7000' : '2000',
      fuelSel: 'BOTH', fuelShutoff: false, magSel: 'BOTH' /* L | R | BOTH, with magnetos ON */, altStatic: false,   // C172
      com2: false, gravityGear: false,          // second radio; A320 gravity extension crank
    };
    this.apuT = 0;
    this.batteryCharge = 1;

    this.engines = s.engines.map(() => ({
      running: false, starting: false, startT: 0, failed: false, fire: false, n: 0,
      thrust: 0, n1: 0, n2: 0, egt: 15, ff: 0, oilP: 0, oilT: 15, rpm: 0, extinguished: false, smoke: false, rough: 0, relight: 0, oilLeft: 1,
    }));
    this.tanks = type === 'c172' ? [0, 0] : null;   // C172: left and right wing tank, kg. fuelKg is always the total
    this.fuelKg = s.fuelStartKg;
    this.door = 0;                 // C172 cabin door: 0 shut .. 1 open against the airflow
    this.baro = 1013;              // hPa in the altimeter window. The altimeter is right when this is the QNH of the weather (1013 when the weather has none)
    this.copilot = null;           // { pitch, roll }: the other side-stick adds this to yours until you take priority (Z)
    this.fuelLeak = 0;

    // Failures that scenarios can switch on.
    this.fail = {
      flapsJam: false, gearStuck: null /* null | 'all' | 'nose' */, hydraulics: false,
      pitotBlocked: false, fbw: null /* null | 'alternate' | 'direct' */, alternator: false,
      elevatorJam: false,
      magneto: null /* null | 'L' | 'R': fires at the wrong time */, static: false, gyro: false, door: false,
      radio: null /* null | 'com1' | 'all' */, oil: null /* index of the engine that loses its oil */,
    };
    this.damage = { gear: [false, false, false], flaps: false, tailstrike: false, hard: false, scrape: false, wing: false, pod: false, tyre: false };
    this.ice = 0;

    this.events = [];
    this.crashed = false; this.crashReason = '';
    this.ditched = false;
    this._noWreck();
    this.t = 0;
    this.airTime = 0; this.groundTime = 0;
    this.gearComp = [0, 0, 0]; this.gearWow = [false, false, false];
    this.wheelRot = 0; this.propAngle = 0;
    this._loop = { iq: 0, thetaT: 0, phiT: 0, flightT: 0, stallDir: 1, overG: 0, overV: 0, overFlap: 0, pitotIas: 0, pitotAlt: 0, pitotWas: false, lastTouch: -10 };
    this._wind = [0, 0, 0];
    this._contactWas = {};
    this._setupGear();
    this._derive0();
    this.placeOnGround(0, 0, 90);
  }

  // ------------------------------------------------------------ setup helpers
  _setupGear() {
    const s = this.spec, g = s.gear;
    const m = s.mass + s.fuelStartKg;
    const xn = g.nose[0], xm = -g.left[0];
    const W = m * G;
    const Nn = W * xm / (xn + xm), Nm = W * xn / (2 * (xn + xm));
    const mk = (N) => {
      const k = N / g.staticDefl;
      return { k, c: 2 * g.damping * Math.sqrt(k * (N / G)) };
    };
    this.struts = [
      { p: g.nose, ...mk(Nn), brake: false, steer: true },
      { p: g.left, ...mk(Nm), brake: true, steer: false },
      { p: g.right, ...mk(Nm), brake: true, steer: false },
    ];
    this.bodyK = W / 0.15;
    this.bodyC = 1.2 * Math.sqrt(this.bodyK * m);
    const F = FLOAT[this.type]; this.floats = [{ name: 'nose', p: [F.x, 0, F.z], deep: F.fore }, { name: 'tail', p: [-F.x, 0, F.z], deep: F.aft }, { name: 'wingtipL', p: [0, -F.y, F.z], deep: 1 }, { name: 'wingtipR', p: [0, F.y, F.z], deep: 1 }];
  }

  /** No accident: also the state after the aircraft is put in a new place. */
  _noWreck() {
    this.wreck = null;             // { kind, fire, tankOpen, survivable, t0, stoppedAt } after an accident or an abnormal landing
    this.dead = false;             // the simulation of this aircraft has ended (not survivable). crashed && !dead: it still slides, or falls
    this.contact = { points: [], slideKt: 0, stopped: true };
    this._hits = []; this._break = null; this._pinned = false; this._wingGone = 0; this._stopT = 0; this._ptN = 0; this._hitIds = new Set(); this._offT = -9; this._lift = 1; this.brakeT = [15, 15]; this._bk = { t: 0, hot: false, fire: false }; this._wetT = 0;
  }

  _derive0() {
    Object.assign(this, {
      tas: 0, ias: 0, iasInd: 0, altInd: 0, vsInd: 0, pitchInd: 0, rollInd: 0, hdgInd: 90, gs: 0, alpha: 0, beta: 0, pitch: 0, roll: 0, hdg: 90, track: 90,
      vs: 0, altFt: 0, agl: 0, ra: 0, nz: 1, ny: 0, mach: 0, qbar: 0, rho: RHO0, onGround: true,
      stallWarn: false, stalled: false, turnRate: 0, accelKt: 0, surface: 'apron', thrustTotal: 0,
      law: 'ground', aFloor: false, stallSigma: 0,
    });
  }

  /** Fuel on board. The C172 keeps it in two tanks: a new total goes half to each. */
  get fuelKg() { return this.tanks ? this.tanks[0] + this.tanks[1] : this._fuel; }
  set fuelKg(v) { if (this.tanks) this.tanks = [v / 2, v / 2]; else this._fuel = v; }
  /** Fuel that can reach the engine now. */
  get fuelFeed() { const y = this.sys, T = this.tanks; return !T ? this._fuel : y.fuelShutoff ? 0 : y.fuelSel === 'L' ? T[0] : y.fuelSel === 'R' ? T[1] : T[0] + T[1]; }
  _burn(kg) {
    if (!this.tanks) { this._fuel = Math.max(0, this._fuel - kg); return; }
    const T = this.tanks, sel = this.sys.fuelSel; let L = sel === 'L' ? kg : sel === 'R' ? 0 : kg / 2, R = kg - L;
    if (sel === 'BOTH') { if (T[0] < L) { R += L - T[0]; L = T[0]; } else if (T[1] < R) { L += R - T[1]; R = T[1]; } }
    T[0] = Math.max(0, T[0] - L); T[1] = Math.max(0, T[1] - R);
  }
  /** Can this aircraft talk on the radio? */
  get radioOK() { return this.batteryCharge > 0 && (!this.fail.radio || (this.fail.radio === 'com1' && this.sys.com2)); }
  get x() { return this.pos[1]; }
  get y() { return -this.pos[2]; }
  get z() { return -this.pos[0]; }
  get mass() { return this.spec.mass + this.fuelKg + this.ice * this.spec.mass * 0.03; }
  get powered() {
    if (this.batteryCharge <= 0) return false;
    return this.sys.battery && (this.type === 'c172' ? this.sys.avionics : true);
  }
  /** Share of the normal in-flight load that the battery of the C172 has to carry: switch things off and it lasts longer (model). */
  get elecLoad() { if (this.type !== 'c172') return 1; const y = this.sys, L = y.lights; return 0.05 + (y.avionics ? 0.25 : 0) + (L.landing ? 0.2 : 0) + (y.pitotHeat ? 0.2 : 0) + (y.fuelPump ? 0.1 : 0) + (L.taxi ? 0.15 : 0) + (L.strobe ? 0.08 : 0) + (L.beacon ? 0.07 : 0) + (L.nav ? 0.05 : 0); }
  get apuAvail() { return this.apuT >= 6; }
  get flapFrac() { return this.surf.flapPos / (this.spec.flaps.length - 1); }
/** Largest nose wheel angle (rad) at this ground speed: full pedal gives at most ~0.25 g sideways, so a held key cannot roll the aircraft over. */
  get steerMax() { const g = this.spec.gear, v2 = this.vel[0] ** 2 + this.vel[1] ** 2; return Math.min(g.steerMaxDeg * DEG, Math.atan(2.4 * (g.nose[0] - g.left[0]) / Math.max(v2, 1e-3))); }
  get anyEngine() { return this.engines.some((e) => e.running); }

  setEuler(rollDeg, pitchDeg, hdgDeg) {
    const f = rollDeg * DEG / 2, t = pitchDeg * DEG / 2, p = hdgDeg * DEG / 2;
    const cf = Math.cos(f), sf = Math.sin(f), ct = Math.cos(t), st = Math.sin(t), cp = Math.cos(p), sp = Math.sin(p);
    this.q = [cf * ct * cp + sf * st * sp, sf * ct * cp - cf * st * sp, cf * st * cp + sf * ct * sp, cf * ct * sp - sf * st * cp];
    this._updateR();
  }

  _updateR() {
    const [w, x, y, z] = this.q, R = this.R;
    R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y);
    R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x);
    R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y);
  }

  /** Park on the ground at world x,z with the nose on hdg. */
  placeOnGround(x, z, hdg) {
    const s = this.spec;
    const gy = groundHeight(x, z);
    this.pos = [-z, x, -(gy + s.cgHeight)];
    this.vel = [0, 0, 0]; this.w = [0, 0, 0];
    this.setEuler(0, 0, hdg);
    this.surf.gearPos = 1; this.ctl.gearDown = true;
    this.crashed = false; this.crashReason = ''; this.ditched = false; this._noWreck();
    this.airTime = 0; this.groundTime = 5;
    this._loop.iq = 0;
    this._derive(null);
  }

  /** Start in the air, trimmed for level flight. altFt = feet above sea level. */
  placeInAir(x, z, altFt, hdg, iasKt, o = {}) {
    const s = this.spec, a = s.aero;
    const y = altFt * FT - MSL_OFFSET;
    this.pos = [-z, x, -y];
    const atm = atmosphere(y + MSL_OFFSET);
    const V = iasKt * KT / Math.sqrt(atm.rho / RHO0);
    this.ctl.flapIndex = o.flapIndex ?? 0;
    this.surf.flapPos = this.ctl.flapIndex;
    this.ctl.gearDown = s.gear.retractable ? !!o.gearDown : true;
    this.surf.gearPos = this.ctl.gearDown ? 1 : 0;
    this.onGround = false;
    const fl = s.flaps[this.ctl.flapIndex];
    const qb = 0.5 * atm.rho * V * V;
    const CL = this.mass * G / (qb * s.S);
    const alpha = clamp((CL - a.CL0 - fl.dCL) / a.CLa, -0.1, 0.25);
    const gamma = Math.asin(clamp((o.vsFpm || 0) * FT / 60 / V, -0.3, 0.3));
    this.setEuler(0, (alpha + gamma) / DEG, hdg);
    const ch = Math.cos(hdg * DEG), sh = Math.sin(hdg * DEG);
    this.vel = [V * Math.cos(gamma) * ch, V * Math.cos(gamma) * sh, -V * Math.sin(gamma)];
    this.w = [0, 0, 0];
    const cm = a.Cm0 + a.Cma * alpha + a.CmFlap * this.flapFrac;
    this.ctl.trim = clamp(-cm / a.CmTrim, -1, 1);
    const CD = a.CD0 + fl.dCD + a.k * CL * CL + a.CDgear * this.surf.gearPos;
    const drag = qb * s.S * CD + this.mass * G * Math.sin(gamma);
    this.readyToFly();
    const avail = this._maxThrust(V, atm.rho) * this.engines.length;
    const idle = s.idleFrac;
    const nfrac = clamp(drag / avail, idle, 1);
    this.ctl.throttle = clamp((nfrac - idle) / (1 - idle), 0, 1);
    for (const e of this.engines) e.n = nfrac;
    this.ctl.parkBrake = false;
    this.crashed = false; this.ditched = false; this._noWreck();
    this.airTime = 10; this.groundTime = 0;
    this._loop.iq = 0; this._loop.flightT = 5;
    this._derive(null);
    this._loop.thetaT = this.pitch; this._loop.phiT = 0;
  }

  /** Everything off, as you find the aircraft at the stand. */
  coldAndDark() {
    const y = this.sys;
    Object.assign(y, { battery: false, alternator: false, avionics: false, fuelPump: false, mixture: false, magnetos: false, apu: false, pitotHeat: false, antiIce: false, seatbelts: false, masks: false, autobrake: 'OFF' });
    Object.assign(y, { fuelSel: 'BOTH', fuelShutoff: false, magSel: 'BOTH', altStatic: false, com2: false, gravityGear: false });
    y.engMaster = [false, false]; y.fireBtn = [false, false]; y.agent = [false, false];
    for (const k in y.lights) y.lights[k] = false;
    for (const e of this.engines) Object.assign(e, { running: false, starting: false, startT: 0, n: 0, failed: false, fire: false, smoke: false, extinguished: false });
    this.apuT = 0;
    this.ctl.throttle = 0; this.ctl.parkBrake = true; this.ctl.flapIndex = 0; this.surf.flapPos = 0;
  }

  /** Engines running, systems on. */
  readyToFly() {
    const y = this.sys;
    Object.assign(y, { battery: true, alternator: true, avionics: true, fuelPump: true, mixture: true, magnetos: true, apu: false, pitotHeat: true, seatbelts: true });
    y.engMaster = [true, true];
    Object.assign(y.lights, { beacon: true, nav: true, strobe: true, landing: true, taxi: false });
    for (const e of this.engines) Object.assign(e, { running: true, starting: false, failed: false, fire: false, n: this.spec.idleFrac });
  }

  _maxThrust(V, rho) {
    const s = this.spec, sig = rho / RHO0;
    if (s.engineType === 'prop') return Math.max(0, s.thrust.static - s.thrust.slope * V) * Math.pow(sig, 1.2);
    return s.maxThrust * Math.pow(sig, 0.75) * clamp(1 - 0.002 * V, 0.45, 1);
  }

  /** The flight is over: no control any more. In the air the aircraft falls until it hits something; on the ground this ends the simulation. */
  crash(reason) {
    if (this.crashed) return;
    this._crashed(reason);
    const wing = /wing|structur/i.test(reason);
    if (this.onGround) {   // a wing that burns through on the ground is a fuel fire, not an explosion
      this.wreck = { kind: this.wreck?.kind || 'high-energy', fire: wing && this.fuelKg > 0 ? { where: 'left', kind: 'pool' } : null, tankOpen: wing ? 'left' : null, survivable: wing, t0: this.t, stoppedAt: null };
      this.dead = !wing; return;
    }
    if (wing) this._wingGone = this.roll < 0 ? -1 : 1;
    this.wreck = { kind: 'high-energy', fire: wing && this.fuelKg > 0 ? { where: this._wingGone < 0 ? 'left' : 'right', kind: 'trail' } : null, tankOpen: wing ? (this._wingGone < 0 ? 'left' : 'right') : null, survivable: false, t0: this.t, stoppedAt: null };
  }
  /** The 'crash' event: once for each accident. */
  _crashed(reason) {
    if (this.crashed) return;
    this.crashed = true; this.crashReason = reason;
    this.events.push({ type: 'crash', reason });
  }

  // ------------------------------------------------------------ impacts
  /** Peak g of an impact that the gear and body springs cannot show: speed v stopped in the crush distance d (model). */
  _crushG(v) { const d = 0.5 + 0.05 * v; return Math.min(50, 1 + v * v / (2 * d * G)); }

  /** Fire needs an open tank with fuel, and sparks or something hot (REALISM 1.1). */
  _fire(tankOpen, kind, surface) {
    if (!tankOpen || this.fuelKg < IMPACT[this.type].fuelMin) return null;
    const metal = surface !== 'grass' && surface !== 'water' && this.gs > 5, hot = this.engines.some((e) => e.running || e.fire || e.egt > 250);
    return metal || hot ? { where: tankOpen, kind } : null;
  }

  /**
   * Records one impact. o: { fpm, v, g, parts, surface, severity, tankOpen, fire, survivable, wait }.
   * wait: seconds until the event goes out, so that g is the peak of this impact.
   */
  _impact(kind, o) {
    const e = {
      type: 'impact', kind, severity: clamp(o.severity || 0, 0, 1), speedKt: Math.hypot(this.vel[0], this.vel[1]) / KT, vsFpm: o.fpm || 0, g: Math.max(o.g || 0, this.nz),
      pos: { x: this.x, y: this.y, z: this.z }, hdg: this.hdg, surface: o.surface || 'terrain', parts: o.parts || [], tankOpen: o.tankOpen || null, fire: o.fire || null,
      survivable: o.survivable !== false, sliding: o.survivable !== false && Math.hypot(this.vel[0], this.vel[1]) > 1,
    };
    if (o.wait) this._hits.push({ e, until: this.t + o.wait }); else this.events.push(e);
    return e;
  }

  /** The aircraft cannot continue normally (belly landing, broken gear, off the runway ...). A worse impact replaces a smaller one. */
  _setWreck(e, kind = e.kind) {
    const w = this.wreck;
    if (!w) this.wreck = { kind, fire: e.fire && { ...e.fire }, tankOpen: e.tankOpen, survivable: e.survivable, t0: this.t, stoppedAt: null };
    else {
      if (!e.survivable || !w.survivable || e.fire || ['overrun', 'veer-off'].includes(w.kind)) w.kind = kind;
      w.fire = e.fire ? { ...e.fire } : w.fire; w.tankOpen = e.tankOpen || w.tankOpen; w.survivable = w.survivable && e.survivable; w.stoppedAt = null;
    }
  }

  /** Too much energy: nobody can live through this. The simulation ends here. */
  _highEnergy(reason, o) {
    const f = o.surface === 'water' ? null : this._fire('both', this.type === 'a320' || Math.hypot(...this.vel) > 45 ? 'fireball' : 'pool', 'terrain');
    if (f) f.where = 'all';
    for (const h of this._hits.splice(0)) this.events.push(h.e);
    const e = this._impact(o.kind || 'high-energy', { parts: ['fuselage', 'leftWing', 'rightWing'], tankOpen: 'both', ...o, severity: 1, g: this._crushG(o.v), fire: f, survivable: false });
    this._setWreck(e); this.wreck.stoppedAt = this.t;
    this._crashed(reason); this.dead = true;
  }

  /** Hits another aircraft or a building. o: { what: 'aircraft' | 'building', reason, id, vx, vz (its speed, world), mass (kg), x, z }. */
  collide(o) {
    if (this.dead || this._pinned || this._hitIds.has(o.id)) return;
    this._hitIds.add(o.id);
    const lim = IMPACT[this.type], v = Math.hypot(this.vel[1] - (o.vx || 0), -this.vel[0] - (o.vz || 0), this.onGround ? 0 : this.vel[2]);
    const dv = v * (o.what === 'building' ? 1 : (o.mass || this.mass) / ((o.mass || this.mass) + this.mass));
    // which side: the other one is on the right or on the left of the nose
    const b = o.x === undefined ? 0 : wrap180(Math.atan2(o.x - this.x, this.z - o.z) / DEG - this.hdg), side = b < 0 ? 'left' : 'right';
    if (v < TAXI_HIT && this.onGround) {
      const e = this._impact('taxi-contact', { v, severity: 0.05 + 0.35 * v / TAXI_HIT, parts: Math.abs(b) < 25 && this.type === 'c172' ? ['fuselage'] : [side + 'Wing'], surface: o.what });
      this._setWreck(e); this.damage.wing = true;
      this.vel = [0, 0, 0]; this.w = [0, 0, 0]; this._pinned = true;
      return this._crashed(o.reason);
    }
    if (dv > lim.seatDv || (!this.onGround && o.what === 'building')) return this._highEnergy(o.reason, { kind: 'collision', v: dv, surface: o.what });
    const e = this._impact('collision', { v: dv, g: this._crushG(dv), severity: 0.4 + 0.5 * dv / lim.seatDv, parts: [side + 'Wing', side + 'Engine'], tankOpen: side, fire: this._fire(side, 'fireball', 'runway'), surface: o.what });
    this._setWreck(e); this.damage.wing = true;
    if (this.type === 'a320') this.engines[side === 'left' ? 0 : 1].failed = true;
    for (const i of [0, 1]) this.vel[i] *= Math.max(0, 1 - dv / Math.max(v, 1));
    this._crashed(o.reason);
  }

  /** The gear that took more than its limit breaks, a moment after the contact (peak load). */
  _collapse() {
    const b = this._break, lim = IMPACT[this.type]; this._break = null;
    for (const i of b.idx) this.damage.gear[i] = true;
    const L = b.idx.includes(1), R = b.idx.includes(2), v = b.fpm * FT / 60, broken = Math.sqrt(Math.max(0, v * v - lim.gearAbs ** 2)) > lim.crush;
    const tank = broken ? 'both' : b.g > lim.tankG && (L || R) ? (L && R ? 'both' : L ? 'left' : 'right') : null;
    const e = this._impact(broken ? 'high-energy' : 'gear-collapse', {
      fpm: b.fpm, g: b.g, severity: broken ? 0.9 : 0.55 + 0.25 * clamp(b.fpm / this.spec.limits.crashVS - 1, 0, 1), parts: [...b.idx.map((i) => GEAR[i]), ...(broken ? ['fuselage'] : [])],
      surface: b.surface, tankOpen: tank, fire: this._fire(tank, 'trail', b.surface),
    });
    if (L || R) this._lift = 0.6;   // torn flaps, spoilers and a lower nose: it stays down after the bounce (model)
    if (b.idx.includes(0) && this.type === 'c172') this.engines[0].failed = true;   // the propeller hits the ground
    this._setWreck(e);
    this._crashed('Ground impact at ' + Math.round(b.fpm) + ' feet per minute. The landing gear collapsed.');
  }

  // ------------------------------------------------------------ control laws
  /**
   * Inner attitude loop used by the autopilot, the AI pilot and the A320 fly-by-wire.
   * Give a pitch and bank target in degrees. It writes this.cmd.
   */
  flyAttitude(pitchDeg, bankDeg, dt, o = {}) {
    const s = this.spec, a = s.aero;
    const V = Math.max(this.tas, 22);
    const qb = Math.max(this.qbar, 0.5 * RHO0 * 22 * 22 * 0.9);
    const A = qb * s.S * s.c * a.Cmde / s.I[1];
    const B = qb * s.S * s.b * a.Clda / s.I[0];
    const Lp = qb * s.S * s.b * (s.b / (2 * V)) * Math.abs(a.Clp) / s.I[0];
    const jet = s.engineType === 'jet';
    const phi = this.roll * DEG;

    const qMax = (o.qMax ?? (jet ? 4 : 9)) * DEG;
    let qc = clamp(1.6 * (pitchDeg - this.pitch) * DEG, -qMax, qMax);
    if (!this.onGround) qc += (G / V) * Math.sin(phi) * Math.tan(clamp(phi, -1.2, 1.2));
    const e = qc - this.w[1];
    const L = this._loop;
    const sat = Math.abs(this.cmd.elevator) >= 0.999;
    if (!sat || Math.sign(e) !== Math.sign(this.cmd.elevator)) L.iq = clamp(L.iq + 2.2 * e * dt, -0.9 * A, 0.9 * A);
    this.cmd.elevator = clamp((2.6 * e + L.iq) / A, -1, 1);

    const pMax = (o.pMax ?? (jet ? 15 : 22)) * DEG;
    const pc = clamp(2.2 * (bankDeg - this.roll) * DEG, -pMax, pMax);
    this.cmd.aileron = clamp((pc * Lp + 2.2 * (pc - this.w[0])) / B, -1, 1);

    if (o.rudder !== undefined) this.cmd.rudder = o.rudder;
    else this.cmd.rudder = this._coordRudder();

    if (this.autotrim || o.trim) {
      this.ctl.trim = clamp(this.ctl.trim + clamp(this.cmd.elevator, -1, 1) * 0.12 * dt, -1, 1);
    }
  }

  _coordRudder() {
    if (this.onGround) return 0;
    const jet = this.spec.engineType === 'jet';
    const V = Math.max(this.tas, 25);
    const rTurn = (G / V) * Math.tan(clamp(this.roll * DEG, -1.2, 1.2)) * Math.cos(this.pitch * DEG) * Math.cos(this.roll * DEG);
    return clamp((jet ? 4 : 3) * this.beta - (jet ? 3 : 0.5) * (this.w[2] - rTurn), -0.6, 0.6);
  }

  /** Pilot stick -> surface commands. C172 is direct. A320 is fly-by-wire. */
  _manualLaw(dt) {
    const o = this.copilot, c = o ? { ...this.ctl, pitch: clamp(this.ctl.pitch + o.pitch, -1, 1), roll: clamp(this.ctl.roll + o.roll, -1, 1) } : this.ctl, L = this._loop, s = this.spec;
    if (!s.fbw) {
      this.law = 'direct';
      this.cmd.elevator = c.pitch;
      this.cmd.aileron = c.roll;
      this.cmd.rudder = clamp(c.yaw + (this.autoRudder && Math.abs(c.yaw) < 0.05 ? this._coordRudder() : 0), -1, 1);
      return;
    }
    const failLaw = this.fail.fbw || (this.engines.every((e) => !e.running) && !this.onGround ? 'alternate' : null);
    if (this.onGround || L.flightT < 1.0 || failLaw === 'direct') {
      // Ground mode / direct law: stick moves the surfaces directly.
      this.law = failLaw === 'direct' && !this.onGround ? 'direct' : 'ground';
      // Rotation law (as on the newest Airbus types): with take-off thrust and speed, back stick asks for a pitch RATE,
      // 3.5 deg/s at full stick. This protects the long tail from a strike when the stick is pulled too hard.
      const rot = failLaw !== 'direct' && c.throttle > 0.5 && this.ias > 80 && (L.rot || c.pitch > 0.02);
      if (rot) {
        if (!L.rot) { L.rot = true; L.thetaT = this.pitch; L.iq = 0; }
        L.thetaT = clamp(L.thetaT + c.pitch * 3.5 * dt, this.pitch - 3, Math.min(this.pitch + 3, 17.5));
        this.flyAttitude(L.thetaT, 0, dt, {});
      } else { L.rot = false; this.cmd.elevator = c.pitch; L.thetaT = this.pitch; L.iq = 0; }
      this.cmd.aileron = c.roll;
      this.cmd.rudder = clamp(c.yaw + (this.onGround ? 0 : this._coordRudder() * 0.5), -1, 1);
      L.phiT = this.roll;
      return;
    }
    // Normal / alternate law: stick asks for a pitch rate and a roll rate. Hands off = hold attitude.
    const normal = !failLaw;
    L.rot = false;
    this.law = normal ? 'normal' : 'alternate';
    const V = Math.max(this.tas, 40);
    const qRate = Math.min(5, (1.5 * G / V) / DEG);
    L.thetaT += c.pitch * qRate * dt;
    L.phiT += c.roll * 15 * dt;
    // Do not let the target run away from the real attitude.
    L.thetaT = clamp(L.thetaT, this.pitch - 6, this.pitch + 6);
    L.phiT = clamp(L.phiT, this.roll - 12, this.roll + 12);
    this.aFloor = false;
    if (normal) {
      // Bank protection: 67 degrees max, returns to 33 hands-off.
      if (Math.abs(c.roll) < 0.03 && Math.abs(L.phiT) > 33) L.phiT = toward(L.phiT, Math.sign(L.phiT) * 33, 6 * dt);
      L.phiT = clamp(L.phiT, -67, 67);
      // Pitch limits.
      L.thetaT = clamp(L.thetaT, -15, 30);
      // Angle of attack protection.
      const fl = this._flap();
      const aProt = fl.alphaStall - 3.0, aMax = fl.alphaStall - 0.8;
      const aDeg = this.alpha / DEG;
      if (aDeg > aProt) {
        const over = (aDeg - aProt) / (aMax - aProt);
        if (c.pitch > 0) L.thetaT -= c.pitch * qRate * dt * clamp(over, 0, 1);
        if (aDeg > aMax) L.thetaT -= (aDeg - aMax) * 2.5 * dt;
      }
      if (aDeg > aMax - 0.7 && this.ra > 100 && !this.onGround) this.aFloor = true;
      // High speed protection.
      if (this.ias > s.limits.vmo + 6) L.thetaT += 1.2 * dt;
    }
    this.flyAttitude(L.thetaT, L.phiT, dt, { trim: true });
    this.cmd.rudder = clamp(this.cmd.rudder + c.yaw, -1, 1);
  }

  _flap() {
    const fl = this.spec.flaps, p = clamp(this.surf.flapPos, 0, fl.length - 1);
    const i = Math.min(fl.length - 2, Math.floor(p)), f = p - i;
    const a = fl[i], b = fl[i + 1];
    return { dCL: lerp(a.dCL, b.dCL, f), dCD: lerp(a.dCD, b.dCD, f), alphaStall: lerp(a.alphaStall, b.alphaStall, f) * (1 - 0.25 * this.ice) };
  }

  // ------------------------------------------------------------ systems (once per frame)
  _systems(dt, wx) {
    const s = this.spec, y = this.sys, c = this.ctl;
    const jet = s.engineType === 'jet';

    // Electrical.
    if (this.fail.alternator || (!jet && !y.alternator) || (!this.anyEngine && !(jet && this.apuAvail))) {
      if (y.battery) this.batteryCharge = Math.max(0, this.batteryCharge - dt / (this.fail.alternator ? 420 / this.elecLoad : 2400));
    } else this.batteryCharge = Math.min(1, this.batteryCharge + dt / 600);
    if (jet) this.apuT = y.apu && y.battery ? Math.min(this.apuT + dt, 10) : 0;

    // Engines.
    const atmRho = this.rho;
    let total = 0;
    const hasFuel = this.fuelFeed > 0;
    this.engines.forEach((e, i) => {
      // Oil goes away first: the pressure falls, the temperature climbs, then the engine stops.
      if (this.fail.oil === i && !e.failed) { e.oilLeft = Math.max(0, e.oilLeft - dt / 75); if (e.oilLeft <= 0) e.failed = true; }
      if (e.failed || !hasFuel) { e.running = false; e.starting = false; }
      if (jet) {
        const master = y.engMaster[i] && !y.fireBtn[i];
        if (!master) { e.running = false; e.starting = false; e.startT = 0; }
        else if (!e.running && !e.failed && hasFuel && y.battery) {
          const air = this.apuAvail || this.engines.some((o) => o !== e && o.running) || this.ias > 180;
          if (air) { e.starting = true; e.startT += dt; if (e.startT > 16) { e.running = true; e.starting = false; e.n = Math.max(e.n, s.idleFrac * 0.6); this.events.push({ type: 'engineStarted', index: i }); } }
          else e.starting = false;
        }
        if (e.running) e.startT = 0;
      } else {
        if (!e.running && c.starter && y.battery && !e.failed) {
          e.starting = true; e.startT += dt;
          if (e.startT > 1.4 && y.mixture && y.magnetos && hasFuel) { e.running = true; e.starting = false; e.startT = 0; this.events.push({ type: 'engineStarted', index: i }); }
        } else if (!e.running) { e.starting = false; e.startT = 0; }
        if (e.running && (!y.mixture || !y.magnetos)) e.running = false;
        // The air turns the propeller: the engine starts again by itself when fuel, mixture and ignition are back. The pump fills the empty line faster (model: 3 s, without it 12 s).
        const back = !e.running && !e.failed && hasFuel && y.mixture && y.magnetos && !this.onGround && this.tas > 25;
        e.relight = back ? e.relight + dt * (y.fuelPump ? 4 : 1) : 0;
        if (e.relight > 12) { e.relight = 0; e.running = true; e.starting = false; this.events.push({ type: 'engineStarted', index: i }); }
        // A bad magneto on BOTH fires at the wrong time: rough. Alone it is worse. The good one alone: smooth, a small loss.
        const bad = this.fail.magneto, sel = y.magSel;
        e.rough = !e.running ? 0 : bad && sel === 'BOTH' ? 0.5 : bad && sel === bad ? 1 : this.fuelFeed < 0.35 ? 0.8 : 0;
      }

      let thr = c.throttle;
      if (this.aFloor) thr = 1;
      const idle = s.idleFrac * (this.onGround ? 1 : 1.3);
      let target = 0;
      if (e.running) target = this.surf.reversePos > 0.9 ? idle + (s.reverseFrac - idle) * c.reverse : idle + (1 - idle) * thr;
      const rate = s.spoolRate * (0.45 + 1.6 * e.n);
      e.n = toward(e.n, target, (e.running ? rate : 0.12) * dt);
      const tMax = this._maxThrust(this.tas, atmRho);
      const x = clamp((e.n - s.idleFrac) / (1 - s.idleFrac), 0, 1);
      if (jet) {
        const rev = this.surf.reversePos > 0.5;
        e.thrust = s.maxThrust * Math.pow(atmRho / RHO0, 0.75) * (rev ? -e.n * clamp(this.tas / 30, 0.5, 1) : e.n * clamp(1 - 0.002 * this.tas, 0.45, 1) - (e.running ? 0 : 0));
        if (!e.running && e.n < 0.01) e.thrust = 0;
        const spin = e.running ? 1 : e.starting ? clamp(e.startT / 16, 0, 1) * 0.3 : clamp(this.ias / 900, 0, 0.3);
        e.n1 = e.running ? 20 + 74 * Math.pow(x, 0.75) : toward(e.n1, spin * 60, 8 * dt);
        e.n2 = e.running ? 60 + 38 * Math.pow(x, 0.6) : toward(e.n2, spin * 190, 14 * dt);
        e.egt = toward(e.egt, e.running ? 400 + 480 * x : e.fire ? 950 : wx.tempC, 60 * dt);
        e.ff = e.running ? lerp(s.fuelFlowIdle, s.fuelFlowMax, x) : 0;
      } else {
        const ign = e.rough ? 1 - 0.55 * e.rough * (1 + 0.25 * Math.sin(this.t * 9) * Math.sin(this.t * 3.1)) : y.magSel === 'BOTH' ? 1 : 0.96;   // rough or one magneto: less power (model)
        e.thrust = e.running ? tMax * e.n * ign : 0;
        const tgtRpm = e.running ? s.rpm.idle + 1650 * Math.pow(x, 0.75) + Math.min(350, this.tas * 5.4) * x - (1 - ign) * 700 : e.starting ? 250 : Math.min(900, this.tas * 14);
        e.rpm = toward(e.rpm, tgtRpm, 1800 * dt);
        e.n1 = e.rpm / s.rpm.max * 100;
        e.egt = toward(e.egt, e.running ? 580 + 180 * x : wx.tempC, 40 * dt);
        e.ff = e.running ? lerp(s.fuelFlowIdle, s.fuelFlowMax, x) : 0;
      }
      e.oilP = toward(e.oilP, e.running ? (jet ? 42 + 20 * x : 55 + 20 * x) * e.oilLeft : 0, 25 * dt);
      e.oilT = toward(e.oilT, e.running ? 75 + 30 * x + 60 * (1 - e.oilLeft) : wx.tempC, 1.5 * dt);
      e.smoke = e.fire || (e.failed && e.egt > 200 && !e.extinguished);
      if (e.fire && y.agent[i] && y.fireBtn[i]) { e.fire = false; e.extinguished = true; this.events.push({ type: 'fireOut', index: i }); }
      this._burn(e.ff * dt);
      total += e.thrust;
    });
    if (this.fuelLeak) this._burn(this.fuelLeak * dt);
    this.thrustTotal = total;
    if (!jet) this.propAngle += this.engines[0].rpm / 60 * 2 * Math.PI * dt;

    // Flaps.
    const hyd = !this.fail.hydraulics;
    if (!this.fail.flapsJam && !this.damage.flaps && (jet ? hyd : y.battery || this.surf.flapPos === c.flapIndex)) {
      this.surf.flapPos = toward(this.surf.flapPos, c.flapIndex, (s.flaps.length - 1) / s.flapTime * dt);
    }
    // Flap overspeed damages the flaps.
    const fi = Math.ceil(this.surf.flapPos - 0.01);
    const L = this._loop;
    if (fi > 0 && this.ias > s.flaps[fi].vfe + 20) {
      L.overFlap += dt;
      if (L.overFlap > 6 && !this.damage.flaps) { this.damage.flaps = true; this.events.push({ type: 'damage', what: 'flaps', text: 'Flaps damaged by overspeed. They are now stuck.' }); }
    } else L.overFlap = 0;

    // Landing gear.
    if (s.gear.retractable) {
      const stuck = this.fail.gearStuck === 'all';
      let want = c.gearDown || y.gravityGear ? 1 : 0;
      if (this.onGround && !this.wreck) want = 1;   // a belly landing: the gear cannot push the aircraft up
      if (stuck) want = this.surf.gearPos;
      if (this.fail.hydraulics && !c.gearDown && !y.gravityGear) want = this.surf.gearPos; // cannot retract, gravity extension still works
      const before = this.surf.gearPos;
      this.surf.gearPos = toward(this.surf.gearPos, want, dt / (this.fail.hydraulics ? s.gear.time * 2 : s.gear.time));
      if (before < 1 && this.surf.gearPos === 1) this.events.push({ type: 'gearLocked' });
    }

    // Spoilers and reversers.
    if (s.spoilers) {
      let sp = c.speedbrake;
      const mainsDown = this.gearWow[1] || this.gearWow[2];
      if (mainsDown && c.throttle < 0.1 && (c.spoilersArmed || c.reverse > 0) && this.gs > 20) this._groundSpoilers = true;
      if (!mainsDown || c.throttle > 0.3 || this.gs < 8) this._groundSpoilers = false;
      if (this._groundSpoilers) sp = 1;
      if (this.fail.hydraulics) sp = 0;
      this.surf.spoilerPos = toward(this.surf.spoilerPos, sp, 2.5 * dt);
    }
    if (s.reverse) {
      const want = c.reverse > 0 && this.onGround && !this.fail.hydraulics ? 1 : 0;
      this.surf.reversePos = toward(this.surf.reversePos, want, dt / 1.5);
    }

    // Cabin door of the C172: the air holds it almost shut. It can be shut again when the aircraft is slow and steady.
    this.door = toward(this.door, this.fail.door ? 1 : 0, 3 * dt);

    // Icing.
    const inCloud = wx.cloudCover > 0.4 && this.y > wx.cloudBase && this.y < wx.cloudTop;
    const oat = wx.tempC - 0.0065 * this.y;
    if (wx.icing && (inCloud || wx.rain > 0.2) && oat < 2 && !y.antiIce) this.ice = Math.min(1, this.ice + dt / 150);
    else if (y.antiIce || oat > 4) this.ice = Math.max(0, this.ice - dt / 60);
    const pitotIce = wx.icing && (inCloud || wx.rain > 0.2) && oat < 2 && !y.pitotHeat;
    this._pitotIceT = pitotIce ? (this._pitotIceT || 0) + dt : 0;
    this.pitotBlocked = this.fail.pitotBlocked || this._pitotIceT > 25;
  }

  // ------------------------------------------------------------ one physics sub-step
  _sub(h, wx) {
    const s = this.spec, a = s.aero, c = this.ctl, L = this._loop;
    const R = this.R, pos = this.pos, vel = this.vel, w = this.w;
    const m = this.mass;
    this.t += h;

    const wx3 = wx.windAt(pos[1], -pos[2], -pos[0], this.t, this._wind);
    const atm = atmosphere(-pos[2] + MSL_OFFSET, wx.tempC - 15);
    const rho = atm.rho;
    // Air-relative velocity in body axes.
    const rn = vel[0] - wx3[0], re = vel[1] - wx3[1], rd = vel[2] - wx3[2];
    const u = R[0] * rn + R[3] * re + R[6] * rd;
    const v = R[1] * rn + R[4] * re + R[7] * rd;
    const ww = R[2] * rn + R[5] * re + R[8] * rd;
    const V = Math.max(Math.hypot(u, v, ww), 0.5);
    const alpha = Math.atan2(ww, Math.max(u, 0.01 * V));
    const beta = Math.asin(clamp(v / V, -1, 1));
    const qb = 0.5 * rho * V * V;
    this.tas = V; this.alpha = alpha; this.beta = beta; this.qbar = qb; this.rho = rho;
    this.ias = V * Math.sqrt(rho / RHO0) / KT;
    this.mach = V / atm.a;
    // Euler angles (needed by the control laws).
    const q4 = this.q;
    this.roll = Math.atan2(2 * (q4[0] * q4[1] + q4[2] * q4[3]), 1 - 2 * (q4[1] * q4[1] + q4[2] * q4[2])) / DEG;
    this.pitch = Math.asin(clamp(2 * (q4[0] * q4[2] - q4[3] * q4[1]), -1, 1)) / DEG;
    const psi = Math.atan2(2 * (q4[0] * q4[3] + q4[1] * q4[2]), 1 - 2 * (q4[2] * q4[2] + q4[3] * q4[3]));
    this.hdg = wrap360(psi / DEG);

    // ---- control law and actuators
    if (!this.external) this._manualLaw(h);
    const sr = s.fbw ? 2.2 : 5;
    const sf = this.surf;
    if (!this.fail.elevatorJam) sf.elevator = toward(sf.elevator, clamp(this.cmd.elevator, -1, 1), sr * h);
    sf.aileron = toward(sf.aileron, clamp(this.cmd.aileron, -1, 1), sr * h);
    sf.rudder = toward(sf.rudder, clamp(this.cmd.rudder, -1, 1), sr * h);

    // ---- aerodynamics
    const fl = this._flap();
    const aS = fl.alphaStall * DEG;
    const sgP = 1 / (1 + Math.exp(-70 * (alpha - aS - 2.5 * DEG)));
    const sgN = 1 / (1 + Math.exp(70 * (alpha + 12 * DEG)));
    const sig = Math.min(1, sgP + sgN) * (u > 0 ? 1 : 1);
    this.stallSigma = sig;
    const cgAgl = -pos[2] - groundHeight(pos[1], -pos[0]);
    const rr = Math.max(0.02, (cgAgl + (this.type === 'c172' ? 0.9 : -0.6)) / s.b);
    const ge = (16 * rr) * (16 * rr) / (1 + (16 * rr) * (16 * rr));
    const iceL = 1 - 0.2 * this.ice;
    const CLlin = (a.CL0 + fl.dCL + a.CLa * alpha) * iceL * (1 + 0.08 * (1 - ge)) + a.CLspoiler * sf.spoilerPos;
    const s2 = Math.sin(2 * alpha), sa = Math.sin(alpha), ca = Math.cos(alpha);
    const CL = ((1 - sig) * CLlin + sig * 0.9 * s2) * this._lift;
    const windmill = this.engines.reduce((n, e) => n + (e.running ? 0 : 1), 0) * a.CDwindmill;
    const CD0 = a.CD0 + fl.dCD + a.CDgear * sf.gearPos + a.CDspoiler * sf.spoilerPos + windmill + 0.035 * this.ice + 0.006 * this.door;
    const CD = (1 - sig) * (CD0 + a.k * CLlin * CLlin * ge) + sig * (CD0 + 1.2 * sa * sa) + 0.6 * Math.abs(Math.sin(beta)) * Math.abs(Math.sin(beta));
    const qS = qb * s.S;
    const Lf = qS * CL, Df = qS * CD;
    // Extra dynamic pressure on the tail from the propeller slipstream.
    const qTail = s.engineType === 'prop' ? qb + 0.5 * Math.max(0, this.thrustTotal) / 2.9 : qb;
    const tailK = qTail / Math.max(qb, 1e-3);
    let Fx = Lf * sa - Df * ca;
    let Fz = -Lf * ca - Df * sa;
    let Fy = qS * (a.CYb * beta + a.CYdr * sf.rudder * Math.min(tailK, 30));

    const b2V = s.b / (2 * V), c2V = s.c / (2 * V);
    const ailEff = 1 - 0.6 * sig;
    if (sig > 0.3 && L.stallSigPrev <= 0.3) L.stallDir = (w[2] + beta * 2 + Math.sin(this.t * 7.3) * 0.02) >= 0 ? 1 : -1;
    L.stallSigPrev = sig;
    const stallAsym = sig * (1 - sgN) * L.stallDir;
    const aM = clamp(alpha, -0.5, 0.6);
    let Mx = qS * s.b * (a.Clb * beta + b2V * (a.Clp * (1 - 0.85 * sig) * w[0] + a.Clr * w[2]) + a.Clda * sf.aileron * ailEff + a.Cldr * sf.rudder + 0.035 * stallAsym);
    let My = qS * s.c * (a.Cm0 + a.Cma * aM + c2V * a.Cmq * w[1] + a.CmFlap * this.flapFrac - 0.25 * sig * Math.sign(alpha))
      + qTail * s.S * s.c * (a.Cmde * sf.elevator + a.CmTrim * c.trim);
    let Mz = qS * s.b * (a.Cnb * beta + b2V * (a.Cnp * w[0] + a.Cnr * w[2]) + a.Cnda * sf.aileron + 0.012 * stallAsym)
      + qTail * s.S * s.b * a.Cndr * sf.rudder;

    if (this._wingGone) { Fz *= 0.5; Mx += qS * s.b * 0.09 * this._wingGone; }   // half of the lift, and a roll that nothing can stop

    // ---- thrust
    let T = 0;
    for (let i = 0; i < this.engines.length; i++) {
      const e = this.engines[i], p = s.engines[i].pos;
      T += e.thrust;
      My += p[2] * e.thrust;
      Mz -= p[1] * e.thrust;
    }
    Fx += T;
    if (s.propYaw) Mz -= s.propYaw * Math.max(0, T) * clamp(1 - V / 55, 0, 1) * 2.2;

    // Specific force for the g meter and the slip ball (aero + thrust only, ground added below).
    let sfx = Fx, sfy = Fy, sfz = Fz;

    // Forces to NED.
    let Fn = R[0] * Fx + R[1] * Fy + R[2] * Fz;
    let Fe = R[3] * Fx + R[4] * Fy + R[5] * Fz;
    let Fd = R[6] * Fx + R[7] * Fy + R[8] * Fz;

    // ---- ground contact
    let anyGear = false;
    this.gearWow[0] = this.gearWow[1] = this.gearWow[2] = false;
    this.gearComp[0] = this.gearComp[1] = this.gearComp[2] = 0;
    this._ptN = 0; let body = false;
    if (cgAgl < 30) {
      const wet = wx.wet;
      const cps = Math.cos(psi), sps = Math.sin(psi);
      const hyd = !this.fail.hydraulics;
      const gearOk = sf.gearPos > 0.98;
      let brake = Math.max(c.brake, c.parkBrake ? 1 : 0, this._autoBrake || 0);
      if (!hyd) brake = Math.min(brake, 0.5);
      const gsNow = Math.hypot(vel[0], vel[1]);
      // steering
      const g = s.gear;
      const steerMax = this.steerMax;
      sf.steer = hyd ? toward(sf.steer, c.yawSteer !== undefined ? clamp(c.yawSteer, -1, 1) * steerMax : (this.external ? this.cmd.rudder : c.yaw) * steerMax, 1.2 * h) : 0;

      const contact = (pb, isGear, idx, def) => {
        const rx = R[0] * pb[0] + R[1] * pb[1] + R[2] * pb[2];
        const ry = R[3] * pb[0] + R[4] * pb[1] + R[5] * pb[2];
        const rz = R[6] * pb[0] + R[7] * pb[1] + R[8] * pb[2];
        const px = pos[1] + ry, pz = -(pos[0] + rx), py = -(pos[2] + rz);
        const hg = groundHeight(px, pz);
        const pen = hg - py + (def?.deep ? 0.08 * Math.sin(this.t * 0.9 + pb[0] * 0.2 + pb[1] * 0.3) : 0);   // a small swell moves a floating aircraft
        const key = isGear ? 'g' + idx : def.name;
        if (pen <= 0) { this._contactWas[key] = false; return; }
        // velocity of this point, NED
        const cx = w[1] * pb[2] - w[2] * pb[1], cy = w[2] * pb[0] - w[0] * pb[2], cz = w[0] * pb[1] - w[1] * pb[0];
        const vn = vel[0] + R[0] * cx + R[1] * cy + R[2] * cz;
        const ve = vel[1] + R[3] * cx + R[4] * cy + R[5] * cz;
        const vd = vel[2] + R[6] * cx + R[7] * cy + R[8] * cz;
        const water = hg <= -3.99 && isWater(px, pz);
        const first = !this._contactWas[key];
        this._contactWas[key] = true;

        if (first) this._firstContact(isGear, idx, def, vd, gsNow, water, px, pz, pen);
        if (this.dead) return;

        let N, ff = 0, fs = 0, fdn, fde;
        if (isGear && !water) {
          const st = this.struts[idx];
          N = clamp(st.k * pen + st.c * vd, 0, st.k * 1.2 + m * G * 6);
          anyGear = true;
          this.gearWow[idx] = true;
          this.gearComp[idx] = Math.min(pen, g.staticDefl * 3);
          const surf = surfaceAt(px, pz);
          if (idx === 1) this.surface = surf;
          const paved = surf !== 'grass';
          const mu = s.mu;
          const hd = psi + (st.steer ? sf.steer : 0);
          const fwn = Math.cos(hd), fwe = Math.sin(hd);
          const vf = vn * fwn + ve * fwe, vsd = -vn * fwe + ve * fwn;
          const muR = (paved ? mu.roll : mu.roll + 0.07) + (this.damage.tyre && idx ? 0.08 : 0);
          const muB = st.brake ? brake * mu.brake * (wet ? wx.grip ?? 0.6 : 1) * (paved ? 1 : 0.6) : 0;
          const muS = (hyd || !st.steer ? mu.side : 0.02) * (wet ? 0.75 : 1);
          ff = -N * (muR + muB) * Math.tanh(vf / 0.4);
          fs = -N * muS * Math.tanh(vsd / 0.6);
          if (muB && this.type === 'a320') this.brakeT[idx - 1] += N * muB * Math.abs(vf) * h / BRAKE.heat;
          fdn = ff * fwn - fs * fwe; fde = ff * fwe + fs * fwn;
          if (idx === 1) this.wheelRot += vf * h / (this.type === 'c172' ? 0.2 : 0.56);
          if (!paved && gsNow > 3) N *= 1 + 0.25 * Math.sin(px * 1.7 + pz * 1.3); // bumps
        } else {
          // airframe scraping on the ground, or floating on water
          const sp = Math.hypot(vn, ve) || 1e-6;
          if (def?.deep) {   // it floats: soft lift by depth, and the water stops it with a time constant of 4 s
            const F = FLOAT[this.type], d = Math.min(F.max, F.draft + (this.t - this._wetT) * F.sink), k = m * G / (4 * d);
            N = clamp(k / def.deep * pen + 0.8 * m * Math.sqrt(G / d) / 2 * vd, 0, m * G);
            fdn = -vn * m * 0.0625; fde = -ve * m * 0.0625;
          } else {
            // crushed metal does not spring back: little force while the body moves away from the ground
            N = clamp((water ? 0.5 : 1) * this.bodyK * pen + this.bodyC * vd, 0, m * G * 8) * (water || def?.tip ? 1 : clamp(1 + vd / 0.3, 0.25, 1));
            const f = -N * (water ? 0.9 : 0.45) * Math.tanh(sp / 1.0);
            fdn = f * vn / sp; fde = f * ve / sp;
          }
          body = true;
        }
        if (this._lastSub) this._point(isGear ? GEAR[idx] : PART[def.name], px, hg, pz, N / (m * G), water ? 'water' : null);
        // add force (NED) and its moment about the CG (body)
        const fN = fdn, fE = fde, fD = -N;
        Fn += fN; Fe += fE; Fd += fD;
        const bx = R[0] * fN + R[3] * fE + R[6] * fD;
        const by = R[1] * fN + R[4] * fE + R[7] * fD;
        const bz = R[2] * fN + R[5] * fE + R[8] * fD;
        sfx += bx; sfy += by; sfz += bz;
        Mx += pb[1] * bz - pb[2] * by;
        My += pb[2] * bx - pb[0] * bz;
        Mz += pb[0] * by - pb[1] * bx;
      };

      for (let i = 0; i < 3; i++) {
        if (!gearOk || this.damage.gear[i] || (this.fail.gearStuck === 'nose' && i === 0)) continue;
        contact(this.struts[i].p, true, i, null);
        if (this.dead) return;
      }
      for (const cp of this.ditched ? this.floats : s.contact) { contact(cp.p, false, 0, cp); if (this.dead) return; }

      // Hold still when stopped with the brakes on.
      if (anyGear && gsNow < 0.25 && brake > 0.4 && Math.abs(T) < m * G * 0.3 * brake) {
        vel[0] *= 0.9; vel[1] *= 0.9; w[2] *= 0.8;
        if (gsNow < 0.05) { Fn = 0; Fe = 0; Mz = 0; vel[0] = 0; vel[1] = 0; w[2] = 0; }
      }
      // A stopped wreck, or two aircraft locked together: idle thrust does not move it.
      if (this._pinned || (body && this.wreck?.stoppedAt != null)) { Fn = 0; Fe = 0; Mz = 0; vel[0] = 0; vel[1] = 0; w[2] = 0; }
      // Autobrake.
      if (this.sys.autobrake !== 'OFF' && this.type === 'a320') {
        if (this._groundSpoilers && c.brake < 0.1) this._autoBrake = { LO: 0.28, MED: 0.5, MAX: 1 }[this.sys.autobrake] || 0;
        else if (c.brake >= 0.1 || gsNow < 3 || c.throttle > 0.3) this._autoBrake = 0;
      } else this._autoBrake = 0;
    } else {
      this._contactWas = {};
    }
    this.onGround = anyGear || this.ditched || (!!this._contactWas.belly) || (body && !!this.wreck);
    this._body = body;

    // Buildings.
    if (cgAgl < 80) { const bh = buildingHeightAt(pos[1], -pos[0]); if (bh > 0 && bh > -pos[2] - 1) this.collide({ what: 'building', reason: 'Collision with a building.', id: 'building' }); if (this.dead) return; }

    // ---- integrate
    const I = s.I;
    const ax = Fn / m, ay = Fe / m, az = Fd / m + G;
    vel[0] += ax * h; vel[1] += ay * h; vel[2] += az * h;
    pos[0] += vel[0] * h; pos[1] += vel[1] * h; pos[2] += vel[2] * h;
    const pd = (Mx - (I[2] - I[1]) * w[1] * w[2]) / I[0];
    const qd = (My - (I[0] - I[2]) * w[0] * w[2]) / I[1];
    const rdd = (Mz - (I[1] - I[0]) * w[0] * w[1]) / I[2];
    w[0] += pd * h; w[1] += qd * h; w[2] += rdd * h;
    const [qw, qx, qy, qz] = q4;
    q4[0] += 0.5 * (-qx * w[0] - qy * w[1] - qz * w[2]) * h;
    q4[1] += 0.5 * (qw * w[0] + qy * w[2] - qz * w[1]) * h;
    q4[2] += 0.5 * (qw * w[1] + qz * w[0] - qx * w[2]) * h;
    q4[3] += 0.5 * (qw * w[2] + qx * w[1] - qy * w[0]) * h;
    const nq = Math.hypot(q4[0], q4[1], q4[2], q4[3]);
    q4[0] /= nq; q4[1] /= nq; q4[2] /= nq; q4[3] /= nq;
    this._updateR();

    this.nz = lerp(this.nz, -sfz / (m * G), 0.2);
    this.ny = lerp(this.ny, sfy / (m * G), 0.2);
    // peak g of the impacts of the last moment
    if (this._break) { this._break.g = Math.max(this._break.g, this.nz); if (this.t - this._break.t > 0.08) this._collapse(); }
    for (const hit of this._hits) hit.e.g = Math.max(hit.e.g, this.nz);
    while (this._hits.length && this.t >= this._hits[0].until) this.events.push(this._hits.shift().e);

    if (this.onGround) { this.groundTime += h; this.airTime = 0; L.flightT = 0; }
    else { this.airTime += h; if (this.airTime > 0.4) this.groundTime = 0; L.flightT += h; }

    // ---- structural limits
    const lim = s.limits;
    if (!this.onGround && !this.crashed) {
      if (this.nz > lim.gPos * 1.5 || this.nz < lim.gNeg * 1.5) { L.overG += h; if (L.overG > 0.35) return this.crash('Structural failure. The wings were loaded beyond their limit (' + this.nz.toFixed(1) + ' g).'); }
      else L.overG = 0;
      if (this.ias > lim.vne * 1.12 || this.mach > lim.mmo + 0.08) { L.overV += h; if (L.overV > 4) return this.crash('Structural failure. The aircraft flew far above its maximum speed.'); }
      else L.overV = 0;
    }
    if (!Number.isFinite(pos[0] + pos[1] + pos[2] + q4[0])) { this._crashed('Loss of control.'); this.dead = true; }
  }

  _firstContact(isGear, idx, def, vd, gs, water, px, pz, pen) {
    const s = this.spec, lim = s.limits, I = IMPACT[this.type];
    const fpm = vd / FT * 60;
    const newLanding = this.airTime > 0.25;
    if (water) return this._firstWater(vd, fpm, gs);
    const surface = surfaceAt(px, pz), where = surface === 'grass' && Math.max(Math.abs(px), Math.abs(pz)) > 3000 ? 'terrain' : surface;
    if (isGear) {
      if (fpm > lim.crashVS) {
        const v = Math.sqrt(vd * vd - I.gearAbs ** 2);   // what is left after the gear has taken its share
        if (v > I.fatal) return this._highEnergy('Ground impact at ' + Math.round(fpm) + ' feet per minute.', { fpm, v, surface: where });
        this._break ??= { t: this.t, fpm, idx: [], g: 0, surface: where };
        if (!this._break.idx.includes(idx)) this._break.idx.push(idx);
        this._break.fpm = Math.max(this._break.fpm, fpm);
      } else if (this._break && fpm > lim.crashVS * 0.8) this._break.idx.push(idx);   // the other leg, just after
      if (this.airTime > 0.25 && !this.crashed) {
        if (idx > 0 || !this.gearWow[1]) {
          this.events.push({ type: 'touchdown', fpm, kt: this.ias, gsKt: gs / KT, pitch: this.pitch, roll: this.roll, x: this.x, z: this.z, surface, nose: idx === 0, g: this.nz });
          if (fpm > lim.hardVS && !this._break && !this.crashed) {
            if (!this._hits.some((q) => q.e.kind === 'hard-landing')) this._impact('hard-landing', { fpm, severity: 0.2 + 0.3 * (fpm - lim.hardVS) / (lim.crashVS - lim.hardVS), parts: idx ? ['leftGear', 'rightGear'] : ['noseGear'], surface: where, wait: 0.15 });
            if (!this.damage.hard) { this.damage.hard = true; this.events.push({ type: 'damage', what: 'hard', text: 'Hard landing: ' + Math.round(fpm) + ' fpm.' }); }
          }
          if (this.ctl.parkBrake && idx && gs > 15 && !this.damage.tyre) {   // locked wheels
            this.damage.tyre = true; this._impact('tyre-burst', { fpm, severity: 0.25, parts: ['leftGear', 'rightGear'], surface: where });
            this.events.push({ type: 'damage', what: 'tyre', text: 'Tyres burst: you landed with the parking brake SET.' });
          }
        }
        this._loop.lastTouch = this.t;
      }
      if (surface === 'grass' && this.type === 'a320' && gs > I.softNose && !this.damage.gear[idx]) this._softGround([idx], where);
      return;
    }
    // Airframe contact. v = speed into the surface (a slope counts), or into the nose when the aircraft dives into the ground.
    const gx = (terrainHeight(px + 6, pz) - terrainHeight(px - 6, pz)) / 12, gz = (terrainHeight(px, pz + 6) - terrainHeight(px, pz - 6)) / 12;
    const V = Math.hypot(...this.vel);
    let v = (vd + this.vel[1] * gx - this.vel[0] * gz) / Math.hypot(1, gx, gz);
    if (def.name === 'nose' && this.pitch < -10) v = Math.max(v, V * Math.sin(-this.pitch * DEG));
    const name = def.name.replace(/[LR]$|Aft$/, ''), part = PART[def.name], hill = (Math.abs(gx) + Math.abs(gz)) * 12 > 3.5;
    const side = part.startsWith('left') ? 'left' : part.startsWith('right') ? 'right' : null;
    const over = def.tip && Math.abs(this.roll) > 45 && V > (this.type === 'a320' ? 60 : 30);   // on its wing tip at speed: a cartwheel
    if (v > I.fatal || (V / KT > I.fatalKt && v > I.scrape) || over || (pen > 1.2 && !this.wreck)) {
      return this._highEnergy(hill || pen > 1.2 ? 'Flight into terrain.' : over ? 'A wingtip hit the ground. The aircraft cartwheeled.' : 'The ' + name + ' hit the ground hard.', { fpm, v: Math.max(v, over ? V * 0.4 : 0), surface: where });
    }
    const noGear = !this.gearWow.some(Boolean) && (this.surf.gearPos < 0.98 || this.damage.gear[1] || this.damage.gear[2]);
    const wingOff = def.tip && (v > I.scrape || Math.abs(this.roll) > 45 || (surface === 'grass' && this.type === 'a320' && gs > 35));
    if (v > I.scrape || wingOff) {
      // A survivable accident: the part breaks. More than I.crush: the body breaks and both tanks open.
      const broken = v > I.crush;
      if (this.crashed && !broken && !wingOff) {   // the wreck settles: already counted. Only the other engine of the same impact counts too
        const q = this._hits[0]?.e;
        if (q && side && this.type === 'a320' && !q.parts.includes(part)) { q.parts.push(part); q.tankOpen = this.wreck.tankOpen = 'both'; q.fire = this._fire('both', 'trail', surface); this.wreck.fire = q.fire && { ...q.fire }; this.engines[side === 'left' ? 0 : 1].failed = true; }
        return;
      }
      const tank = broken ? 'both' : side && this.type === 'a320' ? side : wingOff ? side : null;
      const e = this._impact(broken ? 'high-energy' : def.tip ? 'wing-strike' : noGear || name === 'belly' ? 'belly' : side ? 'pod-strike' : name === 'tail' ? 'tail-strike' : 'nose-gear', {
        fpm, v, g: broken ? this._crushG(v) : 0, severity: broken ? 0.9 : 0.6 + 0.2 * clamp(v / I.crush, 0, 1), parts: broken ? [part, 'fuselage', 'leftWing', 'rightWing'] : [part], surface: where, tankOpen: tank, fire: this._fire(tank, 'trail', surface), wait: broken ? 0 : 0.1,
      });
      if (def.tip) { this.damage.wing = true; this._lift = 0.5; }
      if (side && this.type === 'a320' && !def.tip) this.engines[side === 'left' ? 0 : 1].failed = true;
      if (name === 'nose' && this.type === 'c172') this.engines[0].failed = true;   // propeller strike
      this._setWreck(e);
      return this._crashed(def.tip ? 'A wing hit the ground and broke.' : 'The ' + name + ' hit the ground hard.');
    }
    if (this.crashed) return;
    // A scrape: sparks and smoke, no fuel fire.
    if (def.name === 'tail' && !this.damage.tailstrike) {
      this.damage.tailstrike = true;
      if (!noGear) this._impact('tail-strike', { fpm, v, severity: 0.35 + 0.1 * v / I.scrape, parts: ['tail'], surface: where, wait: 0.15 });
      this.events.push({ type: 'damage', what: 'tailstrike', text: 'Tail strike. The pitch angle was too high near the ground.' });
      if (!noGear) return;
    } else if (!this.damage.scrape && newLanding) {
      this.damage.scrape = true;
      this.events.push({ type: 'damage', what: 'scrape', text: 'The ' + name + ' touched the ground.' });
      // gear-up landing: the first airframe contact is the touchdown (not when the main wheels are already on the ground)
      if (!this.gearWow.some(Boolean)) this.events.push({ type: 'touchdown', fpm, kt: this.ias, gsKt: gs / KT, pitch: this.pitch, roll: this.roll, x: this.x, z: this.z, surface, belly: true, g: this.nz });
    }
    if (noGear) {
      const w = this._hits.find((h) => h.e.kind === 'belly')?.e;   // the second pod or the tail, a moment later: the same impact
      if (w) { if (!w.parts.includes(part)) w.parts.push(part); return; }
      if (this.wreck?.kind === 'belly') return;
      this._setWreck(this._impact('belly', { fpm, v, severity: 0.4 + 0.15 * clamp(v / I.scrape, 0, 1), parts: [part], surface: where, wait: 0.3 }));
    } else if (def.tip && !this.damage.wing) {
      this.damage.wing = true;
      this._impact('wing-strike', { fpm, v, severity: 0.25 + 0.1 * v / I.scrape, parts: [part], surface: where, wait: 0.15 });
      this.events.push({ type: 'damage', what: 'wing', text: `The ${side} wing tip hit the ground.` });
    } else if (side && !def.tip && !this.damage.pod) {
      this.damage.pod = true;
      this._impact('pod-strike', { fpm, v, severity: 0.3, parts: [part], surface: where, wait: 0.15 });
      if (!this.damage.scrape) this.events.push({ type: 'damage', what: 'pod', text: `The ${side} engine touched the ground.` });
    } else if (name === 'nose' && !this.wreck) {
      this._setWreck(this._impact('nose-gear', { fpm, v, severity: 0.3, parts: ['noseGear', 'fuselage'], surface: where, wait: 0.15 }));
      if (this.type === 'c172') this.engines[0].failed = true;   // propeller strike
    }
  }

  /** The legs that dig into soft ground at speed break backwards. The tanks stay closed. */
  _softGround(idx, surface) {
    if (idx.every((i) => this.damage.gear[i])) return;
    for (const i of idx) this.damage.gear[i] = true;
    this.events.push({ type: 'damage', what: 'gear', text: 'Landing gear collapsed on soft ground.' });
    this._setWreck(this._impact('gear-collapse', { severity: 0.45 + 0.2 * clamp(this.gs / 70, 0, 1), parts: idx.map((i) => GEAR[i]), surface }));
    this._crashed('The landing gear collapsed on soft ground.');
  }

  /** Water. Controlled: gear up, 0 to 14 degrees nose up, wings level, slow, low sink rate. */
  _firstWater(vd, fpm, gs) {
    if (this.ditched) return;
    const s = this.spec, I = IMPACT[this.type], v = Math.max(vd, this.pitch < -10 ? Math.hypot(...this.vel) * Math.sin(-this.pitch * DEG) : 0);
    const gearDown = s.gear.retractable && this.surf.gearPos > 0.1;
    const ok = vd < I.ditchMax && Math.abs(this.roll) < 12 && this.pitch > 0 && this.pitch < 14 && this.ias < s.speeds.vs0 * 1.6 && !gearDown;
    const why = gearDown ? 'Water impact with the landing gear down. The aircraft flipped over.' : 'Water impact. Too fast, too steep or wings not level.';
    if (!ok && (v > I.fatal || this.ias > s.speeds.vs0 * 2.2 || Math.abs(this.roll) > 35)) return this._highEnergy(why, { fpm, v, surface: 'water' });
    this.ditched = true; this._wetT = this.t; this.damage.gear = [true, true, true];   // no wheels on the water
    const e = this._impact('ditching', { fpm, v, surface: 'water', parts: ok ? (vd > 3 ? ['tail', 'fuselage'] : ['fuselage']) : ['fuselage', 'leftWing', 'rightWing'], severity: ok ? 0.3 + 0.45 * clamp((vd - 1.07) / 2.74, 0, 1.3) : 0.95, tankOpen: ok ? null : 'both', wait: 0.25 });
    this._setWreck(e);
    this.events.push({ type: 'ditched', fpm, kt: this.ias });
    if (!ok) this._crashed(why);
  }

  /** One contact point for the visual effects (last sub-step of a frame). */
  _point(part, x, y, z, load, surface) {
    const a = this.contact.points, p = a[this._ptN] ??= {}; this._ptN++;
    p.part = part; p.x = x; p.y = y; p.z = z; p.load = clamp(load, 0, 1); p.surface = surface || surfaceAt(x, z);
  }

  /** Hot brakes (A320). Events: brakeHot { temp }, tyresFlat (the fuse plugs melt some minutes after the stop, so the tyres do not burst), and the impact kind 'brake-fire'. */
  _brakes(dt) {
    const T = this.brakeT, B = BRAKE, max = Math.max(T[0], T[1]), air = !this.onGround && this.surf.gearPos > 0.5 ? 4 : 1;
    if (max > B.hot && !this._bk.hot) { this._bk.hot = true; this.events.push({ type: 'brakeHot', temp: max }); }
    if (max < B.hot * 0.8) this._bk.hot = false;
    if (this.onGround && this.gs < 1 && max > B.plugs) this._bk.t += dt;
    if (max > B.fire && this._bk.t > 8 && !this._bk.fire && !this.dead) { this._bk.fire = true; this._impact('brake-fire', { severity: 0.2, parts: ['leftGear', 'rightGear'], surface: this.surface, fire: { where: T[0] > B.fire && T[1] > B.fire ? 'both' : T[0] > T[1] ? 'left' : 'right', kind: 'brake' } }); }
    if (this._bk.t > B.plugsAfter && !this.damage.tyre) { this.damage.tyre = true; this.events.push({ type: 'tyresFlat', temp: max }); }
    for (const i of [0, 1]) T[i] += (15 - T[i]) * dt * air / B.cool;
  }

  /** After each frame: contact state, the stop of a wreck, leaving the runway. */
  _aftermath(dt, was) {
    const c = this.contact, w = this.wreck, I = IMPACT[this.type];
    c.points.length = Math.min(c.points.length, this._ptN);
    c.slideKt = this._body && !this.dead ? this.gs / KT : 0; c.stopped = this.dead || (this.onGround && this.gs < 0.4);
    // off the pavement at speed
    if (this.onGround && !this.ditched && !this.dead && this.surface === 'grass' && was !== 'grass' && this.airTime === 0 && this.groundTime > 0.3 && this.t - this._offT > 5) {
      this._offT = this.t;
      const fromRunway = was === 'runway', kt = this.gs / KT;
      if (fromRunway ? kt > 15 : kt > 8 && this.type === 'a320') {
        const { x1, x2 } = AIRPORT.runway, end = fromRunway && (this.x > x2 + 30 || this.x < x1 - 30);
        const e = this._impact(end ? 'overrun' : 'veer-off', { severity: clamp(this.gs / 80, 0.05, 0.6), parts: ['noseGear', 'leftGear', 'rightGear'], surface: 'grass' });
        if (this.type === 'a320') { this._setWreck(e); if (this.gs > I.softNose) this._softGround(this.gs > I.softMain ? [0, 1, 2] : [0], 'grass'); }
      }
    }
    if (!w || this.dead) return;
    if (!this.crashed && !this.onGround && this.airTime > 3 && this.ra > 30) { this.wreck = null; return; }   // it flies again (a touch, then a go-around)
    if (w.stoppedAt == null) {
      this._stopT = c.stopped ? this._stopT + dt : 0;
      if (this._stopT > 0.5) { w.stoppedAt = this.t; if (w.fire) w.fire.kind = 'pool'; }
    } else if (!c.stopped && this.gs > 3 && !this._body) w.stoppedAt = null;   // it taxies again
  }

  // ------------------------------------------------------------ derived values (once per frame)
  _derive(wx) {
    const vel = this.vel, pos = this.pos;
    this.gs = Math.hypot(vel[0], vel[1]);
    this.vs = -vel[2] / FT * 60;
    if (this.gs > 0.5) this.track = wrap360(Math.atan2(vel[1], vel[0]) / DEG);
    else this.track = this.hdg;
    const q4 = this.q;
    this.roll = Math.atan2(2 * (q4[0] * q4[1] + q4[2] * q4[3]), 1 - 2 * (q4[1] * q4[1] + q4[2] * q4[2])) / DEG;
    this.pitch = Math.asin(clamp(2 * (q4[0] * q4[2] - q4[3] * q4[1]), -1, 1)) / DEG;
    this.hdg = wrap360(Math.atan2(2 * (q4[0] * q4[3] + q4[1] * q4[2]), 1 - 2 * (q4[2] * q4[2] + q4[3] * q4[3])) / DEG);
    this.altFt = (-pos[2] + MSL_OFFSET) / FT;
    this.agl = -pos[2] - groundHeight(pos[1], -pos[0]);
    this.ra = Math.max(0, (this.agl - this.spec.cgHeight) / FT);
    const cph = Math.cos(this.roll * DEG), sph = Math.sin(this.roll * DEG);
    this.turnRate = (this.w[1] * sph + this.w[2] * cph) / Math.max(0.2, Math.cos(this.pitch * DEG)) / DEG;
    const fl = this._flap();
    const aDeg = this.alpha / DEG;
    const flying = !this.onGround && this.tas > 12;
    this.stallWarn = flying && aDeg > fl.alphaStall - (this.type === 'c172' ? 3.5 : 1.2);
    this.stalled = flying && this.stallSigma > 0.5;
    // Airspeed indicator (pitot tube can be blocked by ice).
    const L = this._loop;
    if (this.pitotBlocked) {
      if (!L.pitotWas) { L.pitotIas = this.ias; L.pitotAlt = this.altFt; L.pitotWas = true; }
      this.iasInd = Math.max(0, L.pitotIas * (1 + (this.altFt - L.pitotAlt) / 4000));
    } else { L.pitotWas = false; this.iasInd = this.ias; }
    // Static port blocked: the old outside pressure stays in the line. Altitude freezes, vertical speed is zero, the airspeed reads low above that height and high below it.
    // The alternate source takes cabin air: right again, with a small error (model).
    if (this.fail.static && !this.sys.altStatic) {
      L.staticAlt ??= this.altFt;
      const P = (ft) => 101325 * Math.pow(1 - 6.5 * ft * FT / 288150, 5.256), qc = 0.5 * RHO0 * (this.iasInd * KT) ** 2 + P(this.altFt) - P(L.staticAlt);
      this.altInd = L.staticAlt; this.vsInd = 0; this.iasInd = Math.sqrt(Math.max(0, 2 * qc / RHO0)) / KT;
    } else { L.staticAlt = undefined; const e = this.fail.static ? 1 : 0; this.altInd = this.altFt + 30 * e; this.vsInd = this.vs; this.iasInd += 2 * e; }
    if (wx?.qnh) L.qnh = wx.qnh;
    this.altInd += (this.baro - (L.qnh ?? 1013)) * 27.3;   // feet for each hPa near the ground. Wrong pressure in the window = wrong height
    // Gyro failure: attitude and heading wander away slowly. Turn rate, altitude and airspeed stay right.
    if (!this.fail.gyro) L.gyroT = undefined; const g = this.fail.gyro ? this.t - (L.gyroT ??= this.t) : 0;
    const tip = Math.min(1, g / 60);
    this.rollInd = this.roll + tip * 28; this.pitchInd = this.pitch - tip * 9; this.hdgInd = wrap360(this.hdg + Math.min(70, g * 0.7));
  }

  /** Advance the simulation by dt seconds (keep dt <= 1/30). */
  step(dt, wx) {
    if (this.dead) return;
    const iasBefore = this.ias, surfBefore = this.surface;
    this._systems(dt, wx);
    const n = Math.max(1, Math.ceil(dt / H - 1e-9));
    const h = dt / n;
    for (let i = 0; i < n && !this.dead; i++) { this._lastSub = i === n - 1; this._sub(h, wx); }
    this._derive(wx);
    if (this.type === 'a320') this._brakes(dt);
    this._aftermath(dt, surfBefore);
    this.accelKt = lerp(this.accelKt, (this.ias - iasBefore) / dt, 0.05);
  }

  /** Position and axes for three.js: fills o.p (x,y,z) and o.r, o.u, o.f (right, up, forward unit vectors). */
  toWorld(o) {
    const R = this.R, p = this.pos;
    o.p[0] = p[1]; o.p[1] = -p[2]; o.p[2] = -p[0];
    o.f[0] = R[3]; o.f[1] = -R[6]; o.f[2] = -R[0];
    o.r[0] = R[4]; o.r[1] = -R[7]; o.r[2] = -R[1];
    o.u[0] = -R[5]; o.u[1] = R[8]; o.u[2] = R[2];
    return o;
  }

  /** The flaps do not move: jammed, damaged, or (A320) no hydraulic pressure. */
  get flapsDead() { return !!(this.fail.flapsJam || this.damage.flaps || (this.type === 'a320' && this.fail.hydraulics)); }
  /** Approach speed, knots. Flaps that do not move: 1.23 x stall speed (A320), 1.3 x (Cessna), with the flaps where they are. */
  get approachKt() { const v = this.spec.speeds.vapp; return this.flapsDead ? Math.max(v, this.stallSpeedKt() * (this.type === 'a320' ? 1.23 : 1.3)) : v; }
  /** Stall speed right now (knots), for the speed tape. */
  stallSpeedKt(loadFactor = 1) {
    const s = this.spec, fl = this._flap();
    const clMax = (s.aero.CL0 + fl.dCL + s.aero.CLa * fl.alphaStall * DEG) * 0.95 * (1 - 0.2 * this.ice);
    return Math.sqrt(2 * this.mass * G * loadFactor / (RHO0 * s.S * clMax)) / KT;
  }
}
