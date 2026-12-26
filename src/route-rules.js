// What a mistake on a route costs. Same item format as Monitor.add(key, points, text, { critical, cooldown }), so the report of outcome.js gets it without a new path.
// Limits marked "game" are our own values. The others are real rules, checked in 2026 (UK / EU text): CAT I = 200 ft and 550 m; visual flight in a control zone 1,500 ft and 5 km (SERA.5005);
// approach ban at 1,000 ft (CAT.OP.MPA.305); landing below final reserve = MAYDAY FUEL (ICAO Annex 6). NOT checked: 300 ft for a level bust, 5 nm for RNAV 5: the game shows them as its own limits.
import { FT } from './aircraft-data.js';
import { SITES } from './airports.js';
import { frame } from './terrain.js';
import { fuelPlan, fuelState, punctual, scheduledBlock } from './fuelplan.js';
import { AIRPORT } from './airport.js';
import { routeMarks } from './career.js';
import { TRANSITION_FT } from './nav.js';

/** Lowest weather for the landing. ILS category 1: 550 m and 200 ft. Visual flight: 5 km and a 1,500 ft cloud base (EU rule for a control zone). wx: RouteWeather.report(id) { visibility, cloudBaseFt, cloudCover }. */
export function minima(route, wx) {
  const S = SITES[route.to], base = wx.cloudCover > 0.55 ? wx.cloudBaseFt - S.frame.msl / FT : 9999, vfr = route.vfr;
  const why = vfr ? (wx.visibility < 5000 ? 'visibility below 5 km' : base < 1500 ? 'cloud base below 1,500 feet' : '') : wx.visibility < 550 ? 'visibility below 550 m' : base < 200 ? 'cloud base below 200 feet' : '';
  return { ok: !why, why };
}

export class RouteRules {
  /** s = the session: { ac, wx, flight, atc, mon, mayday, t, dt, radio, toast, banner }. */
  constructor(s, { night = false } = {}) { this.s = s; this.plan = fuelPlan(s.flight.id, { night }); this.tm = {}; this.comfort = 100; this.bad = {}; this.fuel = 'ok'; this.blockStart = this.blockEnd = null;   // session time
    this.vPrev = null; this.fuel0 = s.ac.fuelKg; }
  sus(key, on, secs) { this.tm[key] = on ? (this.tm[key] || 0) + this.s.dt : 0; return this.tm[key] >= secs; }
  hurt(key, n) { this.comfort = Math.max(0, this.comfort - n); this.bad[key] = (this.bad[key] || 0) + n; }

  update() {
    const s = this.s, ac = s.ac, F = s.flight, R = F.route, jet = R.type === 'a320', mon = s.mon, urgent = s.mayday;
    if (ac.crashed) return;
    if (this.blockStart === null && ac.anyEngine) this.blockStart = s.t;
    // ---- comfort (game): a passenger notices more than 0.2 g up or down, 0.3 g of braking, 30 degrees of bank
    const v = ac.gs, along = this.vPrev === null ? 0 : (v - this.vPrev) / s.dt; this.vPrev = v;
    this.ax = (this.ax || 0) + (along - (this.ax || 0)) * Math.min(1, s.dt / 0.5);   // half a second of smoothing
    if (Math.abs(ac.nz - 1) > 0.2 && ac.airTime > 5) this.hurt('g', Math.min(4, (Math.abs(ac.nz - 1) - 0.2) * 20) * s.dt);
    if (Math.abs(ac.roll) > 30) this.hurt('bank', 2 * s.dt);
    if (this.ax < -0.3 * 9.81) this.hurt('brake', (-this.ax / 9.81 - 0.3) * 15 * s.dt);
    if (ac.onGround) return;

    const d = F.data(ac), alt = ac.altFt, below = Math.max(0, Math.min(1, (R.cruiseFt - alt) / R.cruiseFt)) * (d.todNm > 0 ? 1 : 0);
    // ---- fuel
    const f = this.f = fuelState(R.type, ac.fuelKg, d.toGoNm, this.plan, below);
    if (f.state !== this.fuel) {
      this.fuel = f.state;
      if (f.state === 'noAlternate') s.toast?.(`Fuel: you can land at ${SITES[F.dest].short} or divert now. Not both.`, 'warn');
      if (f.state === 'minimum') s.banner?.('MINIMUM FUEL — tell ATC', 'caution', 6);
      if (f.state === 'mayday') s.banner?.('FUEL BELOW FINAL RESERVE — call MAYDAY', 'warn', 8);
    }
    if (this.sus('fuel', f.state === 'mayday' && !urgent, 60)) mon.add('fuelMayday', 12, 'You will land with less than the final reserve. You did not call MAYDAY FUEL.', { cooldown: 900 });
    // ---- cleared altitude: 300 ft is a level bust (instrument flight)
    const ft = s.atc?.clearedFt ?? null;
    if (ft !== this.ft) { this.ft = ft; this.side = Math.sign(alt - ft); this.on = false; }
    if (jet && ft !== null) {
      const e = alt + (alt > TRANSITION_FT ? (1013 - (s.wx.qnh ?? 1013)) * 27.3 : 0) - ft;   // what a correct altimeter shows: standard pressure above the transition altitude
      if (Math.abs(e) < 200) this.on = true;
      if (this.sus('bust', Math.abs(e) > 300 && (this.on || Math.sign(e) !== this.side) && !urgent, 5)) mon.add('levelBust', Math.abs(e) > 1000 ? 20 : 10, `Cleared altitude ${ft} feet. You were ${Math.round(Math.abs(e))} feet ${e > 0 ? 'above' : 'below'} it.`, { cooldown: 120 });
    }
    // ---- lowest safe altitude of the leg (the climb out of the airport and the ILS have their own path)
    const msa = F.plan.next.msa, climbing = d.todNm > 0 && ac.vs > 300;
    if (jet && this.sus('msa', msa && alt < msa - 200 && !climbing && F.plan.i > 1 && !F.plan.last && !urgent, 5)) mon.add('msa', 15, `Below the safe altitude of ${msa} feet.`, { cooldown: 120 });
    // ---- route: 2 nm = ATC calls, 5 nm = airspace violation (RNAV 5 route); the Cessna has only itself: 3 nm = lost
    const off = Math.abs(d.xtkNm), lim = jet ? 2 : 3;
    if (this.sus('off', off > lim && !urgent && !F.diverted, 15)) { this.tm.off = -120; s.radio?.(jet ? `${R.flightNo}, you are off your route. Report heading.` : `You are ${off.toFixed(0)} miles ${d.xtk > 0 ? 'right' : 'left'} of your track. Find a landmark.`, jet ? 'atc' : 'crew'); }
    if (this.sus('off5', off > 5 && !urgent && !F.diverted, 20)) mon.add('offRoute', 10, `You were ${off.toFixed(0)} miles from your route.`, { cooldown: 600 });
    // ---- descent plan (game values): more than 1,500 ft above the path at 15 nm cannot become stable
    if (jet && d.todNm < 0 && d.toGoNm < 15 && this.sus('high', d.devFt > 1500, 5)) mon.add('tooHigh', 4, `You are ${Math.round(d.devFt / 100) * 100} feet above the descent path. Go around or make a longer approach.`, { cooldown: 600 });
    // ---- approach ban (CAT.OP.MPA.305): weather below the minimum at 1,000 ft above the field = go around. Worse weather after that: you may go on to 200 ft, and there you must see the runway.
    const low = frame.id === F.dest && d.toGoNm < 4 && ac.vs < -200 && !urgent, m = minima(R, s.wx.report(F.dest));
    if (low && ac.ra < 1000 && !this.gate) this.gate = m.ok ? 'ok' : 'bad'; if (ac.ra > 1200) this.gate = null;
    if (low && !m.ok && (R.vfr ? ac.ra < 950 : this.gate === 'bad' && ac.ra < 950 || ac.ra < 170)) mon.add('ban', 25, this.gate === 'ok' && !R.vfr ? `You went below 200 feet and could not see the runway: ${m.why}.` : `You continued the approach with the weather below the minimum: ${m.why}.`, { critical: true, cooldown: 900 });
  }

