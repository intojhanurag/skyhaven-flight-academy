// The drawings and the words of the Flights pages: route map, elevation diagram, runway diagram, shoulder board. Strings only: no DOM, no state (ui.js has both).
// Visual target: .work/design/round3/spec3.md. The map relief (assets/chart.jpg) is a picture of our own terrain.
import { ROUTES } from './flightplan-data.js';
import { SITES } from './airports.js';
import { FlightPlan, descentProfile } from './nav.js';
import { MEASURED, scheduledBlock } from './fuelplan.js';
import { runwayOf } from './career.js';

export const IDS = Object.keys(ROUTES);
export const CALL = (id) => ROUTES[id].flightNo || 'Kilo Alpha';
export const nameOf = (icao) => SITES[icao].short;
const NM = 1852, RWY = { VSKH: '09', VSMY: '12', VSVH: '05' };
export const runwayName = (icao) => RWY[icao];

/** What a route is, from the flight plan: { id, R, nm, min, msa, tod (nm to go), fixes: [{ p, crs, nm (from the start) }] }. */
const cache = {};
export function route(id) {
  if (cache[id]) return cache[id];
  const R = ROUTES[id], plan = new FlightPlan(R); let sum = 0;
  return cache[id] = {
    id, R, nm: plan.totalNm, min: scheduledBlock(id), msa: Math.max(...R.points.map((p) => p.msa || 0)), tod: descentProfile(plan, R.cruiseFt, { fast: R.cruiseKt, slow: R.vfr ? 90 : 210 }).tod,
    fixes: [{ p: R.points[0], crs: plan.legs[0].crs, nm: 0 }, ...plan.legs.map((l) => ({ p: l.to, crs: l.crs, nm: sum += l.m / NM }))],
  };
}
const p2 = (n) => String(n).padStart(2, '0');
export const clock = (min) => { const m = Math.round(((min % 1440) + 1440) % 1440); return `${p2(Math.floor(m / 60) % 24)}:${p2(m % 60)}`; };
/** Off blocks, landing and on blocks. The landing is the measured gate-to-gate time minus the taxi to the stand (3 minutes, 2 at the small field). */
export const times = (id, hour) => { const off = hour * 60; return [clock(off), clock(off + MEASURED[id].block - (ROUTES[id].to === 'VSMY' ? 2 : 3)), clock(off + scheduledBlock(id))]; };
/** One weather report in short words. */
export function wxOf(w) {
  if (!w) return { icon: 'cloud', wind: '—', vis: '—', qnh: '—' };
  return { icon: w.rain > 0.02 || w.cloudCover > 0.55 ? 'cloud' : 'sun', wind: `${String(w.windDir).padStart(3, '0')}° ${p2(w.windKt)}${w.gustKt ? `G${w.windKt + w.gustKt}` : ''} kt`, vis: `${+(w.visibility / 1000).toFixed(1)} km`, qnh: String(w.qnh) };
}
export const skyWord = (f) => (f.arr.rain > 0.02 ? 'Rain on arrival' : f.arr.cloudCover > 0.55 ? 'Cloud on arrival' : 'Clear');

