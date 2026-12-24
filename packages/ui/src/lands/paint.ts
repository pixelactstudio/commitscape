import { HEX_DX, HEX_DZ, type Land } from "../drawings/land";
import type { Shown } from "../terrain/land";
import { rgbOf } from "../terrain/look";
import { GLOW } from "../terrain/paint";
import type { Plan } from "./plan";

/** How a column looks: a colour of the design, and whether it lies flat. */
export type ColumnLook = { tone: string; flat?: boolean };

/** How high a column stands that lies flat: just over the beach. */
export const FLAT = 0.46;

const LIT = new Set(["data-amount-6", "data-amount-7"]);

/** What every column of a small land shows, as the land in three dimensions takes it. */
export function shownOf(
  plan: Plan,
  look: (column: number) => ColumnLook,
  read: (name: string) => string,
): Shown {
  const n = plan.place.count;
  const height = new Float32Array(n);
  const colour = new Uint8Array(n * 4);
  const known = new Map<string, number[]>();
  for (let rank = 0; rank < n; rank++) {
    const { tone, flat } = look(plan.column[rank]!);
    let rgb = known.get(tone);
    if (!rgb) known.set(tone, (rgb = rgbOf(read(tone)).map((v) => Math.round(v * 255))));
    height[rank] = flat ? FLAT : plan.height[rank]!;
    colour.set([rgb[0]!, rgb[1]!, rgb[2]!, LIT.has(tone) && !flat ? GLOW : 0], rank * 4);
  }
  return { height, colour, there: new Uint8Array(plan.islands.length).fill(1) };
}

/** The same land for the drawing in two dimensions, every column its own file. */
export function flatOf(plan: Plan): Land {
  const { place } = plan;
  const tallest = plan.height.reduce((a, b) => Math.max(a, b), 1);
  const reach = (i: number) => {
    const [x, z] = plan.islands[i]!.middle;
    return Math.max(1, ...plan.islands[i]!.hull.map((p) => Math.hypot(p[0] - x, p[1] - z)));
  };
  const land: Land = {
    per: 1,
    scale: 1,
    columns: [],
    islands: plan.islands.map((s, i) => ({
      name: s.id,
      x: s.middle[0],
      z: s.middle[1],
      radius: reach(i),
      files: 0,
      columns: [],
    })),
    regions: plan.islands.map((s, island) => ({
      island,
      name: "",
      x: s.middle[0],
      z: s.middle[1],
      columns: [],
    })),
    bounds: place.bounds,
  };
  const order = Array.from({ length: place.count }, (_, r) => r).sort(
    (a, b) => place.z[a]! - place.z[b]! || place.x[a]! - place.x[b]!,
  );
  for (const rank of order) {
    const x = place.x[rank]!;
    const z = place.z[rank]!;
    const island = place.island[rank]!;
    const row = Math.round(z / HEX_DZ);
    const at = land.columns.length;
    land.islands[island]!.columns.push(at);
    land.islands[island]!.files++;
    land.regions[island]!.columns.push(at);
    land.columns.push({
      row,
      col: Math.round(x / HEX_DX - (row & 1) / 2),
      x,
      z,
      tall: plan.height[rank]! / tallest,
      cut: false,
      lines: 0,
      deleted: false,
      island,
      region: island,
      files: [rank],
    });
  }
  return land;
}
