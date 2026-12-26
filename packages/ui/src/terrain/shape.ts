import { SQRT3 } from "./grid";

/** A stretch of an island that belongs together, such as a folder in a folder: how many columns it has. */
export type PartWanted = { columns: number };

/** An island that needs a place: its parts, the biggest first, and the room its name takes, in pixels. */
export type IslandWanted = { seed: string; parts: readonly PartWanted[]; name?: number };

/** Where the columns of an island stand: part after part, in each the middle of its hill first. */
export type IslandShape = {
  x: Float32Array;
  z: Float32Array;
  part: Int32Array;
  ground: { x: Float32Array; z: Float32Array };
  hull: [number, number][];
  middle: [number, number];
  south: number;
};

export type Shape = {
  islands: IslandShape[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
};

type Cell = { row: number; col: number };

const ROW = 1.5;
const CELL_AREA = SQRT3 * ROW;
const REACH = 5.4;
const BEACH = 1.75;
const PART_GAP = 0.95;
const WIDER = 0.82;
const CHANNEL = 3.4;
const NAME_HEIGHT = 30;
const NAME_LEAST = 2.2;
const SQUASH = 0.6;
const TAU = Math.PI * 2;

const odd = (row: number) => row & 1;
const xOf = (c: Cell) => (c.col + odd(c.row) / 2) * SQRT3;
const zOf = (c: Cell) => c.row * ROW;
const keyOf = (row: number, col: number) => (row + 32768) * 65536 + (col + 32768);
const cellAt = (x: number, z: number): Cell => {
  const row = Math.round(z / ROW);
  return { row, col: Math.round(x / SQRT3 - odd(row) / 2) };
};

const seedOf = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

/** Numbers from 0 to 1 that look random and are always the same for the same seed. */
export function dice(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Hill = { x: number; z: number; r: number };

/** Lays circles against each other, the biggest in the middle, so that they make one compact, slightly wide heap. */
function heaped(radii: readonly number[], roll: () => number): Hill[] {
  const out: Hill[] = [];
  const free = (x: number, z: number, r: number) =>
    out.every((h) => Math.hypot(h.x - x, h.z - z) >= h.r + r - 1e-6);
  let cx = 0;
  let cz = 0;
  let weight = 0;
  for (const r of radii) {
    let best: Hill | null = null;
    let least = Infinity;
    const offer = (x: number, z: number) => {
      const cost = Math.hypot((x - cx) * WIDER, z - cz) * (1 + roll() * 0.12);
      if (cost < least && free(x, z, r)) {
        least = cost;
        best = { x, z, r };
      }
    };
    if (out.length === 0) best = { x: 0, z: 0, r };
    const turn = roll() * TAU;
    for (let i = 0; i < out.length; i++) {
      const a = out[i] as Hill;
      const da = a.r + r;
      if (out.length < 3)
        for (let k = 0; k < 12; k++)
          offer(
            a.x + Math.cos(turn + (k * TAU) / 12) * da,
            a.z + Math.sin(turn + (k * TAU) / 12) * da,
          );
      for (let j = i + 1; j < out.length; j++) {
        const b = out[j] as Hill;
        const db = b.r + r;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d >= da + db || d < 1e-6) continue;
        const along = (da * da - db * db + d * d) / (2 * d);
        const off = Math.sqrt(Math.max(0, da * da - along * along));
        const mx = a.x + (dx * along) / d;
        const mz = a.z + (dz * along) / d;
        offer(mx + (dz * off) / d, mz - (dx * off) / d);
        offer(mx - (dz * off) / d, mz + (dx * off) / d);
      }
    }
    const placed: Hill = best ?? { x: cx + 1e3, z: cz, r };
    out.push(placed);
    const w = r * r;
    cx = (cx * weight + placed.x * w) / (weight + w);
    cz = (cz * weight + placed.z * w) / (weight + w);
    weight += w;
  }
  return out;
}

const discs = new Map<number, readonly [Cell[], Cell[]]>();

/** The cells within a distance of a cell, for a cell of an even and of an odd row. */
function near(reach: number): readonly [Cell[], Cell[]] {
  const known = discs.get(reach);
  if (known) return known;
  const of = (parity: number) => {
    const out: Cell[] = [];
    const rows = Math.ceil(reach / ROW);
    const cols = Math.ceil(reach / SQRT3) + 1;
    for (let row = -rows; row <= rows; row++)
      for (let col = -cols; col <= cols; col++) {
        const x = (col + (odd(parity + row) - parity) / 2) * SQRT3;
        if (Math.hypot(x, row * ROW) <= reach) out.push({ row, col });
      }
    return out;
  };
  const pair = [of(0), of(1)] as const;
  discs.set(reach, pair);
  return pair;
}

type Built = {
  columns: { cell: Cell; part: number }[];
  ground: Cell[];
  coast: Cell[];
  all: Cell[];
  low: Cell;
  high: Cell;
};

/** One island by itself: every part a round hill, the hills heaped into one land with a beach around it that rounds its coast and leaves no hole. */
function built(island: IslandWanted): Built {
  const roll = dice(seedOf(island.seed));
  const hills = heaped(
    island.parts.map((p) => Math.sqrt((p.columns * CELL_AREA) / Math.PI) + PART_GAP),
    roll,
  );
  const taken = new Map<number, number>();
  const columns: Built["columns"] = [];
  island.parts.forEach((p, part) => {
    const hill = hills[part] as Hill;
    const phase = [roll() * TAU, roll() * TAU];
    const bend = p.columns > 12 ? 1 : 0;
    const around: { cell: Cell; far: number }[] = [];
    let reach = hill.r * 1.3 + 2;
    for (;;) {
      around.length = 0;
      const rows = Math.ceil(reach / ROW);
      const mid = cellAt(hill.x, hill.z);
      const cols = Math.ceil(reach / SQRT3) + 1;
      for (let row = mid.row - rows; row <= mid.row + rows; row++)
        for (let col = mid.col - cols; col <= mid.col + cols; col++) {
          if (taken.has(keyOf(row, col))) continue;
          const cell = { row, col };
          const dx = xOf(cell) - hill.x;
          const dz = zOf(cell) - hill.z;
          const d = Math.hypot(dx, dz);
          if (d > reach) continue;
          const t = Math.atan2(dz, dx);
          const wave =
            1 +
            bend *
              (0.1 * Math.sin(2 * t + (phase[0] as number)) +
                0.07 * Math.sin(3 * t + (phase[1] as number)));
          around.push({ cell, far: d / wave });
        }
      if (around.length >= p.columns) break;
      reach *= 1.4;
    }
    around.sort((a, b) => a.far - b.far || a.cell.row - b.cell.row || a.cell.col - b.cell.col);
    around.length = p.columns;
    for (const { cell } of around) {
      taken.set(keyOf(cell.row, cell.col), columns.length);
      columns.push({ cell, part });
    }
  });

  const wide = new Map<number, Cell>();
  for (const { cell } of columns)
    for (const o of near(REACH)[odd(cell.row) as 0 | 1]) {
      const c = { row: cell.row + o.row, col: cell.col + o.col };
      wide.set(keyOf(c.row, c.col), c);
    }
  const all: Cell[] = [];
  const land = new Set<number>();
  for (const [key, cell] of wide) {
    const inner =
      taken.has(key) ||
      near(REACH - BEACH)[odd(cell.row) as 0 | 1].every((o) =>
        wide.has(keyOf(cell.row + o.row, cell.col + o.col)),
      );
    if (!inner) continue;
    land.add(key);
    all.push(cell);
  }
  const low = { row: Infinity, col: Infinity };
  const high = { row: -Infinity, col: -Infinity };
  for (const c of all) {
    low.row = Math.min(low.row, c.row);
    low.col = Math.min(low.col, c.col);
    high.row = Math.max(high.row, c.row);
    high.col = Math.max(high.col, c.col);
  }
  const sea = new Set<number>();
  const edge: Cell[] = [{ row: low.row - 1, col: low.col - 1 }];
  sea.add(keyOf(low.row - 1, low.col - 1));
  for (let c = edge.pop(); c; c = edge.pop())
    for (const o of near(SQRT3 + 0.01)[odd(c.row) as 0 | 1]) {
      const row = c.row + o.row;
      const col = c.col + o.col;
      if (row < low.row - 1 || row > high.row + 1 || col < low.col - 1 || col > high.col + 1)
        continue;
      const key = keyOf(row, col);
      if (sea.has(key) || land.has(key)) continue;
      sea.add(key);
      edge.push({ row, col });
    }
  for (let row = low.row; row <= high.row; row++)
    for (let col = low.col; col <= high.col; col++) {
      const key = keyOf(row, col);
      if (land.has(key) || sea.has(key)) continue;
      land.add(key);
      all.push({ row, col });
    }
  return {
    columns,
    ground: all.filter((c) => !taken.has(keyOf(c.row, c.col))),
    coast: all.filter((c) =>
      near(SQRT3 + 0.01)[odd(c.row) as 0 | 1].some(
        (o) => !land.has(keyOf(c.row + o.row, c.col + o.col)),
      ),
    ),
    all,
    low,
    high,
  };
}

type Room = { width: number; depth: number };

type Water = { far: number; spots: readonly Cell[] };

function water(islands: readonly Built[], stretch: number): Water {
  const total = islands.reduce((n, i) => n + i.all.length + 40, 0);
  const far = Math.sqrt(total * CELL_AREA) * 1.8 + 20;
  const spots: { row: number; col: number; cost: number }[] = [];
  const step = Math.max(1, Math.round(Math.sqrt(total) / 60));
  for (let row = -Math.ceil(far / ROW / 2) * 2; row * ROW <= far; row += 2 * step)
    for (let col = -Math.ceil((far * stretch) / SQRT3); col * SQRT3 <= far * stretch; col += step)
      spots.push({ row, col, cost: Math.hypot((col * SQRT3) / stretch, row * ROW) });
  spots.sort((a, b) => a.cost - b.cost);
  return { far, spots };
}

/** Gives every island a place on the water, the biggest first and near the middle, with a channel between them and room under each for its name. */
function anchored(
  islands: readonly Built[],
  names: readonly Room[],
  { far, spots }: Water,
): { row: number; col: number }[] {
  const taken = new Set<number>();
  const channel = near(CHANNEL);
  const out: { row: number; col: number }[] = islands.map(() => ({ row: 0, col: 0 }));
  const order = islands
    .map((_, i) => i)
    .sort((a, b) => islands[b]!.all.length - islands[a]!.all.length || a - b);
  let sx = 0;
  let sz = 0;
  let weight = 0;
  for (const i of order) {
    const island = islands[i] as Built;
    const room = names[i] as Room;
    const midCol = Math.round((island.low.col + island.high.col) / 2);
    const midRow = Math.round((island.low.row + island.high.row) / 4) * 2;
    const under: Cell[] = [];
    const half = room.width / 2;
    const middle = xOf({ row: 0, col: midCol });
    for (let z = zOf(island.high) + ROW; z <= zOf(island.high) + room.depth; z += ROW)
      for (let x = -half; x <= half; x += SQRT3) under.push(cellAt(middle + x, z));
    const probe = [...island.coast, ...under];
    let blocking = 0;
    const fits = (row: number, col: number) => {
      for (let k = 0; k < probe.length; k++) {
        const at = (blocking + k) % probe.length;
        const c = probe[at] as Cell;
        if (taken.has(keyOf(c.row + row, c.col + col))) {
          blocking = at;
          return false;
        }
      }
      return true;
    };
    const cx = weight ? sx / weight : 0;
    const cz = weight ? sz / weight : 0;
    const row0 = 2 * Math.round(cz / ROW / 2);
    const col0 = Math.round(cx / SQRT3);
    const spot = spots.find((s) => fits(s.row + row0 - midRow, s.col + col0 - midCol)) ?? {
      row: Math.ceil(far / ROW) * 2,
      col: 0,
    };
    const at = { row: spot.row + row0 - midRow, col: spot.col + col0 - midCol };
    out[i] = at;
    for (const c of island.coast)
      for (const o of channel[odd(c.row) as 0 | 1])
        taken.add(keyOf(c.row + at.row + o.row, c.col + at.col + o.col));
    for (const c of island.all) taken.add(keyOf(c.row + at.row, c.col + at.col));
    for (const c of under) taken.add(keyOf(c.row + at.row, c.col + at.col));
    const w = island.all.length;
    sx += w * SQRT3 * (at.col + midCol);
    sz += w * ROW * (at.row + midRow);
    weight += w;
  }
  return out;
}

function around(points: readonly (readonly [number, number])[]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p.map(([x, z]) => [x, z]);
  const half = (list: readonly (readonly [number, number])[]) => {
    const h: [number, number][] = [];
    for (const [x, z] of list) {
      for (;;) {
        const a = h[h.length - 2];
        const b = h[h.length - 1];
        if (!a || !b || (b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0]) > 0) break;
        h.pop();
      }
      h.push([x, z]);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}

/**
 * Where every column of an archipelago stands, in ground units of one hexagon's circumradius, around the middle of
 * the water. An island is a heap of round hills, one a part, with a beach that closes its coast; `view` is the room
 * it is drawn in, in pixels, so the whole of it has that room's shape and every name fits under its island.
 */
export function shapeOf(
  wanted: readonly IslandWanted[],
  view: { width: number; height: number },
): Shape {
  const islands = wanted.map(built);
  const aspect = (view.width / Math.max(1, view.height)) * SQUASH;
  const stretch = Math.max(0.4, Math.min(2.4, aspect));
  const extent = (at: readonly Cell[]) => {
    const b = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
    islands.forEach((island, i) => {
      const o = at[i] as Cell;
      for (const c of island.coast) {
        const x = xOf(c) + o.col * SQRT3;
        const z = zOf(c) + o.row * ROW;
        b.minX = Math.min(b.minX, x);
        b.maxX = Math.max(b.maxX, x);
        b.minZ = Math.min(b.minZ, z);
        b.maxZ = Math.max(b.maxZ, z);
      }
    });
    return b;
  };
  const none = islands.map(() => ({ width: 0, depth: 0 }));
  const sea = water(islands, stretch);
  let at = anchored(islands, none, sea);
  for (let pass = 0; pass < 2 && wanted.some((w) => w.name); pass++) {
    const b = extent(at);
    const pixels = Math.min(
      view.width / Math.max(8, b.maxX - b.minX),
      view.height / (Math.max(8, b.maxZ - b.minZ) * SQUASH),
    );
    at = anchored(
      islands,
      wanted.map((w) => ({
        width: (w.name ?? 0) / pixels,
        depth: w.name ? Math.max(NAME_LEAST, NAME_HEIGHT / (pixels * SQUASH)) : 0,
      })),
      sea,
    );
  }
  const b = extent(at);
  if (!islands.length) return { islands: [], bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 } };
  const home = cellAt((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2);
  const dx = home.col * SQRT3;
  const dz = 2 * Math.round(home.row / 2) * ROW;
  return {
    bounds: { minX: b.minX - dx, maxX: b.maxX - dx, minZ: b.minZ - dz, maxZ: b.maxZ - dz },
    islands: islands.map((island, i) => {
      const o = at[i] as Cell;
      const ox = o.col * SQRT3 - dx;
      const oz = o.row * ROW - dz;
      const x = Float32Array.from(island.columns, (c) => xOf(c.cell) + ox);
      const z = Float32Array.from(island.columns, (c) => zOf(c.cell) + oz);
      const hull = around(island.coast.map((c) => [xOf(c) + ox, zOf(c) + oz] as const));
      const n = Math.max(1, island.all.length);
      return {
        x,
        z,
        part: Int32Array.from(island.columns, (c) => c.part),
        ground: {
          x: Float32Array.from(island.ground, (c) => xOf(c) + ox),
          z: Float32Array.from(island.ground, (c) => zOf(c) + oz),
        },
        hull,
        middle: [
          island.all.reduce((s, c) => s + xOf(c), 0) / n + ox,
          island.all.reduce((s, c) => s + zOf(c), 0) / n + oz,
        ],
        south: zOf(island.high) + oz,
      };
    }),
  };
}
