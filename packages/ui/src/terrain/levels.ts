import { folderPath, lifetimes, type Atlas } from "@commitscape/data/universe";
import { dice, shapeOf, type Shape } from "./shape";

/** How a folder's land is asked for: the folder, the moment whose files stand on it, the room it is drawn in and how many columns that room can hold. */
export type LevelAsk = {
  folder: string;
  to: number;
  width: number;
  height: number;
  columns: number;
  name: string;
};

/** An island of a level: a folder in the folder that is open, or the files that lie in it directly. `aside` marks code that came in bulk and that nobody keeps. */
export type LevelIsland = {
  kind: "folder" | "files";
  name: string;
  path: string;
  files: number;
  per: number;
  aside: boolean;
  from: number;
  to: number;
  hull: [number, number][];
  middle: [number, number];
  south: number;
};

/** A step of the way to a folder; the first is the repository. */
export type Step = { path: string; name: string };

/** The end of a path that asks for the files right in a folder, without the folders in it. */
export const OWN = "/.";

/** The land of one folder at one moment: its islands, and where every column of them stands, one island after another. The ground is what lies between and around the columns. */
export type Level = {
  folder: string;
  trail: Step[];
  to: number;
  files: number;
  islands: LevelIsland[];
  count: number;
  x: Float32Array;
  z: Float32Array;
  island: Int32Array;
  size: Uint16Array;
  ground: { x: Float32Array; z: Float32Array; island: Int32Array };
  bounds: Shape["bounds"];
};

const NICE = [1, 2, 3, 5, 8];
const PARTS_AT_MOST = 26;
const LEAST_PART = 0.012;
const SMALL_LAND = 260;
const OWN_COLUMNS = 6000;
const EVEN = 0.72;
const LEAST = 7;
const WIDEST = 0.42;
const HEAVY = 0.5;
const SPLITS = 3;
const ASIDE_FROM = 20;
const ASIDE_SHARE = 0.9;
const ASIDE_COLUMNS = 0.035;
const NAMED = 28;
const NAMED_NARROW = 8;
const NARROW = 600;
const LETTER = 7.6;
const DIGIT = 6.6;

/** The next readable number of files a column can stand for. */
export function perOf(files: number, columns: number): number {
  const want = files / Math.max(1, columns);
  for (let ten = 1; ; ten *= 10) for (const n of NICE) if (n * ten >= want - 1e-9) return n * ten;
}

/** How many columns each island gets out of `columns`: every file its own while there is room; else a bigger folder gets more, but less than in proportion, never more than two fifths of all, and never so few that it cannot be seen. */
export function sharesOf(
  files: readonly number[],
  aside: readonly boolean[],
  columns: number,
): number[] {
  if (files.length === 1) return [Math.min(files[0] as number, columns)];
  const own = files.reduce((n, f, i) => (aside[i] ? n : n + f), 0);
  const kept = (i: number) =>
    aside[i]
      ? Math.min(files[i] as number, Math.max(LEAST, Math.round(columns * ASIDE_COLUMNS)))
      : 0;
  if (own <= columns) {
    const most = own <= SMALL_LAND ? Infinity : Math.max(SMALL_LAND, own * WIDEST);
    return files.map((f, i) => (aside[i] ? kept(i) : Math.min(f, Math.round(most))));
  }
  const weight = files.map((f, i) => (aside[i] ? 0 : f ** EVEN));
  const total = weight.reduce((a, b) => a + b, 0);
  return files.map((f, i) =>
    aside[i]
      ? kept(i)
      : Math.min(
          f,
          Math.max(LEAST, Math.round(columns * Math.min(WIDEST, (weight[i] as number) / total))),
        ),
  );
}

type Standing = { at: number; own: number[][]; total: Int32Array };

/** The folders of a repository, from the whole of it down to one that holds only files, each as a land of its own. */
export class Levels {
  readonly born: Float64Array;
  readonly died: Float64Array;
  private readonly atlas: Atlas;
  private readonly inside: number[][];
  private readonly byPath = new Map<string, number>();
  private standing: Standing | null = null;

  constructor(atlas: Atlas) {
    this.atlas = atlas;
    const { born, died } = lifetimes(atlas);
    this.born = born;
    this.died = died;
    const n = atlas.folders.parent.length;
    this.inside = Array.from({ length: n }, () => []);
    for (let d = 1; d < n; d++) this.inside[atlas.folders.parent[d] as number]?.push(d);
    for (let d = 0; d < n; d++) this.byPath.set(folderPath(atlas, d), d);
  }

