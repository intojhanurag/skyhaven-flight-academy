# Measured sound levels

Made by `dev/check/effects-audio.mjs` (offline, through the real mixer of the game). dBFS at volume 100 %; the game starts at 80 %, that is 3.9 dB less.
`loud` = the loudest 0.4 s with K weighting: how loud it is for the ear. Speech is not in the table: the browser speaks outside of the mixer and cannot be measured.

## Events

| Sound | peak | RMS | loud | DC | left-right dB |
| --- | ---: | ---: | ---: | ---: | ---: |
| touchdown C172, soft (80 fpm) | -9.8 | -24.1 | -21.9 | 0 | 0 |
| touchdown C172, hard (700 fpm) | -3.1 | -14.2 | -13.1 | 0.00006 | 0 |
| touchdown A320, soft (120 fpm) | -10.7 | -26.2 | -23.2 | 0 | 0 |
| touchdown A320, hard (700 fpm) | -3.7 | -16.5 | -14.1 | 0.00002 | 0 |
| seat-belt chime | -16.5 | -25.4 | -21.6 | 0 | 0 |
| call chime | -17.2 | -26.1 | -22.7 | 0 | 0 |
| cabin call to cockpit | -10.6 | -21.9 | -19 | 0 | 0 |
| emergency call | -10.4 | -20.9 | -18.9 | 0 | 0 |
| single chime (amber) | -8.4 | -22 | -19 | 0 | 0 |
| G1000 tone (amber, C172) | -5.9 | -22.2 | -20.6 | 0 | 0 |
| game message (not of the aircraft) | -13.1 | -25.7 | -23.4 | 0 | 0 |
| task done (game) | -13.7 | -26.7 | -24.1 | 0 | 0 |
| switch click | -7.4 | -43.4 | -34.7 | 0 | 0 |
| flap lever | -6 | -31.7 | -26 | 0 | 0 |
| fuel selector | -7.4 | -29.8 | -26.5 | 0 | 0 |
| gear locked | -4.4 | -17.3 | -14.8 | 0.00001 | 0 |
| gear crank (gravity) | -6 | -22.8 | -17.3 | 0 | 0 |
| radio squelch | -8.3 | -28.5 | -25.7 | 0 | 0 |
| frequency change | -10 | -29 | -24 | 0 | 0 |
| door pops open (C172) | -2.9 | -24.1 | -23.7 | 0.00001 | 0 |
| decompression bang (A320) | -3.5 | -17.4 | -17.2 | 0 | 0 |
| tyres go flat, 30 m | -18.3 | -34.6 | -26.1 | 0 | 0 |
| tyre burst, 30 m | -1.4 | -24.4 | -21.3 | 0 | 0 |
| explosion, 60 m | -2.8 | -13.8 | -13.3 | -0.0005 | 0 |
| explosion, 1500 m | -6.2 | -23.4 | -20.1 | 0 | 0 |
| explosion, 6000 m | -15.2 | -37.1 | -29.1 | 0 | 0 |
| metal crash, 30 m | -2.8 | -16.8 | -11.2 | 0.00004 | 0 |
| metal crash, cockpit | -3.1 | -16.2 | -11.6 | 0.00008 | 0 |
| scrape hit, cockpit | -3.9 | -18.1 | -12 | -0.00002 | 0 |
| splash, cockpit | -4 | -18.1 | -11 | -0.00004 | 0 |
| crash (old, one sound) | -3 | -16.5 | -13.4 | -0.00006 | 0 |
| thunder, 500 m | -3.5 | -15.9 | -14.9 | 0.00004 | 0 |
| thunder, 6 km | -9.3 | -27.6 | -22.2 | 0 | 0 |
| lavatory flush | -6.4 | -23.6 | -16.2 | 0.00002 | 0 |
| lavatory door | -2.8 | -23.4 | -18.5 | 0 | 0 |
| belts click | -6.2 | -26.6 | -22.2 | 0 | 0 |
| masks drop | -5.9 | -24 | -19.7 | 0 | 0 |
| slide inflates | -4.7 | -20.9 | -12.3 | 0 | 0 |
| bins open | -4.2 | -26.1 | -19.7 | 0 | 0 |

## Loops, engines, warnings

