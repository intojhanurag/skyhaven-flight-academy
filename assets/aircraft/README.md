# Aircraft models

These files are changed versions of free FlightGear aircraft. They are **not** under the licence of the rest of the game unless that is also GPL-2.0.

**Licence: GNU General Public License, version 2.** The full text is in `COPYING`. There is no warranty.

| File | Made from |
|---|---|
| `a320.glb`, `a320-cockpit.glb` | FlightGear A320-family, https://github.com/legoboyvdlp/A320-family, commit `5f03ec47266e223f613dc52fca0d6731f8266948` |
| `c172.glb`, `c172-cockpit.glb` | FlightGear c172p, https://github.com/c172p-team/c172p, commit `66ae50bd092ab2487caea3f53fbee7640920cdb9` |

## Authors

**A320-family.** Copyright (c) 2025 Josh Davidson, Jonathan Redpath, merspieler, Matthew Maring, Thorsten Herrmann, Semir Gebran. The project thanks Immersive Design Group for the aircraft it is based on.

**c172p.** Original by David Megginson. Gilberto Agostinho (gsagostinho), Wayne Bragg (wlbragg), Juan Vera del Campo (Juanvvc / ludomotico), onox, Fernando Barbosa (thevirtualfer), Daniel Dubreuil (Dany93), Jonathan Redpath (legoboyvdlp), Jonathan Schellhase (dg-505), Tuomas Kuosmanen (tigert), Anders Gidenstam (AndersG), Waldo Kitty (wkitty42), algefaen, Horacio, D-ECHO, Jarl Arntzen (jarlarntzen), Benedikt Hallinger, Sascha Reißner, Josh Davidson.

## Source

The unmodified source files are in `assets-src/aircraft/` (or run `node dev/aircraft-build/fetch.mjs`, which gets the exact commits above). The programs that make these files are in `dev/aircraft-build/`:

```
cd dev/aircraft-build && npm install && npm run fetch && npm run build
```

If you give the game to other people, give them these sources too, or tell them where to get them.

## What was changed (December 2026)

- AC3D files changed to GLB, with small numbers (Meshopt) and WebP pictures.
- Triangles that nobody can see were removed. Coarse round shapes (fuselage, engines, wheels) got more triangles.
- The animation tables of the XML files were put into the GLB nodes. Gear links that FlightGear solves while it runs were solved before and saved as poses.
- Real airline paint, registrations and makers' marks were removed from the pictures. The game paints its own "Skyhaven" livery on top.
- Cockpits: head-up display, tablets, warning lights that are off, and glow layers were removed. The light that comes through the windows was calculated and saved in the points of the model.
- C172 cockpit: a plain main panel, two dark displays and a dark footwell end were added, because the source keeps the displays in another add-on.
