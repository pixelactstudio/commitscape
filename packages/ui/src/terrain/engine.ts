import {
  COMMIT_FLAG,
  DAY_SECONDS,
  FILE_INFO,
  folderPath,
  lifetimes,
  WEEK_SECONDS,
  YEAR_SECONDS,
  type Atlas,
} from "@commitscape/data/universe";
import { layoutLand, type Land } from "../drawings/land";

export const FILE_STATE = { none: 0, there: 1, gone: 2 } as const;

export const HOLDER = { nobody: 0, active: 1, quiet: 2, left: 3 } as const;

const NOBODY = -1;
const ISLAND_SHARE = 0.55;
const ISLAND_SPLITS = 3;
const COLUMNS_AT_MOST = 40_000;
const ACTIVE = 180 * DAY_SECONDS;
const COUPLED_AT_MOST = 40;

export type Island = {
  name: string;
  path: string;
  from: number;
  to: number;
  regions: number[];
};

export type Region = {
  island: number;
  name: string;
  path: string;
  from: number;
  to: number;
};

/** The land of a repository: where every column stands and which island and region it belongs to. Columns are numbered so that an island, and a region on it, is one run of them. */
export type Ground = {
  land: Land;
  column: Int32Array;
  count: number;
  files: number;
  per: number;
  scale: number;
  x: Float32Array;
  z: Float32Array;
  region: Int32Array;
  islands: Island[];
  regions: Region[];
  languages: string[];
  language: Uint8Array;
  people: { id: Int32Array; names: string[]; logins: (string | null)[] };
  origin: number;
  newest: number;
  weeks: Uint32Array;
};

export type View = { from: number; to: number };

/** What every column has at the end of a Window: whether it stands, its lines, its commits in the Window, who holds it and when it last changed. */
export type Scene = View & {
  state: Uint8Array;
  lines: Float32Array;
  commits: Uint32Array;
  holder: Int32Array;
  presence: Uint8Array;
  touched: Float64Array;
  born: Float64Array;
  gone: number;
};

export type Stretch = {
  files: number;
  commits: number;
  fixes: number;
  repo: { commits: number; fixes: number };
  lines: number;
  holders: { person: number; files: number; presence: number }[];
  busiest: { rank: number; commits: number } | null;
  periods: Periods;
  counts: number[];
};

/** Where the bars of a Window begin: a week each up to 400 days, else a month each. */
export type Periods = { step: "week" | "month"; starts: number[] };

export type Moment = { time: number; person: number };

/** What the Atlas knows of the file a column shows in a Window: its commits by period and yours among them, who made them, when it began, and the files that changed with it. */
export type FileFacts = {
  rank: number;
  path: string;
  alive: boolean;
  lines: number;
  longer: number;
  files: number;
  commits: number;
  fixes: number;
  repo: { commits: number; fixes: number };
  periods: Periods;
  counts: number[];
  yours: number[] | null;
  mine: number;
  owners: { person: number; commits: number }[];
  others: { people: number; commits: number };
  holder: number;
  presence: number;
  first: Moment | null;
  last: Moment | null;
  coupled: { rank: number; path: string; together: number; share: number }[];
};

/** What a person who has gone leaves in a run of columns: their last commit there, the commits since, who made them, and their longest files. */
export type Left = {
  person: number;
  last: Moment | null;
  commits: number;
  periods: Periods;
  counts: number[];
  yours: number[] | null;
  mine: number;
  next: { person: number; commits: number }[];
  others: { people: number; commits: number };
  longest: { rank: number; path: string; lines: number }[];
};

export type Found = { kind: "file" | "folder"; path: string; rank: number; score: number };

const upper = (a: Float64Array, t: number): number => {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >>> 1;
    if ((a[m] as number) <= t) lo = m + 1;
    else hi = m;
  }
  return lo;
};

