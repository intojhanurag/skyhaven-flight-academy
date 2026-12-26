// Training content: weather presets, cockpit switches, checklists, lessons,
// emergencies, exams and the smart hints. Pure data + small check functions.
// Every function gets `s`, the running session (see main.js): s.ac (aircraft),
// s.wx (weather), s.ap (autopilot), s.atc, s.mon (monitor), s.flags, s.t ...
import { KT, FT, NM, AIRCRAFT } from './aircraft-data.js';
import { AIRPORT, onRunway, insideRunwayArea, approachGeometry } from './airport.js';
import { wrap180 } from './physics.js';

const K = (k) => `<kbd>${k}</kbd>`;
const held = (st, ok, secs, dt) => { st.h = ok ? (st.h || 0) + dt : 0; return st.h >= secs; };
const hdgErr = (s, h) => Math.abs(wrap180(s.ac.hdg - h));
const stopped = (s) => s.ac.onGround && s.ac.gs < 0.6;
const FIELD = AIRPORT.elevationFt;

// ---------------------------------------------------------------------------- weather
export const WEATHER = {
  clear: { label: 'Clear day, light wind', windDir: 90, windKt: 5, gustKt: 0, turbulence: 0, rain: 0, visibility: 40000, cloudCover: 0.15, cloudBase: 1500, cloudTop: 2100, lightning: false, icing: false, tempC: 22 },
  breezy: { label: 'Scattered clouds, wind 110/12', windDir: 110, windKt: 12, gustKt: 4, turbulence: 0.12, rain: 0, visibility: 25000, cloudCover: 0.4, cloudBase: 1100, cloudTop: 1900, lightning: false, icing: false, tempC: 18 },
  crosswind: { label: 'Crosswind 180/14', windDir: 180, windKt: 14, gustKt: 3, turbulence: 0.1, rain: 0, visibility: 30000, cloudCover: 0.3, cloudBase: 1300, cloudTop: 1900, lightning: false, icing: false, tempC: 19 },
  overcast: { label: 'Overcast, cloud base 900 ft', windDir: 70, windKt: 9, gustKt: 0, turbulence: 0.05, rain: 0.15, visibility: 9000, cloudCover: 1, cloudBase: 275, cloudTop: 1500, lightning: false, icing: false, tempC: 12 },
  fog: { label: 'Fog, visibility 600 m', windDir: 90, windKt: 3, gustKt: 0, turbulence: 0, rain: 0, visibility: 600, cloudCover: 1, cloudBase: 60, cloudTop: 400, lightning: false, icing: false, tempC: 8 },
  storm: { label: 'Thunderstorm, wind 140/24 gust 38', windDir: 140, windKt: 24, gustKt: 14, turbulence: 0.65, rain: 1, visibility: 4500, cloudCover: 1, cloudBase: 450, cloudTop: 3500, lightning: true, icing: false, tempC: 20 },
  icing: { label: 'Cold, cloud and ice', windDir: 60, windKt: 10, gustKt: 0, turbulence: 0.1, rain: 0.1, visibility: 8000, cloudCover: 1, cloudBase: 600, cloudTop: 2600, lightning: false, icing: true, tempC: 3 },
};
export const TIMES = { day: { label: 'Day', hour: 13.5 }, dusk: { label: 'Sunset', hour: 18.6 }, night: { label: 'Night', hour: 22.5 }, dawn: { label: 'Sunrise', hour: 6.3 } };

// ---------------------------------------------------------------------------- start positions
export const START = {
  cold(s) { const st = s.ac.type === 'c172' ? AIRPORT.stands.G1 : AIRPORT.stands.R1; s.ac.placeOnGround(st.x, st.z, st.hdg); s.ac.coldAndDark(); s.atc.reset('parked'); },
  ready(s) { const st = s.ac.type === 'c172' ? AIRPORT.stands.G1 : AIRPORT.stands.R1; s.ac.placeOnGround(st.x, st.z, st.hdg); s.ac.readyToFly(); s.ac.ctl.parkBrake = true; s.ac.sys.lights.landing = false; s.ac.sys.lights.strobe = false; s.atc.reset('parked'); },
  hold(s) { s.ac.placeOnGround(-1440, s.ac.type === 'c172' ? 82 : 98, 0); s.ac.readyToFly(); s.ac.ctl.parkBrake = true; s.atc.reset('taxi'); },
  runway(s) {
    const ac = s.ac; ac.placeOnGround(-1330, 0, 90); ac.readyToFly(); ac.ctl.parkBrake = true;
    ac.ctl.flapIndex = ac.spec.profile.takeoffFlaps; ac.surf.flapPos = ac.ctl.flapIndex;
    if (ac.type === 'a320') { ac.ctl.spoilersArmed = true; ac.sys.autobrake = 'MAX'; ac.ctl.trim = 0.05; }
    s.atc.reset('lineup');
  },
  /** On the ILS, nm from the threshold, configured for landing. */
  final(s, nm = 3, o = {}) {
    const ac = s.ac, jet = ac.type === 'a320';
    const x = -1500 - nm * NM;
    const h = (-1200 - x) * Math.tan(3 * Math.PI / 180);
    const full = o.configured ?? nm <= 5;
    ac.placeInAir(x, o.z ?? 0, (h + ac.spec.cgHeight + 4) / FT, 90, o.ias ?? (jet ? (full ? 140 : 180) : (full ? 68 : 85)),
      { flapIndex: o.flapIndex ?? (jet ? (full ? 4 : 2) : (full ? 3 : 1)), gearDown: o.gearDown ?? full, vsFpm: o.level ? 0 : -(jet ? 700 : 350) });
    if (jet && full) { ac.ctl.spoilersArmed = true; ac.sys.autobrake = 'MED'; }
    s.atc.reset('final');
  },
  air(s, o = { x: -9000, z: -2500, altFt: 3000, hdg: 90, ias: s.ac.type === 'a320' ? 220 : 100 }) { s.ac.placeInAir(o.x, o.z, o.altFt, o.hdg, o.ias, o); s.atc.reset('air'); },
};

// ---------------------------------------------------------------------------- cockpit switches
// The switch panel (key O). get/set work on the aircraft. hold = spring-loaded.
export function switchList(ac) {
  const y = ac.sys, L = y.lights, c = ac.ctl;
  const sw = (id, label, tip, get, set, extra = {}) => ({ id, label, tip, get, set, ...extra });
  const light = (k, label, tip) => sw(k, label, tip, () => L[k], (v) => { L[k] = v; });
  const common = [
    light('beacon', 'BEACON', 'Red flashing light. ON before engine start, OFF after shut-down.'),
    light('nav', 'NAV', 'Red, green and white position lights. ON at night and when the aircraft has power.'),
    light('strobe', 'STROBE', 'White flashing lights. ON when you enter the runway, OFF when you leave it.'),
    light('landing', 'LANDING', 'Bright lights. ON for take-off and landing.'),
    light('taxi', 'TAXI', 'ON when you taxi.'),
    sw('pitotHeat', ac.type === 'a320' ? 'PROBE HEAT' : 'PITOT HEAT', 'Heats the airspeed sensor so ice cannot block it.', () => y.pitotHeat, (v) => { y.pitotHeat = v; }),
    sw('xpdr', 'XPDR 7700', 'Transponder emergency code. Tells radar that you have an emergency.', () => y.xpdr === '7700', (v) => { y.xpdr = v ? '7700' : (ac.type === 'c172' ? '7000' : '2000'); }),
    sw('xpdr76', 'XPDR 7600', 'Transponder code for a radio failure. The tower sees on radar that you cannot talk.', () => y.xpdr === '7600', (v) => { y.xpdr = v ? '7600' : (ac.type === 'c172' ? '7000' : '2000'); }),
    sw('com2', 'RADIO 2', 'The second radio. Try it when nobody answers.', () => y.com2, (v) => { y.com2 = v; }),
  ];
  if (ac.type === 'c172') {
    return [
      sw('battery', 'BATTERY', 'Master switch. Gives electrical power.', () => y.battery, (v) => { y.battery = v; }, { group: 'ELECTRICAL' }),
      sw('alternator', 'ALTERNATOR', 'Charges the battery when the engine runs.', () => y.alternator, (v) => { y.alternator = v; }),
      sw('avionics', 'AVIONICS', 'Powers the flight displays and radios. ON after engine start.', () => y.avionics, (v) => { y.avionics = v; }),
      sw('fuelPump', 'FUEL PUMP', 'Electric pump. ON for start, take-off and landing.', () => y.fuelPump, (v) => { y.fuelPump = v; }, { group: 'ENGINE' }),
      sw('mixture', 'MIXTURE RICH', 'Fuel to the engine. RICH (on) to run. CUT-OFF (off) stops the engine.', () => y.mixture, (v) => { y.mixture = v; }),
      sw('magnetos', 'MAGNETOS BOTH', 'Ignition. BOTH (on) to run, OFF after shut-down.', () => y.magnetos, (v) => { y.magnetos = v; }),
      sw('magSel', 'MAGNETO L / R', 'Which magneto fires: BOTH, LEFT or RIGHT. Normal: BOTH. Click to change.', () => y.magSel !== 'BOTH', () => { y.magSel = { BOTH: 'L', L: 'R', R: 'BOTH' }[y.magSel]; }, { status: () => ({ L: 'LEFT', R: 'RIGHT', BOTH: 'BOTH' }[y.magSel]) }),
      sw('fuelSel', 'FUEL SELECTOR', 'Which wing tank feeds the engine. BOTH for take-off and landing. Click to change.', () => y.fuelSel !== 'BOTH', () => { y.fuelSel = { BOTH: 'L', L: 'R', R: 'BOTH' }[y.fuelSel]; }, { status: () => ({ L: 'LEFT', R: 'RIGHT', BOTH: 'BOTH' }[y.fuelSel]) }),
      sw('fuelShutoff', 'FUEL SHUTOFF', 'Pull to stop all fuel. Only before a forced landing or for a fire.', () => y.fuelShutoff, (v) => { y.fuelShutoff = v; }, { danger: true }),
      sw('starter', 'START (hold)', 'Hold until the engine runs. Key: hold I.', () => c.starter, (v) => { c.starter = v; }, { hold: true }),
      ...common.map((x, i) => (i === 0 ? { ...x, group: 'LIGHTS / OTHER' } : x)),
      sw('altStatic', 'ALTERNATE STATIC', 'Takes the outside pressure from the cabin when the static port is blocked.', () => y.altStatic, (v) => { y.altStatic = v; }),
      sw('door', 'CABIN DOOR', 'In flight you can close it only when you fly slowly, level and trimmed (about 75 knots).', () => !ac.fail.door, (v) => { if (!v) ac.fail.door = true; else { ac.doorTry = ac.t; if (ac.onGround || (ac.ias < 90 && Math.abs(ac.roll) < 12 && Math.abs(ac.vs) < 500)) ac.fail.door = false; } }, { status: () => (ac.fail.door ? 'OPEN' : 'SHUT') }),
    ];
  }
  return [
    sw('battery', 'BAT 1+2', 'Batteries. Give electrical power.', () => y.battery, (v) => { y.battery = v; }, { group: 'ELECTRICAL / APU' }),
    sw('apu', 'APU', 'Small engine in the tail. Gives power and the air to start the engines. Wait for AVAIL.', () => y.apu, (v) => { y.apu = v; }, { status: () => (y.apu ? (ac.apuAvail ? 'AVAIL' : 'START') : '') }),
    sw('fuelPump', 'FUEL PUMPS', 'ON before engine start.', () => y.fuelPump, (v) => { y.fuelPump = v; }),
    sw('eng1', 'ENG 1 MASTER', 'Starts engine 1 (needs APU air). OFF stops it.', () => y.engMaster[0], (v) => { y.engMaster[0] = v; }, { group: 'ENGINES', status: () => (ac.engines[0].running ? 'RUN' : ac.engines[0].starting ? 'START' : '') }),
    sw('eng2', 'ENG 2 MASTER', 'Starts engine 2 (needs APU air). OFF stops it.', () => y.engMaster[1], (v) => { y.engMaster[1] = v; }, { status: () => (ac.engines[1].running ? 'RUN' : ac.engines[1].starting ? 'START' : '') }),
    sw('fire1', 'ENG 1 FIRE', 'Fire push-button: cuts fuel, air and electrics to engine 1.', () => y.fireBtn[0], (v) => { y.fireBtn[0] = v; }, { danger: true }),
    sw('agent1', 'AGENT 1', 'Fires the extinguisher into engine 1. Press the FIRE button first.', () => y.agent[0], (v) => { y.agent[0] = v; }, { danger: true }),
    sw('fire2', 'ENG 2 FIRE', 'Fire push-button for engine 2.', () => y.fireBtn[1], (v) => { y.fireBtn[1] = v; }, { danger: true }),
    sw('agent2', 'AGENT 2', 'Fires the extinguisher into engine 2.', () => y.agent[1], (v) => { y.agent[1] = v; }, { danger: true }),
    sw('spoilers', 'SPOILERS ARM', 'Ground spoilers open by themselves at touchdown. ARM before take-off and landing.', () => c.spoilersArmed, (v) => { c.spoilersArmed = v; }, { group: 'FLIGHT' }),
    sw('autobrake', 'AUTOBRAKE', 'Automatic braking. MAX for take-off, MED for landing. Click to change.', () => y.autobrake !== 'OFF', () => { y.autobrake = { OFF: 'LO', LO: 'MED', MED: 'MAX', MAX: 'OFF' }[y.autobrake]; }, { status: () => y.autobrake }),
    sw('antiIce', 'ANTI-ICE', 'Heats the wings and engine intakes. ON in cloud or rain when it is cold.', () => y.antiIce, (v) => { y.antiIce = v; }),
    sw('seatbelts', 'SEAT BELTS', 'Passenger sign.', () => y.seatbelts, (v) => { y.seatbelts = v; }),
    sw('gravityGear', 'GRAVITY GEAR', 'Opens the gear locks by hand. The gear falls by its own weight.', () => y.gravityGear, (v) => { y.gravityGear = v; }, { danger: true }),
    sw('masks', 'OXYGEN MASKS', 'Crew oxygen. Put ON at once if the cabin loses pressure or fills with smoke.', () => y.masks, (v) => { y.masks = v; }, { danger: true }),
    ...common.map((x, i) => (i === 0 ? { ...x, group: 'LIGHTS / OTHER' } : x)),
  ];
}

// ---------------------------------------------------------------------------- checklists
export function checklists(ac, route) {
  return route ? routeChecklists(ac, baseLists(ac)) : baseLists(ac);
}
function baseLists(ac) {
  const y = ac.sys, L = y.lights, c = ac.ctl, jet = ac.type === 'a320';
  const it = (text, ok) => ({ text, ok });
  if (!jet) {
    return [
      { name: 'BEFORE START', items: [it('Parking brake — SET', () => c.parkBrake), it('Battery — ON', () => y.battery), it('Beacon — ON', () => L.beacon), it('Fuel pump — ON', () => y.fuelPump || ac.anyEngine), it('Mixture — RICH', () => y.mixture), it('Throttle — IDLE', () => c.throttle < 0.15)] },
      { name: 'ENGINE START', items: [it('Magnetos — BOTH', () => y.magnetos), it('Starter — HOLD until it runs', () => ac.anyEngine), it('Oil pressure — GREEN', () => ac.engines[0].oilP > 40), it('Alternator — ON', () => y.alternator), it('Avionics — ON', () => y.avionics)] },
      { name: 'BEFORE TAKE-OFF', items: [it('Flaps — UP', () => c.flapIndex === 0), it('Trim — TAKE-OFF', () => Math.abs(c.trim) < 0.15), it('Engine instruments — GREEN', () => ac.anyEngine), it('Landing + strobe lights — ON', () => L.landing && L.strobe), it('Take-off clearance — RECEIVED', (s) => s.atc.clear.takeoff)] },
      { name: 'BEFORE LANDING', items: [it('Fuel pump — ON', () => y.fuelPump), it('Mixture — RICH', () => y.mixture), it('Landing light — ON', () => L.landing), it('Flaps — AS NEEDED', () => c.flapIndex >= 1), it('Landing clearance — RECEIVED', (s) => s.atc.clear.land)] },
      { name: 'AFTER LANDING', items: [it('Flaps — UP', () => c.flapIndex === 0), it('Strobe + landing lights — OFF', () => !L.landing && !L.strobe), it('Fuel pump — OFF', () => !y.fuelPump)] },
      { name: 'SHUT-DOWN', items: [it('Parking brake — SET', () => c.parkBrake), it('Avionics — OFF', () => !y.avionics), it('Mixture — CUT-OFF', () => !y.mixture), it('Magnetos — OFF', () => !y.magnetos), it('Beacon — OFF', () => !L.beacon), it('Battery — OFF', () => !y.battery)] },
    ];
  }
  return [
    { name: 'BEFORE START', items: [it('Parking brake — SET', () => c.parkBrake), it('Batteries — ON', () => y.battery), it('APU — AVAIL', () => ac.apuAvail || ac.anyEngine), it('Beacon — ON', () => L.beacon), it('Fuel pumps — ON', () => y.fuelPump), it('Seat belts — ON', () => y.seatbelts)] },
    { name: 'AFTER START', items: [it('Engine 2 — RUNNING', () => ac.engines[1].running), it('Engine 1 — RUNNING', () => ac.engines[0].running), it('APU — OFF', () => !y.apu), it('Probe heat — ON', () => y.pitotHeat), it('Flaps — 1', () => c.flapIndex === 1), it('Spoilers — ARMED', () => c.spoilersArmed), it('Autobrake — MAX', () => y.autobrake === 'MAX')] },
    { name: 'BEFORE TAKE-OFF', items: [it('Flaps — 1', () => c.flapIndex === 1), it('Spoilers — ARMED', () => c.spoilersArmed), it('Landing + strobe lights — ON', () => L.landing && L.strobe), it('Take-off clearance — RECEIVED', (s) => s.atc.clear.takeoff)] },
    { name: 'AFTER TAKE-OFF', items: [it('Gear — UP', () => !c.gearDown), it('Flaps — 0', () => c.flapIndex === 0), it('Spoilers — DISARMED', () => !c.spoilersArmed)] },
    { name: 'LANDING', items: [it('Gear — DOWN, 3 green', () => ac.surf.gearPos === 1), it('Flaps — FULL (or 3)', () => c.flapIndex >= 3), it('Spoilers — ARMED', () => c.spoilersArmed), it('Autobrake — LO / MED', () => y.autobrake === 'LO' || y.autobrake === 'MED'), it('Landing clearance — RECEIVED', (s) => s.atc.clear.land)] },
    { name: 'AFTER LANDING', items: [it('Flaps — 0', () => c.flapIndex === 0), it('Spoilers — DISARMED', () => !c.spoilersArmed), it('Strobe + landing lights — OFF', () => !L.landing && !L.strobe), it('Taxi light — ON', () => L.taxi)] },
    { name: 'PARKING', items: [it('Parking brake — SET', () => c.parkBrake), it('Engine masters — OFF', () => !y.engMaster[0] && !y.engMaster[1]), it('Seat belts — OFF', () => !y.seatbelts), it('Fuel pumps — OFF', () => !y.fuelPump), it('Beacon — OFF', () => !L.beacon), it('Batteries — OFF', () => !y.battery)] },
  ];
}

// ---------------------------------------------------------------------------- smart hints (free flight)
// The first rule that matches is shown. Short, one action each.
export function smartHint(s) {
  const ac = s.ac, y = ac.sys, c = ac.ctl, jet = ac.type === 'a320', sp = ac.spec.speeds;
  const cl = s.atc.clear;
  if (ac.onGround && !ac.anyEngine && !s.flags.flew) {
    if (!y.battery) return `The aircraft is cold and dark. Press ${K('O')} to open the switch panel. Turn ON the battery.`;
    if (!y.lights.beacon) return 'Turn ON the BEACON. It warns people that the engine will start.';
    if (jet) {
      if (!ac.apuAvail) return y.apu ? 'APU is starting. Wait for AVAIL.' : 'Turn ON the APU. It gives the air to start the engines.';
      if (!y.fuelPump) return 'Turn ON the FUEL PUMPS.';
      return 'Turn ON ENG 2 MASTER, wait until it runs, then ENG 1 MASTER.';
    }
    if (!y.fuelPump || !y.mixture) return 'Turn ON the FUEL PUMP and set MIXTURE RICH.';
    if (!y.magnetos) return 'Set MAGNETOS BOTH.';
    return `Hold ${K('I')} (starter) until the engine runs.`;
  }
  if (ac.onGround && ac.anyEngine && !s.flags.flew) {
    if (jet && ac.engines.some((e) => !e.running)) return 'Start the other engine: turn ON its ENG MASTER switch.';
    if (!jet && (!y.alternator || !y.avionics)) return 'Turn ON the ALTERNATOR and the AVIONICS. The screens need them.';
    const inRw = insideRunwayArea(ac.x, ac.z);
    if (!inRw && !cl.taxi) return `Press ${K('Enter')} to ask Ground for taxi clearance.`;
    if (!inRw && c.parkBrake) return `Release the parking brake: ${K('B')}. Then add a little power: hold ${K('R')}.`;
    if (!inRw && ac.z > 110) return `Taxi to holding point A1 (follow the yellow line, west end). Steer with ${K('Q')} ${K('E')}. Brake with ${K('Space')}. Stay below ${ac.spec.limits.taxiKt} knots. Map: bottom centre.`;
    if (!inRw && !cl.takeoff) return `Stop before the hold-short lines. Do the before-take-off checklist (${K('C')}). Then press ${K('Enter')} for take-off clearance.`;
    if (!inRw) return 'You are cleared. Enter the runway and line up on the centreline, heading 090.';
    if (!cl.takeoff) return `You are on the runway without a clearance. Press ${K('Enter')} now.`;
    if (c.flapIndex !== ac.spec.profile.takeoffFlaps) return `Set flaps ${ac.spec.flaps[ac.spec.profile.takeoffFlaps].label} for take-off: ${K('[')} ${K(']')}.`;
    if (ac.ias < sp.vr - 5) return `Take-off: release brakes (${K('B')}), full power (hold ${K('R')}), keep straight with ${K('Q')} ${K('E')}. At ${sp.vr} knots pull back gently (${K('S')}).`;
    return `Rotate! Pull back gently (${K('S')}) to ${ac.spec.profile.rotatePitch} degrees nose up.`;
  }
  if (!ac.onGround) {
    if (ac.stallWarn) return `STALL WARNING. Push the nose down (${K('W')}) and add full power (${K('R')}).`;
    if (jet && c.gearDown && ac.ra > 400 && ac.vs > 300 && !s.flags.approach) return `Positive climb: gear up (${K('G')}).`;
    const geo = approachGeometry('09', ac.x, ac.y, ac.z);
    const onFinal = geo.dist > 0 && geo.dist < 12000 && Math.abs(geo.xtk) < 600 && hdgErr(s, 90) < 30;
    if (onFinal) {
      if (!cl.land) return `You are on final. Press ${K('Enter')} for landing clearance.`;
      if (jet && !c.gearDown) return `Gear down: ${K('G')}.`;
      if (c.flapIndex < ac.spec.flaps.length - 1 && geo.dist < 7000) return `Set landing flaps: ${K(']')}. Fly ${sp.vapp} knots.`;
      if (ac.ra < 60) return `Flare: close the throttle (${K('F')}) and pull back gently. Look at the far end of the runway.`;
      return `Fly ${sp.vapp} knots. PAPI lights: 2 white + 2 red = correct path. More red = too low. More white = too high.`;
    }
    if (ac.ra < 1200 && ac.vs > 200 && ac.x > -1500 && ac.x < 6000) return jet ? `Climb at ${sp.v2 + 10}-${sp.v2 + 20} knots. At 1500 ft reduce thrust and retract the flaps (${K('[')}).` : `Climb at ${sp.vy} knots. Hold the speed with pitch. Level off at 1000 ft.`;
    return `Circuit: fly heading 360, then 270 (runway on your left), then 180, then 090 to land. Autopilot: ${K('Z')}. Ask to land: ${K('Enter')}.`;
  }
  if (ac.onGround && s.flags.flew) {
    if (ac.gs > 15) return `Brake with ${K('Space')}. Keep straight with ${K('Q')} ${K('E')}.${jet ? ' Hold ' + K('F') + ' for reverse thrust.' : ''}`;
    if (onRunway(ac.x, ac.z)) return 'Leave the runway at the next exit (turn right). Then stop past the hold line.';
    if (!stopped(s)) return 'Taxi to parking. Flaps up, strobes off.';
    if (ac.anyEngine) return `Set the parking brake (${K('B')}). Shut down: ${jet ? 'ENG MASTERS off' : 'MIXTURE off, MAGNETOS off'} (panel ${K('O')}).`;
    return 'Engines are off. Beacon OFF, battery OFF. Flight complete. Press Esc for your debrief.';
  }
  return '';
}

