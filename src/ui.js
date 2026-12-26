// Menu front end: shell, home, first-flight intro, every menu page, briefing, pause and debrief.
// Also the pilot logbook (saved in the browser). Look and layout follow .work/design/spec.md.
import { LESSONS, EMERGENCIES, EXAMS, WEATHER, TIMES, aircraftName, byId } from './scenarios.js';
import { AIRCRAFT } from './aircraft-data.js';
import * as school from './school.js';
import { createOutcome, licenceStatus, safetyOf } from './outcome.js';
import { careerOf, careerRank, bestLandings, dailyFlight, dailyState, startDaily, standardFlight } from './career.js';
import { fuelPlan } from './fuelplan.js';
import * as flights from './flights.js';
import { reportView, oldEventView, eventLine, shortTitle as eventTitle, split as sentences } from './report.js';

const { SCHOOL, CONTROLS_HTML } = school;
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------------------- logbook
const KEY = 'skyhaven.logbook.v1';
const blank = () => ({ name: '', hours: { c172: 0, a320: 0 }, landings: 0, best: null, lessons: {}, emergencies: {}, exams: {}, flights: [], seen: false, school: {}, onboard: null });
export const store = {
  data: (() => { try { return { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return blank(); } })(),
  save() {
    const put = () => { try { localStorage.setItem(KEY, JSON.stringify(this.data)); return true; } catch { return false; } };   // private mode: nothing is saved
    const R = this.data.safety?.reports;
    while (!put() && R?.length) R.pop();   // the storage is full: the oldest reports go, the logbook stays
  },
  reset() { this.data = blank(); this.save(); },
  /** 0 Student Pilot, 1 Solo, 2 Private Pilot, 3 First Officer, 4 Captain. */
  rank() {
    const d = this.data;
    if (d.exams.x2?.pass) return EMERGENCIES.every((e) => d.emergencies[e.id]?.ok) ? 4 : 3;
    if (d.exams.x1?.pass) return 2;
    return d.lessons.l7?.done ? 1 : 0;
  },
  licence() {
    return ['Student Pilot', 'Student Pilot — ready for solo', 'Private Pilot (PPL)', 'First Officer, A320 type rated', 'Captain, A320'][this.rank()];
  },
  nextStep() {
    const d = this.data;
    const l = LESSONS.slice(0, 8).find((x) => !d.lessons[x.id]?.done);
    if (l) return { kind: 'lesson', item: l };
    if (!d.exams.x1?.pass) return { kind: 'exam', item: EXAMS[0] };
    const j = LESSONS.slice(8).find((x) => !d.lessons[x.id]?.done);
    if (j) return { kind: 'lesson', item: j };
    if (!d.exams.x2?.pass) return { kind: 'exam', item: EXAMS[1] };
    const e = EMERGENCIES.find((x) => !d.emergencies[x.id]?.ok);
    if (e) return { kind: 'emergency', item: e };
    return null;
  },
  record(r) {
    const d = this.data;
    d.hours[r.aircraft] = (d.hours[r.aircraft] || 0) + r.minutes / 60;
    d.landings += r.landings || 0;
    if (r.fpm != null && (d.best == null || r.fpm < d.best)) d.best = Math.round(r.fpm);
    if (r.mode === 'lesson') d.lessons[r.id] = { done: d.lessons[r.id]?.done || r.pass, score: Math.max(d.lessons[r.id]?.score || 0, r.pass ? r.score : 0) };
    if (r.mode === 'emergency') d.emergencies[r.id] = { ok: d.emergencies[r.id]?.ok || r.pass, tries: (d.emergencies[r.id]?.tries || 0) + 1 };
    if (r.mode === 'exam') d.exams[r.id] = { pass: d.exams[r.id]?.pass || r.pass, score: Math.max(d.exams[r.id]?.score || 0, r.score) };
    d.flights.unshift({ date: new Date().toISOString().slice(0, 16).replace('T', ' '), title: r.title, aircraft: r.aircraft, minutes: +r.minutes.toFixed(1), grade: r.grade, score: r.score });
    d.flights.length = Math.min(d.flights.length, 40);
    const e = d.safety?.events?.[0], rep = d.safety?.reports?.[0];
    if (e && rep && e.id === rep.id) e.line = eventLine(e, rep);   // the short cause stays when the full report is gone
    this.save();
  },
};

// ---------------------------------------------------------------------------- line art
// The icon kit of the design spec: 24 grid, 1.65 stroke, one path each. Profiles are 160 x 60, nose to the left.
const G = {
  home: 'M3 10 12 3l9 7v11h-6v-7H9v7H3Z',
  school: 'M2 6q5-3 10 0 5-3 10 0v14q-5-3-10 0-5-3-10 0ZM12 6v14',
  lessons: 'M1 9 12 4l11 5-11 5ZM5 11v6q7 5 14 0v-6M22 10v7',
  watch: 'M6 3v18l14-9Z',
  fly: 'M11 3q1-3 2 0l1 6 8 5v2l-8-2-1 5 3 2v1l-4-1-4 1v-1l3-2-1-5-8 2v-2l8-5Z',
  emergencies: 'M2 20 12 3l10 17ZM12 9v5m0 3v.1',
  exams: 'M12 2 21 5v6q0 6-9 11-9-5-9-11V5ZM8 11l3 3 5-6',
  multi: 'M5 8a4 4 0 1 0 8 0 4 4 0 1 0-8 0ZM2 21q0-6 7-6t7 6M16 4q7 4 0 8m2 3q4 1 4 6',
  logbook: 'M5 3h15v18H5ZM3 7h4m-4 5h4m-4 5h4M10 8h7m-7 4h5',
  controls: 'M2 5h20v14H2ZM6 9h.1m4 0h.1m4 0h.1m4 0h.1M6 12h.1m4 0h.1m4 0h.1m4 0h.1M8 15h8',
  clear: 'M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  breezy: 'M2 9h11a3 3 0 1 0-3-3M2 13h17a3 3 0 1 0-3-3M4 17h8a2 2 0 1 1-2 2',
  crosswind: 'M4 22V3m1 2 16 3v4L5 14Zm5 1v7m5-6v6',
  overcast: 'M6 18a4 4 0 0 1 0-8 6 6 0 0 1 12 1 3.5 3.5 0 0 1 0 7Z',
  fog: 'M5 5h12M2 9h17M5 13h17M2 17h16M6 21h11',
  storm: 'M6 15a4 4 0 0 1 0-8 6 6 0 0 1 12 1 3.5 3.5 0 0 1 0 7M13 10l-4 6h5l-4 6',
  icing: 'M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l3-1-1-4m14 9-3 1 1 4M6 19l1-4-3-1M18 5l-1 4 3 1',
  night: 'M20 15A9 9 0 0 1 9 3a9.5 9.5 0 1 0 11 12Z',
  dawn: 'M2 17h20M6 17a6 6 0 0 1 12 0M12 8V2M9 5l3-3 3 3M4 9l2 2m12 0 2-2M5 21h14',
  dusk: 'M2 17h20M6 17a6 6 0 0 1 12 0M12 8V2M9 5l3 3 3-3M4 9l2 2m12 0 2-2M5 21h14',
  fire: 'M12 2c2 6-6 6-4 12q-3-1-3-4c-6 15 20 17 14 1l-2 2q0-8-5-11ZM11 21q-3-2 2-7 4 6 0 7',
  engine: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0ZM5 5l14 14M12 5l-1 3m7 0-3 2M6 15l3-2m2 6 1-3',
  bird: 'M2 5q9 1 10 9 1-8 10-9M4 14q4 0 5 5 2-5 6-5',
  shear: 'M2 7h18l-4-4m4 4-4 4M22 17H4l4 4m-4-4 4-4',
  pressure: 'M8 3v18m8-18v18M6 12H1l3-3m-3 3 3 3m14-3h5l-3-3m3 3-3 3',
  gear: 'M4 3h16M12 3v12M8 5l4 6 4-6M5 18a3 3 0 1 0 6 0 3 3 0 1 0-6 0Zm8 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0Z',
  hydraulics: 'M12 2Q5 12 5 15a7 7 0 0 0 14 0Q19 12 12 2ZM8 15q0 3 3 3',
  runway: 'M3 22 8 3h8l5 19M12 5v2m0 4v3m0 4v4',
  arrow: 'M3 12h17m-7-7 7 7-7 7',
  right: 'M9 6l6 6-6 6',
  left: 'M15 6l-6 6 6 6',
  scenery: 'M2 19 9 7l4 7 3-4 6 9ZM7 10.500l2 2 2-1.500',
  check: 'M4 12l5 5L20 6',
  off: 'M5 12h14',
  down: 'M6 9l6 6 6-6',
  people: 'M4 21v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M6 7a4 4 0 1 0 8 0 4 4 0 1 0-8 0M17 4q6 4 0 7m1 4q4 1 4 6',
  fuel: 'M3 21h13M5 20V4h9v16M6 10h7m1 3h2q1 0 1 2v2a2 2 0 0 0 4 0V8l-4-4m2 3v3h2',
  sun: 'M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2m0-16-2 2M6 18l-2 2',
  cloud: 'M6 18h12a4 4 0 1 0-1-8A6 6 0 0 0 5 12a3 3 0 0 0 1 6Z',
  clock: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0ZM12 6v6l4 2',
  menu: 'M2 6h20M2 12h20M2 18h13',
  pin: 'M12 22Q4 14 4 10a8 8 0 1 1 16 0q0 4-8 12ZM9 10a3 3 0 1 1 6 0 3 3 0 1 1-6 0',
  retry: 'M3 4v6h6M3 10a9 9 0 1 1 1 7',
  long: 'M2 12h20m-7-7 7 7-7 7',
  plus: 'M4 12h16M12 4v16',
  calendar: 'M3 5h18v16H3ZM3 10h18M8 3v4m8-4v4M8 14h2m4 0h2M8 17h2',
  compass: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M16 7l-3 6-6 3 3-6Z',
  c172: 'M8 31Q8 27 15 27L31 25 42 15H68L92 23 135 25 146 8H152L150 31 78 37 63 41H25Q8 39 8 31ZM8 12v36M5 30h4M33 14H80L68 17H41ZM40 25l6-7h10v7Zm20-7v7h13l-5-7Zm16 3 10 4H76ZM36 16l17 24m-35 1v7m37-8 7 7M15 51a3 3 0 1 0 6 0 3 3 0 1 0-6 0Zm43 0a4 4 0 1 0 8 0 4 4 0 1 0-8 0ZM119 27h37M48 28v10h21V28',
  a320: 'M4 36Q4 33 13 29L23 23Q26 22 39 22H124L140 3H148L146 24 156 29 125 38 99 40H26Q5 40 4 36ZM14 30l9-5h7v5ZM34 25h4v12h-4ZM115 25h4v12h-4ZM43 29h67M68 37l43-9-18 9-18 2M55 39h16l5 5-5 4H55ZM59 39v9m70-20 27-4M22 40v9m57-9v9M19 52a3 3 0 1 0 6 0 3 3 0 1 0-6 0Zm56 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0Zm6 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0Z',
};
G.day = G.clear;
const ic = (name) => `<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="${G[name] || G.right}"/></svg>`;
const profile = (type) => `<svg class="profile" viewBox="0 0 160 60" aria-hidden="true"><path d="${G[type] || G.c172}"/></svg>`;
const WINGS = '<svg class="wings" viewBox="0 0 76 40" fill="currentColor" aria-hidden="true"><path d="M0 7h28l7 7H7zm11 11h18l6 6H17zM76 7H48l-7 7h28zM65 18H47l-6 6h18z"/><path d="M38 1l6 6-6 6-6-6zm0 16 10 10h-6l-4 11-4-11h-6z" fill="var(--amber)"/></svg>';

// The small flight-path mark of each lesson row (36 x 24).
const PM = {
  l1: 'M2 12H14L18 17L22 12H34M14 6H22', l2: 'M2 18H14Q18 18 18 14V10Q18 6 22 6H34M29 2L34 6 29 10', l3: 'M2 19H10Q14 19 16 17L30 5H35M26 5H34V12',
  l4: 'M2 18Q8 3 17 12T34 5M28 6L34 4 35 10', l5: 'M2 12L13 4L19 17Q22 21 27 17L34 10M29 10H34V15', l6: 'M2 5L23 18H34M18 21H35M16 18H22V12',
  l7: 'M9 18H27Q34 18 34 12Q34 5 27 5H9Q2 5 2 12Q2 18 9 18M15 14L20 18 15 22', l8: 'M2 5L20 18H34M22 6H35M30 2L35 6 30 10M16 21H34',
  l9: 'M2 12H34M10 6V18M26 6V18M30 8L34 12 30 16', l10: 'M2 20H12Q16 20 18 17L28 5M22 5H28V11M2 23H12', l11: 'M2 5L22 18H34M18 21H35M28 2l4 4-4 4-4-4Z',
};
const pathmark = (id) => `<svg class="pathmark" viewBox="0 0 36 24" aria-hidden="true"><path d="${PM[id] || PM.l1}"/></svg>`;

// The profile plot of each lesson (408 x 156, grid every 24). d = the magenta path. at = side view, top = plan view.
const CLIMB = 'M12 123h80q16 0 30-8l98-60q14-9 28-9h141';
const PLOTS = {
  l1: { dash: 'M12 78H390', d: 'M12 78H96C122 78 130 46 156 46S190 78 216 78 250 110 276 110 310 78 336 78H390', at: 'translate(92 44)', t: [[12, 27, '3000 FT'], [140, 34, 'NOSE UP'], [236, 134, 'NOSE DOWN'], [330, 66, 'LEVEL']] },
  l2: { solid: 'M12 123H390M304 100V123M318 130h66m-66 5h66', d: 'M104 114H288m-10-7 10 7-10 7', at: 'translate(92 97)', t: [[20, 146, 'STAND'], [150, 100, 'MAX 15 KT'], [262, 90, 'HOLD A1'], [318, 112, 'RWY 09']] },
  l3: { dash: 'M12 123H390M228 46H390', solid: 'M19 130h66m-66 5h66', d: CLIMB, at: 'translate(168 36) rotate(-31)', t: [[12, 105, 'RWY 09'], [275, 31, '1000 FT'], [204, 100, '74 KT']] },
  l4: { dash: 'M12 110H390M150 44H300', d: 'M12 110H96Q116 110 132 94L168 60Q184 44 204 44H236Q256 44 272 60L308 94Q324 110 344 110H390', at: 'translate(150 30) rotate(-42)', t: [[12, 132, '2000 FT'], [196, 34, '3000 FT'], [176, 86, '80 KT'], [316, 66, '500 FPM']] },
  l5: { dash: 'M12 72H390', d: 'M12 72H150Q178 72 196 60Q208 54 214 74L226 110Q234 130 256 120L390 62', at: 'translate(180 16) rotate(-16)', t: [[20, 60, 'SLOW DOWN'], [228, 50, 'STALL'], [140, 140, 'RECOVER'], [318, 124, '74 KT']] },
  l6: { solid: 'M12 123H390M286 130h96m-96 5h96', dash: 'M24 40H120', d: 'M24 40L296 117Q306 122 326 123H384', at: 'translate(196 44) rotate(16)', t: [[24, 30, '3 MILES'], [150, 104, '65 KT'], [296, 104, 'FLARE']] },
  l7: { solid: 'M214 112H334V124H214Z', dash: 'M222 118H326', d: 'M330 40H96Q72 40 72 64V94Q72 118 96 118H204m-10-7 10 7-10 7', top: [204, 40, -90], t: [[232, 28, 'DOWNWIND 1000 FT'], [84, 84, 'BASE'], [100, 142, 'FINAL 65 KT'], [244, 104, 'RWY 09']] },
  l8: { solid: 'M250 68H390V88H250ZM84 146V120m-6 8 6-8 6 8M164 146V120m-6 8 6-8 6 8M244 146V120m-6 8 6-8 6 8', dash: 'M258 78H382', d: 'M24 78H240m-10-7 10 7-10 7', top: [130, 78, 104], t: [[24, 30, 'WIND 180° / 14 KT'], [104, 50, 'CRAB'], [290, 60, 'RWY 09']] },
  l9: { dash: 'M12 50H390M250 104H390', d: 'M12 50H150Q176 50 196 68L218 88Q234 104 258 104H390', at: 'translate(128 14)', t: [[12, 72, 'AP ON'], [268, 94, '4000 FT'], [150, 134, 'HDG 120'], [250, 134, 'SPD 200 KT']] },
  l10: { dash: 'M12 123H390M228 46H390', solid: 'M19 130h66m-66 5h66', d: CLIMB, at: 'translate(168 36) rotate(-31)', t: [[12, 105, 'RWY 09'], [275, 31, '3000 FT'], [204, 100, 'V2 142 KT']], speeds: 'V1 132 · VR 138 · V2 142 kt' },
  l11: { solid: 'M12 123H390M300 130h84m-84 5h84', d: 'M12 44H118L306 118Q316 122 334 123H384', at: 'translate(236 44) rotate(18)', t: [[12, 34, '3000 FT'], [128, 116, 'GLIDESLOPE'], [262, 84, '135 KT'], [318, 112, 'RWY 09']] },
};
const frame = (inner, label) => `<svg class="plot" viewBox="0 0 408 156" role="img" aria-label="${esc(label)}"><pattern id="plotGrid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" opacity=".13"/></pattern><rect width="408" height="156" fill="url(#plotGrid)" stroke="none"/>${inner}</svg>`;
function plot(id) {
  const p = PLOTS[id], it = byId(id);
  if (!p) return '';
  return frame(`${p.dash ? `<path d="${p.dash}" stroke-dasharray="5 5" opacity=".5"/>` : ''}${p.solid ? `<path d="${p.solid}"/>` : ''}<path class="path" d="${p.d}"/>`
    + (p.at ? `<g transform="${p.at} scale(-.47 .47)"><path stroke-width="3" d="${G[it.aircraft]}"/></g>` : '')
    + (p.top ? `<g class="mask" transform="translate(${p.top[0]} ${p.top[1]}) rotate(${p.top[2]}) scale(1.5) translate(-12 -12)"><path stroke-width="1.2" d="${G.fly}"/></g>` : '')
    + p.t.map(([x, y, s]) => `<text x="${x}" y="${y}">${s}</text>`).join(''), `${shortTitle(it)}: the flight path`);
}

// ---------------------------------------------------------------------------- short words for long data
// id: [row title, two-line home title, one sentence, icon]. The briefing keeps the full text of scenarios.js.
const WORDS = {
  l1: ['First flight', 'Your first|flight', 'Start in the air. Your instructor will guide you.'],
  l2: ['Engine start and taxi', 'Engine start|and taxi', 'Start a cold aircraft. Taxi to the runway and stop.'],
  l3: ['Take-off and climb', 'Take-off|and climb', 'Lift off from runway 09 and climb to 1,000 feet.'],
  l4: ['Turns, climbs and descents', 'Turns, climbs|and descents', 'Fly exact headings and exact altitudes.'],
  l5: ['Stall and recovery', 'Stall and|recovery', 'Feel the wing stall at a safe height. Then recover.'],
  l6: ['Approach and landing', 'Approach|and landing', 'Follow the lights down a 3-mile final and land.'],
  l7: ['The full circuit', 'The full|circuit', 'Fly the rectangle around the airport and land.'],
  l8: ['Crosswind landing', 'Crosswind|landing', 'Wind from the right at 14 knots. Land on the centreline.'],
  l9: ['Autopilot basics', 'Autopilot|basics', 'Learn the side-stick and the autopilot of the A320.'],
  l10: ['A320 take-off', 'A320|take-off', 'V1 132, rotate 138, V2 142. Climb to 3,000 feet.'],
  l11: ['ILS approach and landing', 'ILS approach|and landing', 'Follow the ILS from 10 miles. Then land by hand.'],
  e1: ['Engine failure after take-off', '', 'Low and slow. You have 30 seconds to choose.', 'engine'],
  e2: ['Engine failure in cruise', '', 'The aircraft is a glider now. Reach the runway.', 'engine'],
  e3: ['Rejected take-off', '', 'Engine fire before V1. Stop on the runway.', 'fire'],
  e4: ['Engine failure after V1', '', 'Too fast to stop. Fly on one engine.', 'engine'],
  e5: ['Engine fire in flight', '', 'Put the fire out. Then land.', 'fire'],
  e6: ['Bird strike', '', 'Both engines are out. Runway or water?', 'bird'],
  e7: ['Windshear on final', '', 'A microburst takes your speed. Escape.', 'shear'],
  e8: ['Storm crosswind landing', '', 'Wet runway. Gusts to 38 knots.', 'storm'],
  e9: ['Ice: false airspeed', '', 'The speed number is wrong. Fly pitch and power.', 'icing'],
  e10: ['Fog: ILS to minimums', '', 'You see nothing until 200 feet.', 'fog'],
  e11: ['Rapid decompression', '', '35,000 feet. Masks on. Descend.', 'pressure'],
  e12: ['Hydraulic failure', '', 'No flaps, no reverse, weak brakes.', 'hydraulics'],
  e13: ['Nose gear stuck up', '', 'Land on the main wheels. Hold the nose up.', 'gear'],
  e14: ['Runway blocked', '', 'An aircraft is on your runway. Go around.', 'runway'],
  x1: ['Private pilot · Cessna 172', 'Private pilot|checkride', 'A full flight, alone, from cold start to shut-down.'],
  x2: ['A320 type rating', 'A320 type|rating', 'A full airline flight in cloud, with an ILS landing.'],
};
// Short briefing words: [the sentence above the buttons, the steps in the box]. An item without an entry shows its own text.
const BRIEF = {
  l3: ['Climb at 74 knots. Level off at 1,000 feet.'],
  e5: ['An engine catches fire in flight. Put it out and land.', ['Fly the aircraft. You can keep the autopilot on.', 'Switch off the affected engine master.', 'Press the matching FIRE push-button.', 'Discharge the extinguisher.', 'Call MAYDAY. Land at the nearest airport.']],
  x2: ['Fly a 3,000-foot circuit in cloud. Return by ILS, land, park and shut down.', ['Use every checklist. Ask for every clearance.', 'Observe gear, flap and speed limits.', 'Stabilise on the ILS by 1,000 feet.', 'Pass with 75 points. A dangerous error fails the test.']],
};
/** Text in blocks of whole sentences, each block at most `max` words (one long sentence stays whole). */
function blocks(t, max = 18) {
  const out = [];
  for (const s of sentences(t)) { const j = out.length ? `${out[out.length - 1]} ${s}` : ''; if (j && j.split(/\s+/).length <= max) out[out.length - 1] = j; else out.push(s); }
  return out;
}
const plainTitle = (t) => String(t).replace(/^\d+\.\s*/, '');
const shortTitle = (it) => WORDS[it.id]?.[0] || plainTitle(it.title);
const tagline = (it) => WORDS[it.id]?.[2] || sentences(it.goal || it.brief)[0] || '';
const kindOf = (it) => (LESSONS.includes(it) ? 'lesson' : EMERGENCIES.includes(it) ? 'emergency' : 'exam');
const two = (n) => String(n).padStart(2, '0');
const mono = (t) => `<b class="mono">${t}</b>`;

const AC_UI = { c172: { name: 'Cessna 172', role: 'Trainer' }, a320: { name: 'Airbus A320', role: 'Airliner' } };
const acName = (k) => AC_UI[k]?.name || aircraftName(k);
// option: [icon, value text, short text for the choice button]
const START_UI = { cold: ['pin', 'Stand · engines off', 'Cold'], ready: ['pin', 'Stand · running', 'Running'], runway: ['runway', 'On the runway', 'Runway'], final: ['fly', 'Final · 4 miles', 'Final'], air: ['fly', 'Airborne · 3,000 ft', 'Airborne'] };
const WX_TEXT = { clear: 'Clear · 090° / 5 kt', breezy: 'Breezy · 110° / 12 kt', crosswind: 'Crosswind · 180° / 14 kt', overcast: 'Overcast · base 900 ft', fog: 'Fog · 600 m', storm: 'Storm · 140° / 24 kt, gust 38', icing: 'Icing · cloud and ice' };
const wxUI = (k) => { const t = WX_TEXT[k] || WEATHER[k]?.label || k; return [G[k] ? k : 'overcast', t, t.split(/ · |,/)[0]]; };
const timeUI = (k) => [G[k] ? k : 'day', TIMES[k]?.label || k, TIMES[k]?.label || k];
const AIRPORT_UI = { SKYHAVEN: ['pin', 'Skyhaven', 'Skyhaven'], LOWI: ['pin', 'Innsbruck (real world)', 'Innsbruck'] };
const QUALITY_UI = { low: ['scenery', 'Low · least data', 'Low'], normal: ['scenery', 'Normal', 'Normal'], high: ['scenery', 'High · most data', 'High'] };
const wxReal = (k) => { const [i, t, s] = wxUI(k); return [i, t.replace(/\d{3}(?=°)/, (d) => String(Math.round((+d + 167) / 10) * 10 % 360 || 360).padStart(3, '0')), s]; };   // the runway is 26 there, not 09
const failUI = (k) => (k ? ['emergencies', 'Random · one failure', 'Random'] : ['exams', 'None', 'None']);
const TIME_ORDER = ['dawn', 'day', 'dusk', 'night'].filter((k) => TIMES[k]).concat(Object.keys(TIMES).filter((k) => !['dawn', 'day', 'dusk', 'night'].includes(k)));
const WATCH_WX = ['clear', 'breezy', 'crosswind', 'overcast'];
const SCHOOL_TITLES = { path: 'Your path to the cockpit', safe: 'Keeping passengers safe', habits: 'Pilot habits', wing: 'How wings lift', cockpit: 'Inside the cockpit', radio: 'Talking to the tower' };
const EM_TABS = [['jet', 'Jet systems', ['e3', 'e4', 'e5', 'e6', 'e11', 'e12']], ['wx', 'Weather', ['e7', 'e8', 'e9', 'e10']], ['rwy', 'Runway & glide', ['e1', 'e2', 'e13', 'e14']]];
/** Groups and levels come from the data. An emergency without a group or a level still finds a place. */
const groupOf = (e) => e.group || EM_TABS.find((x) => x[2].includes(e.id))?.[1] || (e.aircraft === 'a320' ? 'Jet systems' : 'Runway & glide');
const levelOf = (e) => Math.min(3, Math.max(1, Math.round(+e.level) || 1));
const emGroups = () => [...new Set([...EM_TABS.map((x) => x[1]), ...EMERGENCIES.map(groupOf)])].filter((g) => EMERGENCIES.some((e) => groupOf(e) === g));
const emIcon = (e) => WORDS[e.id]?.[3] || (G[e.icon] ? e.icon : { 'Jet systems': 'engine', Weather: 'storm', 'Runway & glide': 'runway' }[groupOf(e)] || 'emergencies');
const MORE = [['school', 'Be a pilot'], ['watch', 'Watch a pilot'], ['exams', 'Checkride'], ['multi', 'Fly with friends'], ['logbook', 'Logbook'], ['controls', 'Controls']];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// The quick reference. The full list is CONTROLS_HTML (the "All keys" tab and the pause sheet).
const KEYMAP = {
  flight: ['Flight', [['S W', 'Nose up / down'], ['A D', 'Roll left / right'], ['Q E', 'Rudder left / right'], ['R F', 'Power up / down'], ['U J', 'Trim up / down'], ['[ ]', 'Flaps up / down'], ['G', 'Landing gear'], ['Space', 'Brakes']]],
  systems: ['Systems', [['B', 'Parking brake'], ['X', 'Speed brakes (jet)'], ['I', 'Starter (Cessna, hold)'], ['F', 'Reverse (jet, hold at idle)'], ['O', 'Switch panel'], ['C', 'Checklist'], ['Z', 'Autopilot / take priority'], ['T', 'Autothrust']]],
  views: ['Views', [['1 … 5', 'Cockpit to orbit'], ['6', 'Cabin view (jet)'], ['V', 'Next view'], ['Y', 'Fly with the mouse'], ['N', 'Map range'], [', .', 'Time slower / faster'], ['H', 'Instructor hints'], ['K', 'Instructor’s full words'], ['P Esc', 'Pause']]],
  radio: ['Radio', [['Enter', 'Next radio call or report'], ['M', 'Mayday'], ['Tab', 'Take control from the captain'], ['/', 'Chat with friends']]],
  captain: ['Captain', null],
  all: ['All keys', null],
};
const CAPTAIN_KEYS = [['Cabin', [['7', 'Prepare for take-off or landing'], [';', 'Seat-belt sign'], ['8', 'Brace for impact']]], ['After stopping', [['9', 'Evacuate'], ['0', 'Remain seated']]], ['Radio', [['\\', 'PAN PAN'], ['M', 'MAYDAY']]]];

// ---------------------------------------------------------------------------- menu state
let onStart = () => {};
let current = 'home';
let shown = '';
let prev = 'home';        // the page under "More"
let lastAc = 'c172';      // the aircraft the scene shows now
let eraseArmed = false;
let openPick = '';        // the picker that shows its choices
let connectOpen = false;
let step = 0;             // briefing: the step on screen
const em = { group: '', level: 0 };   // emergencies: the filters ('' and 0 = all)
const seats = {};         // free flight: passengers reserved at the briefing, for each aircraft
let rating = '';          // pilot record: the rating that is open
let byKey = false;        // the last input was a key: a new page takes the focus
const sel = { aircraft: 'c172', wx: 'clear', time: 'day', start: 'cold', randomFail: false, airport: 'SKYHAVEN', realQuality: 'normal' };
const pick = {};          // selected row: lesson, emergency, exam
const tab = { logbook: 'recent', controls: 'flight', fly: 'routes' };
const duty = { route: flights.IDS[0], local: 'free', extra: {}, fix: 0 };   // Flights: the selected route, the selected free flight, extra fuel of each dispatch (kg), the fix under the cursor of the elevation diagram
const ob = { step: 1 };

const firstVisit = () => { const d = store.data; return !d.onboard && !d.seen && !d.flights.length && !Object.keys(d.lessons).length; };
/** The real airport (Innsbruck) is there only when main.js has a map key. */
const hasReal = () => !!window.__sim?.realWorldAvailable;
/** The options of the Fly page at the chosen airport: which starts and times exist there, and the ones in use. */
function flyOpts() {
  const real = hasReal() && sel.airport === 'LOWI', starts = real ? ['runway', 'final'] : Object.keys(START_UI), times = real ? ['day', 'dusk'] : TIME_ORDER;
  return { real, starts, times, start: starts.includes(sel.start) ? sel.start : 'runway', time: times.includes(sel.time) ? sel.time : sel.time === 'night' ? 'dusk' : 'day' };
}
const watchWx = () => (WATCH_WX.includes(sel.wx) ? sel.wx : 'clear');
const count = (list, map, key) => list.filter((x) => map[x.id]?.[key]).length;

function lessonState() {
  const d = store.data, n = store.nextStep();
  const t = tab.lessons || (n && n.kind !== 'emergency' && (n.item.id === 'x2' || LESSONS.indexOf(n.item) >= 8) ? 'jet' : 'ppl');
  const list = t === 'jet' ? LESSONS.slice(8) : LESSONS.slice(0, 8);
  return { t, list, cur: list.find((l) => l.id === pick.lesson) || list.find((l) => !d.lessons[l.id]?.done) || list[0] };
}
const PAGE = 6;           // emergencies on one page
function emState() {
  const d = store.data, order = emGroups();
  const list = EMERGENCIES.filter((e) => (!em.group || groupOf(e) === em.group) && (!em.level || levelOf(e) === em.level)).sort((a, b) => order.indexOf(groupOf(a)) - order.indexOf(groupOf(b)));
  const cur = list.find((e) => e.id === pick.emergency) || (em.group || em.level ? null : list.find((e) => !d.emergencies[e.id]?.ok)) || list[0], page = Math.max(0, Math.floor(list.indexOf(cur) / PAGE));
  return { list, cur, page, pages: Math.max(1, Math.ceil(list.length / PAGE)), rows: list.slice(page * PAGE, (page + 1) * PAGE) };
}
const examCur = () => EXAMS.find((e) => e.id === pick.exam) || EXAMS.find((e) => !store.data.exams[e.id]?.pass) || EXAMS[0];

// ---------------------------------------------------------------------------- shared parts
const tag = (html) => `<div class="tag"><i></i>${html}</div>`;
const SL = ' &nbsp; / &nbsp; ';
const primary = (label, attrs) => `<button class="primary" ${attrs}>${label}${ic('arrow')}</button>`;
const ghost = (label, attrs, icon) => `<button class="ghost" ${attrs}>${icon ? ic(icon) : ''}${label}</button>`;
const plain = (label, attrs, icon) => `<button class="plain" ${attrs}>${icon ? ic(icon) : ''}${label}</button>`;
const plate = (ac) => `<aside class="plate"><div>${profile(ac)}<div>${AC_UI[ac]?.role || 'Aircraft'}<strong>${acName(ac)}</strong></div></div></aside>`;
const tabs = (group, value, items) => `<div class="tabs" role="tablist">${items.map(([k, label]) => `<button role="tab" data-tab="${group}:${k}" aria-selected="${k === value}" tabindex="${k === value ? 0 : -1}"${k === value ? ' class="sel"' : ''}>${label}</button>`).join('')}</div>`;
const airId = (ac) => `<aside class="air-id">${profile(ac)}<div><small>${AC_UI[ac]?.role || 'Aircraft'}</small>${acName(ac)}</div></aside>`;
/** The load sheet of a flight in one line: people, fuel at the start, weather. */
const load = (ac, mode, wx, pax) => `<div class="load" role="group" aria-label="On board">${ic('people')}<div><b>${createOutcome({ type: ac, mode, pax }).souls.total}</b> on board</div>${ic('fuel')}<div><b>${AIRCRAFT[ac].fuelStartKg.toLocaleString('en-US')}</b> kg</div>${ic({ clear: 'sun', overcast: 'cloud' }[wx] || wxUI(wx)[0])}<div>${wxUI(wx)[2]}</div></div>`;
/** Free flight: the number of passengers is reserved once, at the first briefing, and goes into the flight. */
const reserve = (ac) => (seats[ac] ??= createOutcome({ type: ac, mode: 'free', seed: Math.floor(Math.random() * 2 ** 32) }).souls.passengers);
const planes = () => `<div class="planes">${Object.keys(AC_UI).map((k) => `<button data-opt="aircraft" data-v="${k}" aria-pressed="${sel.aircraft === k}"${sel.aircraft === k ? ' class="sel"' : ''}>${profile(k)}<strong>${AC_UI[k].name}</strong>${sel.aircraft === k ? ic('check') : ''}</button>`).join('')}</div>`;
/** One option row: label, previous, value (opens the choices), next. */
function picker(label, group, keys, value, ui) {
  const i = keys.indexOf(value), at = (d) => keys[(i + d + keys.length) % keys.length], [icon, text] = ui(value), open = openPick === group, low = label.toLowerCase();
  return `<div class="picker" role="group" aria-label="${label}"><small>${label}</small><button class="arrow" data-opt="${group}" data-v="${at(-1)}" data-dir="prev" aria-label="Previous ${low}">${ic('left')}</button><button class="value" data-pick="${group}" aria-expanded="${open}" aria-label="${label}: ${esc(text)}. Show all choices">${ic(icon)}<strong>${text}</strong></button><button class="arrow" data-opt="${group}" data-v="${at(1)}" data-dir="next" aria-label="Next ${low}">${ic('right')}</button></div>
<div class="choices"${open ? '' : ' hidden'}>${keys.map((k) => `<button data-opt="${group}" data-v="${k}" aria-pressed="${k === value}"${k === value ? ' class="sel"' : ''}>${ui(k)[2]}</button>`).join('')}</div>`;
}
const wxPicker = (keys, value) => picker('Weather', 'wx', keys, value, wxUI);
const timePicker = () => picker('Time', 'time', TIME_ORDER, sel.time, timeUI);

/** Course progress under the home title: the course of the next step. */
function course(n) {
  const d = store.data;
  if (n.kind === 'emergency') return bar('Emergencies', EMERGENCIES, (e) => d.emergencies[e.id]?.ok);
  const jet = n.item.id === 'x2' || LESSONS.indexOf(n.item) >= 8;
  return bar(jet ? 'Jet conversion' : 'Private pilot', jet ? LESSONS.slice(8) : LESSONS.slice(0, 8), (l) => d.lessons[l.id]?.done);
}
const bar = (label, list, done) => `<div class="course">${label} ${mono(`${two(list.filter(done).length)} / ${two(list.length)}`)}<div class="progress">${list.map((x) => `<i${done(x) ? ' class="lit"' : ''}></i>`).join('')}</div></div>`;

// The three first-flight drawings.
const OB = [
  ['Lift the nose', 'Pitch moves the nose up or down.', [['KeyS', 'S', 'Nose up'], ['KeyW', 'W', 'Nose down']],
    `<path d="M18 84H381M270 84l107-46" stroke-dasharray="5 5" opacity=".6"/><path class="thin" d="M78 84Q78 55 96 35m-15 4 15-4 2 15"/><g transform="translate(108 44) rotate(10 100 34) scale(1.35)"><path d="${G.c172}"/></g><text x="22" y="27">+10°</text>`],
  ['Bank the wings', 'Tilt the wings to turn. This is called roll.', [['KeyA', 'A', 'Roll left'], ['KeyD', 'D', 'Roll right']],
    '<path d="M12 78H390" stroke-dasharray="6 4" opacity=".6"/><path class="thin" d="M69 67A146 146 0 0 1 101 24m-12 1 12-1-1 12M331 90a146 146 0 0 0 12-45m-9 11 9-11 7 11"/><g transform="rotate(-16 201 78)"><path d="M36 56h330l-5 5H41ZM174 62l9 32h36l9-32M84 61l99 33m36 0 99-33M195 56l6-28 6 28M186 95l-12 21m42-21 12 21M201 60v40m-19-21h38"/><circle cx="201" cy="79" r="12"/></g>'],
  ['Set the power', 'The throttle controls engine power.', [['KeyR', 'R', 'More power'], ['KeyF', 'F', 'Less power']],
    `${Array.from({ length: 19 }, (_, i) => `<path d="M${34 + i * 18} 129V${115 - i * 5}" stroke="${i < 12 ? 'var(--cyan)' : '#6a7b86'}" stroke-width="10"/>`).join('')}<text x="24" y="35">RPM</text><text x="290" y="25">2300</text>`],
];

// ---------------------------------------------------------------------------- pages
const col = (cls, html, aside = '') => `<section class="col ${cls}">${html}</section>${aside}`;
const PAGES = {
  home() {
    const n = store.nextStep();
    if (firstVisit()) {
      return col('hero', `${tag(`Flight school${SL}Lesson ${mono('01')}`)}<h1>Your first<br>flight</h1><p>Start in the air. Your instructor will guide you.</p>
<div class="actions">${primary('Take the controls', 'data-go="onboard"')}${ghost('Watch a pilot', 'data-go="watch"', 'watch')}</div>`, plate('c172'));
    }
    if (!n) {
      return col('hero', `${tag(`Skyhaven${SL}Training complete`)}<h1>Captain</h1><p>Choose your next flight.</p>
<div class="actions">${primary('Choose flight', 'data-go="fly"')}${ghost('Emergencies', 'data-go="emergencies"', 'emergencies')}</div>`, plate('a320'));
    }
    const it = n.item, w = WORDS[it.id] || [];
    const what = n.kind === 'lesson' ? `Lesson ${mono(two(LESSONS.indexOf(it) + 1))}` : n.kind === 'exam' ? 'Checkride' : `Emergency ${mono(two(EMERGENCIES.indexOf(it) + 1))}`;
    const title = w[1] ? w[1].split('|').map(esc).join('<br>') : esc(shortTitle(it));
    return col('hero', `${tag(`Continue training${SL}${what}`)}<h1${w[1] ? '' : ' class="long"'}>${title}</h1><p>${esc(tagline(it))}</p>
<div class="actions">${primary(n.kind === 'exam' ? 'View rules' : 'View briefing', `data-brief="${it.id}"`)}${n.kind === 'emergency' ? ghost('All emergencies', 'data-go="emergencies"', 'emergencies') : ghost('All lessons', 'data-go="lessons"', 'lessons')}</div>
${course(n)}`, plate(it.aircraft));
  },

  onboard(arg) {
    ob.step = Math.min(3, Math.max(1, +arg || ob.step || 1));
    const [title, line, keys, art] = OB[ob.step - 1];
    return col('intro', `${tag(`First flight${SL}${mono(`${two(ob.step)} / 03`)}`)}<h1>${title}</h1><p>${line}</p>
<div class="lessonArt">${frame(art, `${title}: ${line}`)}<div class="keyrow">${keys.map(([code, k, label]) => `<span><kbd data-k="${code}">${k}</kbd>${label}</span>`).join('')}</div></div>
<div class="actions">${ob.step < 3 ? primary('Continue', 'data-ob="next"') : primary('Start lesson', 'data-ob="start"')}${ob.step === 1 ? plain('Skip to flight', 'data-ob="skip"') : plain('Back', 'data-ob="back"')}</div>`, plate('c172'));
  },

  more() {
    return col('list', `${tag(`Skyhaven${SL}More`)}<h1>Academy</h1>
<div id="moreList">${MORE.map(([k, label]) => `<button class="item" data-go="${k}">${ic(k)}<strong>${label}</strong>${ic('right')}</button>`).join('')}</div>
<div class="actions">${ghost('Close', `data-go="${prev}"`, 'left')}</div>`, plate(lastAc));
  },

  school(arg) {
    const d = store.data, i = SCHOOL.findIndex((c) => c.id === arg);
    if (i >= 0) {
      const ch = SCHOOL[i], old = !/class="school/.test(ch.html), nx = SCHOOL[i + 1];
      return col('wide fit', `<div class="crumb">${ghost('Chapters', 'data-go="school"', 'left')}${tag(`Chapter ${mono(`${two(i + 1)} / ${two(SCHOOL.length)}`)}`)}<span class="read${d.school[ch.id] ? ' on' : ''}" id="chapterOk">${ic('check')}Read</span><span class="grow"></span><button class="plain" id="chapterNext" data-go="${nx ? `school:${nx.id}` : 'lessons'}" data-done="${nx ? 'Next chapter' : 'Flight School'}"><span>${d.school[ch.id] ? (nx ? 'Next chapter' : 'Flight School') : 'Skip chapter'}</span>${ic('right')}</button></div>
<div class="chapter${old ? ' old' : ''}" data-chapter-host="${ch.id}" tabindex="0">${old ? `<h2>${esc(SCHOOL_TITLES[ch.id] || ch.title)}</h2>` : ''}${ch.html}${old ? `<div class="actions">${ghost('I have read this', `data-chapter-done="${ch.id}"`, 'check')}</div>` : ''}</div>`);
    }
    const cur = SCHOOL.find((c) => !d.school[c.id]) || SCHOOL[0];
    const mins = (c) => c.minutes || Math.max(2, Math.round(c.html.replace(/<[^>]+>/g, ' ').split(/\s+/).length / 180));
    return col('list', `${tag(`Ground school${SL}${mono(two(SCHOOL.length))} chapters`)}<h1>Be a pilot</h1>
${SCHOOL.map((c, k) => `<button class="item${d.school[c.id] ? ' done' : ''}${c === cur ? ' sel' : ''}" data-go="school:${c.id}">${mono(two(k + 1))}<strong>${esc(SCHOOL_TITLES[c.id] || c.title)}</strong>${mono(`${mins(c)} min`)}${ic(d.school[c.id] ? 'check' : 'right')}</button>`).join('')}
<div class="actions">${primary('Open chapter', `data-go="school:${cur.id}"`)}${plain('First-flight intro', 'data-go="onboard"')}</div>`, plate(lastAc));
  },

  lessons() {
    const d = store.data, { t, list, cur } = lessonState(), best = d.lessons[cur.id]?.done ? d.lessons[cur.id].score : null;
    return col('list', `${tag(`Training${SL}${mono(`${two(count(LESSONS, d.lessons, 'done'))} / ${two(LESSONS.length)}`)} complete`)}<h1>Flight school</h1>
${tabs('lessons', t, [['ppl', `Private pilot ${mono('08')}`], ['jet', `Jet conversion ${mono('03')}`]])}
${list.map((l) => `<button class="item${d.lessons[l.id]?.done ? ' done' : ''}${l === cur ? ' sel' : ''}" data-brief="${l.id}" aria-current="${l === cur}">${mono(two(LESSONS.indexOf(l) + 1))}<strong>${pathmark(l.id)}${esc(shortTitle(l))}</strong>${mono(`${l.minutes} min`)}${ic(d.lessons[l.id]?.done ? 'check' : 'right')}</button>`).join('')}
<div class="actions">${primary('View briefing', `data-brief="${cur.id}"`)}</div>`,
    `<aside class="diagram">${plot(cur.id)}${best != null ? `<div class="best">${ic('check')}Best score ${mono(best)}</div>` : ''}</aside>`);
  },

  watch() {
    return col('list slot', `${tag(`Demonstration${SL}${mono(`${sel.aircraft === 'c172' ? 15 : 25} min`)}`)}<h1>Watch a pilot</h1><p>Follow the captain from engine start to shutdown.</p>
${planes()}${wxPicker(WATCH_WX, watchWx())}${timePicker()}
<div class="actions">${primary('Start demonstration', 'data-start="watch"')}</div><p class="note"><kbd>Tab</kbd> Take control during the flight.</p>`);
  },

  fly() {
    const t = tab.fly, watch = t === 'watch', bar = tabs('fly', t, FLY_TABS);
    if (t === 'free') {
      const real = hasReal();
      return col('list practice', `${tag(`Practice${SL}Local flying`)}<h1>Flights</h1>
${bar}
${LOCAL.map(([k, title, line]) => { const off = k === 'LOWI' && !real; return `<button class="flight-row local${k === duty.local ? ' sel' : ''}" data-local="${k}" aria-current="${k === duty.local}"${off ? ' disabled' : ''}>${ic('compass')}<div><strong>${title}</strong><span>${off ? 'Not available: there is no map key.' : line}</span></div>${ic('right')}</button>`; }).join('')}
<div class="actions">${primary('Set up flight', 'data-local-go')}</div>`);
    }
    const day = standardFlight(duty.route), end = (icao, w) => { const x = flights.wxOf(w); return `${ic(x.icon)}${icao} ${x.wind}`; }, R = flights.route(duty.route).R;
    return col('list routes', `${tag(`Dispatch${SL}04 routes`)}<h1>Flights</h1>
${bar}
<div role="group" aria-label="Routes">${flights.IDS.map((id) => { const r = flights.route(id); return `<button class="flight-row${id === duty.route ? ' sel' : ''}" data-route="${id}" aria-current="${id === duty.route}"><div class="equip">${profile(r.R.type)}</div><div><strong>${pair(id)}</strong><span>${flights.CALL(id)} &nbsp; / &nbsp; ${acName(r.R.type)}</span></div><div class="duration">${r.min} min<span>${r.nm.toFixed(1)} NM</span></div></button>`; }).join('')}</div>
<div class="endwx">${end(R.from, day.dep)} <s></s>${end(R.to, day.arr)}</div>
<div class="actions">${watch ? primary('Watch flight', 'data-start="watch-route"') : primary('View dispatch', `data-go="dispatch:${duty.route}"`) + ghost('Daily flight', 'data-go="daily"', 'calendar')}</div>`);
  },

  daily() {
    const f = dailyFlight(new Date()), state = dailyState(store.data, new Date()), r = flights.route(f.routeId), done = state !== 'open', rec = done && careerOf(store.data).history.find((x) => x.daily === f.date), d = careerOf(store.data).daily[f.date];
    const words = state === 'flown' ? `${d.score} / 100 &nbsp; · &nbsp; ${rec?.class === 'accident' ? 'Accident' : `${/^[A-E]/.test(d.grade) ? `${d.grade} landing` : 'No landing grade'}${rec ? ` &nbsp; · &nbsp; ${flights.resultWords(rec).schedule}` : ''}`}` : 'No result recorded.';
    return col('list routes daily', `<div class="roster">${tag(`Duty roster${SL}${dayText(f.date)}`)}<b class="mono">${flights.clock(f.hour * 60)}</b></div><h1>Daily flight</h1>
<div class="ticket"><div class="carrier"><b>${flights.CALL(f.routeId)}</b><small>${acName(f.type)} &nbsp; / &nbsp; ${r.min} min</small></div><div class="flight-title">${pair(f.routeId)}</div>${wxRow(r.R.from, 'Depart', f.dep)}${wxRow(r.R.to, 'Arrive', f.arr)}</div>
${done ? `<h3>${state === 'flown' ? 'Flight recorded' : 'Attempt used'}</h3><p>${words}</p><p>Next flight at 00:00 UTC.</p>` : '<h3>One attempt</h3><p>Starting uses today’s flight, even if you leave early.</p>'}
<div class="actions">${done ? primary('Other routes', 'data-go="fly:routes"') : primary('View dispatch', 'data-go="dispatch:daily"')}${rec && openable(rec) ? ghost('View result', `data-result="${esc(rec.id)}"`) : ''}</div>`);
  },

  dispatch(arg) {
    const day = arg === 'daily', f = dispatchOf(arg), r = flights.route(f.routeId), jet = f.type === 'a320', pl = planOf(f), kg = (v) => (jet ? v.toLocaleString('en-US', { maximumFractionDigits: 1 }) : v.toFixed(1));
    const line = (label, v) => `<div class="pair"><span>${label}</span><b>${v}</b></div>`, [off, down, on] = flights.times(f.routeId, f.hour), stop = groundedBy(f.type);
    const step = (d, icon, label, end) => `<button class="ghost" data-fuel="${d}" aria-label="${label}"${end ? ' disabled' : ''}>${ic(icon)}</button>`;
    return `${rails(`${day ? `Daily flight · ${dayText(f.date).slice(0, -5)}` : 'Operational flight plan'} &nbsp; / &nbsp; ${r.min} min`, 'Flights', `data-go="${day ? 'daily' : 'fly:routes'}"`, (stop ? `<span>${acName(f.type)} licence suspended</span>` : day ? '<span>One attempt today</span>' : '') + (day ? '' : plain('Watch a pilot', 'data-start="watch-route"')) + (stop ? primary(NEED(stop, f.type).replace(/^Pass (\w+) c/, '$1 c'), `data-brief="${esc(stop.id)}"`) : primary(day ? 'Start daily flight' : 'Start flight', 'data-start="route"')), `
<section class="col plan">${tag(`${flights.CALL(f.routeId)} &nbsp; / &nbsp; ${acName(f.type)}`)}<h1>${pair(f.routeId)}</h1>
<div class="load" role="group" aria-label="On board">${ic('people')}<div><b>${createOutcome({ type: f.type, mode: 'route' }).souls.total}</b> on board</div>${ic('fuel')}<div><b>${kg(+pl.total.toFixed(1)).replace(/\.0$/, '')}</b> kg</div>${ic(flights.skyWord(f) === 'Clear' ? 'sun' : 'cloud')}<div>${flights.skyWord(f)}</div></div>
<div class="metrics" aria-live="polite">${metrics(f.routeId)}</div>
<svg class="ofp" viewBox="0 0 640 176" tabindex="0" role="slider" aria-label="Flight profile. Left and right: one point" aria-valuemin="0" aria-valuemax="${r.fixes.length - 1}" aria-valuenow="0" aria-valuetext="Whole route">${flights.elevation(f.routeId, duty.fix)}</svg>
<div class="times">${data2('Off blocks', off)}${data2('Est. landing', down)}${data2('Due on blocks', on)}</div></section>
<aside class="planbox"><div class="blockhead"><b>Fuel plan</b><small>kg</small></div>${[['Taxi', pl.taxi], ['Trip', pl.trip], ['Contingency', pl.contingency], [`Alternate · ${r.R.alternate}`, pl.alternate], ['Final reserve', pl.reserve], ['Minimum', pl.legal]].map(([a, v]) => line(a, kg(v))).join('')}
<div class="adjust"><span>Extra fuel</span>${step(-1, 'off', 'Less fuel', pl.extra <= 0)}<b aria-live="polite">${kg(pl.extra)}</b>${step(1, 'plus', 'More fuel', pl.total >= tankKg(f.type))}</div>
<div class="weight">${pl.extra <= 0 ? 'Legal minimum. No extra weight.' : `${pl.total >= tankKg(f.type) ? 'Tanks full' : 'Added weight'} &nbsp; +${kg(pl.extra)} kg`}</div>
<div class="blockhead"><b>Weather</b><small>Wind &nbsp; / &nbsp; Vis &nbsp; / &nbsp; QNH</small></div>${wxRow(r.R.from, r.R.alternate === r.R.from ? 'Dep / Alt' : 'Departure', f.dep)}${wxRow(r.R.to, 'Arrival', f.arr)}</aside>`)}`;
  },

  setup() {
    const o = flyOpts(), has = hasReal();
    return col(`list slot${has ? ' many' : ''}${has && !o.real ? ' spare' : ''}`, `${tag(`Solo${SL}${o.real ? 'LOWI' : 'VSKH'}`)}<h1>Free flight</h1>
${planes()}${has ? picker('Airport', 'airport', Object.keys(AIRPORT_UI), sel.airport, (k) => AIRPORT_UI[k]) : ''}${picker('Start', 'start', o.starts, o.start, (k) => START_UI[k])}${picker('Weather', 'wx', Object.keys(WEATHER), sel.wx, o.real ? wxReal : wxUI)}${picker('Time', 'time', o.times, o.time, timeUI)}${picker('Failures', 'randomFail', ['', '1'], sel.randomFail ? '1' : '', failUI)}${o.real ? picker('Scenery', 'realQuality', Object.keys(QUALITY_UI), sel.realQuality, (k) => QUALITY_UI[k]) : ''}
<div class="actions">${primary('View briefing', 'data-go="brief:free"')}${o.real ? '<p class="data">Online. About 80 MB to start, up to 340&nbsp;MB a minute in low flight.</p>' : ''}</div>`);
  },

  emergencies() {
    const d = store.data, { list, cur, page, pages, rows } = emState(), ok = count(EMERGENCIES, d.emergencies, 'ok'), open = openPick === 'group', all = ['', ...emGroups()], name = (g) => esc(g || 'All groups');
    const filters = `<div class="filters"><button class="filter" data-pick="group" aria-haspopup="listbox" aria-expanded="${open}" aria-label="Group: ${name(em.group)}"><span>${name(em.group)}</span>${ic('down')}</button>
${open ? `<div class="group-pop glass" role="listbox" aria-label="Group">${all.map((g) => `<button role="option" data-group="${esc(g)}" aria-selected="${g === em.group}" tabindex="${g === em.group ? 0 : -1}"${g === em.group ? ' class="sel"' : ''}>${name(g)}${g === em.group ? ic('check') : ''}</button>`).join('')}</div>` : ''}<small id="levLabel">Level</small><div class="levels" role="radiogroup" aria-labelledby="levLabel">${[0, 1, 2, 3].map((l) => `<button class="lev${l === em.level ? ' sel' : ''}" role="radio" data-level="${l}" aria-checked="${l === em.level}" tabindex="${l === em.level ? 0 : -1}">${l || 'All'}</button>`).join('')}</div></div>`;
    const row = (e) => `<button class="item${d.emergencies[e.id]?.ok ? ' done' : ''}${e === cur ? ' sel' : ''}" data-brief="${e.id}" aria-current="${e === cur}" tabindex="${e === cur ? 0 : -1}">${ic(emIcon(e))}<strong><span>${esc(shortTitle(e))}</span><em class="level" role="img" aria-label="Level ${levelOf(e)} of 3">${[1, 2, 3].map((i) => `<i${i <= levelOf(e) ? ' class="on"' : ''}></i>`).join('')}</em></strong>${mono(`${e.minutes || 10} min`)}${ic(d.emergencies[e.id]?.ok ? 'check' : 'right')}</button>`;
    const turn = (d, i, label, off) => `<button class="ghost" data-turn="${d}" aria-label="${label}"${off ? ' disabled' : ''}>${ic(i)}</button>`;
    return col(`list situations${open ? ' opening' : ''}`, `${tag(`Simulator${SL}${ok ? `${mono(`${two(ok)} / ${two(EMERGENCIES.length)}`)} survived` : `${EMERGENCIES.length} scenarios`}`)}<h1>Emergencies</h1>
${filters}
${list.length ? `<div class="scenarioList">${rows.map(row).join('')}</div><div class="scenario-foot">${primary('View briefing', `data-brief="${cur.id}"`)}${pages > 1 ? `<div>${turn(-1, 'left', 'Previous page', !page)}<b class="mono" aria-live="polite">${two(page + 1)} / ${two(pages)}</b>${turn(1, 'right', 'Next page', page === pages - 1)}</div>` : `<div><small>${list.length} ${list.length === 1 ? 'match' : 'matches'}</small></div>`}</div>`
      : `<div class="empty" role="status"><h2>No matches</h2><p>Try another group or level.</p></div>${primary('Clear filters', 'data-clear')}`}`);
  },

  exams() {
    const d = store.data, cur = examCur();
    return col('list', `${tag(`Exams${SL}Pass mark ${mono('75 / 100')}`)}<h1>Checkride</h1><p>Fly without hints. A dangerous error ends the test.</p>
<div class="rows">${EXAMS.map((e, i) => `<button class="item${d.exams[e.id]?.pass ? ' done' : ''}${e === cur ? ' sel' : ''}" data-brief="${e.id}" aria-current="${e === cur}">${mono(two(i + 1))}<strong>${esc(shortTitle(e))}</strong>${mono(d.exams[e.id] ? `${d.exams[e.id].score} pts` : `${e.minutes} min`)}${ic(d.exams[e.id]?.pass ? 'check' : 'right')}</button>`).join('')}</div>
<div class="actions">${primary('View rules', `data-brief="${cur.id}"`)}</div>`, plate(cur.aircraft));
  },

  multi() {
    const local = /^(localhost|127\.)/.test(location.hostname);
    return col('list slot friends', `${tag(`Multiplayer${SL}VSKH`)}<h1>Fly with friends</h1><p>Use the same server, weather and time as your friends.</p>
<label class="field">Callsign<input id="mpName" maxlength="16" autocomplete="off" spellcheck="false" value="${esc(store.data.name || '')}" placeholder="Pilot"></label>
${planes()}${wxPicker(Object.keys(WEATHER), sel.wx)}${timePicker()}
<div class="actions">${primary('Join the sky', 'data-start="multi"')}<button class="plain" data-connect aria-controls="connect" aria-expanded="${connectOpen}">How to connect</button></div>
<div class="note box" id="connect"${connectOpen ? '' : ' hidden'}><b class="mono">${local ? `http://&lt;your computer&gt;:${esc(location.port || '8080')}` : esc(location.origin)}</b><span>${local ? 'Same Wi-Fi. Share the address in the terminal.' : 'Share this address.'} Press <kbd>/</kbd> to chat.</span></div>`);
  },

  logbook() {
    const d = store.data, [rank, extra] = store.licence().split(/\s+—\s+|,\s+/);
    const tone = (g) => (/ACCIDENT|UNSAFE|FAIL/.test(g) ? 'bad' : /NOT |NEEDS|ERRORS/.test(g) ? 'warn' : 'ok');
    const mark = (g) => ({ ok: ic('check'), warn: ic('retry'), bad: ic('emergencies') }[tone(g)]);
    const day = (s) => `${+s.slice(8, 10)} ${MONTHS[+s.slice(5, 7) - 1] || ''}`;
    const actions = (first) => `<div class="actions">${eraseArmed
      ? `<span class="ask">Erase all flights and licences?</span>${ghost('Cancel', 'data-reset="no"')}<button class="plain danger" data-reset="yes">Erase</button>`
      : first + plain('Erase logbook', 'data-reset="arm"')}</div>`;
    if (tab.logbook === 'record') return recordPage();
    if (tab.logbook === 'career') return careerPage();
    if (tab.logbook === 'all') {
      const n = d.flights.length;   // one or two flights: a small table, and the aircraft stays in the light
      return col(n > 2 ? 'wide fit' : 'few fit', `${tag(`Pilot records${SL}${mono(n)} ${n === 1 ? 'flight' : 'flights'}`)}<h1>All flights</h1>
<div class="tablewrap" tabindex="0"><table class="log"><thead><tr><th>Date</th><th>Flight</th><th>Aircraft</th><th class="n">Min</th><th>Result</th><th class="n">Score</th></tr></thead><tbody>${d.flights.map((f) => `<tr class="${tone(f.grade)}"><td class="mono">${esc(f.date)}</td><td>${esc(plainTitle(f.title))}</td><td>${esc(AIRCRAFT[f.aircraft]?.short || f.aircraft)}</td><td class="mono n">${f.minutes}</td><td class="g">${mark(f.grade)}${esc(f.grade)}</td><td class="mono n">${f.score ?? ''}</td></tr>`).join('')}</tbody></table></div>
${actions(`<button class="ghost" data-tab="logbook:recent">${ic('left')}Summary</button>`)}`);
    }
    const recent = d.flights.slice(0, 2).map((f) => `<div class="item ${tone(f.grade)}">${mono(day(f.date))}<strong>${esc(plainTitle(f.title))}</strong>${mono(`${f.minutes} min`)}${mark(f.grade)}</div>`).join('') || '<p class="empty">Your first flight will appear here.</p>';
    const cell = (label, v) => `<span>${label}${mono(v)}</span>`;
    const progress = `<div class="numbers grid">${cell('Cessna 172', `${d.hours.c172.toFixed(1)} h`)}${cell('Airbus A320', `${d.hours.a320.toFixed(1)} h`)}${cell('Ground school', `${two(SCHOOL.filter((c) => d.school[c.id]).length)} / ${two(SCHOOL.length)}`)}${cell('Lessons', `${two(count(LESSONS, d.lessons, 'done'))} / ${two(LESSONS.length)}`)}${cell('Emergencies', `${two(count(EMERGENCIES, d.emergencies, 'ok'))} / ${two(EMERGENCIES.length)}`)}${cell('Checkrides', `${two(count(EXAMS, d.exams, 'pass'))} / ${two(EXAMS.length)}`)}</div>`;
    return col('list', `${tag(`Pilot records${SL}VSKH`)}<h1>Logbook</h1>
<article class="card">${WINGS}<small>Skyhaven Flight Academy</small><h2>${esc(rank)}</h2><strong>${esc(d.name || 'Pilot')}${extra ? `<em>${esc(extra)}</em>` : ''}</strong>
<div class="numbers">${cell('Flight hours', (d.hours.c172 + d.hours.a320).toFixed(1))}${cell('Landings', two(d.landings))}${cell('Best touchdown', d.best == null ? '—' : `${d.best} fpm`)}</div></article>
${tabs('logbook', tab.logbook, LOG_TABS)}
${tab.logbook === 'progress' ? progress : recent}
${actions(d.flights.length ? `<button class="ghost" data-tab="logbook:all">${ic('logbook')}All flights</button>` : ghost('Flight school', 'data-go="lessons"', 'lessons'))}`);
  },

  controls() {
    const t = KEYMAP[tab.controls] ? tab.controls : 'flight', rows = KEYMAP[t][1];
    const bar = tabs('controls', t, Object.entries(KEYMAP).map(([k, v]) => [k, v[0]]));
    const back = ghost('Back', 'data-go="more"', 'left');
    if (t === 'captain') return col('list captain', `${tag(`Keyboard${SL}Mouse`)}<h1>Controls</h1>
${bar}
<div class="capt-keys">${CAPTAIN_KEYS.map(([g, keys]) => `<div><small>${g}</small>${keys.map(([k, label]) => `<div><kbd>${k}</kbd>${label}</div>`).join('')}</div>`).join('')}</div>
<div class="actions">${back}</div>`);
    if (!rows) return col('wide fit', `<div class="rail">${bar}${back}</div><div class="allkeys" tabindex="0">${CONTROLS_HTML}</div>`);
    return col('list', `${tag(`Keyboard${SL}Mouse`)}<h1>Controls</h1>
${bar}
<div class="mapping">${rows.map(([keys, label]) => `<div>${keys.split(' ').map((k) => (k === '…' ? '<i>to</i>' : `<kbd>${k}</kbd>`)).join('')}<span>${label}</span></div>`).join('')}</div>
<div class="actions">${back}</div>`);
  },

  brief(id) {
    if (id === 'free') {
      const o = flyOpts(), ac = sel.aircraft, n = reserve(ac), jet = ac === 'a320';
      const words = ['', 'one', 'two', 'three'][n] || n, who = jet ? `${n} passengers and six crew members are on board.` : n ? `You and ${words} ${n === 1 ? 'passenger' : 'passengers'} are on board.` : 'You are alone on board.';
      return col('list dispatch-page', `${tag(o.real ? `LOWI${SL}Runway 26` : `VSKH${SL}Runway 09`)}<h1>Free flight</h1>
${load(ac, 'free', sel.wx, n)}<div class="dispatch">${profile(ac)}<div><small>${o.start === 'air' ? '3,000 ft' : o.start === 'final' ? '4-mile final' : o.start === 'runway' ? `Runway ${o.real ? '26' : '09'}` : 'Stand'}${SL}${timeUI(o.time)[1]}</small><h2>${acName(ac)}</h2></div></div>
<p>${who}</p><div class="actions">${primary('Start flight', 'data-start="free"')}${ghost('Edit flight', 'data-go="setup"', 'left')}</div>`);
    }
    const it = byId(id);
    if (!it) return PAGES.home();
    const kind = kindOf(it), wx = it.wx || 'clear', parent = { lesson: 'lessons', exam: 'exams', emergency: 'emergencies' }[kind], min = `${it.minutes || 10} min`;
    const what = kind === 'lesson' ? `Lesson ${two(LESSONS.indexOf(it) + 1)}` : kind === 'exam' ? 'Checkride' : `Emergency ${two(EMERGENCIES.indexOf(it) + 1)}`;
    const list = BRIEF[id]?.[1] || it.procedure || it.rules, n = list?.length, full = it.goal || it.brief || '', first = sentences(full);
    const lead = BRIEF[id]?.[0] || it.lead || (full.split(/\s+/).length <= 18 ? full : blocks(first.slice(0, 2).join(' '))[0]) || '';
    // a long step: the action first, then the reason on its own line
    const part = (p) => blocks(p, 12).map((t, i) => (i ? `<small>${esc(t)}</small>` : esc(t))).join('');
    const turn = (d, i, label, off) => `<button class="ghost" data-step="${d}" aria-label="${label}"${off ? ' disabled' : ''}>${ic(i)}</button>`;
    // all steps lie on one place, so the box is as high as the longest step and nothing moves
    const body = list
      ? `<section class="briefing" aria-label="${it.procedure ? 'Procedure' : 'Rules'}"><div class="cap">${it.procedure ? 'Procedure' : 'Rules'}<b class="mono">${two(step + 1)} / ${two(n)}</b></div><div class="rule">${turn(-1, 'left', 'Previous step', !step)}<ol aria-live="polite">${list.map((p, i) => `<li${i === step ? ' class="on"' : ' aria-hidden="true"'}>${part(p)}</li>`).join('')}</ol>${turn(1, 'right', 'Next step', step >= n - 1)}</div><div class="progress">${list.map((_, i) => `<i${i === step ? ' class="active"' : ''}></i>`).join('')}</div></section>`
      : plot(id) + (PLOTS[id]?.speeds ? `<div class="speeds">${mono(PLOTS[id].speeds)}</div>` : '');
    return col('list dispatch-page', `${tag(`${what}${SL}${min}`)}<h1>${esc(kind === 'exam' ? `${it.aircraft === 'a320' ? 'A320' : 'Cessna 172'} checkride` : shortTitle(it))}</h1>
${load(it.aircraft, kind, wx)}${body}<p>${esc(lead)}</p>
<div class="actions">${primary(kind === 'exam' ? 'Start checkride' : kind === 'lesson' ? 'Start lesson' : 'Start emergency', `data-start="${kind}" data-id="${it.id}"`)}${ghost('Back', `data-go="${parent}"`, 'left')}</div>`, airId(it.aircraft));
  },
};

// ---------------------------------------------------------------------------- pilot record (a tab of the logbook)
const LOG_TABS = [['recent', 'Recent flights'], ['progress', 'Progress'], ['career', 'Career'], ['record', 'Pilot record']];
const NEED = (n, ac) => (n.kind === 'lesson' ? `Fly lesson ${LESSONS.findIndex((l) => l.id === n.id) + 1}` : `Pass ${ac === 'a320' ? 'A320' : 'Cessna'} checkride`);
const shortDay = (t) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(t || ''); return m ? `${m[3]} ${MONTHS[+m[2] - 1] || ''}` : '—'; };
function recordPage() {
  const S = safetyOf(store.data), L = licenceStatus(store.data), bad = ['a320', 'c172'].filter((k) => L[k].state !== 'valid').sort((a, b) => (L[b].state === 'suspended') - (L[a].state === 'suspended'));
  const open = bad.includes(rating) ? rating : bad[0], both = bad.length > 1;
  const state = (k) => (L[k].state === 'valid' ? `<span class="state ok">${ic('check')} Valid</span>` : `<span class="state ${L[k].state}">${L[k].state === 'suspended' ? 'Suspended' : 'Re-check required'}</span>`);
  const row = (k, i) => { const html = `${profile(k)}<strong>${acName(k)}</strong>${state(k)}`; return both ? `<button class="rating" data-rating="${k}" aria-expanded="${k === open}" style="order:${i * 2}">${html}</button>` : `<div class="rating" style="order:${i * 2}">${html}</div>`; };
  const n = open && L[open].need, ev = S.events;
  const line = (e) => esc(e.line || eventLine(e, S.reports.find((r) => r.id && r.id === e.id)));
  return col('list record', `${tag(`Pilot records${SL}VSKH`)}<h1>Logbook</h1>
${tabs('logbook', 'record', LOG_TABS)}
<div class="safe"><b>${S.passengersSafe.toLocaleString('en-US')}</b><div>Passengers carried safely<small>${S.flights.toLocaleString('en-US')} ${S.flights === 1 ? 'flight' : 'flights'}</small></div></div>
<div class="ratings">${['c172', 'a320'].map(row).join('')}${open ? `<div class="restore" style="order:${open === 'c172' ? 1 : 3}"><span>${esc(eventTitle(L[open].reason))}</span>${primary(NEED(n, open), `data-fly="${esc(n.id)}"`)}</div>` : ''}</div>
<div class="past-events"><small>Safety events &nbsp; / &nbsp; ${two(ev.length)}</small></div>
${ev.length ? `<div class="histories" role="group" aria-label="Safety events">${ev.map((e, i) => `<button class="history" data-event="${i}" tabindex="${i ? -1 : 0}"><time>${shortDay(e.date)}</time><div><small>${esc(AIRCRAFT[e.aircraft]?.short || '')} &nbsp; / &nbsp; ${esc(e.class || 'event')}</small><strong>${line(e)}</strong></div>${ic('right')}</button>`).join('')}</div>` : '<p>No incidents or accidents recorded.</p>'}`);
}

// ---------------------------------------------------------------------------- flights: routes, dispatch, daily flight, career
const FLY_TABS = [['routes', 'Routes'], ['free', 'Free flight'], ['watch', 'Watch a pilot']];
const LOCAL = [['free', 'Free flight', 'Choose your aircraft, start and weather.'], ['circuits', 'Skyhaven circuits', 'Practise take-offs and landings on runway 09.'], ['LOWI', 'Innsbruck', 'Explore the real valley in Austria.']];
const pair = (id) => { const { from, to } = flights.route(id).R; return `${flights.nameOf(from)} ${ic('long')} ${flights.nameOf(to)}`; };
const dayText = (d) => `${d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const data2 = (label, v) => `<div><small>${label}</small><b>${v}</b></div>`;
const wxRow = (icao, role, w) => { const x = flights.wxOf(w); return `<div class="wxrow"><b>${icao}</b><small>${role}</small>${ic(x.icon)}<span>${x.wind}</span><span>${x.vis}</span><span>${x.qnh}</span></div>`; };
/** The flight on the dispatch page: the flight of the day, or an ordinary day on the route. */
const dispatchOf = (arg) => (arg === 'daily' ? dailyFlight(new Date()) : standardFlight(flights.IDS.includes(arg) ? arg : duty.route));
const FUEL_STEP = { a320: 100, c172: 1 };
/** The most fuel: full tanks. The take-off weight is no limit here: with full tanks both aircraft stay below their maximum (A320 77,000 of 78,000 kg, Cessna 1,049 of 1,157 kg). */
const tankKg = (ac) => AIRCRAFT[ac].fuelCapKg;
/** The fuel plan with the extra fuel of the captain. The start value is the normal load of the aircraft. */
function planOf(f) {
  const night = f.hour < 6 || f.hour >= 19, legal = fuelPlan(f.routeId, { night }).legal, key = (f.date || '') + f.routeId;
  const extra = Math.max(0, Math.min(tankKg(f.type), legal + (duty.extra[key] ?? AIRCRAFT[f.type].fuelStartKg - legal)) - legal);
  return { ...fuelPlan(f.routeId, { night, extra }), key };
}
/** One step: the block fuel goes to the next full 100 kg (Cessna: 1 kg), between the legal minimum and full tanks. */
function stepFuel(d) {
  const f = dispatchOf(current.split(':')[1]), p = planOf(f), n = FUEL_STEP[f.type], to = d > 0 ? Math.floor(p.total / n + 1.001) * n : Math.ceil(p.total / n - 1.001) * n;
  duty.extra[p.key] = Math.max(0, Math.min(tankKg(f.type), to) - p.legal);
  showMenu(current); refocus(`[data-fuel="${d}"]:not(:disabled)`) || refocus('[data-fuel]:not(:disabled)');
}
const metrics = (id) => (duty.fix ? flights.fixData(id, duty.fix) : (({ nm, msa, R }) => [['Route', `${nm.toFixed(1)} NM`], ['Cruise', `${R.cruiseFt.toLocaleString('en-US')} ft`], ['Safe altitude', `${msa.toLocaleString('en-US')} ft`]])(flights.route(id))).map(([a, b]) => data2(a, b)).join('');
/** The cursor of the elevation diagram. 0 = the whole route. Only the diagram and its numbers change, so that the focus stays. */
function pickFix(i) {
  const el = $('page').querySelector('.ofp'); if (!el) return;
  const id = dispatchOf(current.split(':')[1]).routeId, n = flights.route(id).fixes.length - 1;
  duty.fix = Math.max(0, Math.min(n, i));
  el.innerHTML = flights.elevation(id, duty.fix); $('page').querySelector('.metrics').innerHTML = metrics(id);
  el.setAttribute('aria-valuenow', duty.fix); el.setAttribute('aria-valuetext', duty.fix ? `${flights.route(id).fixes[duty.fix].p.id}. ${flights.fixData(id, duty.fix).map((x) => x.join(' ')).join('. ')}` : 'Whole route');
}
/** The checkride that gives a suspended licence back, or undefined. */
const groundedBy = (ac) => { const L = licenceStatus(store.data)[ac]; return L.state === 'suspended' ? L.need : undefined; };
/** Starts the flight of the dispatch page. The daily attempt is used here, and only here. */
function startRoute() {
  const day = current === 'dispatch:daily', f = dispatchOf(current.split(':')[1]), now = new Date();
  if (groundedBy(f.type)) return showMenu(current);
  if (day && (shownDay !== f.date || dailyState(store.data, now) !== 'open')) return showMenu(shownDay !== f.date ? current : 'daily');   // midnight UTC passed, or it is flown in another window: show it first
  store.data.seen = true; if (day) startDaily(store.data, now); store.save();
  onStart({ mode: 'route', route: f.routeId, aircraft: f.type, extraFuelKg: +planOf(f).extra.toFixed(2), daily: day });
}
let shownDay = '';        // the date of the daily flight on the dispatch page
/** Top and bottom rail of a full page (dispatch, route result), with the page between them in the Tab order. */
const rails = (title, back, attrs, actions, body) => `<header><div class="brand">${WINGS}<span>Skyhaven<small>Flight Academy</small></span></div><small>${title}</small><button class="backlink" ${attrs}>${ic('left')}${back}</button></header>${body}<footer><div><kbd>Esc</kbd> Back <kbd>Tab</kbd> Navigate</div><div>${actions}</div></footer>`;
/** A saved result can be opened: with its touchdown, or at least with its investigation report. */
const reportOf = (rec) => safetyOf(store.data).reports.find((r) => r.id && r.id === rec.id);
const fronted = (rec) => !/^(accident|serious incident)$/.test(rec.class);
const openable = (rec) => fronted(rec) || !!reportOf(rec);
/** Opens a result from the career or from the daily flight. */
function showResult(id, back) {
  const rec = careerOf(store.data).history.find((r) => r.id === id), p = rec && reportOf(rec); if (!rec) return;
  if (!fronted(rec)) return p && openReport(reportView(p), 'record', back);
  openReport(p ? reportView(p) : null, 'record', back, rec);
}
function careerPage() {
  const d = store.data, c = careerOf(d), S = safetyOf(d), k = careerRank({ ...d, safety: S }), best = bestLandings(d), L = licenceStatus(d).a320, ride = k.grounded || k.missing.length === 1 && /checkride/.test(k.missing[0]);
  return `<section class="col list career">${tag(`Logbook${SL}Airline`)}<h1>Career</h1>
${tabs('logbook', 'career', LOG_TABS)}
<div class="safe"><b>${S.passengersSafe.toLocaleString('en-US')}</b><div>Passengers home safe<small>All flights</small></div></div>
<div class="metrics">${data2('A320 hours', (d.hours.a320 || 0).toFixed(1))}${data2('Mean landing', c.landings ? `${Math.round(k.mean)} / 100` : '—')}</div>
<div class="best-landings"><small>Best landings</small>${best.map((r) => `<button data-result="${esc(r.id)}"${openable(r) ? '' : ' disabled'}>${flights.CALL(r.routeId)} · ${flights.nameOf(r.to)}<span>${Math.round(r.touch.fpm)} fpm</span><b${r.grade < 70 ? ' class="low"' : ''}>${esc(r.letter)}</b></button>`).join('') || '<p>Your first route landing will appear here.</p>'}</div></section>
<aside class="career-card"><div class="rankline">${flights.epaulette(k.i)}<div><small>Airline rank</small><h2>${k.name}</h2></div></div>
${k.grounded ? `<div class="ground"><strong>A320 grounded</strong><p>A320 licence suspended after ${esc(flights.after(eventTitle(L.reason)))}.</p></div>` : ''}<small>${k.next ? 'Next rank' : 'Highest rank'}</small><h3>${k.next || 'Training complete'}</h3>${k.missing.map((x) => `<div class="target"><i></i>${flights.target(x)}</div>`).join('')}
<div class="actions">${ride ? primary('A320 checkride', 'data-brief="x2"') : primary('Choose flight', 'data-go="fly"')}</div></aside>`;
}
/** The map behind the routes: it stays, only the plan on it changes. */
let mapOf = '';
function atlas(id) {
  const el = $('atlas'); el.hidden = !id; if (!id || id === mapOf) return;
  if (!el.firstChild) el.innerHTML = flights.CHART;
  mapOf = id; const { R } = flights.route(id), g = el.querySelector('.plan'), n = g.cloneNode();
  el.firstChild.setAttribute('aria-label', `Map: ${flights.nameOf(R.from)} to ${flights.nameOf(R.to)}`);
  el.querySelector('.land').classList.toggle('low', id === 'VSVH-VSKH');   // the approach from the north needs room below the navigation
  n.innerHTML = flights.plan(id); g.replaceWith(n);
}

// ---------------------------------------------------------------------------- shell
const SECONDARY = MORE.map((m) => m[0]);
function buildShell() {
  if ($('nav').dataset.built) return;
  $('nav').dataset.built = '1';
  $('nav').innerHTML = `<div class="brand">${WINGS}<span>Skyhaven<small>Flight Academy</small></span></div>
<div class="navrow" role="navigation"><button data-go="home">${ic('home')}Home</button><button data-go="lessons">${ic('lessons')}Flight School</button><button data-go="fly">${ic('fly')}Flights</button><button data-go="emergencies">${ic('emergencies')}Emergencies</button><button data-go="more" id="moreBtn" aria-controls="moreList" aria-expanded="false">${ic('menu')}More</button>
<div id="moreGroup" hidden>${MORE.map(([k, label]) => `<button data-go="${k}">${label}</button>`).join('')}</div></div>
<button class="licence" id="licence" data-go="logbook:record" aria-label="Logbook: pilot record"></button>`;
  const foot = document.createElement('div');
  foot.id = 'foot';
  foot.innerHTML = `<div id="footPlace"></div><div><kbd>Enter</kbd>Select<kbd>Tab</kbd>Navigate<span id="footBack"><kbd>Esc</kbd>Back</span></div>`;
  $('menu').appendChild(foot);
  // A06: the line from the aircraft to its label. main.js sets --ax, --ay and data-anchor on #menu.
  $('menu').insertAdjacentHTML('afterbegin', '<div id="atlas" hidden></div>');
  $('menu').insertAdjacentHTML('beforeend', '<svg id="leader" aria-hidden="true"><line/><circle r="4.5"/></svg>');
  new MutationObserver(leader).observe($('menu'), { attributes: true, attributeFilter: ['data-anchor', 'style'] });
  window.addEventListener('sky:anchor', leader);
  window.addEventListener('resize', () => { if (menuOpen()) { slot(); leader(); } });
  school.initSchool?.($('menu'));
  school.initSchool?.($('modal'));
  $('modal').insertAdjacentHTML('afterbegin', '<div id="report" role="dialog" aria-label="Investigation report" hidden></div>');
}

/** What the 3D scene behind the menu must show. */
function scene() {
  const [page, arg] = current.split(':');
  const d = { page, arg, aircraft: lastAc };
  if (page === 'setup') Object.assign(d, { page: 'fly', aircraft: sel.aircraft, wx: sel.wx, time: flyOpts().time, start: flyOpts().start });
  else if (/^(fly|daily|dispatch)$/.test(page)) Object.assign(d, { page: 'fly', aircraft: 'a320', wx: 'clear', time: 'dusk' });
  else if (page === 'logbook' && tab.logbook === 'career') Object.assign(d, { page: 'fly', aircraft: 'a320', time: 'dusk' });
  else if (page === 'multi') Object.assign(d, { aircraft: sel.aircraft, wx: sel.wx, time: sel.time, start: sel.start });
  else if (page === 'watch') Object.assign(d, { aircraft: sel.aircraft, wx: watchWx(), time: sel.time });
  else if (page === 'brief' && arg === 'free') Object.assign(d, { aircraft: sel.aircraft, wx: sel.wx, time: flyOpts().time, start: flyOpts().start });
  else if (page === 'brief') { const it = byId(arg); if (it) Object.assign(d, { aircraft: it.aircraft, wx: it.wx || 'clear', time: it.time || 'day' }); }
  else if (page === 'home') d.aircraft = store.nextStep()?.item.aircraft || (firstVisit() ? 'c172' : 'a320');
  else if (page === 'onboard') d.aircraft = 'c172';
  else if (page === 'lessons') d.aircraft = lessonState().cur.aircraft;
  else if (page === 'emergencies') d.aircraft = emState().cur?.aircraft || lastAc;
  else if (page === 'exams') d.aircraft = examCur().aircraft;
  else if (page === 'logbook' && tab.logbook === 'record') Object.assign(d, { aircraft: 'a320', time: 'dusk' });
  else if (page === 'controls' && tab.controls === 'captain') Object.assign(d, { aircraft: 'a320', time: 'day' });
  return d;
}

function countUp(root) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const el of root.querySelectorAll('[data-count]')) {
    const to = +el.dataset.count;
    const set = (v) => { el.dataset.n = Math.round(v); el.dispatchEvent(new CustomEvent('tick', { detail: v })); };   // the real text stays the final score (tests, screen readers)
    if (still || !to) { set(to); continue; }
    const t0 = performance.now();
    const step = (now) => { const k = Math.min(1, (now - t0) / 520); set(to * (1 - (1 - k) ** 3)); if (k < 1 && el.isConnected) requestAnimationFrame(step); };
    set(0); requestAnimationFrame(step);
  }
}

/** The callout line: from the point on the fuselage (viewport px) to the left end of the label rule. */
function leader() {
  const m = $('menu'), svg = $('leader'), rule = m.hasAttribute('data-anchor') && !m.classList.contains('hidden') && $('page').querySelector('.plate > div');
  const x = parseFloat(m.style.getPropertyValue('--ax')), y = parseFloat(m.style.getPropertyValue('--ay')), r = rule && rule.getBoundingClientRect();
  const on = !!r && x >= 0 && x <= innerWidth && y >= 0 && y < r.top - 8;   // a point below the rule would cross the label
  svg.classList.toggle('on', on);
  if (!on) return;
  const [line, dot] = svg.children, d = Math.hypot(r.left - x, r.top - y), k = Math.min(1, 6 / d);   // the line starts at the edge of the circle
  for (const [n, v] of [['x1', x + (r.left - x) * k], ['y1', y + (r.top - y) * k], ['x2', r.left], ['y2', r.top + .5]]) line.setAttribute(n, v.toFixed(1));
  dot.setAttribute('cx', x); dot.setAttribute('cy', y);
}
/** Pages with choices: the column is as high as its tallest tray, so nothing moves when a tray opens.
 *  When that is higher than the screen, the trays open over the rows below. */
function slot() {
  const c = $('page').querySelector('.col.slot'); if (!c) return;
  const trays = [...c.querySelectorAll('.choices, .note.box')], was = trays.map((t) => t.hidden);
  const height = () => { let m = 0; for (const t of [null, ...trays]) { if (t) t.hidden = false; m = Math.max(m, c.offsetHeight); if (t) t.hidden = true; } return m; };
  const row = c.classList.contains('spare') ? c.querySelector('.picker').offsetHeight : 0;   // room for the Scenery row of the other airport
  c.style.minHeight = ''; c.classList.remove('over');
  for (const t of trays) t.hidden = true;
  let h = height() + row;
  if (h > $('page').clientHeight - 32) { c.classList.add('over'); h = height() + row; }
  trays.forEach((t, i) => { t.hidden = was[i]; });
  c.style.minHeight = h + 'px';
}
/** The first keyboard stop of a new page: the selected row, else the main action. After a mouse click only the
 *  starting point moves there (no ring), so the next Tab lands on it and Shift+Tab goes back to the navigation. */
function land() {
  let el; for (const q of ['button.item.sel', '.flight-row.sel:not(:disabled)', '.restore .primary', '.history', '.primary', 'button.item', '.chapter [data-nav="1"]', '[role="tab"].sel', 'button']) if ((el = $('page').querySelector(q))) break;
  if (!el) return;
  if (byKey) return el.focus({ preventScroll: true });
  const a = document.createElement('span'); a.className = 'start0'; a.tabIndex = -1;
  el.before(a); a.focus({ preventScroll: true });
}
const idle = (a) => !a || a === document.body || a.className === 'start0';

export function showMenu(page = current) {
  buildShell();
  let [name, arg] = String(page).split(':');
  if (!PAGES[name]) { name = 'home'; arg = undefined; page = 'home'; }
  if (/^(logbook|fly)$/.test(name) && arg) { tab[name] = arg; arg = undefined; page = name; }   // logbook:record, fly:free
  else if (name === 'fly' && !/^(fly|setup)$/.test(current)) tab.fly = 'routes';
  if (name !== 'logbook') { eraseArmed = false; if (tab.logbook === 'all') tab.logbook = 'recent'; }
  if (name === 'more' && current.split(':')[0] !== 'more') prev = SECONDARY.includes(current.split(':')[0]) ? 'home' : current;
  const menu = $('menu'), pg = $('page');
  const fresh = shown !== page || menu.classList.contains('hidden');
  if (fresh) { openPick = ''; connectOpen = false; step = 0; duty.fix = 0; if (page === 'dispatch:daily') shownDay = dailyFlight(new Date()).date; }
  current = page;
  menu.classList.remove('hidden');
  const navKey = page === 'brief:free' || /^(setup|daily|dispatch)$/.test(name) ? 'fly' : name === 'brief' ? { lesson: 'lessons', exam: 'more', emergency: 'emergencies' }[kindOf(byId(arg) || EXAMS[0])] : name === 'onboard' ? 'lessons' : SECONDARY.includes(name) ? 'more' : name;
  for (const b of $('nav').querySelectorAll('.navrow > button')) { const on = b.dataset.go === navKey; b.classList.toggle('sel', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  $('moreBtn').setAttribute('aria-expanded', name === 'more');
  $('licence').innerHTML = `${ic('logbook')}<span>Logbook<strong>Pilot record</strong></span>`;
  $('footBack').hidden = name === 'home';
  const d = scene();
  lastAc = d.aircraft;
  const html = PAGES[name](arg);
  menu.dataset.page = name;
  menu.toggleAttribute('data-wide', html.startsWith('<section class="col wide'));
  menu.classList.toggle('paper', name === 'dispatch' || name === 'logbook' && tab.logbook === 'career');
  atlas(name === 'daily' ? dailyFlight(new Date()).routeId : name === 'fly' && tab.fly !== 'free' ? duty.route : '');
  const at = fresh ? null : pg.querySelector('.histories, .group-pop')?.scrollTop;
  pg.innerHTML = html;
  if (at) { const l = pg.querySelector('.histories, .group-pop'); if (l) l.scrollTop = at; }
  pg.classList.remove('enter');
  const real = /^(setup|brief:free)$/.test(page) && flyOpts().real;
  $('footPlace').innerHTML = name === 'daily' ? `${ic('calendar')}Flight of the day` : name === 'fly' && tab.fly === 'free' ? 'Skyhaven International &nbsp; / &nbsp; VSKH' : name === 'logbook' && tab.logbook === 'career' ? 'Skyhaven Flight Academy'
    : name === 'fly' ? `<kbd>↑</kbd><kbd>↓</kbd>Choose route${tab.fly === 'routes' ? '<s></s><kbd>D</kbd>Flight of the day' : ''}` : `${ic('pin')}${real ? 'Innsbruck Airport' : 'Skyhaven International'} ${mono(real ? 'LOWI' : 'VSKH')}<s></s>${ic('runway')}Runway ${mono(real ? '26' : '09')}`;
  slot(); leader();
  if (fresh) { void pg.offsetWidth; pg.classList.add('enter'); land(); }
  shown = page;
  window.dispatchEvent(new CustomEvent('sky:menu', { detail: d }));
}
export const hideMenu = () => { $('menu').classList.add('hidden'); shown = ''; };
export const menuOpen = () => !$('menu').classList.contains('hidden');

const refocus = (q) => { const e = $('page').querySelector(q); e?.focus({ preventScroll: true }); return e; };
function finishOnboard() { store.data.onboard = { done: true }; store.save(); ob.step = 1; }
function startItem(it) {
  store.data.seen = true; store.save();
  onStart({ mode: kindOf(it), id: it.id, aircraft: it.aircraft, wx: it.wx || 'clear', time: it.time || 'day' });
}
function onboardClick(act) {
  if (act === 'next') return showMenu('onboard:' + (ob.step + 1));
  if (act === 'back') return showMenu('onboard:' + (ob.step - 1));
  finishOnboard();              // skip and start: both go to lesson 1 at once
  startItem(byId('l1'));
}
/** Select a list row. The plot, the aircraft callout and the scene follow it. */
function pickRow(b) {
  const it = byId(b.dataset.brief), kind = it && kindOf(it);
  if (!it || pick[kind] === it.id && b.classList.contains('sel')) return;
  pick[kind] = it.id;
  showMenu(current);
  refocus(`.item[data-brief="${it.id}"]`);
}
/** Selects a route or a free flight: the map, the weather and the buttons follow. */
function pickRoute(b) {
  const [key, v] = b.dataset.route ? ['route', b.dataset.route] : ['local', b.dataset.local]; if (duty[key] === v && b.classList.contains('sel')) return;
  duty[key] = v; showMenu(current); refocus(`[data-${key}="${v}"]`);
}
/** "Set up flight": the options of today, with the start that fits the selected row. */
function openLocal() {
  sel.airport = duty.local === 'LOWI' ? 'LOWI' : 'SKYHAVEN'; if (duty.local === 'circuits') Object.assign(sel, { aircraft: 'c172', start: 'runway' });
  showMenu('setup');
}
/** Emergencies: another page. Its first row is selected. */
function turnPage(d, focus) {
  const { list, page, pages } = emState(), to = Math.max(0, Math.min(pages - 1, page + d)); if (to === page) return;
  pick.emergency = list[to * PAGE].id; showMenu(current);
  refocus(`${focus}:not(:disabled)`) || refocus('[data-turn]:not(:disabled)');
}
/** Esc inside the menu: one step back. */
function goBack() {
  const [name, arg] = current.split(':');
  if (current === 'brief:free') return showMenu('setup');
  if (name === 'setup') return showMenu('fly:free');
  if (name === 'daily') return showMenu('fly:routes');
  if (name === 'dispatch') return showMenu(arg === 'daily' ? 'daily' : 'fly:routes');
  if (openPick) { const g = openPick; openPick = ''; showMenu(current); return refocus(`[data-pick="${g}"]`); }
  if (connectOpen) { connectOpen = false; showMenu(current); return refocus('[data-connect]'); }
  if (name === 'onboard') return ob.step > 1 ? showMenu('onboard:' + (ob.step - 1)) : showMenu('home');
  if (name === 'brief') return showMenu({ lesson: 'lessons', exam: 'exams', emergency: 'emergencies' }[kindOf(byId(arg))]);
  if (name === 'school' && arg) return showMenu('school');
  if (name === 'logbook' && tab.logbook === 'all') { tab.logbook = 'recent'; showMenu(current); return refocus('[data-tab="logbook:recent"]'); }
  if (name === 'more') return showMenu(prev);
  if (name !== 'home') showMenu(SECONDARY.includes(name) ? 'more' : 'home');
}
let sheetFrom = null;
/** The side sheet of pause and debrief. While it is open the rest of the dialog is inert and the focus stays in it. */
function sheet(open, from) {
  const el = $('modalBox').querySelector('.sheet');
  if (!el || el.classList.contains('open') === open) return false;
  el.classList.toggle('open', open); el.inert = !open;
  for (const e of el.parentElement.children) if (e !== el) e.inert = open || !!rep;
  $('report').inert = open;
  for (const b of $('modal').querySelectorAll('[data-toggle][aria-expanded]')) b.setAttribute('aria-expanded', open);
  if (open) { sheetFrom = from; el.querySelector('[data-toggle]').focus({ preventScroll: true }); } else sheetFrom?.focus({ preventScroll: true });
  return true;
}

// ---------------------------------------------------------------------------- the investigation report
// One surface over the debrief and over the logbook. rep = what it shows now; null = closed.
let rep = null, shownReport = null, modalAct = () => {};
const REP_TABS = [['summary', 'Summary'], ['timeline', 'Timeline'], ['review', 'Captain review']], EVENT_ROWS = 8;
const badge = (v) => `<span class="badge">${esc(v.cls)}</span>`;
const small = (label, value) => `<div><small>${label}</small><strong>${esc(value)}</strong></div>`;
const repTag = (v) => tag(`Investigation report${SL}${v.short}`);
const REPORT = {
  summary: (v) => [`<div class="rhead">${repTag(v)}${badge(v)}</div><h1>${esc(v.title).replace(' and fire', '<br>and fire')}</h1><p>${esc(v.human)}</p>
${v.total ? `<div class="manifest"><b>${v.total}</b> on board <span>${v.manifest.join(SL)}</span></div>` : ''}
${v.counts.length ? `<div class="counts">${v.counts.map(([a, b]) => small(a, b)).join('')}</div>` : ''}
<small>${v.causeLabel}</small><p>${esc(v.cause)}</p><div class="licline"><small>Licence action</small><strong class="${v.licence.tone}">${v.licence.label}</strong></div>`,
  `<div class="drawing"><small>${v.name}</small>${v.drawing}</div><div class="facts">${v.damage ? small('Damage', v.damage) : ''}${v.old ? '' : small('Fire', v.fire) + small('Evacuation', v.evacuation)}</div>`],
  timeline(v) {
    const n = v.events.length, e = v.events[rep.ev], last = n - 1, turn = (d, i, label, off) => `<button class="ghost" data-turn="${d}" aria-label="${label}"${off ? ' disabled' : ''}>${ic(i)}</button>`;
    rep.top = Math.max(0, Math.min(rep.top, rep.ev, n - EVENT_ROWS), rep.ev - EVENT_ROWS + 1);   // the window follows the selection
    return [`${repTag(v)}<h1>Timeline</h1><div class="events${n >= EVENT_ROWS ? ' full' : ''}" role="listbox" aria-label="Events">${v.events.slice(rep.top, rep.top + EVENT_ROWS).map((x, k) => { const i = k + rep.top, on = i === rep.ev; return `<button class="moment${on ? ' active' : ''}" role="option" data-moment="${i}" aria-selected="${on}" aria-setsize="${n}" aria-posinset="${i + 1}" tabindex="${on ? 0 : -1}"><time>${x.clock}</time><i></i><span>${esc(x.label)}</span></button>`; }).join('')}</div>`,
      `<div class="timehead">${badge(v)}<b class="mono">${two(rep.ev + 1)} / ${two(n)}</b></div><div class="profile-grid">${profile(v.aircraft).replace('<svg', `<svg style="transform:${v.pitch < -5 ? `rotate(${Math.max(-40, v.pitch)}deg) scale(${(1 / (1 - Math.sin(Math.max(-40, v.pitch) * Math.PI / 180))).toFixed(2)})` : 'none'}"`)}</div><div aria-live="polite"><small>${e.clock}</small><h2>${esc(e.title)}</h2><p>${esc(e.text)}</p></div><div class="seek">${turn(-1, 'left', 'Previous event', !rep.ev)}<div${n > 20 ? ' class="many"' : ''}>${v.events.map((_, i) => `<i${i <= rep.ev ? ' class="past"' : ''}></i>`).join('')}</div>${turn(1, 'right', 'Next event', rep.ev === last)}</div>`];
  },
  review(v) {
    // one finding of each group first. "More" shows all of one group, and that group alone, so the panel always fits
    const group = (key, label, items, first) => { if (rep.more && rep.more !== key) return ''; const all = rep.more === key, rest = items.length > first; return `<small>${label}${rest ? `<button class="more" data-more="${key}" aria-expanded="${all}" aria-label="${all ? 'Less' : 'More'}: ${label.toLowerCase()}">${all ? 'Less' : 'More'}</button>` : ''}</small>${(all ? items : items.slice(0, first)).map((t) => `<p>${esc(t)}</p>`).join('')}`; };
    const all = rep.more === 'trained', lines = all ? v.trained : v.trained.slice(0, 3);
    return [`${repTag(v)}<h1>Captain duties</h1>${v.duties.length ? v.duties.map((d) => `<div class="duty ${d.done ? 'checked' : 'missed'}">${ic(d.done ? 'check' : 'off')}${esc(d.label)}<b>${d.done ? 'Done' : 'Missed'}</b></div>`).join('') : '<p>No duties applied to this flight.</p>'}`,
      `<div class="review" tabindex="-1">${badge(v)}${rep.more && !all ? '' : `<h2>What a trained crew does${v.trained.length > 3 ? `<button class="more" data-more="trained" aria-expanded="${all}" aria-label="${all ? 'Less' : 'More'}: what a trained crew does">${all ? 'Less' : 'More'}</button>` : ''}</h2>${lines.map((t, i) => `<p><b class="mono">${two(i + 1)}</b>${esc(t)}</p>`).join('')}`}
${group('factors', 'Contributing factors', v.factors.length ? v.factors : ['None recorded.'], 1)}${v.survival.length ? group('survival', 'Survival', v.survival, 1) : ''}${rep.more ? '' : `<small>${v.licence.label}</small><p>${v.licence.text}</p>`}</div>`];
  },
};
/** The front page of a route flight. The other tabs are the investigation report of the same flight. */
function resultPage(r) {
  const w = flights.resultWords(r), R = flights.route(r.routeId).R, jet = R.type === 'a320', t = r.touch, u = (v, unit) => (v === undefined ? '—' : `${v}${unit}`), line = (a, b) => `<div class="pair"><span>${a}</span><b>${b}</b></div>`, worst = [...r.why].sort((a, b) => b.pts - a.pts)[0];
  const sky = [R.from, r.to, r.diverted ? 'Diverted' : `RWY ${flights.runwayName(r.to)}`].join(SL), low = r.grade !== null && r.grade < 55 ? ' low' : '';
  const acts = `${plain('Flight details', 'data-toggle aria-expanded="false"')}${rep.v ? ghost('Investigation report', 'data-investigate') : ''}${w.rough && rep.v ? primary('Review approach', 'data-approach') : primary('Career', 'data-career')}`;
  return `${rails(`Debrief &nbsp; / &nbsp; ${flights.CALL(r.routeId)}${r.daily ? ' &nbsp; / &nbsp; Daily' : r.training ? ' &nbsp; / &nbsp; Training' : ''}`, rep.back?.closest?.('.career') ? 'Career' : 'Flights', 'data-close', acts, `
<main><section>${tag(sky)}<h1>${w.title}</h1><p>${esc(w.lead)}</p>
<div class="route-score"><div class="dial"><svg viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="72" pathLength="100"/><circle class="arc" cx="80" cy="80" r="72" pathLength="100" stroke-dasharray="${r.score} 100"/></svg><b class="mono">${r.score}</b><small>/ 100</small></div><div><small>Flight score</small><h3>${w.status}</h3><span>${r.blockMin.toFixed(1)} min on duty</span></div></div>
${line('Examiner', `${r.exam} / 100`)}${line('Passenger comfort', `${r.comfort} / 100`)}${line('Fuel at touchdown', `${r.fuel.toLocaleString('en-US', { maximumFractionDigits: jet ? 0 : 1 })} kg`)}${line('Schedule', w.schedule)}</section>
<aside class="planbox${low}">${t && r.grade !== null ? `<div class="grade"><span>${r.letter}</span><div><small>Landing grade</small><h3>${r.grade} / 100</h3></div>${profile(R.type)}</div>${flights.touchdown(t, r.to)}
<div class="landing-facts">${data2('Vertical speed', `${Math.round(t.fpm)} fpm`)}${data2('Centreline', `${Math.abs(t.dev).toFixed(1)} m`)}${data2('Touchdown', `${Math.round(t.fromThr)} m`)}${data2('Speed', `${Math.round(t.kt)} kt`)}${data2('Bank', `${Math.abs(t.roll).toFixed(1)}°`)}${data2('Bounces', u(t.bounces, ''))}</div>
<div class="deduct">${worst ? `−${worst.pts} &nbsp; ${flights.partOf(worst.text)}` : `${ic('check')}No landing deductions`}</div>` : `<div class="grade none"><span>—</span><div><small>Landing grade</small><h3>No touchdown data</h3></div>${profile(R.type)}</div>`}</aside></main>`)}`;
}
/** The side sheet "Flight details" of a route. d: the debrief of the flight that ended now; without it the saved numbers. */
function routeDetails(r, d) {
  const list = r.why.map((x) => `<li class="err">${ic('off')}<span>${esc(x.text.replace(/^./, (c) => c.toUpperCase()))}.</span>${mono(`−${x.pts}`)}</li>`).join('') || `<li class="g">${ic('check')}<span>No landing deductions.</span></li>`;
  const stats = d?.stats || [['Flight', `${flights.CALL(r.routeId)}, ${r.date.replace('T', ' ')}`], ['Time', `${r.blockMin.toFixed(1)} min`], ['Class', r.class.replace(/^./, (c) => c.toUpperCase())]];
  const err = d?.items?.length ? `<h3>Errors${mono(d.items.length)}</h3><ul>${d.items.map((i) => `<li class="${i.critical ? 'crit' : 'err'}">${mono(mmss(i.t))}<span>${esc(i.text)}</span>${mono(`−${i.pts}`)}</li>`).join('')}</ul>` : '';
  const good = d?.good?.length ? `<h3>Good${mono(d.good.length)}</h3><ul>${d.good.map((g) => `<li class="g">${ic('check')}<span>${esc(g)}</span></li>`).join('')}</ul>` : '';
  return `<div class="md debrief recap" data-cls="${esc(r.class)}">${sheetHTML('Flight details', mono(`${r.score} / 100`), `<h3>Landing${mono(r.grade === null ? '—' : `${r.letter} ${r.grade}`)}</h3><ul>${list}</ul><h3>Passenger comfort${mono(r.comfort)}</h3><p>${flights.comfortWhy(r)}</p>${err}${good}<dl class="more-facts">${stats.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>`)}</div>`;
}
/** The touchdown in the timeline of the report. */
const touchEvent = (v) => { const i = v.events.findLastIndex((e) => /touch|landing at|hard landing/i.test(`${e.label} ${e.raw || ''}`)); return i < 0 ? v.main || 0 : i; };
function paintReport(focus, enter) {
  if (rep.tab === 'result') {
    const el = $('report'), w = flights.resultWords(rep.result); el.className = `front${w.rough ? ' rough' : ''}`; el.setAttribute('aria-label', 'Flight result');
    el.innerHTML = resultPage(rep.result).replace('<main>', enter ? '<main class="enter">' : '<main>');
    return el.querySelector(focus || 'none')?.focus({ preventScroll: true });
  }
  $('report').setAttribute('aria-label', 'Investigation report');
  const v = rep.v, el = $('report'), [left, right] = REPORT[rep.tab](v), i = REP_TABS.findIndex((t) => t[0] === rep.tab), next = v.old ? null : REP_TABS[i + 1];
  el.className = `${v.mark} ${rep.tab}`;
  el.innerHTML = `<header><div class="brand">${WINGS}<span>Skyhaven<small>Flight safety</small></span></div>${v.old ? '' : tabs('report', rep.tab, REP_TABS)}<button class="backlink" data-close>${ic('left')}${rep.from === 'debrief' || rep.result ? 'Debrief' : 'Pilot record'}</button></header>
<main${enter ? ' class="enter"' : ''}><section>${left}</section><aside>${right}</aside></main>
<footer><div><kbd>Esc</kbd> Back <kbd>Tab</kbd> Navigate</div><div>${rep.details ? '<button class="plain" data-toggle aria-expanded="false">Flight details</button>' : ''}${next ? primary(i ? next[1] : 'View timeline', `data-next="${next[0]}"`) : primary('Pilot record', 'data-record')}</div></footer>`;
  if (focus) (el.querySelector(focus + ':not(:disabled)') || el.querySelector('.moment.active, .tabs .sel, .backlink'))?.focus({ preventScroll: true });
}
/** v: a view of src/report.js. from: 'debrief' (with the sheet of the flight details) or 'record'. back: the button that gets the focus again. */
function openReport(v, from, back, result) {
  buildShell();
  $('report').inert = false;   // a flight that was started from the open details sheet leaves it locked
  rep = { v, from, back, result, tab: result ? 'result' : 'summary', ev: v?.main || 0, top: 0, more: '', details: from === 'debrief' || !!result };
  if (from === 'record') { $('modalBox').innerHTML = result ? routeDetails(result) : ''; $('modalBox').onclick = (ev) => { if (ev.target.closest('[data-toggle]') || !ev.target.closest('.sheet')) sheet(false); }; $('modal').classList.add('open'); $('menu').inert = true; }
  else for (const e of $('modalBox').querySelector('.sheet').parentElement.children) e.inert = true;
  $('modal').classList.add('reporting'); $('report').hidden = false;
  paintReport(result ? from === 'record' && '.primary' : '.tabs .sel', true);   // after a flight nothing has the focus, so that a held key cannot leave the page
}
function closeReport() {
  if (!rep) return false;
  const { from, back } = rep; rep = null;
  $('modal').classList.remove('reporting'); $('report').hidden = true; $('report').innerHTML = ''; $('menu').inert = false;
  if (from === 'record') $('modal').classList.remove('open');
  else for (const e of $('modalBox').querySelector('.sheet')?.parentElement.children || []) e.inert = e.classList.contains('sheet');
  back?.focus({ preventScroll: true });
  return true;
}
/** Esc and the back button: from the report to the result, from the result to Flights (after a flight) or to the page below. */
function backReport() {
  if (rep?.result && rep.tab !== 'result') { rep.tab = 'result'; paintReport('[data-investigate]', true); return true; }
  if (rep?.result && rep.from === 'debrief') { leaveTo('fly:routes'); return true; }
  return closeReport();
}
/** Debrief: leave the flight and open a menu page. */
function leaveTo(page) { closeReport(); modalAct('menu'); showMenu(page); }
function toRecord(page = 'record') {
  if (rep?.from !== 'record') return leaveTo('logbook:' + page);
  closeReport(); if (current !== 'logbook' || tab.logbook !== page) showMenu('logbook:' + page);
}
function reportTab(t, focus) { rep.tab = t; rep.more = ''; paintReport(focus, true); }
function pickEvent(i, focus) { rep.ev = Math.max(0, Math.min(rep.v.events.length - 1, i)); paintReport(focus); }
function reportClick(b) {
  const d = b.dataset;
  if ('close' in d) return backReport();
  if ('career' in d) return toRecord('career');
  if ('investigate' in d) return reportTab('summary', '.tabs .sel');
  if ('approach' in d) { rep.ev = touchEvent(rep.v); return reportTab('timeline', '.moment.active'); }
  if ('record' in d) return toRecord();
  if ('toggle' in d) return sheet(true, b);
  if (d.next) return reportTab(d.next, '.tabs .sel');
  if (d.tab) return reportTab(d.tab.split(':')[1], '.tabs .sel');
  if (d.moment) return pickEvent(+d.moment, '.moment.active');
  if (d.turn) return pickEvent(rep.ev + +d.turn, `[data-turn="${d.turn}"]`);
  if (d.more) { rep.more = rep.more === d.more ? '' : d.more; paintReport(`[data-more="${d.more}"]`); }
}
/** Arrows inside a group of buttons with one Tab stop: tabs, levels, the group list, safety events. True = the key was used. */
function rove(code, a) {
  const g = a?.closest?.('[role="tablist"], .levels, .group-pop, .histories'); if (!g) return false;
  const flat = g.matches('[role="tablist"], .levels'), d = { [flat ? 'ArrowRight' : 'ArrowDown']: 1, [flat ? 'ArrowLeft' : 'ArrowUp']: -1 }[code], list = [...g.querySelectorAll('button')], i = list.indexOf(a);
  const to = d ? list[Math.max(0, Math.min(list.length - 1, i + d))] : code === 'Home' ? list[0] : code === 'End' ? list.at(-1) : null;
  if (!to) return false;
  if (to === a) return true;
  if (flat) to.click();   // tabs and levels change at once
  else { for (const b of list) b.tabIndex = b === to ? 0 : -1; to.focus(); to.scrollIntoView({ block: 'nearest' }); }
  return true;
}

export function initMenu(startFn) {
  onStart = startFn;
  buildShell();
  window.addEventListener('sky:realworld', () => { if (menuOpen() && /^(fly|setup)$/.test(current)) { showMenu(current); land(); } });   // now it is known if Innsbruck can be offered
  const menu = $('menu');
  menu.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (openPick === 'group' && !ev.target.closest('.filters')) { openPick = ''; showMenu(current); return refocus('[data-pick="group"]'); }   // a click beside the group list closes it
    if (!b || !menu.contains(b)) return;
    const d = b.dataset;
    if ('group' in d) { em.group = d.group; pick.emergency = ''; openPick = ''; showMenu(current); return refocus('[data-pick="group"]'); }
    if (d.level) { em.level = +d.level; pick.emergency = ''; openPick = ''; showMenu(current); return refocus('.lev.sel'); }
    if ('clear' in d) { em.group = ''; em.level = 0; pick.emergency = ''; showMenu(current); return refocus('[data-pick="group"]'); }
    if (d.turn) return turnPage(+d.turn, `[data-turn="${d.turn}"]`);
    if (d.rating) { rating = d.rating; showMenu(current); return refocus(`[data-rating="${d.rating}"]`); }
    if (d.fly) return startItem(byId(d.fly));
    if (d.route) { if (ev.detail && !b.classList.contains('sel')) return pickRoute(b); duty.route = d.route; return tab.fly === 'watch' ? $('page').querySelector('.primary').click() : showMenu('dispatch:' + d.route); }
    if (d.local) { if (ev.detail && !b.classList.contains('sel')) return pickRoute(b); duty.local = d.local; return openLocal(); }
    if ('localGo' in d) return openLocal();
    if (d.fuel) return stepFuel(+d.fuel);
    if (d.result) return showResult(d.result, b);
    if (d.event) { const S = safetyOf(store.data), e = S.events[+d.event], r = S.reports.find((x) => x.id && x.id === e.id); for (const x of $('page').querySelectorAll('.history')) x.tabIndex = x === b ? 0 : -1; return openReport(r ? reportView(r) : oldEventView(e), 'record', b); }
    if (d.ob) return onboardClick(d.ob);
    if (d.go) {
      return showMenu(d.go);   // an unfinished first-flight intro keeps its step. Only Skip and Start finish it
    }
    if (d.step) { step += +d.step; showMenu(current); const x = $('page').querySelector(`[data-step="${d.step}"]`); return (x.disabled ? $('page').querySelector('[data-step]:not(:disabled)') : x)?.focus({ preventScroll: true }); }
    if (d.brief) {
      // A mouse click on a row selects it first. A second click, Enter, or the amber button opens the briefing.
      if (b.classList.contains('item') && ev.detail && !b.classList.contains('sel')) return pickRow(b);
      return showMenu('brief:' + d.brief);
    }
    if (d.tab) { const [g, v] = d.tab.split(':'); tab[g] = v; showMenu(current); return refocus(`[data-tab="${d.tab}"]`) || refocus('[data-tab], [data-go="more"]'); }
    if (d.pick) { openPick = openPick === d.pick ? '' : d.pick; connectOpen = false; showMenu(current); return (openPick === 'group' && refocus('.group-pop .sel')) || refocus(`[data-pick="${d.pick}"]`); }
    if ('connect' in d) { connectOpen = !connectOpen; openPick = ''; showMenu(current); return refocus('[data-connect]'); }
    if (d.opt) {
      sel[d.opt] = d.opt === 'randomFail' ? !!d.v : d.v;
      openPick = '';   // a choice closes the tray, and the focus goes back to the value
      showMenu(current);
      return refocus(d.dir ? `[data-opt="${d.opt}"][data-dir="${d.dir}"]` : d.opt === 'aircraft' ? `[data-opt="aircraft"][data-v="${d.v}"]` : `[data-pick="${d.opt}"]`);
    }
    if (d.chapterDone) return b.dispatchEvent(new CustomEvent('sky:chapter-done', { bubbles: true, detail: { id: d.chapterDone } }));
    if (d.reset) {
      if (d.reset === 'yes') store.reset();
      eraseArmed = d.reset === 'arm';
      showMenu('logbook');
      return refocus(eraseArmed ? '[data-reset="no"]' : '[data-reset="arm"]');
    }
    if (d.start === 'route') return startRoute();
    if (d.start === 'watch-route') { store.data.seen = true; store.save(); return onStart({ mode: 'watch', route: duty.route }); }
    if (d.start) {
      const mode = d.start;
      if (mode === 'lesson' || mode === 'emergency' || mode === 'exam') return startItem(byId(d.id));
      store.data.seen = true;
      if (mode === 'multi') store.data.name = ($('mpName').value || 'Pilot').trim().slice(0, 16);
      store.save();
      const free = mode === 'free', o = flyOpts(), pax = free ? reserve(sel.aircraft) : undefined;
      if (free) delete seats[sel.aircraft];   // the next flight gets other passengers
      return onStart({ mode, aircraft: sel.aircraft, wx: mode === 'watch' ? watchWx() : sel.wx, time: free ? o.time : sel.time, start: free ? o.start : 'cold', airport: free && o.real ? 'LOWI' : 'SKYHAVEN', realQuality: sel.realQuality, randomFail: free && sel.randomFail, pax, name: store.data.name });
    }
  });
  menu.addEventListener('click', (ev) => {   // a click on the elevation diagram: the nearest point
    const el = ev.target.closest('.ofp'); if (!el) return;
    const b = el.getBoundingClientRect(), x = (ev.clientX - b.left) / b.width * 640, xs = flights.fixX(dispatchOf(current.split(':')[1]).routeId);
    pickFix(xs.reduce((k, v, i) => (Math.abs(v - x) < Math.abs(xs[k] - x) ? i : k), 0));
  });
  menu.addEventListener('focusout', (ev) => { if (ev.target.matches?.('.ofp') && duty.fix) pickFix(0); });
  menu.addEventListener('input', (ev) => { if (ev.target.id === 'mpName') { store.data.name = ev.target.value.trim().slice(0, 16); store.save(); } });
  menu.addEventListener('sky:chapter-done', (ev) => {
    const id = ev.detail?.id || ev.target.closest?.('[data-chapter-host]')?.dataset.chapterHost;
    if (!id || !SCHOOL.some((c) => c.id === id)) return;
    store.data.school[id] = true; store.save();
    $('chapterOk')?.classList.add('on');
    const nx = $('chapterNext'); if (nx) nx.firstChild.textContent = nx.dataset.done;
  });
  // main.js (on window) cancels Tab, Space and the arrows for the flight. The menu, the pause and the debrief need them,
  // so these keys stop at the document while one of them is on screen. Keys sent to window are not touched.
  document.addEventListener('keydown', (ev) => { if ((menuOpen() || modalOpen()) && /^(Tab|Space|Arrow)/.test(ev.code)) ev.stopPropagation(); });
  window.addEventListener('keydown', () => { byKey = true; }, true);
  window.addEventListener('pointerdown', () => { byKey = false; }, true);
  // Keys of the menu and of the pause and debrief screens. With no menu and no modal on screen this does nothing.
  window.addEventListener('keydown', (ev) => {
    const inModal = modalOpen(), inMenu = menuOpen() && !inModal;
    if (!inModal && !inMenu) return;
    const code = ev.code || ev.key, a = document.activeElement;
    if (ev.target.tagName === 'INPUT') { if (code === 'Escape') ev.target.blur(); return; }
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (inModal) {
      if (code === 'Escape' && (sheet(false) || backReport())) ev.stopImmediatePropagation();   // Esc closes the sheet first, then the report, then resumes
      if (ev.repeat && /^(Enter|Space)$/.test(code)) return ev.preventDefault();   // a key that was held in the flight must not press a button here
      if (rep && !$('report').inert) {
        const n = { ArrowUp: -1, ArrowDown: 1, Home: -1e4, End: 1e4 }[code];
        if (rove(code, a)) return ev.preventDefault();
        if (n && rep.tab === 'timeline') { ev.preventDefault(); return pickEvent(rep.ev + n, '.moment.active'); }
      }
      if (code === 'Tab') {
        const f = [...$('modal').querySelectorAll('button, summary, [tabindex="0"]')].filter((e) => !e.disabled && e.tabIndex >= 0 && !e.closest('[inert], [hidden]'));
        const i = f.indexOf(a);
        ev.preventDefault();
        f[i < 0 ? (ev.shiftKey ? f.length - 1 : 0) : (i + (ev.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
      }
      return;
    }
    if (code === 'Escape') return goBack();
    if (code === 'Enter' && ev.repeat) return ev.preventDefault();   // a held Enter must not run through the pages into a flight
    if (code === 'Enter' && idle(a)) return $('page').querySelector('.primary')?.click();
    if (current.startsWith('onboard')) for (const k of $('page').querySelectorAll('kbd[data-k]')) k.classList.toggle('pressed', k.dataset.k === code);
    if (rove(code, a)) return ev.preventDefault();
    if ((code === 'PageDown' || code === 'PageUp') && current === 'emergencies' && !openPick) { ev.preventDefault(); return turnPage(code === 'PageDown' ? 1 : -1, '.item.sel'); }
    if (code === 'KeyD' && current === 'fly' && tab.fly === 'routes') return showMenu('daily');
    if (a?.matches?.('.ofp') && /^(Arrow(Left|Right)|Home|End)$/.test(code)) { ev.preventDefault(); return pickFix({ ArrowLeft: duty.fix - 1, ArrowRight: duty.fix + 1, Home: 0, End: 99 }[code]); }
    if (code === 'ArrowDown' || code === 'ArrowUp') {
      const rows = [...$('page').querySelectorAll('button.item, .flight-row:not(:disabled)')];
      if (!rows.length) return;
      const i = rows.includes(a) ? rows.indexOf(a) : rows.findIndex((r) => r.classList.contains('sel'));
      const to = rows[Math.max(0, Math.min(rows.length - 1, i + (code === 'ArrowDown' ? 1 : -1)))];
      ev.preventDefault();
      to.focus();
      if (to.dataset.brief) pickRow(to); else if (to.matches('.flight-row')) pickRoute(to);
    }
    if ((code === 'ArrowLeft' || code === 'ArrowRight') && a?.closest?.('.picker')) { ev.preventDefault(); a.closest('.picker').querySelector(`[data-dir="${code === 'ArrowLeft' ? 'prev' : 'next'}"]`).click(); }
    else if ((code === 'ArrowLeft' || code === 'ArrowRight') && current.startsWith('brief')) $('page').querySelector(`[data-step="${code === 'ArrowLeft' ? -1 : 1}"]:not(:disabled)`)?.click();
  }, true);
  window.addEventListener('keyup', (ev) => {
    if (!menuOpen() || modalOpen()) return;
    for (const k of $('page').querySelectorAll('kbd.pressed')) k.classList.remove('pressed');
    const a = document.activeElement;
    if (ev.code === 'Tab' && a?.matches?.('#page button.item[data-brief]')) pickRow(a); else if (ev.code === 'Tab' && a?.matches?.('.flight-row')) pickRoute(a);   // keyboard focus selects the row
  });
}

// ---------------------------------------------------------------------------- pause and debrief
export function showModal(html, onClick) {
  buildShell();
  const box = $('modalBox');
  closeReport(); modalAct = onClick;
  box.innerHTML = html;
  $('modal').classList.add('open');
  box.onclick = (ev) => {
    const b = ev.target.closest('button');
    if (!b) { if (!ev.target.closest('.sheet')) sheet(false); return; }   // a click beside the open sheet closes it
    if ('toggle' in b.dataset) return sheet(!box.querySelector('.sheet').classList.contains('open'), b);
    if ('report' in b.dataset) return openReport(reportView(shownReport), 'debrief', b);
    if (b.dataset.fly) return startItem(byId(b.dataset.fly));
    if (b.dataset.to) return leaveTo(b.dataset.to);
    if (!b.dataset.act) return;
    onClick(b.dataset.act);
    if (b.dataset.act === 'menu' && menuOpen() && current !== 'home') showMenu('home');   // "Main menu" is Home
  };
  const arcEl = box.querySelector('.dial .arc');
  if (arcEl) box.querySelector('.dial [data-count]').addEventListener('tick', (ev) => arcEl.setAttribute('stroke-dasharray', `${ev.detail.toFixed(2)} 100`));
  countUp(box);
  $('report').onclick = (ev) => { const b = ev.target.closest('button'); if (b) reportClick(b); };
  if (front) { const f = front; front = null; return openReport(f.report ? reportView(f.report) : null, 'debrief', null, f.route); }   // a completed route: the result page stands over the debrief
  box.querySelector('[data-act="resume"], .loss [data-report]')?.focus({ preventScroll: true });   // pause: Resume. Accident: the report. Another debrief: no focus, so a held key cannot skip it
}
export const closeModal = () => { closeReport(); $('modal').classList.remove('open'); };
export const modalOpen = () => $('modal').classList.contains('open');

const mmss = (t) => `${two(Math.floor(t / 60))}:${two(Math.floor(t % 60))}`;
const sheetHTML = (title, right, body, foot = '') => `<aside class="sheet" inert><div class="cap"><span>${title}</span>${right}<button class="plain" data-toggle aria-label="Close ${title.toLowerCase()}">Close</button></div><div class="sheet-body" tabindex="0">${body}</div>${foot}</aside>`;

let front = null;         // the route result that the next modal shows first
/** r: { title, grade, pass, score, text, items, good, tasks:[{text, ok}], stats:[[label, value]], next, report, route: routeRecord() of career.js } */
export function debriefHTML(r) {
  front = null;
  if (r.route && fronted(r.route)) { front = r; return routeDetails(r.route, r); }
  const crash = /ACCIDENT/.test(r.grade || ''), mood = crash ? 'crash' : r.pass ? 'pass' : 'fail';
  const [head, sub] = String(r.grade || '').split(/\s+[—-]\s+/), title = plainTitle(r.title);
  // The cause first, in two short sentences. The rest of the words go to the flight details.
  const worst = [...(r.items || [])].sort((a, b) => !!b.critical - !!a.critical || b.pts - a.pts)[0];
  const text = String(r.text || '').replace(/\s*Read the errors below[\s\S]*$/, '') || (!r.pass && worst?.text) || '';
  const [lead = '', ...talk] = (() => { const t = sentences(text), k = t.length > 1 && `${t[0]} ${t[1]}`.split(/\s+/).length <= 14 ? 2 : 1; return [t.slice(0, k).join(' '), ...blocks(t.slice(k).join(' '))]; })();
  const low = (t) => (t ? t.charAt(0) + t.slice(1).toLowerCase() : '');
  const dial = r.score == null ? '' : `<div class="dial"><svg viewBox="0 0 160 160" aria-hidden="true"><circle cx="80" cy="80" r="72" pathLength="100"/><circle class="arc" cx="80" cy="80" r="72" pathLength="100" stroke-dasharray="${r.score} 100"/></svg><b class="mono" data-count="${r.score}" data-n="${r.score}"><span>${r.score}</span></b><small>/ 100</small></div>`;
  const sec = (label, n, body) => `<h3>${label}${mono(n)}</h3><ul>${body}</ul>`;
  const n = (r.items?.length || 0), stats = [...(!r.pass && r.score != null ? [['Flight score', `${r.score} / 100`]] : []), ...(r.stats || [])];
  const details = `${stats.length ? `<dl>${stats.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>` : ''}
${talk.length ? `<h3>Instructor</h3>${talk.map((t) => `<p>${esc(t)}</p>`).join('')}` : ''}
${r.tasks?.length ? sec('Procedure', `${r.tasks.filter((t) => t.ok).length} / ${r.tasks.length}`, r.tasks.map((t) => `<li class="${t.ok ? 'g' : 'crit'}">${ic(t.ok ? 'check' : 'emergencies')}<span>${esc(t.text)}</span></li>`).join('')) : ''}
${n ? sec('Errors', n, r.items.map((i) => `<li class="${i.critical ? 'crit' : 'err'}">${mono(mmss(i.t))}<span>${esc(i.text)}</span>${mono(`−${i.pts}`)}</li>`).join('')) : ''}
${r.good?.length ? sec('Good', r.good.length, r.good.map((g) => `<li class="g">${ic('check')}<span>${esc(g)}</span></li>`).join('')) : ''}
${!r.tasks?.length && !n && !r.good?.length && !talk.length ? `<p>${r.pass ? 'No errors recorded.' : 'Nothing was recorded.'}</p>` : ''}`;
  const acts = r.next
    ? `<button class="primary" data-act="next">${/^\d+\./.test(r.next) ? 'Next lesson' : 'Continue'}${ic('arrow')}</button><button class="ghost" data-act="retry">Retry</button><button class="plain" data-act="menu">Main menu</button>`
    : r.pass
      ? `<button class="primary" data-act="menu">Main menu${ic('arrow')}</button><button class="ghost" data-act="retry">Fly again</button>`
      : `<button class="primary" data-act="retry">${/checkride/i.test(title) ? 'Retry checkride' : 'Retry flight'}${ic('arrow')}</button><button class="ghost" data-act="menu">Main menu</button>`;
  if (r.report) return resultHTML(r, { title, head: low(head), sub: low(sub), lead, dial, details });
  const small = sub ? `<small>${esc(low(sub))}</small>` : '', say = lead ? `<p>${esc(lead)}</p>` : '';
  const more = `<button class="plain" data-toggle aria-expanded="false">${ic('right')}Flight details${n ? ` · ${n} ${n === 1 ? 'error' : 'errors'}` : ''}</button>`;
  // Pass: the score and the words side by side. Not passed: what went wrong is first, the points come after it.
  return `<div class="md debrief mood-${mood}">${tag(`Debrief${SL}${esc(title)}`)}<h1>${esc(low(head))}</h1>
${r.pass ? `<div class="result">${dial}<div>${small}${say}${more}</div></div>` : `<div class="cause">${small}${say}</div><div class="result">${dial}<div>${dial ? `<small class="quiet">Flight score</small>${r.score >= 75 ? '<p>You keep these points. The goal was not met.</p>' : ''}` : ''}${more}</div></div>`}
${r.next ? `<p class="nextup">Next up${SL}${esc(plainTitle(r.next))}</p>` : ''}
<div class="actions">${acts}</div>
${sheetHTML('Flight details', mono(esc(r.grade || '')), details)}</div>`;
}

/** The debrief of a flight with an investigation report: one outcome, one cause or action, then the report. */
function resultHTML(r, { title, head, sub, lead, dial, details }) {
  const p = shownReport = r.report, v = reportView(p), ses = p.session || {}, item = byId(ses.id), ok = /^(normal|occurrence)$/.test(p.class), loss = p.class === 'accident' && !r.pass, free = !item && ses.mode !== 'watch';
  const cls = p.class.charAt(0).toUpperCase() + p.class.slice(1);
  const h1 = loss ? 'Accident' : !free ? head : !ok ? v.title : r.score >= 90 && r.pass ? 'Excellent' : head;
  const small = loss ? p.title.replace(/ and fire$/, '') : !ok && !(item && r.pass) ? cls : (!free && sub) || (ok ? (p.class === 'normal' ? (r.pass ? 'Normal flight' : 'Goal not met') : cls) : cls);
  const say = item && r.pass || !free && !r.pass && ok ? lead || v.debrief.lead : v.debrief.lead;
  const next = r.next ? `<p class="nextup">Next up${SL}${esc(plainTitle(r.next))}</p>` : '', after = `<p>${esc(v.debrief.follow)}</p>`;
  const route = { lesson: ['lessons', 'Flight school'], exam: ['lessons', 'Flight school'], emergency: ['emergencies', 'Emergencies'], watch: ['lessons', 'Flight school'], multi: ['multi', 'Fly with friends'], route: ['fly:routes', 'Flights'] }[ses.mode] || ['setup', 'Free flight'];
  const to = (page, label) => ghost(label, `data-to="${page}"`), landing = ['hard-landing', 'nose-gear', 'tail-strike', 'wing-strike', 'pod-strike', 'tyre-burst'].includes(p.facts?.kind);
  const second = loss ? to(ses.mode === 'exam' ? 'exams' : ses.mode === 'emergency' ? 'emergencies' : 'lessons', 'Back to training')
    : r.next ? ghost(/^\d+\./.test(r.next) ? 'Next lesson' : 'Continue', 'data-act="next"')
      : item && !r.pass ? ghost(`Retry ${ses.mode === 'exam' ? 'checkride' : ses.mode}`, 'data-act="retry"')
        : free && p.licence?.need ? ghost(NEED(p.licence.need, p.aircraft), `data-fly="${p.licence.need.id}"`)
          : free && landing ? to(`brief:${p.aircraft === 'a320' ? 'l11' : 'l6'}`, 'Review approach') : to(...route);
  const foot = `<div class="actions"><button class="ghost" data-act="retry">${ic('retry')}Fly again</button><button class="plain" data-act="menu">Main menu</button></div>`;
  return `<div class="md debrief recap ${v.mark}${loss ? ' loss' : ''} mood-${loss ? 'crash' : r.pass && ok ? 'pass' : 'fail'}" data-cls="${p.class}">${tag(`Debrief${SL}${esc(item ? title : v.name)}`)}<h1>${esc(h1)}</h1>
<div class="result">${loss ? '' : dial}<div><small>${esc(small)}</small><p>${esc(say)}</p><button class="plain" data-toggle aria-expanded="false">${ic('right')}Flight details</button></div></div>
${next || after}
<div class="actions">${primary('Investigation report', 'data-report')}${second}</div>
${sheetHTML('Flight details', mono(esc(r.grade || '')), details, foot)}</div>`;
}

/** noRestart: the flight of the day has one attempt. */
export function pauseHTML(title, canEnd, noRestart) {
  return `<div class="md pause">${tag(`Flight paused${SL}${esc(plainTitle(title))}`)}<h1>Paused</h1>
<div class="stack"><button class="primary" data-act="resume">Resume${ic('arrow')}</button><button class="plain" data-toggle aria-expanded="false">${ic('controls')}Controls</button>${noRestart ? '' : `<button class="plain" data-act="retry">${ic('retry')}Restart</button>`}${canEnd ? `<button class="plain" data-act="end">${ic('logbook')}End flight and debrief</button>` : ''}<button class="plain" data-act="menu">${ic('home')}Main menu</button></div>
${sheetHTML('Controls', '', CONTROLS_HTML)}</div>`;
}
