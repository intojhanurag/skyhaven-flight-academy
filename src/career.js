// The working life of a pilot: landing grade, airline rank, flight of the day. Pure functions on the saved data (ui.js store + data.safety of outcome.js).
// New in the save: data.career = { flights, gradeSum, landings, onTime, diverts, routes: { [routeId]: n }, daily: { [date]: { score, grade, completed } }, history: [the last 50 routeRecord()] }.
// Every value here is a rule of the game, scaled down from real life (a real captain has 3,000 to 5,000 hours).
import { ROUTES } from './flightplan-data.js';
import { SITES } from './airports.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const LETTER = [[95, 'A+'], [85, 'A'], [70, 'B'], [55, 'C'], [40, 'D'], [0, 'E']];

/** L: mon.landing { fpm, dev, fromThr, kt, roll, onRw } + bounces. spec: aircraft-data entry. length: runway length, m. */
export function landingGrade(L, spec, length = 3000) {
  const zone = Math.min(900, length / 3), why = [];
  const take = (n, text) => { n = Math.round(n); if (n > 0) why.push({ pts: n, text }); return n; };
  if (!L.onRw) return { score: 0, letter: 'E', why: [{ pts: 100, text: 'Not on the runway' }] };
  let s = 100;
  s -= take(clamp((L.fpm / spec.limits.hardVS - 0.35) / 0.65, 0, 1) * 60, `${Math.round(L.fpm)} feet per minute`);
  s -= take(clamp((Math.abs(L.dev) - 2) * 3, 0, 25), `${Math.abs(L.dev).toFixed(0)} m from the centreline`);
  s -= take(L.fromThr < 60 ? 25 : clamp((L.fromThr - zone) / 15, 0, 25), L.fromThr < 60 ? 'Too close to the threshold' : 'Long landing');
  s -= take(clamp((L.kt - (L.vref ?? spec.speeds.vapp) - 5) * 1.5, 0, 20), `${Math.round(L.kt)} knots: too fast`);
  s -= take(clamp((Math.abs(L.roll) - 3) * 3, 0, 15), 'Wings not level');
  s -= take(Math.min(2, L.bounces || 0) * 15, 'Bounced');
  s = Math.max(0, s);
  return { score: s, letter: LETTER.find((x) => s >= x[0])[1], why };
}

/** Airline ranks. hours: A320 hours. pax: passengers brought home. mean: mean landing grade. exam: x2 is the A320 checkride. */
export const RANKS = [
  { name: 'Cadet', hours: 0, pax: 0, mean: 0 },
  { name: 'Second Officer', hours: 1, pax: 200, mean: 50 },
  { name: 'First Officer', hours: 4, pax: 1000, mean: 60 },
  { name: 'Senior First Officer', hours: 10, pax: 2500, mean: 68 },
  { name: 'Captain', hours: 25, pax: 6000, mean: 75, exam: 'x2' },
  { name: 'Senior Captain', hours: 50, pax: 12000, mean: 80, exam: 'x2' },
  { name: 'Training Captain', hours: 100, pax: 25000, mean: 85, exam: 'x2' },
];
/** The career in one sure shape, whatever the browser had saved. */
export function careerOf(data) {
  const o = data?.career && typeof data.career === 'object' ? data.career : {}, num = (v) => (Number.isFinite(v) && v > 0 ? v : 0), map = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  return { ...o, ...Object.fromEntries(['flights', 'gradeSum', 'landings', 'onTime', 'diverts'].map((k) => [k, num(o[k])])), routes: map(o.routes), daily: map(o.daily), history: (Array.isArray(o.history) ? o.history : []).filter((x) => ROUTES[x?.routeId]) };
}
const passed = (data, id) => !!data.exams?.[id]?.pass;   // the shape of the ui.js store

/** { i, name, next, missing: ['...'], grounded }. A suspended licence does not take the rank away: it stops the airline flights until the checkride is passed. */
export function careerRank(data) {
  const c = careerOf(data), h = data.hours?.a320 || 0, pax = data.safety?.passengersSafe || 0, mean = c.landings ? c.gradeSum / c.landings : 0;
  const lacks = (r) => [h < r.hours && `${(r.hours - h).toFixed(1)} hours`, pax < r.pax && `${r.pax - pax} passengers`, mean < r.mean && `mean landing grade ${r.mean} (now ${Math.round(mean)})`, r.exam && !passed(data, r.exam) && 'the A320 checkride'].filter(Boolean);
  let i = 0; while (i + 1 < RANKS.length && !lacks(RANKS[i + 1]).length) i++;
  const next = RANKS[i + 1];
  return { i, name: RANKS[i].name, next: next?.name || null, missing: next ? lacks(next) : [], mean, grounded: data.safety?.licence?.a320?.state === 'suspended' };
}

