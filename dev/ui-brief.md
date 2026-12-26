# Skyhaven — look and feel rebuild

The owner played the game and said: "looks so bad", "first onboarding looks so bad", "no interesting UI that a child
or adult will love", "so much wall of text if I tap any section", "don't make it like a cartoon", "make it like a real
game", "pixel perfect". This file is the shared brief for every agent on the rebuild. Read all of it.

## 1. What a strict first-time player sees today (audit, 1440x900)

1. Home is a grey text dashboard: a 250 px sidebar of ten plain text links, a paragraph, three zeros, four text boxes.
   No picture, no aircraft, no reason to press anything. Nothing says "you are about to fly".
2. The live 3D behind the menu is hidden under a 93-97 % black layer, and the camera looks at an empty field.
3. Every section opens with a 30-60 word grey paragraph. "Be a Pilot" chapters are 500-word numbered lists.
   Emergencies are 14 identical boxes of small grey text. Nobody reads this.
4. There is no first-run flow. A new player gets the same dashboard as a captain.
5. Fonts are the system default. "B612 Mono" was named in the CSS but never loaded.
6. In flight the 3D world looks like a toy: flat saturated green ground with no texture, cotton-ball clouds,
   a plain blue gradient sky, no haze, no real shadows.
7. The cockpit view is two black beams and a flat black slab. No glareshield shape, no window frame, no depth.
8. The flight HUD is functional but generic: small boxes in four corners, no hierarchy, hints are one line of blue text.
9. Switch panel and checklist are plain lists of "OFF OFF OFF".
10. Debrief and pause are plain modals. A score of 100 and a crash feel the same.
11. Loading screen is one line of grey text.

## 2. Direction: "the flight deck at first light"

A serious flight simulator, presented like a modern AAA game front end. Cinematic and photographic, never cute.

- **The live 3D scene is the hero.** Menus are thin glass laid over a real aircraft in real light. Never cover the
  scene with a near-opaque black layer. Use local scrims (a gradient only behind text) so the picture stays alive.
- **Show, do not tell.** Every screen: one clear picture, one headline, one primary action. Text limits:
  page intro max 18 words; card body max 12 words; no paragraph longer than 2 lines in a menu. Long explanations
  move into steps, diagrams, tooltips, or are deleted.
- **Not a cartoon.** No emoji, no mascots, no rounded-blob illustration, no candy gradients, no purple.
  Illustration style is technical line art (aircraft three-views, instrument faces, airport charts): thin precise
  strokes, like a flight manual. Photographic realism in 3D; engineering drawing in 2D.
- **Flight-deck colour code, used with meaning** (tokens are in `css/base.css`): green = active/done,
  cyan = a value you can set/selected, amber = caution and the single action colour (primary buttons),
  red = warning/danger only, magenta = guidance (the path to follow). White for primary text. Do not use colour as
  decoration. One primary (amber) button per screen.
- **Type** (already loaded in `css/base.css`): `--display` Barlow Condensed for big headlines and labels
  (uppercase labels with wide tracking, headlines 44-88 px, weight 600/700); `--sans` Inter for reading;
  `--mono` B612 Mono for every number, key name and radio text (B612 is the typeface Airbus designed for cockpits).
- **Motion**: fast and physical. Page change 200-260 ms, `--ease`. Cards lift 2 px on hover. Numbers count up.
  Honour `prefers-reduced-motion`. Animate only `transform` and `opacity`.
- **Craft**: 8 px spacing grid; text contrast AA; hit targets min 36 px; visible focus ring; nothing clipped or
  overlapping at 1280x720, 1440x900 and 1920x1080; no layout shift on hover; no scroll bar where content fits.
- **Words**: simple English a 10-year-old can read. Short sentences. Real pilot terms, each explained once.
- Works with no network: no CDN, no remote fonts or images. Inline SVG and CSS only. No new npm packages.
  No build step: plain ES modules.

## 3. Who owns which files (never edit a file you do not own)

| Agent | Owns | Job |
|---|---|---|
| menu | `src/ui.js`, `css/menu.css` | Menu shell, home, first-run onboarding, every menu page, briefing, pause, debrief |
| school | `src/school.js`, `css/school.css` | "Be a Pilot" chapters as visual interactive lessons, and the Controls key diagram |
| hud | `src/main.js`, `index.html`, `css/hud.css` | Idle hero scene behind the menu, loading screen, everything on screen in flight |
| world | `src/world.js` | Sky, clouds, ground, water, light, haze: make the world look real |
| models | `src/models.js` | Aircraft exterior detail and the cockpit interior |
| lead | everything else (`css/base.css`, `src/scenarios.js`, physics, `server.js`, `dev/`, `package.json`) | Merge, test, review |

Each agent works in its own full copy of the project on its own port. Only the files you own are merged back.
If you need a change in a file you do not own, do not make it: say so in your final report, exactly (file, what, why).