  /** The touchdown event of physics.js, before Monitor.onEvent. */
  touchdown(e) {
    const s = this.s, F = s.flight, mon = s.mon, ac = s.ac, here = SITES[frame.id];
    if (this.down) return; this.down = true; this.landFuel = ac.fuelKg;
    if (frame.id !== F.dest && !s.mayday) mon.add('wrongAirport', 40, `You landed at ${here.short}. Your flight goes to ${SITES[F.dest].short}.`, { critical: true, cooldown: 9999 });
    if (Math.cos((ac.hdg - 90) * Math.PI / 180) < 0 && !s.mayday) mon.add('wrongRunway', 30, 'You landed in the wrong direction. The traffic comes towards you.', { critical: true, cooldown: 9999 });
    if (ac.fuelKg < this.plan.reserve) mon.add('reserve', s.mayday ? 6 : 15, `You landed with ${ac.fuelKg.toFixed(0)} kg. The final reserve is ${Math.round(this.plan.reserve)} kg.`, { cooldown: 9999 });
    this.hurt('landing', Math.max(0, e.fpm / ac.spec.limits.hardVS - 0.45) * 30);
  }

  /** At the end of the flight, once: before activate('VSKH'). The shape is in the header of route-flight.js. accident: the class of the outcome report says so (a crash is always one). */
  close(accident = false) {
    const s = this.s, F = s.flight, L = s.mon.landing, ac = s.ac; accident ||= !!ac.crashed;
    const block = this.blockStart === null ? 0 : ((this.blockEnd ?? s.t) - this.blockStart) / 60, p = punctual(F.id, block);
    if (F.diverted) p.onTime = false;
    const comfort = Math.round(this.comfort), exam = s.mon.result().score, arrived = !!L && ac.onGround && !ac.anyEngine && frame.id === F.dest && !accident;
    if (!arrived) p.onTime = false;
    return { routeId: F.id, flightNo: F.route.flightNo, from: F.id.slice(0, 4), to: F.dest, scheduledMin: scheduledBlock(F.id), goArounds: F.goArounds, failure: F.failure || null, touchdown: L, exam, fuelStart: this.fuel0, fuelUsed: this.fuel0 - ac.fuelKg,
      ...routeMarks({ exam, L, spec: ac.spec, length: AIRPORT.runway.length, comfort, onTime: p.onTime, accident }),
      arrived, diverted: !!F.diverted, blockMin: block, ...p, comfort, comfortWhy: Object.entries(this.bad).sort((a, b) => b[1] - a[1])[0]?.[0] || '', fuelLeft: this.landFuel ?? s.ac.fuelKg, reserve: this.plan.reserve };
  }
}