  /** What stands at a moment: the files right in every folder and how many it holds in all. */
  private then(at: number): Standing {
    if (this.standing?.at === at) return this.standing;
    const { folder } = this.atlas.files;
    const { parent } = this.atlas.folders;
    const own = Array.from({ length: parent.length }, () => [] as number[]);
    const total = new Int32Array(parent.length);
    for (let f = 0; f < folder.length; f++) {
      if ((this.born[f] as number) > at || (this.died[f] as number) <= at) continue;
      const d = folder[f] as number;
      (own[d] as number[]).push(f);
      for (let up = d; up >= 0; up = parent[up] as number) total[up]!++;
    }
    this.standing = { at, own, total };
    return this.standing;
  }

  private under(folder: number, at: number): number[] {
    const out: number[] = [];
    const { own } = this.then(at);
    const open = [folder];
    for (let d = open.pop(); d !== undefined; d = open.pop()) {
      for (const f of own[d] as number[]) out.push(f);
      open.push(...(this.inside[d] as number[]));
    }
    return out.sort((a, b) => a - b);
  }

  private kids(folder: number, at: number): number[] {
    const { total } = this.then(at);
    return (this.inside[folder] as number[]).filter((d) => (total[d] as number) > 0);
  }

  private own(folder: number, at: number): number[] {
    return this.then(at).own[folder] as number[];
  }

  private sizeOf(folder: number, at: number): number {
    return this.then(at).total[folder] as number;
  }

  /** Goes down through folders that hold nothing but one folder. */
  private down(folder: number, at: number): number {
    let d = folder;
    for (;;) {
      if (this.own(d, at).length) return d;
      const kids = this.kids(d, at);
      if (kids.length !== 1) return d;
      d = kids[0] as number;
    }
  }

  /** The folder a path names, or the nearest above it that has files at a moment. */
  folderAt(path: string, at: number): number {
    let clean = path.replace(/^\/+|\/+$/g, "");
    for (;;) {
      const d = this.byPath.get(clean);
      if (d !== undefined && this.sizeOf(d, at) > 0) return d;
      if (!clean) return 0;
      clean = clean.slice(0, Math.max(0, clean.lastIndexOf("/")));
    }
  }

  pathOf(folder: number): string {
    return folderPath(this.atlas, folder);
  }

  /** The way from the repository to a folder, without the folders that hold nothing but one folder. */
  private trail(folder: number, at: number, name: string): Step[] {
    const out: Step[] = [{ path: "", name }];
    const root = this.down(0, at);
    const way: number[] = [];
    for (let d = folder; d > 0 && d !== root; d = this.atlas.folders.parent[d] as number)
      if (this.down(d, at) === d) way.push(d);
    let above = root === 0 ? "" : this.pathOf(root);
    for (const d of way.reverse()) {
      const path = this.pathOf(d);
      out.push({ path, name: above ? path.slice(above.length + 1) : path });
      above = path;
    }
    return out;
  }

  private nobodyKeeps(files: readonly number[]): boolean {
    if (files.length < ASIDE_FROM) return false;
    const none = files.reduce((n, f) => n + ((this.atlas.files.owner[f] as number) < 0 ? 1 : 0), 0);
    return none >= files.length * ASIDE_SHARE;
  }

  /** The files of a folder, part by part: its folders, and, while one of them holds most of it, the folders in that one. */
  private partsOf(folder: number, at: number, splits = SPLITS): number[][] {
    const own = this.own(folder, at);
    const heavy = this.sizeOf(folder, at) * HEAVY;
    const parts = this.kids(folder, at).flatMap((k) => {
      const d = this.down(k, at);
      const split = splits > 0 && this.sizeOf(d, at) >= heavy && this.kids(d, at).length > 1;
      return split ? this.partsOf(d, at, splits - 1) : [this.under(d, at)];
    });
    if (own.length) parts.push(own);
    return parts;
  }

