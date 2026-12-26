# Recorded sounds: sources, authors, licences

All files are changed versions of the recordings below. "Changed" means: cut, looped, filtered, level set, and
encoded as AAC (.m4a). `build-sounds.py` in this folder holds every cut point and filter and rebuilds all files.

- **GPL-2.0** files come from two FlightGear aircraft. The licence text is `COPYING-GPL-2.0.txt`.
  - `c172p`: https://github.com/c172p-team/c172p at commit `66ae50bd092ab2487caea3f53fbee7640920cdb9`. Authors: the
    c172p team; the README credits Gilberto Agostinho for the sounds.
  - `A320-family`: https://github.com/legoboyvdlp/A320-family at commit `5f03ec47266e223f613dc52fca0d6731f8266948`.
    Copyright (c) 2025 Josh Davidson, Jonathan Redpath, merspieler, Matthew Maring, Thorsten Herrmann, Semir Gebran.
    Free software under version 2 of the GNU General Public License; WITHOUT ANY WARRANTY.
  - The unchanged originals ("source") are the WAV files in those repositories at those commits.
- **CC0 1.0** files come from Freesound (https://creativecommons.org/publicdomain/zero/1.0/). The page of each sound
  was checked for the CC0 mark on 2026-12-26. Credit is not required; we give it. The source is the public "HQ preview"
  (MP3, about 128 kbit/s), not the original upload.

## Not used, and why

- `A320-family/Sounds/SASA/**` (the CFM56 and V2500 engine set, APU, flap motor, wind): the repository gives no origin,
  and tags inside some files (year 2000, other names, "340_start") point to older sound packs.
- `chime.wav`, `crc.wav`, `A320_aircond.wav`, `Pack-In.wav`, `Pack-Out.wav`: marked GPL v3, which does not fit GPL-2.0.
- All voices (`GPWS/`, `Announce/`, `stall_voice.wav`, `V1.wav`).
- Freesound 152509, 152540, 491407: CC0, but made by a computer program, not recorded.

## Files

| File | Bytes | Source file | Author | Licence | What was changed |
|---|---|---|---|---|---|
| `a320-apu.m4a` | 90351 | [Jet Engine Start Cart.wav (J79 turbojet)](https://freesound.org/people/C-V/sounds/704945/), from 54.1 s | C-V | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `a320-cavalry.m4a` | 8780 | `A320-family/Sounds/Cockpit/cavalry-charge-loop.wav` | committed by Patrick Winters. File note: "GPLv2" | GPL-2.0 | whole file, 1.5 ms ramps at both ends, level set, mono AAC |
| `a320-climb-in.m4a` | 175425 | [A320 Airplane interior take off at 03-06](https://freesound.org/people/ralphloop/sounds/494824/), from 263.2 s | ralphloop | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `a320-cricket.m4a` | 9489 | `A320-family/Sounds/Cockpit/cricket.wav` | Jonathan Redpath. File note: "GPLv2" | GPL-2.0 | whole file, 1.5 ms ramps at both ends, level set, mono AAC |
| `a320-flaps.m4a` | 78197 | [140802_SXF_PlaneLandingInt.wav (Airbus A330)](https://freesound.org/people/blaukreuz/sounds/249439/), from 44.6 s | blaukreuz | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `a320-gear-door.m4a` | 17430 | [140802_SXF_PlaneLandingInt.wav (Airbus A330)](https://freesound.org/people/blaukreuz/sounds/249439/), from 67.2 s | blaukreuz | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
| `a320-gear-lock.m4a` | 14603 | [140802_SXF_PlaneLandingInt.wav (Airbus A330)](https://freesound.org/people/blaukreuz/sounds/249439/), from 70.3 s | blaukreuz | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
| `a320-gear-wind.m4a` | 102221 | [Landing approach Airbus A350-900 extend landing gear](https://freesound.org/people/Marschal/sounds/787789/), from 50.7 s | Marschal | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `a320-idle-ext.m4a` | 176273 | [Airport Jet Idle](https://freesound.org/people/craigsmith/sounds/817123/), from 59.8 s | craigsmith | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `a320-idle-in.m4a` | 175708 | [A320 Airplane interior take off at 03-06](https://freesound.org/people/ralphloop/sounds/494824/), from 106.9 s | ralphloop | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `a320-reverse-in.m4a` | 139812 | [Commercial Jet Landing - Interior](https://freesound.org/people/Filmscore/sounds/825409/), from 20.2 s | Filmscore | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `a320-shutdown.m4a` | 190970 | [Jet Engine Start Cart.wav (J79 turbojet)](https://freesound.org/people/C-V/sounds/704945/), from 102.9 s | C-V | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
| `a320-start.m4a` | 197188 | [Jet Engine Start Cart.wav (J79 turbojet)](https://freesound.org/people/C-V/sounds/704945/), from 18.7 s | C-V | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
| `a320-takeoff-ext.m4a` | 81023 | [Commercial Jet Takeoff Exterior (A320)](https://freesound.org/people/ForgeProductions/sounds/868153/), from 19.1 s | ForgeProductions | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `a320-takeoff-in.m4a` | 162989 | [A320 Airplane interior take off at 03-06](https://freesound.org/people/ralphloop/sounds/494824/), from 206.3 s | ralphloop | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `a320-touch.m4a` | 16864 | [AIRPLANE_JET_CABIN_LANDING.wav (Boeing 777)](https://freesound.org/people/keng-wai-chane-chick-te/sounds/457530/), from 418.5 s | keng-wai-chane-chick-te | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
| `air-hiss.m4a` | 163272 | [G09-07-Constant Jet Noise.wav](https://freesound.org/people/craigsmith/sounds/437900/), from 13.9 s | craigsmith | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `air.m4a` | 290634 | [2026 09 18 Boeing 737-800 noise MS](https://freesound.org/people/Sadiquecat/sounds/873198/), from 244.4 s | Sadiquecat | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, stereo AAC |
| `belt-1.m4a` | 15168 | [Seat belt unbuckle & buckling](https://freesound.org/people/Caitlin_100/sounds/384406/), from 5.3 s | Caitlin_100 | CC0 1.0 | cut, faded, filtered, peak -1 dBFS, mono AAC |
| `belt-2.m4a` | 14603 | [Seat belt unbuckle & buckling](https://freesound.org/people/Caitlin_100/sounds/384406/), from 0.5 s | Caitlin_100 | CC0 1.0 | cut, faded, filtered, peak -1 dBFS, mono AAC |
| `boom-far.m4a` | 111831 | [Big Far Explosion](https://freesound.org/people/unfa/sounds/156500/), from 0.0 s | unfa | CC0 1.0 | cut, faded, filtered, peak -1 dBFS, mono AAC |
| `boom-near.m4a` | 47389 | [large explosion 1](https://freesound.org/people/V-ktor/sounds/482993/), from 0.0 s | V-ktor | CC0 1.0 | cut, faded, filtered, peak -1 dBFS, mono AAC |
| `brake.m4a` | 30431 | [Chrysler LHS tire squeal 04](https://freesound.org/people/audible-edge/sounds/71739/), from 5.0 s | audible-edge | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `c172-ap-off.m4a` | 25078 | `c172p/Sounds/kap140-disengage.wav` | Benedikt Hallinger (hbeni) | GPL-2.0 | whole file, 1.5 ms ramps at both ends, level set, mono AAC |
| `c172-catch.m4a` | 23648 | [PLANE_CESSNA152_STARTING_TAXING_GRASS.wav](https://freesound.org/people/keng-wai-chane-chick-te/sounds/443290/), from 9.3 s | keng-wai-chane-chick-te | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
| `c172-crank.m4a` | 44280 | [PLANE_CESSNA152_STARTING_TAXING_GRASS.wav](https://freesound.org/people/keng-wai-chane-chick-te/sounds/443290/), from 2.3 s | keng-wai-chane-chick-te | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `c172-cruise.m4a` | 163837 | [PLANE_CESSNA152_TAKEOFF_FLIGHT.wav](https://freesound.org/people/keng-wai-chane-chick-te/sounds/444354/), from 223.1 s | keng-wai-chane-chick-te | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC; pitch drift removed (2384-2418 to 2406 rpm) |
| `c172-cut.m4a` | 47389 | `c172p/Sounds/engine-cut.wav` | Gilberto Agostinho (gilbertohasnofb). Pull request 1024: from a CC0 recording in a 172 | GPL-2.0 | cut, faded, peak -1 dBFS, mono AAC |
| `c172-flaps.m4a` | 60956 | `c172p/Sounds/flaps-motor.wav` | Gilberto Agostinho (gilbertohasnofb) | GPL-2.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `c172-fly-ext.m4a` | 45128 | [N386EP (2022 TEXTRON AVIATION INC 172S)](https://freesound.org/people/TheRandomSoundByte2637/sounds/737571/), from 0.2 s | TheRandomSoundByte2637 | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC; pitch drift removed (2246-2249 to 2247 rpm) |
| `c172-idle.m4a` | 74240 | [PLANE_CESSNA152_STARTING_TAXING_GRASS.wav](https://freesound.org/people/keng-wai-chane-chick-te/sounds/443290/), from 11.1 s | keng-wai-chane-chick-te | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC; pitch drift removed (668-753 to 699 rpm) |
| `c172-low.m4a` | 163554 | [PLANE_CESSNA152_STARTING_TAXING_GRASS.wav](https://freesound.org/people/keng-wai-chane-chick-te/sounds/443290/), from 169.5 s | keng-wai-chane-chick-te | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC; pitch drift removed (1250-1287 to 1274 rpm) |
| `c172-mid.m4a` | 121724 | [PLANE_CESSNA152_LANDING_TOUCHDOWN.wav](https://freesound.org/people/keng-wai-chane-chick-te/sounds/446389/), from 476.4 s | keng-wai-chane-chick-te | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC; pitch drift removed (2027-2043 to 2037 rpm) |
| `c172-power.m4a` | 162989 | [PLANE_CESSNA152_TAKEOFF_FLIGHT.wav](https://freesound.org/people/keng-wai-chane-chick-te/sounds/444354/), from 100.5 s | keng-wai-chane-chick-te | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC; pitch drift removed (2512-2531 to 2521 rpm) |
| `c172-prop-ext.m4a` | 61804 | [Airplane Propeller Loop](https://freesound.org/people/modusmogulus/sounds/789390/), from 0.2 s | modusmogulus | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC; pitch drift removed (2220-2288 to 2254 rpm) |
| `c172-stall.m4a` | 32692 | `c172p/Sounds/stall2.wav` | Gilberto Agostinho (gilbertohasnofb). His commit calls it synthesised | GPL-2.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `c172-touch.m4a` | 21669 | [PLANE_CESSNA152_LANDING_TOUCHDOWN.wav](https://freesound.org/people/keng-wai-chane-chick-te/sounds/446389/), from 597.1 s | keng-wai-chane-chick-te | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
| `cabin-cart.m4a` | 66326 | [aircraft_serving_trolley](https://freesound.org/people/Hushroom/sounds/850695/), from 5.0 s | Hushroom | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `cabin-murmur.m4a` | 151118 | [People talking (Adults & Children)](https://freesound.org/people/Breviceps/sounds/473586/), from 3.6 s | Breviceps | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `cabin-panic.m4a` | 71979 | [Crowd in panic](https://freesound.org/people/IENBA/sounds/491405/), from 29.7 s | IENBA | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `cabin-run.m4a` | 78480 | [Crowd on Stairs.wav](https://freesound.org/people/quattrostagii/sounds/361172/), from 8.5 s | quattrostagii | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `call-chime.m4a` | 27887 | [Airplane Cabin Chime](https://freesound.org/people/Qvantor/sounds/879806/), from 0.0 s | Qvantor | CC0 1.0 | cut, faded, filtered, peak -1 dBFS, mono AAC |
| `chime.m4a` | 14603 | [Airplane, Seatbelt Sign Beep](https://freesound.org/people/Kinoton/sounds/670297/), from 0.3 s | Kinoton | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
| `click-1.m4a` | 3580 | `A320-family/Sounds/Cockpit/switch.wav` | Joshua Davidson (Octal450) | GPL-2.0 | cut, faded, peak -1 dBFS, mono AAC |
| `click-2.m4a` | 2732 | `A320-family/Sounds/Cockpit/button3.wav` | Joshua Davidson (Octal450) | GPL-2.0 | cut, faded, peak -1 dBFS, mono AAC |
| `click-3.m4a` | 3863 | `c172p/Sounds/click2.wav` | Gilberto Agostinho (gilbertohasnofb) | GPL-2.0 | cut, faded, peak -1 dBFS, mono AAC |
| `crash.m4a` | 44280 | `c172p/Sounds/crash.wav` | Gilberto Agostinho (gilbertohasnofb). Commit 7de55017: from a NASA video | GPL-2.0 | cut, faded, peak -1 dBFS, mono AAC |
| `fire.m4a` | 115223 | [R30-09-Fires Burns Wood and Metal Crackling.wav](https://freesound.org/people/craigsmith/sounds/483323/), from 57.9 s | craigsmith | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `flap-lever.m4a` | 8385 | `c172p/Sounds/flaps-click.wav` | Gilberto Agostinho (gilbertohasnofb) | GPL-2.0 | cut, faded, peak -1 dBFS, mono AAC |
| `gyro.m4a` | 25343 | `c172p/Sounds/gyro.wav` | Gilberto Agostinho (gilbertohasnofb) | GPL-2.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `lav-door.m4a` | 14603 | [Airplane Bathroom Door](https://freesound.org/people/Brentanamo/sounds/724102/), from 0.8 s | Brentanamo | CC0 1.0 | cut, faded, filtered, peak -1 dBFS, mono AAC |
| `lav-flush.m4a` | 68022 | [In-Flight toilet flush on Commercial Jet 2](https://freesound.org/people/Filmscore/sounds/516031/), from 4.4 s | Filmscore | CC0 1.0 | cut, faded, filtered, peak -1 dBFS, mono AAC |
| `mask-click.m4a` | 11494 | [Cup Drop](https://freesound.org/people/davdud101/sounds/150501/), from 0.0 s | davdud101 | CC0 1.0 | cut, faded, filtered, peak -1 dBFS, mono AAC |
| `metal-crash-2.m4a` | 21669 | [Scrap metal dropping / crashing](https://freesound.org/people/SamsterBirdies/sounds/587443/), from 0.0 s | SamsterBirdies | CC0 1.0 | cut, faded, filtered, peak -1 dBFS, mono AAC |
| `metal-crash.m4a` | 36366 | [Scrap metal dropping / crashing](https://freesound.org/people/SamsterBirdies/sounds/587443/), from 10.6 s | SamsterBirdies | CC0 1.0 | cut, faded, filtered, peak -1 dBFS, mono AAC |
| `radio-static.m4a` | 42302 | [Radio Noise](https://freesound.org/people/RutgerMuller/sounds/50750/), from 1.8 s | RutgerMuller | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `rain.m4a` | 290166 | [Car Rain Interior](https://freesound.org/people/nick121087/sounds/342461/), from 70.4 s | nick121087 | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, stereo AAC |
| `roll-asphalt.m4a` | 73110 | `c172p/Sounds/tires-rolling-asphalt.wav` | Gilberto Agostinho (gilbertohasnofb), wlbragg | GPL-2.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `roll-grass.m4a` | 51064 | `c172p/Sounds/tires-rolling-gravel.wav` | Gilberto Agostinho (gilbertohasnofb), wlbragg | GPL-2.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `scrape.m4a` | 78480 | [METAL Screech](https://freesound.org/people/metrostock99/sounds/147069/) | metrostock99 | CC0 1.0 | 78 short overlapping pieces (0.25 to 0.7 s) of the loud parts made into a 6 s loop, -20 dBFS RMS, mono AAC |
| `siren.m4a` | 115223 | [Fire Truck w-Siren & Air Horn.mp3](https://freesound.org/people/mrrap4food/sounds/619087/), from 9.9 s | mrrap4food | CC0 1.0 | cut to the steadiest part, seamless loop (cross-fade baked in), -20 dBFS RMS, mono AAC |
| `slide-inflate.m4a` | 140943 | [Air (or steam) pressure release](https://freesound.org/people/brunoboselli/sounds/457294/), from 5.6 s | brunoboselli | CC0 1.0 | cut, faded, filtered, peak -3 dBFS, mono AAC |
| `thunder-far.m4a` | 154510 | `A320-family/Sounds/Effects/thunder1.wav` | higginsdj (Freesound 96078), edited by sanhozay. File note: "Creative Commons CC0 1.0" | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
| `thunder-near.m4a` | 172599 | [Heavy Thunder Strike - no Rain](https://freesound.org/people/BlueDelta/sounds/446753/), from 1.0 s | BlueDelta | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
| `tyre-chirp.m4a` | 11777 | [Tires Squeaking](https://freesound.org/people/RutgerMuller/sounds/104026/), from 0.2 s | RutgerMuller | CC0 1.0 | cut, faded, peak -1 dBFS, mono AAC |
