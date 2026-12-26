// Geometry builder and small maths of the world. No THREE and no DOM: the land worker uses this file too.
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const frac = (v) => v - Math.floor(v);
export const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const UV0 = [0, 0, 1, 1];
export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.u = []; this.i = []; }

  /** a,b,c,d = [x,y,z]: bottom-left, bottom-right, top-right, top-left seen from the front. */
  quad(a, b, c, d, col, uv = UV0) {
    const k = this.p.length / 3;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (let j = 0; j < 4; j++) { this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); }
    this.u.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }

  /** Triangle. Flipped if needed so a ground triangle faces up. uvScale > 0 = world-space uv. */
  tri(a, b, c, col, uvScale = 0, forceUp = false) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (forceUp && ny < 0) return this.tri(a, c, b, col, uvScale);
    const k = this.p.length / 3;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (const v of [a, b, c]) {
      this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]);
      if (uvScale) this.u.push(v[0] / uvScale, -v[2] / uvScale); else this.u.push(0, 0);
    }
    this.i.push(k, k + 1, k + 2);
  }

  /** Vertical wall from (ax,az) to (bx,bz). Front = right-hand side normal ((b-a) x up). */
  wall(ax, az, bx, bz, y0, y1, col, uv) {
    this.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], col, uv);
  }

  /** Box standing on y0. rot = yaw (rad). top = roof colour, or null for no roof. */
  box(cx, y0, cz, w, h, d, col, rot = 0, top = col) {
    const c = Math.cos(rot), s = Math.sin(rot), y1 = y0 + h, hw = w / 2, hd = d / 2;
    const P = (lx, y, lz) => [cx + lx * c + lz * s, y, cz - lx * s + lz * c];
    this.quad(P(hw, y0, -hd), P(-hw, y0, -hd), P(-hw, y1, -hd), P(hw, y1, -hd), col);   // north
    this.quad(P(-hw, y0, hd), P(hw, y0, hd), P(hw, y1, hd), P(-hw, y1, hd), col);       // south
    this.quad(P(hw, y0, hd), P(hw, y0, -hd), P(hw, y1, -hd), P(hw, y1, hd), col);       // east
    this.quad(P(-hw, y0, -hd), P(-hw, y0, hd), P(-hw, y1, hd), P(-hw, y1, -hd), col);   // west
    if (top) this.quad(P(-hw, y1, hd), P(hw, y1, hd), P(hw, y1, -hd), P(-hw, y1, -hd), top);
  }

  /** Box whose four walls carry a repeating window texture. winW / floorH in metres. */
  winBox(cx, y0, cz, w, h, d, col, rnd, winW = 3.5, floorH = 3.5, rot = 0) {
    const y1 = y0 + h, hw = w / 2, hd = d / 2, c = Math.cos(rot), s = Math.sin(rot);
    const nv = Math.max(1, Math.round(h / floorH)), v0 = Math.floor(rnd() * 16);
    const side = (ax, az, bx, bz, len) => {
      const nu = Math.max(1, Math.round(len / winW)), u0 = Math.floor(rnd() * 16);
      this.wall(cx + ax * c + az * s, cz - ax * s + az * c, cx + bx * c + bz * s, cz - bx * s + bz * c, y0, y1, col, [u0, v0, u0 + nu, v0 + nv]);
    };
    side(hw, -hd, -hw, -hd, w);
    side(-hw, hd, hw, hd, w);
    side(hw, hd, hw, -hd, d);
    side(-hw, -hd, -hw, hd, d);
  }

  /** Vertical cylinder / cone frustum. r0 at the bottom, r1 at the top. */
  cyl(cx, y0, cz, r0, r1, h, col, seg = 12, cap = col, uvU = 0, uvV = 1) {
    const y1 = y0 + h;
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const uv = uvU ? [k * uvU, 0, (k + 1) * uvU, uvV] : UV0;
      this.quad([cx + r0 * c1, y0, cz + r0 * s1], [cx + r0 * c0, y0, cz + r0 * s0],
        [cx + r1 * c0, y1, cz + r1 * s0], [cx + r1 * c1, y1, cz + r1 * s1], col, uv);
      if (cap && r1 > 0.01) this.tri([cx, y1, cz], [cx + r1 * c1, y1, cz + r1 * s1], [cx + r1 * c0, y1, cz + r1 * s0], cap);
    }
  }

  /** Gable roof on a w x d footprint. Ridge along X when ridgeX is true. rot = yaw (rad), as in box(). */
  gable(cx, y0, cz, w, d, rise, col, ridgeX = true, endCol = col, rot = 0) {
    const hw = w / 2, hd = d / 2, y1 = y0 + rise, c = Math.cos(rot), s = Math.sin(rot);
    const P = rot ? (x, y, z) => [cx + x * c + z * s, y, cz - x * s + z * c] : (x, y, z) => [cx + x, y, cz + z];
    if (ridgeX) {
      this.quad(P(-hw, y0, hd), P(hw, y0, hd), P(hw, y1, 0), P(-hw, y1, 0), col);
      this.quad(P(hw, y0, -hd), P(-hw, y0, -hd), P(-hw, y1, 0), P(hw, y1, 0), col);
      this.tri(P(hw, y0, hd), P(hw, y0, -hd), P(hw, y1, 0), endCol);
      this.tri(P(-hw, y0, -hd), P(-hw, y0, hd), P(-hw, y1, 0), endCol);
    } else {
      this.quad(P(hw, y0, hd), P(hw, y0, -hd), P(0, y1, -hd), P(0, y1, hd), col);
      this.quad(P(-hw, y0, -hd), P(-hw, y0, hd), P(0, y1, hd), P(0, y1, -hd), col);
      this.tri(P(-hw, y0, hd), P(hw, y0, hd), P(0, y1, hd), endCol);
      this.tri(P(hw, y0, -hd), P(-hw, y0, -hd), P(0, y1, -hd), endCol);
    }
  }

  /** Flat rectangle on the ground (normal up). */
  rect(x1, z1, x2, z2, y, col, uvScale = 0) {
    const uv = uvScale ? [x1 / uvScale, -z2 / uvScale, x2 / uvScale, -z1 / uvScale] : UV0;
    this.quad([x1, y, z2], [x2, y, z2], [x2, y, z1], [x1, y, z1], col, uv);
  }

  /** Flat ribbon along a polyline [[x,z],...]. yFn optional (x,z)->y. uvLen = metres per texture repeat (u along). */
  strip(pts, width, y, col, yFn, uvLen = 0) {
    const hw = width / 2, n = pts.length;
    let pl = null, pr = null, u = 0;
    for (let k = 0; k < n; k++) {
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(n - 1, k + 1)];
      let dx = b[0] - a[0], dz = b[1] - a[1];
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const lx = pts[k][0] + dz * hw, lz = pts[k][1] - dx * hw;   // left of travel
      const rx = pts[k][0] - dz * hw, rz = pts[k][1] + dx * hw;
      const L = [lx, yFn ? yFn(lx, lz) : y, lz], R = [rx, yFn ? yFn(rx, rz) : y, rz];
      if (pl) {
        const u1 = u + (uvLen ? Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]) / uvLen : 1);
        this.quad(pr, R, L, pl, col, [u, 0, u1, 1]);
        u = uvLen ? u1 : 0;
      }
      pl = L; pr = R;
    }
  }

  line(x1, z1, x2, z2, width, y, col) { this.strip([[x1, z1], [x2, z2]], width, y, col); }

  dashed(x1, z1, x2, z2, width, y, col, dash, gap) {
    const len = Math.hypot(x2 - x1, z2 - z1), dx = (x2 - x1) / len, dz = (z2 - z1) / len;
    for (let s = 0; s < len; s += dash + gap) {
      const e = Math.min(len, s + dash);
      this.line(x1 + dx * s, z1 + dz * s, x1 + dx * e, z1 + dz * e, width, y, col);
    }
  }

  /** Typed arrays, ready for a buffer (and for a worker message). */
  arrays() {
    const n = this.p.length / 3;
    return { p: new Float32Array(this.p), n: new Float32Array(this.n), c: new Float32Array(this.c), u: new Float32Array(this.u), i: n > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i) };
  }
}