/** Adds one route flight. r: { routeId, landing (landingGrade result) | null, onTime, diverted }. Hours and safe passengers are counted by the code that exists. */
export function bookRoute(data, r) {
  const c = data.career = careerOf(data);
  c.flights++; c.routes = { ...c.routes, [r.routeId]: (c.routes[r.routeId] || 0) + 1 };
  if (r.landing) { c.landings++; c.gradeSum += r.landing.score; }
  if (r.onTime) c.onTime++;
  if (r.diverted) c.diverts++;
  return data;
}
/** Score of a route flight, 0..100: the examiner 60 %, landing 25 %, passenger comfort 10 %, on time 5 %. An accident is always 0. */
export const flightScore = ({ exam, landing, comfort, onTime, accident }) => (accident ? 0 : Math.round(exam * 0.6 + (landing?.score || 0) * 0.25 + comfort * 0.1 + (onTime ? 5 : 0)));

// ---------------------------------------------------------------------------- the result of one route flight
/**
 * The marks of a route flight: { landing: { score, letter, why } | null, score 0..100 }. The ONE place where they are worked out: RouteRules.close() calls it and routeRecord() only copies the result.
 * f: { exam (Monitor score), L: mon.landing | null, spec, length (runway, m), comfort, onTime, accident }
 */
export function routeMarks({ exam, L, spec, length, comfort, onTime, accident = false }) {
  const landing = L && !accident ? landingGrade(L, spec, length) : null;
  return { landing, score: flightScore({ exam, landing, comfort, onTime, accident }) };
}
/**
 * Everything the result page shows, ready to save. null = the flight did not end at the stand and there was no accident: no result.
 * f: { end (RouteRules.close()), daily: the UTC date of the attempt | null, training: true after "I have control" in Watch, reason: why it diverted ('visibility below 550 m'), report: the outcome report }
 */
export function routeRecord({ end, daily = null, training = false, reason = '', report }) {
  if (report?.class !== 'accident' && !end.arrived) return null;
  const { routeId, exam, landing: g, touchdown: L } = end, R = ROUTES[routeId], to = end.diverted ? R.alternate : R.to, one = (v) => +v.toFixed(2);
  return {
    date: new Date().toISOString().slice(0, 16) + 'Z', routeId, to, daily, training, class: report?.class || 'normal', inspect: report?.class === 'incident' && report.facts?.kind === 'hard-landing',
    touch: L && { fpm: one(L.fpm), fromThr: one(L.fromThr), dev: one(L.dev), kt: one(L.kt), roll: one(L.roll), onRw: !!L.onRw, ...(L.bounces !== undefined && { bounces: L.bounces }) },
    grade: g?.score ?? null, letter: g?.letter ?? null, why: g?.why ?? [], score: end.score,
    exam, comfort: end.comfort, comfortWhy: end.comfortWhy, fuel: one(end.fuelLeft), blockMin: one(end.blockMin), late: end.late, onTime: end.onTime, diverted: end.diverted, reason,
  };
}
/** Runway length and width at an airport. The home airport has no def of its own. */
export const runwayOf = (icao) => SITES[icao].def?.runway || { length: 3000, width: 45 };
const KEEP = 50;
/** Books one result once: counters, history, and the end of the daily attempt. A training flight counts nothing. */
export function bookResult(data, rec) {
  if (rec.training) return data;
  bookRoute(data, { routeId: rec.routeId, landing: rec.grade === null ? null : { score: rec.grade }, onTime: rec.onTime && rec.class !== 'accident', diverted: rec.diverted });
  data.career.history = [rec, ...data.career.history].slice(0, KEEP);
  return rec.daily ? endDaily(data, rec.daily, rec.score, rec.letter || '-') : data;
}
/** The best graded touchdowns: the grade, then the smallest distance from the centreline, then the newest (the history starts with the newest). */
export const bestLandings = (data, n = 3) => careerOf(data).history.filter((r) => r.grade !== null && r.touch).sort((a, b) => b.grade - a.grade || Math.abs(a.touch.dev) - Math.abs(b.touch.dev)).slice(0, n);

