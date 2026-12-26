// Fuel plan and time table. Every burn number was measured in the simulator with the pilot of route-flight.js (test/route.mjs compares them again).
// The parts are the real ones (EU / UK rule CAT.OP.MPA.181, checked in 2026): taxi + trip + contingency + alternate + final reserve. Contingency 5 % of the trip; we use at least 5 minutes of holding (the other real option).
// Final reserve, holding at 1,500 ft: jet 30 minutes; private Cessna in visual flight 30 minutes by day, 45 at night (NCO.OP.125).
import { ROUTES } from './flightplan-data.js';

/** kg. trip: from take-off to touchdown. block: minutes from the start of the engines to the stand. hold: kg/s at 1,500 ft above the field (A320 205 kt clean, C172 90 kt). */
export const MEASURED = {
  'VSKH-VSVH': { trip: 1112, block: 29 }, 'VSVH-VSKH': { trip: 1318, block: 33 }, 'VSKH-VSMY': { trip: 10.7, block: 30 }, 'VSMY-VSKH': { trip: 9.9, block: 29 },
};
export const BURN = {
  a320: { taxi: 144, hold: 0.565, reserveMin: 30, reserveNightMin: 30, near: 17.7, nearNm: 13, mid: 3.8, midNm: 42, cruise: 10.2, climb: 380 },   // near / mid / cruise: kg for each nm to go: approach, descent at idle, cruise
  c172: { taxi: 0.6, hold: 0.0063, reserveMin: 30, reserveNightMin: 45, near: 0.25, nearNm: 8, mid: 0.18, midNm: 14, cruise: 0.29, climb: 1.1 },
};

/** o: { night, extra (kg, the captain decides) }. All in kg. */
export function fuelPlan(routeId, o = {}) {
  const R = ROUTES[routeId], B = BURN[R.type], trip = MEASURED[routeId].trip, back = MEASURED[`${R.to}-${R.alternate}`].trip;
  const contingency = Math.max(0.05 * trip, 300 * B.hold), reserve = (o.night ? B.reserveNightMin : B.reserveMin) * 60 * B.hold;
  const legal = B.taxi + trip + contingency + back + reserve;
  return { taxi: B.taxi, trip, contingency, alternate: back, reserve, legal, extra: o.extra || 0, total: legal + (o.extra || 0) };
}
/** kg from here to touchdown. below: how far the aircraft is below its cruise level, 0..1, when the climb is not finished. */
export function burnToGo(type, nm, below = 0) {
  const B = BURN[type], a = Math.min(nm, B.nearNm), b = Math.min(Math.max(0, nm - B.nearNm), B.midNm - B.nearNm), c = Math.max(0, nm - B.midNm);
  return a * B.near + b * B.mid + c * B.cruise + below * B.climb;
}
/**
 * What the fuel says now. land: kg left after the landing at the destination.
 * ok | noAlternate (land here, or divert now: later it is not possible) | minimum (call "MINIMUM FUEL") | mayday (call "MAYDAY FUEL", ICAO Annex 6) | empty
 */
export function fuelState(type, fuelKg, nmToGo, plan, below = 0) {
  const land = fuelKg - burnToGo(type, nmToGo, below), r = plan.reserve;
  return { land, state: land <= 0 ? 'empty' : land < r ? 'mayday' : land < r * 1.15 ? 'minimum' : land < r + plan.alternate ? 'noAlternate' : 'ok' };
}
/** Time table: gate to gate time of the pilot, rounded up to 5 minutes, and 5 minutes of margin. */
export const scheduledBlock = (routeId) => Math.ceil(MEASURED[routeId].block / 5) * 5 + 5;
/** The usual airline measure (not a law): on time = not more than 15 minutes late at the stand. */
export const punctual = (routeId, blockMin) => ({ late: Math.max(0, Math.round(blockMin - scheduledBlock(routeId))), onTime: blockMin <= scheduledBlock(routeId) + 15 });
