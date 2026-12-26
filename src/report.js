// The investigation report in short words: engine report (src/outcome.js) -> what the report, debrief and logbook screens show.
// Pure: no DOM, no storage. Checked by dev/check/captain-ui.mjs over real flights. Every sentence has at most 18 words.
const ONES = ['Nobody', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const num = (n) => (+n).toLocaleString('en-US');
const word = (n) => (n > 0 && n <= 10 ? ONES[n] : num(n));
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const Word = (n) => cap(word(n));
const s = (n, one, many = one + 's') => (n === 1 ? one : many);
const list = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);
export const split = (t) => String(t || '').split(/(?<=[.!?])\s+/).filter(Boolean);
/** The first sentences that fit in `max` words (one sentence always stays). */
const brief = (t, max = 18) => { const out = []; for (const x of split(t)) { if (out.length && `${out.join(' ')} ${x}`.split(/\s+/).length > max) break; out.push(x); } return out.join(' '); };
export const AC_NAME = { c172: 'Cessna 172', a320: 'Airbus A320' };
const AC_SHORT = { c172: 'Cessna 172', a320: 'A320' };

// ---------------------------------------------------------------------------- titles (three words where possible)
const TITLE = {
  'Flight without events': 'Normal flight', 'No flight': 'No flight', 'Landing gear collapse': 'Gear collapse', 'Landing on the nose': 'Nose landing', 'Landing with the gear up': 'Gear-up landing',
  'Ground contact during taxi': 'Taxi contact', 'Collision on the ground': 'Ground collision', 'Landing on water': 'Water landing', 'Impact with the ground': 'Ground impact', 'Stall close to the ground': 'Low-level stall',
  'Loss of consciousness of the crew': 'Crew hypoxia', 'Fire in flight, loss of the wing': 'In-flight fire', 'Break-up in flight': 'In-flight break-up', 'Loss of cabin pressure': 'Cabin pressure loss', 'Evacuation without need': 'Needless evacuation',
  'Injuries in the cabin': 'Cabin injuries', 'Take-off without clearance': 'No take-off clearance', 'Landing off the runway': 'Off-runway landing', 'Take-off before the cabin was secure': 'Cabin not secure', 'Small deviations': 'Minor deviations',
};
export function shortTitle(t) {
  const fire = / and fire$/.test(t || ''), base = String(t || 'Safety event').replace(/ and fire$/, '');
  return (TITLE[base] || base) + (fire ? ' and fire' : '');
}
export const markOf = (cls) => ({ normal: 'normal', occurrence: 'occurrence', accident: 'accident' }[cls] || 'incident');

