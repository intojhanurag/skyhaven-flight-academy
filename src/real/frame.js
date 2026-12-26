// Earth (ECEF, metres) <-> the game's local frame (+X, +Y up, +Z right of +X, metres).
// +X = landing direction, landing threshold at x = -1500, both runway ends at y = 0. A rigid turn and a tilt (< 0.3 deg): nothing is bent.
import { Matrix4, Vector3, MathUtils } from 'three';
import { WGS84_ELLIPSOID } from '3d-tiles-renderer/three';

export const THR_X = -1500;
const RAD = MathUtils.DEG2RAD, EARTH_D = 2 * 6371000;
const ecef = (lat, lon, h) => WGS84_ELLIPSOID.getCartographicToPosition(lat * RAD, lon * RAD, h, new Vector3());

export function makeFrame(apt) {
  const A = ecef(apt.from.lat, apt.from.lon, apt.from.h), B = ecef(apt.to.lat, apt.to.lon, apt.to.h);
  const e = new Vector3(), n = new Vector3(), u = new Vector3();
  WGS84_ELLIPSOID.getEastNorthUpAxes((apt.from.lat + apt.to.lat) / 2 * RAD, (apt.from.lon + apt.to.lon) / 2 * RAD, e, n, u);
  const X = B.clone().sub(A), length = X.length(); X.normalize();
  const heading = (Math.atan2(X.dot(e), X.dot(n)) / RAD + 360) % 360;   // true heading of the landing
  const Z = new Vector3().crossVectors(X, u).normalize(), Y = new Vector3().crossVectors(Z, X);
  const toLocal = new Matrix4().makeBasis(X, Y, Z).setPosition(A.addScaledVector(X, -THR_X)).invert();
  const from = apt.from.ft * 0.3048, slope = (apt.to.ft - apt.from.ft) * 0.3048 / length;
  return {
    toLocal, heading, length,
    turn: (heading - 90) * RAD,        // rotate east-north-up directions (the sun) by this about +Y
    tilt: Math.acos(Math.min(1, Y.dot(u))) / RAD,
    local: (lat, lon, h) => ecef(lat, lon, h).applyMatrix4(toLocal),
    /** Height of the plane y = 0 above mean sea level at (x, z): field elevation, runway slope, curve of the Earth. */
    msl: (x, z) => from + (x - THR_X) * slope + ((x - THR_X) ** 2 + z * z) / EARTH_D,
  };
}