| Sound | peak | RMS | loud | DC | left-right dB |
| --- | ---: | ---: | ---: | ---: | ---: |
| C172 idle, cockpit | -19.5 | -29.2 | -29.4 | 0 | 0 |
| C172 cruise, cockpit | -7.7 | -19.2 | -18.7 | -0.00002 | 0 |
| C172 take-off, cockpit | -5.1 | -16.2 | -15.9 | 0.00006 | 0 |
| C172 take-off, outside | -3 | -15.1 | -13.8 | -0.00008 | 0 |
| C172 glide, engine off | -21.6 | -34.4 | -34 | -0.00001 | 0 |
| C172 rough engine (one magneto) | -4.5 | -22.5 | -19.3 | -0.00005 | 0 |
| C172 door open, 75 kt | -4.8 | -16.1 | -16.1 | 0.00008 | 0 |
| C172 door open, 110 kt | -3.1 | -13.1 | -13.1 | -0.00004 | 0 |
| A320 idle, cockpit | -19.5 | -32.5 | -31.6 | 0 | 0 |
| A320 cruise, cockpit | -7.5 | -19.9 | -19.9 | -0.00002 | 0 |
| A320 take-off, cockpit | -5.9 | -18.4 | -18.4 | -0.00004 | 0 |
| A320 take-off, outside | -4.1 | -16.3 | -14.8 | -0.00002 | -0.1 |
| A320 reverse, cockpit | -5.7 | -19.1 | -19.1 | 0.00007 | 0 |
| A320 gliding, engines off, 220 kt | -14.5 | -26.8 | -26.4 | 0.00002 | 0 |
| rain, parked | -10.3 | -24.5 | -22.7 | 0 | 0.4 |
| gear pump (jet) | -14.6 | -27.9 | -27.3 | 0.00002 | 0 |
| flap motor (jet) | -19.2 | -31.6 | -30.7 | -0.00001 | 0 |
| flap motor (C172) | -21.2 | -33.1 | -29.8 | 0.00001 | 0 |
| wheel brakes squeal, 10 m/s | -15.5 | -32.4 | -31.5 | 0.00002 | 0 |
| stall horn (C172) | -12.1 | -22.3 | -17.2 | 0 | 0 |
| stall cricket (A320) | -14.3 | -17.5 | -15.4 | -0.00001 | 0 |
| repetitive chime, red (A320) | -9 | -20.6 | -18.7 | 0.00001 | 0 |
| warning tone, red (C172) | -13.2 | -20.1 | -18.2 | 0 | 0 |
| autopilot off (A320) | -12.3 | -19.3 | -16.1 | 0 | 0 |
| autopilot off (C172) | -17.8 | -22.2 | -18.2 | 0 | 0 |
| cabin air rushes out (first 4 s) | -3.8 | -18 | -14.5 | -0.00001 | 0 |
| crew masks, breathing | -11.2 | -29.7 | -21.2 | 0 | 0 |
| brake fans, cockpit | -22.3 | -34.7 | -33.4 | 0 | 0 |
| brake fans, outside | -18.9 | -29.4 | -25.7 | 0 | 0 |
| fuel fire, 20 m | -9.2 | -20.5 | -18.5 | -0.00005 | 0 |
| fuel fire, cockpit | -9.7 | -20.8 | -19.9 | 0.00002 | 0 |
| wheel fire, 20 m | -23.8 | -35.7 | -33.8 | 0.00001 | 0 |
| belly on the runway, cockpit | -4.9 | -17.4 | -14.3 | 0 | 0 |
| siren, 60 m | -12.9 | -25.3 | -20.4 | 0.00001 | 0 |
| water at the hull | -9 | -23.9 | -21.5 | 0.00005 | 0 |
| foam or water jet, 20 m | -11.7 | -23.6 | -20 | 0.00001 | 0 |
| cabin: people talk | -12.5 | -26.6 | -24.5 | 0 | 0 |
| cabin: people scream | -4.9 | -18.8 | -13.6 | -0.00002 | 0 |
| cabin: people run | -2.1 | -21.3 | -18.7 | -0.00001 | 0 |
| cabin: trolley | -6.6 | -22.9 | -21.2 | 0 | 0 |
| EVAC horn | -9.8 | -17.9 | -16.3 | 0.00002 | 0 |

## Full mixes

