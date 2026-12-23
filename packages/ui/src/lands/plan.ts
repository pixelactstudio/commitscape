import type { Place } from "../terrain/land";
import { shapeOf } from "../terrain/shape";
import { heightOf, riseOf, scaleOf } from "../terrain/tall";

/** An island of a small land: the name it goes by and how many letters are written under it. */
export type SceneIsland = { id: string; letters: number };

/** A column of a small land: the island it stands on, the hill of it, and the amount its height tells. */
export type SceneColumn = { island: number; part?: string; lines: number };

/** A small land laid out: where every column and the beach stand, which of the columns asked for each is, and how high it stands when nothing holds it down. */
export type Plan = {
  place: Place;
  column: Int32Array;
  height: Float32Array;
  islands: { id: string; at: number; hull: [number, number][]; middle: [number, number] }[];
};

export type View = { width: number; height: number };

/** How high the beach of an island lies over the water. */
export const BEACH_HEIGHT = 0.32;

const LETTER = 7.6;
const NAME_PAD = 22;
const PARTS_AT_MOST = 22;
const LEAST_PART = 0.015;

/** The hills of an island, the biggest first, each with its longest columns first; what is too small for a hill of its own shares one. */
function hillsOf(columns: readonly SceneColumn[], own: readonly number[]): number[][] {
  const by = new Map<string, number[]>();
  for (const i of own) {
    const part = columns[i]!.part ?? "";
    by.set(part, [...(by.get(part) ?? []), i]);
  }
  const all = [...by.values()].sort((a, b) => b.length - a.length);
  const least = Math.max(2, own.length * LEAST_PART);
  const hills = all.filter((h, k) => k < PARTS_AT_MOST && (h.length >= least || all.length < 4));
  const small = all.filter((h) => !hills.includes(h)).flat();
  if (small.length) hills.push(small);
  return hills
    .sort((a, b) => b.length - a.length)
    .map((h) => h.sort((a, b) => columns[b]!.lines - columns[a]!.lines || a - b));
}

/** Lays a small land out for the room it is drawn in, with the shapes and the scale of Terrain. An island without a column is left out. */
export function planOf(
  islands: readonly SceneIsland[],
  columns: readonly SceneColumn[],
  view: View,
  highest = Infinity,
): Plan {
  const own: number[][] = islands.map(() => []);
  columns.forEach((c, i) => own[c.island]?.push(i));
  const kept = islands.flatMap((island, i) => (own[i]!.length ? [{ island, at: i }] : []));
  const hills = kept.map(({ at }) => hillsOf(columns, own[at]!));
  const shape = shapeOf(
    kept.map(({ island }, k) => ({
      seed: island.id,
      parts: hills[k]!.map((h) => ({ columns: h.length })),
      name: island.letters ? island.letters * LETTER + NAME_PAD : 0,
    })),
    view,
  );
  const order = hills.flat(2);
  const count = order.length;
  const beach = shape.islands.reduce((n, s) => n + s.ground.x.length, 0);
  const place: Place = {
    count,
    x: new Float32Array(count),
    z: new Float32Array(count),
    island: new Int32Array(count),
    ground: {
      x: new Float32Array(beach),
      z: new Float32Array(beach),
      island: new Int32Array(beach),
    },
    islands: shape.islands,
    bounds: shape.bounds,
  };
  let rank = 0;
  let cell = 0;
  shape.islands.forEach((s, i) => {
    place.x.set(s.x, rank);
    place.z.set(s.z, rank);
    place.island.fill(i, rank, rank + s.x.length);
    place.ground.x.set(s.ground.x, cell);
    place.ground.z.set(s.ground.z, cell);
    place.ground.island.fill(i, cell, cell + s.ground.x.length);
    rank += s.x.length;
    cell += s.ground.x.length;
  });
  const scale = scaleOf(columns.map((c) => c.lines));
  const rise = Math.min(highest, riseOf(count + beach));
  return {
    place,
    column: Int32Array.from(order),
    height: Float32Array.from(order, (i) => heightOf(columns[i]!.lines, scale, rise)),
    islands: shape.islands.map((s, k) => ({
      id: kept[k]!.island.id,
      at: kept[k]!.at,
      hull: s.hull,
      middle: s.middle,
    })),
  };
}

export type Towards = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

const WAYS: Record<Towards, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** The nearest spot in a direction from another, or the same one where there is none. */
export function stepTo(
  spots: readonly (readonly [number, number])[],
  from: number,
  towards: Towards,
): number {
  const here = spots[from];
  if (!here) return 0;
  const [dx, dz] = WAYS[towards];
  let best = from;
  let least = Infinity;
  spots.forEach(([x, z], i) => {
    const ex = x - here[0];
    const ez = z - here[1];
    const along = ex * dx + ez * dz;
    if (along <= 0.5) return;
    const score = along + Math.abs(ex * dz - ez * dx) * 2;
    if (score < least) [best, least] = [i, score];
  });
  return best;
}