// ---------------------------------------------------------------------------- route flights: lists, hints, the failure of the day
const qnhOf = (s, there) => Math.round(s.wx.report(there ? s.flight.dest : s.flight.route.from).qnh);
/** The normal lists with the work of a journey between them. */
function routeChecklists(ac, lists) {
  const y = ac.sys, c = ac.ctl, jet = ac.type === 'a320', it = (text, ok) => ({ text, ok }), qnh = (there) => it('Altimeter — QNH', (s) => !s.std && Math.abs(ac.baro - qnhOf(s, there)) < 1.5);
  lists[1].items.push(qnh(false));
  const add = jet ? [
    { name: 'CLIMB', items: [it('Altimeter — STANDARD', (s) => s.std), it('Landing lights — OFF', () => !y.lights.landing)] },
    { name: 'DESCENT', items: [it('Lower altitude — CLEARED', (s) => s.atc.clearedFt !== null && s.atc.clearedFt < s.flight.route.cruiseFt || s.atc.clear.land), it('Seat belts — ON', () => y.seatbelts), it('Landing lights — ON', () => y.lights.landing), qnh(true)] },
  ] : [
    { name: 'CRUISE', items: [it('Flaps — UP', () => c.flapIndex === 0), it('Power — 2,200 to 2,500 RPM', () => ac.engines[0].rpm > 2150 && ac.engines[0].rpm < 2550), it('Fuel pump — OFF', () => !y.fuelPump)] },
    { name: 'DESCENT', items: [it('Fuel pump — ON', () => y.fuelPump), it('Landing light — ON', () => y.lights.landing), qnh(true)] },
  ];
  lists.splice(jet ? 4 : 3, 0, ...add); return lists;
}
/** The list of the flight phase now (main.js phaseIdx). */
export function routeList(s) {
  const ac = s.ac, jet = ac.type === 'a320', L = s.cl.lists, F = s.flight, at = (n) => L.findIndex((l) => l.name === n);
  if (ac.onGround) return s.flags.landed ? L.length - 1 : 2;
  if (F.plan.last || s.atc.clear.land) return at(jet ? 'LANDING' : 'BEFORE LANDING');
  if (F.data(ac).todNm < 6) return at('DESCENT');
  return jet ? at(ac.altFt > 10000 ? 'CLIMB' : 'AFTER TAKE-OFF') : ac.ra > 1000 ? at('CRUISE') : 2;
}
/** What the crew sees when the failure of the day comes. Some failures show nothing: the pilot has to find them. */
export function routeFailure(s, kind) {
  const jet = s.ac.type === 'a320', t = { hydraulics: 'HYD G+Y SYS LO PR', alternator: jet ? 'ELEC GEN FAULT' : 'LOW VOLTS', pitotBlocked: jet ? 'NAV ADR DISAGREE — speeds are not reliable' : '' }[kind];
  s.failT = s.t; if (t) s.banner(t, kind === 'hydraulics' ? 'warn' : 'caution', 6);
}
const FAIL_HINT = {
  hydraulics: 'Hydraulic failure: no flaps, no spoilers, weak brakes. Slow down early. Use a long, dry runway.',
  pitotBlocked: 'The airspeed is wrong. Hold the normal pitch and power. Compare with the ground speed.',
  alternator: `No charging. Alternator OFF, then ON one time (${K('O')}). Then switch off what you do not need.`,
  flapsJam: 'Move the flaps early: if they stop, land faster with the flaps where they are.',
};
/** One short action at a time, for the whole journey. smartHint() still helps at the stand and on the final approach. */
export function routeHint(s) {
  const ac = s.ac, c = ac.ctl, y = ac.sys, ap = s.ap, jet = ac.type === 'a320', sp = ac.spec.speeds, A = s.atc, F = s.flight, R = F.route, r = s.route, ask = A.prompt(), E = AIRPORT.runway.ends['09'], ft = (v) => `${Math.round(v).toLocaleString('en-US')} feet`, call = `Press ${K('Enter')}: ${ask.charAt(0).toLowerCase()}${ask.slice(1)}.`;
  const place = F.plan.next.mark?.replace(/^The /, 'the ') || F.plan.next.id;
  const local = () => smartHint(s).replace(/^Circuit: .*/, jet ? `Follow the ILS to runway ${E.name}. Slow down early: gear and flaps before 1,000 feet.` : `Turn to runway ${E.name}. Hold 65 knots and aim at the runway numbers.`).replace('heading 090', `heading ${E.name}0`).replace(/PAPI lights: 2 white \+ 2 red/, AIRPORT.uncontrolled ? 'PAPI lights: 1 white + 1 red' : '$&').replace(' (follow the yellow line, west end)', ': follow the yellow line').replace('ask Ground', AIRPORT.uncontrolled ? 'ask Information' : 'ask Ground');
  if (ac.onGround) {
    if (r.onBlocks) return `On blocks. Finish the last checklist (${K('C')}), then ${K('Enter')} for your result.`;
    if (s.flags.flew && !ac.anyEngine && stopped(s) && !c.parkBrake) return `Set the parking brake: ${K('B')}.`;
    if (s.flags.flew) return ask && !ask.startsWith('Wait') ? call : local();
    if (jet && !ac.anyEngine && ask && !ask.startsWith('Wait')) return call;
    if (ac.anyEngine && (s.std || Math.abs(ac.baro - qnhOf(s)) > 1.5)) return `Set the altimeter to QNH ${qnhOf(s)}.`;
    return local();
  }
  if (ac.stallWarn || (jet && c.gearDown && ac.ra > 400 && ac.vs > 300 && !A.clear.land)) return smartHint(s);
  if (r.divert && !r.divert.stay) return `${r.divert.why} ${K('F7')} divert to ${r.divert.alt}. ${K('F8')} stay on the route.`;
  if (F.failure && s.t - s.failT < 40) return FAIL_HINT[F.failure];
  if (ask && !ask.startsWith('Wait')) return call;
  const d = r.id ? r : F.data(ac), cleared = A.clearedFt;
  if (F.plan.last) {
    if (jet && E.ilsId && !ap.apprArmed && !ap.locCaptured && ac.ra > 1200) return ap.on ? `Arm the approach: click APPR. The ILS is ${E.ilsId}.` : `Follow the ILS ${E.ilsId}: keep both diamonds in the centre.`;
    return local();
  }
  if (ac.vs > 200 && d.todNm > 0 && ac.altFt < R.cruiseFt - 500) {
    if (jet && ac.ra > 1500 && c.flapIndex > 0) return `Accelerate to 210 knots and retract the flaps: ${K('[')}.`;
    if (jet && ac.altFt > 10000 && !s.std) return 'Above 10,000 feet: set the altimeter to STANDARD.';
    if (!ap.on && ac.ra > (jet ? 800 : 500)) return `Autopilot: ${K('Z')}. NAV follows the magenta line to ${F.plan.next.id}.`;
    if (jet && cleared && cleared > ap.altSel + 100) return `You are cleared to ${ft(cleared)}. Select it on the autopilot.`;
    return jet ? `Climb to ${ft(cleared || R.cruiseFt)}. ${ac.altFt < 10000 ? 'Not faster than 250 knots below 10,000 feet.' : `Speed ${R.climbKt || R.cruiseKt} knots.`}` : `Climb at ${sp.vy} knots to ${ft(R.cruiseFt)}. Next point: ${place}.`;
  }
  if (d.todNm < 0) {
    if (jet && cleared !== null && cleared > R.cruiseFt - 300 && !F.goArounds) return 'Wait for the clearance before you descend.';
    const low = jet ? cleared ?? F.path.first[1] : F.path.first[1];
    if (jet && s.std && ac.altFt < 10000 || !s.std && Math.abs(ac.baro - qnhOf(s, true)) > 1.5) return `Set the altimeter to QNH ${qnhOf(s, true)}.`;
    if (d.devFt > 1000) return `You are ${ft(Math.round(d.devFt / 100) * 100)} above the descent path. ${jet ? `Use the speed brake: ${K('X')}.` : 'Reduce the power.'}`;
    if (ac.altFt > low + 300) return `Descend to ${ft(low)}. ${jet && ac.altFt < 10000 ? 'Not faster than 250 knots.' : jet ? 'About 300 feet for each mile.' : '500 feet per minute.'}`;
    if (jet && d.toGoNm < F.path.first[0] + 5) return `Slow down before the approach: 190 knots, flaps 1 ${K(']')}.`;
    return jet ? `Level at ${ft(low)}. Next point: ${F.plan.next.id}.` : 'Join the left circuit: keep the runway on your left.';
  }
  if (jet && ac.altFt > 10000 && !s.std) return 'Above 10,000 feet: set the altimeter to STANDARD.';
  if (d.todNm < 6 && jet && !F.goArounds) return cleared !== null && cleared < R.cruiseFt - 300 ? `Start down in ${d.todNm.toFixed(0)} miles, to ${ft(cleared)}.` : 'The descent starts soon. Ask for a lower altitude.';
  return s.accel.max > 1 ? `Level flight. Time can go faster: ${K('.')} and ${K(',')}.` : ap.on ? `Follow the plan to ${place}. Compare the fuel with your reserve.` : `Hold ${ft(R.cruiseFt)}. Autopilot: ${K('Z')}.`;
}

