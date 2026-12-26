// The character of each airport: which lights it has, how its buildings look, and the things round them.
// Skyhaven has the style of world.js itself. Here: Varnholt (regional airline airport on the high plain) and Merrowby (small grass field with one narrow runway).
// Pure geometry into the Geo sets of the site (local frame: runway on the X axis, buildings at +Z). No THREE.
const GREY = [0.55, 0.56, 0.57], DARK = [0.16, 0.17, 0.19], WHITE = [0.9, 0.9, 0.87], TIMBER = [0.50, 0.34, 0.21], ZINC = [0.42, 0.46, 0.48], TEAL = [0.10, 0.30, 0.33], STONE = [0.60, 0.56, 0.49], GLASS = [1, 1, 1];
const L_RED = [1, 0.07, 0.04];

/** Barrel vault over x1..x2, axis along Z. Shell on top, dark under it, glass or wall in the two ends. */
function vault({ G, C }, x1, x2, z1, z2, y, rise, over, col, end) {
  const N = 10, w = x2 - x1, P = (k) => [x1 + w * k / N, y + rise * Math.sin(Math.PI * k / N)];
  for (let k = 0; k < N; k++) {
    const [xa, ya] = P(k), [xb, yb] = P(k + 1), a = z1 - over, b = z2 + over, t = 0.5;
    G.quad([xa, ya + t, b], [xb, yb + t, b], [xb, yb + t, a], [xa, ya + t, a], col);
    G.quad([xb, yb, b], [xa, ya, b], [xa, ya, a], [xb, yb, a], [col[0] * 0.55, col[1] * 0.5, col[2] * 0.42]);           // the soffit is warmer: light from the ground
    G.quad([xa, ya, b], [xb, yb, b], [xb, yb + t, b], [xa, ya + t, b], WHITE); G.quad([xb, yb, a], [xa, ya, a], [xa, ya + t, a], [xb, yb + t, a], WHITE);
    const ends = end ? G : C, c = end || GLASS, uv = [k / 8, 0, (k + 1) / 8, 0.375];
    ends.quad([xb, y, z1], [xa, y, z1], [xa, ya, z1], [xb, yb, z1], c, uv); ends.quad([xa, y, z2], [xb, y, z2], [xb, yb, z2], [xa, ya, z2], c, uv);
  }
}