// ---------------------------------------------------------------------------- events: [pattern, label, title, sentence]
const EVENTS = [
  [/^Touchdown ([\d.]+) ft\/s, (\d+) kt/, (m) => `Touchdown at ${m[2]} kt`, 'Touchdown', (m, f) => `Touchdown at ${m[2]} knots and ${num(f.touchdown?.kt === +m[2] ? f.touchdown.fpm : Math.round(m[1] * 60))} feet per minute.`],
  [/^Hard landing: ([\d.]+) ft\/s, ([\d.]+) g/, (m) => `Hard landing · ${m[2]} g`, 'Hard landing', (m, f) => `The descent rate was still ${num(hit(f, 'hard-landing')?.fpm || Math.round(m[1] * 60))} feet per minute at touchdown.`],
  [/^(.+) collapsed \(.*?([\d.]+) g\)/, (m) => gears(m[1]), 'Gear collapse', (m) => `The landing gear failed under a load of ${m[2]} g.`],
  [/^(.+) collapsed at (\d+) kt/, (m) => gears(m[1]), 'Gear collapse', (m) => `The landing gear failed on soft ground at ${m[2]} knots.`],
  [/^"Brace for impact"/, 'Brace call', 'Brace call', 'The captain told everyone to brace for impact.'],
  [/^The aircraft stopped/, 'Aircraft stopped', 'Aircraft stopped', 'The aircraft came to a stop.'],
  [/^Evacuation ordered after (\d+) s/, 'Evacuation ordered', 'Evacuation ordered', (m) => `The captain gave the order ${m[1]} ${s(+m[1], 'second')} after the aircraft stopped.`],
  [/^No order from the cockpit.* after (\d+) s/, 'Crew started evacuation', 'Crew evacuation', (m) => `No order came from the cockpit. The cabin crew acted after ${m[1]} seconds.`],
  [/^The people on board got out/, 'People left the aircraft', 'Self-evacuation', 'The people on board got out by themselves.'],
  [/^Evacuation complete after (\d+) s/, 'Evacuation complete', 'Evacuation complete', (m) => `The evacuation took ${m[1]} seconds.`],
  [/^Smoke and fire inside the cabin with (\d+)/, 'Smoke and fire in cabin', 'Smoke in the cabin', (m) => `${cap(inside(+m[1]))} still inside.`],
  [/^Water filled the cabin with (\d+)/, 'Water in the cabin', 'Water in the cabin', (m) => `${cap(inside(+m[1]))} still inside.`],
  [/^Hit the (ground|water): ([\d,]+) fpm, (\d+) kt/, (m) => `${cap(m[1])} impact · ${m[3]} kt`, (m) => `${cap(m[1])} impact`, (m, f, r) => (r ? cause(r) : `The aircraft struck the ${m[1]} at ${m[3]} knots.`)],
  [/^Touched the water at ([\d.]+) ft\/s, (\d+) kt/, (m) => `Water landing · ${m[2]} kt`, 'Water landing', (m) => `The aircraft touched the water at ${m[2]} knots.`],
  [/^Touchdown with the gear up, (\d+) kt/, 'Gear-up touchdown', 'Gear-up touchdown', (m) => `The aircraft slid on its body from ${m[1]} knots.`],
  [/^The nose touched the runway/, 'Nose touched the runway', 'Nose contact', 'The nose of the aircraft touched the runway.'],
  [/^The tail struck the ground, pitch (\d+)/, (m) => `Tail strike · ${m[1]}° pitch`, 'Tail strike', (m) => `The tail touched the ground at ${m[1]} degrees nose up.`],
  [/^The (.+) struck the ground, bank (\d+)/, (m) => `${cap(m[1])} strike · ${m[2]}° bank`, 'Wing strike', (m) => `The ${m[1]} touched the ground at ${m[2]} degrees of bank.`],
  [/^The (.+) touched the ground/, (m) => `${cap(m[1])} contact`, 'Engine contact', (m) => `The ${m[1]} touched the ground.`],
  [/^Main tyres burst/, 'Main tyres burst', 'Burst tyres', 'The main tyres burst at touchdown.'],
  [/^Left the end of the runway at (\d+) kt/, 'Runway overrun', 'Runway overrun', (m) => `The aircraft crossed the runway end at ${m[1]} knots.`],
  [/^Left the pavement at (\d+) kt/, 'Runway excursion', 'Runway excursion', (m) => `The aircraft left the paved surface at ${m[1]} knots.`],
  [/^The (.+) hit (a building|another aircraft) at (\d+) kt/, (m) => `Taxi contact · ${m[3]} kt`, 'Taxi contact', (m) => `The ${m[1]} hit ${m[2]} at ${m[3]} knots.`],
  [/^Collision with (a building|another aircraft) at (\d+) kt/, (m) => `Collision · ${m[2]} kt`, 'Collision', (m) => `The aircraft hit ${m[1]} at ${m[2]} knots.`],
  [/^Fire, (.+)/, (m) => `Fire · ${m[1]}`, 'Fire', (m) => `Fire started: ${m[1]}.`],
  [/^(Engine(?: \d)?) failed/, (m) => `${m[1]} failure`, 'Engine failure', (m) => `${the(m[1])} stopped giving power.`],
  [/^(Engine(?: \d)?) fire warning/, (m) => `${m[1]} fire warning`, 'Engine fire', (m) => `The fire warning for ${the(m[1]).toLowerCase()} sounded.`],
  [/^(Engine(?: \d)?) fire out/, (m) => `${m[1]} fire out`, 'Fire out', (m) => `The crew put out the fire in ${the(m[1]).toLowerCase()}.`],
  [/^MAYDAY call/, 'MAYDAY call', 'MAYDAY call', 'The crew declared an emergency.'],
  [/^PAN PAN call/, 'PAN PAN call', 'PAN PAN call', 'The crew reported an urgent situation.'],
  [/^"Cabin crew and passengers, remain seated"/, 'Remain seated', 'Remain seated', 'The captain told everyone to remain seated.'],
  [/^Cabin crew reported/, 'Cabin secure', 'Cabin secure', 'The cabin crew reported that the cabin was ready.'],
  [/^Take-off, (\d+) kt/, (m) => `Take-off · ${m[1]} kt`, 'Take-off', (m) => `The aircraft left the ground at ${m[1]} knots.`],
  [/^Flaps (?!damaged|jammed)(.+)/, (m) => `Flaps ${m[1]}`, (m) => `Flaps ${m[1]}`, (m) => `The crew selected flaps ${m[1]}.`],
  [/^Gear lever (up|down)/, (m) => `Gear ${m[1]}`, (m) => `Gear ${m[1]}`, (m) => `The crew moved the gear lever ${m[1]}.`],
  [/^Seat-belt sign (ON|OFF)$/, (m) => `Seat-belt sign ${m[1]}`, 'Seat-belt sign', (m) => `The seat-belt sign was switched ${m[1]}.`],
  [/^Vertical load (-?[\d.]+) g, seat-belt sign (ON|OFF)(?:: (\d+))?/, (m) => `Vertical load · ${m[1]} g`, 'Vertical load', (m) => (m[3] ? `${cap(inside(+m[3]))} hurt. The seat-belt sign was ${m[2]}.` : `Nobody was hurt. The seat-belt sign was ${m[2]}.`)],
  [/^Hard braking with people not seated: (\d+)/, 'Hard braking', 'Hard braking', (m) => `${cap(inside(+m[1]))} hurt. Not everyone was seated.`],
  [/^Take-off with the cabin crew not seated: (\d+)/, 'Cabin crew not seated', 'Crew not seated', (m) => `${cap(inside(+m[1]))} hurt during the take-off.`],
  [/^Sink rate ([\d,]+) fpm at (\d+) ft/, (m) => `High sink rate · ${m[1]} fpm`, 'High sink rate', (m) => `The aircraft descended at ${m[1]} feet per minute at ${m[2]} feet.`],
  [/^200 ft, (\d+) kt, sink rate ([\d,]+) fpm/, (m) => `200 ft · ${m[1]} kt`, 'Final approach', (m) => `The descent rate was ${m[2]} feet per minute.`],
  [/^Fuel tanks empty/, 'Fuel tanks empty', 'No fuel', 'The aircraft used all its fuel.'],
  // the examiner's items
  [/^Long landing: (\d+) m/, (m) => `Long landing · ${num(m[1])} m`, 'Long landing', 'The touchdown zone is the first 900 metres.'],
  [/^The nose wheel touched first/, 'Nose wheel touched first', 'Nose wheel first', 'The nose must stay up in the flare.'],
  [/^You left the paved surface/, 'Left the paved surface', 'Off the pavement', 'The wheels left the paved surface.'],
  [/^Taxi speed too high: (\d+) knots\. The limit is (\d+)/, (m) => `Taxi speed · ${m[1]} kt`, 'Taxi speed', (m) => `The taxi limit is ${m[2]} knots.`],
  [/^Bounced landing/, 'Bounced landing', 'Bounced landing', 'Hold the attitude after a bounce, or go around.'],
  [/^Stall warning/, 'Stall warning', 'Stall warning', 'The speed was too low or the pull was too hard.'],
  [/^The aircraft stalled/, 'Stall', 'Stall', 'The wing lost its lift.'],
  [/^Ground proximity warning/, 'Ground warning · PULL UP', 'Ground warning', 'The ground proximity warning called for an immediate climb.'],
  [/^Terrain warning/, 'Terrain warning', 'Terrain warning', 'The aircraft flew towards high ground or water.'],
  [/^Overspeed: (.+?)\. The limit is (.+?)\.$/, 'Overspeed', 'Overspeed', (m) => `The speed was ${m[1]}. The limit is ${m[2]}.`],
  [/^Bank angle (\d+)/, (m) => `Bank angle · ${m[1]}°`, 'Bank angle', (m) => `The bank angle reached ${m[1]} degrees.`],
  [/^Load factor ([\d.-]+) g\. The limit is ([\d.]+)/, (m) => `Load factor · ${m[1]} g`, 'Load factor', (m) => `The limit is ${m[2]} g.`],
  [/^Runway incursion/, 'Runway incursion', 'Runway incursion', 'The aircraft entered the runway without a clearance.'],
  [/^Take-off without a clearance/, 'No take-off clearance', 'No clearance', 'The take-off started without a clearance.'],
  [/^Landing without a clearance/, 'No landing clearance', 'No clearance', 'The aircraft landed without a clearance.'],
  [/^Take-off before the cabin crew/, 'Cabin not secure', 'Cabin not secure', 'The take-off started before the cabin crew was ready.'],
  [/^The cabin was not prepared/, 'Cabin not prepared', 'Cabin not prepared', 'The cabin was not prepared for the landing.'],
  [/^Evacuation without fire/, 'Needless evacuation', 'Needless evacuation', 'There was no fire, smoke or danger.'],
  [/^You continued an unstable approach/, 'Unstable approach', 'Unstable approach', 'The approach continued without a go-around.'],
  [/^Take-off configuration warning/, 'Configuration warning', 'Configuration', 'The aircraft was not ready for take-off.'],
  [/^Wings not level at touchdown \((\d+)/, (m) => `Wings not level · ${m[1]}°`, 'Wings not level', (m) => `The bank angle was ${m[1]} degrees at touchdown.`],
  [/^Touchdown too fast: (\d+)/, (m) => `Fast touchdown · ${m[1]} kt`, 'Fast touchdown', (m) => `The aircraft touched down at ${m[1]} knots.`],
];
const hit = (f, kind) => f?.impacts?.filter((e) => e.kind === kind).sort((a, b) => b.severity - a.severity)[0];
const inside = (n) => `${word(n)} ${s(n, 'person was', 'people were')}`;
const the = (e) => (e === 'Engine' ? 'The engine' : e);
const gears = (t) => (/left main gear, right main gear|right main gear, left main gear/i.test(t) ? 'Both main gears collapsed' : `${t} collapsed`);
/** One line of the timeline: { clock, label, title, text }. An unknown engine text shows itself. */
function event(e, f, r) {
  for (const [re, label, title, text] of EVENTS) { const m = re.exec(e.text); if (m) { const v = (x) => (typeof x === 'function' ? x(m, f, r) : x); return { clock: e.clock, raw: e.text, label: v(label), title: v(title), text: v(text) }; } }
  const first = split(e.text)[0] || '', label = first.split(/:\s/)[0].replace(/[.!]$/, '');
  return { clock: e.clock, raw: e.text, label, title: label, text: brief(split(e.text).length > 1 ? e.text.slice(first.length).trim() : e.text).replace(/([^.!?])$/, '$1.') };
}

// ---------------------------------------------------------------------------- sentences
const pax = (r) => `${num(r.souls.passengers)} ${s(r.souls.passengers, 'passenger')}`;
const crewN = (r) => r.souls.pilots + r.souls.cabinCrew;
const injured = (r) => r.injuries.minor + r.injuries.serious + r.injuries.fatal;
const everyone = (n) => (n === 1 ? 'The pilot' : n === 2 ? 'Both people on board' : `All ${num(n)} people on board`);
function who(r) {
  const p = r.souls.passengers;
  return !p || r.aircraft === 'c172' ? everyone(r.souls.total) : `All ${pax(r)} and ${word(crewN(r))} crew members`;
}
const hurtLine = (i) => (i.serious && i.minor ? `${Word(i.serious)} ${s(i.serious, 'person')}`.replace('persons', 'people') + ` had serious injuries and ${word(i.minor)} had minor injuries.`
  : `${Word(i.serious || i.minor)} ${s(i.serious || i.minor, 'person', 'people')} had ${(i.serious || i.minor) === 1 ? 'a ' : ''}${i.serious ? 'serious' : 'minor'} ${s(i.serious || i.minor, 'injury', 'injuries')}.`);
function human(r) {
  const i = r.injuries, n = r.souls.total, f = r.facts || {};
  if (i.fatal >= n) return `${everyone(n)} died.`;
  if (i.fatal) return `Of ${num(n)} people on board, ${num(n - i.fatal)} survived. ${Word(i.fatal)} died.`;
  if (i.serious || i.minor) return `${r.class === 'accident' ? 'Nobody died. ' : ''}${hurtLine(i)}`;
  const over = hit(f, 'overrun');
  if (/^(normal|occurrence)$/.test(r.class)) return !r.flew ? 'The aircraft did not leave the ground. Nobody was hurt.' : f.landed ? `${who(r)} landed safely.` : 'The flight ended in the air. Nobody was hurt.';
  if (f.kind === 'overrun' && over) return `The aircraft left the runway at ${over.kt} knots. Nobody was hurt.`;
  if (f.kind === 'hard-landing') return 'Nobody was hurt. The landing gear needs an inspection.';
  return r.damage === 'none' ? 'Nobody was hurt. The aircraft has no damage.' : 'Nobody was hurt. The aircraft needs an inspection.';
}
function cause(r) {
  const f = r.facts || {}, m = hit(f, f.kind), td = f.touchdown, t = r.probableCause || '';
  if (r.class === 'normal') return td && f.landed ? `Touchdown at ${td.kt} knots and ${num(td.fpm)} feet per minute.` : 'The flight had no safety event.';
  const firm = /firm touchdown: (\d+)/i.exec(t); if (firm) return `A firm touchdown at ${num(firm[1])} feet per minute.`;
  if (/sink rate was not reduced enough/.test(t) && m) return `The descent rate was still ${num(m.fpm)} feet per minute at touchdown.`;
  if (/sink rate was not reduced before/.test(t) && m) return `The descent rate stayed too high. At ${num(m.fpm)} ft/min, the landing gear failed.`;
  if (/could not stop on the runway/.test(t)) return 'There was too little runway left to stop.';
  let x = /was in a dive \((\d+)/.exec(t); if (x) return `The aircraft struck the ${m?.surface === 'water' ? 'water' : 'ground'} before recovering from a ${x[1]}° dive.`;
  x = /rolled to (\d+) degrees/.exec(t); if (x) return `The aircraft struck the ground before recovering from a ${x[1]}° bank.`;
  x = /^Technical failure: (.+)\.$/.exec(t); if (x) return `A technical failure started the event: ${x[1]}.`;
  return brief(t, 28);
}
/** One short line about what must change (debrief, under the result). */
const FOLLOW = {
  'hard-landing': 'Log the hard landing for inspection.', 'gear-collapse': 'The descent rate exceeded the landing gear’s limits.', overrun: 'The aircraft touched down too far along the runway.',
  'tail-strike': 'The structure needs an inspection.', 'wing-strike': 'Ask for an inspection before the next flight.', 'pod-strike': 'Ask for an inspection before the next flight.', 'tyre-burst': 'Release the parking brake before landing.',
};
function follow(r) {
  const k = r.facts?.kind, t = r.probableCause || '';
  if (/^(normal|occurrence)$/.test(r.class)) return r.class === 'normal' ? 'No further action.' : cause(r);
  if (k === 'overrun') return (r.contributing || []).some((c) => /too far down/.test(c)) ? FOLLOW.overrun : cause(r);
  if (k === 'gear-collapse') return /sink rate/.test(t) ? FOLLOW[k] : cause(r);
  if (k === 'high-energy' && /in a dive|rolled to/.test(t)) return `The crew could not recover from the ${/dive/.test(t) ? 'dive' : 'bank'} in time.`;
  return FOLLOW[k] || cause(r);
}
function lead(r) {
  const i = r.injuries, n = r.souls.total, k = r.facts?.kind, m = hit(r.facts, k);
  if (injured(r) || r.class === 'accident') return human(r);
  if (r.facts?.incap) return 'Both pilots lost consciousness. Nobody flew the aircraft.';
  if (/^(normal|occurrence)$/.test(r.class)) return r.facts?.landed && r.souls.passengers ? `${Word(r.souls.passengers)} ${s(r.souls.passengers, 'passenger')} arrived safely.` : human(r);
  if (k === 'hard-landing' && m) return `No injuries. Touchdown at ${num(m.fpm)} ft/min.`;
  return n === 1 ? 'The pilot was unhurt.' : `${everyone(n)} were unhurt.`;
}

// ---------------------------------------------------------------------------- captain review
const DUTY = [[/^Seat-belt/, 'Seat-belt sign'], [/Cabin secure/i, 'Cabin secure'], [/^Emergency call/, 'Emergency call'], [/^"Brace/, 'Brace call'], [/^Parking brake/, 'Parking brake'], [/^Engine masters/, 'Engine masters off'], [/^Mixture/, 'Mixture cut-off'], [/^FIRE push/, 'Fire push-buttons'], [/^Order the evac/, 'Evacuation order'], [/^Decide/, 'Cabin order'], [/^"Remain/, 'Remain seated']];
// kind: [number of engine lines that these words replace, the short lines]
const TRAINED = {
  'hard-landing': [2, 'Go around if the approach is unstable.', 'Log the landing. Have engineers inspect the gear.'],
  'gear-collapse': [2, 'Go around after a bounce or a high descent rate.', 'After stopping, set the brake and shut down the engines.', 'Use the fire push-buttons and evacuate away from fire.'],
  'high-energy': [2, 'Respond immediately to the ground proximity warning.', 'Apply full power, raise the nose and level the wings.'],
  'c172-gear-collapse': [2, 'Go around after a bounce or a high descent rate.', 'After stopping, set the brake and cut the mixture.', 'Leave the aircraft and move away from it.'],
  'c172-overrun': [3, 'Go around if you cannot land in the first part of the runway.', 'Use maximum braking until the aircraft stops.', 'Check for fire and smoke after stopping.'],
  overrun: [3, 'Go around if you cannot land in the first 900 metres.', 'Use maximum braking and reverse thrust.', 'Check for fire and smoke after stopping.'],
};
/** A sentence with more than 18 words becomes two, at the comma nearest to its middle. */
function fit(t) {
  if (t.split(/\s+/).length <= 18) return [t];
  const at = [...t.matchAll(/, /g)].map((m) => m.index).sort((a, b) => Math.abs(a - t.length / 2) - Math.abs(b - t.length / 2))[0];
  return at ? [t.slice(0, at) + '.', cap(t.slice(at + 2))] : [t];
}
function trained(r) {
  const all = r.trainedCrew || [], T = TRAINED[(r.aircraft === 'c172' ? 'c172-' : '') + r.facts?.kind] || TRAINED[r.facts?.kind];
  if (!all.length) return ['No corrective action required.'];
  const lines = (a) => a.flatMap(split).flatMap(fit);
  return T && all.length >= T[0] ? [...T.slice(1), ...lines(all.slice(T[0]))] : lines(all);
}
function factors(r) {
  const long = r.timeline?.map((e) => /^Long landing: (\d+) m/.exec(e.text)).find(Boolean);
  return (r.contributing || []).map((c) => (long && /touchdown was too far down/.test(c) ? `Touchdown was ${num(long[1])} m beyond the threshold.` : c));
}
const quotes = (a) => a.map((t) => t.replace(/"([^"]*)"/g, '“$1”'));
/** The first line sums up; the engine's own findings follow it. */
function survival(r) {
  const S = r.survival || [], e = r.evacuation || {}; if (!S.length) return [];
  const a = [];
  if (/^The energy of the impact/.test(S[0])) return ['The impact was not survivable.'];
  if (S.some((x) => /lowered the number of injuries/.test(x))) a.push('The brace call reduced injuries.');
  if (e.done && e.seconds && !e.estimated) a.push(`Evacuation took ${e.seconds} seconds.`);
  else if (S.some((x) => /stayed in their seats/.test(x))) a.push('Everyone remained seated.');
  return a.length ? [a.join(' '), ...S.filter((x) => !/stayed in their seats/.test(x))] : S;
}

// ---------------------------------------------------------------------------- licence
export function licenceView(lic, ac) {
  const n = AC_SHORT[ac], act = lic?.action;
  if (act === 'suspended') return { label: `${n} suspended`, text: `Pass the ${n} checkride to restore your licence.`, tone: 'accident' };
  if (act === 'recheck') return { label: `${n} re-check required`, text: `Repeat lesson ${String(lic.need?.id || '').replace(/\D/g, '')} to restore your ${n} licence.`, tone: 'incident' };
  if (act === 'note') return { label: 'Incident recorded', text: lic.held ? `Your ${n} licence ${lic.held === 'suspended' ? 'stays suspended' : 'still needs a re-check'}.` : `Your ${n} licence remains valid.`, tone: 'incident' };
  return { label: 'No action', text: 'No action required.', tone: 'normal' };
}

/** Which event the timeline opens with. */
function mainEvent(r) {
  const T = r.timeline || [], f = r.facts || {}, at = (re) => T.findIndex((e) => re.test(e.text));
  const KIND = { 'hard-landing': /^Hard landing/, 'gear-collapse': /collapsed/, belly: /^Touchdown with the gear up/, 'nose-gear': /^The nose touched/, 'tail-strike': /^The tail/, 'wing-strike': /struck the ground, bank/, 'pod-strike': /touched the ground/, 'tyre-burst': /tyres burst/, overrun: /^Left the end/, 'veer-off': /^Left the pavement/, 'taxi-contact': / hit /, collision: /^Collision/, ditching: /^Touched the water/, 'high-energy': /^Hit the/ };
  const evac = r.evacuation?.needed ? at(/^(Evacuation ordered|No order from)/) : -1, i = evac >= 0 ? evac : KIND[f.kind] ? at(KIND[f.kind]) : r.class === 'normal' ? -1 : at(/fire warning|failed|Loss of cabin|Vertical load|incursion|without a clearance|stalled|fault|failure/);
  const td = T.findLastIndex((e) => /^Touchdown/.test(e.text));
  return Math.max(0, i >= 0 ? i : td);
}
function evacuation(r) {
  const e = r.evacuation || {}, dead = r.injuries.fatal >= r.souls.total;
  if (e.ordered) return `Ordered · ${Math.round(e.t || 0)} s`;
  if (dead && !e.by) return 'Not possible';
  if (e.by) return r.aircraft === 'c172' ? 'Self-evacuated' : 'By cabin crew';
  return e.needed ? 'Not ordered' : 'Not needed';
}

/** Everything the screens show about one flight. */
export function reportView(r) {
  const n = r.souls, i = r.injuries, f = r.facts || {}, mark = markOf(r.class), crew = [`${n.pilots} ${s(n.pilots, 'pilot')}`, n.cabinCrew && `${n.cabinCrew} cabin crew`].filter(Boolean);
  return {
    id: r.id, cls: r.class, mark, aircraft: r.aircraft, name: AC_NAME[r.aircraft] || r.aircraft, short: r.aircraft === 'a320' ? 'A320' : 'C172',
    title: r.class === 'occurrence' && /firm touchdown/i.test(r.probableCause) ? 'Firm landing' : shortTitle(r.title), human: human(r), cause: cause(r), causeLabel: r.class === 'normal' ? 'Flight data' : 'Probable cause',
    total: n.total, manifest: [n.passengers && pax(r), ...crew].filter(Boolean), counts: [['Unhurt', n.total - injured(r)], ['Minor', i.minor], ['Serious', i.serious], ['Fatal', i.fatal]],
    licence: { ...licenceView(r.licence, r.aircraft), need: r.licence?.need || null }, damage: cap(r.damage), fire: r.fire ? 'Yes' : 'No', evacuation: evacuation(r), estimated: !!r.evacuation?.estimated,
    events: (r.timeline || []).map((e) => event(e, f, r)), main: mainEvent(r), pitch: hit(f, f.kind)?.survivable === false ? hit(f, f.kind).pitch : 0,
    duties: (r.captainDuties || []).map((d) => ({ label: DUTY.find(([re]) => re.test(d.text))?.[1] || d.text, done: d.done })), trained: quotes(trained(r)), factors: quotes(factors(r)), survival: quotes(survival(r)),
    debrief: { lead: lead(r), follow: follow(r) }, drawing: drawing(r),
  };
}

/** A safety event of an older logbook: only the facts that were stored. No timeline, no guess. */
export function oldEventView(e) {
  const i = e.injuries, ac = AC_NAME[e.aircraft] ? e.aircraft : 'a320';
  return {
    old: true, cls: String(e.class || 'incident'), mark: markOf(e.class), aircraft: ac, name: AC_NAME[ac], short: ac === 'a320' ? 'A320' : 'C172', title: shortTitle(e.title), human: 'Full report unavailable.', cause: e.cause ? brief(e.cause, 28) : 'Not recorded.', causeLabel: 'Probable cause',
    counts: i ? [['Minor', i.minor || 0], ['Serious', i.serious || 0], ['Fatal', i.fatal || 0]] : [], manifest: [], damage: e.damage ? cap(String(e.damage)) : '', licence: { suspended: { label: `${AC_SHORT[ac]} suspended`, tone: 'accident' }, recheck: { label: `${AC_SHORT[ac]} re-check required`, tone: 'incident' }, note: { label: 'Incident recorded', tone: 'incident' } }[e.action] || { label: 'No action', tone: 'normal' },
    drawing: drawing({ aircraft: ac, class: e.class, injuries: {}, souls: {} }, []),
  };
}

/** One line for a safety event in the logbook. It is made when the flight is saved, or from the few facts of an older event. */
export function eventLine(e, r) {
  const f = r?.facts, m = f && hit(f, f.kind), t = shortTitle(e.title), dead = e.injuries?.fatal || 0;
  if (m?.kind === 'hard-landing') return `Hard landing at ${num(m.fpm)} ft/min`;
  if (m?.kind === 'gear-collapse' && /sink rate/.test(r.probableCause)) return 'Gear collapse after a hard landing';
  if (m?.kind === 'overrun') return (r.contributing || []).some((c) => /too far down/.test(c)) ? 'Late touchdown led to an overrun' : `Runway overrun at ${m.kt} kt`;
  if (r && dead >= r.souls.total) return `${t}. No survivors.`;
  return dead ? `${t}. ${Word(dead)} died.` : t;
}

// ---------------------------------------------------------------------------- the technical drawing (608 x 380, nose to the left, right wing up)
const A320 = `<g id="ID"><path d="M223 177 317 18l16-7-4 20-28 113 1 34H223ZM431 176l43-55h12l-9 61Z" fill="#15384d"/><path d="m228 170 89-142 11-4m-42 150 1-30 31-110m-20 110h-12l-36-13m17-35 29 11 21 5m-32-48 22 7 10 1m123 100 36-44m-14 49 14-43" opacity=".75"/>
<path d="M234 114h34l13 6v10l-15 7h-32q-5-10 0-23Z" fill="#0c2232"/><path d="M241 115v21m19-21v21m-5-21v21m18-17v12m-40-6h31m-8-18 30 11m-14 20 32 13"/>
<path d="M121 190q1-9 18-15t43-7h206q31 0 73 10l30 9v3" fill="#17394b"/><path d="M127 184q18-12 41-12h221q31 0 72 9M161 170v20m225-22v22m50-15v15M141 183l9-3 3-5-10 4Zm33-13h6v11h-6Zm206 0h-6v11h6Zm-126 0v8h6v-8m5 0v8h6v-8"/>
<path stroke-width="3" stroke-dasharray="2 4" d="M186 176h64m28 0h90"/><path d="M290 160v17h11v-17zM294 160v17m-4-8h10M171 185h10v4h-10z"/><path d="m424 190 45-5 20 5" fill="#294a62"/></g>`;
const C172 = `<g id="ID"><path d="M236 176V28q0-6 6-7l44 2q8 1 8 8l4 145Z" fill="#15384d"/><path d="M243 176V24m44 152-4-150m-47 82 54 1m-48-44 47 1m-46 45h45m-49-65h47m4 145V96m-9-2 8 2" opacity=".75"/>
<path d="M390 178l2-46q0-4 4-4l18 2q4 0 4 5l3 47Z" fill="#15384d"/><path d="M405 129l2 51m-14-36 25 1" opacity=".75"/>
<path d="M170 190q0-8 8-10l14-3 34-6 8-3h58l12 4 88 11 24 4v3" fill="#17394b"/><path d="M178 183v7m14-13v13m34-19v19m8-16 8 3v13m44-20-4 7v13m22-18 82 12M200 176v14m-18-8 32-5M247 170h34v12h-34z"/><path d="M170 190h-6v-40q0-4 3-4t3 4v33" fill="#0c2232"/>
<path d="M390 190l28-3 8 3" fill="#294a62"/></g>`;
const FRAME = { a320: 'M120 140V38h368v106M120 39l-6 6m374-6 6-6M120 336h368', c172: 'M164 140V8h262v112M164 9l-6 6m268-6 6-6M164 366h262' };
// damage points on each airframe; the left side of the aircraft is the lower half
const AT = {
  a320: { noseGear: [176, 190], leftGear: [294, 211], rightGear: [294, 169], leftWing: [322, 354], rightWing: [322, 26], leftEngine: [252, 255], rightEngine: [252, 125], tail: [462, 190], fuselage: [336, 190], flaps: [298, 262], tank: [294, 169], nose: [121, 190], clear: [167, 191] },
  c172: { noseGear: [182, 190], leftGear: [264, 209], rightGear: [264, 171], leftWing: [264, 352], rightWing: [264, 28], leftEngine: [182, 190], rightEngine: [182, 190], tail: [418, 190], fuselage: [264, 190], flaps: [290, 250], tank: [264, 120], nose: [167, 190], clear: [214, 191] },
};
const PART = { noseGear: 'NOSE GEAR', leftGear: 'LEFT GEAR', rightGear: 'RIGHT GEAR', leftWing: 'LEFT WING', rightWing: 'RIGHT WING', leftEngine: 'LEFT ENGINE', rightEngine: 'RIGHT ENGINE', tail: 'TAIL', fuselage: 'FUSELAGE' };
/** [{ label, at: [part, ...] }]: only what the flight recorded. */
export function damagePoints(r) {
  const f = r.facts || {}, I = f.impacts || [], c172 = r.aircraft === 'c172', out = [], put = (label, ...at) => { if (!out.some((m) => m.label === label)) out.push({ label, at }); };
  const total = I.some((e) => !e.survivable) || (f.lost && r.injuries.fatal);
  if (total) { put(I.some((e) => !e.survivable && e.surface !== 'air') ? 'IMPACT' : 'STRUCTURE LOST', I.length ? 'nose' : 'fuselage'); return out; }
  for (const e of I) {
    if (e.kind === 'overrun' || e.kind === 'veer-off') continue;   // the place where it left the runway is not damage
    if (e.kind === 'hard-landing') { if (e.parts.includes('noseGear')) put('NOSE GEAR', 'noseGear'); else put('GEAR INSPECTION', 'leftGear'); continue; }
    if (e.kind === 'tyre-burst') { put('MAIN TYRES', 'leftGear', 'rightGear'); continue; }
    if (e.kind === 'ditching') { put('WATER IMPACT', e.parts.includes('tail') ? 'tail' : 'fuselage'); continue; }
    if (e.kind === 'nose-gear') { put('NOSE GEAR', 'noseGear'); continue; }
    const p = e.parts, main = p.includes('leftGear') || p.includes('rightGear');
    if (main) put('MAIN GEAR', p.includes('leftGear') ? 'leftGear' : 'rightGear');
    for (const k of p) if (!(main && /Gear$/.test(k) && k !== 'noseGear') && PART[k]) put(PART[k], k);
    if (e.tank && e.kind !== 'collision') put('FUEL TANK', 'tank');
  }
  for (const e of r.timeline || []) { const m = /^Engine ?(\d)? fire warning/.exec(e.text); if (m) put(c172 ? 'ENGINE FIRE' : `ENGINE ${m[1]} FIRE`, m[1] === '2' ? 'rightEngine' : 'leftEngine'); if (/^Flaps damaged/.test(e.text)) put('FLAPS', 'flaps'); }
  if (!out.length) put(r.damage === 'none' ? 'NO DAMAGE' : 'INSPECTION', r.damage === 'none' ? 'clear' : 'fuselage');
  return out;
}
function drawing(r, pts = damagePoints(r)) {
  const ac = r.aircraft === 'c172' ? 'c172' : 'a320', P = AT[ac], dead = r.injuries.fatal >= r.souls.total;
  const tint = r.class === 'accident' ? (dead ? '#c1d4e4' : '#ff9b67') : pts[0]?.label === 'NO DAMAGE' ? '#62d6ff' : '#ffb224';
  const free = { TL: [55, 97, 88], BL: [55, 277, 299], TR: [553, 97, 88], BR: [553, 277, 299] }, marks = [];
  const outer = ({ at }) => { const x = P[at[0]][0]; return x <= 340 ? x : 1e3 - x; };   // the outermost point takes the near label place, so that no two lines cross
  for (const { label, at } of pts.slice(0, 4).sort((a, b) => outer(a) - outer(b))) {
    const q = at.map((k) => P[k]), [x, y] = q[0], dot = q.map(([a, b]) => `<circle cx="${a}" cy="${b}" r="${/^(NO DAMAGE)$/.test(label) ? 5 : label === 'IMPACT' ? 6 : 9}"/>`).join('');
    if (label === 'NO DAMAGE') { marks.push(`<path d="M${x} ${y} ${x - 53} ${y + 51}H34"/>${dot}<text x="34" y="263">${label}</text>`); continue; }
    if (at[0] === 'nose') { marks.push(`<path d="M${x} ${y} ${x - 47} 237H38"/>${dot}<text x="38" y="258">${label}</text>`); continue; }
    const v = y < 190 ? 'T' : 'B', h = x <= 340 ? 'L' : 'R', key = [v + h, v + (h === 'L' ? 'R' : 'L'), (v === 'T' ? 'B' : 'T') + h, (v === 'T' ? 'B' : 'T') + (h === 'L' ? 'R' : 'L')].find((k) => free[k]), [lx, ly, ty] = free[key]; delete free[key];
    const left = lx < 300, run = Math.abs(y - ly) - 2, elbow = left ? Math.max(lx + 20, x - run) : Math.min(lx - 20, x + run);
    marks.push(`<path d="M${x} ${y} ${elbow} ${ly}H${lx}"/>${dot}<text x="${lx}" y="${ty}"${left ? '' : ' text-anchor="end"'}>${label}</text>`);
  }
  return `<svg class="blue" viewBox="0 0 608 380" fill="none" stroke="#bce5fa" stroke-width="1.25" stroke-linejoin="round" role="img" aria-label="Plan view of the ${AC_NAME[ac]}. ${pts.length ? list(pts.map((p) => cap(p.label.toLowerCase()))) + '.' : ''}">
<g opacity=".3"><path d="M20 190H588M304 0V380" stroke-dasharray="4 5"/><circle cx="304" cy="190" r="150" stroke-dasharray="2 8"/><path d="${FRAME[ac]}" stroke-width=".85"/></g>
${(ac === 'c172' ? C172 : A320).replace('ID', 'plan')}<use href="#plan" transform="translate(0 380)scale(1 -1)"/>
<g stroke="${tint}" color="${tint}" stroke-width="1.7">${marks.join('')}</g></svg>`;
}