// ---------------------------------------------------------------------------- lessons
const L = (o) => o;
export const LESSONS = [
  L({
    id: 'l1', aircraft: 'c172', title: '1. First flight: what the controls do', minutes: 6,
    goal: 'You start in the air. The aircraft flies by itself. You learn pitch, roll and power.',
    setup(s) { START.air(s, { x: -9000, z: -2500, altFt: 3000, hdg: 90, ias: 100 }); },
    steps: [
      { title: 'Watch the horizon', act: 'The aircraft is level at 3,000 feet.', say: 'Welcome. I am your instructor. We are at 3000 feet and the aircraft is trimmed: it flies by itself. Do not touch anything. Look at the big screen at the bottom left. Left tape: speed in knots. Right tape: altitude in feet. Middle: blue is sky, brown is ground.', hint: 'Just watch for a few seconds.', check: (s, st) => st.t > 9 },
      { title: 'Raise the nose', act: `Hold ${K('S')} gently to reach 10°.`, say: `Pitch. Pull the yoke back gently and hold the nose about 10 degrees above the horizon.`, hint: `Hold ${K('S')} or ${K('↓')} (pull back = nose up).`, check: (s, st, dt) => held(st, s.ac.pitch > 8, 1.5, dt) },
      { title: 'Lower the nose', act: `Hold ${K('W')} to reach 5° below level.`, say: 'See? The speed goes down and the altitude goes up. You traded speed for height. Now push forward gently: nose 5 degrees below the horizon.', hint: `Hold ${K('W')} or ${K('↑')} (push = nose down).`, check: (s, st, dt) => held(st, s.ac.pitch < -3, 1.5, dt) },
      { title: 'Level the nose', act: `Tap ${K('S')} to hold the nose between 0° and 4°.`, say: 'Now the speed goes up and we lose height. Bring the nose back to the horizon and keep it there.', hint: 'Small, gentle inputs. Aim for pitch between 0 and 4 degrees.', check: (s, st, dt) => held(st, s.ac.pitch > -1 && s.ac.pitch < 5 && Math.abs(s.ac.vs) < 500, 4, dt) },
      { title: 'Bank left', act: `Hold ${K('A')} until the bank reaches 20° left.`, say: 'Roll. Turn the yoke left until the bank angle is 20 degrees. The pointer at the top of the attitude display shows the bank angle.', hint: `Hold ${K('A')} or ${K('←')}. Release when you see 20 degrees.`, check: (s, st, dt) => held(st, s.ac.roll < -14 && s.ac.roll > -35, 2, dt) },
      { title: 'Bank right', act: `Hold ${K('D')} until the bank reaches 20° right.`, say: 'We are turning left. Look at the heading numbers: they go down. A bank makes a turn. Now roll to the right, 20 degrees.', hint: `Hold ${K('D')} or ${K('→')}.`, check: (s, st, dt) => held(st, s.ac.roll > 14 && s.ac.roll < 35, 2, dt) },
      { title: 'Level the wings', act: `Tap ${K('A')} until the bank pointer reads 0°.`, say: 'Good. Level the wings.', hint: 'Roll left until the bank pointer is in the centre.', check: (s, st, dt) => held(st, Math.abs(s.ac.roll) < 4, 3, dt) },
      { title: 'Power to idle', act: `Hold ${K('F')} until the throttle reaches 0%.`, say: 'Power. Pull the throttle to idle. Listen to the engine and watch the nose.', hint: `Hold ${K('F')} until the engine is at idle.`, check: (s, st, dt) => held(st, s.ac.ctl.throttle < 0.05, 3, dt) },
      { title: 'Full power', act: `Hold ${K('R')} until the throttle reaches 100%.`, say: 'With less power the nose drops and we descend. Pitch controls speed, power controls climb or descent. Now full power.', hint: `Hold ${K('R')}.`, check: (s, st, dt) => held(st, s.ac.ctl.throttle > 0.95, 3, dt) },
      { title: 'Set cruise power', act: `Tap ${K('F')} until the engine shows 2,300 RPM.`, say: 'Now set cruise power, about 2300 RPM. Look at the RPM gauge on the right screen.', hint: `Use ${K('R')} and ${K('F')}. Aim for 2200 to 2400 RPM.`, check: (s, st, dt) => held(st, s.ac.engines[0].rpm > 2150 && s.ac.engines[0].rpm < 2450, 3, dt) },
      { title: 'Trim the nose', act: `Hold ${K('U')} or ${K('J')} for 1 second.`, say: 'Trim. If you must hold the yoke to keep the nose in place, use the trim wheel. It holds the force for you. Press nose-up or nose-down trim a few times and feel the change.', hint: `${K('U')} = trim nose up, ${K('J')} = trim nose down.`, check: (s, st) => { st.t0 ??= s.ac.ctl.trim; return Math.abs(s.ac.ctl.trim - st.t0) > 0.03; } },
      { title: 'Fly level', act: `Stay level within 150 feet for 20 seconds with ${K('W')} and ${K('S')}.`, say: 'Last task. Fly straight and level for 20 seconds. Keep the altitude within 150 feet and the wings level. Small corrections. Look, correct, wait.', hint: 'Watch the vertical speed needle. Keep it near zero.', check: (s, st, dt) => { st.a0 ??= s.ac.altFt; if (Math.abs(s.ac.altFt - st.a0) > 150 || Math.abs(s.ac.roll) > 10) { st.h = 0; st.a0 = s.ac.altFt; } return held(st, true, 20, dt); } },
    ],
    done: 'You controlled pitch, roll and power. Every flight is only these three things, done at the right time.',
  }),
  L({
    id: 'l2', aircraft: 'c172', title: '2. Engine start and taxi', minutes: 10,
    lead: 'Start the engine. Taxi to the holding point and stop before the line.',
    goal: 'Start a cold aircraft with the real switch sequence. Taxi to the runway holding point. Stop before the line.',
    setup(s) { START.cold(s); },
    steps: [
      { title: 'Open the switches', act: `Press ${K('O')} to open the switch panel.`, say: 'The aircraft is cold and dark. A pilot never starts from memory only. We use a flow, then a checklist. Open the switch panel.', hint: `Press ${K('O')}. The checklist is on ${K('C')}.`, check: (s) => s.ui.switchesOpen },
      { title: 'Battery on', act: 'Click BATTERY to switch it on.', say: 'Battery master switch ON. This gives electrical power.', hint: 'Click BATTERY.', hi: ['battery'], check: (s) => s.ac.sys.battery },
      { title: 'Beacon on', act: 'Click BEACON to switch it on.', say: 'Beacon ON. The red flashing light tells everyone near us that the propeller will turn. A propeller can kill.', hint: 'Click BEACON.', hi: ['beacon'], check: (s) => s.ac.sys.lights.beacon },
      { title: 'Fuel on', act: 'Click FUEL PUMP and MIXTURE RICH to switch both on.', say: 'Fuel pump ON and mixture RICH. Now fuel goes to the engine.', hint: 'Click FUEL PUMP and MIXTURE RICH.', hi: ['fuelPump', 'mixture'], check: (s) => s.ac.sys.fuelPump && s.ac.sys.mixture },
      { title: 'Magnetos on', act: 'Click MAGNETOS BOTH to switch it on.', say: 'Magnetos to BOTH. The magnetos make the sparks.', hint: 'Click MAGNETOS BOTH.', hi: ['magnetos'], check: (s) => s.ac.sys.magnetos },
      { title: 'Start the engine', act: `Hold ${K('I')} until the engine runs.`, say: 'Look outside. Nobody is near the propeller. Call "Clear prop!" and hold the starter until the engine runs.', hint: `Hold ${K('I')} (or hold the START button).`, hi: ['starter'], check: (s) => s.ac.anyEngine },
      { title: 'Power the screens', act: 'Click ALTERNATOR and AVIONICS to switch both on.', say: 'The engine runs. Check the oil pressure: it must be green in 30 seconds. Now alternator ON and avionics ON.', hint: 'Click ALTERNATOR and AVIONICS. The screens come on.', hi: ['alternator', 'avionics'], check: (s) => s.ac.sys.alternator && s.ac.sys.avionics },
      { title: 'Set the lights', act: 'Click NAV and TAXI on, then FUEL PUMP off.', say: 'Navigation lights ON, taxi light ON. Then fuel pump OFF: the engine pump does the work now.', hint: 'Click NAV and TAXI. Click FUEL PUMP off.', hi: ['nav', 'taxi', 'fuelPump'], check: (s) => s.ac.sys.lights.nav && s.ac.sys.lights.taxi && !s.ac.sys.fuelPump },
      { title: 'Ask for taxi', act: `Press ${K('Enter')} to ask Ground for taxi clearance.`, say: 'We must not move without a clearance. Call Ground and ask for taxi.', hint: `Press ${K('Enter')} to talk on the radio.`, check: (s) => s.atc.clear.taxi },
      { title: 'Start to roll', act: `Press ${K('B')}, then hold ${K('R')} until you reach 3 knots.`, say: 'We are cleared to holding point Alpha 1 by taxiways Charlie and Alpha. Release the parking brake and add a little power. When we move, pull the power back.', hint: `${K('B')} parking brake. Hold ${K('R')} a short time for power. ${K('O')} closes the panel.`, check: (s) => !s.ac.ctl.parkBrake && s.ac.gs > 1.5 },
      { title: 'Turn onto Alpha', act: `Turn left with ${K('Q')} onto heading 270, below 15 knots.`, say: 'Test the brakes now, at low speed. Then taxi straight ahead to the big taxiway and turn left. Steer with your feet. Follow the yellow line. Walking speed in the turns.', hint: `${K('Space')} brakes. ${K('Q')} left, ${K('E')} right. Keep below 15 knots.`, check: (s) => s.ac.z < 215 && hdgErr(s, 270) < 25 },
      { title: 'Follow Alpha', act: `Follow the yellow line west with ${K('Q')} and ${K('E')}, below 15 knots.`, say: 'Good. Now follow taxiway Alpha to the west end. Use the map on the centre screen. Keep the speed below 15 knots: an aircraft has narrow wheels and wide wings.', hint: 'The runway is on your right. Go to the last taxiway on the right (A1).', check: (s) => s.ac.x < -1380 },
      { title: 'Stop at A1', act: `Turn right, stop before the line with ${K('Space')}, then press ${K('B')}.`, say: 'Turn right onto Alpha 1 and stop before the yellow hold-short lines. Two solid lines and two dashed lines. Solid lines on your side mean: STOP.', hint: 'Stop with the nose behind the lines. Then set the parking brake.', check: (s, st, dt) => held(st, s.ac.z < 110 && s.ac.z > 76 && stopped(s) && s.ac.ctl.parkBrake, 1.5, dt) },
    ],
    fail(s) { if (insideRunwayArea(s.ac.x, s.ac.z)) return 'Runway incursion. Stop before the line and request clearance. To cross it without clearance is one of the most dangerous errors on an airport.'; return null; },
    done: 'You started the aircraft and taxied to the runway safely. Slow is professional.',
  }),
  L({
    id: 'l3', aircraft: 'c172', title: '3. Take-off and climb', minutes: 6,
    goal: 'Take off from runway 09, climb at 74 knots, level off at 1000 feet.',
    setup(s) { START.runway(s); },
    steps: [
      { title: 'Ask for take-off', act: `Press ${K('Enter')} to ask the tower for take-off clearance.`, say: 'We are lined up on runway 09. Before-take-off checks: flaps UP, trim neutral, landing lights and strobes ON, engine green. Ask the tower for take-off clearance.', hint: `Press ${K('Enter')}.`, check: (s) => s.atc.clear.takeoff },
      { title: 'Full power', act: `Press ${K('B')}, then hold ${K('R')} to reach 100% power.`, say: 'Cleared for take-off. Release the parking brake. Then full power, smoothly, in 3 seconds.', hint: `${K('B')} releases the brake. Hold ${K('R')} until the throttle is full.`, check: (s) => !s.ac.ctl.parkBrake && s.ac.ctl.throttle > 0.95 },
      { title: 'Hold the centreline', act: `Steer with ${K('Q')} and ${K('E')} until the speed reaches 55 knots.`, say: 'Keep the aircraft on the centreline with the rudder. The propeller pulls to the left, so you need a little right rudder. Do not pull yet. Wait for 55 knots.', hint: `${K('Q')} ${K('E')} rudder. Watch the speed tape.`, check: (s) => s.ac.ias >= 53 },
      { title: 'Lift off', act: `Hold ${K('S')} gently to raise the nose to 8°.`, say: 'Rotate! Pull back gently until the nose is 8 degrees up. The aircraft will fly off by itself.', hint: `Gentle ${K('S')}. Do not pull hard: a high nose at low speed is a stall.`, check: (s) => !s.ac.onGround && s.ac.ra > 50 },
      { title: 'Climb', act: `Use ${K('S')} and ${K('W')} to climb at 74 knots to 1,000 feet.`, say: 'We are flying. Now hold 74 knots with the pitch. If the speed is low, lower the nose. If it is high, raise the nose. Keep the wings level. Full power stays.', hint: 'Speed 70 to 80 knots. Climb to 1000 feet.', check: (s) => s.ac.altFt > 900 },
      { title: 'Level off', act: `Hold 1,000 feet with ${K('W')}, then set 2,300 RPM with ${K('F')}.`, say: 'Coming to 1000 feet. Lower the nose to the horizon, let the speed build to 90 knots, then reduce power to about 2300 RPM. Then trim.', hint: `Level off: ${K('W')} gently, then ${K('F')} to 2300 RPM, then trim ${K('U')} ${K('J')}.`, check: (s, st, dt) => held(st, Math.abs(s.ac.altFt - 1013) < 150 && Math.abs(s.ac.vs) < 300 && s.ac.ias > 75, 8, dt) },
    ],
    fail(s) { if (!s.atc.clear.takeoff && s.ac.gs > 12) return 'You started the take-off without a clearance.'; return null; },
    done: 'A good take-off: centreline, rotate at the right speed, climb at the right speed, level off, trim.',
  }),
  L({
    id: 'l4', aircraft: 'c172', title: '4. Turns, climbs and descents', minutes: 8,
    goal: 'Turn to exact headings, climb and descend to exact altitudes. This is the base of all flying.',
    setup(s) { START.air(s, { x: -3000, z: -3000, altFt: 2000, hdg: 90, ias: 100 }); },
    steps: [
      { title: 'Turn left', act: `Bank 20° left with ${K('A')} and roll out on heading 360.`, say: 'We are at 2000 feet, heading 090. Turn left to heading 360. Use 20 degrees of bank. In a turn the nose wants to drop, so pull back a little to hold the altitude. Roll out 10 degrees before the heading.', hint: 'Bank 20 degrees left. Heading 360 = north. Hold 2000 feet.', check: (s, st, dt) => held(st, hdgErr(s, 0) < 10 && Math.abs(s.ac.roll) < 6, 4, dt) },
      { title: 'Turn right', act: `Bank 20° right with ${K('D')} and roll out on heading 090.`, say: 'Good. Now turn right to heading 090. Keep 2000 feet, plus or minus 150.', hint: 'Bank 20 degrees right. Look at the altitude tape during the turn.', check: (s, st, dt) => held(st, hdgErr(s, 90) < 10 && Math.abs(s.ac.roll) < 6, 4, dt) },
      { title: 'Climb', act: `Hold ${K('R')}, then climb at 80 knots with ${K('S')} to 3,000 feet.`, say: 'Climb to 3000 feet. Full power, then raise the nose to hold 80 knots. Power first, then pitch.', hint: `Hold ${K('R')} for full power. Pitch for 75 to 85 knots.`, check: (s) => s.ac.altFt > 2900 },
      { title: 'Level off', act: `Hold 3,000 feet for 8 seconds with ${K('W')} and ${K('S')}.`, say: 'Level off at 3000. Nose to the horizon, wait for 100 knots, then power to 2300 RPM, then trim. Pitch, power, trim: always in this order.', hint: 'Hold 3000 feet, plus or minus 150, for 8 seconds.', check: (s, st, dt) => held(st, Math.abs(s.ac.altFt - 3000) < 150 && Math.abs(s.ac.vs) < 300, 8, dt) },
      { title: 'Descend', act: `Use ${K('F')} to descend at 500 feet per minute to 2,000 feet.`, say: 'Descend to 2000 feet at 500 feet per minute. Reduce power to about 1700 RPM and let the nose come down a little. Keep 90 to 100 knots.', hint: `${K('F')} to reduce power. Watch the vertical speed: -500.`, check: (s) => s.ac.altFt < 2120 },
      { title: 'Level off', act: `Add power with ${K('R')} and hold 2,000 feet for 8 seconds.`, say: 'Level off at 2000 feet. Add power back to 2300 RPM as you raise the nose.', hint: 'Hold 2000 feet, plus or minus 150, for 8 seconds.', check: (s, st, dt) => held(st, Math.abs(s.ac.altFt - 2000) < 150 && Math.abs(s.ac.vs) < 300, 8, dt) },
    ],
    done: 'You can put the aircraft where you want it. Next we go to the edge of the envelope: the stall.',
  }),
  L({
    id: 'l5', aircraft: 'c172', title: '5. Stall and recovery', minutes: 6,
    lead: 'Recognise a stall and recover at a safe height.',
    goal: 'Feel a stall at a safe height and recover from it. Every pilot must know this before the first solo.',
    setup(s) { START.air(s, { x: -3000, z: -3500, altFt: 4500, hdg: 90, ias: 95 }); s.mon.allow.stall = true; },
    steps: [
      { title: 'Power to idle', act: `Hold ${K('F')} until the throttle reaches 0%.`, say: 'A wing stalls when the angle between the wing and the air is too large. It is not about the engine. We are at 4500 feet, safe. Close the throttle fully.', hint: `Hold ${K('F')} to idle.`, check: (s) => s.ac.ctl.throttle < 0.05 },
      { title: 'Slow down', act: `Pull back slowly with ${K('S')} until the stall horn sounds.`, say: 'Now try to hold the altitude. As the speed goes down you must pull back more and more. Keep the wings level with small inputs. Wait for the stall warning horn.', hint: `Pull back slowly with ${K('S')}. The horn sounds about 5 knots before the stall.`, check: (s) => s.ac.stallWarn },
      { title: 'Feel the stall', act: `Keep holding ${K('S')} until the nose drops by itself.`, say: 'That is the stall warning. Keep pulling. The aircraft shakes, then the nose drops even with the yoke back. That is the stall.', hint: 'Keep pulling until the nose drops by itself.', check: (s, st) => { if (s.ac.stalled) { s.flags.stallAlt = s.ac.altFt; return true; } return false; } },
      { title: 'Recover', act: `Push ${K('W')}, then hold ${K('R')}, and climb above 65 knots.`, say: 'Recover! Yoke FORWARD first to make the wing fly again. Then full power. Then level the wings. Then pull out of the dive gently.', hint: `${K('W')} push, then hold ${K('R')}. Do not pull back early: you will stall again.`, check: (s, st, dt) => held(st, !s.ac.stallWarn && s.ac.ias > 65 && s.ac.vs > 0 && s.ac.ctl.throttle > 0.9, 3, dt) },
      { title: 'Climb away', act: `Use ${K('S')} and ${K('W')} to climb at 74 knots for 5 seconds.`, say: 'Climb back at 74 knots and level off.', hint: 'Positive climb for 5 seconds.', check: (s, st, dt) => { if (held(st, s.ac.vs > 200 && s.ac.ias > 65, 5, dt)) { s.flags.stallLoss = Math.round(s.flags.stallAlt - (s.flags.minAltAfterStall ?? s.ac.altFt)); return true; } s.flags.minAltAfterStall = Math.min(s.flags.minAltAfterStall ?? 1e9, s.ac.altFt); return false; } },
    ],
    done: (s) => `Recovered. You lost about ${Math.max(0, s.flags.stallLoss || 0)} feet. A good recovery loses less than 300 feet. Remember: near the ground there is no room. That is why approach speed is sacred.`,
  }),
  L({
    id: 'l6', aircraft: 'c172', title: '6. Approach and landing', minutes: 5,
    lead: 'From three miles out, follow the PAPI at 65 knots. Flare and land on the centreline.',
    goal: 'You start on a 3 mile final. Follow the PAPI lights, hold 65 knots, flare and land on the centreline.',
    setup(s) { START.final(s, 3); s.atc.clear.land = true; },
    steps: [
      { title: 'Follow the PAPI', act: `Keep two white, two red, at 65 knots with ${K('R')} and ${K('F')}.`, say: 'The runway is ahead. We are on a 3 degree path, flaps full, 65 knots. Look at the 4 PAPI lights left of the runway. Two white and two red: on the path. More red: too low. More white: too high. Keep the two big white blocks on the runway at the same place in the window.', hint: 'Pitch holds the aiming point. Power holds 65 knots. Small corrections.', check: (s) => s.ac.ra < 300 },
      { title: 'Short final', act: `Hold 65 knots with ${K('R')} and ${K('F')} down to the runway.`, say: 'Short final. Speed 65. If the speed drops, add power now. Never dive at the runway.', hint: `${K('R')} / ${K('F')} for speed. Keep the centreline with small bank.`, check: (s) => s.ac.ra < 25 },
      { title: 'Flare', act: `At 25 feet hold ${K('F')} to idle, then pull ${K('S')} gently.`, say: 'Flare. Throttle to idle. Look at the far end of the runway. Pull back slowly, more and more, and try to keep flying just above the runway. Let the main wheels touch first.', hint: `Hold ${K('F')} to idle. Gentle ${K('S')}. Do not push forward.`, check: (s) => s.ac.onGround },
      { title: 'Brake', act: `Steer with ${K('Q')} and ${K('E')}, then hold ${K('Space')} to stop.`, say: 'Touchdown. Keep straight with the rudder. Let the nose come down gently. Then brake.', hint: `${K('Q')} ${K('E')} to stay on the centreline. ${K('Space')} to brake.`, check: (s) => stopped(s) },
    ],
    done: (s) => `Landed. Touchdown was ${Math.round(s.td?.fpm ?? 0)} feet per minute, ${Math.abs(s.td?.z ?? 0).toFixed(0)} m from the centreline. Under 200 is good. Under 100 is a "greaser".`,
  }),
  L({
    id: 'l7', aircraft: 'c172', title: '7. The full circuit', minutes: 10,
    lead: 'Fly downwind, turn onto base, then fly final and land.',
    goal: 'Fly the rectangle around the airport and land: downwind, base, final. This is what a student flies before the first solo.',
    setup(s) { START.air(s, { x: 1800, z: -1900, altFt: 1013, hdg: 270, ias: 90 }); },
    steps: [
      { title: 'Call the tower', act: `Press ${K('Enter')} to ask the tower for landing.`, say: 'We are on the downwind leg at 1000 feet, heading 270. The runway is on your left side. Call the tower for landing.', hint: `Press ${K('Enter')}.`, check: (s) => s.atc.clear.land || s.atc.state === 'pattern' },
      { title: 'Fly downwind', act: `Press ${K('O')} for FUEL PUMP and hold 1,000 feet, heading 270.`, say: 'Before-landing checks: fuel pump ON, mixture RICH, landing light ON. Keep 1000 feet and 90 knots until we are next to the landing threshold: the west end of the runway.', hint: `Open ${K('O')} for the fuel pump. Fly heading 270. Watch the map.`, check: (s) => s.ac.x < -1500 },
      { title: 'Start down', act: `Press ${K('F')} to 1,600 RPM, then ${K(']')} for flaps 10.`, say: 'Abeam the threshold. Reduce power to about 1600 RPM, flaps 10, and start a slow descent at 80 knots.', hint: `${K('F')} power back. ${K(']')} flaps one step. Descend about 400 feet per minute.`, check: (s) => s.ac.x < -3400 && s.ac.ctl.flapIndex >= 1 },
      { title: 'Turn base', act: `Bank left with ${K('A')} to heading 180, then ${K(']')} for flaps 20.`, say: 'The threshold is 45 degrees behind your left shoulder. Turn left to heading 180: the base leg. Flaps 20, speed 70.', hint: `Bank left 20 degrees to heading 180. ${K(']')} for flaps 20.`, check: (s, st, dt) => held(st, hdgErr(s, 180) < 20, 2, dt) },
      { title: 'Turn final', act: `Bank left with ${K('A')} to heading 090, no more than 30°.`, say: 'Watch the runway on your left. Start the turn to final early so you roll out on the centreline. Heading 090.', hint: 'Turn left to 090. Do not bank more than 30 degrees. Never pull hard in this turn.', check: (s, st, dt) => held(st, hdgErr(s, 90) < 15 && Math.abs(s.ac.z) < 250, 2, dt) },
      { title: 'Final approach', act: `Press ${K(']')} for full flaps, hold 65 knots with ${K('R')} and ${K('F')}.`, say: 'Final. Full flaps, 65 knots. Use the PAPI. Ask for landing clearance if you do not have it.', hint: `${K(']')} full flaps. ${K('Enter')} for the clearance.`, check: (s) => s.ac.ra < 40 },
      { title: 'Land and stop', act: `Hold ${K('F')} to idle, pull ${K('S')} gently, then brake with ${K('Space')}.`, say: 'Flare: idle, look far, pull back slowly. Then keep straight and brake.', hint: `${K('F')} idle, gentle ${K('S')}, then ${K('Space')}.`, check: (s) => stopped(s) && s.flags.landed },
    ],
    done: (s) => `Circuit complete. Touchdown ${Math.round(s.td?.fpm ?? 0)} feet per minute. When your instructor sees three good ones in a row, he gets out and says: "Now fly one alone."`,
  }),
  L({
    id: 'l8', aircraft: 'c172', title: '8. Crosswind landing', minutes: 5, wx: 'crosswind',
    lead: 'Correct for a 14-knot crosswind from the right. Straighten before touchdown.',
    goal: 'The wind blows from the right at 14 knots. Fly with the nose into the wind, then straighten before touchdown.',
    setup(s) { START.final(s, 3); s.atc.clear.land = true; },
    steps: [
      { title: 'Crab right', act: `Point the nose right with ${K('D')} and hold 65 knots.`, say: 'The wind comes from the right side. If you point at the runway, the wind pushes you left. So point the nose a little right, into the wind. This is the crab. Keep the aircraft moving along the centreline.', hint: 'Nose a few degrees right of the runway. Watch your track, not your nose.', check: (s) => s.ac.ra < 200 },
      { title: 'Keep the crab', act: `Stay on the centreline with ${K('A')} and ${K('D')} at 65 knots.`, say: 'Keep the crab. Do not straighten yet. The windsock next to the runway shows the wind.', hint: 'Stay on the centreline. 65 to 70 knots.', check: (s) => s.ac.ra < 25 },
      { title: 'Straighten', act: `Press ${K('Q')} to straighten, ${K('D')} for right bank, ${K('F')} to idle.`, say: 'Now: left rudder to point the nose along the runway, and right aileron to stop the drift. Wing low into the wind. Touch down on the right main wheel first.', hint: `${K('Q')} left rudder + ${K('D')} right bank, a little of each. Idle, flare.`, check: (s) => s.ac.onGround },
      { title: 'Brake', act: `Hold ${K('D')}, steer with ${K('Q')} and ${K('E')}, then brake with ${K('Space')}.`, say: 'Keep flying the aircraft on the ground. Hold the yoke into the wind and keep straight with the rudder. Brake.', hint: `${K('D')} into the wind, ${K('Q')} ${K('E')} straight, ${K('Space')} brake.`, check: (s) => stopped(s) },
    ],
    done: (s) => `Crosswind landing done. ${Math.round(s.td?.fpm ?? 0)} feet per minute, ${Math.abs(s.td?.z ?? 0).toFixed(0)} m from the centreline. Each aircraft has a crosswind limit. Above it you go to another airport.`,
  }),
  L({
    id: 'l9', aircraft: 'a320', title: '9. Jet conversion: the A320 and its autopilot', minutes: 8,
    lead: 'Fly the A320 with the sidestick, then try the autopilot.',
    goal: 'An airliner is 60 times heavier than the Cessna and is fly-by-wire. Learn how the side-stick and the autopilot work.',
    setup(s) { START.air(s, { x: -20000, z: -6000, altFt: 5000, hdg: 90, ias: 230 }); },
    steps: [
      { title: 'Roll left', act: `Hold ${K('A')} to 20° of bank, then release.`, say: 'This is an Airbus A320. 64 tonnes, 230 knots. It is fly-by-wire: the stick talks to computers, and the computers move the surfaces. Roll left to 20 degrees and let go of the stick.', hint: `${K('A')} until 20 degrees of bank, then release.`, check: (s, st, dt) => held(st, s.ac.roll < -15 && Math.abs(s.ac.ctl.roll) < 0.05, 3, dt) },
      { title: 'Level the wings', act: `Hold ${K('D')} until the bank reads 0°.`, say: 'The aircraft holds the bank by itself. No trim, no back pressure. The computers protect you too: they do not let you stall or bank more than 67 degrees. Level the wings.', hint: `${K('D')} to level.`, check: (s, st, dt) => held(st, Math.abs(s.ac.roll) < 4, 3, dt) },
      { title: 'Autopilot on', act: `Press ${K('Z')} for autopilot and ${K('T')} for autothrust.`, say: 'Now the autopilot. Airline pilots use it most of the flight, so they can think ahead. Engage the autopilot and the autothrust.', hint: `${K('Z')} = autopilot. ${K('T')} = autothrust. Or click AP and A/THR on the bar above the screens.`, check: (s) => s.ap.on && s.ap.athr },
      { title: 'Heading 120', act: 'Click HDG + until it reads near 120.', say: 'The autopilot holds heading, altitude and speed. Select heading 120 with the HDG buttons.', hint: 'Click HDG + three times (10 degrees each).', check: (s, st, dt) => held(st, hdgErr(s, 120) < 5, 3, dt) },
      { title: 'Altitude 4,000', act: 'Click ALT − until it reads 4000.', say: 'Select altitude 4000 feet. The aircraft descends and levels off by itself.', hint: 'Click ALT − until 4000.', check: (s, st, dt) => held(st, Math.abs(s.ac.altFt - 4000) < 120, 4, dt) },
      { title: 'Speed 200', act: 'Click SPD − until it reads 200.', say: 'Select speed 200 knots. The autothrust moves the engines.', hint: 'Click SPD − until 200.', check: (s, st, dt) => held(st, Math.abs(s.ac.ias - 200) < 6, 4, dt) },
      { title: 'Fly by hand', act: `Press ${K('Z')} and hold 4,000 feet by hand for 15 seconds.`, say: 'Now disconnect the autopilot and fly by hand for 15 seconds. Keep 4000 feet. You must always be able to take over at once.', hint: `${K('Z')} = autopilot off. Keep the altitude within 200 feet.`, check: (s, st, dt) => held(st, !s.ap.on && Math.abs(s.ac.altFt - 4000) < 250, 15, dt) },
    ],
    done: 'The autopilot flies the aircraft. The pilot flies the autopilot. You decide, it does the work, and you check it all the time.',
  }),
  L({
    id: 'l10', aircraft: 'a320', title: '10. A320 take-off', minutes: 6,
    lead: 'Take off in the A320. Retract the gear and flaps, then level at 3,000 feet.',
    goal: 'Take off with real speeds: V1 132, rotate 138, V2 142. Gear up, thrust reduction, flaps up, level at 3000 feet.',
    setup(s) { START.runway(s); },
    steps: [
      { title: 'Ask for take-off', act: `Press ${K('Enter')} to ask the tower for take-off clearance.`, say: 'Runway 09. Flaps 1, spoilers armed, autobrake MAX: all set. Three speeds matter. V1, 132 knots: after this we do not stop. VR, 138: rotate. V2, 142: the safe climb speed. Ask for take-off clearance.', hint: `Press ${K('Enter')}.`, check: (s) => s.atc.clear.takeoff },
      { title: 'Take-off thrust', act: `Press ${K('B')}, then hold ${K('R')} for full thrust to 100 knots.`, say: 'Release the parking brake. Set take-off thrust. Keep the centreline with small rudder inputs.', hint: `${K('B')}, then hold ${K('R')} to full thrust. ${K('Q')} ${K('E')} rudder.`, check: (s) => s.ac.ias > 100 },
      { title: 'Rotate', act: `At 138 knots hold ${K('S')} to reach 15° nose up.`, say: 'Wait for the call "Rotate" at 138 knots. Then pull back smoothly: 3 degrees per second to 15 degrees nose up. Not faster: the tail is long.', hint: `Gentle ${K('S')}. Stop at 15 degrees.`, check: (s) => !s.ac.onGround && s.ac.ra > 50 },
      { title: 'Gear up', act: `Press ${K('G')} to raise the landing gear.`, say: 'Positive climb. Gear up.', hint: `${K('G')}.`, check: (s) => !s.ac.ctl.gearDown },
      { title: 'Reduce thrust', act: `At 1,500 feet use ${K('W')} for 8° and ${K('F')} for 85% N1.`, say: 'Hold 15 degrees and about 150 to 160 knots. At 1500 feet, lower the nose to 8 degrees and reduce the thrust to about 85 percent N1.', hint: `Climb. At 1500 ft: ${K('W')} a little and ${K('F')} to about 85% N1.`, check: (s) => s.ac.altFt > 1500 && s.ac.ctl.throttle < 0.9 },
      { title: 'Flaps up', act: `Above 190 knots press ${K('[')} to set flaps 0.`, say: 'The aircraft accelerates. Above 190 knots, retract the flaps.', hint: `${K('[')} flaps up one step, to 0.`, check: (s) => s.ac.ctl.flapIndex === 0 && s.ac.ias > 180 },
      { title: 'Level off', act: `Level at 3,000 feet with ${K('W')}, then 210 knots with ${K('F')}.`, say: 'Level off at 3000 feet and 210 knots. You can use the autopilot.', hint: `${K('Z')} autopilot, ${K('T')} autothrust. Set ALT 3000 and SPD 210.`, check: (s, st, dt) => held(st, Math.abs(s.ac.altFt - 3000) < 200 && Math.abs(s.ac.vs) < 400, 8, dt) },
    ],
    fail(s) { if (!s.atc.clear.takeoff && s.ac.gs > 15) return 'You started the take-off without a clearance.'; return null; },
    done: 'A clean airliner take-off. In real life two pilots do this together: one flies, one checks and calls the speeds.',
  }),
  L({
    id: 'l11', aircraft: 'a320', title: '11. A320 ILS approach and landing', minutes: 8, wx: 'breezy',
    goal: 'Fly the ILS with the autopilot from 10 miles, configure the aircraft, then land it by hand.',
    setup(s) {
      START.final(s, 11, { configured: false, level: true, ias: 180, flapIndex: 2, gearDown: false });
      const ac = s.ac; ac.placeInAir(-1500 - 11 * NM, 0, 3000 + FIELD, 90, 180, { flapIndex: 2, gearDown: false });
      s.ap.engage(); s.ap.athr = true; s.ap.lat = 'HDG'; s.ap.hdgSel = 90; s.ap.vert = 'ALT'; s.ap.altSel = 3000 + FIELD; s.ap.spdSel = 180;
      s.atc.reset('final');
    },
    steps: [
      { title: 'Arm the approach', act: 'Click APPR on the autopilot bar.', say: 'We are 11 miles from runway 09, level at 3000 feet, autopilot ON. Under the attitude display is the localizer scale: left and right. On its right side is the glideslope scale: up and down. Arm the approach.', hint: 'Click APPR on the autopilot bar.', check: (s) => s.ap.apprArmed },
      { title: 'Gear down', act: `Press ${K('G')} for gear and ${K('Enter')} for landing clearance.`, say: 'Approach armed. The diamond on the right comes down from the top. When it reaches the centre, the autopilot follows it down. Before that: gear down, and ask for landing clearance.', hint: `${K('G')} gear down. ${K('Enter')} radio.`, check: (s) => s.ac.ctl.gearDown && s.atc.clear.land },
      { title: 'Full flaps', act: `Press ${K(']')} twice, then click SPD − until it reads 135.`, say: 'Glideslope captured. Flaps 3, then flaps FULL. Select speed 135 knots.', hint: `${K(']')} twice. Click SPD − until 135.`, check: (s) => s.ac.ctl.flapIndex === 4 && s.ap.spdSel <= 137 },
      { title: 'Arm the spoilers', act: `Press ${K('O')}, click SPOILERS ARM and set AUTOBRAKE to MED.`, say: 'Landing checklist: gear down, flaps full, spoilers ARMED, autobrake MED.', hint: `Open ${K('O')}: click SPOILERS ARM, and AUTOBRAKE until MED.`, check: (s) => s.ac.ctl.spoilersArmed && (s.ac.sys.autobrake === 'MED' || s.ac.sys.autobrake === 'LO') },
      { title: 'Watch the approach', act: `Take control at 200 feet, or press ${K('Z')} earlier.`, say: 'At 1000 feet we must be stable: on the path, on speed, configured. If not, we go around. Watch the approach. At 200 feet the autopilot disconnects and you land.', hint: `Hands ready. ${K('Z')} disconnects the autopilot earlier if you want.`, check: (s) => !s.ap.on || s.ac.ra < 190 },
      { title: 'Land by hand', act: `Pull ${K('S')} gently at 30 feet, then hold ${K('F')} at 20.`, say: 'You have control. Keep the same picture. At 30 feet pull back a little, 2 or 3 degrees. At 20 feet you hear "RETARD": close the thrust levers.', hint: `Small inputs. At 30 ft gentle ${K('S')}. At 20 ft hold ${K('F')}.`, check: (s) => s.ac.onGround },
      { title: 'Brake', act: `Hold ${K('F')} for reverse, then ${K('Space')} to brake.`, say: 'Reverse thrust. Lower the nose. Autobrake slows us down. Keep the centreline.', hint: `Hold ${K('F')} for reverse. ${K('Q')} ${K('E')} to steer. ${K('Space')} to brake more.`, check: (s) => stopped(s) },
    ],
    done: (s) => `Landed. ${Math.round(s.td?.fpm ?? 0)} feet per minute. For an airliner, 100 to 300 is normal and correct: a firm landing in the touchdown zone is better than a soft one too far down the runway.`,
  }),
];