// ---------------------------------------------------------------------------- flight of the day
/** An ordinary day on a route, in the same shape as dailyFlight(): off blocks at 14:00, light wind, no failure. */
export function standardFlight(routeId) {
  const R = ROUTES[routeId], w = (windDir, windKt) => ({ windDir, windKt, gustKt: 0, turbulence: 0, visibility: 30000, cloudCover: 0.2, cloudBaseFt: 4600, cloudTopFt: 6500, rain: 0, tempC: 15, qnh: 1013 });
  return { date: null, routeId, type: R.type, hour: 14, dep: w(R.from === 'VSKH' ? 90 : 60, 6), arr: w(80, 10), fail: null };
}
function rng(text) {   // FNV-1a hash of the date, then mulberry32
  let h = 2166136261; for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h = (h + 0x6D2B79F5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const dayKey = (d) => (typeof d === 'string' ? d : d.toISOString().slice(0, 10));   // UTC: the same flight for everybody
/** Failures that exist in physics.js (ac.fail) and that a crew can fly home with. at: share of the route. */
const FAILS = { a320: ['pitotBlocked', 'hydraulics', 'flapsJam'], c172: ['alternator', 'pitotBlocked', 'flapsJam'] };

/** The same date gives the same flight. { date, routeId, type, hour, dep, arr (RouteWeather), fail: { kind, at } | null, text } */
export function dailyFlight(date) {
  const key = dayKey(date), r = rng('skyhaven-' + key), pick = (a) => a[Math.floor(r() * a.length)];
  const ids = Object.keys(ROUTES), jets = ids.filter((i) => ROUTES[i].type === 'a320'), props = ids.filter((i) => ROUTES[i].type === 'c172');
  const routeId = pick(r() < 0.6 ? jets : props), R = ROUTES[routeId], jet = R.type === 'a320';
  const weather = (rwyHdg, arrival) => {
    const kt = Math.round(3 + r() * (jet ? 19 : 11)), side = (r() - 0.5) * 150, low = jet && arrival && r() < 0.35;   // up to 75 degrees from the runway: never a tailwind landing
    return { windDir: Math.round((((rwyHdg + side) % 360) + 360) % 360 / 10) * 10 || 360, windKt: kt, gustKt: kt > 12 ? Math.round(r() * (jet ? 7 : 3)) : 0, turbulence: +(r() * (jet ? 0.22 : 0.2)).toFixed(2),
      visibility: low ? 1500 + Math.round(r() * 30) * 100 : jet ? 10000 + Math.round(r() * 30) * 1000 : 12000 + Math.round(r() * 28) * 1000, cloudCover: low ? 1 : +(0.1 + r() * 0.5).toFixed(2),
      cloudBaseFt: low ? 1700 : 5200, cloudTopFt: low ? 4500 : 7500, rain: low ? +(r() * 0.6).toFixed(2) : 0, tempC: Math.round(6 + r() * 16), qnh: Math.round(996 + r() * 34) };
  };
  const hdg = { VSKH: 90, VSVH: 52, VSMY: 118 };
  const dep = weather(hdg[R.from], false), arr = weather(hdg[R.to], true), hour = jet ? pick([6.5, 9, 13.5, 17, 18.6, 21.5]) : pick([8.5, 10, 13.5, 16]);   // the Cessna flies by day
  arr.qnh = clamp(arr.qnh, dep.qnh - 4, dep.qnh + 4);   // two airports 30 to 65 nm apart: the pressure differs by a few hPa, not by 30
  const fail = r() < 0.25 ? { kind: pick(FAILS[R.type]), at: +(0.35 + r() * 0.4).toFixed(2) } : null;
  return { date: key, routeId, type: R.type, hour, dep, arr, fail };
}
/** One attempt for each date, for the date of today only. It counts when the flight begins, not when it ends: write { score: 0 } at the start. */
export const canFlyDaily = (data, today) => !data.career?.daily?.[dayKey(today)];
export function startDaily(data, today) { const c = data.career = careerOf(data); c.daily = { ...c.daily, [dayKey(today)]: { score: 0, grade: '-', completed: false } }; return data; }
/** 'open' | 'flown' | 'closed' (started, but no result). A save from before the flag: a score means that it was flown. */
export function dailyState(data, today) { const d = careerOf(data).daily[dayKey(today)]; return !d ? 'open' : d.completed ?? d.score > 0 ? 'flown' : 'closed'; }
/** The end of the attempt. */
export function endDaily(data, date, score, grade) { data.career.daily[date] = { score, grade, completed: true }; return data; }
