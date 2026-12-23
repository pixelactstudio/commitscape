export type LandFile = {
  id: string;
  folder: string;
  region?: string;
  lines: number;
  born?: number;
  deleted?: boolean;
};

export type LandColumn = {
  row: number;
  col: number;
  x: number;
  z: number;
  tall: number;
  cut: boolean;
  lines: number;
  deleted: boolean;
  island: number;
  region: number;
  files: number[];
};

export type LandIsland = {
  name: string;
  x: number;
  z: number;
  radius: number;
  files: number;
  columns: number[];
};

export type LandRegion = {
  island: number;
  name: string;
  x: number;
  z: number;
  columns: number[];
};

export type Land = {
  per: number;
  scale: number;
  columns: LandColumn[];
  islands: LandIsland[];
  regions: LandRegion[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
};

export type LandOptions = {
  aspect?: number;
  gap?: number;
  turn?: number;
  tallest?: number;
  columns?: number;
};

export const HEX_DX = Math.sqrt(3);
export const HEX_DZ = 1.5;
export const SQUASH = 0.6;

const CELL_AREA = HEX_DX * HEX_DZ;
const MOST_COLUMNS_ONE_A_FILE = 5_000;
const COLUMNS_WHEN_GROUPED = 2_000;
const SHORTEST_SCALE = 40;
const SLAB = 5;
const SMALL_ISLAND = 6;
const CUT = 4;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const PATCH = 1.2;
const APART = 6;
const SPREAD = 2.5;

/** How many files one column stands for: one up to 5,000 files, then a fixed round number that keeps the land near 2,000 columns, or under `columns` when that is given. */
export function filesPerColumn(total: number, columns?: number): number {
  if (total <= (columns ?? MOST_COLUMNS_ONE_A_FILE)) return 1;
  const want = total / (columns ?? COLUMNS_WHEN_GROUPED);
  for (let ten = 1; ; ten *= 10) {
    for (const step of [1, 2, 5]) if (ten * step >= want) return ten * step;
  }
}

const seedOf = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
};

const noise = (seed: number, a: number, b: number): number => {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(a + 0x7f4a7c15, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13) ^ b, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 16), 0x165667b1);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

type Chunk = { born: number; id: string; region: string; files: number[] };

type Folder = { name: string; born: number; living: number; chunks: Chunk[] };

function foldersOf(files: readonly LandFile[], per: number): Folder[] {
  const order = files
    .map((_, i) => i)
    .sort((a, b) => {
      const x = files[a] as LandFile;
      const y = files[b] as LandFile;
      return (x.born ?? 0) - (y.born ?? 0) || byName(x.id, y.id);
    });
  const folders = new Map<string, Folder>();
  const open = new Map<string, Chunk>();
  for (const i of order) {
    const file = files[i] as LandFile;
    const region = file.region ?? "";
    let folder = folders.get(file.folder);
    if (!folder) {
      folder = { name: file.folder, born: file.born ?? 0, living: 0, chunks: [] };
      folders.set(file.folder, folder);
    }
    if (!file.deleted) folder.living++;
    const key = `${file.folder}\u0000${region}`;
    let chunk = open.get(key);
    if (!chunk || chunk.files.length >= per) {
      chunk = { born: file.born ?? 0, id: file.id, region, files: [] };
      open.set(key, chunk);
      folder.chunks.push(chunk);
    }
    chunk.files.push(i);
  }
  return [...folders.values()].sort((a, b) => a.born - b.born || byName(a.name, b.name));
}

const roomFor = (columns: number): number => {
  if (columns <= 1) return 1;
  return Math.ceil(1.2 ** Math.ceil(Math.log(columns) / Math.log(1.2) - 1e-9));
};

type Disc = { x: number; z: number; r: number };

