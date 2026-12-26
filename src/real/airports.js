// Real runways. Runway ends: OurAirports runways.csv (public domain), read 2026-12-26. Elevations: feet above mean sea level.
// geoid = height of mean sea level above the WGS84 ellipsoid at the airport, metres (EGM2008).
// from = the end where the landing starts (in the game: end '09', always +X), to = the far end (end '27').
const FT = 0.3048;
const end = (name, lat, lon, ft, geoid, ils) => ({ name, lat, lon, ft, h: ft * FT + geoid, ils });
export const AIRPORTS = {
  LOWI: {
    icao: 'LOWI', name: 'Innsbruck', towerFreq: '120.100', width: 45,       // 45 m, the same as Skyhaven: world.js reads the width once, when it loads
    from: end('26', 47.261632, 11.357028, 1900, 49.62, ['OEV', '111.10']), to: end('08', 47.258801, 11.330922, 1913, 49.62, ['OEJ', '109.70']),
    magHdg: 257,                            // magnetic course of the landing runway, shown on every instrument
    towerView: [-300, 48, -330],
  },
};