/** Points on a circle arc, centre (cx,cz), radius r, from angle a0 to a1 (rad; x = cos, z = sin). */
export function arcPts(cx, cz, r, a0, a1, step = 3) {
  const n = Math.max(3, Math.ceil(Math.abs(a1 - a0) * r / step));
  const out = [];
  for (let k = 0; k <= n; k++) { const a = lerp(a0, a1, k / n); out.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]); }
  return out;
}

/** 90 degree turn between an X-axis line at z = zl and a Z-axis line at x = xl. sx, sz = side of the corner. */
export function turnPts(xl, zl, sx, sz, r) {
  const cx = xl + sx * r, cz = zl + sz * r;
  // from (xl, zl + sz*r) on the Z-line to (xl + sx*r, zl) on the X-line
  const a0 = sx > 0 ? Math.PI : 0, a1 = sz > 0 ? -Math.PI / 2 : Math.PI / 2;
  let d = a1 - a0; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
  return arcPts(cx, cz, r, a0, a0 + d);
}


export function catmull(way, step) {
  const out = [];
  for (let k = 0; k < way.length - 1; k++) {
    const p0 = way[Math.max(0, k - 1)], p1 = way[k], p2 = way[k + 1], p3 = way[Math.min(way.length - 1, k + 2)];
    const n = Math.max(1, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
    for (let s = 0; s < n; s++) {
      const t = s / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((a) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t3)));
    }
  }
  out.push(way[way.length - 1].slice());
  return out;
}

