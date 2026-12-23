import type { Atlas } from "./payload";

export const SQRT3 = Math.sqrt(3);

export const DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
];

const RULES: Record<"A" | "B", string> = { A: "A-B--B+A++AA+B-", B: "+A-BB--B-A++A+B" };

/** The first `n` cells of a Gosper curve (flowsnake) as axial hex coordinates: neighbours follow neighbours, and any run of the curve is one compact region. */
export function gosper(n: number): { q: Int32Array; r: Int32Array } {
  const q = new Int32Array(n);
  const r = new Int32Array(n);
  if (n === 0) return { q, r };
  let level = 0;
  while (7 ** level < n) level++;
  let cq = 0;
  let cr = 0;
  let dir = 0;
  let at = 1;
  const walk = (symbol: "A" | "B", depth: number): boolean => {
    if (at >= n) return false;
    if (depth === 0) {
      const d = DIRECTIONS[dir] as readonly [number, number];
      cq += d[0];
      cr += d[1];
      q[at] = cq;
      r[at] = cr;
      at++;
      return at < n;
    }
    for (const ch of RULES[symbol]) {
      if (ch === "+") dir = (dir + 1) % 6;
      else if (ch === "-") dir = (dir + 5) % 6;
      else if (!walk(ch as "A" | "B", depth - 1)) return false;
    }
    return true;
  };
  walk("A", level);
  return { q, r };
}

/** Where a hex's centre is on the ground, for a hex of circumradius 1. */
export function hexX(q: number, r: number): number {
  return SQRT3 * (q + r / 2);
}

export function hexZ(r: number): number {
  return 1.5 * r;
}

/** The hex a point on the ground falls in. */
export function hexAt(x: number, z: number): [number, number] {
  const fr = z / 1.5;
  const fq = x / SQRT3 - fr / 2;
  return roundAxial(fq, fr);
}

function roundAxial(fq: number, fr: number): [number, number] {
  const fs = -fq - fr;
  let rq = Math.round(fq);
  let rr = Math.round(fr);
  const rs = Math.round(fs);
  const dq = Math.abs(rq - fq);
  const dr = Math.abs(rr - fr);
  const ds = Math.abs(rs - fs);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return [rq || 0, rr || 0];
}

export const cellKey = (q: number, r: number) => (q + 32768) * 65536 + (r + 32768);

/** When each file first changed on the default branch and when it went: the deletion that removed it (dated), or, for a file gone by HEAD with no deletion of its own on the default branch, its last change; Infinity while it lives. */
export function lifetimes(a: Atlas): { born: Float64Array; died: Float64Array; dated: Uint8Array } {
  const n = a.files.folder.length;
  const born = new Float64Array(n).fill(Infinity);
  const died = new Float64Array(n).fill(Infinity);
  const touched = new Float64Array(n);
  const dated = new Uint8Array(n);
  const c = a.commits.time.length;
  for (let i = 0; i < c; i++) {
    const t = a.commits.time[i] as number;
    for (let j = a.commits.start[i] as number; j < (a.commits.start[i + 1] as number); j++) {
      const f = a.changes.file[j] as number;
      if (born[f] === Infinity) born[f] = t;
      died[f] = a.changes.kind[j] === 2 ? t : Infinity;
      touched[f] = t;
    }
  }
  for (let f = 0; f < n; f++) {
    if (born[f] === Infinity) born[f] = a.origin;
    if ((a.files.info[f] as number) & 8) died[f] = Infinity;
    else if (died[f] === Infinity) died[f] = Math.max(born[f] as number, touched[f] as number);
    else dated[f] = 1;
  }
  return { born, died, dated };
}