| Sound | peak | RMS | loud | DC | left-right dB |
| --- | ---: | ---: | ---: | ---: | ---: |
| A320 take-off, rain, red warning | -5.1 | -18 | -16.7 | 0.00003 | 0.1 |
| A320 take-off, rain, radio | -4.2 | -16.2 | -15.3 | -0.00007 | 0.2 |
| C172 take-off, rain, stall horn | -5.3 | -18.1 | -15.4 | -0.00004 | 0 |
| C172 door + rough + rain + thunder 300 m | -2.5 | -12.9 | -13 | 0.0002 | 0.1 |
| A320 everything at once | -1.6 | -12.8 | -12 | -0.00033 | 0 |

## Files

| File | peak | RMS | DC | loop: step (usual) | loop: change of slope (usual) |
| --- | ---: | ---: | ---: | ---: | ---: |
| air | -7.9 | -20 | 0 | 0.0033 (0.0121) | 0.0000 (0.0018) |
| air-hiss | -8.8 | -20.1 | 0 | 0.0392 (0.1002) | 0.0213 (0.0582) |
| rain | -1.5 | -19.8 | 0 | 0.0353 (0.1029) | 0.0104 (0.0779) |
| roll-asphalt | -1.3 | -20.1 | -0.00014 | 0.0099 (0.1237) | 0.0207 (0.0879) |
| roll-grass | -3.6 | -20 | -0.00002 | 0.0048 (0.0929) | 0.0014 (0.1069) |
| brake | -10.1 | -20 | 0 | 0.0005 (0.0810) | 0.0010 (0.0355) |
| radio-static | -3.8 | -20 | 0.00003 | 0.0150 (0.0928) | 0.0055 (0.0317) |
| tyre-chirp | -1.2 | -14.7 | 0 | – | – |
| thunder-near | -1 | -19.2 | -0.00002 | – | – |
| thunder-far | -1 | -20.1 | 0 | – | – |
| crash | -0.3 | -18.4 | 0 | – | – |
| click-1 | -0.6 | -140 | 0.00011 | – | – |
| click-2 | -1.2 | -140 | -0.00099 | – | – |
| click-3 | -1.4 | -140 | 0.00004 | – | – |
| flap-lever | -1.5 | -25.7 | 0.00002 | – | – |
| chime | -1 | -10.2 | 0 | – | – |
| c172-idle | -11.1 | -20 | -0.00001 | 0.0012 (0.0046) | 0.0000 (0.0031) |
| c172-low | -4.8 | -20 | 0.00006 | 0.0017 (0.0048) | 0.0002 (0.0030) |
| c172-mid | -10.1 | -20 | 0.00002 | 0.0019 (0.0072) | 0.0026 (0.0035) |
| c172-cruise | -8.7 | -20 | 0 | 0.0009 (0.0128) | 0.0045 (0.0079) |
| c172-power | -9.8 | -20 | 0.00001 | 0.0024 (0.0098) | 0.0030 (0.0055) |
| c172-prop-ext | -5.2 | -20 | 0 | 0.0139 (0.0451) | 0.0019 (0.0091) |
| c172-fly-ext | -11.7 | -20 | -0.00014 | 0.0019 (0.0092) | 0.0063 (0.0085) |
| c172-crank | -9 | -20 | -0.00006 | 0.0015 (0.0123) | 0.0043 (0.0168) |
| c172-catch | -1.1 | -14.3 | -0.00027 | – | – |
| c172-cut | -1 | -16.3 | 0.00001 | – | – |
| c172-flaps | -7.5 | -20.1 | 0 | 0.0946 (0.2736) | 0.2004 (0.4110) |
| c172-stall | -9.5 | -20 | 0 | 0.1022 (0.2093) | 0.0159 (0.1709) |
| c172-ap-off | -10.2 | -14 | 0 | 0.0057 (0.0805) | 0.0005 (0.0229) |
| c172-touch | -1 | -13.7 | 0.0001 | – | – |
| gyro | -15.2 | -20 | 0 | 0.0065 (0.1150) | 0.0290 (0.0764) |
| a320-idle-in | -6 | -20 | -0.00001 | 0.0011 (0.0191) | 0.0039 (0.0161) |
| a320-climb-in | -6.5 | -20 | 0 | 0.0058 (0.0107) | 0.0004 (0.0090) |
| a320-takeoff-in | -7 | -20 | -0.00004 | 0.0060 (0.0100) | 0.0018 (0.0051) |
| a320-reverse-in | -11.2 | -20 | -0.00003 | 0.0051 (0.0098) | 0.0000 (0.0030) |
| a320-idle-ext | -6.1 | -20 | 0 | 0.0086 (0.0537) | 0.0219 (0.0210) |
| a320-takeoff-ext | -8 | -20 | 0 | 0.0049 (0.0204) | 0.0010 (0.0059) |
| a320-apu | -7.5 | -20.1 | -0.00001 | 0.0130 (0.1961) | 0.0053 (0.2361) |
| a320-start | -0.8 | -15.4 | 0 | – | – |
| a320-shutdown | -1.4 | -17.7 | 0 | – | – |
| a320-flaps | -6.7 | -20 | 0 | 0.0120 (0.0245) | 0.0071 (0.0149) |
| a320-gear-wind | -9.3 | -20 | 0.00001 | 0.0037 (0.0086) | 0.0002 (0.0016) |
| a320-gear-door | -1.1 | -21.8 | 0.00018 | – | – |
| a320-gear-lock | -0.9 | -15.4 | 0.0011 | – | – |
| a320-touch | -1 | -15.3 | -0.00009 | – | – |
| a320-cricket | -11 | -14.1 | 0.00009 | 0.0740 (0.3304) | 0.0176 (0.2701) |
| a320-cavalry | -8 | -14.1 | -0.00013 | 0.0004 (0.4753) | 0.0093 (0.3872) |
| boom-far | -1 | -18.6 | 0.00004 | – | – |
| boom-near | -0.8 | -12.9 | 0.00011 | – | – |
| metal-crash | -1.5 | -20.2 | 0 | – | – |
| metal-crash-2 | -0.7 | -16.5 | -0.00001 | – | – |
| fire | -9 | -20 | 0.00001 | 0.0652 (0.1239) | 0.0233 (0.1091) |
| scrape | -6 | -20 | -0.00001 | 0.0279 (0.0758) | 0.0190 (0.0397) |
| siren | -5 | -20 | 0 | 0.0219 (0.1327) | 0.0145 (0.0926) |
| cabin-murmur | -5.1 | -20 | 0 | 0.0075 (0.0521) | 0.0118 (0.0274) |
| cabin-panic | -5.8 | -20 | 0 | 0.0014 (0.0738) | 0.0003 (0.0373) |
| cabin-run | -0.9 | -26.1 | 0 | 0.0089 (0.0559) | 0.0010 (0.0437) |
| cabin-cart | -3.2 | -20 | 0.00001 | 0.0037 (0.0814) | 0.0023 (0.0973) |
| call-chime | -1 | -12.4 | 0 | – | – |
| belt-1 | -1 | -26.6 | 0 | – | – |
| belt-2 | -1.3 | -27.5 | 0.00003 | – | – |
| lav-flush | -0.8 | -17.5 | 0 | – | – |
| lav-door | -1.4 | -24.8 | 0 | – | – |
| slide-inflate | -1.6 | -18.5 | 0 | – | – |
| mask-click | -1 | -26.8 | 0 | – | – |

