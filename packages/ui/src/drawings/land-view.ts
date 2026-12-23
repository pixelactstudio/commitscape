import { HEX_DX, HEX_DZ, shoreOf, SQUASH, type Land } from "./land";
import { round } from "./land-curves";

export type Solid = { x: number; y: number; h: number };

export type LandView = {
  width: number;
  height: number;
  cell: number;
  rise: number;
  ox: number;
  oy: number;
};

export type FitOptions = {
  width: number;
  height: number;
  top?: number;
  bottom?: number;
  side?: number;
  rise?: number;
  maxCell?: number;
};

export type LandLayer = {
  d: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  opacity?: number;
};

export type Box = [number, number, number, number];

const FOOT = 2.5;
const RISE_UNITS = 3;
const SQRT3_2 = Math.sqrt(3) / 2;
const VEIL = 0.3;
const HIDES = 0.25;
const CUT_AT = 0.8;
const CUT_GAP = 3.5;

/** How large a hex is, in pixels, so the whole land stands in the frame. */
export function fitLand(land: Land, options: FitOptions): LandView {
  const { width, height, top = 0, bottom = 0, side = 6, maxCell = 16 } = options;
  const shore = land.columns.length ? 1 : 0;
  const minX = land.bounds.minX - shore * HEX_DX;
  const maxX = land.bounds.maxX + shore * HEX_DX;
  const minZ = land.bounds.minZ - shore * HEX_DZ;
  const maxZ = land.bounds.maxZ + shore * HEX_DZ;
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const free = Math.max(1, height - top - bottom);
  const overhang = (cell: number) => {
    const rise = options.rise ?? cell * RISE_UNITS;
    return land.columns.reduce(
      (over, c) =>
        c.deleted ? over : Math.max(over, FOOT + c.tall * rise - (c.z - minZ) * SQUASH * cell),
      0,
    );
  };
  const content = (cell: number) => spanZ * SQUASH * cell + overhang(cell);
  let cell = Math.max(0.5, Math.min(maxCell, (width - side * 2) / spanX));
  if (content(cell) > free) {
    let low = 0.5;
    for (let step = 0; step < 20; step++) {
      const mid = (low + cell) / 2;
      if (content(mid) > free) cell = mid;
      else low = mid;
    }
    cell = low;
  }
  const over = overhang(cell);
  return {
    width,
    height,
    cell,
    rise: options.rise ?? cell * RISE_UNITS,
    ox: (width - spanX * cell) / 2 - minX * cell,
    oy: top + (free - spanZ * SQUASH * cell - over) / 2 + over - minZ * SQUASH * cell,
  };
}

/** Every column where it stands on screen. `stand` shrinks a column: 0 is flat. */
export function solidsOf(land: Land, view: LandView, stand?: (index: number) => number): Solid[] {
  return land.columns.map((c, i) => {
    const k = stand ? stand(i) : 1;
    return {
      x: c.x * view.cell + view.ox,
      y: c.z * view.cell * SQUASH + view.oy,
      h: c.deleted || k <= 0 ? 0 : (FOOT + c.tall * view.rise) * k,
    };
  });
}

const hexPath = (x: number, y: number, hw: number, sy: number, h: number): string =>
  `M${round(x)} ${round(y - sy - h)}L${round(x + hw)} ${round(y - sy / 2 - h)}V${round(y + sy / 2)}L${round(x)} ${round(y + sy)}L${round(x - hw)} ${round(y + sy / 2)}V${round(y - sy / 2 - h)}Z`;

/** The outline of the flat top of one column, `k` times as large as the column. */
export function topOf(solid: Solid, cell: number, k = 1): string {
  return hexPath(solid.x, solid.y - solid.h, SQRT3_2 * cell * k, cell * SQUASH * k, 0);
}

export type Tone = { fill: string; hollow?: boolean; half?: string; keep?: boolean };

/** The columns that stand in front of a column to `keep` in sight and would hide its top. */
export function veiledBy(
  land: Land,
  solids: readonly Solid[],
  view: LandView,
  keep: (index: number) => boolean,
): Set<number> {
  const out = new Set<number>();
  const tallest = solids.reduce((a, s) => Math.max(a, s.h), 0);
  const reach = tallest + view.cell * SQUASH * 2;
  land.columns.forEach((c, i) => {
    if (c.deleted || !keep(i)) return;
    const me = solids[i]!;
    const top = me.y - me.h + view.cell * HIDES;
    for (let j = i + 1; j < solids.length; j++) {
      const s = solids[j]!;
      if (s.y - me.y > reach) break;
      if (s.y <= me.y + 0.01 || land.columns[j]!.deleted || keep(j)) continue;
      if (Math.abs(s.x - me.x) < view.cell * 1.1 && s.y - s.h < top) out.add(j);
    }
  });
  return out;
}