// ---------------------------------------------------------------------------- the map (world metres to the 1440 x 900 drawing)
const PX = (p) => [837 + 0.0045 * p.X, 209 + 0.0045 * p.Z];
const FIELD = { VSKH: [837, 209], VSMY: [1060, 234], VSVH: [1161, 641] };
/** Text place of each fix: [anchor, dx, dy]. Tuned by hand, so that no label covers a line or a field. */
const LABEL = { TORVA: ['end', -15, 5], PELUN: ['end', -15, 5], RIDGO: ['end', -15, 5], SARIK: ['start', 14, 5], KOVAN: ['start', -16, 30], ELVIN: ['start', 10, -15], OSTWICK: ['start', -46, 42], SARN: ['start', -18, -20], NORVA: ['start', 18, 5], WESKO: ['end', 76, 26], SARNO: ['end', 21, 26] };
const line = (R) => R.points.map((p) => PX(p).map((v) => v.toFixed(1)).join()).join(' ');
/** The part that never changes. */
export const CHART = `<svg class="chart" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" role="img">
<defs><pattern id="chartGrid" width="83.34" height="83.34" patternUnits="userSpaceOnUse"><path d="M0 83V0H83" fill="none" stroke="#b5eafa" opacity=".14"/><path d="M0 6V0H6" stroke="#ddf5ff" opacity=".32" stroke-width="2" fill="none"/></pattern></defs>
<g class="land"><image href="assets/chart.jpg" x="-162" y="-27.25" width="1687.5" height="877.5"/><path d="M0 0H1440V900H0Z" fill="url(#chartGrid)"/><g class="plan"></g></g>
<g transform="translate(1340 196)" fill="#ddebf8"><text y="-30" text-anchor="middle">N</text><path d="M0-21 8 9 0 3 -8 9Z"/></g>
<path d="M1250 738v6h83.34v-6m-41 0v5" stroke="#fff" fill="none"/><text x="1290" y="728" text-anchor="middle">10 NM</text></svg>`;
/** The route in magenta, the other destination dashed, the three fields. */
export function plan(id) {
  const R = ROUTES[id], south = id === 'VSVH-VSKH', pts = R.points.map(PX);
  let out = `<polyline class="other" points="${line(ROUTES[R.type === 'a320' ? 'VSKH-VSMY' : 'VSKH-VSVH'])}" fill="none"/><polyline class="live" points="${line(R)}" fill="none"/>`;
  R.points.forEach((p, i) => {
    const L = !p.rwy && LABEL[p.id]; if (!L) return;   // the circuit points have no name on the map
    out += `<g transform="translate(${pts[i].join(' ')})"><path d="M0-6 6 0 0 6 -6 0Z" fill="#102034" stroke="#ff8def" stroke-width="2"/><text text-anchor="${L[0]}" x="${L[1]}" y="${L[2]}">${p.id}</text></g>`;
  });
  const k = { 'VSKH-VSVH': 2, 'VSMY-VSKH': 2 }[id] || 1, [x, y] = pts[k], [a, b] = pts[k + 1];
  out += `<g transform="translate(${(x + a) / 2} ${(y + b) / 2}) rotate(${Math.atan2(b - y, a - x) * 180 / Math.PI + 90})"><path fill="white" stroke="#182333" stroke-width="1.5" d="M0-22Q4-22 4-6L21 4V9L4 5 3 14 9 18 9 21 0 19-9 21-9 18-3 14-4 5-21 9-21 4-4-6Q-4-22 0-22Z"/></g>`;
  for (const [icao, [x, y]] of Object.entries(FIELD)) {
    const c = icao === R.to ? '#60d8ff' : icao === R.from ? '#fff' : '#a7bfce', dx = icao === 'VSKH' ? -32 : south && icao === 'VSVH' ? 50 : 30;
    out += `<g transform="translate(${x} ${y})" fill="${c}" color="${c}"><circle r="15" stroke="currentColor" stroke-width="2" fill="#071a28"/><circle r="6"/><circle r="24" fill="none" opacity=".5" stroke="currentColor"/><g transform="translate(0 ${south && icao === 'VSKH' ? 69 : 0})" text-anchor="${dx < 0 ? 'end' : 'start'}"><text class="apt" x="${dx}" y="-3">${nameOf(icao)}</text><text x="${dx}" y="20">${icao}  /  ${RWY[icao]}</text></g></g>`;
  }
  return out;
}

