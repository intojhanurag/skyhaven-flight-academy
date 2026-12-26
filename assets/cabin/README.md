# A320 cabin

`cabin.glb`: walls, windows, overhead bins, service units with mask doors, 12 + 138 seats, partitions, 4 doors, 4 overwing hatches, 2 galleys, 3 lavatories, jump seats, service cart, bags. Meshopt compressed. Light from lamps and windows is baked into the points.

**Own work of this project**, GPL-2.0-only like the rest of the game. Every shape is made by code: `dev/aircraft-build/cabin.mjs`. No outside model or picture is used. The sizes are typical sizes of this aircraft type (seat pitch 0.785 m, cabin width 3.70 m); the doors are at the places of our own outside model.

Slides, rafts, masks, life vests, signs, belts, the jet bridge and the printed pictures (safety card, labels) are made in the browser: `src/cabin/*.js`. They are our own drawings too.

Build again: `cd dev/aircraft-build && npm install && node cabin.mjs`.
