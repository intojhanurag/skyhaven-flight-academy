// Check of the Earth <-> game frame and the airport data. Run: node dev/check/real-frame.mjs
import assert from 'node:assert/strict';
import { AIRPORTS } from '../../src/real/airports.js';
import { makeFrame, THR_X } from '../../src/real/frame.js';
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b} (+-${tol})`);
for (const a of Object.values(AIRPORTS)) {
  const f = makeFrame(a), thr = f.local(a.from.lat, a.from.lon, a.from.h), end = f.local(a.to.lat, a.to.lon, a.to.h);
  near(thr.x, THR_X, 0.01, 'threshold x'); near(end.x, THR_X + f.length, 0.01, 'runway end x');
  for (const p of [thr, end]) { near(p.y, 0, 0.01, 'runway y'); near(p.z, 0, 0.01, 'runway z'); }
  assert.ok(f.tilt < 0.3, 'tilt'); assert.ok(f.length > 1200 && f.length < 4500, 'length');
  near(f.heading - a.magHdg, 4, 3, 'magnetic variation'); near(a.magHdg / 10, parseInt(a.from.name), 0.8, 'runway number');
  near(f.local(a.from.lat, a.from.lon, a.from.h + 100).y, 100, 0.01, 'up');
  // the altimeter: exact at both ends, and equal to the real height far away (20 km west, 20 km north)
  near(f.msl(THR_X, 0) / 0.3048, a.from.ft, 0.1, 'elevation at the threshold'); near(f.msl(end.x, 0) / 0.3048, a.to.ft, 1.5, 'elevation at the far end');
  for (const [dLat, dLon] of [[0, -0.265], [0.18, 0]]) { const p = f.local(a.from.lat + dLat, a.from.lon + dLon, a.from.h + 1000); near(p.y + f.msl(p.x, p.z), a.from.ft * 0.3048 + 1000, 5, 'height far away'); }
  console.log(a.icao, a.from.name, 'true heading', f.heading.toFixed(2), 'length', f.length.toFixed(0), 'tilt', f.tilt.toFixed(3));
}
console.log('frame check OK');