// ---------------------------------------------------------------------------- the elevation diagram, 640 x 176
const HIDE = ['CLIMB', 'XWIND', 'DWIND', 'BASE', 'FINAL'];   // too close together: they are inside JOIN until one is selected
/** x of each fix in the drawing (for a click on it). */
export const fixX = (id) => { const r = route(id); return r.fixes.map((f) => 28 + 584 * f.nm / r.nm); };
/** on: the selected fix, 0 = none. */
export function elevation(id, on = 0) {
  const r = route(id), xs = fixX(id), share = r.R.vfr ? 0.35 : 0.31, top = 28 + 584 * share, tod = 612 - 584 * r.tod / r.nm;
  const yAt = (x) => 112 - 80 * Math.min(1, (x - 28) / (584 * share), (612 - x) / (612 - tod));
  let out = `<path d="M28 112H612M28 32H612M28 72H612" stroke="#87bdda4d" stroke-dasharray="4 5"/><path d="M28 112L${top} 32H${tod}L612 112Z" fill="#de7cd715" stroke="#ff6ad5" stroke-width="2.5"/><path d="M28 112H612" stroke="#9dbdd2" stroke-width="2"/>`;
  r.fixes.forEach(({ p }, j) => {
    const sel = on > 0 && j === on; if (HIDE.includes(p.id) && !sel) return;
    const x = xs[j], y = yAt(x), low = j === 1 && x - xs[0] < 46 || j > 1 && xs[j + 1] - x < 46 && !HIDE.includes(r.fixes[j + 1].p.id) ? 158 : 138;   // names that would touch: one of the two goes down
    out += `<path d="M${x} ${y}V117" stroke="#c6deef93"/><circle cx="${x}" cy="${y}" r="${sel ? 6 : 4}" fill="#101c30" stroke="${sel ? '#62d6ff' : '#ff9cef'}" stroke-width="2"/>${on && Math.abs(xs[on] - x) < 40 && !sel ? '' : `<text x="${x}" y="${low}"${sel ? ' class="on"' : ''}>${p.id}</text>`}`;
  });
  return `${out}<path d="M${tod} 20v22l6-7" stroke="#62d6ff" stroke-width="2" fill="none"/><text class="on" x="${tod + 16}" y="17">T/D</text>`;
}
/** What the crew has to do at one fix: [label, value] three or four times. */
export function fixData(id, i) {
  const r = route(id), { p, crs } = r.fixes[i], ft = (v) => `${v.toLocaleString('en-US')} ft`, a = p.alt || {};
  const lim = p.rwy ? ft(p.elevFt) : a.at !== undefined ? ft(a.at) : a.min !== undefined ? `≥ ${ft(a.min)}` : a.max !== undefined ? `≤ ${ft(a.max)}` : 'None';
  return [['Course', `${String(Math.round(crs) % 360 || 360).padStart(3, '0')}°`], [p.rwy ? 'Runway height' : 'Restriction', lim], ['Speed', p.rwy ? 'Landing' : `${p.kt || r.R.cruiseKt} kt`], ['Leg minimum', ft(p.msa || 0)]];
}

// ---------------------------------------------------------------------------- the touchdown on the runway, 520 x 130
export function touchdown(t, icao) {
  const rw = runwayOf(icao), zone = Math.min(900, rw.length / 3), at = (m) => 40 + 440 * m / zone, end = `${Math.round(zone)} m`;
  let out = '<rect x="0" y="26" width="520" height="66" fill="#293e50"/><path d="M0 26H520M0 92H520M40 26V92" stroke="#bfced9" fill="none"/><path d="M40 59H520" stroke="#dae6ec" stroke-width="2" stroke-dasharray="12 14"/>';
  for (const y of [32, 74]) {
    for (let x = 49; x < 74; x += 6) out += `<rect x="${x}" y="${y}" width="3" height="12" fill="#e7f3fe"/>`;
    for (let m = 150; m <= zone - 130; m += 150) out += `<path d="M${Math.floor(at(m))} ${y + 4}h14" stroke="#e2ebf2" stroke-width="${m === 300 ? 8 : 4}"/>`;
  }
  const far = t.fromThr > zone, short = t.fromThr < 0, x = far ? 480 : short ? 40 : at(t.fromThr), label = `${Math.round(t.fromThr)} m`, w = label.length * 9.6 / 2;
  if (t.onRw && (far || short)) out += `<path d="M${far ? '498 47l12 12-12 12M482 59h28' : '22 47L10 59l12 12M38 59H10'}" stroke="#62d6ff" stroke-width="2" fill="none"/><text x="${far ? 514 : 6}" y="124" text-anchor="${far ? 'end' : 'start'}" class="on">${label}</text>`;
  else if (t.onRw) { const y = 59 + Math.max(-33, Math.min(33, t.dev * 65.25 / rw.width)); out += `<path d="M${x} 7V110" stroke="#62d6ff" stroke-width="1.5"/><circle cx="${x}" cy="${y}" r="10" fill="#132c40" stroke="#62d6ff" stroke-width="2"/><circle cx="${x}" cy="${y}" r="4" fill="white"/><text x="${x}" y="124" text-anchor="middle" class="on">${label}</text>`; }
  if (!t.onRw || !short && x - w > 58) out += '<text x="40" y="124">0</text>';
  if (!t.onRw || !far && x + w < 476 - end.length * 9.6) out += `<text x="480" y="124" text-anchor="end">${end}</text>`;
  return `<svg class="runway" viewBox="0 0 520 130" role="img" aria-label="${t.onRw ? `Touchdown ${label} after the threshold, ${Math.abs(t.dev).toFixed(1)} m from the centreline` : 'Not on the runway'}">${out}</svg>`;
}
const PART = [[/feet per minute/, 'Vertical speed'], [/centreline/, 'Centreline'], [/threshold|Long/, 'Touchdown point'], [/knots/, 'Speed'], [/Wings/, 'Bank'], [/Bounced/, 'Bounces'], [/Not on/, 'Off the runway']];
export const partOf = (why) => PART.find(([re]) => re.test(why))?.[1] || why;

