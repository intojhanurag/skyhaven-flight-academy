# Skyhaven Flight Academy

A training-grade flight simulator that runs in the browser. No install. No account.

You fly a Cessna 172 and an Airbus A320 with real procedures: checklists, radio calls, speeds, autopilot, ILS approach.

## What is in it

- **Flights**: fly from one airport to another, gate to gate. An A320 airline flight (85 nm) and a Cessna 172 trip (37 nm), with fuel plan, weather, radio hand-offs, top of descent and a possible diversion.
- **Career**: seven ranks from Cadet to Training Captain, a grade for each landing, a pilot record and one flight of the day.
- **Flight school**: 11 lessons, from first taxi to an A320 ILS landing. An instructor tells you each step.
- **Free flight**: choose aircraft, weather, time of day and start point.
- **Emergencies**: 34 situations (engine failure, fire, windshear, decompression, bird strike, gear failure, ditching, smoke in the cabin, a sick passenger and more).
- **The cabin**: passengers, cabin crew, galleys and toilets in the A320. You give the cabin orders: seat belts, brace, evacuate.
- **Accidents have results**: fire, smoke, the fire service, an evacuation on the slides, and an investigation report that names the cause.
- **Checkrides**: a private pilot exam and an A320 type rating exam, with a strict score.
- **Watch a pilot**: the computer flies a full flight and you look. You can take control.
- **Fly with friends**: people on the same link see each other in the sky.
- **Be a Pilot**: short chapters on how a person becomes a real pilot.

## Run it

```sh
npm install
npm start
```

Open http://localhost:8080. Use a computer with a keyboard. Chrome, Edge, Safari or Firefox.

## Tests

```sh
npm test               # physics and procedure self-check
npm run test:browser   # plays lessons, emergencies and both exams in headless Chrome
```

## Real-world map (optional)

One real airport uses Google Photorealistic 3D Tiles. Set `GOOGLE_MAPS_KEY` in the environment (or in `.env.local`) to turn it on. Without the key the game uses the Skyhaven airport only.

## Built with

Three.js, plain HTML, CSS and JavaScript modules, and a small Node server with no other dependencies.

## Licence

GPL-2.0-only. See [LICENSE](LICENSE). The game uses sounds and aircraft models from the FlightGear project (GPL-2.0), and CC0 textures and sounds. All sources and authors are in [CREDITS.md](CREDITS.md).

This is a training game. It is not approved for real flight training.