/** The folders that are islands: the top folders, or, while one of them holds most of the files, the folders inside it. */
export function islandFolders(a: Atlas): Set<number> {
  const n = a.folders.parent.length;
  const size = new Int32Array(n);
  for (const folder of a.files.folder)
    for (let d = folder; d >= 0; d = a.folders.parent[d] as number)
      size[d] = (size[d] as number) + 1;
  const inside = Array.from({ length: n }, () => [] as number[]);
  for (let d = 1; d < n; d++)
    if ((size[d] as number) > 0) inside[a.folders.parent[d] as number]?.push(d);
  const split = (folder: number, times: number): number[] => {
    const kids = inside[folder] ?? [];
    const biggest = kids.reduce(
      (b, d) => (b < 0 || (size[d] as number) > (size[b] as number) ? d : b),
      -1,
    );
    const heavy =
      times < ISLAND_SPLITS &&
      biggest >= 0 &&
      (size[biggest] as number) >= a.files.folder.length * ISLAND_SHARE &&
      (inside[biggest]?.length ?? 0) >= 2;
    return [folder, ...kids.flatMap((d) => (heavy && d === biggest ? split(d, times + 1) : [d]))];
  };
  return new Set(split(0, 0));
}

/** Answers what the Terrain asks of a repository's history: where every file stands, what each had at any time, and what lies in a folder. */
export class TerrainEngine {
  readonly ground: Ground;
  names: string[] | null = null;
  private readonly atlas: Atlas;
  private readonly born: Float64Array;
  private readonly died: Float64Array;
  private readonly rankOf: Int32Array;
  private readonly start: Uint32Array;
  private readonly filesOf: Int32Array;
  private readonly touchStart: Uint32Array;
  private readonly touchTime: Float64Array;
  private readonly touchCommit: Int32Array;
  private readonly walk: { to: number; counts: Map<number, number>; seen: Float64Array };
  private folders: string[] | null = null;

  constructor(atlas: Atlas, aspect: number) {
    this.atlas = atlas;
    const n = atlas.files.folder.length;
    const { born, died } = lifetimes(atlas);
    this.born = born;
    this.died = died;
    const roots = islandFolders(atlas);
    const parent = atlas.folders.parent;
    const islandOf = new Int32Array(parent.length);
    const partOf = new Int32Array(parent.length).fill(-1);
    for (let d = 0; d < parent.length; d++) {
      if (roots.has(d)) {
        islandOf[d] = d;
        continue;
      }
      const above = parent[d] as number;
      islandOf[d] = islandOf[above] as number;
      partOf[d] = above === islandOf[d] ? d : (partOf[above] as number);
    }
    const key = (d: number) => String(d);
    const land = layoutLand(
      Array.from({ length: n }, (_, i) => {
        const folder = atlas.files.folder[i] as number;
        const part = partOf[folder] as number;
        const alive = ((atlas.files.info[i] as number) & FILE_INFO.alive) !== 0;
        return {
          id: key(i),
          folder: key(islandOf[folder] as number),
          region: part < 0 ? "" : key(part),
          lines: Math.max(0, atlas.files.lines[i] as number),
          born: born[i] as number,
          deleted: !alive,
        };
      }),
      { aspect, columns: COLUMNS_AT_MOST },
    );
    const order = land.columns
      .map((_, i) => i)
      .sort((a, b) => {
        const x = land.columns[a]!;
        const y = land.columns[b]!;
        return x.island - y.island || x.region - y.region || (x.files[0] ?? 0) - (y.files[0] ?? 0);
      });
    const count = order.length;
    const column = Int32Array.from(order);
    const x = new Float32Array(count);
    const z = new Float32Array(count);
    const region = new Int32Array(count);
    this.rankOf = new Int32Array(n);
    this.start = new Uint32Array(count + 1);
    this.filesOf = new Int32Array(n);
    let at = 0;
    order.forEach((c, rank) => {
      const column = land.columns[c]!;
      x[rank] = column.x;
      z[rank] = column.z;
      region[rank] = column.region;
      this.start[rank] = at;
      for (const file of column.files) {
        this.filesOf[at++] = file;
        this.rankOf[file] = rank;
      }
    });
    this.start[count] = at;
    const runs = land.regions.map(() => [count, 0] as [number, number]);
    region.forEach((g, i) => {
      const run = runs[g] as [number, number];
      run[0] = Math.min(run[0], i);
      run[1] = Math.max(run[1], i + 1);
    });
    const regions = land.regions.map((g, i): Region => {
      const inside = g.name === "" ? -1 : Number(g.name);
      const [from, to] = runs[i] as [number, number];
      return {
        island: g.island,
        name: inside < 0 ? "" : (atlas.folders.names[inside] ?? ""),
        path: inside < 0 ? "" : folderPath(atlas, inside),
        from,
        to,
      };
    });
    const islands = land.islands.map((q, i): Island => {
      const folder = Number(q.name);
      const mine = regions.flatMap((g, k) => (g.island === i ? [k] : []));
      return {
        name: folder === 0 ? "" : (atlas.folders.names[folder] ?? ""),
        path: folderPath(atlas, folder),
        from: Math.min(...mine.map((k) => regions[k]!.from)),
        to: Math.max(...mine.map((k) => regions[k]!.to)),
        regions: mine,
      };
    });

    const tally = new Map<number, number>();
    for (let i = 0; i < n; i++)
      if ((atlas.files.info[i] as number) & FILE_INFO.alive) {
        const l = atlas.files.language[i] as number;
        if (l > 0) tally.set(l, (tally.get(l) ?? 0) + 1);
      }
    const top = [...tally]
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, 4)
      .map(([l]) => l);
    const language = new Uint8Array(count);
    for (let r = 0; r < count; r++) {
      const l = atlas.files.language[this.filesOf[this.start[r] as number] as number] as number;
      const k = top.indexOf(l);
      language[r] = k < 0 ? top.length : k;
    }

