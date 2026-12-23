import {
  COMMIT_FLAG,
  DAY_SECONDS,
  FILE_INFO,
  folderPath,
  WEEK_SECONDS,
  YEAR_SECONDS,
  type Atlas,
} from "@commitscape/data/universe";
import { kindsOf } from "./kinds";
import { Levels, type Level, type LevelAsk } from "./levels";
import {
  AGES,
  bandsOf,
  RAMP,
  RAMPS,
  STYLE,
  YOUNG_AGES,
  YOUNG_DAYS,
  type Colouring,
  type Row,
} from "./rows";
import { scaleOf, type Scale } from "./tall";

export const HOLDER = { nobody: 0, active: 1, quiet: 2, left: 3 } as const;

const NOBODY = -1;
const ACTIVE = 180 * DAY_SECONDS;
const COUPLED_AT_MOST = 40;
const OWNERS_SHOWN = 7;
const LEVELS_KEPT = 6;
const ROLE_TEST = 2;

/** What is known of a repository before any land is drawn: its people, the weeks of its history and how many files stand in it now. */
export type Ground = {
  files: number;
  people: { id: Int32Array; names: string[]; logins: (string | null)[] };
  origin: number;
  newest: number;
  weeks: Uint32Array;
};

export type View = { from: number; to: number };

/** A land that was laid out, by the number it is asked about with: its columns, how its lines become height, and where its columns stood on the land before it. */
export type Laid = {
  id: number;
  level: Level;
  scale: Scale;
  moves: { from: Int32Array; offset: [number, number] } | null;
};

export type SceneAsk = {
  id: number;
  view: View;
  by: Colouring;
  you: number;
  bands: number[] | null;
};

/** What the columns of a land have in a Window: whether they stand, the lines, commits, main owner and last change of the files in them, and which row of the key they are in. */
export type Scene = View & {
  id: number;
  by: Colouring;
  there: Uint8Array;
  lines: Float32Array;
  commits: Uint32Array;
  holder: Int32Array;
  presence: Uint8Array;
  touched: Float64Array;
  row: Uint8Array;
  title: string;
  rows: Row[];
  bands: number[];
  islands: { files: number; commits: number; gone: number }[];
  files: number;
  total: number;
};

export type Stretch = {
  files: number;
  commits: number;
  fixes: number;
  repo: { commits: number; fixes: number };
  lines: number;
  holders: { person: number; files: number; presence: number }[];
  busiest: { path: string; commits: number } | null;
  periods: Periods;
  counts: number[];
};

/** Where the bars of a Window begin: a week each up to 400 days, else a month each. */
export type Periods = { step: "week" | "month"; starts: number[] };

export type Moment = { time: number; person: number };

/** What the Atlas knows of a file in a Window: its commits by period and yours among them, who made them, when it began, and the files that changed with it. */
export type FileFacts = {
  path: string;
  alive: boolean;
  lines: number;
  longer: number;
  busier: number;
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
  coupled: { path: string; together: number; share: number }[];
};

/** What a person who has gone leaves in a folder: their last commit there, the commits since, who made them, and their longest files. */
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
  longest: { path: string; lines: number }[];
};

export type Found = { kind: "file" | "folder"; path: string; score: number };

/** The files of one column in words: the path of the one it is, or the folder that holds them all. */
export type ColumnFacts = { rank: number; files: number; path: string; name: string };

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

type Kept = {
  id: number;
  level: Level;
  start: Uint32Array;
  files: Int32Array;
  rankOf: Map<number, number>;
};

/** Answers what the Terrain asks of a repository's history: the land of any folder, what each of its columns has at any time, and what lies in a folder or a file. */
export class TerrainEngine {
  readonly ground: Ground;
  names: string[] | null = null;
  private readonly atlas: Atlas;
  private readonly levels: Levels;
  private readonly born: Float64Array;
  private readonly died: Float64Array;
  private readonly touchStart: Uint32Array;
  private readonly touchTime: Float64Array;
  private readonly touchCommit: Int32Array;
  private readonly walk: { to: number; counts: Map<number, number>; seen: Float64Array };
  private readonly kept: Kept[] = [];
  private folders: string[] | null = null;
  private leading: { you: number; people: number[] } | null = null;
  private next = 1;