function pack(radii: readonly number[], aspect: number, gap: number, turn: number): Disc[] {
  const widest = Math.max(...radii);
  const rounds = radii.length > 80 ? 300 : 1600;
  let area = radii.reduce((a, r) => a + Math.PI * r * r, 0) / 0.66;
  for (let attempt = 0; ; attempt++) {
    const w = Math.max(Math.sqrt(area * aspect * SQUASH), widest * 2.2);
    const h = Math.max(area / w, widest * 2.2);
    const discs = radii.map((r, i) => ({
      r,
      x: w / 2 + Math.cos(i * 2.4 + turn) * Math.sqrt(i) * w * 0.17,
      z: h * 0.52 + Math.sin(i * 2.4 + turn) * Math.sqrt(i) * h * 0.2,
    }));
    for (let t = 0; t < rounds; t++) {
      for (let i = 0; i < discs.length; i++) {
        const a = discs[i] as Disc;
        for (let j = i + 1; j < discs.length; j++) {
          const b = discs[j] as Disc;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const d = Math.hypot(dx, dz) || 1;
          const need = a.r + b.r;
          if (d >= need) continue;
          const push = ((need - d) / d) * 0.5;
          a.x -= dx * push;
          a.z -= dz * push;
          b.x += dx * push;
          b.z += dz * push;
        }
      }
      const pull = t < rounds * 0.6 ? 0.003 : 0;
      for (const a of discs) {
        a.x += (w / 2 - a.x) * pull;
        a.z += (h * 0.52 - a.z) * pull;
        const e = a.r - gap;
        a.x = Math.max(e * 1.05 + 1.5, Math.min(w - e * 1.05 - 1.5, a.x));
        a.z = Math.max(e + 1.5, Math.min(h - e - 1.5, a.z));
      }
    }
    const touching = discs.some((a, i) =>
      discs.some((b, j) => j > i && Math.hypot(b.x - a.x, b.z - a.z) < a.r + b.r - gap),
    );
    if (!touching || attempt === 10) return discs;
    area *= 1.1;
  }
}

type Cell = { row: number; col: number; x: number; z: number; rough: number };

const oddness = (row: number): number => ((row % 2) + 2) % 2;

const keyOf = (row: number, col: number): number => (row + 32768) * 65536 + (col + 32768);

function cellsAround(seed: number, columns: number): Cell[] {
  const reach = Math.sqrt((columns * CELL_AREA) / Math.PI) * 2.4 + 5;
  const phase = [0, 1, 2].map((i) => noise(seed, i, 7) * 6.3);
  const out: Cell[] = [];
  const rows = Math.ceil(reach / HEX_DZ);
  for (let row = -rows; row <= rows; row++) {
    const half = Math.ceil(reach / HEX_DX) + 1;
    for (let col = -half; col <= half; col++) {
      const x = (col + oddness(row) / 2) * HEX_DX;
      const z = row * HEX_DZ;
      const far = Math.hypot(x * 0.86, z);
      if (far > reach) continue;
      const t = Math.atan2(z, x);
      const wobble =
        1 +
        0.17 * Math.sin(2 * t + (phase[0] as number)) +
        0.12 * Math.sin(3 * t + (phase[1] as number)) +
        0.07 * Math.sin(5 * t + (phase[2] as number));
      out.push({ row, col, x, z, rough: far / wobble + noise(seed, row, col) * 1.3 });
    }
  }
  return out;
}

type Grown = { chunk: Chunk; row: number; col: number; region: number };

type Heap = { cost: number[]; cell: number[] };

function push(h: Heap, cost: number, cell: number): void {
  let i = h.cost.length;
  h.cost.push(cost);
  h.cell.push(cell);
  while (i > 0) {
    const up = (i - 1) >> 1;
    if ((h.cost[up] as number) <= cost) break;
    h.cost[i] = h.cost[up] as number;
    h.cell[i] = h.cell[up] as number;
    i = up;
  }
  h.cost[i] = cost;
  h.cell[i] = cell;
}

function pop(h: Heap): number {
  const top = h.cell[0] as number;
  const cost = h.cost.pop() as number;
  const cell = h.cell.pop() as number;
  const n = h.cost.length;
  if (n === 0) return top;
  let i = 0;
  for (;;) {
    const a = 2 * i + 1;
    let low = -1;
    let least = cost;
    if (a < n && (h.cost[a] as number) < least) [low, least] = [a, h.cost[a] as number];
    if (a + 1 < n && (h.cost[a + 1] as number) < least) low = a + 1;
    if (low < 0) break;
    h.cost[i] = h.cost[low] as number;
    h.cell[i] = h.cell[low] as number;
    i = low;
  }
  h.cost[i] = cost;
  h.cell[i] = cell;
  return top;
}

const SIDES: readonly (readonly (readonly [number, number])[])[] = [
  [
    [0, -1],
    [0, 1],
    [-1, -1],
    [-1, 0],
    [1, -1],
    [1, 0],
  ],
  [
    [0, -1],
    [0, 1],
    [-1, 0],
    [-1, 1],
    [1, 0],
    [1, 1],
  ],
];