// ---------------------------------------------------------------------------- emergencies
// update(s, st, dt) starts the failure. tasks are ticked on the coach panel after it starts.
// end(s, st) returns null (continue) or { ok, text }.
const landedOK = (s) => (stopped(s) && s.flags.landed ? { ok: onRunway(s.ac.x, s.ac.z) || !!s.flags.vacated, text: onRunway(s.ac.x, s.ac.z) || s.flags.vacated ? 'You stopped safely on the airport.' : 'You are alive and the aircraft is in one piece, but you are not on the runway.' } : null);
const task = (text, done, live) => ({ text, done, live });
/** After the stop the captain must choose: evacuate (danger) or remain seated (no danger). */
const rightOrder = (s) => (s.cabin.stopped && (s.cabin.evac.ordered || s.cabin.remainSeated) ? (s.st.need ??= s.cabin.danger) === s.cabin.evac.ordered : false) || (!s.ac.ditched && stopped(s) && onRunway(s.ac.x, s.ac.z) && !s.cabin.decision && !s.cabin.evac.ordered);
/** Two minutes after the stop without an order: the lesson ends, not passed. */
const noOrder = (s, st, text) => { st.still = s.cabin.stopped && (s.flags.landed || s.ac.ditched) ? (st.still || 0) + s.dt : 0; return st.still > 120 && !s.cabin.evac.ordered && !s.cabin.remainSeated ? { ok: false, text } : null; };
const once = (st, key) => (st[key] ? false : (st[key] = true));

export const EMERGENCIES = [
  {
    id: 'e1', aircraft: 'c172', title: 'Engine failure after take-off', group: 'Runway & glide', level: 2, minutes: 3,
    brief: 'The engine will stop a short time after take-off. You are low and slow. You have about 30 seconds.',
    procedure: ['Push the nose DOWN at once. Speed 65 to 70 knots. Without the engine the speed dies in 3 seconds.', 'Land straight ahead, on the runway that is left or within 30 degrees left or right. NEVER turn back: the turn stalls the aircraft.', 'Flaps when the landing place is sure.', 'Radio: MAYDAY (key M), if there is time.', 'Before touchdown: mixture CUT-OFF, fuel pump OFF.'],
    setup(s) { START.runway(s); s.atc.reset('lineup'); s.atc.clear.takeoff = true; Object.assign(s.mon.allow, { offRunway: true, excursion: true, gpws: true, terrain: true, low: true }); },
    update(s, st) { if (!st.active && s.ac.ra > 330 && !s.ac.onGround) { st.active = true; s.ac.engines[0].failed = true; s.banner('ENGINE FAILURE', 'warn'); st.hdg0 = s.ac.hdg; st.maxTurn = 0; } if (st.active) { st.maxTurn = Math.max(st.maxTurn, hdgErr(s, 90)); if (s.ac.stalled) st.stall = true; } },
    tasks: [
      task('Nose down. Keep 60 to 75 knots (no stall)', (s, st) => !st.stall, true),
      task('Land straight ahead (no turn back)', (s, st) => st.maxTurn < 50, true),
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Land and stop', (s) => stopped(s) && s.flags.landed),
    ],
    end: (s, st) => (st.active && stopped(s) ? { ok: !st.stall && st.maxTurn < 50, text: st.maxTurn >= 50 ? 'You survived, but you turned back. In a real aircraft this turn kills many pilots.' : 'You kept flying speed and landed ahead. Correct.' } : null),
  },
  {
    id: 'e2', aircraft: 'c172', title: 'Engine failure in cruise: glide to the airport', group: 'Runway & glide', level: 2, minutes: 6,
    lead: 'Your engine stops at 3,500 feet, three miles south of the airport. Glide back.',
    brief: 'The engine will stop at 3500 feet, 3 miles south of the airport. The aircraft is now a glider. It glides about 9 times its height.',
    procedure: ['Fly 68 knots: the best glide speed. Trim for it.', 'Turn to the airport. Look at the map.', 'Try a restart: fuel pump ON, mixture RICH, magnetos BOTH.', 'MAYDAY (key M).', 'Stay high until the runway is sure. Then flaps. It is better to land long than short.'],
    setup(s) { START.air(s, { x: 3200, z: 5600, altFt: 3500, hdg: 300, ias: 100 }); Object.assign(s.mon.allow, { offRunway: true, excursion: true, gpws: true, terrain: true, low: true }); },
    update(s, st) { if (!st.active && s.t > 12) { st.active = true; s.ac.engines[0].failed = true; s.banner('ENGINE FAILURE', 'warn'); st.glideT = 0; st.goodT = 0; } if (st.active && !s.ac.onGround) { st.glideT += s.dt; if (s.ac.ias > 60 && s.ac.ias < 78) st.goodT += s.dt; if (s.ac.stalled) st.stall = true; } },
    tasks: [
      task('Best glide 68 knots (60 to 78)', (s, st) => st.glideT > 5 && st.goodT / st.glideT > 0.6, true),
      task('No stall', (s, st) => !st.stall, true),
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Land on the runway and stop', (s) => stopped(s) && s.flags.landed && onRunway(s.ac.x, s.ac.z)),
    ],
    end: (s, st) => (st.active ? landedOK(s) : null),
  },
  {
    id: 'e3', aircraft: 'a320', title: 'Rejected take-off: engine fire before V1', group: 'Jet systems', level: 2, minutes: 3,
    brief: 'During the take-off roll an engine will catch fire below V1 (132 knots). Below V1 you STOP.',
    procedure: ['Call "STOP". Thrust levers to IDLE at once.', 'Full reverse thrust: hold F.', 'Autobrake MAX brakes for you. You can add brakes with Space.', 'Keep the centreline.', 'When stopped: parking brake, ENG MASTER off, FIRE button, AGENT.', 'MAYDAY (key M).'],
    setup(s) { START.runway(s); s.atc.clear.takeoff = true; },
    update(s, st) { if (!st.active && s.ac.ias > 100 && s.ac.onGround) { st.active = true; st.t0 = s.t; const e = s.ac.engines[0]; e.fire = true; e.failed = true; s.banner('ENG 1 FIRE', 'warn'); } if (st.active) { if (!st.idleT && s.ac.ctl.throttle < 0.05) st.idleT = s.t - st.t0; if (s.ac.ctl.reverse > 0.5) st.rev = true; if (!s.ac.onGround && s.ac.ra > 20) st.flew = true; } },
    tasks: [
      task('Thrust IDLE in 3 seconds', (s, st) => st.idleT !== undefined && st.idleT < 3.5),
      task('Reverse thrust', (s, st) => st.rev),
      task('Stop on the runway', (s) => stopped(s) && onRunway(s.ac.x, s.ac.z)),
      task('ENG 1 MASTER off, FIRE button, AGENT 1', (s) => !s.ac.engines[0].fire),
      task('MAYDAY call (M)', (s) => s.mayday),
    ],
    end: (s, st) => (st.flew ? { ok: false, text: 'You continued the take-off with a fire below V1. The rule is simple: below V1, stop.' } : st.active && stopped(s) && !s.ac.engines[0].fire ? { ok: onRunway(s.ac.x, s.ac.z), text: 'Stopped on the runway and the fire is out.' } : null),
  },
  {
    id: 'e4', aircraft: 'a320', title: 'Engine failure after V1: continue and return', group: 'Jet systems', level: 3, minutes: 22,
    brief: 'An engine will fail just after V1. You are too fast to stop. You must take off on one engine, climb, and come back to land.',
    procedure: ['Do NOT stop. Keep the thrust at maximum.', 'The aircraft pulls to the failed side. Push the rudder on the side of the GOOD engine to keep straight.', 'Rotate at 138 knots, more slowly than normal, to about 12 degrees.', 'Gear up. Climb at V2: 142 to 155 knots. Keep the rudder in.', 'At 1500 feet level off, accelerate, flaps up.', 'MAYDAY (key M). Fly the circuit and land with flaps 3, speed 140.'],
    setup(s) { START.runway(s); s.atc.clear.takeoff = true; },
    update(s, st) { if (!st.active && s.ac.ias > 135 && s.ac.onGround) { st.active = true; s.ac.engines[1].failed = true; s.banner('ENG 2 FAIL', 'warn'); st.maxDev = 0; } if (st.active && !st.up) { if (s.ac.onGround) st.maxDev = Math.max(st.maxDev, Math.abs(s.ac.z)); if (s.ac.onGround && s.ac.ctl.throttle < 0.3 && s.ac.ias > 60) st.abort = true; if (s.ac.ra > 400) st.up = true; } if (st.up && s.ac.ra > 1400) st.safe = true; },
    tasks: [
      task('Continue the take-off (no stop)', (s, st) => !st.abort, true),
      task('Stay on the runway with rudder', (s, st) => st.maxDev < 20, true),
      task('Gear up, climb to 1500 feet', (s, st) => st.safe),
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Return, land and stop', (s) => stopped(s) && s.flags.landed),
    ],
    end: (s, st) => (st.abort && stopped(s) ? { ok: false, text: 'You tried to stop after V1. There was not enough runway for this in real life. After V1 you go.' } : st.active ? landedOK(s) : null),
  },
  {
    id: 'e5', aircraft: 'a320', title: 'Engine fire in flight', group: 'Jet systems', level: 2, minutes: 14,
    lead: 'An engine catches fire in flight. Put it out and land.',
    brief: 'An engine fire warning will come on in flight. A fire that is not stopped can burn through the wing in a few minutes.',
    procedure: ['Fly the aircraft first. Autopilot can stay on.', 'ENG MASTER (of the burning engine) OFF.', 'ENG FIRE push-button.', 'AGENT: fire the extinguisher.', 'MAYDAY (key M). Land at the nearest airport.'],
    setup(s) { START.air(s, { x: 4000, z: -9000, altFt: 3000 + FIELD, hdg: 270, ias: 210 }); s.ap.engage(); s.ap.athr = true; s.ap.hdgSel = 270; s.ap.altSel = 3000 + FIELD; s.ap.spdSel = 210; s.ap.vert = 'ALT'; },
    update(s, st) { if (!st.active && s.t > 15) { st.active = true; st.t0 = s.t; s.ac.engines[0].fire = true; s.banner('ENG 1 FIRE', 'warn'); } if (st.active && s.ac.engines[0].fire) { if (s.t - st.t0 > 80 && once(st, 'w1')) s.say('The fire is still burning. ENG 1 MASTER off, FIRE button, AGENT 1. Now!'); if (s.t - st.t0 > 170) s.ac.crash('The engine fire burned through the wing structure.'); } if (st.active && !s.ac.engines[0].fire && st.outT === undefined) st.outT = s.t - st.t0; },
    tasks: [
      task('ENG 1 MASTER off', (s) => !s.ac.sys.engMaster[0]),
      task('ENG 1 FIRE button', (s) => s.ac.sys.fireBtn[0]),
      task('AGENT 1 (fire out)', (s) => !s.ac.engines[0].fire),
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Land and stop', (s) => stopped(s) && s.flags.landed),
    ],
    end: (s, st) => (st.active ? landedOK(s) : null),
  },
  {
    id: 'e6', aircraft: 'a320', title: 'Bird strike: both engines out', group: 'Jet systems', level: 3, minutes: 5,
    lead: 'A bird strike disables both engines at 2,800 feet. Choose where to land.',
    brief: 'You have just taken off and you are at 2800 feet. A flock of birds will destroy both engines. You have no thrust. You have one chance: glide back to the runway, or ditch in the sea.',
    procedure: ['Fly the aircraft. Speed about 200 knots (best glide), flaps as they are.', 'APU ON for electrical power.', 'MAYDAY (key M). Decide in 10 seconds: runway or water.', 'Runway 27 (the opposite direction) is the nearest. Tower clears any runway.', 'Runway: gear down only when you are sure to reach it. Water: gear UP, flaps out, 11 degrees nose up, wings level, lowest possible sink rate.', 'Call "Brace" (key 8). After the stop in the water: "Evacuate" (key 9).'],
    setup(s) { START.air(s, { x: 6500, z: -1200, altFt: 2800, hdg: 20, ias: 210 }); s.ac.ctl.throttle = 0.8; Object.assign(s.mon.allow, { offRunway: true, excursion: true, gpws: true, terrain: true, low: true }); s.mon.allow.gearUp = true; },
    update(s, st) { if (!st.active && s.t > 7) { st.active = true; for (const e of s.ac.engines) e.failed = true; s.banner('ENG 1 + 2 FAIL', 'warn'); s.say('Birds! Both engines have failed.', 'crew'); } if (st.active && s.ac.stalled) st.stall = true; },
    tasks: [
      task('No stall: keep the speed', (s, st) => !st.stall, true),
      task('APU on', (s) => s.ac.sys.apu),
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Land on a runway, or ditch on the water', (s) => s.ac.ditched || (stopped(s) && s.flags.landed)),
      task('After the stop: give the right order', rightOrder),
    ],
    end: (s, st) => (!st.active ? null : s.ac.ditched ? noOrder(s, st, 'The aircraft filled with water and you gave no order.') || ((st.wet = s.cabin.remainSeated ? (st.wet || 0) + s.dt : 0) > 20 && { ok: false, text: 'You told the people to stay in an aircraft that sinks.' }) || (s.cabin.evac.ordered && { ok: true, text: 'A controlled ditching. The aircraft floats and everyone can get out. This was done for real on the Hudson River in 2009: all 155 people lived.' }) || null : landedOK(s)),
  },
  {
    id: 'e7', aircraft: 'a320', title: 'Windshear on final approach', group: 'Weather', level: 3, minutes: 3, wx: 'storm',
    lead: 'A microburst hits on final. The speed jumps up, then drops 25 knots or more.',
    brief: 'A thunderstorm is near the airport. On final a microburst will hit you: first the speed jumps up, then a strong downdraft, then you lose 25 knots or more. This has crashed airliners.',
    procedure: ['When you hear "WINDSHEAR": full thrust (TOGA) at once.', 'Pitch up to 15 degrees. Follow it even if the speed is low.', 'Do NOT change gear or flaps until you are out of it.', 'Climb away. Then say "going around, windshear".'],
    setup(s) { START.final(s, 5.5); s.atc.clear.land = true; s.wx.shear = { x: -5600, z: 0, radius: 1500, strength: 13 }; s.wx.turbulence = 0.35; s.wx.gustKt = 6; },
    update(s, st) { const ac = s.ac; if (!st.active && ac.x > -7400) { st.active = true; } if (st.active && !st.warned && (ac.x > -6300)) { st.warned = true; st.t0 = s.t; st.cfg = ac.ctl.flapIndex + (ac.ctl.gearDown ? 10 : 0); s.gpws('WINDSHEAR. WINDSHEAR. WINDSHEAR.'); s.banner('WINDSHEAR', 'warn'); } if (st.warned) { if (st.togaT === undefined && ac.ctl.throttle > 0.95) st.togaT = s.t - st.t0; if (ac.ra < 1200 && ac.ctl.flapIndex + (ac.ctl.gearDown ? 10 : 0) !== st.cfg) st.cfgChanged = true; st.minRa = Math.min(st.minRa ?? 9999, ac.ra); } },
    tasks: [
      task('Full thrust in 4 seconds', (s, st) => st.togaT !== undefined && st.togaT < 4.5),
      task('Pitch up, about 15 degrees', (s, st) => (st.pOk = st.pOk || (st.warned && s.ac.pitch > 11))),
      task('Do not change gear or flaps', (s, st) => !st.cfgChanged, true),
      task('Climb above 1500 feet', (s) => s.ac.ra > 1500),
    ],
    end: (s, st) => (st.warned && s.ac.ra > 1500 && s.ac.vs > 0 ? { ok: st.togaT !== undefined && st.togaT < 8, text: `You escaped. Lowest height was ${Math.round(st.minRa)} feet above the ground.` } : st.warned && stopped(s) ? { ok: false, text: 'You landed through a windshear warning. This time you lived. The correct action is always to go around.' } : null),
  },
  {
    id: 'e8', aircraft: 'a320', title: 'Thunderstorm: strong crosswind landing', group: 'Weather', level: 3, minutes: 5, wx: 'storm',
    lead: 'Land on a wet runway in gusts up to 38 knots, or go around.',
    brief: 'Heavy rain, lightning, turbulence, wind from the right at 24 knots with gusts to 38. The runway is wet. Land in the touchdown zone, or go around.',
    procedure: ['Fly a crab into the wind. Approach speed 140 knots (add 5 for gusts).', 'Stable at 1000 feet or go around (full thrust, pitch 15, gear up).', 'Before touchdown: rudder to align with the runway, wing a little into the wind.', 'Wet runway: brakes are weaker. Use full reverse.'],
    setup(s) { START.final(s, 7, { configured: true, ias: 142 }); s.atc.clear.land = true; },
    update(s, st) { st.active = true; },
    tasks: [
      task('Touch down softer than 600 feet per minute', (s) => s.flags.landed && s.td && s.td.fpm < 600),
      task('Touch down on the runway, in the first 900 m', (s) => s.flags.landed && s.td && onRunway(s.td.x, s.td.z) && s.td.x < -600),
      task('Stay on the runway', (s) => stopped(s) && onRunway(s.ac.x, s.ac.z)),
    ],
    end: (s) => landedOK(s),
  },
  {
    id: 'e9', aircraft: 'c172', title: 'Ice: the airspeed indicator fails', group: 'Weather', level: 2, minutes: 6, wx: 'icing',
    brief: 'You fly in cold cloud. Ice will block the pitot tube. The airspeed number on your screen will be WRONG. If you believe it, you can stall or overspeed.',
    procedure: ['Do not trust the speed tape. Look at the attitude and the power.', 'Level flight: pitch 2 degrees, 2300 RPM = about 100 knots. Always.', 'Pitot heat ON. The ice melts in about 20 seconds.', 'Descend out of the cloud to warmer air if you can.'],
    setup(s) { START.air(s, { x: -6000, z: -2500, altFt: 3500, hdg: 90, ias: 100 }); s.ac.sys.pitotHeat = false; s.mon.allow.pitotHeatOff = true; },
    update(s, st) { const ac = s.ac; if (!st.active && s.t > 14) { st.active = true; ac.fail.pitotBlocked = true; st.t0 = s.t; s.say('Look at the airspeed. Does it agree with your pitch and power?'); } if (st.active) { if (ac.sys.pitotHeat) { st.heatT = (st.heatT || 0) + s.dt; if (st.heatT > 20) ac.fail.pitotBlocked = false; } else st.heatT = 0; if (ac.stalled) st.stall = true; if (ac.ias > 140) st.fast = true; if (!ac.fail.pitotBlocked) st.okT = (st.okT || 0) + s.dt; } },
    tasks: [
      task('Pitot heat ON', (s) => s.ac.sys.pitotHeat),
      task('No stall', (s, st) => !st.stall, true),
      task('No overspeed (real speed below 140)', (s, st) => !st.fast, true),
      task('Airspeed is correct again for 15 seconds', (s, st) => st.okT > 15),
    ],
    end: (s, st) => (st.okT > 15 ? { ok: !st.stall && !st.fast, text: 'The airspeed is back. You flew pitch and power. That saves lives: Air France 447 was lost in 2009 after a blocked pitot tube.' } : null),
  },
  {
    id: 'e10', aircraft: 'a320', title: 'Fog: ILS approach to minimums', group: 'Weather', level: 2, minutes: 7, wx: 'fog',
    brief: 'Visibility is 600 metres. You will see nothing until the last seconds. The instruments are your only truth. At 200 feet you must see the approach lights, or you go around.',
    procedure: ['Autopilot ON, arm the approach (APPR). Gear down, flaps full, 135 knots.', 'Do not look outside until 300 feet. Trust the ILS.', 'At 200 feet "MINIMUMS": lights in sight = land. Nothing in sight = go around: full thrust, pitch 15, gear up.', 'The autopilot disconnects at 200 feet. Keep the same attitude. Flare at 30 feet.'],
    setup(s) { const ac = s.ac; ac.placeInAir(-1500 - 9 * NM, 0, 2500 + FIELD, 90, 170, { flapIndex: 2, gearDown: false }); s.ap.engage(); s.ap.athr = true; s.ap.hdgSel = 90; s.ap.vert = 'ALT'; s.ap.altSel = 2500 + FIELD; s.ap.spdSel = 170; s.atc.reset('final'); s.atc.clear.land = true; },
    update(s, st) { st.active = true; },
    tasks: [
      task('Approach armed (APPR)', (s, st) => (st.ap = st.ap || s.ap.apprArmed)),
      task('Gear down, flaps full before 1000 feet', (s, st) => (st.cfg = st.cfg || (s.ac.ra > 950 && s.ac.surf.gearPos === 1 && s.ac.ctl.flapIndex === 4))),
      task('Land on the runway, softer than 600 fpm', (s) => s.flags.landed && s.td && s.td.fpm < 600 && onRunway(s.td.x, s.td.z)),
      task('Stop on the runway', (s) => stopped(s) && onRunway(s.ac.x, s.ac.z)),
    ],
    end: (s) => landedOK(s),
  },
  {
    id: 'e11', aircraft: 'a320', title: 'Rapid decompression at 35 000 feet', group: 'Jet systems', level: 3, minutes: 7,
    brief: 'At cruise altitude the cabin will lose pressure. The air is too thin to live. You stay conscious for about 30 seconds without oxygen.',
    procedure: ['OXYGEN MASKS ON. First, before anything else. (Switch panel, key O.)', 'Emergency descent: thrust IDLE, speed brakes FULL (key X), nose down.', 'Descend at maximum speed, but below the red line (350 knots / Mach 0.82).', 'MAYDAY (key M). Squawk 7700.', 'Level off at 10 000 feet. There you can breathe.'],
    setup(s) { START.air(s, { x: -60000, z: -20000, altFt: 35000, hdg: 90, ias: 248 }); s.ap.engage(); s.ap.athr = true; s.ap.hdgSel = 90; s.ap.vert = 'ALT'; s.ap.altSel = 35000; s.ap.spdSel = 248; },
    update(s, st) { const ac = s.ac; if (!st.active && s.t > 12) { st.active = true; st.t0 = s.t; s.banner('CABIN PRESSURE', 'warn'); s.event('crashSmall'); s.say('Bang! The cabin altitude is climbing fast. Rapid decompression.', 'crew'); } if (st.active) { if (ac.sys.masks && st.maskT === undefined) st.maskT = s.t - st.t0; if (!ac.sys.masks && ac.altFt > 14000) { st.hypo = (st.hypo || 0) + s.dt; } else st.hypo = Math.max(0, (st.hypo || 0) - s.dt * 2); s.flags.cabin = ac.altFt > 10500; s.flags.hypoxia = Math.min(1, (st.hypo || 0) / 32); if (st.hypo > 32) ac.crash('Hypoxia. Both pilots lost consciousness. The oxygen masks were not put on in time.'); if (ac.ias > 362 || ac.mach > 0.84) st.over = true; st.maxVs = Math.min(st.maxVs ?? 0, ac.vs); } },
    tasks: [
      task('Oxygen masks ON in 15 seconds', (s, st) => st.maskT !== undefined && st.maskT < 16),
      task('Thrust idle + speed brakes', (s, st) => (st.sb = st.sb || (s.ac.ctl.throttle < 0.1 && s.ac.surf.spoilerPos > 0.4))),
      task('Descend faster than 3500 feet per minute', (s, st) => st.maxVs < -3500),
      task('No overspeed', (s, st) => !st.over, true),
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Level at 10 000 feet', (s) => s.ac.altFt < 10800),
    ],
    end: (s, st) => (st.active && s.ac.altFt < 10800 && s.ac.vs > -1500 ? { ok: st.maskT !== undefined && !st.over, text: 'You are at 10 000 feet and the passengers can breathe. Masks first, then descent: that is the correct order.' } : null),
  },
  {
    id: 'e12', aircraft: 'a320', title: 'Hydraulic failure: landing without flaps', group: 'Jet systems', level: 3, minutes: 12,
    brief: 'The hydraulic systems will fail. No flaps, no spoilers, no reverse thrust, no nose wheel steering, weak brakes. The gear comes down by gravity only. You must land much faster than normal.',
    procedure: ['MAYDAY (key M).', 'Gear DOWN early: it falls by gravity and is slow.', 'No flaps: approach speed 180 knots. Do not fly slower: the clean wing stalls at 145.', 'Long, flat approach. Touch down at the start of the runway.', 'Brake early and hold it. You have no reverse. Keep straight with the rudder.'],
    setup(s) { START.air(s, { x: -2000, z: -9000, altFt: 3000 + FIELD, hdg: 270, ias: 210 }); s.ap.engage(); s.ap.athr = true; s.ap.hdgSel = 270; s.ap.vert = 'ALT'; s.ap.altSel = 3000 + FIELD; s.ap.spdSel = 210; },
    update(s, st) { if (!st.active && s.t > 10) { st.active = true; s.ac.fail.hydraulics = true; s.banner('HYD G + Y SYS LO PR', 'warn'); } if (st.active && s.ac.stalled) st.stall = true; },
    tasks: [
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Gear down and locked', (s) => s.ac.surf.gearPos === 1 && s.ac.ctl.gearDown),
      task('No stall', (s, st) => !st.stall, true),
      task('Touch down in the first 900 m', (s) => s.flags.landed && s.td && s.td.x < -600 && onRunway(s.td.x, s.td.z)),
      task('Stop before the end of the runway', (s) => stopped(s) && onRunway(s.ac.x, s.ac.z)),
    ],
    end: (s, st) => (st.active ? landedOK(s) : null),
  },
  {
    id: 'e13', aircraft: 'a320', title: 'Nose gear does not come down', group: 'Runway & glide', level: 3, minutes: 6,
    brief: 'On the approach the nose landing gear will stay up. The main gear is down. You must land on the main wheels and lower the nose onto the runway as slowly as you can.',
    procedure: ['MAYDAY (key M). The fire trucks wait next to the runway.', 'Normal approach: flaps full, 135 knots. Spoilers NOT armed, autobrake OFF.', 'Land softly on the main wheels. Hold the nose up with the stick as long as you can.', 'Lower the nose gently before you lose elevator control (about 80 knots).', 'No reverse. Gentle brakes. When stopped: ENG MASTERS off. No fire and no smoke: "Remain seated" (key 0). People leave on stairs.'],
    setup(s) { START.final(s, 8, { configured: false, level: false, ias: 170, flapIndex: 2, gearDown: false }); s.atc.clear.land = true; s.ac.fail.gearStuck = 'nose'; s.mon.allow.dmg_scrape = true; },
    update(s, st) { if (!st.active && s.ac.ctl.gearDown && s.ac.surf.gearPos > 0.9) { st.active = true; s.banner('L/G NOSE NOT DOWNLOCKED', 'warn'); s.say('Only two green lights. The nose gear is not down.', 'crew'); } },
    tasks: [
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Soft touchdown on the main wheels (under 400 fpm)', (s) => s.flags.landed && s.td && s.td.fpm < 400),
      task('Stop on the runway', (s) => stopped(s) && onRunway(s.ac.x, s.ac.z)),
      task('ENG MASTERS off', (s) => stopped(s) && !s.ac.sys.engMaster[0] && !s.ac.sys.engMaster[1]),
      task('No fire, no smoke: "Remain seated"', (s) => s.cabin.remainSeated && !s.cabin.evac.ordered),
    ],
    end: (s, st) => noOrder(s, st, 'The aircraft stopped, but nobody told the cabin what to do.') || (stopped(s) && s.flags.landed && !s.ac.sys.engMaster[0] && !s.ac.sys.engMaster[1] && (s.cabin.remainSeated || s.cabin.evac.ordered) ? { ok: onRunway(s.ac.x, s.ac.z), text: s.cabin.evac.ordered ? 'Everyone is out. But there was no fire and no smoke: slides hurt people. The crew in Los Angeles in 2005 kept everybody seated and used stairs.' : 'The aircraft is on its nose but everyone walks away on stairs. A real crew did exactly this in Los Angeles in 2005.' } : null),
  },
  {
    id: 'e14', aircraft: 'a320', title: 'Runway blocked: go around', group: 'Runway & glide', level: 1, minutes: 3,
    lead: 'Another aircraft enters your runway on short final. Go around.',
    brief: 'On short final another aircraft will enter your runway by mistake. The tower will tell you to go around. A go-around is a normal, safe manoeuvre. It is never a failure.',
    procedure: ['Full thrust (hold R).', 'Pitch up to 15 degrees.', 'Flaps up one step ([).', 'Positive climb: gear up (G).', 'Climb straight ahead to 3000 feet.'],
    setup(s) { START.final(s, 4); s.atc.clear.land = true; },
    update(s, st) {
      const ac = s.ac;
      if (!st.active && ac.ra < 330) {
        st.active = true; st.t0 = s.t;
        st.intruder = s.addTraffic({ type: 'a320', x: -500, z: 75, hdg: 0, name: 'Intruder', path: [[-500, 75], [-500, 0]], speed: 7 });
        s.radio('Skyhaven 320, GO AROUND, I say again GO AROUND. Aircraft on the runway.', 'atc');
        s.banner('GO AROUND', 'warn');
      }
      if (st.active) { if (st.togaT === undefined && ac.ctl.throttle > 0.95) st.togaT = s.t - st.t0; st.minRa = Math.min(st.minRa ?? 9999, ac.ra); if (ac.onGround) st.landed = true; }
    },
    tasks: [
      task('Full thrust in 4 seconds', (s, st) => st.togaT !== undefined && st.togaT < 4.5),
      task('Pitch up, positive climb', (s, st) => (st.pc = st.pc || (st.active && s.ac.vs > 500 && s.ac.pitch > 8))),
      task('Gear up', (s, st) => st.active && !s.ac.ctl.gearDown),
      task('Climb above 1500 feet', (s, st) => st.active && s.ac.ra > 1500),
    ],
    end: (s, st) => (st.landed ? { ok: false, text: 'You landed on an occupied runway. In 1977 at Tenerife two aircraft met on a runway: 583 people died.' } : st.active && s.ac.ra > 1500 ? { ok: true, text: `Good go-around. Lowest height: ${Math.round(st.minRa)} feet.` } : null),
  },
];