## 4. Contracts between files (do not break these)

**`src/ui.js` exports, names and signatures fixed:** `store`, `initMenu(startFn)`, `showMenu(page)`, `hideMenu()`,
`menuOpen()`, `showModal(html, onClick)`, `closeModal()`, `modalOpen()`, `debriefHTML(r)`, `pauseHTML(title, canEnd)`.
`startFn(cfg)` gets the same `cfg` shapes as today. `store` keeps the same storage key and fields (new fields allowed).

**DOM hooks used by the automatic tests, must keep working:**
`#menu` gets class `hidden` when a flight runs; `#nav button[data-go="<page>"]` exists in the DOM for all ten pages
(home, school, lessons, watch, fly, emergencies, exams, multi, logbook, controls) at all times, also during onboarding;
`#licence` contains the licence text; `[data-brief]`, `[data-start]`, `[data-opt]`, `[data-go]` buttons keep their
meaning; `#modal` has class `open` when shown; `#modalBox` holds the modal; modal buttons use
`data-act="resume|end|retry|menu|next"`; `[data-ap="hdg-|hdg+|alt-|alt+|vs-|vs+|spd-|spd+"]` autopilot buttons;
`window.__sim` keeps `S, startSession, cam, setView, net, step`. Tests start flights with `__sim.startSession(cfg)`
and send `KeyboardEvent`s to `window`: no overlay may swallow keys or stop the simulation from starting.
`document.body` class is `idle` in the menu, `cockpit` or `external` in flight.

**New: menu tells the 3D scene what to show.** On every page change `ui.js` runs
`window.dispatchEvent(new CustomEvent('sky:menu', { detail: { page, arg, aircraft, wx, time } }))`.
`page` is one of the ten page names or `brief` or `onboard`. `aircraft` (`c172`|`a320`), `wx` (key of `WEATHER`),
`time` (key of `TIMES`: day, dusk, night, dawn) are set when the page has a choice (fly, watch, multi: the selected
options; brief: the scenario's own). `main.js` listens and changes the idle hero shot (aircraft, weather, light,
camera). The menu must look right over a bright sky and over a night scene.

**`src/school.js` exports:** `SCHOOL` = array of `{ id, title, short, minutes, icon, html }` (same six ids, same order:
path, safe, habits, wing, cockpit, radio; `short` = teaser of max 8 words; `icon` = inline SVG string, 48x48 viewBox,
`stroke="currentColor"`, line art; `html` = the whole chapter, root element `<div class="school" data-chapter="id">`),
`CONTROLS_HTML` (string, root `<div class="school controls">`, must fit a 640 px wide modal and a 1000 px page),
and `initSchool(root)` which adds delegated listeners to `root` for all interactive parts (safe to call once per root).
`ui.js` calls `initSchool` on `#menu` and on `#modal`. Inside chapter html use `<button data-go="school">`,
`data-go="school:<id>"` or `data-go="lessons"` for navigation: `ui.js` handles those clicks. When the reader finishes
a chapter, dispatch on the chapter root `new CustomEvent('sky:chapter-done', { bubbles: true, detail: { id } })`;
`ui.js` saves it in `store.data.school[id] = true` and shows progress. `ui.js` gives a chapter the full page area
(about 760-1100 px wide, full height) with only a small back control above it.

**`world.js`, `models.js`:** exported functions, arguments, return shapes and `userData` hooks stay exactly as they are.

## 5. How to check your work

- Your copy runs on your own port: `cd <your copy> && PORT=<port> node server.js` (start it in the background).
- Screenshot from the command line (headless Chrome, slow 3D but correct):
  `cd <your copy>/dev/check && URL=http://localhost:<port>/ OUT=<abs dir> NAME=home W=1440 H=900 JS="<js to run first>" WAIT=1500 node cdp.mjs one.mjs`
  `JS` runs in the page as the body of an async function (use `return` to print a value). Useful calls:
  `document.querySelector('#nav button[data-go=\"lessons\"]').click()`,
  `__sim.startSession({mode:'free',aircraft:'a320',wx:'clear',time:'dusk',start:'runway'})`, `__sim.setView('cockpit')`
  (views: cockpit, chase, tower, flyby, orbit), `__sim.step(20)` (run 20 s of flight at once).
  The script prints console errors. Then open the PNG and look at it. If you have a browser preview tool, you may use
  it instead, in your own new tab.
- Look at every screen you touch at 1280x720, 1440x900 and 1920x1080. Be your own strict reviewer: take the
  screenshot, list what is off (alignment, spacing, clipping, contrast, crowding, too many words, weak hierarchy),
  fix, shoot again. At least three review rounds. Do not stop at "it works".
- `node --check <file>` on each JS file you change. The browser console must be clean.
- Final report: what you changed, the screenshots' folder, what you could not finish, requests for other owners.