function grow(
  folder: Folder,
  origin: { row: number; col: number },
  taken: Set<number>,
): { grown: Grown[]; regions: string[] } {
  const seed = seedOf(folder.name);
  const cells = cellsAround(seed, folder.chunks.length);
  const at = new Map<number, number>();
  cells.forEach((c, i) => at.set(keyOf(c.row, c.col), i));
  const sides = cells.map((c) => {
    const out: number[] = [];
    for (const [dr, dc] of SIDES[oddness(c.row)] as (readonly [number, number])[]) {
      const j = at.get(keyOf(c.row + dr, c.col + dc));
      if (j !== undefined) out.push(j);
    }
    return out;
  });
  const owner = new Int32Array(cells.length).fill(-1);
  const keyAt = (i: number) =>
    keyOf(origin.row + (cells[i] as Cell).row, origin.col + (cells[i] as Cell).col);
  const free = (i: number) => owner[i] === -1 && !taken.has(keyAt(i));
  const shoreline = new Set<number>();
  const regions: string[] = [];
  const index = new Map<string, number>();
  const heaps: Heap[] = [];
  const homes: Cell[] = [];
  const start = noise(seed, 11, 13) * Math.PI * 2;
  let leaning = 0;
  const grown: Grown[] = [];
  const cost = (region: number, c: Cell) => {
    const home = homes[region] as Cell;
    const mine = Math.hypot(c.x - home.x, c.z - home.z);
    let other = Infinity;
    homes.forEach((h, k) => {
      if (k !== region) other = Math.min(other, Math.hypot(c.x - h.x, c.z - h.z));
    });
    return c.rough + PATCH * mine + APART * Math.max(0, mine - other);
  };
  const best = (score: (c: Cell) => number): number => {
    let pick = -1;
    let low = Infinity;
    const look = (i: number) => {
      if (!free(i)) return;
      const value = score(cells[i] as Cell);
      if (value < low) [pick, low] = [i, value];
    };
    shoreline.forEach(look);
    if (pick < 0) for (let i = 0; i < cells.length; i++) look(i);
    return pick;
  };
  const take = (i: number, region: number, chunk: Chunk) => {
    const cell = cells[i] as Cell;
    owner[i] = region;
    taken.add(keyAt(i));
    shoreline.delete(i);
    grown.push({ chunk, row: origin.row + cell.row, col: origin.col + cell.col, region });
    for (const j of sides[i] as number[]) {
      if (!free(j)) continue;
      shoreline.add(j);
      push(heaps[region] as Heap, cost(region, cells[j] as Cell), j);
    }
  };
  for (const chunk of folder.chunks) {
    let region = index.get(chunk.region);
    if (region === undefined) {
      region = regions.length;
      index.set(chunk.region, region);
      regions.push(chunk.region);
      heaps.push({ cost: [], cell: [] });
      const angle = start + leaning * GOLDEN;
      const lean = chunk.region !== "" && grown.length > 0;
      if (chunk.region !== "") leaning++;
      const i = best((c) =>
        lean
          ? (1 + SPREAD * (1 - Math.cos(Math.atan2(c.z, c.x) - angle))) / (1 + Math.hypot(c.x, c.z))
          : c.rough,
      );
      homes.push(cells[Math.max(0, i)] as Cell);
      if (i >= 0) take(i, region, chunk);
      continue;
    }
    const heap = heaps[region] as Heap;
    let i = -1;
    while (i < 0 && heap.cost.length > 0) {
      const was = heap.cost[0] as number;
      const j = pop(heap);
      if (!free(j)) continue;
      const now = cost(region, cells[j] as Cell);
      if (now > was + 1e-9) push(heap, now, j);
      else i = j;
    }
    if (i < 0) i = best((c) => cost(region, c));
    if (i >= 0) take(i, region, chunk);
  }
  return { grown, regions };
}

const mean = (values: readonly number[]): number =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;

export type ShoreCell = { x: number; z: number; island: number };

const shores = new WeakMap<Land, ShoreCell[]>();

/** The empty cells that touch two or more cells of land, or any cell of a small island: the pale shore around every island. */
export function shoreOf(land: Land): ShoreCell[] {
  const known = shores.get(land);
  if (known) return known;
  const taken = new Set(land.columns.map((c) => keyOf(c.row, c.col)));
  const touch = new Map<number, { row: number; col: number; island: number; n: number }>();
  for (const c of land.columns) {
    for (const [dr, dc] of SIDES[oddness(c.row)] as (readonly [number, number])[]) {
      const row = c.row + dr;
      const col = c.col + dc;
      const key = keyOf(row, col);
      if (taken.has(key)) continue;
      const seen = touch.get(key);
      if (seen) seen.n++;
      else touch.set(key, { row, col, island: c.island, n: 1 });
    }
  }
  const out = [...touch.values()]
    .filter((t) => t.n >= 2 || (land.islands[t.island]?.columns.length ?? 0) <= SMALL_ISLAND)
    .sort((a, b) => a.row - b.row || a.col - b.col)
    .map((t) => ({
      x: (t.col + oddness(t.row) / 2) * HEX_DX,
      z: t.row * HEX_DZ,
      island: t.island,
    }));
  shores.set(land, out);
  return out;
}