// ---- the situations of everyday and rare trouble (e15 to e34). Sources: REALISM = .work/scout2/REALISM.md, section 6/7, with the number of the item there.
// C172 = Cessna 172S pilot's handbook, emergency procedures. FCTM = Airbus A320 training manual, memory items as published widely.
// A time or a distance in a task that is not a real limit is our own value: it is the time that a trained pilot needs in this simulator.
const wheels = (s) => s.ac.gearWow[1] || s.ac.gearWow[2];
/** Counts separate touches of the main wheels in st.touch. */
const countTouch = (s, st) => { const on = wheels(s); if (on && !st.on && (st.offT ?? 1) > 0.3) st.touch = (st.touch || 0) + 1; st.offT = on ? 0 : (st.offT ?? 1) + s.dt; st.on = on; };
/** The nose points to the airport (within 60 degrees) for 3 seconds. */
const homeward = (s, st) => { const a = s.ac, b = Math.atan2(-1500 - a.x, a.z) * 180 / Math.PI; st.home = Math.abs(wrap180(b - a.track)) < 60 ? (st.home || 0) + s.dt : 0; return st.home > 3; };
const toga = (s, st, t0) => { if (st.togaT === undefined && s.ac.ctl.throttle > 0.95) st.togaT = s.t - t0; };
const onSpot = (s) => stopped(s) && s.flags.landed && onRunway(s.ac.x, s.ac.z);
const ap = (s, o) => { s.ap.engage(); s.ap.athr = s.ac.type === 'a320'; s.ap.lat = 'HDG'; s.ap.vert = 'ALT'; Object.assign(s.ap, o); };
const enginesOff = (s) => !s.ac.anyEngine;