/**
 * The land as paths, painted back to front: the shore and the shallows of deleted files first,
 * then row by row one path for each tone and two for the shaded walls. A column that stands in
 * front of one to `keep` in sight is drawn see-through, and a column `cut` at the top of the scale
 * has two gaps under its top. A few hundred paths for thousands of files.
 */
export function paintLand(
  land: Land,
  solids: readonly Solid[],
  view: LandView,
  toneOf: (index: number) => Tone,
): LandLayer[] {
  const hw = SQRT3_2 * view.cell * 0.97;
  const sy = view.cell * SQUASH * 0.97;
  const layers: LandLayer[] = [];
  let shallows = "";
  for (const cell of shoreOf(land)) {
    shallows += hexPath(
      cell.x * view.cell + view.ox,
      cell.z * view.cell * SQUASH + view.oy,
      hw,
      sy,
      0,
    );
  }
  type Walls = { left: string; right: string };
  type Row = {
    tones: Map<string, { body: string; top: string; tone: Tone; veiled: boolean }>;
    walls: Walls;
    veiledWalls: Walls;
    cuts: string;
  };
  const tones = land.columns.map((c, i) => (c.deleted ? undefined : toneOf(i)));
  const veiled = veiledBy(land, solids, view, (i) => tones[i]?.keep ?? false);
  const rows: Row[] = [];
  let row: Row | undefined;
  let last: number | undefined;
  const front = (x: number, y: number, t: number) =>
    `M${round(x - hw)} ${round(y + sy / 2 - t)}L${round(x)} ${round(y + sy - t)}L${round(x + hw)} ${round(y + sy / 2 - t)}`;
  land.columns.forEach((c, i) => {
    const { x, y, h } = solids[i]!;
    if (c.deleted) {
      shallows += hexPath(x, y, hw, sy, 0);
      return;
    }
    if (c.row !== last || !row) {
      row = {
        tones: new Map(),
        walls: { left: "", right: "" },
        veiledWalls: { left: "", right: "" },
        cuts: "",
      };
      rows.push(row);
      last = c.row;
    }
    const tone = tones[i]!;
    const see = veiled.has(i);
    const key = `${tone.fill}|${tone.hollow ? 1 : 0}|${tone.half ?? ""}|${see ? 1 : 0}`;
    let group = row.tones.get(key);
    if (!group) {
      group = { body: "", top: "", tone, veiled: see };
      row.tones.set(key, group);
    }
    group.body += hexPath(x, y, hw, sy, h);
    if (tone.half) group.top += topOf({ x, y, h }, view.cell, 0.72);
    if (h > 0) {
      const walls = see ? row.veiledWalls : row.walls;
      walls.left += `M${round(x - hw)} ${round(y + sy / 2 - h)}L${round(x)} ${round(y + sy - h)}V${round(y + sy)}L${round(x - hw)} ${round(y + sy / 2)}Z`;
      walls.right += `M${round(x + hw)} ${round(y + sy / 2 - h)}L${round(x)} ${round(y + sy - h)}V${round(y + sy)}L${round(x + hw)} ${round(y + sy / 2)}Z`;
    }
    if (c.cut && h > CUT_GAP * 3) {
      const t = h * CUT_AT;
      row.cuts += front(x, y, t) + front(x, y, t - CUT_GAP);
    }
  });
  if (shallows) {
    layers.push({ d: shallows, fill: "data-shoal", stroke: "surface-sheet", strokeWidth: 0.75 });
  }
  for (const r of rows) {
    for (const { body, tone, veiled: see } of r.tones.values()) {
      layers.push({
        d: body,
        fill: tone.fill,
        stroke: tone.hollow ? "status-act" : "surface-sheet",
        strokeWidth: tone.hollow ? 0.9 : 0.6,
        strokeOpacity: tone.hollow ? 1 : 0.7,
        ...(see ? { opacity: VEIL } : {}),
      });
    }
    for (const [walls, opacity] of [
      [r.walls, undefined],
      [r.veiledWalls, VEIL],
    ] as const) {
      if (!walls.left) continue;
      layers.push({ d: walls.left, fill: "data-shade-near", ...(opacity ? { opacity } : {}) });
      layers.push({ d: walls.right, fill: "data-shade-far", ...(opacity ? { opacity } : {}) });
    }
    for (const { top, tone, veiled: see } of r.tones.values()) {
      if (top) layers.push({ d: top, fill: tone.half!, ...(see ? { opacity: VEIL } : {}) });
    }
    if (r.cuts) layers.push({ d: r.cuts, stroke: "surface-sheet", strokeWidth: 1.5 });
  }
  return layers;
}

