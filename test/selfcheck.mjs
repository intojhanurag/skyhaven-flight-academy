// Self-check: the AI pilot flies a complete flight in both aircraft, with no graphics.
// Run: npm test          (add "-v" to print the pilot's narration and a trace)
// It fails if the aircraft crashes, lands hard, lands off the runway, or does not park.
import assert from 'node:assert';
import { Aircraft, Weather } from '../src/physics.js';
import { AIPilot } from '../src/autopilot.js';
import { AIRPORT, onRunway } from '../src/airport.js';

const verbose = process.argv.includes('-v');
const only = process.argv.find((a) => a === 'c172' || a === 'a320');

function fly(type, wxOpts) {
  const wx = new Weather(wxOpts);
  const ac = new Aircraft(type);
  const stand = type === 'c172' ? AIRPORT.stands.G1 : AIRPORT.stands.R1;
  ac.placeOnGround(stand.x, stand.z, stand.hdg);
  ac.coldAndDark();
  const ai = new AIPilot(ac, wx);
  const dt = 1 / 60;
  let t = 0, phase = '', touchdown = null, maxBank = 0, minIasAir = 999, next = 0, sink = 0, top = 0, lost = 0;
  const damage = [];
  while (!ai.done && t < 3600) {
    ai.update(dt);
    ac.step(dt, wx);
    t += dt;
    for (const n of ai.narration.splice(0)) if (verbose) console.log(`   [${n.kind}] ${n.text}`);
    for (const e of ac.events.splice(0)) {
      if (e.type === 'touchdown' && !touchdown) touchdown = e;
      if (e.type === 'damage') damage.push(e.text);
      if (verbose && e.type !== 'engineStarted') console.log('   EVENT', JSON.stringify(e));
    }
    if (ai.phase !== phase) {
      phase = ai.phase;
      console.log(`${type} t=${t.toFixed(0).padStart(4)}s  ${phase.padEnd(12)} x=${ac.x.toFixed(0)} z=${ac.z.toFixed(0)} alt=${ac.altFt.toFixed(0)}ft ias=${ac.ias.toFixed(0)}kt hdg=${ac.hdg.toFixed(0)}`);
    }
    if (verbose && t >= next) {
      next = t + (ac.onGround ? 10 : 5);
      console.log(`      t=${t.toFixed(0)} x=${ac.x.toFixed(0)} z=${ac.z.toFixed(0)} alt=${ac.altFt.toFixed(0)} ra=${ac.ra.toFixed(0)} ias=${ac.ias.toFixed(0)} vs=${ac.vs.toFixed(0)} hdg=${ac.hdg.toFixed(0)} pitch=${ac.pitch.toFixed(1)} roll=${ac.roll.toFixed(1)} thr=${ac.ctl.throttle.toFixed(2)} flap=${ac.surf.flapPos.toFixed(1)} gs=${(ac.gs / 0.5144).toFixed(0)}`);
    }
    if (!ac.onGround) { maxBank = Math.max(maxBank, Math.abs(ac.roll)); if (ac.airTime > 5) minIasAir = Math.min(minIasAir, ac.ias); }
    if (type === 'a320' && ['climb', 'crosswind', 'downwind'].includes(ai.phase) && ac.x > -14000) { sink = Math.min(sink, ac.vs); top = Math.max(top, ac.altFt); lost = Math.max(lost, top - ac.altFt); }   // up to the point where it slows down for the approach
    if (ac.crashed) break;
  }
  console.log(`${type} result: time ${(t / 60).toFixed(1)} min, touchdown ${touchdown ? Math.round(touchdown.fpm) + ' fpm at x=' + touchdown.x.toFixed(0) + ' z=' + touchdown.z.toFixed(1) + ' ' + touchdown.kt.toFixed(0) + ' kt pitch ' + touchdown.pitch.toFixed(1) : 'none'}, max bank ${maxBank.toFixed(0)}, min airspeed ${minIasAir.toFixed(0)} kt, fuel left ${ac.fuelKg.toFixed(0)} kg, parked at x=${ac.x.toFixed(0)} z=${ac.z.toFixed(0)}`);
  assert(!ac.crashed, `${type} crashed: ${ac.crashReason} (phase ${ai.phase})`);
  assert(ai.done, `${type} did not finish, stuck in phase ${ai.phase}`);
  assert(touchdown, `${type} never touched down`);
  assert(touchdown.fpm < ac.spec.limits.hardVS, `${type} hard landing ${touchdown.fpm.toFixed(0)} fpm`);
  assert(onRunway(touchdown.x, touchdown.z), `${type} touched down off the runway`);
  assert(touchdown.x > -1500 && touchdown.x < -300, `${type} touchdown point x=${touchdown.x.toFixed(0)} is outside the touchdown zone`);
  assert(damage.length === 0, `${type} damage: ${damage.join(' | ')}`);
  assert(minIasAir > ac.spec.speeds.vs0, `${type} flew too slowly: ${minIasAir.toFixed(0)} kt`);
  assert(Math.hypot(ac.x - stand.x, ac.z - stand.z) < 12, `${type} did not park at the stand`);
  if (type === 'a320') { console.log(`${type} fastest descent between take-off and the approach: ${Math.round(sink)} fpm, ${Math.round(lost)} ft lost`); assert(sink > -500 && lost < 150, `${type} descends after take-off: ${sink.toFixed(0)} fpm, ${lost.toFixed(0)} ft`); }
  assert(ac.gs < 0.2 && !ac.anyEngine, `${type} is not shut down`);
}

const cases = [
  ['c172', { windDir: 90, windKt: 6 }],
  ['a320', { windDir: 90, windKt: 6 }],
  ['c172', { windDir: 140, windKt: 10, gustKt: 4, turbulence: 0.15 }],
  ['a320', { windDir: 40, windKt: 14, gustKt: 5, turbulence: 0.2 }],
];
for (const [type, wx] of cases) {
  if (only && only !== type) continue;
  console.log(`\n=== ${type}  wind ${wx.windDir}/${wx.windKt}${wx.gustKt ? ' gust +' + wx.gustKt : ''} ===`);
  fly(type, wx);
}
console.log('\nSELF-CHECK OK');