/**
 * The lines of a full column, on one linear scale where taller is always more lines. The median
 * column stands a fifth of full at most, a low slab, and the longest reaches the top, unless it is
 * longer than four times the 95th percentile: such a column is cut at the top and marked.
 */
export function scaleOf(lines: readonly number[]): number {
  if (!lines.length) return SHORTEST_SCALE;
  const sorted = [...lines].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.floor(q * (sorted.length - 1))] as number;
  const slab = SLAB * at(0.5);
  const ceiling = Math.max(slab, CUT * at(0.95));
  return Math.max(SHORTEST_SCALE, slab, Math.min(sorted[sorted.length - 1] as number, ceiling));
}

/**
 * Where every file stands, in ground units of one hex circumradius. A folder is an island, a
 * subfolder is one compact patch of it, and a column is a file (or `per` files of one subfolder).
 * A subfolder starts on the island's shore, each in its own direction, and grows from its own
 * edge. Files take their place in the order they were born, so a new file joins its patch at the
 * edge and never moves an old one, and a deleted file keeps its place. Pure and safe in a worker.
 */
export function layoutLand(files: readonly LandFile[], options: LandOptions = {}): Land {
  const { aspect = 1.45, turn = 4.95 } = options;
  const per = filesPerColumn(files.length, options.columns);
  const gap = options.gap ?? (per > 1 ? 4.5 : 2.6);
  const folders = foldersOf(files, per);
  const radii = folders.map(
    (f) => Math.sqrt((roomFor(f.chunks.length) * CELL_AREA) / Math.PI) + gap,
  );
  const discs = folders.length ? pack(radii, aspect, gap, turn) : [];
  const taken = new Set<number>();
  const columns: LandColumn[] = [];
  const islands: LandIsland[] = [];
  const regions: LandRegion[] = [];
  folders.forEach((folder, island) => {
    const disc = discs[island] as Disc;
    const origin = {
      row: 2 * Math.round(disc.z / (2 * HEX_DZ)),
      col: Math.round(disc.x / HEX_DX),
    };
    const { grown, regions: names } = grow(folder, origin, taken);
    const firstRegion = regions.length;
    for (const name of names) regions.push({ island, name, x: 0, z: 0, columns: [] });
    for (const g of grown) {
      const living = g.chunk.files.filter((i) => !(files[i] as LandFile).deleted);
      const lines = mean(living.map((i) => (files[i] as LandFile).lines));
      columns.push({
        row: g.row,
        col: g.col,
        x: (g.col + oddness(g.row) / 2) * HEX_DX,
        z: g.row * HEX_DZ,
        tall: 0,
        cut: false,
        lines,
        deleted: living.length === 0,
        island,
        region: firstRegion + g.region,
        files: g.chunk.files,
      });
    }
    islands.push({
      name: folder.name,
      x: 0,
      z: 0,
      radius: 0,
      files: folder.living,
      columns: [],
    });
  });
  columns.sort((a, b) => a.row - b.row || a.x - b.x);
  const scale = options.tallest
    ? Math.max(1, options.tallest)
    : scaleOf(columns.filter((c) => !c.deleted).map((c) => c.lines));
  for (const c of columns) {
    if (c.deleted) continue;
    c.tall = Math.min(1, c.lines / scale);
    c.cut = c.lines > scale;
  }
  columns.forEach((c, i) => {
    (islands[c.island] as LandIsland).columns.push(i);
    (regions[c.region] as LandRegion).columns.push(i);
  });
  for (const group of [...islands, ...regions]) {
    group.x = mean(group.columns.map((i) => (columns[i] as LandColumn).x));
    group.z = mean(group.columns.map((i) => (columns[i] as LandColumn).z));
  }
  for (const island of islands) {
    island.radius = island.columns.reduce((a, i) => {
      const c = columns[i] as LandColumn;
      return Math.max(a, Math.hypot(c.x - island.x, c.z - island.z) + 1);
    }, 0);
  }
  const bounds = columns.reduce(
    (b, c) => ({
      minX: Math.min(b.minX, c.x - HEX_DX / 2),
      maxX: Math.max(b.maxX, c.x + HEX_DX / 2),
      minZ: Math.min(b.minZ, c.z - 1),
      maxZ: Math.max(b.maxZ, c.z + 1),
    }),
    { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity },
  );
  if (!columns.length) Object.assign(bounds, { minX: 0, maxX: 0, minZ: 0, maxZ: 0 });
  return { per, scale, columns, islands, regions, bounds };
}
