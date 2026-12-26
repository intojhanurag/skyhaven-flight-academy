<div align="center">

# Skyhaven Flight Academy

**A flight simulator in your browser. You fly it the way real pilots do.**

[![Play now](https://img.shields.io/badge/PLAY%20NOW-skyhaven--flight--academy.onrender.com-ffb547?style=for-the-badge)](https://skyhaven-flight-academy.onrender.com)

[![tests](https://github.com/intojhanurag/skyhaven-flight-academy/actions/workflows/test.yml/badge.svg)](https://github.com/intojhanurag/skyhaven-flight-academy/actions/workflows/test.yml)
![three.js r170](https://img.shields.io/badge/three.js-r170-049ef4)
![no build step](https://img.shields.io/badge/build%20step-none-2ea44f)
![licence GPL-2.0](https://img.shields.io/badge/licence-GPL--2.0-blue)

[![The home page: a Cessna 172 on the runway at sunset](docs/menu.jpg)](https://skyhaven-flight-academy.onrender.com)

</div>

No install. No account. Open the link on a computer with a keyboard and fly.

You start on a **Cessna 172**, the small propeller aircraft on which most student pilots learn. Then you move up to the **Airbus A320**, the passenger jet that most airlines fly. In both you do what the real crew does: checklists, radio calls, the correct speeds, the autopilot, an instrument approach. An instructor tells you each step until you can do it alone.

> The first load on the free server can take about a minute. After that it is fast.

![Take-off at sunset](docs/takeoff.gif)

## What you can do

| | |
|---|---|
| **Fly from airport to airport** | Gate to gate. An A320 airline flight of 85 nautical miles and a Cessna trip of 37. Fuel plan, weather at both ends, radio hand-offs, top of descent, a diversion if the weather closes. |
| **Build a career** | Seven ranks, from Cadet to Training Captain. Each landing gets a grade. A pilot record keeps your history. One "flight of the day", one attempt. |
| **Learn in the flight school** | 11 lessons, from the first taxi to an A320 landing on instruments. |
| **Handle 34 emergencies** | Engine failure, engine fire, windshear, loss of cabin pressure, bird strike, gear failure, ditching on water, smoke in the cabin, a sick passenger, a traffic conflict and more. |
| **Command the cabin** | The A320 has 150 passengers, cabin crew, galleys and toilets. You give the orders: seat belts, brace, evacuate. |
| **Answer for the result** | An accident has fire, smoke, the fire service and an evacuation on the slides. Then an investigation report names the cause. Every pilot error has its real consequence. |
| **Take the checkrides** | A private pilot exam and an A320 type rating exam, with a strict examiner. |
| **Watch a pilot** | The computer flies a full flight and tells you what it does. You can take control at any time. |
| **Fly with friends** | People on the same link see each other in the sky. |

## Pictures

| | |
|---|---|
| ![A320 flight deck on final approach](docs/cockpit-a320.jpg) A320 flight deck | ![Cessna 172 at sunrise](docs/cockpit-c172.jpg) Cessna 172 at sunrise |
| ![The flight plan on the navigation display](docs/route.jpg) En route, with the flight plan on the map | ![Night approach](docs/night.jpg) Night approach |
| ![The passenger cabin](docs/cabin.jpg) The cabin | ![On stand at Varnholt](docs/varnholt.jpg) On stand at the destination |
| ![A320 on final approach at sunset](docs/hero.jpg) Final approach at sunset | ![Flights page](docs/flights.jpg) Flights and dispatch |

## Controls

| Key | Action | Key | Action |
|---|---|---|---|
| `W` `S` | Pitch (nose down, nose up) | `G` | Landing gear |
| `A` `D` | Roll | `[` `]` | Flaps |
| `Q` `E` | Rudder | `Space` | Wheel brakes |
| `R` `F` | Power | `B` | Parking brake |
| `Z` | Autopilot | `X` | Speed brake (A320) |
| `Enter` | Next radio call | `M` | MAYDAY |
| `V` or `1` to `6` | Change the view | `O` | Switch panel |
| `H` | Hints on or off | `Esc` | Pause |
| `7` `8` `9` `0` | Cabin: prepare, brace, evacuate, remain seated | `,` `.` | Time slower, faster (cruise only) |
| `F7` `F8` | Divert, stay on route | `Shift`+`B` | Altimeter setting |
| `` ` `` or a click on a display | Cockpit: one display large | `K` | Full words of the instructor |

The game shows the other keys when you need them.

## The world

Three airports in one continuous world, with a coast, a river, a snow ridge, towns, roads and night lighting.

| Airport | Code | Runway | Notes |
|---|---|---|---|
| Skyhaven International | VSKH | 09/27 | Home base, instrument landing system |
| Varnholt | VSVH | 05/23, 2,700 m | 1,200 ft above the sea, behind the ridge |
| Merrowby | VSMY | 12/30, 850 m | Grass airfield, no tower, no instrument approach |

One real airport (Innsbruck, Austria) is available with Google Photorealistic 3D Tiles when the server has a map key.

## Run it on your computer

```sh
git clone https://github.com/intojhanurag/skyhaven-flight-academy
cd skyhaven-flight-academy
npm install
npm start
```

Open http://localhost:8080. Chrome, Edge, Safari or Firefox.

## How it is built

- **Rendering:** [three.js](https://threejs.org) r170 on WebGL.
- **Code:** plain JavaScript modules. There is no framework and no build step: the browser loads the source files as they are.
- **Server:** one Node file with no dependencies. It serves the files and relays multiplayer positions.
- **Size:** about 22,000 lines of game code.

| Folder | Contents |
|---|---|
| [`src/physics.js`](src/physics.js) | Flight model: lift, drag, thrust, ground contact, failures, damage |
| [`src/autopilot.js`](src/autopilot.js), [`src/instruments.js`](src/instruments.js) | Autopilot modes and the cockpit displays |
| [`src/monitor.js`](src/monitor.js), [`src/outcome.js`](src/outcome.js), [`src/report.js`](src/report.js) | The examiner, the result of an accident, the investigation report |
| [`src/route-*.js`](src), [`src/nav.js`](src/nav.js), [`src/fuelplan.js`](src/fuelplan.js) | Flights between airports: plan, radio, rules, fuel |
| [`src/world*.js`](src), [`src/terrain.js`](src/terrain.js) | Terrain, airports, sky, weather, night |
| [`src/cabin/`](src/cabin) | Passengers, crew, evacuation |
| [`src/scenarios.js`](src/scenarios.js), [`src/school.js`](src/school.js) | Lessons, emergencies, exams |
| [`test/`](test), [`dev/check/`](dev/check) | Tests |

## Tests

```sh
npm test               # flight model, accident results, 20 situations, route flights (Node, about 1 minute)
npm run test:browser   # plays lessons, emergencies and both exams in headless Chrome
```

The Node tests fly each situation two times: one time correctly, which must pass, and one time wrongly, which must fail.

## Real-world map (optional)

Set `GOOGLE_MAPS_KEY` in the environment (or in a file `.env.local`) to turn on the Innsbruck airport. Restrict the key to your own website address first: the browser can read it. Without the key the game uses the Skyhaven world only.

## Credits and licence

GPL-2.0-only. See [LICENSE](LICENSE).

The game uses sounds and aircraft models from the [FlightGear](https://www.flightgear.org) project (GPL-2.0), people from Microsoft Rocketbox (MIT), and CC0 textures and sounds. All sources and authors are in [CREDITS.md](CREDITS.md).

This is a training game. It is not approved for real flight training.