  /** The land of a folder, with the files of every column. */
  level(ask: LevelAsk): { level: Level; start: Uint32Array; files: Int32Array } {
    const { atlas } = this;
    const at = ask.to;
    const only = ask.folder === "." || ask.folder.endsWith(OWN);
    const folder = this.down(this.folderAt(only ? ask.folder.slice(0, -1) : ask.folder, at), at);
    const path = this.pathOf(folder);
    const ownOnly = only && this.own(folder, at).length > 0;
    const lines = (f: number) => Math.max(0, atlas.files.lines[f] as number);
    type Draft = {
      kind: LevelIsland["kind"];
      folder: number;
      parts: number[][];
      files: number;
      aside: boolean;
    };
    const drafts: Draft[] = (ownOnly ? [] : this.kids(folder, at)).map((k) => {
      const d = this.down(k, at);
      return {
        kind: "folder" as const,
        folder: d,
        parts: this.partsOf(d, at),
        files: this.sizeOf(d, at),
        aside: this.nobodyKeeps(this.under(d, at)),
      };
    });
    const loose = this.own(folder, at);
    if (loose.length)
      drafts.push({ kind: "files", folder, parts: [loose], files: loose.length, aside: false });
    if (drafts.every((d) => d.aside)) for (const d of drafts) d.aside = false;
    drafts.sort(
      (a, b) =>
        Number(a.aside) - Number(b.aside) ||
        b.files - a.files ||
        Number(a.kind === "files") - Number(b.kind === "files") ||
        a.folder - b.folder,
    );

    const room = sharesOf(
      drafts.map((d) => d.files),
      drafts.map((d) => d.aside),
      ownOnly ? OWN_COLUMNS : ask.columns,
    );
    const pers: number[] = [];
    const chunks = drafts.map((d, i) => {
      const per = perOf(d.files, room[i] as number);
      pers.push(per);
      const least = Math.max(3, (d.files / per) * LEAST_PART) * per;
      const sorted = [...d.parts].sort((a, b) => b.length - a.length);
      const big = sorted.filter((p, k) => k < PARTS_AT_MOST && p.length >= least);
      const small = sorted.slice(big.length).flat();
      if (small.length) big.push(small);
      return big
        .sort((a, b) => b.length - a.length)
        .map((part) => {
          const order = [...part].sort((a, b) => lines(b) - lines(a) || a - b);
          const out: number[][] = [];
          for (let k = 0; k < order.length; k += per) out.push(order.slice(k, k + per));
          return out;
        });
    });
    const nameOf = (d: Draft): string =>
      d.kind === "files"
        ? path
          ? `files in ${atlas.folders.names[folder] ?? ""}`
          : `files in ${ask.name}`
        : this.pathOf(d.folder).slice(path ? path.length + 1 : 0);
    const shape = shapeOf(
      drafts.map((d, i) => ({
        seed: this.pathOf(d.folder) + d.kind,
        parts: (chunks[i] as number[][][]).map((p) => ({ columns: p.length })),
        name:
          i < (ask.width < NARROW ? NAMED_NARROW : NAMED)
            ? nameOf(d).length * LETTER + String(d.files).length * DIGIT + 22
            : 0,
      })),
      { width: ask.width, height: ask.height },
    );
    const count = chunks.reduce((n, parts) => n + parts.reduce((m, p) => m + p.length, 0), 0);
    const x = new Float32Array(count);
    const z = new Float32Array(count);
    const island = new Int32Array(count);
    const size = new Uint16Array(count);
    const start = new Uint32Array(count + 1);
    const files = new Int32Array(drafts.reduce((n, d) => n + d.files, 0));
    const cells = shape.islands.reduce((n, s) => n + s.ground.x.length, 0);
    const ground = {
      x: new Float32Array(cells),
      z: new Float32Array(cells),
      island: new Int32Array(cells),
    };
    let rank = 0;
    let file = 0;
    let cell = 0;
    const islands = drafts.map((d, i): LevelIsland => {
      const s = shape.islands[i]!;
      const from = rank;
      let base = rank;
      (chunks[i] as number[][][]).forEach((part, p) => {
        const roll = dice(p * 7919 + d.folder);
        const spot = part
          .map((_, k) => ({ k, at: k + (roll() - 0.5) * Math.min(part.length * 0.35, 40) }))
          .sort((a, b) => a.at - b.at);
        spot.forEach(({ k }, place) => {
          const r = base + place;
          x[r] = s.x[r - from] as number;
          z[r] = s.z[r - from] as number;
          island[r] = i;
          const held = part[k] as number[];
          size[r] = held.length;
          start[r] = file;
          for (const f of held) files[file++] = f;
        });
        base += part.length;
      });
      rank = base;
      ground.x.set(s.ground.x, cell);
      ground.z.set(s.ground.z, cell);
      ground.island.fill(i, cell, cell + s.ground.x.length);
      cell += s.ground.x.length;
      return {
        kind: d.kind,
        name: nameOf(d),
        path:
          d.kind === "files"
            ? `${this.pathOf(d.folder)}${path ? OWN : "."}`
            : this.pathOf(d.folder),
        files: d.files,
        per: pers[i] as number,
        aside: d.aside,
        from,
        to: rank,
        hull: s.hull,
        middle: s.middle,
        south: s.south,
      };
    });
    start[count] = file;
    const trail = this.trail(folder, at, ask.name);
    const here = path ? `${path}${OWN}` : ".";
    if (ownOnly) trail.push({ path: here, name: "its own files" });
    return {
      level: {
        folder: ownOnly ? here : path,
        trail,
        to: at,
        files: files.length,
        islands,
        count,
        x,
        z,
        island,
        size,
        ground,
        bounds: shape.bounds,
      },
      start,
      files,
    };
  }
}