## Relations

- A320 take-off is louder than the seat-belt chime: 3.2 dB (at least 0)
- C172 take-off is louder than a switch: 18.8 dB (at least 3)
- red chime against take-off power (one clean tone against noise): -0.3 dB (at least -4)
- stall horn against full power: -1.3 dB (at least -4)
- stall cricket against take-off power: 3 dB (at least -4)
- autopilot-off sound over the cruise: 3.8 dB (at least 0)
- single chime against the cruise: 0.9 dB (at least -5)
- near explosion over a far one: 6.8 dB (at least 6)
- far over very far: 9 dB (at least 4)
- burst over a fuse plug: 4.8 dB (at least 2)
- near thunder over far thunder: 7.3 dB (at least 6)
- outside louder than inside (A320): 3.6 dB (at least 2)
- outside louder than inside (C172): 2.1 dB (at least 0)
- open door over the cruise: 5.6 dB (at least 3)
- open door: more speed, more noise: 3 dB (at least 1)
- fuel fire over a wheel fire: 15.3 dB (at least 6)
- hard touchdown over a soft one: 9.1 dB (at least 5)
- brake fans outside over inside: 7.7 dB (at least 3)
- decompression over the cruise: 5.4 dB (at least 0)
- red chime at take-off power in rain (A320): 17.1 dB over the noise at 830 Hz (at least 10)
- red tone at take-off power in rain (C172): 18.6 dB over the noise at 1000 Hz (at least 10)
- amber chime at take-off power in rain (A320): 15.6 dB over the noise at 830 Hz (at least 10)
- amber tone at take-off power in rain (C172): 13.9 dB over the noise at 1000 Hz (at least 10)
