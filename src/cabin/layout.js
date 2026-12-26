// Where things are in the A320 cabin. Metres, aircraft space: nose -Z, right +X, up +Y. Used by the build script and by the game.
export const F = 0.15;                                   // floor
export const table = (t, x) => { if (x <= t[0][0]) return t[0][1]; for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (x - t[i - 1][0])) / (t[i][0] - t[i - 1][0]); return t[t.length - 1][1]; };
// half width of the outside skin at window height, and how high the wall leans in (h above the floor)
export const skinW = (z) => table([[-13.4, 1.72], [-13, 1.78], [-12.5, 1.86], [-11.5, 1.94], [-10, 1.98], [10, 1.97], [11.5, 1.90], [12.5, 1.78], [13, 1.72], [13.5, 1.66], [14, 1.60], [14.7, 1.49]], z);
export const WALL = [[0, 1.78], [0.2, 1.797], [0.45, 1.835], [0.7, 1.851], [0.95, 1.848], [1.2, 1.80], [1.4, 1.735], [1.52, 1.68], [1.7, 1.58], [1.9, 1.42], [2.1, 1.2], [2.3, 0.9]];
export const wallX = (h, z) => table(WALL, h) * (skinW(z) - 0.12) / 1.86;
// windows: painted positions on the outside skin (measured from the A320 texture)
export const WIN_Y = 1.118, HATCH = [-2.15, -1.283];
export const WINDOWS = [...Array.from({ length: 15 }, (_, i) => -10.5 + i * 0.538), ...HATCH, ...Array.from({ length: 22 }, (_, i) => -0.683 + i * 0.561)];
export const DOORS = { '1L': { x: -1, z: -11.55 }, '1R': { x: 1, z: -11.55 }, '2L': { x: -1, z: 13.09 }, '2R': { x: 1, z: 13.09 } };
export const DOOR = { w: 0.82, h: 1.86 };
export const PART = { cockpit: -13.36, front: -10.74, class: -7.42, rear: 11.50, lavAft: 12.52, aft: 14.62 };
export const BIZ = [-9.70, -8.77, -7.84], ECO = [...Array.from({ length: 6 }, (_, i) => -2.514 - (5 - i) * 0.785), -1.647, -0.78, ...Array.from({ length: 15 }, (_, i) => 0.005 + i * 0.785)];
export const X2 = [0.68, 1.36], X3 = [0.545, 1.05, 1.555];
/** All 150 passenger seats: hip point on the floor plane { x, z, row, n, biz }. */
export const SEATS = [...BIZ.flatMap((z, r) => [-1, 1].flatMap((s) => X2.map((x, i) => ({ x: s * x, z, row: r, col: i, biz: true, last: i === 1 })))), ...ECO.flatMap((z, r) => [-1, 1].flatMap((s) => X3.map((x, i) => ({ x: s * x, z, row: r + 3, col: i, biz: false, last: i === 2 }))))];
// crew seats: fold-down, all look aft. [x, z of the wall behind the back, yaw]
export const JUMP = [{ x: -0.82, z: -12.10 }, { x: -1.30, z: -12.10 }, { x: -0.80, z: 12.55 }, { x: 0.80, z: 12.55 }];
// lavatories: box from the aisle wall to the skin. x0: aisle side, z0..z1
export const LAVS = { 'lav-front': { s: -1, x0: 0.50, z0: -13.26, z1: -12.12 }, 'lav-left': { s: -1, x0: 0.44, z0: 11.54, z1: 12.52 }, 'lav-rear': { s: 1, x0: 0.44, z0: 11.54, z1: 12.52 } };
export const BINS = [...Array.from({ length: 3 }, (_, i) => [-10.66 + i * 1.055, 1.045]), ...Array.from({ length: 18 }, (_, i) => [-7.36 + i * 1.045, 1.035])];   // [z start, length]
// how the seat back leans: z behind the hip point at height h
export const backZ = (h) => 0.115 + Math.max(0, h - 0.42) * 0.20;
// printed things: one 1024 x 1024 picture drawn at run time. name: [x, y, w, h] in pixels
export const PRINT = { exit: [0, 0, 384, 128], exitUp: [0, 130, 384, 128], card: [386, 0, 200, 300], cardBack: [588, 0, 200, 300], belt: [0, 260, 128, 96], smoke: [130, 260, 128, 96], lav: [260, 260, 124, 96], vacant: [0, 360, 256, 64], occupied: [0, 426, 256, 64], mag: [790, 0, 200, 300], placard: [260, 360, 300, 130], door: [0, 494, 250, 250], galley: [256, 494, 300, 170], art: [560, 310, 460, 330], flush: [0, 750, 120, 60], nosmoke: [124, 750, 300, 80], hatch: [430, 670, 300, 180], vestkit: [740, 650, 280, 90], keypad: [0, 830, 130, 170], logo: [430, 860, 580, 150], return: [140, 840, 280, 100] };