const varnholt = {
  terminal(k, b) {                                 // a row of white vaults on timber columns, five of them higher: the hall
    const { G, W, rnd, glassWall, obstruction, lights } = k, x1 = b.x - b.w / 2, x2 = b.x + b.w / 2, z1 = b.z - b.d / 2, z2 = b.z + b.d / 2, n = 17, sp = b.w / n, low = 9.2, top = 15.5;
    G.box(b.x, -0.2, b.z, b.w - 7, 4.6, b.d - 7, STONE, 0, null);
    glassWall(x2 - 3.4, z1 + 3.4, x1 + 3.4, z1 + 3.4, 1.0, low); glassWall(x1 + 3.4, z2 - 3.4, x2 - 3.4, z2 - 3.4, 1.0, low);
    W.winBox(b.x, 0, b.z, b.w - 6.8, low, b.d - 7.4, [0.92, 0.88, 0.8], rnd, 4.2, 4.6);
    G.box(b.x, low - 0.35, b.z, b.w, 0.7, b.d + 2, WHITE, 0, [0.62, 0.62, 0.6]);
    for (let q = 0; q < n; q++) {
      const xa = x1 + q * sp, hall = Math.abs(q - 8) < 3, y = hall ? top : low + 0.35;
      if (!hall) vault(k, xa, xa + sp, z1 + 3.4, z2 - 3.4, y, 4.4, 5, WHITE);
      for (const z of [z1 - 0.8, z2 + 0.8]) { G.box(xa + sp / 2, 0, z, 0.7, low, 0.7, TIMBER); G.box(xa, 0, z, 0.55, low, 0.55, TIMBER); }
    }
    const h1 = x1 + 6 * sp, h2 = x1 + 11 * sp;
    glassWall(h2, z1 + 1, h1, z1 + 1, low + 0.3, top); glassWall(h1, z2 - 1, h2, z2 - 1, low + 0.3, top); glassWall(h2, z2 - 1, h2, z1 + 1, low + 0.3, top); glassWall(h1, z1 + 1, h1, z2 - 1, low + 0.3, top);
    for (let q = 6; q < 11; q++) { vault(k, x1 + q * sp, x1 + (q + 1) * sp, z1 + 1, z2 - 1, top, b.h - top - 0.6, 6, WHITE); G.box(x1 + q * sp, low, z1 - 1, 0.8, top - low, 0.8, TIMBER); G.box(x1 + q * sp, low, z2 + 1, 0.8, top - low, 0.8, TIMBER); }
    G.box(b.x, 5.2, z2 + 3.5, 150, 0.45, 6, WHITE); for (let x = b.x - 70; x <= b.x + 70; x += 20) G.box(x, 0, z2 + 5.6, 0.35, 5.2, 0.35, TIMBER);
    G.box(b.x, 10.4, z2 - 0.4, 46, 3.2, 0.5, TEAL);
    for (const x of [h1, h2]) obstruction(x, b.h + 0.4, b.z);
    for (let x = x1 + 20; x < x2; x += 40) lights.add(x, 7.8, z2 + 1.4, 1, 0.84, 0.6, 0.7, 1);
  },
  tower(k, b) {                                    // slim square shaft with two glass slots, eight-sided cab on a flared neck
    const { G, C, W, rnd, lights, obstruction } = k, y = b.h * 0.78, CON = [0.74, 0.73, 0.7];
    G.box(b.x, -0.2, b.z, b.w - 0.6, 4.4, b.d - 0.6, STONE, 0, ZINC); W.winBox(b.x, 0.4, b.z, b.w - 0.4, 3.2, b.d - 0.4, [0.9, 0.86, 0.78], rnd, 3.4, 3.2);
    G.box(b.x, 4, b.z, 6.2, y - 7.6, 6.2, CON, 0, null);
    for (const [dx, dz] of [[0, -1], [0, 1]]) C.wall(b.x + dz * -0.9, b.z + dz * 3.15, b.x + dz * 0.9, b.z + dz * 3.15, 6, y - 6, GLASS, [0, 0, 0.125, 1.75]);
    for (const s of [-1, 1]) G.box(b.x + s * 3.5, 4, b.z, 0.8, y - 7.6, 2.2, TEAL);
    G.cyl(b.x, y - 3.6, b.z, 4.2, 7.4, 3.2, [0.66, 0.65, 0.62], 8, null); G.cyl(b.x, y - 0.4, b.z, 7.9, 7.9, 0.5, WHITE, 8, GREY);
    for (let a = 0; a < 8; a++) { const t = a * Math.PI / 4; G.box(b.x + 7.6 * Math.cos(t), y, b.z + 7.6 * Math.sin(t), 0.1, 1.1, 0.1, GREY); }
    C.cyl(b.x, y + 0.1, b.z, 5.6, 6.7, 4.4, GLASS, 8, null, 0.25, 0.25); G.cyl(b.x, y + 4.5, b.z, 7.2, 6.6, 0.9, WHITE, 8, ZINC);
    G.cyl(b.x, y + 5.4, b.z, 1.5, 1.4, 1.5, GREY, 10); G.cyl(b.x + 2.8, y + 5.4, b.z, 0.12, 0.05, b.h - y - 5.4, [0.85, 0.2, 0.15], 5, null); G.cyl(b.x - 2.6, y + 5.4, b.z + 1.6, 0.1, 0.05, 5, WHITE, 5, null);
    obstruction(b.x + 2.8, b.h + 0.3, b.z); lights.add(b.x, y + 7.6, b.z, 1, 1, 0.95, 6, 1, 0, 0, 0, 2, 0.7); lights.add(b.x, y + 7.6, b.z, 0.15, 1, 0.3, 6, 1, 0, 0, 0, 2, 0.7 + Math.PI);
  },
  hangar(k, b) {                                   // flat hall that hangs on white trusses (big), dark timber sheds (small)
    const { G, C, metal, zf, fz, zWall, lights, obstruction } = k, x1 = b.x - b.w / 2, x2 = b.x + b.w / 2, z1 = b.z - b.d / 2, z2 = b.z + b.d / 2, big = b.h > 20;
    if (big) {
      const h = b.h - 6; metal.box(b.x, -0.2, b.z, b.w - 0.6, h + 0.2, b.d - 0.6, [0.2, 0.36, 0.4], 0, [0.5, 0.52, 0.53]);
      for (let q = 0; q < 6; q++) {
        const x = x1 + 8 + q * (b.w - 16) / 5; G.box(x, h + 3.8, b.z, 0.6, 0.6, b.d + 2, WHITE); for (let j = 0; j <= 8; j++) G.box(x, h, z1 + j * b.d / 8, 0.35, 4, 0.35, WHITE);
        for (const z of [z1 - 0.9, z2 + 0.9]) G.box(x, 0, z, 0.8, h + 4.4, 0.8, WHITE);
      }
      for (let q = 0; q < 10; q++) { const w = b.w * 0.88 / 10, xa = b.x - b.w * 0.44 + q * w; zWall(metal, xa, xa + w, zf + fz * (q % 2 ? 0.35 : 0.2), fz, 0, h - 4, q % 2 ? [0.72, 0.74, 0.74] : [0.66, 0.69, 0.7]); zWall(C, xa + 0.8, xa + w - 0.8, zf + fz * 0.42, fz, 8, 11.5, GLASS, [0, 0, 0.5, 0.125]); }
      zWall(G, x1 + 0.4, x2 - 0.4, zf + fz * 0.05, fz, h - 3.6, h - 0.4, WHITE);
      lights.add(b.x - 30, h - 2, zf + fz, 1, 0.95, 0.85, 1.5, 1); lights.add(b.x + 30, h - 2, zf + fz, 1, 0.95, 0.85, 1.5, 1); obstruction(x1 + 2, b.h, z1 + 2); obstruction(x2 - 2, b.h, z2 - 2);
    } else {
      const h = b.h * 0.56; metal.box(b.x, -0.2, b.z, b.w - 0.6, h + 0.2, b.d - 0.6, [0.36, 0.25, 0.18], 0, null); metal.gable(b.x, h, b.z, b.w, b.d, b.h - h - 0.1, [0.40, 0.43, 0.44], false, [0.36, 0.25, 0.18]);
      for (let q = 0; q < 6; q++) { const w = b.w * 0.8 / 6, xa = b.x - b.w * 0.4 + q * w; zWall(G, xa, xa + w - 0.12, zf + fz * (q % 2 ? 0.2 : 0.08), fz, 0, h - 0.7, [0.74, 0.72, 0.64]); }
      lights.add(b.x, h + 0.6, zf + fz * 0.6, 1, 0.9, 0.7, 1.0, 1);
    }
  },
  fire(k, b) {
    const { G, W, rnd, front, obstruction } = k, x1 = b.x - b.w / 2, x2 = b.x + b.w / 2, BR = [0.45, 0.19, 0.13], h = 6.4;
    G.box(b.x, -0.2, b.z, b.w - 0.4, h + 0.2, b.d - 0.4, BR, 0, [0.4, 0.4, 0.4]); G.box(b.x, h, b.z, b.w, 0.5, b.d, WHITE, 0, [0.36, 0.36, 0.37]);
    for (let q = 0; q < 4; q++) { front(x1 + 4 + q * 8.4, x1 + 10.8 + q * 8.4, 0, 5.2, [0.85, 0.83, 0.78], 0.02); front(x1 + 4.6 + q * 8.4, x1 + 10.2 + q * 8.4, 3, 4.2, [0.08, 0.1, 0.13], 0.05); }
    G.box(x2 - 6, h, b.z, 7, b.h - h, 7, WHITE, 0, [0.3, 0.3, 0.3]); W.winBox(x2 - 6, h + 0.6, b.z, 7.1, 2.4, 7.1, GLASS, rnd, 2.3, 2.4); obstruction(x2 - 6, b.h + 0.4, b.z);
  },
  cargo(k, b) {
    const { G, zf, fz, front, lights } = k, x1 = b.x - b.w / 2, h = b.h * 0.72, n = 4, w = b.w / n;
    G.box(b.x, -0.2, b.z, b.w - 0.6, h + 0.2, b.d - 0.6, [0.5, 0.55, 0.57], 0, null);
    for (let q = 0; q < n; q++) { const x = x1 + (q + 0.5) * w; G.gable(x, h, b.z, w, b.d, b.h - h - 0.1, ZINC, false, [0.5, 0.55, 0.57]); front(x - w * 0.36, x - w * 0.04, 0.2, 6, [0.8, 0.8, 0.76], 0.02); front(x + w * 0.04, x + w * 0.36, 0.2, 6, [0.8, 0.8, 0.76], 0.02); }
    G.box(b.x, h - 1.2, zf + fz * 0.2, b.w * 0.6, 1, 0.3, TEAL);
    for (const q of [-0.3, 0.3]) lights.add(b.x + q * b.w, h - 0.6, zf + fz * 0.6, 1, 0.93, 0.75, 1.2, 1);
  },
  /** Things without collision (they are not in the airport data). */
  extras(k) {
    const { G, C, W, M, PA, rnd, car, truck, colours, lights, obstruction, Y } = k, ONE = [1, 1, 1];
    // fuel farm behind the cargo hall
    PA.rect(1236, 296, 1330, 366, 0, ONE, 10); PA.rect(1100, 326, 1236, 336, 0, ONE, 10);
    for (const [x, z, r, h] of [[1262, 316, 9, 12], [1286, 316, 9, 12], [1310, 316, 9, 12], [1268, 346, 7, 10], [1290, 346, 7, 10]]) { G.cyl(x, 0, z, r, r, h, WHITE, 20, null); G.cyl(x, h, z, r, 0.5, 1.6, [0.8, 0.82, 0.82], 20); G.cyl(x, h * 0.62, z, r + 0.04, r + 0.04, 1.1, TEAL, 20, null); G.box(x + r, 0, z, 0.5, h + 1, 0.9, GREY); }
    for (const [x, z, w, d] of [[1283, 298, 90, 0.5], [1283, 364, 90, 0.5], [1238, 331, 0.5, 66], [1328, 331, 0.5, 66]]) G.box(x, 0, z, w, 1.3, d, [0.62, 0.61, 0.58]);
    obstruction(1286, 14.2, 316); for (const z of [300, 362]) lights.add(1240, 7, z, 1, 0.9, 0.7, 1.1, 1);
    truck(1312, 350, Math.PI / 2, WHITE, TEAL, 11, true);
    // hotel and a car park with three decks, on the land side
    W.winBox(330, -0.2, 668, 74, 26, 17, [1, 0.97, 0.9], rnd, 3.4, 3.3); G.box(330, 25.7, 668, 75, 1.2, 18, WHITE, 0, [0.3, 0.31, 0.32]); G.box(330, 26.9, 668, 14, 3, 9, GREY); G.box(330, 0, 657, 22, 4.4, 6, STONE, 0, DARK); obstruction(330, 30.4, 668);
    G.box(368, 6, 659.3, 1.2, 20, 0.6, TEAL); PA.rect(280, 636, 380, 656, 0, ONE, 10); PA.rect(296, 588, 310, 636, 0, ONE, 10);
    for (let f = 0; f < 4; f++) { G.box(-290 + 0, f * 3.1 - (f ? 0 : 0.18), 640, 96, 0.3, 58, [0.36, 0.36, 0.35]); if (f) for (const [x, z, w, d] of [[-290, 611.2, 96, 0.3], [-290, 668.8, 96, 0.3], [-337.9, 640, 0.3, 58], [-242.1, 640, 0.3, 58]]) G.box(x, f * 3.1 + 0.3, z, w, 1, d, [0.56, 0.56, 0.54]); for (let q = 0; q < 26; q++) if (rnd() < 0.7) car(-332 + q * 3.3, 618 + (q % 3) * 19, Math.PI / 2, colours[Math.floor(rnd() * 7)], 4.3, 1.8, 0.75, 0.5, f * 3.1 + 0.12); }
    for (let x = -334; x <= -246; x += 14.6) for (const z of [614, 640, 666]) G.box(x, 0, z, 0.5, 9.3, 0.5, GREY);
    // radar: lattice tower with a turning-shape dish, a white dome, glide slope mast and localizer rows
    G.box(-1240, 0, 560, 9, 3.2, 7, WHITE, 0, ZINC); for (const [dx, dz] of [[-3, -3], [3, -3], [3, 3], [-3, 3]]) G.box(-1262 + dx, 0, 560 + dz, 0.4, 19, 0.4, WHITE); for (const y of [6, 12, 18.6]) G.box(-1262, y, 560, 6.6, 0.4, 6.6, y > 15 ? GREY : WHITE); G.box(-1262, 20.4, 560, 13, 4.2, 1.2, [0.85, 0.42, 0.08], 0.5); G.cyl(-1262, 19, 560, 0.8, 0.8, 1.4, GREY, 8); obstruction(-1262, 25.2, 560);
    G.cyl(-1215, 0, 600, 3, 3, 8, WHITE, 12, null); for (let q = 0; q < 6; q++) { const a = q * Math.PI / 12, e = (q + 1) * Math.PI / 12; G.cyl(-1215, 8 + 5.4 * Math.sin(a), 600, 5.4 * Math.cos(a), 5.4 * Math.cos(e), 5.4 * (Math.sin(e) - Math.sin(a)), WHITE, 16, null); }
    G.box(-1190, 0, -120, 0.7, 15, 0.7, [0.85, 0.35, 0.1]); for (const y of [5, 9.5, 14]) G.box(-1190.6, y, -120, 0.4, 0.7, 4.4, [0.9, 0.9, 0.9]); G.box(-1186, 0, -124, 3, 2.6, 3, [0.85, 0.35, 0.1]); obstruction(-1190, 15.6, -120);
    for (let z = -13; z <= 13; z += 2) { G.box(1490, 0, z, 0.14, 2.4, 0.14, [0.85, 0.35, 0.1]); G.box(1489.6, 2.1, z, 1.5, 0.35, 0.2, [0.92, 0.92, 0.9]); }
    G.box(1490, 0, 40, 4, 2.7, 3, [0.85, 0.35, 0.1]);
    // administration block, substation, de-icing tanks
    W.winBox(470, -0.2, 545, 46, 13.2, 20, [0.94, 0.9, 0.82], rnd, 3.4, 3.3); G.box(470, 13, 545, 47, 0.8, 21, WHITE, 0, [0.36, 0.38, 0.38]); PA.rect(440, 562, 500, 584, 0, ONE, 10); for (let q = 0; q < 16; q++) if (rnd() < 0.7) car(444 + q * 3.2, 573, Math.PI / 2, colours[Math.floor(rnd() * 7)]);
    for (const x of [-520, -508, -496]) G.cyl(x, 0, 402, 3.2, 3.2, 5, WHITE, 14, ZINC);
    // apron floodlights and equipment along the south edge of the main apron
    for (const x of [330, 440]) { G.box(x, 0, 474, 0.5, 21, 0.5, GREY); G.box(x, 21, 474, 4, 0.7, 0.8, DARK); for (const q of [-1.3, 1.3]) lights.add(x + q, 20.8, 473.5, 1, 0.93, 0.75, 1.5, 1); }
    for (let q = 0; q < 9; q++) { G.box(338 + (q % 5) * 5, 0.3, 452 + Math.floor(q / 5) * 6, 1.6, 1.5, 3, q % 2 ? [0.7, 0.72, 0.74] : TEAL); G.box(338 + (q % 5) * 5, 0, 452 + Math.floor(q / 5) * 6, 1.4, 0.34, 2.8, DARK); }
    M.dashed(300, 480, 420, 480, 0.2, Y, [0.8, 0.8, 0.78], 2, 2);
  },
};