    const c = atlas.commits.time.length;
    const total = atlas.changes.file.length;
    const touchStart = new Uint32Array(n + 1);
    for (let j = 0; j < total; j++) touchStart[(atlas.changes.file[j] as number) + 1]!++;
    for (let i = 0; i < n; i++) touchStart[i + 1]! += touchStart[i] as number;
    const fill = touchStart.slice(0, n);
    this.touchStart = touchStart;
    this.touchTime = new Float64Array(total);
    this.touchCommit = new Int32Array(total);
    const weeks = new Uint32Array(
      Math.max(1, Math.floor((atlas.newest - atlas.origin) / WEEK_SECONDS) + 1),
    );
    for (let i = 0; i < c; i++) {
      const t = atlas.commits.time[i] as number;
      weeks[Math.min(weeks.length - 1, Math.floor((t - atlas.origin) / WEEK_SECONDS))]!++;
      const end = atlas.commits.start[i + 1] as number;
      for (let j = atlas.commits.start[i] as number; j < end; j++) {
        const f = atlas.changes.file[j] as number;
        const to = fill[f]!++;
        this.touchTime[to] = t;
        this.touchCommit[to] = i;
      }
    }
    this.walk = {
      to: 0,
      counts: new Map(),
      seen: new Float64Array(atlas.people.id.length).fill(-Infinity),
    };
    this.ground = {
      land,
      column,
      count,
      files: n,
      per: land.per,
      scale: land.scale,
      x,
      z,
      region,
      islands,
      regions,
      languages: top.map((l) => atlas.languages[l - 1] ?? ""),
      language,
      people: {
        id: atlas.people.id.slice(),
        names: atlas.people.names,
        logins: atlas.people.logins,
      },
      origin: atlas.origin,
      newest: atlas.newest,
      weeks,
    };
  }

  private counts(commit: number): boolean {
    return ((this.atlas.commits.flags[commit] as number) & COMMIT_FLAG.bulk) === 0;
  }

  private fix(commit: number): boolean {
    return ((this.atlas.commits.flags[commit] as number) & COMMIT_FLAG.fix) !== 0;
  }

  /** Which commits, one after another, a stretch of time holds: after `from` and up to `to`. */
  private within(v: View): [number, number] {
    return [upper(this.atlas.commits.time, v.from), upper(this.atlas.commits.time, v.to)];
  }

  private holdersAt(to: number, holder: Int32Array, presence: Uint8Array): void {
    const a = this.atlas;
    const files = a.files;
    const now = to >= a.newest;
    if (now && files.ownerState.some((s) => s > 0)) {
      this.eachFirst(to, (rank, file) => {
        holder[rank] = files.owner[file] as number;
        presence[rank] = files.ownerState[file] as number;
      });
      return;
    }
    const w = this.walk;
    const end = upper(a.commits.time, to);
    if (end < w.to) {
      w.to = 0;
      w.counts.clear();
      w.seen.fill(-Infinity);
    }
    const people = a.people.id.length;
    for (; w.to < end; w.to++) {
      const p = a.commits.person[w.to] as number;
      if (p < 0 || a.people.bot[p] === 1) continue;
      w.seen[p] = a.commits.time[w.to] as number;
      if (!this.counts(w.to)) continue;
      const last = a.commits.start[w.to + 1] as number;
      for (let j = a.commits.start[w.to] as number; j < last; j++) {
        const at = (a.changes.file[j] as number) * people + p;
        w.counts.set(at, (w.counts.get(at) ?? 0) + 1);
      }
    }
    const best = new Int32Array(files.folder.length);
    const who = new Int32Array(files.folder.length).fill(NOBODY);
    for (const [at, k] of w.counts) {
      const f = Math.floor(at / people);
      const p = at - f * people;
      if (k > (best[f] as number) || (k === best[f] && p < (who[f] as number))) {
        best[f] = k;
        who[f] = p;
      }
    }
    this.eachFirst(to, (rank, file) => {
      const p = who[file] as number;
      holder[rank] = p;
      const since = p < 0 ? 0 : to - (w.seen[p] as number);
      presence[rank] =
        p < 0
          ? HOLDER.nobody
          : since <= ACTIVE
            ? HOLDER.active
            : since <= YEAR_SECONDS
              ? HOLDER.quiet
              : HOLDER.left;
    });
  }

  private eachFirst(to: number, tell: (rank: number, file: number) => void): void {
    for (let r = 0; r < this.ground.count; r++) {
      let pick = -1;
      let most = -1;
      for (let k = this.start[r] as number; k < (this.start[r + 1] as number); k++) {
        const f = this.filesOf[k] as number;
        if ((this.born[f] as number) > to || (this.died[f] as number) <= to) continue;
        const lines = this.atlas.files.lines[f] as number;
        if (pick < 0 || lines > most) {
          most = lines;
          pick = f;
        }
      }
      if (pick >= 0) tell(r, pick);
    }
  }

  /** What every column has at the end of a Window. A file that is gone by now has no lines we know of, so while it stood it counts none. */
  scene(v: View, holders: boolean): Scene {
    const a = this.atlas;
    const n = this.ground.count;
    const [lo, hi] = this.within(v);
    const commits = new Uint32Array(n);
    const seen = new Int32Array(n).fill(-1);
    for (let i = lo; i < hi; i++) {
      if (!this.counts(i)) continue;
      const end = a.commits.start[i + 1] as number;
      for (let j = a.commits.start[i] as number; j < end; j++) {
        const rank = this.rankOf[a.changes.file[j] as number] as number;
        if (seen[rank] === i) continue;
        seen[rank] = i;
        commits[rank]!++;
      }
    }
    const state = new Uint8Array(n);
    const lines = new Float32Array(n);
    const touched = new Float64Array(n);
    const born = new Float64Array(n).fill(Infinity);
    let gone = 0;
    for (let r = 0; r < n; r++) {
      let alive = 0;
      let sum = 0;
      for (let k = this.start[r] as number; k < (this.start[r + 1] as number); k++) {
        const f = this.filesOf[k] as number;
        if ((this.born[f] as number) > v.to) continue;
        born[r] = Math.min(born[r] as number, this.born[f] as number);
        if ((this.died[f] as number) <= v.to) {
          gone++;
          if (state[r] === FILE_STATE.none) state[r] = FILE_STATE.gone;
          continue;
        }
        state[r] = FILE_STATE.there;
        alive++;
        sum += Math.max(0, a.files.lines[f] as number);
        const from = this.touchStart[f] as number;
        const to = this.touchStart[f + 1] as number;
        const at = upper(this.touchTime.subarray(from, to), v.to);
        if (at > 0) touched[r] = Math.max(touched[r] as number, this.touchTime[from + at - 1]!);
      }
      if (alive) lines[r] = sum / alive;
    }
    const holder = new Int32Array(n).fill(NOBODY);
    const presence = new Uint8Array(n);
    if (holders) this.holdersAt(v.to, holder, presence);
    return { ...v, state, lines, commits, holder, presence, touched, born, gone };
  }

  /** The bars a Window is drawn in. */
  periodsOf(v: View): Periods {
    const from = Math.max(v.from, this.atlas.origin - 1);
    const to = Math.min(v.to, this.atlas.newest);
    const step = to - from <= 400 * DAY_SECONDS ? "week" : "month";
    const starts: number[] = [];
    if (step === "week") {
      const day = Math.floor(from / DAY_SECONDS);
      const monday = (day - ((day + 3) % 7)) * DAY_SECONDS;
      for (let t = monday; t <= to; t += WEEK_SECONDS) starts.push(t);
    } else {
      const d = new Date(Math.max(0, from) * 1000);
      for (let y = d.getUTCFullYear(), m = d.getUTCMonth(); ; m++) {
        const t = Date.UTC(y, m, 1) / 1000;
        if (t > to) break;
        starts.push(t);
      }
    }
    return { step, starts: starts.length ? starts : [from] };
  }

  private bar(periods: Periods, t: number): number {
    const s = periods.starts;
    let lo = 0;
    let hi = s.length;
    while (lo < hi) {
      const m = (lo + hi) >>> 1;
      if ((s[m] as number) <= t) lo = m + 1;
      else hi = m;
    }
    return Math.max(0, lo - 1);
  }

  /** The files, lines, holders and different commits of a run of columns in a Window, with the fixes among those commits and among the repository's. */
  stretch(from: number, to: number, v: View): Stretch {
    const a = this.atlas;
    const [lo, hi] = this.within(v);
    const periods = this.periodsOf(v);
    const counts = periods.starts.map(() => 0);
    const byRank = new Map<number, number>();
    let commits = 0;
    let fixes = 0;
    const repo = { commits: 0, fixes: 0 };
    for (let i = lo; i < hi; i++) {
      if (!this.counts(i)) continue;
      const fix = this.fix(i);
      repo.commits++;
      if (fix) repo.fixes++;
      const end = a.commits.start[i + 1] as number;
      let hit = false;
      for (let j = a.commits.start[i] as number; j < end; j++) {
        const rank = this.rankOf[a.changes.file[j] as number] as number;
        if (rank < from || rank >= to) continue;
        byRank.set(rank, (byRank.get(rank) ?? 0) + 1);
        hit = true;
      }
      if (!hit) continue;
      commits++;
      if (fix) fixes++;
      counts[this.bar(periods, a.commits.time[i] as number)]!++;
    }
    let busiest: Stretch["busiest"] = null;
    for (const [rank, n] of byRank)
      if (!busiest || n > busiest.commits || (n === busiest.commits && rank < busiest.rank))
        busiest = { rank, commits: n };
    let files = 0;
    let lines = 0;
    const held = new Map<number, { files: number; presence: number }>();
    for (let k = this.start[from] as number; k < (this.start[to] as number); k++) {
      const f = this.filesOf[k] as number;
      if ((this.born[f] as number) > v.to || (this.died[f] as number) <= v.to) continue;
      files++;
      lines += Math.max(0, a.files.lines[f] as number);
      const p = a.files.owner[f] as number;
      if (p < 0) continue;
      const h = held.get(p) ?? { files: 0, presence: a.files.ownerState[f] as number };
      h.files++;
      held.set(p, h);
    }
    return {
      files,
      commits,
      fixes,
      repo,
      lines,
      holders: [...held]
        .map(([person, h]) => ({ person, ...h }))
        .sort((p, q) => q.files - p.files || p.person - q.person),
      busiest,
      periods,
      counts,
    };
  }

  private shownFile(rank: number, to: number): number {
    let pick = -1;
    this.eachIn(rank, (f) => {
      const there = (this.born[f] as number) <= to && (this.died[f] as number) > to;
      const best = pick >= 0 && (this.died[pick] as number) > to;
      const longer =
        pick >= 0 &&
        (this.atlas.files.lines[f] as number) > (this.atlas.files.lines[pick] as number);
      if (pick < 0 || (there && (!best || longer))) pick = f;
    });
    return pick;
  }

  /** What the Atlas knows of the file a column shows in a Window. `you` is the person who reads, or -1. */
  file(rank: number, v: View, you: number): FileFacts | null {
    const a = this.atlas;
    const f = this.shownFile(rank, v.to);
    if (f < 0) return null;
    const periods = this.periodsOf(v);
    const counts = periods.starts.map(() => 0);
    const yours = you >= 0 ? periods.starts.map(() => 0) : null;
    const by = new Map<number, number>();
    const together = new Map<number, number>();
    let commits = 0;
    let fixes = 0;
    let first: Moment | null = null;
    let last: Moment | null = null;
    const end = this.touchStart[f + 1] as number;
    for (let k = this.touchStart[f] as number; k < end; k++) {
      const c = this.touchCommit[k] as number;
      const time = this.touchTime[k] as number;
      const person = a.commits.person[c] as number;
      first ??= { time, person };
      if (time <= v.to) last = { time, person };
      if (time <= v.from || time > v.to || !this.counts(c)) continue;
      commits++;
      if (this.fix(c)) fixes++;
      const i = this.bar(periods, time);
      counts[i]!++;
      if (yours && person === you) yours[i]!++;
      if (person >= 0 && a.people.bot[person] !== 1) by.set(person, (by.get(person) ?? 0) + 1);
      const lo = a.commits.start[c] as number;
      const hi = a.commits.start[c + 1] as number;
      if (hi - lo > COUPLED_AT_MOST) continue;
      for (let j = lo; j < hi; j++) {
        const g = a.changes.file[j] as number;
        if (g === f) continue;
        together.set(g, (together.get(g) ?? 0) + 1);
      }
    }
    const owners = [...by]
      .map(([person, n]) => ({ person, commits: n }))
      .sort((p, q) => q.commits - p.commits || p.person - q.person);
    const shown = owners.slice(0, 3);
    const rest = owners.slice(3);
    const lines = Math.max(0, a.files.lines[f] as number);
    let longer = 0;
    let files = 0;
    for (let g = 0; g < a.files.folder.length; g++) {
      if ((this.born[g] as number) > v.to || (this.died[g] as number) <= v.to) continue;
      files++;
      if ((a.files.lines[g] as number) > lines) longer++;
    }
    const coupled = [...together]
      .filter(([g, n]) => n >= 2 && (this.died[g] as number) > v.to)
      .sort((p, q) => q[1] - p[1] || p[0] - q[0])
      .slice(0, 4)
      .map(([g, n]) => ({
        rank: this.rankOf[g] as number,
        path: this.pathOfFile(g),
        together: n,
        share: commits ? n / commits : 0,
      }));
    const repo = { commits: 0, fixes: 0 };
    const [lo, hi] = this.within(v);
    for (let c = lo; c < hi; c++) {
      if (!this.counts(c)) continue;
      repo.commits++;
      if (this.fix(c)) repo.fixes++;
    }
    return {
      rank,
      path: this.pathOfFile(f),
      alive: (this.died[f] as number) > v.to,
      lines,
      longer,
      files,
      commits,
      fixes,
      repo,
      periods,
      counts,
      yours,
      mine: you >= 0 ? (by.get(you) ?? 0) : 0,
      owners: shown,
      others: { people: rest.length, commits: rest.reduce((t, o) => t + o.commits, 0) },
      holder: a.files.owner[f] as number,
      presence: a.files.ownerState[f] as number,
      first,
      last,
      coupled,
    };
  }

  private touches(commit: number, from: number, to: number): boolean {
    const a = this.atlas;
    const end = a.commits.start[commit + 1] as number;
    for (let j = a.commits.start[commit] as number; j < end; j++) {
      const rank = this.rankOf[a.changes.file[j] as number] as number;
      if (rank >= from && rank < to) return true;
    }
    return false;
  }

  /** What `person` leaves in a run of columns at the end of a Window: their last commit there, who changed it since and their longest files. `you` is the person who reads, or -1. */
  left(from: number, to: number, person: number, v: View, you: number): Left {
    const a = this.atlas;
    const [lo, hi] = this.within({ from: a.origin - 1, to: v.to });
    let last: Moment | null = null;
    for (let i = hi - 1; i >= lo && !last; i--)
      if (a.commits.person[i] === person && this.touches(i, from, to))
        last = { time: a.commits.time[i] as number, person };
    const since = { from: last ? last.time : v.from, to: v.to };
    const periods = this.periodsOf(since);
    const counts = periods.starts.map(() => 0);
    const yours = you >= 0 ? periods.starts.map(() => 0) : null;
    const by = new Map<number, number>();
    let commits = 0;
    const [s0, s1] = this.within(since);
    for (let i = s0; i < s1; i++) {
      if (!this.counts(i) || !this.touches(i, from, to)) continue;
      commits++;
      const p = a.commits.person[i] as number;
      const k = this.bar(periods, a.commits.time[i] as number);
      counts[k]!++;
      if (yours && p === you) yours[k]!++;
      if (p >= 0 && p !== person && a.people.bot[p] !== 1) by.set(p, (by.get(p) ?? 0) + 1);
    }
    const knowers = [...by]
      .map(([p, n]) => ({ person: p, commits: n }))
      .sort((p, q) => q.commits - p.commits || p.person - q.person);
    const rest = knowers.slice(3);
    const theirs: number[] = [];
    for (let k = this.start[from] as number; k < (this.start[to] as number); k++) {
      const f = this.filesOf[k] as number;
      if ((this.born[f] as number) > v.to || (this.died[f] as number) <= v.to) continue;
      if (a.files.owner[f] === person) theirs.push(f);
    }
    theirs.sort((f, g) => (a.files.lines[g] as number) - (a.files.lines[f] as number) || f - g);
    return {
      person,
      last,
      commits,
      periods,
      counts,
      yours,
      mine: you >= 0 ? (by.get(you) ?? 0) : 0,
      next: knowers.slice(0, 3),
      others: { people: rest.length, commits: rest.reduce((t, o) => t + o.commits, 0) },
      longest: theirs.slice(0, 4).map((f) => ({
        rank: this.rankOf[f] as number,
        path: this.pathOfFile(f),
        lines: Math.max(0, a.files.lines[f] as number),
      })),
    };
  }

  /** The two regions whose files changed in the most commits of a Window, with how many each took. */
  busiest(v: View): { region: number; commits: number }[] {
    const a = this.atlas;
    const [lo, hi] = this.within(v);
    const by = new Uint32Array(this.ground.regions.length);
    const seen = new Int32Array(by.length).fill(-1);
    for (let i = lo; i < hi; i++) {
      if (!this.counts(i)) continue;
      const end = a.commits.start[i + 1] as number;
      for (let j = a.commits.start[i] as number; j < end; j++) {
        const g = this.ground.region[this.rankOf[a.changes.file[j] as number]!] as number;
        if (seen[g] === i) continue;
        seen[g] = i;
        by[g]!++;
      }
    }
    return Array.from(by, (commits, region) => ({ region, commits }))
      .filter((q) => q.commits > 0)
      .sort((p, q) => q.commits - p.commits || p.region - q.region)
      .slice(0, 2);
  }

  private folderOf(folder: number): string {
    this.folders ??= Array.from({ length: this.atlas.folders.parent.length }, (_, i) =>
      folderPath(this.atlas, i),
    );
    return this.folders[folder] ?? "";
  }

  private pathOfFile(file: number): string {
    const dir = this.folderOf(this.atlas.files.folder[file] as number);
    const name = this.names?.[file] ?? "";
    return dir ? `${dir}/${name}` : name;
  }

  /** The path of the file a column shows at a time: the longest of those that stand there, or the last one that did. */
  path(rank: number, to: number): string {
    const f = this.shownFile(rank, to);
    return f < 0 ? "" : this.pathOfFile(f);
  }

  private eachIn(rank: number, tell: (file: number) => void): void {
    for (let k = this.start[rank] as number; k < (this.start[rank + 1] as number); k++)
      tell(this.filesOf[k] as number);
  }

  /** The column a path stands at, or -1. A folder's is the first of its files. */
  rankOfPath(path: string): number {
    const clean = path.replace(/^\/+|\/+$/g, "");
    for (let f = 0; f < this.ground.files; f++)
      if (this.names?.[f] !== undefined && clean.endsWith(this.names[f] as string))
        if (this.pathOfFile(f) === clean) return this.rankOf[f] as number;
    return -1;
  }

  /** Files and folders whose path holds the words, the best first: a name that begins with them before one that holds them, files that are there before files that are gone. */
  find(words: string, limit = 8): Found[] {
    const q = words.trim().toLowerCase().replace(/^\/+/, "");
    if (!q) return [];
    const out: Found[] = [];
    const add = (kind: Found["kind"], path: string, rank: number) => {
      const text = path.toLowerCase();
      const at = text.lastIndexOf(q);
      if (at < 0) return;
      const name = text.lastIndexOf("/") + 1;
      const score =
        (at === name ? 40 : at > name ? 20 : 0) +
        (at + q.length === text.length ? 10 : 0) +
        (kind === "folder" ? 6 : 0) -
        text.length * 0.06;
      out.push({ kind, path, rank, score });
    };
    for (const g of [...this.ground.islands, ...this.ground.regions])
      if (g.path) add("folder", g.path, g.from);
    if (this.names)
      for (let f = 0; f < this.ground.files; f++) {
        if (((this.atlas.files.info[f] as number) & FILE_INFO.alive) === 0) continue;
        if (!(this.names[f] ?? "").toLowerCase().includes(q) && !q.includes("/")) continue;
        add("file", this.pathOfFile(f), this.rankOf[f] as number);
      }
    return out
      .sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1))
      .filter((f, i, all) => all.findIndex((g) => g.kind === f.kind && g.path === f.path) === i)
      .slice(0, limit);
  }
}