export type LandIndex = {
  rows: { y: number; items: { x: number; i: number }[] }[];
  tallest: number;
};

/** Columns by row and by x, so the one under a point is found by maths. */
export function indexLand(land: Land, solids: readonly Solid[]): LandIndex {
  const rows: LandIndex["rows"] = [];
  let tallest = 0;
  let last: number | undefined;
  land.columns.forEach((c, i) => {
    const s = solids[i]!;
    tallest = Math.max(tallest, s.h);
    if (c.row !== last) {
      rows.push({ y: s.y, items: [] });
      last = c.row;
    }
    rows[rows.length - 1]!.items.push({ x: s.x, i });
  });
  return { rows, tallest };
}

/** The front-most column a point falls on, or -1. */
export function hitLand(
  index: LandIndex,
  solids: readonly Solid[],
  view: LandView,
  x: number,
  y: number,
): number {
  const hw = SQRT3_2 * view.cell;
  const sy = view.cell * SQUASH;
  const { rows, tallest } = index;
  for (let r = rows.length - 1; r >= 0; r--) {
    const row = rows[r]!;
    if (y > row.y + sy || y < row.y - sy - tallest) continue;
    const items = row.items;
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid]!.x < x - hw) lo = mid + 1;
      else hi = mid;
    }
    for (let j = lo; j < items.length && items[j]!.x <= x + hw; j++) {
      const { i } = items[j]!;
      const s = solids[i]!;
      const lean = (Math.abs(x - s.x) / hw) * (sy / 2);
      if (y >= s.y - s.h - sy + lean && y <= s.y + sy - lean) return i;
    }
  }
  return -1;
}

export type NameItem = {
  island: number;
  width: number;
  brief?: number;
  first?: boolean;
  must?: boolean;
};

export type NamePlace = { x: number; y: number; clear: boolean; brief: boolean };

const NAME_HEIGHT = 16;
const SHORE_WEIGHT = 0.25;
const BUCKET = 32;
const AROUND = 28;

const apart = (a: Box, b: Box): number =>
  Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));

/**
 * Where the name of each island goes: in the water under or over its own shore, never on land,
 * never on another name and never nearer another island than its own. Names asked `first`, then
 * larger islands, choose first; an island whose name has no such place tries again at its `brief` width (`brief: true`), and if that
 * fails too gets `clear: false` and says its name only when pointed at. A name that `must` be read
 * looks further out, and in the end takes the best place that is on no other name.
 */
