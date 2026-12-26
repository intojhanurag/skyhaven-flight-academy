# People

Passengers, cabin crew and pilots. The game loads these files only when a cabin is needed, never with the page.

| File | What | Bytes |
|---|---|---|
| `people.glb` | 20 people, 3 levels of detail each, 22 bones, meshopt compressed | 991704 |
| `people.webp` | one picture sheet for all of them (clothes, faces, hair) | 788966 |
| `moves.json` | one walk and one run for men and for women | 26753 |

## Source and licence

- **Microsoft Rocketbox Avatar Library**, Copyright (c) 2020 Microsoft, **MIT**. https://github.com/microsoft/Microsoft-Rocketbox (commit `0943055db6ec570bcef9f2c8b41c9e5467c808f9`). Licence text: [LICENSE-ROCKETBOX.md](LICENSE-ROCKETBOX.md).
- glTF files made from it: **rocketbox-threejs** by ch-bas, release v0.3.0, **MIT**. https://github.com/ch-bas/rocketbox-threejs

Models used: Female_Adult 01 03 05 06 07 08 14, Male_Adult 02 03 08 12 14 16 20, Female_Child_01, Male_Child_01, Business_Female 01 04, Business_Male 01 06.

## What we changed

- The mesh of each person is made lighter in 3 levels (about 4300, 1500 and 780 triangles). A bone set of 22 bones replaces the full one.
- All pictures are smaller and in one sheet. In the game the clothes of some passengers get another colour.
- The business models wear the plain uniform of Skyhaven (navy, red scarf, shoulder marks). It is not the uniform of a real airline.
- Walk and run come from the Rocketbox animations. All other poses (sit, read, brace, mask, slide ...) are our own: `src/cabin/poses.js`.

## Build again

Put the two zips `low` and `animations` of rocketbox-threejs v0.3.0 in `assets-src/rocketbox/`, then: `cd dev/aircraft-build && npm install && node people.mjs`.