const merrowby = {
  club(k, b) {                                     // white weatherboard house, green roof, veranda to the field, look-out room with the radio
    const { G, W, C, rnd, zf, fz, lights } = k, h = 3.4, WB = [0.95, 0.94, 0.88], GR = [0.16, 0.27, 0.19];
    W.winBox(b.x + 3, -0.2, b.z + 1, b.w - 9, h + 0.2, b.d - 9, WB, rnd, 3, h + 0.2); G.gable(b.x + 3, h, b.z + 1, b.w - 7, b.d - 7, 3.1, GR, true, WB);
    G.box(b.x + 3, 2.7, zf + fz * -1.6, b.w - 9, 0.22, 4.6, GR); for (let x = b.x - 12; x <= b.x + 18.5; x += 5) G.box(x, 0, zf - fz * -0.4 + 0.2, 0.18, 2.7, 0.18, WHITE); G.box(b.x + 3, 0, zf - fz * 1.8, b.w - 9, 0.18, 4.4, TIMBER);
    W.winBox(b.x - 13, -0.2, b.z + 1, 8, 5, 8, WB, rnd, 2.7, 2.5); G.box(b.x - 13, 4.8, b.z + 1, 8.8, 0.3, 8.8, WHITE); C.cyl(b.x - 13, 5.1, b.z + 1, 3.6, 4.0, 2.1, GLASS, 8, null, 0.25, 0.125); G.cyl(b.x - 13, 7.2, b.z + 1, 4.6, 0.6, 1.1, GR, 8); G.cyl(b.x - 16, 5, b.z + 4, 0.07, 0.04, 9, WHITE, 5, null);
    lights.add(b.x + 3, 2.6, zf + fz * 0.6, 1, 0.82, 0.55, 0.8, 1); lights.add(b.x + 14, 2.6, zf + fz * 0.6, 1, 0.82, 0.55, 0.7, 1); lights.add(b.x - 13, 8.8, b.z + 1, ...L_RED, 0.8, 1);
  },
  hangar(k, b) {                                   // one old round-roof hangar in dark green, one newer in grey
    const { G, metal, zf, fz, zWall, lights } = k, x1 = b.x - b.w / 2, z1 = b.z - b.d / 2, z2 = b.z + b.d / 2, old = b.x < -1150, col = old ? [0.24, 0.31, 0.23] : [0.62, 0.65, 0.66], N = 14, h = old ? 1.6 : 5.6, P = (q) => [x1 + b.w * q / N, h + (b.h - h) * Math.pow(Math.sin(Math.PI * q / N), old ? 0.75 : 1)];
    if (old) {
      metal.box(b.x, -0.2, b.z, b.w - 0.5, h + 0.2, b.d - 0.5, col, 0, null);
      for (let q = 0; q < N; q++) { const [xa, ya] = P(q), [xb, yb] = P(q + 1), t = q % 2 ? 1 : 0.88; metal.quad([xa, ya, z2], [xb, yb, z2], [xb, yb, z1], [xa, ya, z1], [col[0] * t, col[1] * t, col[2] * t]); metal.quad([xb, h, z1], [xa, h, z1], [xa, ya, z1], [xb, yb, z1], [0.5, 0.5, 0.44]); metal.quad([xa, h, z2], [xb, h, z2], [xb, yb, z2], [xa, ya, z2], [0.5, 0.5, 0.44]); }
      for (let q = 0; q < 6; q++) zWall(G, b.x - 18 + q * 6, b.x - 12.15 + q * 6, zf + fz * (q % 2 ? 0.3 : 0.15), fz, 0, 7.4, q === 2 ? [0.05, 0.05, 0.05] : [0.3, 0.38, 0.29]);
    } else {
      metal.box(b.x, -0.2, b.z, b.w - 0.6, h + 0.2, b.d - 0.6, col, 0, null); metal.gable(b.x, h, b.z, b.w, b.d, b.h - h - 2.4, [0.46, 0.17, 0.13], true, col);
      for (let q = 0; q < 5; q++) zWall(G, b.x - 20 + q * 8, b.x - 12.15 + q * 8, zf + fz * (q % 2 ? 0.3 : 0.15), fz, 0, 5, q === 3 ? [0.05, 0.05, 0.05] : WHITE);
    }
    lights.add(b.x, 7.6, zf + fz * 0.7, 1, 0.88, 0.65, 0.9, 1);
  },
  fuel(k, b) {
    const { G, PC } = k; PC.rect(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2, 0, [1, 1, 1], 7.5);
    for (let q = 0; q < 8; q++) { const a = q * Math.PI / 4, e = a + Math.PI / 4, r = 1.35, y = 2.1; G.quad([b.x + 7, y + r * Math.sin(a), b.z + r * Math.cos(a)], [b.x - 3, y + r * Math.sin(a), b.z + r * Math.cos(a)], [b.x - 3, y + r * Math.sin(e), b.z + r * Math.cos(e)], [b.x + 7, y + r * Math.sin(e), b.z + r * Math.cos(e)], WHITE); G.tri([b.x + 7, y, b.z], [b.x + 7, y + r * Math.sin(a), b.z + r * Math.cos(a)], [b.x + 7, y + r * Math.sin(e), b.z + r * Math.cos(e)], [0.8, 0.8, 0.78]); G.tri([b.x - 3, y, b.z], [b.x - 3, y + r * Math.sin(e), b.z + r * Math.cos(e)], [b.x - 3, y + r * Math.sin(a), b.z + r * Math.cos(a)], [0.8, 0.8, 0.78]); }
    for (const x of [b.x - 1, b.x + 5]) G.box(x, 0, b.z, 0.5, 1, 2.2, GREY); G.box(b.x - 6, 0, b.z - 2, 0.8, 1.7, 0.6, [0.75, 0.1, 0.08]); G.box(b.x - 6, 0, b.z + 1, 0.8, 1.7, 0.6, [0.1, 0.25, 0.6]);
    for (const [x, z, w, d] of [[b.x + 2, b.z - 2.6, 12, 0.3], [b.x + 2, b.z + 2.6, 12, 0.3], [b.x + 8, b.z, 0.3, 5.2], [b.x - 4, b.z, 0.3, 5.2]]) G.box(x, 0, z, w, 0.7, d, [0.7, 0.68, 0.62]);
    k.lights.add(b.x - 6, 4, b.z, 1, 0.9, 0.7, 0.6, 1); G.box(b.x - 6, 0, b.z + 3, 0.14, 4, 0.14, GREY);
  },
  extras(k) {
    const { G, M, PA, rnd, car, colours, Y } = k, ONE = [1, 1, 1], YEL = [0.85, 0.68, 0.05];
    PA.rect(-1094, 392, -1062, 424, -0.02, [0.95, 0.9, 0.8], 10); PA.rect(-1062, 398, -1006, 420, -0.02, [0.95, 0.9, 0.8], 10);                      // small car park behind the club
    for (let q = 0; q < 14; q++) if (rnd() < 0.72) car(-1056 + q * 3.4, 414, Math.PI / 2, colours[Math.floor(rnd() * 7)]);
    for (let x = -1236; x <= -944; x += 3) { if (x > -1098 && x < -1058) continue; G.box(x, 0, 346.5, 0.1, 1.05, 0.1, WHITE); } for (const [a, e] of [[-1236, -1098], [-1058, -944]]) for (const y of [0.5, 0.95]) G.box((a + e) / 2, y, 346.5, e - a, 0.09, 0.06, WHITE);      // rail fence between apron and club
    G.box(-1000, 0, 350, 0.25, 2.6, 0.25, GREY); G.box(-1000, 1.7, 349.8, 1.9, 1.9, 0.1, YEL); G.box(-1000, 1.95, 349.72, 1.2, 1.4, 0.06, [0.03, 0.03, 0.03]);           // yellow C: report here
    for (const [x, z] of [[-1050, 352], [-1041, 353], [-1030, 351.5], [-1022, 353]]) { G.box(x, 0.68, z, 1.9, 0.08, 0.8, TIMBER); for (const q of [-0.75, 0.75]) { G.box(x, 0.4, z + q, 1.9, 0.07, 0.3, TIMBER); } G.box(x, 0, z, 0.12, 0.7, 1.3, TIMBER); }
    // signal square, tie-down marks on the grass, a caravan and an old water tank
    for (const [x, z, w, d] of [[-985, 352, 12, 0.35], [-985, 364, 12, 0.35], [-991, 358, 0.35, 12], [-979, 358, 0.35, 12]]) M.rect(x - w / 2, z - d / 2, x + w / 2, z + d / 2, -0.06, WHITE); M.rect(-987, 355, -983, 361, -0.07, [0.5, 0.06, 0.05]);
    G.box(-1244, 0.5, 376, 5.6, 2.1, 2.2, [0.88, 0.87, 0.8], 0.4); G.box(-1244, 0, 376, 3, 0.6, 1.8, DARK, 0.4); G.box(-1254, 0, 360, 3, 2.6, 6, [0.34, 0.4, 0.33], 0, GREY);
    for (const e of [-1500, -650]) for (let q = 0; q < 5; q++) for (const s of [-1, 1]) G.box(e + (e < -1000 ? 1 : -1) * q * 90, 0, s * 12.5, 0.9, 0.35, 0.35, WHITE);                      // white boards along the first part of the runway
    for (let x = -1480; x < -650; x += 90) for (const s of [-1, 1]) if (Math.abs(s * 26) > 0) G.box(x, -0.1, s * 27, 3, 0.22, 0.6, WHITE);
    M.line(-1440, 40, -1440, 40.3, 0.1, Y, YEL);
  },
};