// ---------------------------------------------------------------------------- words of a result
const COUNT = ['', 'One metre', 'Two metres', 'Three metres', 'Four metres', 'Five metres'];
const WHY = { g: 'Fast changes up or down.', bank: 'Too much bank in the turns.', brake: 'Hard braking.', landing: 'The touchdown was firm.' };
export const comfortWhy = (r) => (r.comfort >= 100 ? 'No losses.' : WHY[r.comfortWhy] || 'Small losses only.');
/** r: a routeRecord. { rough, title, lead, status } of the front page. */
export function resultWords(r) {
  const R = ROUTES[r.routeId], t = r.touch, hard = r.inspect || !!t && r.why.some((w) => /feet per minute/.test(w.text) && w.pts >= 45), low = r.grade !== null && r.grade < 55, from = nameOf(R.to);
  const off = t ? Math.abs(t.dev) : 0, m = Math.round(off), feel = t && (t.fpm < (R.type === 'a320' ? 250 : 150) ? 'Light touchdown.' : t.fpm < (R.type === 'a320' ? 400 : 250) ? 'Normal touchdown.' : 'Firm touchdown.');
  const place = off < 0.5 ? 'On the centreline.' : `${COUNT[m] || `${m} metres`} from the centreline.`, worst = [...r.why].sort((a, b) => b.pts - a.pts)[0];
  return {
    rough: hard || low, hard,
    title: hard ? 'Hard landing' : r.diverted ? `Back at ${nameOf(r.to)}` : r.daily ? 'Duty complete' : `At ${nameOf(r.to)}`,
    lead: hard ? (r.inspect ? 'The landing gear needs an inspection.' : 'The touchdown was too hard.') : low ? `${worst.text}.` : r.diverted ? (/visib/.test(r.reason) ? `Visibility at ${from} fell below minimum.` : /cloud/.test(r.reason) ? `Cloud at ${from} was below minimum.` : `You did not land at ${from}.`) : r.daily ? 'Next flight at 00:00 UTC.' : t ? `${feel} ${place}` : 'No touchdown data.',
    status: hard ? (r.inspect ? 'Inspection due' : 'Review the touchdown speed') : r.diverted ? 'Safely diverted' : r.onTime ? 'On time' : 'Late',
    schedule: r.diverted ? 'Diverted' : r.late ? `${r.late} min late` : 'On time',
  };
}

// ---------------------------------------------------------------------------- the shoulder board
const BARS = [0, 1, 2, 3, 4, 4, 4];   // a real airline: two for a first officer, four for a captain
export const epaulette = (rank) => `<svg class="rankmark" viewBox="0 0 74 92" fill="none" aria-hidden="true"><path d="M6 89V26L37 4 68 26V89Z" stroke="#9eb2c3" fill="#0c1a28"/><path d="M10 85V28L37 9 64 28V85Z" stroke="#48627a" stroke-dasharray="2 2"/><circle cx="37" cy="25" r="6" fill="#dec48b" stroke="#f4ddaa"/><circle cx="37" cy="25" r="4" stroke="#8d7547"/>${Array.from({ length: BARS[rank] }, (_, i) => `<path d="M6 ${77 - i * 10}h62" stroke="#ffe1a4" stroke-width="6"/>`).join('')}</svg>`;
/** The words of careerRank().missing on the screen. */
export const target = (t) => t.replace(/^([\d.]+) hours$/, (_, n) => `${n} A320 ${+n === 1 ? 'hour' : 'hours'}`).replace(/^(\d+) passengers$/, (_, n) => `${(+n).toLocaleString('en-US')} ${+n === 1 ? 'passenger' : 'passengers'}`).replace(/^mean landing grade (\d+).*/, 'Mean landing grade $1').replace(/^the A320 checkride$/, 'Pass the A320 checkride');
/** "after a gear collapse", with the short title of the report. */
export const after = (title) => { const t = title.replace(/ and fire$/, '').toLowerCase(); return `${/^(burst|loss|no |crew hyp|minor|cabin (injuries|not)|fuel)/.test(t) ? '' : /^[aeiou]/.test(t) ? 'an ' : 'a '}${t}`; };