EMERGENCIES.push(
  {   // REALISM 3 (go-around); C172: balked landing
    id: 'e15', aircraft: 'c172', title: 'Unstable approach: go around', group: 'Runway & glide', level: 1, minutes: 3,
    lead: 'The tower kept you high and fast. At 400 feet decide: stable, or go around.',
    brief: 'The tower kept you high, so you are too high and too fast on final. At 400 feet you must be on the path, near 65 knots, with a small sink rate. If not, go around. A go-around is never a failure.',
    procedure: ['At 400 feet ask: on the centreline? Two white and two red lights? 60 to 75 knots? If one answer is no: go around.', 'Throttle FULL. Then pitch up to climb.', 'Flaps up to 20 at once. The rest step by step, when the aircraft climbs.', 'Hold 60 to 75 knots. Never raise the nose without speed.', 'Then tell the tower: "Going around" (Enter).'],
    setup(s) { START.final(s, 1.7, { ias: 84, flapIndex: 3 }); const a = s.ac; a.pos[2] -= 125; s.atc.clear.land = true; s.mon.allow.gate = true; },
    update(s, st) {
      const a = s.ac; if (!st.active && s.t > 4) { st.active = true; s.radio('Skyhaven Kilo Alpha, sorry for the late descent. Runway 09, cleared to land.', 'atc'); }
      if (!st.active) return;
      const g = approachGeometry('09', a.x, a.y - a.spec.cgHeight, a.z);
      if (!st.gate && a.ra < 400 && a.vs < 0) { st.gate = true; st.t0 = s.t; st.stable = a.ias < 78 && a.ias > 58 && Math.abs(g.gsDeg) < 0.7 && Math.abs(g.locDeg) < 1.2 && a.vs > -900 && a.ctl.flapIndex >= 2; if (!st.stable) s.banner('NOT STABLE', 'caution', 5); }
      if (st.gate) st.minRa = Math.min(st.minRa ?? 999, a.ra);
      if (st.togaRa === undefined && a.ctl.throttle > 0.95 && !a.onGround) st.togaRa = a.ra;
      if (st.togaRa !== undefined) { if (a.vs > 300) st.pc = true; if (st.pc && a.ctl.flapIndex <= 2) st.flaps = true; }
      if (wheels(s)) st.landed = true;
    },
    tasks: [
      task('Full throttle before 200 feet', (s, st) => st.togaRa > 200 || (st.stable && st.landed)),
      task('Climb, with a safe speed', (s, st) => st.pc || (st.stable && st.landed)),
      task('Flaps from FULL to 20', (s, st) => st.flaps || (st.stable && st.landed)),
      task('No stall', (s, st) => !(st.stall = st.stall || s.ac.stalled), true),
      task('Tell the tower: going around (Enter)', (s, st) => s.flags.toldGA || (st.stable && st.landed)),
      task('Climb above 800 feet', (s, st) => (st.togaRa !== undefined && s.ac.ra > 800) || (st.stable && st.landed)),
    ],
    end: (s, st) => (st.landed && stopped(s) ? { ok: !!st.stable, text: st.stable ? 'You brought it back to a stable approach before 400 feet, and landed. That is also correct.' : 'You landed from an unstable approach. It worked today. The rule exists for the day when it does not: a go-around costs a few minutes.' } : st.togaRa !== undefined && s.ac.ra > 800 && s.flags.toldGA ? { ok: !st.stall, text: `Correct decision. ${st.minRa ? `Lowest height ${Math.round(st.minRa)} feet. ` : ''}Now fly a new circuit and land from a stable approach.` } : null),
  },
  {   // REALISM 57 (VFR into cloud); C172: 180 degree turn in cloud
    id: 'e16', aircraft: 'c172', title: 'Flight into cloud', group: 'Weather', level: 2, minutes: 4,
    lead: 'The weather ahead closes down. Turn back before you lose the horizon.',
    brief: 'You fly by looking outside. Ahead the visibility gets worse and the hills disappear. In cloud your balance sense lies to you: many pilots lost control in a few minutes. Turn back early.',
    procedure: ['Decide early: turn back when you cannot see the horizon clearly.', 'Turn 180 degrees with about 15 to 20 degrees of bank. Hold your altitude.', 'If you are in cloud: do not trust your feeling. Wings level on the attitude display, then a gentle turn back.', 'Do not descend to look for the ground. There are hills.', 'Then tell the tower and choose a different route.'],
    setup(s) { START.air(s, { x: -5000, z: 3000, altFt: 1800, hdg: 270, ias: 100 }); Object.assign(s.wx, { cloudCover: 0.9, cloudBase: 750, cloudTop: 2200, visibility: 14000, turbulence: 0.12 }); },
    update(s, st) {
      const a = s.ac, d = -a.x - 9200;   // metres into the bad weather
      s.wx.visibility = d > 0 ? Math.max(60, 900 - d * 1.2) : Math.min(14000, 900 + -d * 3.2);
      if (!st.active && d > -1900) { st.active = true; st.alt = a.altFt; s.say('Look ahead. The hills are gone and the horizon is not clear. What do you do now?'); }
      if (!st.active) return;
      if (s.wx.visibility < 200) { st.cloudT = (st.cloudT || 0) + s.dt; if (once(st, 'c1')) s.banner('IN CLOUD — trust the instruments', 'caution', 5); }
      st.maxBank = Math.max(st.maxBank || 0, Math.abs(a.roll)); st.lost = Math.max(st.lost || 0, st.alt - a.altFt);
      if (hdgErr(s, 90) < 25) st.back = true;
      st.clear = st.back && s.wx.visibility > 5000 ? (st.clear || 0) + s.dt : 0;
    },
    tasks: [
      task('Turn back before the cloud', (s, st) => st.back && !st.cloudT),
      task('Bank less than 35 degrees', (s, st) => (st.maxBank || 0) < 35, true),
      task('No descent: lose less than 300 feet', (s, st) => (st.lost || 0) < 300, true),
      task('Roll out on heading 090', (s, st) => st.back && Math.abs(s.ac.roll) < 8 && hdgErr(s, 90) < 20),
      task('Clear air for 10 seconds', (s, st) => st.clear > 10),
    ],
    end: (s, st) => (st.clear > 10 ? { ok: true, text: st.cloudT ? 'You are out. You flew the instruments and turned gently. Next time turn before the cloud: the best turn is the early one.' : 'You turned back in time. This decision saves more lives than any other in a small aircraft.' } : st.cloudT > 90 ? { ok: false, text: 'You flew on into the cloud. Without instrument training this ends in a spiral or in a hill. Turn back early.' } : null),
  },
  {   // REALISM 14; C172: "accidental opening of a door is not a reason to land at once"
    id: 'e17', aircraft: 'c172', title: 'Door opens after take-off', group: 'Runway & glide', level: 1, minutes: 4,
    lead: 'A door opens just after take-off. It is loud, but the aircraft flies normally.',
    brief: 'The cabin door was not locked. Just after take-off it opens a little. There is a bang, wind and noise. The aircraft still flies. Pilots died because they reached for the door and did not fly.',
    procedure: ['Fly the aircraft. Hold 74 knots and climb. Do not look at the door.', 'Do not reach for it below 1,000 feet.', 'Level off, set about 75 knots, and trim until you can let go.', 'Then push the door out a little, pull it hard and lock it (key O, CABIN DOOR).', 'If it does not close: fly a normal circuit and land.'],
    setup(s) { START.runway(s); s.atc.clear.takeoff = true; },
    update(s, st) {
      const a = s.ac; if (!st.active && a.ra > 250 && !a.onGround) { st.active = true; st.t0 = s.t; a.fail.door = true; s.banner('DOOR OPEN', 'caution'); s.event('crashSmall'); s.say('Bang! The door is open. Fly the aircraft first.'); }
      if (!st.active) return;
      if (!a.onGround && (a.ias < 58 || a.stalled)) st.slow = true;
      if (a.doorTry > 0 && a.ra < 700 && !a.onGround && !st.calm) st.early = true;
      if (a.ra > 900) st.up = true;
      st.calm = st.up && Math.abs(a.vs) < 300 && a.ias > 63 && a.ias < 92 && Math.abs(a.roll) < 10 ? (st.calm || 0) + s.dt : 0; if (st.calm > 8) st.trimmed = true;
      if (!a.fail.door && !a.onGround) st.shut = (st.shut || 0) + s.dt;
    },
    tasks: [
      task('Fly first: never below 58 knots', (s, st) => !st.slow, true),
      task('Do not touch the door while you are low', (s, st) => !st.early, true),
      task('Climb to 1,000 feet', (s, st) => st.up),
      task('Level and trimmed near 75 knots', (s, st) => st.trimmed || onSpot(s)),
      task('Close and lock the door, or land', (s, st) => st.shut > 0 || onSpot(s)),
    ],
    end: (s, st) => (st.shut > 12 && st.up ? { ok: !st.slow, text: 'The door is shut. You flew first and closed it later. An open door is noise. A stall at 300 feet is not.' } : st.active ? landedOK(s) : null),
  },
  {   // REALISM 61; C172: emergency landing without engine power, 70 kt flaps up / 65 kt flaps down
    id: 'e18', aircraft: 'c172', title: 'Forced landing in a field', group: 'Runway & glide', level: 2, minutes: 5,
    lead: 'The engine stops far from any runway. Choose a field and land into the wind.',
    brief: 'The engine will stop over farmland, too far from the airport. The wind blows from the east, 12 knots. You have about three minutes to choose a field, make the aircraft safe, and land.',
    procedure: ['Speed 68 knots at once. Trim.', 'Choose a flat, open field. Land into the wind (heading 090). Do not change the field late.', 'MAYDAY (key M).', 'When the engine is dead: MIXTURE off, FUEL SHUTOFF pulled, MAGNETOS off.', 'Flaps when the field is sure. Then open the CABIN DOOR, so a bent frame cannot lock you in. BATTERY off last.', 'Touch down slowly, tail low. Brake hard.'],
    setup(s) { START.air(s, { x: 5200, z: 4500, altFt: 2100, hdg: 90, ias: 100 }); Object.assign(s.wx, { windDir: 90, windKt: 12 }); Object.assign(s.mon.allow, { offRunway: true, excursion: true, gpws: true, terrain: true, low: true }); },
    update(s, st) {
      const a = s.ac, y = a.sys; if (!st.active && s.t > 10) { st.active = true; a.engines[0].failed = true; s.banner('ENGINE FAILURE', 'warn'); st.glide = st.good = 0; }
      if (!st.active) return;
      if (!a.onGround) { st.glide += s.dt; if (a.ias > 58 && a.ias < 80) st.good += s.dt; if (a.stalled && a.ra > 15) st.stall = true; if (!y.mixture && !y.magnetos && y.fuelShutoff) st.safe = true; if (a.fail.door) st.door = true; }
      else if (s.td && st.kt === undefined) { st.kt = s.td.gsKt; st.wind = hdgErr(s, s.wx.windDir) < 45; }
    },
    tasks: [
      task('Glide at 68 knots (58 to 80)', (s, st) => (s.ac.onGround ? st.good / st.glide > 0.6 : s.ac.ias > 58 && s.ac.ias < 80), true),
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Mixture off, fuel shutoff pulled, magnetos off', (s, st) => st.safe),
      task('Open the door before touchdown', (s, st) => st.door),
      task('Land into the wind', (s, st) => st.wind),
      task('Touch down slower than 60 knots over the ground', (s, st) => st.kt < 60),
      task('Stop without an accident, battery off', (s, st) => st.active && stopped(s) && !s.ac.ditched && !s.ac.sys.battery),
    ],
    end: (s, st) => (st.active && stopped(s) && (s.flags.landed || s.ac.ditched) && (!s.ac.sys.battery || (st.wait = (st.wait || 0) + s.dt) > 40) ? { ok: !st.stall && !s.ac.ditched, text: s.ac.ditched ? 'You landed in the water. Choose land when you can reach it.' : st.stall ? 'You stopped in one piece, but you stalled on the way. Near the ground this kills.' : 'You are out and unhurt. The insurance company owns the aircraft now, and that is fine: it did its last job.' } : null),
  },
  {   // REALISM 30, 62; C172: engine failure during flight, restart
    id: 'e19', aircraft: 'c172', title: 'Engine stops: wrong fuel tank', group: 'Runway & glide', level: 2, minutes: 4,
    lead: 'The engine loses power. There is fuel on board, but not in this tank.',
    brief: 'Somebody left the fuel selector on LEFT. The left tank runs dry in cruise: first the engine coughs, then it stops. The right tank is full.',
    procedure: ['Look at the warnings: LOW FUEL L.', 'Speed 68 knots at once when the power goes.', 'FUEL SELECTOR to BOTH (key O, Engine). FUEL SHUTOFF in.', 'MIXTURE rich. FUEL PUMP on. MAGNETOS BOTH.', 'The air turns the propeller. The engine starts again by itself in some seconds.', 'No start after this: MAYDAY and land in a field.'],
    setup(s) { START.air(s, { x: -9000, z: 3200, altFt: 3000, hdg: 90, ias: 100 }); s.ac.sys.fuelSel = 'L'; s.ac.sys.fuelPump = false; s.ac.tanks = [0.55, 60]; Object.assign(s.mon.allow, { offRunway: true, excursion: true, gpws: true, terrain: true, low: true, dryTank: true }); },
    update(s, st) {
      const a = s.ac, e = a.engines[0]; if (!st.active && (e.rough || a.sys.fuelSel !== 'L')) { st.active = true; if (e.rough) { s.banner('ENGINE ROUGH', 'caution'); s.say('The engine is rough. What do the warnings say?'); } }
      if (!st.active) return;
      if (!e.running) { st.stopT ??= s.t; if (!a.onGround) { st.g = (st.g || 0) + s.dt; if (a.ias > 58 && a.ias < 82) st.ok = (st.ok || 0) + s.dt; } }
      if (a.stalled) st.stall = true;
      if (e.running && !e.rough && a.fuelFeed > 5) { st.run = (st.run || 0) + s.dt; st.backT ??= s.t; } else st.run = 0;
    },
    tasks: [
      task('Speed near 68 knots, no stall', (s, st) => !st.stall && (!(st.g > 10) || st.ok / st.g > 0.5), true),
      task('Fuel selector to BOTH or RIGHT', (s) => s.ac.fuelFeed > 5),
      task('Fuel pump ON', (s) => s.ac.sys.fuelPump),
      task('Engine runs again in 30 seconds', (s, st) => st.backT !== undefined && st.backT - (st.stopT ?? st.backT) < 30),
      task('Smooth power for 15 seconds', (s, st) => st.run > 15),
    ],
    end: (s, st) => (st.run > 15 && s.ac.sys.fuelPump ? { ok: !st.stall, text: 'The engine runs. Now land and check the fuel with your own eyes. The selector stays on BOTH for the rest of the flight.' } : st.run > 60 ? { ok: true, text: 'The engine runs, but the fuel pump was not used. The pump fills the empty line faster.' } : st.active && stopped(s) ? { ok: false, text: s.ac.fuelKg > 5 ? 'You landed a good aircraft with 60 kilograms of fuel in the other tank.' : 'You landed without fuel.' } : null),
  },
  {   // REALISM 7, 8
    id: 'e20', aircraft: 'c172', title: 'Bounce: do not chase it', group: 'Runway & glide', level: 2, minutes: 3,
    lead: 'A gust throws you up in the flare. Hold the attitude or go around.',
    brief: 'Just above the runway a gust lifts the aircraft, then lets it fall. If you push the nose down, the nose wheel hits first and each bounce gets worse. This breaks propellers and nose gears.',
    procedure: ['Small bounce: hold the landing attitude. A little power. Let it settle again.', 'High bounce, or not sure: throttle FULL at once and go around.', 'Never push the nose down to "find" the runway.', 'Go around before a third touch.', 'Flaps 20, climb at 60 to 75 knots, tell the tower (Enter).'],
    setup(s) { START.final(s, 1.2); s.atc.clear.land = true; s.mon.allow.bounce = true; },
    update(s, st) {
      const a = s.ac; countTouch(s, st);
      if (!st.active && a.ra < 9 && a.vs < 0) { st.active = true; st.t0 = s.t; s.wx.bump = { t0: a.t, T: 3.4, up: 4.2, down: 2.6 }; s.banner('GUST', 'caution', 2.5); }
      if (!st.active) return;
      toga(s, st, st.t0); st.top = Math.max(st.top || 0, st.togaT === undefined && s.t - st.t0 < 5 ? a.ra : 0);
      if (a.gearWow[0] && !wheels(s) && a.airTime < 0.1) st.nose = true; if (!a.onGround && a.pitch < -4) st.push = true;
      if (st.togaT !== undefined && a.vs > 300) st.pc = true; if (st.pc && a.ctl.flapIndex <= 2) st.flaps = true;
      if (st.touch >= 3) st.third = true;
      if (onSpot(s) && !st.third && !st.nose && !a.damage.hard) st.saved = true;
    },
    tasks: [
      task('Do not push the nose down', (s, st) => !st.nose && !st.push, true),
      task('Full throttle in 5 seconds, or a soft second touch', (s, st) => st.togaT < 5 || st.saved),
      task('Never a third touch', (s, st) => !st.third, true),
      task('Climb, then flaps 20', (s, st) => st.flaps || st.saved),
      task('Tell the tower, or stop on the runway', (s, st) => s.flags.toldGA || st.saved),
    ],
    end: (s, st) => (st.active && s.ac.ra > 400 && st.togaT !== undefined && (s.flags.toldGA || s.ac.ra > 900) ? { ok: !st.nose, text: `The gust lifted you ${Math.round(st.top)} feet. You did not fight it, you left. That is how you keep a propeller.` } : st.active && onSpot(s) ? { ok: !st.third && !st.nose && !s.ac.damage.hard, text: st.saved ? 'You held the attitude and it settled softly. For a small bounce this is correct.' : 'You stopped, but the aircraft hit the runway too many times or too hard. Go around from a bounce.' } : stopped(s) && s.flags.landed ? landedOK(s) : null),
  },
  {   // REALISM 18
    id: 'e21', aircraft: 'a320', title: 'Sick passenger: divert', group: 'Cabin', level: 1, minutes: 9,
    lead: 'A passenger has chest pain. Tell the tower and land here, quickly but correctly.',
    brief: 'You fly past Skyhaven to another city. A passenger has strong chest pain. The cabin crew gives oxygen and looks for a doctor on board. The hospital is here, below you.',
    procedure: ['Listen to the cabin crew. Ask what they need.', 'PAN PAN (key \\): urgent, but the aircraft is not in danger. MAYDAY is for danger to the aircraft.', 'Descend and arm the ILS for runway 09. Fast is good, over the limit is not.', 'Seat-belt sign ON, cabin crew prepare for landing (key 7).', 'A normal, stable landing. A rough one helps nobody. The ambulance waits.'],
    setup(s) { START.air(s, { x: -40000, z: -5000, altFt: 6000, hdg: 90, ias: 250 }); ap(s, { hdgSel: 90, altSel: 6000, spdSel: 250 }); s.ac.sys.seatbelts = false; s.cabin.secure = false; },
    update(s, st) {
      const a = s.ac; if (!st.active && s.t > 10) { st.active = true; st.t0 = s.t; s.cabin.medical = { t: s.t, who: 'passenger', what: 'chest pain' }; s.crew('Captain, a passenger in row 14 has strong chest pain. We give oxygen. This is a case for a hospital.'); }
      if (st.active && (a.ias > 353 || a.mach > 0.83)) st.over = true; if (st.active && wheels(s) && st.ready === undefined) { st.ready = s.cabin.secure; st.min = (s.t - st.t0) / 60; }
    },
    tasks: [
      task('PAN PAN call (\\)', (s) => !!s.pan),
      task('Turn to the approach', (s, st) => st.arm || (st.arm = s.ap.apprArmed || Math.abs(s.ac.z) < 600 && s.ac.ra < 3500)),
      task('Cabin ready before the landing (7)', (s, st) => st.ready === true),
      task('No speed above the limit', (s, st) => !st.over, true),
      task('Land in 15 minutes, softer than 600 fpm', (s, st) => s.flags.landed && s.td && s.td.fpm < 600 && st.min < 15),
      task('Stop on the runway', (s) => onSpot(s) || !!s.flags.vacated),
    ],
    end: (s, st) => { const r = st.active && landedOK(s); return r ? { ok: r.ok && !!(s.pan || s.mayday), text: `The ambulance is at the aircraft, ${Math.round(st.min)} minutes after the first call. ${s.pan ? '' : 'You did not call PAN PAN, so nobody on the ground was ready.'}` } : null; },
  },
  {   // REALISM 76
    id: 'e22', aircraft: 'a320', title: 'Smoke in the cabin: land now', group: 'Cabin', level: 3, minutes: 8,
    lead: 'Smoke fills the cabin and nobody finds the fire. Land now.',
    brief: 'Thick smoke comes out of the ceiling. The crew cannot find the fire. A hidden fire can take the aircraft in minutes. The checklist is not the plan. The runway is the plan.',
    procedure: ['OXYGEN MASKS ON (key O, Flight). You must breathe to fly.', 'MAYDAY (key M).', 'Turn to the nearest runway at once. Read smoke checklists on the way, not before the turn.', 'Too heavy to land? Land.', 'Prepare the cabin (key 7).', 'Stop on the runway, engines OFF, evacuate (key 9).'],
    setup(s) { START.air(s, { x: -24000, z: -9000, altFt: 5000, hdg: 270, ias: 250 }); ap(s, { hdgSel: 270, altSel: 5000, spdSel: 250 }); },
    update(s, st) {
      if (!st.active && s.t > 10) { st.active = true; st.t0 = s.t; s.cabin.startSmoke('cabin'); s.banner('SMOKE IN THE CABIN', 'warn'); }
      if (!st.active) return; const el = s.t - st.t0;
      if (s.ac.sys.masks) st.mask ??= el; if (homeward(s, st)) st.turn ??= el; if (wheels(s)) st.down ??= el;
    },
    tasks: [
      task('Oxygen masks ON in 20 seconds', (s, st) => st.mask < 21),
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Turn to the airport in 90 seconds', (s, st) => st.turn < 91),
      task('On the ground in 11 minutes', (s, st) => st.down < 661),
      task('Stop, engines OFF', (s) => stopped(s) && s.flags.landed && enginesOff(s)),
      task('Evacuate (9)', (s) => s.cabin.evac.ordered && s.flags.landed),
    ],
    end: (s, st) => (!st.active ? null : noOrder(s, st, 'The aircraft stopped with smoke in the cabin, and you gave no order.') || (s.flags.landed && s.cabin.evac.ordered ? { ok: true, text: `You were on the ground ${Math.round(st.down / 60)} minutes after the first smoke, and everybody is outside. Swissair 111 in 1998 had about 20 minutes from the first smell.` } : s.cabin.remainSeated && stopped(s) && s.flags.landed ? { ok: false, text: 'You told 150 people to stay in the smoke.' } : null)),
  },
  {   // REALISM 45; FCTM unreliable speed memory item: below thrust reduction 15 deg / TOGA, below FL100 10 deg / CLB, above 5 deg / CLB
    id: 'e23', aircraft: 'a320', title: 'Unreliable airspeed', group: 'Weather', level: 3, minutes: 4,
    lead: 'The speed on your screen is wrong. Fly pitch and thrust, not the number.',
    brief: 'You climb through ice crystals. The probes block, and the speed on the screen grows while you climb. The autopilot believes it and pulls the nose up. Aircraft were lost this way.',
    procedure: ['AUTOPILOT OFF (Z). AUTOTHRUST OFF (T).', 'Below 10,000 feet: pitch 10 degrees, climb thrust. Hold it. It always gives a safe speed.', 'Do not follow the speed tape and do not pull.', 'Then level off gently. Compare all speeds, and the ground speed on the map screen.', 'PAN PAN (key \\). When the probes are clean the speeds agree again.'],
    setup(s) { START.air(s, { x: -20000, z: -6000, altFt: 5000, hdg: 90, ias: 250, vsFpm: 1500 }); ap(s, { hdgSel: 90, altSel: 9000, spdSel: 250 }); s.wx.tempC = -8; Object.assign(s.wx, { cloudCover: 0.9, cloudBase: 1200, cloudTop: 5000, visibility: 4000 }); },
    update(s, st) {
      const a = s.ac; if (!st.active && s.t > 10) { st.active = true; st.t0 = s.t; a.fail.pitotBlocked = true; a.fail.fbw = 'alternate'; s.banner('NAV ADR DISAGREE — speeds are not reliable', 'caution', 6); s.crew('My speed is different from yours.'); }
      if (!st.active) return; const el = s.t - st.t0, c = a.ctl.throttle;
      if (!s.ap.on && !s.ap.athr) st.off ??= el;
      st.hold = !s.ap.on && a.pitch > 7 && a.pitch < 13 && c > 0.68 && c < 0.97 ? (st.hold || 0) + s.dt : 0; if (st.hold > 4) st.set ??= el;
      if (a.stalled) st.stall = true; if (a.ias > 345) st.fast = true;
      if (st.set !== undefined) { st.lvl = Math.abs(a.vs) < 600 && Math.abs(a.pitch) < 7 ? (st.lvl || 0) + s.dt : 0; if (st.lvl > 10) st.level = true; }
      if (st.level && el > 75 && a.fail.pitotBlocked) { a.fail.pitotBlocked = false; a.fail.fbw = null; s.banner('SPEEDS AGREE — the probes are clean', 'info', 5); }
      if (!a.fail.pitotBlocked) st.good = (st.good || 0) + s.dt;
    },
    tasks: [
      task('Autopilot and autothrust OFF in 12 seconds', (s, st) => st.off < 12.5),
      task('Pitch 10 degrees, climb thrust', (s, st) => st.set < 45),
      task('No stall', (s, st) => !st.stall, true),
      task('No overspeed', (s, st) => !st.fast, true),
      task('Level off by pitch and thrust', (s, st) => st.level),
      task('PAN PAN call (\\)', (s) => !!s.pan || s.mayday),
    ],
    end: (s, st) => (st.good > 8 ? { ok: !st.stall && !st.fast, text: 'The speeds agree again. You flew two numbers that you know by heart, and the aircraft did the rest. Air France 447 was lost in 2009 when the crew did not.' } : st.active && s.t - st.t0 > 260 ? { ok: false, text: 'Four minutes without a decision. First pitch and thrust, then level off.' } : null),
  },
  {   // REALISM 33; Airbus: 11.7 degrees with the gear compressed (Airbus Safety first, "Avoiding tail strike")
    id: 'e24', aircraft: 'a320', title: 'Tail strike at take-off', group: 'Runway & glide', level: 2, minutes: 9,
    lead: 'The tail hits the runway at rotation. Stay low, tell the cabin, return.',
    brief: 'The load sheet was wrong: too much weight at the rear. The nose comes up by itself and the tail hits the runway. The skin that holds the cabin pressure may be damaged.',
    procedure: ['Fly the take-off normally: 15 degrees, positive climb, gear up.', 'Stay below 10,000 feet. A damaged tail must not carry cabin pressure.', 'Ask the rear cabin crew what they heard. PAN PAN (key \\).', 'Return and land. Flare gently: the tail is low again at landing.', 'After the landing the engineers look at the tail. You do not fly it again today.'],
    setup(s) { START.runway(s); s.atc.clear.takeoff = true; s.mon.allow.dmg_tailstrike = true; },
    update(s, st) {
      const a = s.ac;
      // ponytail: a pitch rate from outside stands for the wrong centre of gravity. Upgrade: a real CG in the mass model.
      if (!st.active && a.onGround && a.ias > 118 && a.ctl.throttle > 0.5) { st.heavy = true; if (a.pitch < 14) a.w[1] = Math.max(a.w[1], 0.11); }
      if (!st.active && a.damage.tailstrike) { st.active = true; s.say('The nose went up by itself. That noise was the tail.', 'crew'); }
      else if (!st.active && st.heavy && a.ra > 60) { a.damage.tailstrike = true; }
      if (!st.active) return;
      if (a.ra > 1500 && once(st, 'rear')) s.crew('Captain, we heard a loud scraping noise at the rear.');
      st.top = Math.max(st.top || 0, a.altFt); if (a.altFt > 10300) { s.flags.cabin = true; if (once(st, 'p')) { s.banner('CABIN PRESSURE', 'warn'); s.crew('Captain, it whistles at the rear. My ears hurt.'); } }
    },
    tasks: [
      task('Continue: gear up, climb to 1,500 feet', (s, st) => st.ok15 || (st.ok15 = s.ac.ra > 1500 && !s.ac.ctl.gearDown)),
      task('Stay below 10,000 feet', (s, st) => (st.top || 0) < 10000, true),
      task('PAN PAN call (\\)', (s) => !!s.pan || s.mayday),
      task('Return and land, softer than 400 fpm', (s) => s.flags.landed && s.flags.flew && s.td && s.td.fpm < 400),
      task('Stop on the runway', onSpot),
    ],
    end: (s, st) => (st.active && s.flags.flew ? (landedOK(s) ? { ok: landedOK(s).ok && st.top < 10000, text: 'The aircraft goes to the hangar. In 1985 a tail that was repaired wrongly after a tail strike broke in flight, and 520 people died. So we inspect, always.' } : null) : st.active && stopped(s) ? { ok: false, text: 'You put it back on the runway after it was in the air. An aircraft that flies, flies: continue, also with a damaged tail.' } : null),
  },
  {   // REALISM 34; TCAS II: follow the RA in 5 seconds, RA before ATC
    id: 'e25', aircraft: 'a320', title: 'TCAS: climb, now', group: 'Jet systems', level: 2, minutes: 3,
    lead: 'Another aircraft comes at you. Follow the TCAS order, not the controller.',
    brief: 'An aircraft without permission flies towards you. The controller sees it late and gives you an order. Your TCAS talks to the other aircraft directly, and its order may be the opposite.',
    procedure: ['"Traffic, traffic": hands on the stick. Look for it.', 'At "Climb" or "Descend": AUTOPILOT OFF (Z) at once.', 'Fly the green band in 5 seconds: about 1,500 feet per minute, a smooth pull.', 'The controller says something different? TCAS wins. Always.', 'Report "TCAS RA" (Enter).', '"Clear of conflict": go back to 4,000 feet and tell the controller (Enter).'],
    setup(s) { START.air(s, { x: -22000, z: -7000, altFt: 4000, hdg: 90, ias: 250 }); ap(s, { hdgSel: 90, altSel: 4000, spdSel: 250 }); s.mon.allow.terrain = true; },
    update(s, st) {
      const a = s.ac, T = s.tcas; if (!st.sent && s.t > 8) { st.sent = true; const v = 118, d = (a.gs + v) * 52; st.tr = s.addTraffic({ type: 'a320', air: true, x: a.x + d, z: a.z + 12, y: a.y - 45, vs: -250, vx: -v, vz: 0, hdg: 270, name: 'TRAFFIC' }); }
      if (T.ta && once(st, 'atc')) { st.atcT = s.t; }
      if (st.atcT && s.t > st.atcT + 9 && once(st, 'say')) s.radio('Skyhaven 320, traffic 12 o\'clock, descend immediately 3000 feet.', 'atc');
      if (T.ra && !st.active) { st.active = true; st.t0 = s.t; }
      if (T.ra) { st.tr.vs = -T.ra.sense * 1500; if (!s.ap.on) st.off ??= s.t - st.t0; }
      if (st.tr) { const k = Math.hypot(st.tr.x - a.x, st.tr.z - a.z); if (k < 400) st.sep = Math.min(st.sep ?? 9999, Math.abs(st.tr.altFt - a.altFt)); }
      if (T.done) st.back = Math.abs(a.altFt - 4000) < 250 && Math.abs(a.vs) < 700 ? (st.back || 0) + s.dt : 0;
    },
    tasks: [
      task('Autopilot OFF in 5 seconds', (s, st) => st.off < 5.5),
      task('Climb at 1,500 feet per minute until "clear of conflict"', (s) => s.tcas.done?.ok < 11),
      task('Do not descend', (s) => !(s.tcas.ra || s.tcas.done)?.wrong, true),
      task('Report "TCAS RA" (Enter)', (s) => s.tcas.told),
      task('Clear of conflict: back to 4,000 feet', (s, st) => st.back > 5),
    ],
    end: (s, st) => (st.back > 5 || (s.tcas.done && s.t - st.t0 > 150) ? { ok: !!s.tcas.done.ok && !s.tcas.done.wrong, text: `The other aircraft passed ${Math.round(st.sep ?? 0)} feet from your height. ${s.tcas.done.wrong ? 'You followed the controller. So did one crew over Überlingen in 2002, and two aircraft met.' : s.tcas.done.ok ? 'You followed the TCAS, the other crew followed theirs. That is why it works.' : 'You did not follow the order. This time the other crew did.'}` } : null),
  },
  {   // REALISM 32
    id: 'e26', aircraft: 'a320', title: 'Aircraft on your runway', group: 'Runway & glide', level: 2, minutes: 2,
    lead: 'You accelerate. Another aircraft enters the runway ahead of you. Stop.',
    brief: 'You have a take-off clearance. During the roll another aircraft crosses the hold line by mistake. You are still below V1 (132 knots). There is room to stop, if you act at once.',
    procedure: ['Before the thrust: look down the runway, always.', '"STOP": thrust IDLE at once, then full reverse (hold F).', 'The autobrake is on MAX. Add your own brakes (Space).', 'Stay on the centreline.', 'Stopped: parking brake (B), "Remain seated" (key 0), and tell the tower.'],
    setup(s) { START.runway(s); s.atc.clear.takeoff = true; s.atc.clear.enter = true; },
    update(s, st) {
      const a = s.ac; if (!st.active && a.ias > 72 && a.onGround) { st.active = true; st.t0 = s.t; st.tr = s.addTraffic({ type: 'a320', x: 500, z: 78, hdg: 0, name: 'Intruder', path: [[500, 78], [500, -4]], speed: 9 }); s.banner('AIRCRAFT ON THE RUNWAY', 'warn'); }
      if (!st.active) return; const el = s.t - st.t0;
      if (el > 2 && once(st, 'tw')) s.radio('Skyhaven 320, STOP IMMEDIATELY. Skyhaven 320, stop immediately. Aircraft on the runway.', 'atc');
      if (a.ctl.throttle < 0.05) st.idle ??= el; if (a.ctl.reverse > 0.5) st.rev = true; if (!a.onGround && a.ra > 20) st.flew = true; st.dev = Math.max(st.dev || 0, Math.abs(a.z));
      if (stopped(s) && a.ctl.parkBrake) st.told ??= s.t;
    },
    tasks: [
      task('Thrust IDLE in 3 seconds', (s, st) => st.idle < 3.5),
      task('Full reverse', (s, st) => st.rev),
      task('Stay on the centreline (10 m)', (s, st) => (st.dev || 0) < 10, true),
      task('Stop before the other aircraft', (s) => stopped(s) && s.ac.x < 460),
      task('Parking brake, then "Remain seated" (0)', (s) => stopped(s) && s.ac.ctl.parkBrake && s.cabin.remainSeated),
    ],
    end: (s, st) => (st.flew ? { ok: false, text: 'You took off over an aircraft on the runway. You had the room to stop. In 1977 at Tenerife there was fog, and 583 people died.' } : st.active && stopped(s) && ((s.ac.ctl.parkBrake && s.cabin.remainSeated) || (st.wait = (st.wait || 0) + s.dt) > 40) ? { ok: s.ac.x < 480 && onRunway(s.ac.x, s.ac.z), text: `You stopped ${Math.max(0, Math.round(500 - s.ac.x - 19 - 18))} metres before the other aircraft. Let the brakes cool, then taxi back.` } : null),
  },
  {   // REALISM 17
    id: 'e27', aircraft: 'c172', title: 'Radio failure: 7600', group: 'Runway & glide', level: 1, minutes: 6,
    lead: 'Nobody answers. Squawk 7600, stay in sight, and wait for the green light.',
    brief: 'You are in the circuit. Your radio is dead. You can still fly and land: the tower can see your radar code, and it can talk to you with a lamp.',
    procedure: ['Call. No answer? Check volume, frequency and headset. Try RADIO 2 (key O, Lights).', 'Transponder 7600.', 'Good weather: stay in sight of the ground and land here. Keep looking for other aircraft.', 'On final look at the tower. Steady green: cleared to land. Steady red: do not land, go round again.', 'After landing: leave the runway. Flashing green: you may taxi.'],
    setup(s) { START.air(s, { x: 1500, z: -1900, altFt: 1013, hdg: 270, ias: 90 }); s.atc.state = 'pattern'; s.ac.ctl.flapIndex = 0; },
    update(s, st) {
      if (!st.active && s.t > 6) { st.active = true; s.ac.fail.radio = 'all'; s.say('It is very quiet on the radio. Call the tower.'); }
      if (s.ac.sys.com2) st.com2 = true; if (s.atc.light === 'green') st.green = true; if (st.active && wheels(s) && st.light === undefined) st.light = s.atc.light;
    },
    tasks: [
      task('Call the tower (Enter): no answer', (s) => s.atc.unanswered > 0),
      task('Try radio 2', (s, st) => st.com2),
      task('Transponder 7600', (s, st) => (st.sq = st.sq || (s.ac.sys.xpdr === '7600'))),
      task('See the steady green light', (s, st) => st.green),
      task('Land with the green light', (s, st) => s.flags.landed && st.light === 'green'),
      task('Stop, or leave the runway', (s) => onSpot(s) || !!s.flags.vacated),
    ],
    end: (s, st) => (st.active && s.flags.landed && (s.flags.vacated || stopped(s)) ? { ok: st.light === 'green' && (onRunway(s.ac.x, s.ac.z) || !!s.flags.vacated), text: st.light === 'green' ? 'You landed without one word on the radio. The lamp and the code are older than the headset, and they still work.' : 'You landed without a green light. The tower had another aircraft in mind for that runway.' } : null),
  },
  {   // REALISM 11, 12, 13, 15; C172: low volts, rough engine, static source blocked
    id: 'e28', aircraft: 'c172', title: 'Four small faults', group: 'Runway & glide', level: 1, minutes: 8,
    lead: 'Your instructor makes four small faults, one after the other. Find each, fix each.',
    brief: 'Small faults come often. Each has a sign and a calm answer. Your instructor switches on four of them: the alternator, a magneto, the gyros and the static port. You have 90 seconds for each.',
    procedure: ['LOW VOLTS: ALTERNATOR off, then on. Still there? Off. Then save the battery: landing light, strobe and pitot heat off.', 'Rough engine, less RPM: try one magneto, then the other. Stay on the smooth one.', 'Attitude drifts but the turn rate is zero: the gyros fail. Believe turn rate, altitude and speed. Small turns only.', 'Altitude frozen, vertical speed zero in a climb: the static port is blocked. ALTERNATE STATIC on.', 'After each fault: plan the landing. One fault is a story. Two are an accident report.'],
    setup(s) { START.air(s, { x: -14000, z: 2600, altFt: 3000, hdg: 90, ias: 100 }); Object.assign(s.mon.allow, { terrain: true }); },
    update(s, st) {
      const a = s.ac, y = a.sys, f = a.fail; st.n ??= 0; st.done ??= [];
      if (a.stalled) st.stall = true; if (a.altFt < 1500) st.low = true;
      const next = (ok) => { st.done[st.n - 1] = ok; Object.assign(f, { alternator: false, magneto: null, gyro: false, static: false }); y.alternator = true; st.gap = s.t; st.on = false; s.say(ok ? 'Good. That one is solved.' : 'Time is over. I take this fault away. Remember the answer.'); };
      if (!st.on && st.n < 4 && s.t > (st.gap ?? 0) + 9) {
        st.n++; st.on = true; st.t0 = s.t; st.ok = 0; st.cycled = false; st.active = true;
        if (st.n === 1) { f.alternator = true; s.banner('LOW VOLTS', 'caution'); }
        else if (st.n === 2) { f.magneto = 'R'; s.say('Listen to the engine.'); }
        else if (st.n === 3) { f.gyro = true; s.ap.disengage(); s.say('Look at the attitude and at the turn rate. Do they agree?'); }
        else { f.static = true; st.alt0 = a.altFt; s.say('Now climb 200 feet, and watch the altitude.'); }
      }
      if (!st.on) return;
      let ok = false;
      if (st.n === 1) { if (!y.alternator) st.cycled = true; ok = st.cycled && !y.alternator && a.elecLoad < 0.63; }
      else if (st.n === 2) ok = a.engines[0].running && !a.engines[0].rough && y.magSel !== 'BOTH';
      else if (st.n === 3) ok = s.t - st.t0 > 30 && Math.abs(a.roll) < 12 && Math.abs(a.turnRate) < 2;
      else ok = y.altStatic;
      st.ok = ok ? st.ok + s.dt : 0; const need = st.n === 3 ? 15 : 3;
      if (st.ok > need) next(true); else if (s.t - st.t0 > 90) next(false);
    },
    tasks: [
      task('Alternator off, and shed the load', (s, st) => st.done?.[0]),
      task('Rough engine: select the good magneto', (s, st) => st.done?.[1]),
      task('Gyros fail: wings level by the turn rate', (s, st) => st.done?.[2]),
      task('Static port blocked: alternate static ON', (s, st) => st.done?.[3]),
      task('No stall, above 1,500 feet', (s, st) => !st.stall && !st.low, true),
    ],
    end: (s, st) => (st.n === 4 && !st.on ? { ok: st.done.filter(Boolean).length >= 3 && !st.stall && !st.low, text: `${st.done.filter(Boolean).length} of 4 faults solved. ${st.done.every(Boolean) ? 'Calm, in the right order. In a real flight you now land and write each one in the book.' : 'Read the procedure again, then fly it again.'}` } : null),
  },
  {   // REALISM 75
    id: 'e29', aircraft: 'a320', title: 'Smoke in the lavatory', group: 'Cabin', level: 2, minutes: 8,
    lead: 'The crew fights a fire in the rear lavatory. Turn back now, do not wait.',
    brief: 'Something burns in the rear lavatory. The cabin crew fights it with extinguishers. They may win. You do not wait for the answer: you turn to the airport now.',
    procedure: ['Listen: where, what colour, how much smoke.', 'OXYGEN MASKS ON (key O, Flight).', 'MAYDAY (key M), and turn to the nearest airport at once.', 'The crew says "The fire is out"? Continue and land. Fire comes back.', 'Prepare the cabin (key 7). Land.', 'Stopped: ask what they see. Smoke or fire: evacuate (9). Nothing: remain seated (0).'],
    setup(s) { START.air(s, { x: -24000, z: -9000, altFt: 5000, hdg: 270, ias: 250 }); ap(s, { hdgSel: 270, altSel: 5000, spdSel: 250 }); },
    update(s, st) {
      if (!st.active && s.t > 10) { st.active = true; st.t0 = s.t; s.cabin.startSmoke('lav-rear'); s.banner('SMOKE LAVATORY', 'warn'); }
      if (!st.active) return; const el = s.t - st.t0;
      if (s.ac.sys.masks) st.mask ??= el; if (homeward(s, st)) st.turn ??= s.cabin.burn.out ? 9999 : el; if (wheels(s)) { st.ready ??= s.cabin.secure; }
      if (stopped(s) && s.flags.landed && once(st, 'rep')) s.crew(s.cabin.smoke > 0.12 ? 'Captain, there is still smoke at the rear.' : 'Captain, no smoke and no heat. The lavatory is cold.');
    },
    tasks: [
      task('Oxygen masks ON in 30 seconds', (s, st) => st.mask < 31),
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Turn back before the fire is out', (s, st) => st.turn < 9999),
      task('Cabin ready before the landing (7)', (s, st) => st.ready === true),
      task('Land and stop on the runway', onSpot),
      task('The right order: evacuate or remain seated', (s) => s.flags.landed && s.cabin.stopped && (s.cabin.evac.ordered || s.cabin.remainSeated) && rightOrder(s)),
    ],
    end: (s, st) => (!st.active ? null : noOrder(s, st, 'The aircraft stopped, but the cabin got no order.') || (stopped(s) && s.flags.landed && (s.cabin.evac.ordered || s.cabin.remainSeated) ? { ok: rightOrder(s) && st.turn < 9999, text: rightOrder(s) ? 'On the ground, with the right order. In 1983 an Air Canada crew landed with a lavatory fire. About 90 seconds after the doors opened the whole cabin burned, and 23 people died.' : s.cabin.evac.ordered ? 'There was no smoke any more. The slides hurt people for nothing.' : 'There was still smoke, and you kept the people inside.' } : null)),
  },
  {   // REALISM 2, 35; A320 rough-air speed 250 kt below FL200 (FCOM, published widely)
    id: 'e30', aircraft: 'a320', title: 'Severe turbulence', group: 'Weather', level: 2, minutes: 4,
    lead: 'Rough air in 80 seconds. Get everybody into a belt, also your crew.',
    brief: 'An aircraft ahead reports severe turbulence at your altitude. The passengers walk about, and the cabin crew pushes the carts. Cabin crew without a belt are the people who get badly hurt.',
    procedure: ['Seat-belt sign ON (key ;) at once.', '"Cabin crew, be seated" (key 7). The carts stay where they are.', 'Speed 250 knots: rough-air speed at this altitude.', 'In the rough air: autopilot ON, hold the attitude, do not chase the altitude.', 'After it: ask the cabin who is hurt (key 7). Somebody badly hurt: PAN PAN and land.'],
    setup(s) { START.air(s, { x: -32000, z: -9000, altFt: 12000, hdg: 90, ias: 290 }); ap(s, { hdgSel: 90, altSel: 12000, spdSel: 290 }); s.ac.sys.seatbelts = false; s.cabin.secure = false; },
    update(s, st) {
      const a = s.ac, C = s.cabin; if (!st.active && s.t > 6) { st.active = true; st.t0 = s.t; C.rough = true; s.radio('All stations, Skyhaven 78 reports severe turbulence at 12000 feet, 10 miles east of your position.', 'atc'); }
      if (!st.active) return; const el = s.t - st.t0;
      if (!st.hit) { s.wx.turbulence = Math.min(0.25, el / 400); if (el > 80) { st.hit = s.t; st.belts = C.seatBelt; st.crew = C.secure; st.kt = a.ias; s.wx.turbulence = 0.55; s.wx.bump = { t0: a.t + 2, T: 2.6, up: 17, down: 26 }; C.jolt = { t: s.t, asked: false }; } }
      else if (s.t - st.hit > 35) { s.wx.turbulence = Math.max(0.05, s.wx.turbulence - s.dt * 0.02); C.rough = false; }
      C.turbulence = s.wx.turbulence; if (a.ias > 355) st.over = true; if (st.hit && Math.abs(a.pitch) > 14) st.chase = true;
      if (st.hit && s.t - st.hit > 8 && !C.jolt && !st.quiet) { if (!C.work && (C.medical || st.asked)) st.quiet = s.t; } if (C.jolt?.asked) st.asked = true;
    },
    tasks: [
      task('Seat-belt sign ON before the rough air (;)', (s, st) => (st.hit ? st.belts : s.cabin.seatBelt)),
      task('Cabin crew seated before the rough air (7)', (s, st) => (st.hit ? st.crew : s.cabin.secure)),
      task('Slow to 250 knots', (s, st) => (st.hit ? st.kt < 264 : s.ac.ias < 260)),
      task('Do not chase it: pitch small, no overspeed', (s, st) => !st.over && !st.chase, true),
      task('Ask the cabin who is hurt (7)', (s, st) => !!st.quiet),
    ],
    end: (s, st) => { if (!(st.quiet && s.t - st.quiet > 5 && s.t - st.hit > 30)) return st.hit && s.t - st.hit > 150 ? { ok: false, text: 'You never asked the cabin. Somebody may be lying on the floor.' } : null; const i = s.out?.state.injuries || {}, n = (i.minor || 0) + (i.serious || 0); return n && !s.pan && !s.mayday && s.t - st.quiet < 60 ? null : { ok: !n, text: n ? `${n} ${n === 1 ? 'person was' : 'people were'} hurt because they were not in a belt.${s.pan || s.mayday ? ' You called for a doctor: correct.' : ' And you called nobody.'}` : 'A cup of coffee is on the ceiling, and nobody is hurt. You had 80 seconds and you used them.' }; },
  },
  {   // REALISM 84
    id: 'e31', aircraft: 'a320', title: 'Overrun: evacuate or not?', group: 'Runway & glide', level: 2, minutes: 3,
    lead: 'You touched down too far on a wet runway. You will not stop in time.',
    brief: 'You are on the runway, late and fast, with water on it. The brakes do not hold. The aircraft will leave the end. Then 156 people look at the cockpit door: out, or stay?',
    procedure: ['Maximum brakes (Space) and full reverse (F) until it stops.', 'Straight ahead. Do not turn off the side at speed.', 'Stopped: parking brake, engine masters OFF.', 'Look and ask: fire? smoke? Is the aircraft broken?', 'Danger: evacuate (9). No danger: "Remain seated" (0), and wait for stairs.', 'MAYDAY (key M).'],
    setup(s) {
      START.runway(s); const a = s.ac; a.placeOnGround(-330, 0, 90); a.readyToFly(); a.ctl.parkBrake = false; a.ctl.flapIndex = 4; a.surf.flapPos = 4; a.ctl.throttle = 0; a.ctl.spoilersArmed = true; a.sys.autobrake = 'OFF'; a.vel = [0, 128 * KT, 0]; for (const e of a.engines) e.n = 0.06;
      Object.assign(s.wx, { rain: 0.9, visibility: 5000, cloudCover: 1, cloudBase: 500, grip: 0.1 }); s.flags.flew = s.flags.landed = true; s.atc.reset('final'); s.atc.clear.land = s.atc.clear.enter = true; s.cabin.secure = true; Object.assign(s.mon.allow, { offRunway: true, excursion: true });
    },
    update(s, st) {
      const a = s.ac; st.danger ??= s.cfg?.variant ? s.cfg.variant === 'fire' : Math.random() < 0.5;
      if (!st.active) { st.active = true; s.banner('BRAKES DO NOT HOLD', 'warn'); }
      if (a.ctl.brake > 0.9 && a.ctl.reverse > 0.9 && a.x < 900) st.brk = true; st.dev = Math.max(st.dev || 0, Math.abs(a.z));
            if (!stopped(s)) return; st.stop ??= s.t; const el = s.t - st.stop;
      if (st.danger && el > 4 && once(st, 'f')) { a.engines[0].fire = true; a.engines[0].failed = true; s.banner('ENG 1 FIRE', 'warn'); s.crew('Captain, fire on the left side! Fire!'); }
      if (!st.danger && el > 6 && once(st, 'n')) s.crew('Captain, no fire and no smoke. People are calm.');
      if ((s.cabin.evac.ordered || s.cabin.remainSeated) && st.right === undefined) st.right = s.cabin.evac.ordered === (st.danger && !!st.f);
    },
    tasks: [
      task('Full brakes and full reverse', (s, st) => st.brk),
      task('Straight ahead, on the centreline (20 m)', (s, st) => (st.dev || 0) < 20, true),
      task('Parking brake, engine masters OFF', (s) => stopped(s) && s.ac.ctl.parkBrake && enginesOff(s)),
      task('The right order: evacuate or remain seated', (s, st) => st.right === true),
      task('MAYDAY call (M)', (s) => s.mayday),
    ],
    end: (s, st) => (stopped(s) && s.t > st.stop + 3 && ((st.right !== undefined && enginesOff(s) && s.mayday) || s.t > st.stop + 100) ? { ok: st.right === true, text: st.right === undefined ? 'You gave no order. The crew waited for you.' : st.right ? (st.danger ? 'Fire on the left: everybody went out on the right. Correct.' : 'No fire, no smoke, a few metres of mud. You kept 156 people off the slides. Correct.') : st.danger ? 'The engine burned and you kept the people inside.' : 'There was no danger. An evacuation breaks ankles. Look first, then decide.' } : null),
  },
  {   // REALISM 71
    id: 'e32', aircraft: 'a320', title: 'Belly landing', group: 'Runway & glide', level: 3, minutes: 7,
    lead: 'No wheel comes down. Try every way, prepare the cabin, then land on the belly.',
    brief: 'All three gear legs are locked up. You have fuel and time. First try to get the wheels down. Then prepare the cabin and land softly on the engines and the belly.',
    procedure: ['Gear lever up, then down again (G). Then GRAVITY GEAR (key O, Flight).', 'MAYDAY (key M). Prepare the cabin (key 7).', 'Flaps FULL, 135 knots, spoilers not armed.', '"Brace for impact" (key 8) below 1,000 feet.', 'Wings level, very low sink rate. Hold it off, then let it settle.', 'Stopped: engine masters OFF, evacuate (key 9).'],
    setup(s) { START.final(s, 10, { configured: false, ias: 170, flapIndex: 2, gearDown: false }); s.atc.clear.land = true; s.ac.fail.gearStuck = 'all'; Object.assign(s.mon.allow, { gearUp: true, dmg_scrape: true, gpws: true }); s.cabin.secure = false; },
    update(s, st) {
      const a = s.ac, c = a.ctl; if (c.gearDown !== st.was) { if (st.was !== undefined) { st.moves = (st.moves || 0) + 1; st.m0 ??= s.t; } st.was = c.gearDown; }
      if (!st.active && st.m0 && s.t > st.m0 + 5) { st.active = true; s.cabin.secure = false; s.banner('L/G GEAR NOT DOWN', 'warn'); s.crew('No green lights. The gear does not move.'); }
      if (s.td && st.fpm === undefined && s.flags.landed) { st.fpm = s.td.fpm; st.roll = Math.abs(s.td.roll); st.ready = s.cabin.secure; }
    },
    tasks: [
      task('Gear lever up and down again (G)', (s, st) => st.moves >= 3),
      task('Gravity gear extension', (s) => s.ac.sys.gravityGear),
      task('MAYDAY call (M)', (s) => s.mayday),
      task('Prepare the cabin (7)', (s, st) => st.ready || s.cabin.secure),
      task('Brace for impact (8)', (s) => s.cabin.braceCalled !== null),
      task('Touch down softer than 300 fpm, wings level', (s, st) => st.fpm < 300 && st.roll < 4),
      task('Engine masters OFF', (s) => s.flags.landed && s.cabin.stopped && enginesOff(s)),
      task('Evacuate (9)', (s) => s.flags.landed && s.cabin.evac.ordered),
    ],
    end: (s, st) => (!st.active ? null : noOrder(s, st, 'The aircraft lies on its belly and the engines are hot. Nobody told the people to leave.') || (s.flags.landed && s.cabin.evac.ordered ? { ok: onRunway(s.ac.x, s.ac.z), text: 'Sparks, noise, and then silence. In 2011 a LOT crew landed a Boeing 767 like this in Warsaw: all 231 people walked away.' } : s.flags.landed && s.cabin.stopped && s.cabin.remainSeated ? { ok: false, text: 'The aircraft is on its engines with fuel in the wings above them. People must get out.' } : null)),
  },
  {   // REALISM 78
    id: 'e33', aircraft: 'a320', title: 'The other pilot collapses', group: 'Jet systems', level: 2, minutes: 7,
    lead: 'The first officer flies. Then there is no answer. Take control.',
    brief: 'Your first officer flies the approach. Suddenly there is no answer to your calls, and the body leans on the side-stick. The aircraft pitches down. You are alone now.',
    procedure: ['Two calls without an answer: the other pilot cannot fly.', '"I have control": press Z. This gives your side-stick priority.', 'Fly it level. Then autopilot ON (Z again). It gives you time.', 'Cabin crew to the cockpit (key 7): seat back, belt locked, away from the controls.', 'MAYDAY or PAN PAN. Say that you are one pilot.', 'Slow down, use the autopilot, land with the ILS.'],
    setup(s) { START.final(s, 11, { configured: false, level: true, ias: 190, flapIndex: 1, gearDown: false }); const a = s.ac; a.placeInAir(-1500 - 11 * NM, 0, 3000 + FIELD, 90, 190, { flapIndex: 1, gearDown: false }); ap(s, { hdgSel: 90, altSel: 3000 + FIELD, spdSel: 190 }); s.atc.reset('final'); s.mon.allow.gpws = true; },
    update(s, st) {
      const a = s.ac; if (!st.pre && s.t > 5) { st.pre = true; s.radio('Flaps 2, please.', 'radio'); }
      if (!st.active && s.t > 9) { st.active = true; st.t0 = s.t; s.ap.disengage(); a._loop.thetaT = a.pitch; a._loop.phiT = a.roll; a.copilot = { pitch: -0.34, roll: 0.12 }; s.cabin.help = { t: s.t, done: false }; s.banner('AUTOPILOT OFF', 'caution', 3); s.radio('Flaps 2? ... Are you OK?', 'radio'); }
      if (!st.active) return; const el = s.t - st.t0;
      if (!a.copilot) st.ctl ??= el; if (st.ctl !== undefined && s.ap.on) st.auto = true;
    },
    tasks: [
      task('"I have control" (Z) in 8 seconds', (s, st) => st.ctl < 8.5),
      task('Autopilot ON (Z)', (s, st) => st.auto),
      task('Cabin crew to the cockpit (7)', (s) => !!s.cabin.help?.done),
      task('MAYDAY or PAN PAN', (s) => s.mayday || !!s.pan),
      task('Land and stop on the runway', onSpot),
    ],
    end: (s, st) => { const r = st.active && landedOK(s); return r ? { ok: r.ok, text: `You were alone, and it was a normal landing. ${st.ctl < 8.5 ? '' : `You took control after ${Math.round(st.ctl ?? 0)} seconds: too late near the ground.`}` } : null; },
  },
  {   // REALISM 85, 1.1 (Aeroflot 1492: bounce, gear through the tank)
    id: 'e34', aircraft: 'a320', title: 'The approach you must leave', group: 'Runway & glide', level: 3, minutes: 4,
    lead: 'Fast, high, and gusts at the runway. If you force it, people die.',
    brief: 'You are late, too high and too fast, and the wind is gusting 38 knots. Everything says: go around. If you push on, the aircraft falls the last 50 feet, the gear breaks into the wing tank, and it burns.',
    procedure: ['At 1,000 feet: not stable means go around. No discussion.', 'Go around: full thrust, pitch 15 degrees, flaps one step up, positive climb, gear up.', 'Tell the tower (Enter).', 'If you crashed: hold it straight. Stop. Parking brake. Engine masters OFF, FIRE push-buttons.', 'Then at once: "Evacuate" (key 9). The crew uses the side without fire.'],
    setup(s) { START.final(s, 4.4, { configured: true, ias: 166 }); s.ac.pos[2] -= 95; Object.assign(s.wx, { windDir: 110, windKt: 22, gustKt: 16, turbulence: 0.35 }); s.atc.clear.land = true; },
    update(s, st) {
      const a = s.ac; if (!st.active && s.t > 3) { st.active = true; s.radio('Skyhaven 320, wind 110 degrees 22 knots, gusting 38. Runway 09, cleared to land. The aircraft before you went around.', 'atc'); }
      if (!st.active) return; const g = approachGeometry('09', a.x, a.y - a.spec.cgHeight, a.z);
      if (!st.gate && a.ra < 1000 && a.vs < 0) { st.gate = true; st.stable = a.ias < 155 && Math.abs(g.gsDeg) < 0.7 && Math.abs(g.locDeg) < 1.2 && a.vs > -1100; if (!st.stable) { s.banner('NOT STABLE — go around', 'warn', 6); s.crew('One thousand. Not stable.'); } }
      if (a.ra < 60 && a.vs < -100 && a.ctl.throttle < 0.9 && !s.wx.bump) s.wx.bump = { t0: a.t - 3, T: 6, up: 0, down: 11 };   // the gust front at the runway: the second half of the sine, air that goes down
      if (st.toga === undefined && a.ctl.throttle > 0.95 && !a.onGround) { st.toga = a.ra; st.flap = a.ctl.flapIndex; }
      if (st.toga !== undefined) { if (a.vs > 500 && a.pitch > 8) st.pc = true; if (a.ctl.flapIndex < 4 && a.ctl.flapIndex > 0) st.flaps = true; if (st.pc && !a.ctl.gearDown) st.gear = true; }
    },
    tasks: [
      task('Full thrust before 500 feet', (s, st) => st.toga > 500),
      task('Pitch up, positive climb', (s, st) => st.pc),
      task('Flaps one step up', (s, st) => st.flaps),
      task('Gear up', (s, st) => st.gear),
      task('Tell the tower (Enter)', (s) => s.flags.toldGA),
      task('Climb above 1,500 feet', (s, st) => st.toga !== undefined && s.ac.ra > 1500),
    ],
    end: (s, st) => (st.toga !== undefined && s.ac.ra > 1500 && (s.flags.toldGA || s.ac.ra > 2300) ? { ok: true, text: 'Nothing happened. The passengers are a little angry and all of them are alive. That was the whole test.' } : s.flags.landed && stopped(s) ? { ok: false, text: 'You forced it onto the runway and it held. On another day the same landing breaks the gear into the fuel tank: Moscow, 2019, 41 people died.' } : null),
  },
);