/**
 * Per airport. home: the full canvas size for the runway pictures. app: approach lights for an end without ILS. greens: lamps in the taxiway centre lines.
 * masts: how the apron is lit (share of the terminal width). park: car park rectangle. planes: extra parked aircraft [x, z, hdg, type].
 * lawn: mown field: centre x, z and half size. lit: area under the airport lamps (centre, half size). cars: colour of the fire engines.
 */
export const LOOK = {
  VSKH: { full: true, greens: true, app: 'full', wall: [0.78, 0.78, 0.75], lawn: [0, 120, 1670, 555], lit: [0, 380, 480, 170], mirror: [1670, 480, 185], socks: 2 },
  VSVH: { style: varnholt, greens: false, app: 'simple', wall: [0.74, 0.72, 0.66], lawn: [-150, 130, 1520, 500], lit: [-40, 380, 480, 170], mirror: [1500, 480, 185], fire: [0.75, 0.12, 0.06], park: [-215, 190, 600, 712] },
  VSMY: { style: merrowby, greens: false, app: 'none', small: true, wall: [0.8, 0.8, 0.75], lawn: [-1075, 120, 590, 250], lit: [-1110, 320, 170, 90], mirror: [1600, 420, 150], park: null, socks: 1,
    planes: [[-1216, 268, 160, 'c172'], [-1186, 236, 170, 'c172'], [-1158, 234, 185, 'c172'], [-1128, 236, 175, 'c172'], [-1064, 236, 190, 'c172'], [-1032, 326, 0, 'c172']] },
};
