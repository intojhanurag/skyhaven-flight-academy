// Tower, warnings and hints at a real airport. Same rules as at Skyhaven, other words. Free flight only: this is a training approach,
// not the published procedure of the real airport.
import { ATC, Callouts } from '../monitor.js';
import { AIRPORT, onRunway, approachGeometry } from '../airport.js';
import { smartHint } from '../scenarios.js';

const mag = (h) => String(Math.round((h + AIRPORT.hdgOffset + 720) % 360 / 10) * 10 || 360).padStart(3, '0');
const RWY = () => AIRPORT.runway.ends['09'].name;

export class RealATC extends ATC {
  get wind() { const w = this.s.wx; return super.wind.replace(/^wind \d+/, 'wind ' + mag(w.windDir)); }

  // ponytail: a copy of ATC.request() with other words. Upgrade: ATC in monitor.js reads its names from AIRPORT.
  request() {
    const s = this.s, ac = s.ac, c = this.clear, cs = this.cs, T = AIRPORT.name + ' Tower', rwy = 'runway ' + RWY();
    if (this.queue.length) return;
    if (ac.onGround) {
      if (s.flags.landed) {
        if (onRunway(ac.x, ac.z) || c.taxiIn) return;
        this._pilot(`${T}, ${cs}, runway vacated.`);
        this._atc(`${cs}, roger. Taxi to the apron.`, () => { c.taxiIn = true; }, 4, 'Taxi to the apron');
      } else if (ac.anyEngine && !c.takeoff) {
        this._pilot(`${T}, ${cs}, ready for departure, ${rwy}.`);
        this._atc(`${cs}, ${T}, ${this.wind}. Runway ${RWY()}, cleared for take-off. Stay in the valley.`, () => { c.takeoff = c.enter = true; this.state = 'departure'; }, 4, `Cleared for take-off · RWY ${RWY()}`);
      }
      return;
    }
    if (c.land) return;
    if (this.state === 'pattern' || this._onFinal()) {
      this._pilot(`${cs}, final ${rwy}.`);
      this._atc(`${cs}, ${this.wind}. Runway ${RWY()}, cleared to land.`, () => { c.land = true; }, 4, `Cleared to land · RWY ${RWY()}`);
    } else {
      const d = Math.round(Math.hypot(ac.x, ac.z) / 1852);
      this._pilot(`${T}, ${cs}, ${d} miles from the airport, ${Math.round(ac.altFt / 100) * 100} feet, inbound for landing.`);
      this._atc(`${cs}, ${T}. Cleared training approach ${rwy}. Mountains on both sides, stay in the valley. QNH 1013. Report final.`, () => { this.state = 'pattern'; }, 4, `Cleared training approach ${rwy} · Report final`);
    }
  }

  _atc(text, fn, delay, short) { super._atc(text.replace('Skyhaven Tower, roger MAYDAY', AIRPORT.name + ' Tower, roger MAYDAY'), fn, delay, short); }
}

export class RealCallouts extends Callouts {
  constructor(s, ground) { super(s); this.ground = ground; }
  update() {
    super.update();
    // The Skyhaven warning is silent near the field, because the land is flat there. Here the mountains start 2 km from the runway.
    const s = this.s, ac = s.ac;
    if (ac.crashed || ac.onGround || ac.airTime < 3 || ac.ra < 30 || Math.abs(ac.x) >= 9000 || Math.abs(ac.z) >= 2500 || this.warn.pullUp) return;
    if (Math.abs(approachGeometry('09', ac.x, ac.y, ac.z).xtk) < 500 && Math.abs(ac.vel[0]) < Math.abs(ac.vel[1]) * 0.35) return;   // along the runway line
    for (const [t, room] of [[11, 30], [22, 40]]) {
      if (ac.y - ac.vel[2] * t < this.ground.ahead(ac.x + ac.vel[1] * t, ac.z - ac.vel[0] * t) + room) {
        this.warn.pullUp = true;
        if (this.every('terr', 2.5)) { s.gpws('TERRAIN. TERRAIN. PULL UP!'); s.banner('TERRAIN — PULL UP', 'warn', 2.5); s.mon.add('terrain', 10, 'Terrain warning. You flew towards high ground.', { cooldown: 40 }); }
        return;
      }
    }
  }
}

const K = (k) => `<kbd>${k}</kbd>`;
export function hint(s) {
  const t = smartHint(s), ft = (h) => Math.round((h + AIRPORT.elevationFt) / 100) * 100;
  if (t.startsWith('Circuit:')) return `Stay in the valley, with mountains on both sides. To land: fly east past the city, turn back to heading ${mag(90)}. Autopilot: ${K('Z')}. Ask to land: ${K('Enter')}.`;
  if (t.startsWith('Leave the runway')) return `You have landed. Turn left at a taxiway to leave the runway, or press ${K('Esc')} to end the flight.`;
  if (t.startsWith('You are on final')) return `Training approach, runway ${RWY()}. Press ${K('Enter')} for landing clearance.`;
  if (t.startsWith('Engines are off')) return t;
  return t.replace('At 1500 ft', `At ${ft(1500)} ft`).replace('Level off at 1000 ft', `Level off at ${ft(1500)} ft and stay in the valley`).replace(/heading 090/, 'heading ' + mag(90));
}
