export const SQRT3 = Math.sqrt(3);

const APOTHEM = SQRT3 / 2;

export const EMPTY = -9;

export type Vec3 = readonly [number, number, number];

export type Grid = {
  col: number;
  row: number;
  cols: number;
  rows: number;
  rankAt: Int32Array;
  cellOf: Int32Array;
};

const SIDES: readonly (readonly [number, number])[] = [0, 1, 2, 3, 4, 5].map((k) => {
  const a = (k * Math.PI) / 3;
  return [Math.cos(a), Math.sin(a)] as const;
});

const rowOf = (z: number) => Math.round(z / 1.5);
const colOf = (x: number, row: number) => Math.round(x / SQRT3 - (row & 1) / 2);

/** The table that finds a file by where it stands: every hexagon of circumradius 1, points towards z, on one lattice. */
export function gridOf(x: ArrayLike<number>, z: ArrayLike<number>): Grid {
  let c0 = Infinity;
  let c1 = -Infinity;
  let r0 = Infinity;
  let r1 = -Infinity;
  const n = x.length;
  for (let i = 0; i < n; i++) {
    const r = rowOf(z[i] as number);
    const c = colOf(x[i] as number, r);
    c0 = Math.min(c0, c);
    c1 = Math.max(c1, c);
    r0 = Math.min(r0, r);
    r1 = Math.max(r1, r);
  }
  if (n === 0) [c0, c1, r0, r1] = [0, 0, 0, 0];
  const cols = c1 - c0 + 3;
  const rows = r1 - r0 + 3;
  const rankAt = new Int32Array(cols * rows).fill(-1);
  const cellOf = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const r = rowOf(z[i] as number);
    const cell = (r - r0 + 1) * cols + colOf(x[i] as number, r) - c0 + 1;
    rankAt[cell] = i;
    cellOf[i] = cell;
  }
  return { col: c0 - 1, row: r0 - 1, cols, rows, rankAt, cellOf };
}

/** The file whose hexagon has its centre at a point, or -1. */
export function rankAtCentre(g: Grid, x: number, z: number): number {
  const r = rowOf(z);
  const c = colOf(x, r) - g.col;
  const row = r - g.row;
  if (c < 0 || row < 0 || c >= g.cols || row >= g.rows) return -1;
  return g.rankAt[row * g.cols + c] as number;
}

/** The centre of the hexagon a point on the ground falls in. */
export function centreOf(x: number, z: number): [number, number] {
  const fr = z / 1.5;
  const fq = x / SQRT3 - fr / 2;
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return [SQRT3 * (q + r / 2), 1.5 * r];
}

/** For each file, which of its six sides look at a file of another region: one bit a side, the first towards +x and on towards +z. */
export function bordersOf(
  g: Grid,
  x: ArrayLike<number>,
  z: ArrayLike<number>,
  region: ArrayLike<number>,
): Uint8Array {
  const out = new Uint8Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let bits = 0;
    for (let k = 0; k < 6; k++) {
      const [nx, nz] = SIDES[k] as readonly [number, number];
      const j = rankAtCentre(g, (x[i] as number) + nx * SQRT3, (z[i] as number) + nz * SQRT3);
      if (j >= 0 && region[j] !== region[i]) bits |= 1 << k;
    }
    out[i] = bits;
  }
  return out;
}

/** Walks a ray over the hexagons under it, from where it comes down to `top` until it is under `floor`, and gives the first one `stop` accepts. */
export function walk(
  from: Vec3,
  dir: Vec3,
  top: number,
  floor: number,
  stop: (x: number, z: number, enter: number, leave: number) => boolean,
  most = 4000,
): boolean {
  const [dx, dy, dz] = dir;
  let t = from[1] > top ? (dy < 0 ? (top - from[1]) / dy : Infinity) : 0;
  if (!Number.isFinite(t)) return false;
  let [cx, cz] = centreOf(from[0] + dx * t, from[2] + dz * t);
  for (let step = 0; step < most; step++) {
    const ox = from[0] - cx;
    const oz = from[2] - cz;
    let out = Infinity;
    let side = 0;
    for (let k = 0; k < 6; k++) {
      const [nx, nz] = SIDES[k] as readonly [number, number];
      const along = dx * nx + dz * nz;
      if (along <= 1e-9) continue;
      const at = (APOTHEM - (ox * nx + oz * nz)) / along;
      if (at < out) {
        out = at;
        side = k;
      }
    }
    if (stop(cx, cz, t, out)) return true;
    if (!Number.isFinite(out)) return false;
    t = Math.max(t, out);
    const y = from[1] + dy * t;
    if ((dy < 0 && y < floor) || (dy > 0 && y > top)) return false;
    const [nx, nz] = SIDES[side] as readonly [number, number];
    cx += nx * SQRT3;
    cz += nz * SQRT3;
  }
  return false;
}

/** The file a ray meets first, from the side or from above, or -1 for the water. */
export function hitOf(
  g: Grid,
  height: ArrayLike<number>,
  tallest: number,
  from: Vec3,
  dir: Vec3,
): number {
  let found = -1;
  walk(from, dir, tallest + 0.01, -0.6, (x, z, enter, leave) => {
    const rank = rankAtCentre(g, x, z);
    if (rank < 0) return false;
    const h = height[rank] as number;
    const low = from[1] + dir[1] * (Number.isFinite(leave) ? leave : enter + 1e6);
    if (h <= EMPTY || Math.min(low, from[1] + dir[1] * enter) > h) return false;
    found = rank;
    return true;
  });
  return found;
}

/** Whether nothing stands between two points of the air. */
export function clearBetween(
  g: Grid,
  height: ArrayLike<number>,
  tallest: number,
  a: Vec3,
  b: Vec3,
): boolean {
  const dir: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  let clear = true;
  const own = rankAtCentre(g, ...centreOf(a[0], a[2]));
  walk(a, dir, Math.max(tallest, a[1]) + 0.01, -1, (x, z, enter) => {
    if (enter >= 1) return true;
    const rank = rankAtCentre(g, x, z);
    if (rank >= 0 && rank !== own && (height[rank] as number) > a[1] + dir[1] * enter) {
      clear = false;
      return true;
    }
    return false;
  });
  return clear;
}