// Short words for the instructor card: title (max 3 words) and act (one sentence, max 12 words, target and key; html with <kbd>).
// item.card.wait: before the failure. item.card.active: after it. tasks[i].title and tasks[i].act: the same tasks, one action each.
const CARDS = {
  e1: [['Take off', `Press ${K('B')}, hold ${K('R')}, then pull ${K('S')} at 55 knots.`], ['Engine failure', `Push ${K('W')} now and hold 65 knots.`], [['Keep flying speed', `Push ${K('W')} and hold 65 knots, never below 60.`], ['Land straight ahead', `Use ${K('A')} and ${K('D')}, and turn less than 30°.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Land and stop', `Pull ${K('S')} at 20 feet, then brake with ${K('Space')}.`]]],
  e2: [['Fly level', `Hold 3,500 feet with ${K('S')} and ${K('W')}.`], ['Engine failure', `Hold 68 knots with ${K('W')} and turn to the airport.`], [['Best glide', `Hold 68 knots with ${K('S')} and ${K('W')}.`], ['No stall', `Push ${K('W')} if the speed drops below 60 knots.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Reach the runway', `Press ${K(']')} for flaps only when the runway is sure.`]]],
  e3: [['Start the take-off', `Press ${K('B')}, then hold ${K('R')} for full thrust.`], ['Engine 1 fire', `Hold ${K('F')} to idle and stop on the runway.`], [['Thrust idle', `Hold ${K('F')} to reach idle in 3 seconds.`], ['Reverse thrust', `Keep holding ${K('F')} at idle for full reverse.`], ['Stop', `Hold ${K('Space')} and steer with ${K('Q')} and ${K('E')}.`], ['Fight the fire', `Press ${K('O')}: ENG 1 MASTER off, ENG 1 FIRE, AGENT 1.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`]]],
  e4: [['Take off', `Press ${K('B')}, hold ${K('R')}, and steer with ${K('Q')} and ${K('E')}.`], ['Engine 2 failed', `Hold ${K('Q')} for left rudder and rotate at 138 knots.`], [['Do not stop', `Keep ${K('R')} at full thrust above 132 knots.`], ['Stay on runway', `Hold ${K('Q')} for left rudder, within 20 metres of centre.`], ['Climb', `Press ${K('G')}, then climb at 142 knots to 1,500 feet.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Return and land', `Use ${K(']')} for flaps 3 and land at 140 knots.`]]],
  e5: [['Fly normally', 'The autopilot holds 3,000 feet and 210 knots.'], ['Engine 1 fire', `Press ${K('O')}, then click ENG 1 MASTER to switch it off.`], [['Engine 1 off', `Press ${K('O')}, then click ENG 1 MASTER to switch it off.`], ['Fire button', 'Click ENG 1 FIRE.'], ['Fire agent', 'Click AGENT 1 to put the fire out.'], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Land and stop', `Land on runway 09, then hold ${K('Space')} to stop.`]]],
  e6: [['Climb away', `Hold 210 knots with ${K('S')} and ${K('W')}.`], ['Both engines out', `Hold 200 knots with ${K('W')} and turn to runway 27.`], [['Keep the speed', `Hold 200 knots with ${K('S')} and ${K('W')}.`], ['APU on', `Press ${K('O')}, then click APU to switch it on.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Runway or water', `Runway: press ${K('G')}. Water: gear up, 11° nose up with ${K('S')}.`], ['Your order', `In the water: ${K('9')} evacuate. No danger: ${K('0')} remain seated.`]]],
  e7: [['Fly the approach', `Slow to 160 knots with ${K('F')}, then ${K('G')} and ${K(']')} twice.`], ['Windshear', `When you hear WINDSHEAR hold ${K('R')} and pitch 15° with ${K('S')}.`], [['Full thrust', `Hold ${K('R')} to reach 100% in 4 seconds.`], ['Pitch up', `Hold ${K('S')} to reach 15° nose up.`], ['Keep the setup', `Do not touch ${K('G')}, ${K('[')} or ${K(']')} below 1,200 feet.`], ['Climb away', `Climb above 1,500 feet with ${K('S')} at full thrust.`]]],
  e8: [['Crosswind landing', `Crab right with ${K('D')} and hold 145 knots.`], ['Crosswind landing', `Crab right with ${K('D')} and hold 145 knots.`], [['Soft touchdown', `Flare with ${K('S')} at 30 feet, below 600 fpm.`], ['Touch down early', `Land in the first 900 metres, ${K('F')} to idle.`], ['Stay on runway', `Steer with ${K('Q')} and ${K('E')}, brake with ${K('F')} and ${K('Space')}.`]]],
  e9: [['Fly level', `Hold 3,500 feet with ${K('S')} and ${K('W')}.`], ['Check your airspeed', `Hold 2° pitch and 2,300 RPM, then press ${K('O')}.`], [['Pitot heat on', `Press ${K('O')}, then click PITOT HEAT to switch it on.`], ['No stall', `Hold 2° pitch with ${K('S')} and 2,300 RPM with ${K('R')}.`], ['No overspeed', `Stay below 140 knots: set 2,300 RPM with ${K('F')}.`], ['Wait for airspeed', `Hold steady with ${K('S')} and ${K('W')} for 35 seconds.`]]],
  e10: [['ILS approach', 'Click APPR, then SPD − until it reads 135.'], ['ILS approach', 'Click APPR, then SPD − until it reads 135.'], [['Arm the approach', 'Click APPR on the autopilot bar.'], ['Set for landing', `Press ${K('G')}, then ${K(']')} twice, before 1,000 feet.`], ['Land', `Flare with ${K('S')} at 30 feet, below 600 fpm.`], ['Stop', `Hold ${K('F')} for reverse and ${K('Space')} to brake.`]]],
  e11: [['Fly normally', 'The autopilot holds 35,000 feet.'], ['Cabin pressure lost', `Press ${K('O')}, then click OXYGEN MASKS to switch them on.`], [['Masks on', `Press ${K('O')}, click OXYGEN MASKS within 15 seconds.`], ['Idle and brakes', `Hold ${K('F')} to idle, then press ${K('X')} twice.`], ['Descend fast', `Push ${K('W')} to descend faster than 3,500 feet per minute.`], ['No overspeed', `Stay below 350 knots with ${K('S')}.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Level off', `Level at 10,000 feet with ${K('S')}.`]]],
  e12: [['Fly normally', 'The autopilot holds 3,000 feet and 210 knots.'], ['Hydraulic failure', `Press ${K('G')} early and hold 180 knots.`], [['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Gear down', `Press ${K('G')} and wait for 3 green lights.`], ['No stall', `Hold 180 knots with ${K('R')}, never below 145.`], ['Touch down early', `Aim for the first 900 metres with ${K('S')} and ${K('W')}.`], ['Brake early', `Hold ${K('Space')} and steer with ${K('Q')} and ${K('E')}.`]]],
  e13: [['Lower the gear', `Press ${K('G')} on the approach.`], ['Nose gear stuck', `Press ${K('M')}, then land softly on the main wheels.`], [['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Soft touchdown', `Flare with ${K('S')} at 30 feet, below 400 fpm.`], ['Stop', `Hold ${K('S')} to keep the nose up, then ${K('Space')}.`], ['Engines off', `Press ${K('O')}, set ENG 1 and ENG 2 MASTER to OFF.`], ['Your order', `No fire, no smoke: press ${K('0')} (zero) to remain seated.`]]],
  e14: [['Fly the approach', `Follow the PAPI at 140 knots with ${K('S')} and ${K('W')}.`], ['Go around', `Hold ${K('R')} to full thrust and ${K('S')} to 15°.`], [['Full thrust', `Hold ${K('R')} to reach 100% in 4 seconds.`], ['Pitch up', `Hold ${K('S')} to reach 15° nose up.`], ['Gear up', `Press ${K('G')} when the aircraft climbs.`], ['Climb away', `Climb above 1,500 feet with ${K('S')}.`]]],
  e15: [['Too high', `Hold 65 knots with ${K('S')} and ${K('W')}, reduce with ${K('F')}.`], ['Stable at 400?', `At 400 feet not stable: hold ${K('R')} for full throttle.`], [['Full throttle', `Hold ${K('R')} to 100% before 200 feet.`], ['Climb', `Raise the nose with ${K('S')} and hold 65 knots.`], ['Flaps 20', `Press ${K('[')} once when the aircraft climbs.`], ['No stall', `Push ${K('W')} if the speed drops below 55 knots.`], ['Tell the tower', `Press ${K('Enter')} to report "going around".`], ['Climb away', `Climb above 800 feet at 74 knots with ${K('S')}.`]]],
  e16: [['Look ahead', `Hold 1,800 feet and heading 270 with ${K('S')} and ${K('W')}.`], ['Weather closes', `Turn back now with ${K('A')}: 20° of bank to heading 090.`], [['Turn back', `Hold ${K('A')} to 20° of bank, before the cloud.`], ['Gentle bank', `Keep the bank below 35° with ${K('A')} and ${K('D')}.`], ['Hold altitude', `Hold 1,800 feet with ${K('S')} in the turn.`], ['Heading 090', `Level the wings at heading 090 with ${K('D')}.`], ['Clear air', `Hold heading 090 with ${K('A')} and ${K('D')} until you see.`]]],
  e17: [['Take off', `Press ${K('B')}, hold ${K('R')}, then pull ${K('S')} at 55 knots.`], ['Door is open', `Fly first: hold 74 knots with ${K('S')} and ${K('W')}.`], [['Fly first', `Hold 74 knots with ${K('S')}, never below 58.`], ['Hands off', `Do not touch the door before 1,000 feet.`], ['Climb', `Climb to 1,000 feet at 74 knots with ${K('S')}.`], ['Level and trim', `Reduce with ${K('F')} to 75 knots, trim with ${K('U')} ${K('J')}.`], ['Shut the door', `Press ${K('O')}, Lights, then click CABIN DOOR.`]]],
  e18: [['Fly level', `Hold 2,100 feet with ${K('S')} and ${K('W')}.`], ['Engine failure', `Hold 68 knots with ${K('W')} and choose a field.`], [['Best glide', `Hold 68 knots with ${K('S')} and ${K('W')}.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Make it safe', `${K('O')}, Engine: MIXTURE off, MAGNETOS off, FUEL SHUTOFF on.`], ['Open the door', `Press ${K('O')}, Lights, then click CABIN DOOR.`], ['Into the wind', `Land on heading 090 with ${K('A')} and ${K('D')}.`], ['Slow touchdown', `Flaps ${K(']')}, then pull ${K('S')} to below 60 knots.`], ['Stop', `Hold ${K('Space')}, then ${K('O')}: BATTERY off.`]]],
  e19: [['Fly level', `Hold 3,000 feet with ${K('S')} and ${K('W')}.`], ['Rough engine', `Hold 68 knots and press ${K('O')}: check the fuel.`], [['Best glide', `Hold 68 knots with ${K('S')} and ${K('W')}.`], ['Change the tank', `Press ${K('O')}, Engine: click FUEL SELECTOR to BOTH.`], ['Fuel pump on', `Click FUEL PUMP to switch it on.`], ['Engine restart', `Hold 68 knots with ${K('W')} and wait for the engine.`], ['Smooth power', `Set 2,300 RPM with ${K('R')} and hold 15 seconds.`]]],
  e20: [['Land normally', `Hold 65 knots with ${K('S')}, then idle with ${K('F')}.`], ['Gust: hold it', `Hold ${K('R')} for full throttle and do not push.`], [['Do not push', `Keep the nose up with ${K('S')}, never push ${K('W')}.`], ['Go around', `Hold ${K('R')} to 100% in 5 seconds.`], ['No third touch', `Climb away with ${K('S')} before the third touch.`], ['Climb, flaps 20', `Climb at 65 knots, then press ${K('[')} once.`], ['Tell the tower', `Press ${K('Enter')} to report "going around".`]]],
  e21: [['Fly normally', 'The autopilot holds 6,000 feet and 250 knots.'], ['Sick passenger', `Press ${K('\\')} for PAN PAN, then turn to the airport.`], [['Call PAN PAN', `Press ${K('\\')} to call PAN PAN.`], ['Start the approach', 'Select HDG 120 and ALT 3000, then click APPR.'], ['Prepare the cabin', `Press ${K(';')} for the sign, then ${K('7')}.`], ['Speed limit', `Stay below 350 knots with ${K('F')}.`], ['Land', `Flare with ${K('S')} at 30 feet, below 600 fpm.`], ['Stop', `Hold ${K('F')} for reverse and ${K('Space')} to brake.`]]],
  e22: [['Fly normally', 'The autopilot holds 5,000 feet and 250 knots.'], ['Smoke: land now', `Press ${K('O')}, Flight: click OXYGEN MASKS.`], [['Masks on', `Press ${K('O')}, Flight: OXYGEN MASKS in 20 seconds.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Turn now', 'Select HDG 180, then 120 to the runway.'], ['Land', `Land on runway 09 within 11 minutes.`], ['Stop, engines off', `Hold ${K('Space')}, then ${K('O')}: ENG 1 and 2 MASTER off.`], ['Evacuate', `Press ${K('9')} to evacuate.`]]],
  e23: [['Climb', 'The autopilot climbs to 9,000 feet at 250 knots.'], ['Speeds are wrong', `Press ${K('Z')} and ${K('T')}: autopilot and autothrust off.`], [['Autopilot off', `Press ${K('Z')} and ${K('T')} in 12 seconds.`], ['Pitch and thrust', `Hold 10° pitch with ${K('S')} and 85% thrust.`], ['No stall', `Do not pull above 12° with ${K('S')}.`], ['No overspeed', `Do not follow the speed number: hold 10° pitch.`], ['Level off', `Lower to 3° with ${K('W')}, thrust to 50% with ${K('F')}.`], ['Call PAN PAN', `Press ${K('\\')} to call PAN PAN.`]]],
  e24: [['Take off', `Press ${K('B')}, hold ${K('R')}, then pull ${K('S')} at 138 knots.`], ['Tail strike', `Climb with ${K('S')}, stay below 10,000 feet.`], [['Climb', `Press ${K('G')}, then climb to 1,500 feet with ${K('S')}.`], ['Stay low', `Level at 3,000 feet with ${K('W')}, never above 10,000.`], ['Call PAN PAN', `Press ${K('\\')} to call PAN PAN.`], ['Return and land', `Flare gently with ${K('S')}, below 400 fpm.`], ['Stop', `Hold ${K('F')} for reverse and ${K('Space')} to brake.`]]],
  e25: [['Fly level', 'The autopilot holds 4,000 feet and 250 knots.'], ['TCAS order', `Press ${K('Z')}, then climb at 1,500 fpm with ${K('S')}.`], [['Autopilot off', `Press ${K('Z')} in 5 seconds.`], ['Climb', `Pull ${K('S')} until the vertical speed reads +1,500.`], ['Do not descend', 'TCAS wins over the controller. Hold +1,500 fpm.'], ['Report it', `Press ${K('Enter')} to report "TCAS RA".`], ['Back to 4,000', `Descend gently to 4,000 feet with ${K('W')}.`]]],
  e26: [['Start the take-off', `Press ${K('B')}, then hold ${K('R')} for full thrust.`], ['Stop now', `Hold ${K('F')} to idle, then to full reverse.`], [['Thrust idle', `Hold ${K('F')} to reach idle in 3 seconds.`], ['Full reverse', `Keep holding ${K('F')} for full reverse.`], ['Keep straight', `Steer with ${K('Q')} and ${K('E')}, within 10 metres.`], ['Stop', `Hold ${K('Space')} until the aircraft stops.`], ['Calm the cabin', `Press ${K('B')}, then ${K('0')} (zero): remain seated.`]]],
  e27: [['Fly the circuit', `Hold 1,000 feet and 90 knots with ${K('S')} and ${K('W')}.`], ['Radio is silent', `Press ${K('Enter')} to call the tower.`], [['Call the tower', `Press ${K('Enter')} and wait 5 seconds for an answer.`], ['Try radio 2', `Press ${K('O')}, Lights: click RADIO 2.`], ['Squawk 7600', 'Click XPDR 7600.'], ['Watch the tower', `Turn final at 65 knots and look for the green light.`], ['Land on green', `Flare with ${K('S')} at 20 feet, throttle ${K('F')} to idle.`], ['Stop', `Brake with ${K('Space')} and stop on the runway.`]]],
  e28: [['Fly level', `Hold 3,000 feet with ${K('S')} and ${K('W')}.`], ['Find the fault', `Press ${K('O')} and look at the warnings.`], [['Low volts', `${K('O')}: ALTERNATOR off. Then LANDING and PITOT HEAT off.`], ['Rough engine', `${K('O')}, Engine: click MAGNETO to LEFT until it is smooth.`], ['Gyros fail', `Hold the turn rate at zero with ${K('A')} and ${K('D')}.`], ['Altitude frozen', `${K('O')}, Lights: click ALTERNATE STATIC.`], ['Keep flying', `Stay above 1,500 feet and 60 knots with ${K('S')}.`]]],
  e29: [['Fly normally', 'The autopilot holds 5,000 feet and 250 knots.'], ['Lavatory smoke', `Press ${K('M')} and turn to the airport now.`], [['Masks on', `Press ${K('O')}, Flight: click OXYGEN MASKS.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Turn back now', 'Select HDG 180, then 120 to the runway.'], ['Prepare the cabin', `Press ${K('7')}: prepare for landing.`], ['Land and stop', `Land on runway 09, then hold ${K('Space')}.`], ['Your order', `Smoke: ${K('9')} evacuate. No smoke: ${K('0')} remain seated.`]]],
  e30: [['Fly normally', 'The autopilot holds 12,000 feet and 290 knots.'], ['Rough air ahead', `Press ${K(';')} for the sign, then ${K('7')}.`], [['Sign on', `Press ${K(';')} for the seat-belt sign.`], ['Seat the crew', `Press ${K('7')}: cabin crew, be seated.`], ['Slow down', 'Click SPD − until it reads 250.'], ['Do not chase', 'Leave the autopilot on and hold the attitude.'], ['Ask the cabin', `Press ${K('7')} and ask who is hurt.`]]],
  e31: [['Stop', `Hold ${K('Space')} and ${K('F')} until it stops.`], ['No brakes', `Hold ${K('Space')} and ${K('F')} until it stops.`], [['Brake and reverse', `Hold ${K('Space')} and ${K('F')} until it stops.`], ['Keep straight', `Steer with ${K('Q')} and ${K('E')}, within 20 metres.`], ['Engines off', `Press ${K('B')}, then ${K('O')}: ENG 1 and 2 MASTER off.`], ['Look, then order', `Danger: ${K('9')} evacuate. No danger: ${K('0')} remain seated.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`]]],
  e32: [['Lower the gear', `Press ${K('G')} on the approach.`], ['Gear is stuck', `Press ${K('G')} twice, then ${K('O')}: GRAVITY GEAR.`], [['Try again', `Press ${K('G')} up, then ${K('G')} down.`], ['Gravity gear', `Press ${K('O')}, Flight: click GRAVITY GEAR.`], ['Call Mayday', `Press ${K('M')} to call MAYDAY.`], ['Prepare the cabin', `Press ${K('7')}: prepare for landing.`], ['Brace', `Press ${K('8')} below 1,000 feet.`], ['Soft and level', `Flare with ${K('S')}, below 300 fpm, bank 0°.`], ['Engines off', `Press ${K('O')}, Engines: ENG 1 and 2 MASTER off.`], ['Evacuate', `Press ${K('9')} to evacuate.`]]],
  e33: [['Watch the approach', 'The first officer flies at 3,000 feet and 190 knots.'], ['Take control', `Press ${K('Z')} now, then level with ${K('S')}.`], [['I have control', `Press ${K('Z')} to get priority in 8 seconds.`], ['Autopilot on', `Press ${K('Z')} again, then ${K('T')} for autothrust.`], ['Get help', `Press ${K('7')}: cabin crew to the cockpit.`], ['Call Mayday', `Press ${K('M')} for MAYDAY.`], ['Land with ILS', `Click APPR, then ${K('G')} and ${K(']')}, 135 knots.`]]],
  e34: [['Fly the approach', `Slow to 140 knots with ${K('F')}, follow the PAPI.`], ['Not stable', `Go around: hold ${K('R')} and pitch 15° with ${K('S')}.`], [['Full thrust', `Hold ${K('R')} to 100% before 500 feet.`], ['Pitch up', `Hold ${K('S')} to reach 15° nose up.`], ['Flaps one step', `Press ${K('[')} once.`], ['Gear up', `Press ${K('G')} when the aircraft climbs.`], ['Tell the tower', `Press ${K('Enter')} to report "going around".`], ['Climb away', `Climb above 1,500 feet with ${K('S')}.`]]],
};
for (const e of EMERGENCIES) {
  const [wait, active, tasks] = CARDS[e.id].map((c, i) => (i < 2 ? { title: c[0], act: c[1] } : c));
  e.card = { wait, active };
  e.tasks.forEach((t, i) => { [t.title, t.act] = tasks[i]; });
}

// ---------------------------------------------------------------------------- random failures in free flight
// A real failure gives a sign first: oil pressure that falls, a rough engine, a report from another aircraft. s.later = [[time, action]] runs in main.js.
const FREE_FAILS = {
  c172: [
    (s) => { s.ac.fail.oil = 0; },                                    // oil pressure falls for a minute, then the engine stops
    (s) => { s.ac.fail.pitotBlocked = true; },
    (s) => { s.ac.fail.alternator = true; s.banner('LOW VOLTS', 'caution'); },
    (s) => { s.ac.fail.flapsJam = true; },
    (s) => { s.ac.fail.magneto = Math.random() < 0.5 ? 'L' : 'R'; },
    (s) => { s.ac.fail.static = true; },
    (s) => { s.ac.fail.gyro = true; },
    (s) => { s.ac.fail.door = true; s.event('crashSmall'); s.banner('DOOR OPEN', 'caution'); },
    (s) => { s.ac.fail.radio = Math.random() < 0.7 ? 'com1' : 'all'; },
  ],
  a320: [
    (s) => { s.ac.fail.oil = 0; },
    (s) => { s.ac.engines[1].fire = true; s.banner('ENG 2 FIRE', 'warn'); },
    (s) => { s.ac.fail.hydraulics = true; s.banner('HYD G+Y SYS LO PR', 'warn'); },
    (s) => { s.ac.fail.flapsJam = true; },
    (s) => { s.ac.fail.pitotBlocked = true; s.ac.fail.fbw = 'alternate'; },
    (s) => { s.ac.fail.radio = 'com1'; },
    (s) => { s.cabin.startSmoke('lav-rear'); },
    (s) => {
      s.cabin.rough = true; s.radio('All stations, severe turbulence reported ahead of your position, same level.', 'atc');
      s.later.push([s.t + 80, () => { s.wx.turbulence = Math.max(s.wx.turbulence, 0.5); s.wx.bump = { t0: s.ac.t + 1, T: 2.6, up: 15, down: 22 }; s.cabin.jolt = { t: s.t, asked: false }; }], [s.t + 130, () => { s.wx.turbulence = 0.1; s.cabin.rough = false; }]);
    },
    (s) => { const a = s.ac, h = a.track * Math.PI / 180, d = (a.gs + 118) * 52, sx = Math.sin(h), sz = -Math.cos(h); if (a.ra > 1800) s.addTraffic({ type: 'a320', air: true, x: a.x + sx * d, z: a.z + sz * d + 90, y: a.y + 40, vs: 0, vx: -sx * 118, vz: -sz * 118, hdg: (a.track + 180) % 360, name: 'TRAFFIC' }); else a.fail.flapsJam = true; },
  ],
};
/** One failure for a free flight. n: which one (tests). */
export function freeFailure(s, n) { const L = FREE_FAILS[s.ac.type]; L[n ?? Math.floor(Math.random() * L.length)](s); }
export const FREE_FAIL_COUNT = { c172: FREE_FAILS.c172.length, a320: FREE_FAILS.a320.length };

// ---------------------------------------------------------------------------- exams (checkrides)
export const EXAMS = [
  {
    id: 'x1', aircraft: 'c172', title: 'Private pilot checkride (Cessna 172)', minutes: 20, wx: 'breezy',
    licence: 'PPL',
    lead: 'Start cold, fly one circuit at 1,000 feet, land, park and shut down.',
    brief: 'A complete flight, alone, from a cold aircraft to shut-down: start, taxi, take-off, one circuit at 1000 feet, landing, taxi back, shut-down. No hints. The examiner watches everything.',
    rules: ['Use every checklist (key C). Ask for every clearance (Enter).', 'Circuit height 1000 feet, plus or minus 150. Bank 30 degrees maximum.', 'Approach at 65 knots, plus 10 / minus 5. Land in the touchdown zone, on the centreline.', 'Pass mark: 75 points. Any dangerous error fails the test.'],
    card: { title: 'Fly alone', act: `Press ${K('C')} for checklists and ${K('Enter')} for every clearance.` },
    setup(s) { START.cold(s); },
  },
  {
    id: 'x2', aircraft: 'a320', title: 'A320 type rating checkride', minutes: 30, wx: 'overcast',
    licence: 'A320',
    lead: 'Fly a 3,000-foot circuit in cloud. Return by ILS, land, park and shut down.',
    brief: 'A complete airline flight in cloud: start, taxi, take-off, circuit at 3000 feet, ILS approach through the cloud, landing, taxi to the stand, shut-down. No hints. You may use the autopilot, like a real crew.',
    rules: ['Use every checklist (key C). Ask for every clearance (Enter).', 'Flap and gear speed limits are checked. Speed below 250 knots.', 'Stable at 1000 feet on the ILS: gear down, flaps full, 130 to 150 knots.', 'Pass mark: 75 points. Any dangerous error fails the test.'],
    card: { title: 'Fly alone', act: `Press ${K('C')} for checklists and ${K('Enter')} for every clearance.` },
    setup(s) { START.cold(s); },
  },
];

/** The exam ends when the aircraft is parked and shut down after a landing. */
export function examFinished(s) {
  const ac = s.ac;
  return s.flags.landed && stopped(s) && !ac.anyEngine && ac.ctl.parkBrake && !onRunway(ac.x, ac.z) && !insideRunwayArea(ac.x, ac.z);
}

export const byId = (id) => LESSONS.find((x) => x.id === id) || EMERGENCIES.find((x) => x.id === id) || EXAMS.find((x) => x.id === id);
export const aircraftName = (id) => AIRCRAFT[id].name;