export function placeNames(
  land: Land,
  solids: readonly Solid[],
  view: LandView,
  items: readonly NameItem[],
  keep: readonly Box[] = [],
): NamePlace[] {
  const s = view.cell;
  type Coast = { box: Box; island: number; land: boolean };
  const buckets = new Map<number, Coast[]>();
  const around = (box: Box, visit: (key: number) => void) => {
    for (let i = Math.floor(box[0] / BUCKET); i <= Math.floor(box[2] / BUCKET); i++) {
      for (let j = Math.floor(box[1] / BUCKET); j <= Math.floor(box[3] / BUCKET); j++) {
        visit(i * 65536 + j);
      }
    }
  };
  const add = (coast: Coast) =>
    around(coast.box, (key) => {
      const list = buckets.get(key);
      if (list) list.push(coast);
      else buckets.set(key, [coast]);
    });
  solids.forEach((c, i) => {
    const column = land.columns[i]!;
    add({
      box: [c.x - s, c.y - c.h - s * SQUASH, c.x + s, c.y + s * SQUASH],
      island: column.island,
      land: !column.deleted,
    });
  });
  const shore = new Map<number, Solid[]>();
  for (const cell of shoreOf(land)) {
    const at = { x: cell.x * s + view.ox, y: cell.z * s * SQUASH + view.oy, h: 0 };
    add({
      box: [at.x - s, at.y - s * SQUASH, at.x + s, at.y + s * SQUASH],
      island: cell.island,
      land: false,
    });
    const list = shore.get(cell.island);
    if (list) list.push(at);
    else shore.set(cell.island, [at]);
  }
  const taken: Box[] = [...keep];
  const out: NamePlace[] = items.map(() => ({ x: 0, y: 0, clear: false, brief: false }));
  const order = items
    .map((_, i) => i)
    .sort(
      (a, b) =>
        Number(items[b]!.first ?? false) - Number(items[a]!.first ?? false) ||
        land.islands[items[b]!.island]!.columns.length -
          land.islands[items[a]!.island]!.columns.length ||
        a - b,
    );
  for (const at of order) {
    const { island, width, brief } = items[at]!;
    const columns = land.islands[island]!.columns.map((i) => solids[i]!);
    if (!columns.length) continue;
    const xs = columns.map((c) => c.x);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const mine = [...columns, ...(shore.get(island) ?? [])];
    type Found = { v: number; box: Box; clear: boolean; free: boolean };
    let best: Found | undefined;
    const weigh = (w: number, x: number, y: number, cost: number, far = false) => {
      const box: Box = [x - w / 2, y, x + w / 2, y + NAME_HEIGHT - 1];
      if (box[0] < 0 || box[2] > view.width || box[1] < 0 || box[3] > view.height) return;
      let hit = 0;
      let shoal = 0;
      let own = Infinity;
      let other = Infinity;
      const seen = new Set<Coast>();
      around([box[0] - AROUND, box[1] - AROUND, box[2] + AROUND, box[3] + AROUND], (key) => {
        for (const coast of buckets.get(key) ?? []) {
          if (seen.has(coast)) continue;
          seen.add(coast);
          const [a, b, c, d] = coast.box;
          if (a < box[2] && c > box[0] && b < box[3] - 2 && d > box[1] + 3) {
            if (coast.land) hit++;
            else shoal += SHORE_WEIGHT;
          }
          if (coast.island === island) own = Math.min(own, apart(box, coast.box));
          else other = Math.min(other, apart(box, coast.box));
        }
      });
      let met = 0;
      let close = 0;
      for (const q of taken) {
        if (q[0] >= box[2] + 44 || q[2] <= box[0] - 44) continue;
        if (q[1] >= box[3] + 6 || q[3] <= box[1] - 6) continue;
        close++;
        if (q[0] < box[2] + 6 && q[2] > box[0] - 6 && q[1] < box[3] && q[3] > box[1]) met++;
      }
      const doubt = other === Infinity ? 0 : Math.max(0, Math.min(own, AROUND) + 8 - other);
      const v = (hit + shoal) * 20 + met * 500 + close * 30 + doubt * 6 + cost;
      const free = met === 0;
      const clear = hit === 0 && free && (far || (own <= AROUND && other >= own));
      if (!best || (clear === best.clear ? v < best.v : clear)) best = { v, box, clear, free };
    };
    const search = (w: number, far = false): Found | undefined => {
      best = undefined;
      const reach = far ? 192 : 96;
      for (let dx = -reach; dx <= reach; dx += 6) {
        const x = Math.max(w / 2, Math.min(view.width - w / 2, cx + dx));
        const near = mine.filter((c) => Math.abs(c.x - x) < w / 2 + s);
        if (!near.length) continue;
        const top = Math.min(...near.map((c) => c.y - c.h - s * SQUASH));
        const foot = Math.max(...near.map((c) => c.y + s * SQUASH));
        for (const gap of far ? [1, 6, 12, 22, 34, 48] : [1, 6, 12, 22]) {
          const cost = Math.abs(dx) * 0.4 + gap;
          weigh(w, x, foot + gap, cost, far);
          weigh(w, x, top - NAME_HEIGHT - gap, cost + 8, far);
        }
      }
      return best;
    };
    let found = search(width);
    let short = false;
    if (brief !== undefined && !found?.clear) {
      const second = search(brief);
      if (second?.clear) {
        found = second;
        short = true;
      }
    }
    const must = items[at]!.must ?? false;
    if (must && !found?.clear) found = search(short ? brief! : width, true) ?? found;
    if (!found) continue;
    const shown = found.clear || (must && found.free);
    out[at] = {
      x: (found.box[0] + found.box[2]) / 2,
      y: found.box[1],
      clear: shown,
      brief: short,
    };
    if (shown) taken.push(found.box);
  }
  return out;
}

/** The column nearest to `from` in the direction of an arrow key, or `from` when there is none. */
export function stepLand(solids: readonly Solid[], from: number, key: string): number {
  const here = solids[from];
  if (!here) return solids.length ? 0 : -1;
  const dir: Record<string, [number, number]> = {
    ArrowRight: [1, 0],
    ArrowLeft: [-1, 0],
    ArrowDown: [0, 1],
    ArrowUp: [0, -1],
  };
  const want = dir[key];
  if (!want) return from;
  let best = from;
  let cost = Infinity;
  for (let i = 0; i < solids.length; i++) {
    const c = solids[i]!;
    const dx = c.x - here.x;
    const dy = (c.y - here.y) / SQUASH;
    const along = dx * want[0] + dy * want[1];
    const aside = Math.abs(dx * want[1] - dy * want[0]);
    if (along <= 0.5 || aside > along * 1.7) continue;
    const v = along + aside * 2;
    if (v < cost) {
      cost = v;
      best = i;
    }
  }
  return best;
}