  constructor(atlas: Atlas) {
    this.atlas = atlas;
    this.levels = new Levels(atlas);
    this.born = this.levels.born;
    this.died = this.levels.died;
    const n = atlas.files.folder.length;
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
    let files = 0;
    for (const info of atlas.files.info) if (info & FILE_INFO.alive) files++;
    this.ground = {
      files,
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

  private stands(file: number, at: number): boolean {
    return (this.born[file] as number) <= at && (this.died[file] as number) > at;
  }

  private linesOf(file: number): number {
    return Math.max(0, this.atlas.files.lines[file] as number);
  }

  /** The land of a folder at a moment. With `was`, the land shown until now, it says where each column's files stood there. */
  lay(ask: LevelAsk & { was: number | null }): Laid {
    const { level, start, files } = this.levels.level(ask);
    const rankOf = new Map<number, number>();
    for (let r = 0; r < level.count; r++)
      for (let k = start[r] as number; k < (start[r + 1] as number); k++)
        rankOf.set(files[k] as number, r);
    const id = this.next++;
    const old = this.kept.find((k) => k.id === ask.was);
    this.kept.push({ id, level, start, files, rankOf });
    if (this.kept.length > LEVELS_KEPT) this.kept.shift();
    const lines: number[] = [];
    for (let r = 0; r < level.count; r++) {
      if (level.islands[level.island[r] as number]?.aside) continue;
      let sum = 0;
      for (let k = start[r] as number; k < (start[r + 1] as number); k++)
        sum += this.linesOf(files[k] as number);
      lines.push(sum / Math.max(1, level.size[r] as number));
    }
    return {
      id,
      level,
      scale: scaleOf(lines),
      moves: old ? this.moves(old, { level, start, files }) : null,
    };
  }

  private moves(
    old: Kept,
    { level, start, files }: Pick<Kept, "level" | "start" | "files">,
  ): Laid["moves"] {
    const from = new Int32Array(level.count).fill(-1);
    let n = 0;
    let dx = 0;
    let dz = 0;
    for (let r = 0; r < level.count; r++) {
      for (let k = start[r] as number; k < (start[r + 1] as number); k++) {
        const was = old.rankOf.get(files[k] as number);
        if (was === undefined) continue;
        from[r] = was;
        dx += (level.x[r] as number) - (old.level.x[was] as number);
        dz += (level.z[r] as number) - (old.level.z[was] as number);
        n++;
        break;
      }
    }
    return { from, offset: n ? [dx / n, dz / n] : [0, 0] };
  }

  private levelOf(id: number): Kept {
    const found = this.kept.find((k) => k.id === id) ?? this.kept[this.kept.length - 1];
    if (!found) throw new Error("No land was laid out yet.");
    return found;
  }

  private ownersAt(to: number): { who: Int32Array; presence: Uint8Array } {
    const a = this.atlas;
    const { owner, ownerState, folder } = a.files;
    if (to >= a.newest && ownerState.some((s) => s > 0))
      return { who: owner, presence: ownerState };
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
    const best = new Int32Array(folder.length);
    const who = new Int32Array(folder.length).fill(NOBODY);
    for (const [at, k] of w.counts) {
      const f = Math.floor(at / people);
      const p = at - f * people;
      if (k > (best[f] as number) || (k === best[f] && p < (who[f] as number))) {
        best[f] = k;
        who[f] = p;
      }
    }
    const presence = Uint8Array.from(who, (p) => {
      if (p < 0) return HOLDER.nobody;
      const since = to - (w.seen[p] as number);
      return since <= ACTIVE ? HOLDER.active : since <= YEAR_SECONDS ? HOLDER.quiet : HOLDER.left;
    });
    return { who, presence };
  }

  /** What every column of a land has at the end of a Window, and the key its colours are read by. The key counts files, leaving out code that came in bulk. */
  scene({ id, view: v, by, you, bands }: SceneAsk): Scene {
    const a = this.atlas;
    const { level, start, files, rankOf } = this.levelOf(id);
    const n = level.count;
    const [lo, hi] = this.within(v);
    const own = new Uint32Array(a.files.folder.length);
    const islands = level.islands.map(() => ({ files: 0, commits: 0, gone: 0 }));
    const seen = new Int32Array(islands.length).fill(-1);
    let inAll = 0;
    for (let i = lo; i < hi; i++) {
      if (!this.counts(i)) continue;
      const end = a.commits.start[i + 1] as number;
      let hit = false;
      for (let j = a.commits.start[i] as number; j < end; j++) {
        const f = a.changes.file[j] as number;
        own[f]!++;
        const rank = rankOf.get(f);
        if (rank === undefined) continue;
        hit = true;
        const q = level.island[rank] as number;
        if (seen[q] === i) continue;
        seen[q] = i;
        islands[q]!.commits++;
      }
      if (hit) inAll++;
    }
    const { who, presence: here } = this.ownersAt(v.to);
    const touchedOf = (f: number): number => {
      const from = this.touchStart[f] as number;
      const to = this.touchStart[f + 1] as number;
      const at = upper(this.touchTime.subarray(from, to), v.to);
      return at > 0 ? (this.touchTime[from + at - 1] as number) : (this.born[f] as number);
    };
    const kept = (f: number) =>
      !level.islands[level.island[rankOf.get(f) as number] as number]?.aside;
    const standing = Array.from(files).filter((f) => this.stands(f, v.to));
    const counted = standing.filter(kept);
    const cut = bands ?? bandsOf(counted.map((f) => own[f] as number));
    const key = this.keyOf(by, {
      you,
      bands: cut,
      counted,
      all: Array.from(files).filter(kept),
      who,
      here,
      own,
      touchedOf,
      to: v.to,
    });
    const tally = key.rows.map(() => 0);
    for (const f of counted) tally[key.rowOf(f)]!++;

    const there = new Uint8Array(n);
    const lines = new Float32Array(n);
    const commits = new Uint32Array(n);
    const holder = new Int32Array(n).fill(NOBODY);
    const presence = new Uint8Array(n);
    const touched = new Float64Array(n);
    const row = new Uint8Array(n);
    const votes = new Uint32Array(key.rows.length);
    const heads = new Map<number, number>();
    for (let r = 0; r < n; r++) {
      let alive = 0;
      let sum = 0;
      let changes = 0;
      votes.fill(0);
      heads.clear();
      const island = islands[level.island[r] as number]!;
      for (let k = start[r] as number; k < (start[r + 1] as number); k++) {
        const f = files[k] as number;
        if (!this.stands(f, v.to)) continue;
        alive++;
        sum += this.linesOf(f);
        changes += own[f] as number;
        touched[r] = Math.max(touched[r] as number, touchedOf(f));
        votes[key.rowOf(f)]!++;
        const p = who[f] as number;
        heads.set(p, (heads.get(p) ?? 0) + 1);
        if (here[f] === HOLDER.left) island.gone++;
      }
      if (!alive) continue;
      island.files += alive;
      there[r] = 1;
      lines[r] = sum / alive;
      commits[r] = changes;
      let most = -1;
      for (const [p, k] of heads) if (k > most) [most, holder[r]] = [k, p];
      const p = holder[r] as number;
      if (p >= 0)
        for (let k = start[r] as number; k < (start[r + 1] as number); k++)
          if (who[files[k] as number] === p) presence[r] = here[files[k] as number] as number;
      row[r] =
        by === "changes"
          ? bandAt(cut, Math.ceil(changes / alive))
          : votes.reduce((b, x, i) => (x > (votes[b] as number) ? i : b), 0);
    }
    return {
      ...v,
      id,
      by,
      there,
      lines,
      commits,
      holder,
      presence,
      touched,
      row,
      title: key.title,
      rows: key.rows.map((r, i) => ({ ...r, count: tally[i] as number, index: i })),
      bands: cut,
      islands,
      files: standing.length,
      total: inAll,
    };
  }

  /** The people who hold the most lines of some files, the one with the most files first. */
  private ownersOf(files: Iterable<number>, you: number): number[] {
    const { owner, ownerState } = this.atlas.files;
    const held = new Map<number, { lines: number; files: number }>();
    for (const f of files) {
      const p = owner[f] as number;
      if (p < 0 || p === you || ownerState[f] === HOLDER.left) continue;
      const h = held.get(p) ?? { lines: 0, files: 0 };
      h.lines += this.linesOf(f) + 1;
      h.files++;
      held.set(p, h);
    }
    return [...held]
      .sort((x, y) => y[1].lines - x[1].lines || x[0] - y[0])
      .slice(0, OWNERS_SHOWN)
      .sort((x, y) => y[1].files - x[1].files || x[0] - y[0])
      .map(([p]) => p);
  }

  /** A colour for each of some people: those who lead the whole repository keep theirs in every folder. */
  private tintsOf(people: readonly number[], you: number): number[] {
    if (this.leading?.you !== you) {
      const { info } = this.atlas.files;
      const alive = Array.from(info.keys()).filter((f) => (info[f] as number) & FILE_INFO.alive);
      this.leading = { you, people: this.ownersOf(alive, you) };
    }
    const lead = this.leading.people;
    const free = Array.from({ length: OWNERS_SHOWN }, (_, i) => i).filter((i) => {
      const p = lead[i];
      return p === undefined || !people.includes(p);
    });
    return people.map((p) => (lead.includes(p) ? lead.indexOf(p) : (free.shift() as number)) + 1);
  }

  private keyOf(
    by: Colouring,
    o: {
      you: number;
      bands: readonly number[];
      counted: readonly number[];
      all: readonly number[];
      who: Int32Array;
      here: Uint8Array;
      own: Uint32Array;
      touchedOf: (f: number) => number;
      to: number;
    },
  ): { title: string; rows: Omit<Row, "count" | "index">[]; rowOf: (file: number) => number } {
    const plain = { style: STYLE.filled };
    if (by === "changes") {
      const ramp = RAMPS[o.bands.length] ?? [];
      return {
        title: "Commits to a file",
        rows: [
          { label: "None", colour: "data-ground", ...plain },
          ...o.bands.map((end, i) => ({
            label: bandWords((o.bands[i - 1] ?? 0) + 1, end),
            colour: RAMP[ramp[i] as number] as string,
            ...plain,
          })),
        ],
        rowOf: (f) => bandAt(o.bands, o.own[f] as number),
      };
    }
    if (by === "age") {
      const { origin, newest } = this.ground;
      const ages = newest - origin < YOUNG_DAYS * DAY_SECONDS ? YOUNG_AGES : AGES;
      return {
        title: "Last changed",
        rows: ages.map(([label, , colour]) => ({ label, colour, ...plain })),
        rowOf: (f) => {
          const days = (o.to - o.touchedOf(f)) / DAY_SECONDS;
          return ages.findIndex(([, end]) => days <= end);
        },
      };
    }
    if (by === "language") {
      const kinds = kindsOf(this.atlas, this.names, o.all, ROLE_TEST);
      return {
        title: "Language",
        rows: kinds.names.map((label, i) => ({
          label,
          colour: i < kinds.own ? `data-kind-${i + 1}` : "data-held",
          ...plain,
        })),
        rowOf: kinds.rowOf,
      };
    }
    const top = this.ownersOf(o.all, o.you);
    const tints = this.tintsOf(top, o.you);
    const place = new Map(top.map((p, i) => [p, i + 1]));
    const { names, logins } = this.atlas.people;
    const at = { others: top.length + 1, gone: top.length + 2, nobody: top.length + 3 };
    return {
      title: "Main owner",
      rows: [
        { label: "You", colour: "data-you", person: o.you, login: logins[o.you] ?? null, ...plain },
        ...top.map((p, i) => ({
          label: names[p] ?? "Somebody",
          colour: `data-kind-${tints[i]}`,
          person: p,
          login: logins[p] ?? null,
          ...plain,
        })),
        { label: "Others", colour: "data-held", ...plain },
        { label: "Owner has gone", colour: "status-act", style: STYLE.hollow },
        { label: "Nobody", colour: "data-ground", ...plain },
      ],
      rowOf: (f) => {
        const p = o.who[f] as number;
        if (p < 0) return at.nobody;
        if (p === o.you) return 0;
        if (o.here[f] === HOLDER.left) return at.gone;
        return place.get(p) ?? at.others;
      },
    };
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

  /** Which files lie under a folder, whether they stand or not. */
  private insideOf(path: string): Uint8Array {
    const { parent } = this.atlas.folders;
    const { folder } = this.atlas.files;
    const root = this.levels.folderAt(path.replace(/(^|\/)\.$/, ""), this.atlas.newest);
    const inside = new Uint8Array(parent.length);
    inside[root] = 1;
    for (let d = root + 1; d < parent.length; d++)
      inside[d] = inside[parent[d] as number] as number;
    return Uint8Array.from(folder, (d) => inside[d] as number);
  }

  /** The files, lines, holders and different commits of a folder in a Window, with the fixes among those commits and among the repository's. */
  stretch(path: string, v: View): Stretch {
    const a = this.atlas;
    const inside = this.insideOf(path);
    const [lo, hi] = this.within(v);
    const periods = this.periodsOf(v);
    const counts = periods.starts.map(() => 0);
    const by = new Map<number, number>();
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
        const f = a.changes.file[j] as number;
        if (!inside[f]) continue;
        by.set(f, (by.get(f) ?? 0) + 1);
        hit = true;
      }
      if (!hit) continue;
      commits++;
      if (fix) fixes++;
      counts[this.bar(periods, a.commits.time[i] as number)]!++;
    }
    let busiest = -1;
    let files = 0;
    let lines = 0;
    const held = new Map<number, { files: number; presence: number }>();
    for (let f = 0; f < inside.length; f++) {
      if (!inside[f] || !this.stands(f, v.to)) continue;
      files++;
      lines += this.linesOf(f);
      if ((by.get(f) ?? 0) > (by.get(busiest) ?? 0)) busiest = f;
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
      busiest:
        busiest < 0 ? null : { path: this.pathOfFile(busiest), commits: by.get(busiest) ?? 0 },
      periods,
      counts,
    };
  }

  private fileAt(path: string): number {
    const clean = path.replace(/^\/+|\/+$/g, "");
    const name = clean.slice(clean.lastIndexOf("/") + 1);
    let gone = -1;
    for (let f = 0; f < this.atlas.files.folder.length; f++) {
      if (this.names?.[f] !== name || this.pathOfFile(f) !== clean) continue;
      if (this.stands(f, this.atlas.newest)) return f;
      gone = f;
    }
    return gone;
  }

  /** What the Atlas knows of a file in a Window. `you` is the person who reads, or -1. */
  file(path: string, v: View, you: number): FileFacts | null {
    const a = this.atlas;
    const f = this.fileAt(path);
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
    const rest = owners.slice(3);
    const lines = this.linesOf(f);
    const repo = { commits: 0, fixes: 0 };
    const own = new Uint32Array(a.files.folder.length);
    const [lo, hi] = this.within(v);
    for (let c = lo; c < hi; c++) {
      if (!this.counts(c)) continue;
      repo.commits++;
      if (this.fix(c)) repo.fixes++;
      const end = a.commits.start[c + 1] as number;
      for (let j = a.commits.start[c] as number; j < end; j++) own[a.changes.file[j] as number]!++;
    }
    let longer = 0;
    let busier = 0;
    let files = 0;
    for (let g = 0; g < a.files.folder.length; g++) {
      if (!this.stands(g, v.to)) continue;
      files++;
      if ((a.files.lines[g] as number) > lines) longer++;
      if ((own[g] as number) > commits) busier++;
    }
    const coupled = [...together]
      .filter(([g, n]) => n >= 2 && (this.died[g] as number) > v.to)
      .sort((p, q) => q[1] - p[1] || p[0] - q[0])
      .slice(0, 4)
      .map(([g, n]) => ({
        path: this.pathOfFile(g),
        together: n,
        share: commits ? n / commits : 0,
      }));
    return {
      path: this.pathOfFile(f),
      alive: (this.died[f] as number) > v.to,
      lines,
      longer,
      busier,
      files,
      commits,
      fixes,
      repo,
      periods,
      counts,
      yours,
      mine: you >= 0 ? (by.get(you) ?? 0) : 0,
      owners: owners.slice(0, 3),
      others: { people: rest.length, commits: rest.reduce((t, o) => t + o.commits, 0) },
      holder: a.files.owner[f] as number,
      presence: a.files.ownerState[f] as number,
      first,
      last,
      coupled,
    };
  }

  /** What `person` leaves in a folder at the end of a Window: their last commit there, who changed it since and their longest files. `you` is the person who reads, or -1. */
  left(path: string, person: number, v: View, you: number): Left {
    const a = this.atlas;
    const inside = this.insideOf(path);
    const touches = (commit: number): boolean => {
      const end = a.commits.start[commit + 1] as number;
      for (let j = a.commits.start[commit] as number; j < end; j++)
        if (inside[a.changes.file[j] as number]) return true;
      return false;
    };
    const [lo, hi] = this.within({ from: a.origin - 1, to: v.to });
    let last: Moment | null = null;
    for (let i = hi - 1; i >= lo && !last; i--)
      if (a.commits.person[i] === person && touches(i))
        last = { time: a.commits.time[i] as number, person };
    const since = { from: last ? last.time : v.from, to: v.to };
    const periods = this.periodsOf(since);
    const counts = periods.starts.map(() => 0);
    const yours = you >= 0 ? periods.starts.map(() => 0) : null;
    const by = new Map<number, number>();
    let commits = 0;
    const [s0, s1] = this.within(since);
    for (let i = s0; i < s1; i++) {
      if (!this.counts(i) || !touches(i)) continue;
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
    for (let f = 0; f < inside.length; f++)
      if (inside[f] && this.stands(f, v.to) && a.files.owner[f] === person) theirs.push(f);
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
        path: this.pathOfFile(f),
        lines: this.linesOf(f),
      })),
    };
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

  /** What a column of a land is called: its file, or the deepest folder that holds all of its files. */
  column(id: number, rank: number): ColumnFacts {
    const { start, files } = this.levelOf(id);
    const held = Array.from(files.subarray(start[rank], start[rank + 1]));
    const [one = 0] = held;
    if (held.length <= 1) {
      const path = this.pathOfFile(one);
      return { rank, files: 1, path, name: path.slice(path.lastIndexOf("/") + 1) };
    }
    const dirs = held.map((f) => this.folderOf(this.atlas.files.folder[f] as number).split("/"));
    const shared = dirs.reduce((p, q) => {
      let i = 0;
      while (i < p.length && p[i] === q[i]) i++;
      return p.slice(0, i);
    });
    return { rank, files: held.length, path: shared.join("/"), name: "" };
  }

  /** The columns of a land that are one file each, the longest first, with their names. */
  named(id: number, limit: number): { rank: number; name: string }[] {
    const { level, start, files } = this.levelOf(id);
    const out: { rank: number; file: number }[] = [];
    level.islands.forEach((q) => {
      if (q.kind !== "files") return;
      for (let r = q.from; r < q.to; r++)
        if (level.size[r] === 1) out.push({ rank: r, file: files[start[r] as number] as number });
    });
    return out
      .sort((a, b) => this.linesOf(b.file) - this.linesOf(a.file) || a.file - b.file)
      .slice(0, limit)
      .map(({ rank, file }) => ({ rank, name: this.names?.[file] ?? "" }));
  }

  /** The column of a land that a file stands in, or -1. */
  rankOfPath(id: number, path: string): number {
    const f = this.fileAt(path);
    return f < 0 ? -1 : (this.levelOf(id).rankOf.get(f) ?? -1);
  }

  /** Files and folders whose path holds the words, the best first: a name that begins with them before one that holds them. Only what stands now. */
  find(words: string, limit = 8): Found[] {
    const q = words.trim().toLowerCase().replace(/^\/+/, "");
    if (!q) return [];
    const out: Found[] = [];
    const add = (kind: Found["kind"], path: string) => {
      const text = path.toLowerCase();
      const at = text.lastIndexOf(q);
      if (at < 0) return;
      const name = text.lastIndexOf("/") + 1;
      const score =
        (at === name ? 40 : at > name ? 20 : 0) +
        (at + q.length === text.length ? 10 : 0) +
        (kind === "folder" ? 6 : 0) -
        text.length * 0.06;
      out.push({ kind, path, score });
    };
    const standing = new Uint8Array(this.atlas.folders.parent.length);
    const { info, folder } = this.atlas.files;
    for (let f = 0; f < folder.length; f++)
      if ((info[f] as number) & FILE_INFO.alive)
        for (
          let d = folder[f] as number;
          d > 0 && !standing[d];
          d = this.atlas.folders.parent[d] as number
        )
          standing[d] = 1;
    for (let d = 1; d < standing.length; d++) if (standing[d]) add("folder", this.folderOf(d));
    if (this.names)
      for (let f = 0; f < folder.length; f++) {
        if (((info[f] as number) & FILE_INFO.alive) === 0) continue;
        if (!(this.names[f] ?? "").toLowerCase().includes(q) && !q.includes("/")) continue;
        add("file", this.pathOfFile(f));
      }
    return out
      .sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1))
      .filter((f, i, all) => all.findIndex((g) => g.kind === f.kind && g.path === f.path) === i)
      .slice(0, limit);
  }
}

const bandAt = (bands: readonly number[], commits: number): number =>
  commits <= 0
    ? 0
    : 1 +
      Math.max(
        0,
        bands.findIndex((end) => commits <= end),
      );

const bandWords = (from: number, to: number): string =>
  to === Infinity
    ? `${from.toLocaleString("en")} and over`
    : from === to
      ? `${from}`
      : `${from.toLocaleString("en")} to ${to.toLocaleString("en")}`;
