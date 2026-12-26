// Aircraft specifications. Pure data, no THREE.
//
// BODY AXES used here and in physics.js (aerospace convention):
//   x = forward (nose), y = right wing, z = down. Origin = centre of gravity (CG). Metres.
// To place something on a three.js model (nose to -Z, +X right, +Y up) use bodyToThree().
//
// Control sign convention everywhere in the project (all -1..+1):
//   elevator +1 = stick/yoke pulled back = nose up
//   aileron  +1 = roll to the right (right wing down)
//   rudder   +1 = right pedal = nose to the right

export const KT = 0.514444;   // knots -> m/s
export const FT = 0.3048;     // feet  -> m
export const NM = 1852;       // nautical miles -> m
export const G = 9.80665;
export const DEG = Math.PI / 180;

export const bodyToThree = ([x, y, z]) => [y, -z, -x];

export const AIRCRAFT = {
  // ------------------------------------------------------------------ Cessna 172S
  c172: {
    id: 'c172',
    name: 'Cessna 172S Skyhawk',
    short: 'C172',
    reg: 'VT-SKA',
    callsign: 'Skyhawk Kilo Alpha',
    engineType: 'prop',
    fbw: false,
    dims: { length: 8.28, span: 11.0, height: 2.72 },
    cgHeight: 1.10,                 // CG height above the ground when parked
    eye: [0.35, -0.28, -0.55],      // pilot eye, body axes (left seat)

    mass: 905,                      // kg, aircraft + 2 people, without fuel
    fuelCapKg: 144,                 // 53 US gal
    fuelStartKg: 110,
    S: 16.2, b: 11.0, c: 1.49,
    I: [1285, 1825, 2667],          // Ixx, Iyy, Izz  kg m2

    aero: {
      CL0: 0.31, CLa: 5.143, alphaStall: 15,
      CD0: 0.036, k: 0.054, CDgear: 0, CDwindmill: 0.02,
      CYb: -0.31, CYdr: 0.06,
      Clb: -0.089, Clp: -0.47, Clr: 0.096, Clda: 0.053, Cldr: 0.0044,
      Cm0: 0.04, Cma: -0.89, Cmq: -12.4, Cmde: 0.56, CmTrim: 0.34, CmFlap: -0.02,
      Cnb: 0.065, Cnp: -0.03, Cnr: -0.099, Cnda: -0.004, Cndr: 0.02,
      CDspoiler: 0, CLspoiler: 0,
    },
    // label, flap angle, extra lift, extra drag, stall angle (deg), max speed (kt)
    flaps: [
      { label: 'UP', deg: 0, dCL: 0, dCD: 0, alphaStall: 15, vfe: 999 },
      { label: '10', deg: 10, dCL: 0.2, dCD: 0.012, alphaStall: 14.5, vfe: 110 },
      { label: '20', deg: 20, dCL: 0.4, dCD: 0.03, alphaStall: 14, vfe: 85 },
      { label: 'FULL', deg: 30, dCL: 0.55, dCD: 0.055, alphaStall: 14, vfe: 85 },
    ],
    flapTime: 6,                    // seconds for full travel
    spoilers: false,
    reverse: false,

    gear: {
      retractable: false, time: 0,
      // wheel bottoms at full strut extension, body axes
      nose: [1.25, 0, 1.18], left: [-0.40, -1.27, 1.18], right: [-0.40, 1.27, 1.18],
      staticDefl: 0.08, damping: 0.6, steerMaxDeg: 30, steerHighSpeedDeg: 8,
    },
    // other parts of the airframe that can hit the ground, body axes
    contact: [
      { name: 'nose', p: [2.0, 0, 0.35] },
      { name: 'tail', p: [-4.8, 0, 0.2] },
      { name: 'belly', p: [0, 0, 0.6] },
      { name: 'wingtipL', p: [0.1, -5.5, -1.0], tip: true },
      { name: 'wingtipR', p: [0.1, 5.5, -1.0], tip: true },
    ],

    engines: [{ pos: [1.9, 0, 0] }],
    thrust: { static: 2600, slope: 14.9 },   // prop: T = static - slope * TAS(m/s), at full power, sea level
    idleFrac: 0.04,
    spoolRate: 1.2,                           // thrust fraction per second
    fuelFlowMax: 0.0105,                      // kg/s per engine at full power
    fuelFlowIdle: 0.0012,
    propYaw: 0.04,                            // left-turning tendency (N m per N of thrust)
    rpm: { idle: 700, max: 2700 },

    mu: { roll: 0.025, brake: 0.55, side: 0.75 },

    // knots / g / feet per minute
    limits: {
      vne: 163, vno: 129, vle: 999, vlo: 999, vmo: 163, mmo: 1,
      gPos: 3.8, gNeg: -1.52, hardVS: 360, crashVS: 780, maxBank: 60, maxXwind: 15,
      taxiKt: 15, maxTailwind: 10,
    },
    speeds: {
      vs0: 40, vs1: 48, vr: 55, vx: 62, vy: 74, vglide: 68, vcruise: 110,
      vapp: 65, vref: 61, v1: null, v2: null, pattern: 90, final: 65,
    },
    // numbers the AI pilot and the lessons use
    profile: {
      patternAltFt: 1000, patternOffsetM: 1900, baseX: -4800, upwindTurnAltFt: 500,
      takeoffFlaps: 0, climbPitch: 8, cruiseThrottle: 0.72, flareFt: 20, rotatePitch: 8,
    },
  },

  // ------------------------------------------------------------------ Airbus A320
  a320: {
    id: 'a320',
    name: 'Airbus A320-200',
    short: 'A320',
    reg: 'VT-SKY',
    callsign: 'Skyhaven 320',
    engineType: 'jet',
    fbw: true,
    dims: { length: 37.57, span: 34.1, height: 11.76 },
    cgHeight: 3.20,
    eye: [14.2, -0.53, -1.4],

    mass: 58000,                    // kg without fuel (aircraft + passengers + cargo)
    fuelCapKg: 19000,
    fuelStartKg: 6000,
    S: 122.6, b: 34.1, c: 4.19,
    I: [1278000, 3781000, 4877000],

    aero: {
      CL0: 0.2, CLa: 5.5, alphaStall: 14,
      CD0: 0.022, k: 0.042, CDgear: 0.02, CDwindmill: 0.003,
      CYb: -0.9, CYdr: 0.2,
      Clb: -0.11, Clp: -0.45, Clr: 0.15, Clda: 0.06, Cldr: 0.01,
      Cm0: 0.05, Cma: -1.5, Cmq: -25, Cmde: 0.6, CmTrim: 0.6, CmFlap: -0.03,
      Cnb: 0.13, Cnp: -0.05, Cnr: -0.25, Cnda: -0.003, Cndr: 0.06,
      CDspoiler: 0.045, CLspoiler: -0.35,
    },
    flaps: [
      { label: '0', deg: 0, dCL: 0, dCD: 0, alphaStall: 14, vfe: 999 },
      { label: '1', deg: 10, dCL: 0.55, dCD: 0.012, alphaStall: 15, vfe: 230 },
      { label: '2', deg: 15, dCL: 0.8, dCD: 0.025, alphaStall: 16, vfe: 200 },
      { label: '3', deg: 20, dCL: 1.0, dCD: 0.04, alphaStall: 16.5, vfe: 185 },
      { label: 'FULL', deg: 35, dCL: 1.2, dCD: 0.075, alphaStall: 16.5, vfe: 177 },
    ],
    flapTime: 24,
    spoilers: true,
    reverse: true,

    gear: {
      retractable: true, time: 9,
      nose: [11.5, 0, 3.45], left: [-1.14, -3.8, 3.45], right: [-1.14, 3.8, 3.45],
      staticDefl: 0.25, damping: 0.65, steerMaxDeg: 65, steerHighSpeedDeg: 6,
    },
    contact: [
      { name: 'nose', p: [16.5, 0, 1.3] },
      { name: 'tail', p: [-17.0, 0, -0.25] },
      { name: 'belly', p: [0, 0, 1.65] },
      { name: 'bellyAft', p: [-8.0, 0, 1.6] },   // end of the straight body: with the gear up the aircraft slides on the engines and here, 5 degrees nose up
      { name: 'engineL', p: [2.5, -5.75, 2.6] },
      { name: 'engineR', p: [2.5, 5.75, 2.6] },
      { name: 'wingtipL', p: [-4.0, -17.0, -1.6], tip: true },
      { name: 'wingtipR', p: [-4.0, 17.0, -1.6], tip: true },
    ],

    engines: [{ pos: [2.0, -5.75, 1.2] }, { pos: [2.0, 5.75, 1.2] }],
    maxThrust: 120000,              // N per engine, sea level static
    idleFrac: 0.06,
    reverseFrac: 0.38,
    spoolRate: 0.17,
    fuelFlowMax: 1.2,               // kg/s per engine at take-off thrust
    fuelFlowIdle: 0.1,
    propYaw: 0,

    mu: { roll: 0.015, brake: 0.5, side: 0.7 },

    limits: {
      vne: 350, vno: 350, vle: 280, vlo: 250, vmo: 350, mmo: 0.82,
      gPos: 2.5, gNeg: -1.0, hardVS: 600, crashVS: 1100, maxBank: 67, maxXwind: 33,
      taxiKt: 25, maxTailwind: 10,
    },
    speeds: {
      vs0: 104, vs1: 143, vr: 138, vx: 150, vy: 250, vglide: 210, vcruise: 250,
      vapp: 135, vref: 130, v1: 132, v2: 142, pattern: 210, final: 135,
      greenDot: 205, sSpeed: 185, fSpeed: 150,
    },
    profile: {
      patternAltFt: 3000, patternOffsetM: 9000, baseX: -30000, upwindTurnAltFt: 1500,
      takeoffFlaps: 1, climbPitch: 15, cruiseThrottle: 0.5, flareFt: 45, rotatePitch: 15,
    },
  },
};
