export type Coast = {
  x: number;
  z: number;
  width: number;
  depth: number;
  cols: number;
  rows: number;
  reach: number;
  far: Uint8Array;
};

const MOST = 640;

function along(f: Float32Array, n: number, v: Int32Array, edge: Float32Array, out: Float32Array) {
  let k = 0;
  v[0] = 0;
  edge[0] = -Infinity;
  edge[1] = Infinity;
  const meet = (p: number, q: number) =>
    ((f[q] as number) + q * q - ((f[p] as number) + p * p)) / (2 * q - 2 * p);
  for (let q = 1; q < n; q++) {
    let s = meet(v[k] as number, q);
    while (s <= (edge[k] as number)) s = meet(v[--k] as number, q);
    v[++k] = q;
    edge[k] = s;
    edge[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while ((edge[k + 1] as number) < q) k++;
    const p = v[k] as number;
    out[q] = (q - p) * (q - p) + (f[p] as number);
  }
}

/** How far every point of the water lies from the nearest file `keep` lets stand, every file without it, as a small picture the water is coloured by: 0 at the coast, 255 at `reach` and beyond. The picture covers every file whichever stand, so it keeps its size. */
export function coastOf(
  x: ArrayLike<number>,
  z: ArrayLike<number>,
  reach = 14,
  keep?: (i: number) => boolean,
): Coast {
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < x.length; i++) {
    x0 = Math.min(x0, x[i] as number);
    x1 = Math.max(x1, x[i] as number);
    z0 = Math.min(z0, z[i] as number);
    z1 = Math.max(z1, z[i] as number);
  }
  if (x.length === 0) [x0, x1, z0, z1] = [0, 0, 0, 0];
  x0 -= reach + 1;
  z0 -= reach + 1;
  const width = x1 + reach + 1 - x0;
  const depth = z1 + reach + 1 - z0;
  const unit = Math.max(0.4, Math.max(width, depth) / MOST);
  const cols = Math.ceil(width / unit);
  const rows = Math.ceil(depth / unit);
  const big = 1e9;
  const f = new Float32Array(cols * rows).fill(big);
  const r = Math.max(1, Math.round(0.9 / unit));
  for (let i = 0; i < x.length; i++) {
    if (keep && !keep(i)) continue;
    const cx = Math.floor(((x[i] as number) - x0) / unit);
    const cz = Math.floor(((z[i] as number) - z0) / unit);
    for (let a = -r; a <= r; a++)
      for (let b = -r; b <= r; b++) {
        if (a * a + b * b > r * r + 0.5) continue;
        const px = cx + a;
        const pz = cz + b;
        if (px >= 0 && pz >= 0 && px < cols && pz < rows) f[pz * cols + px] = 0;
      }
  }
  const n = Math.max(cols, rows);
  const line = new Float32Array(n);
  const out = new Float32Array(n);
  const v = new Int32Array(n + 1);
  const edge = new Float32Array(n + 2);
  for (let c = 0; c < cols; c++) {
    for (let k = 0; k < rows; k++) line[k] = f[k * cols + c] as number;
    along(line, rows, v, edge, out);
    for (let k = 0; k < rows; k++) f[k * cols + c] = out[k] as number;
  }
  const far = new Uint8Array(cols * rows);
  for (let k = 0; k < rows; k++) {
    for (let c = 0; c < cols; c++) line[c] = f[k * cols + c] as number;
    along(line, cols, v, edge, out);
    for (let c = 0; c < cols; c++)
      far[k * cols + c] = Math.min(255, (Math.sqrt(out[c] as number) * unit * 255) / reach);
  }
  return { x: x0, z: z0, width: cols * unit, depth: rows * unit, cols, rows, reach, far };
}
