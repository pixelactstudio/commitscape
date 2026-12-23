import type {
  FileLine,
  FileRow,
  FolderFacts,
  FolderRow,
  Folders,
  GitTree,
  InnerFolder,
  RowMain,
  Yours,
} from "@commitscape/data";
import type { StripFolder } from "../drawings";
import { count, num, short } from "../drawings/format";
import { find } from "../git/tree";

export const bare = (path: string): string => path.replace(/\/+$/, "");

/** A path as named inside the folder it is in. */
export const nameIn = (path: string, base: string): string =>
  bare(path.startsWith(base) ? path.slice(base.length) : path);

/** Every folder above a path, the outermost first, each ending in "/". */
export function foldersAbove(path: string): string[] {
  const parts = bare(path).split("/").slice(0, -1);
  return parts.map((_, i) => `${parts.slice(0, i + 1).join("/")}/`);
}

/** The finding over the strip: the largest folder, and the one that changes the most. */
export function filesTitle(told: Folders): string {
  const [largest] = told.folders;
  if (!largest) return told.files ? count(told.files, "file") : "No files yet";
  const busiest = told.folders.reduce((a, b) => (b.commits > a.commits ? b : a), largest);
  const name = (f: FolderRow) => nameIn(f.path, told.place);
  if (told.folders.length === 1)
    return largest.files >= told.files
      ? `Everything is in ${name(largest)}`
      : `${name(largest)} is the only folder`;
  return busiest === largest || busiest.commits === 0
    ? `${name(largest)} is the largest folder`
    : `${name(largest)} is the largest folder, ${name(busiest)} changes the most`;
}

export const filesSize = (told: Folders): string =>
  `${short(told.lines)} lines in ${count(told.files, "file")}.`;

/** The strip's folders: each with the folders right inside it, and what is left over as one part. */
export function stripOf(told: Folders): StripFolder[] {
  const density = (commits: number, files: number) => (files > 0 ? commits / files : null);
  const rows = told.folders.map((f) => {
    const parts = f.inside.map((i) => ({
      id: i.path,
      name: nameIn(i.path, f.path),
      lines: i.lines,
      density: density(i.commits, i.files),
    }));
    const rest = f.lines - parts.reduce((a, p) => a + p.lines, 0);
    if (!parts.length)
      return {
        id: f.path,
        name: nameIn(f.path, told.place),
        lines: f.lines,
        parts: [{ id: f.path, name: "", lines: f.lines, density: density(f.commits, f.files) }],
      };
    if (rest > 0) parts.push({ id: `${f.path}*`, name: "", lines: rest, density: null });
    return { id: f.path, name: nameIn(f.path, told.place), lines: f.lines, parts };
  });
  const outside = told.lines - told.folders.reduce((a, f) => a + f.lines, 0);
  if (outside > told.lines / 50 && told.total <= told.folders.length)
    rows.push({ id: "", name: "outside", lines: outside, parts: [] });
  return rows;
}

export type Row =
  | {
      kind: "folder";
      id: string;
      depth: number;
      name: string;
      open: boolean;
      lines: number;
      commits: number;
      counts: number[];
      yours: number[] | null;
      last: number | null;
      main: RowMain | null;
    }
  | {
      kind: "file";
      id: string;
      depth: number;
      name: string;
      lines: number;
      commits: number | null;
      counts: number[] | null;
      yours: number[] | null;
      last: number | null;
      main: RowMain | null;
      hot: boolean;
    }
  | { kind: "more"; id: string; depth: number; folder: string; words: string }
  | { kind: "note"; id: string; depth: number; words: string; retry?: string };

/** What is known of a folder that stands open: its facts, that they are coming, or why there are none. */
export type Opened =
  | { state: "ready"; facts: FolderFacts }
  | { state: "loading" }
  | { state: "failed"; error: string }
  | { state: "missing" };

export const FILES_SHOWN = 4;

const folderRow = (
  f: InnerFolder | FolderRow,
  base: string,
  depth: number,
  open: ReadonlySet<string>,
  yours: number[] | null,
): Row => ({
  kind: "folder",
  id: f.path,
  depth,
  name: nameIn(f.path, base),
  open: open.has(f.path),
  lines: f.lines,
  commits: f.commits,
  counts: f.counts,
  yours,
  last: f.last,
  main: f.main,
});

const fileRow = (f: FileLine, base: string, depth: number): Row => ({
  kind: "file",
  id: f.path,
  depth,
  name: nameIn(f.path, base),
  lines: f.lines,
  commits: f.commits,
  counts: f.counts,
  yours: f.yours?.counts ?? null,
  last: f.last,
  main: f.main,
  hot: f.hotspot,
});

function filesOf(
  facts: FolderFacts,
  base: string,
  depth: number,
  all: ReadonlySet<string>,
  key: string,
): Row[] {
  const rows = [...facts.rows].sort(
    (a, b) => Number(b.hotspot) - Number(a.hotspot) || b.lines - a.lines,
  );
  const shown = all.has(key) || rows.length <= FILES_SHOWN + 1 ? rows : rows.slice(0, FILES_SHOWN);
  const out = shown.map((f) => fileRow(f, base, depth));
  const hidden = facts.rows_total - shown.length;
  if (hidden > 0)
    out.push(
      shown.length < rows.length
        ? {
            kind: "more",
            id: `more:${key}`,
            depth,
            folder: key,
            words: `${count(hidden, "more file")}`,
          }
        : {
            kind: "note",
            id: `cut:${key}`,
            depth,
            words: `${count(hidden, "file")} more, too short to list. Find one by its name.`,
          },
    );
  return out;
}

/** The rows of the tree: the Top folders, each open one with its folders and files, and the files outside any folder. */
export function treeRows(of: {
  told: Folders;
  open: ReadonlySet<string>;
  opened: ReadonlyMap<string, Opened>;
  /** The open folders, and "" for the top, whose every file is shown. */
  all: ReadonlySet<string>;
  yours: Yours | null;
  root: Opened | null;
}): Row[] {
  const { told, open, opened, all, yours, root } = of;
  const mine = new Map((yours?.folders ?? []).map((f) => [bare(f.path), f.counts]));
  const rows: Row[] = [];
  const walk = (path: string, depth: number, inside: readonly InnerFolder[] | null) => {
    const known = opened.get(path) ?? { state: "loading" as const };
    if (known.state === "ready") {
      for (const f of known.facts.folders) {
        rows.push(
          folderRow(f, path, depth, open, f.yours?.counts ?? mine.get(bare(f.path)) ?? null),
        );
        if (open.has(f.path)) walk(f.path, depth + 1, null);
      }
      if (known.facts.folders_total > known.facts.folders.length)
        rows.push({
          kind: "note",
          id: `folders:${path}`,
          depth,
          words: `${count(known.facts.folders_total - known.facts.folders.length, "folder")} more`,
        });
      rows.push(...filesOf(known.facts, path, depth, all, path));
      return;
    }
    for (const f of inside ?? [])
      rows.push(
        folderRow(f, path, depth, new Set(), f.yours?.counts ?? mine.get(bare(f.path)) ?? null),
      );
    rows.push(
      known.state === "loading"
        ? { kind: "note", id: `loading:${path}`, depth, words: "Reading this folder" }
        : known.state === "missing"
          ? {
              kind: "note",
              id: `missing:${path}`,
              depth,
              words: "This Report was written before commitscape counted this.",
            }
          : {
              kind: "note",
              id: `failed:${path}`,
              depth,
              words: "This folder could not be read.",
              retry: path,
            },
    );
  };
  for (const f of told.folders) {
    rows.push(folderRow(f, told.place, 0, open, mine.get(bare(f.path)) ?? null));
    if (open.has(f.path)) walk(f.path, 1, f.inside);
  }
  if (told.total > told.folders.length)
    rows.push({
      kind: "note",
      id: "folders:",
      depth: 0,
      words: `${count(told.total - told.folders.length, "folder")} more`,
    });
  if (root?.state === "ready") rows.push(...filesOf(root.facts, told.place, 0, all, ""));
  return rows;
}

/** The row one above in the tree, which the left arrow goes to. */
export const parentRow = (rows: readonly Row[], at: number): number => {
  const depth = rows[at]?.depth ?? 0;
  for (let i = at - 1; i >= 0; i--) if ((rows[i]?.depth ?? 0) < depth) return i;
  return at;
};

export type Narrow = {
  q: string;
  who: number | null;
  lang: string | null;
  role: string | null;
};

export const narrowed = (n: Narrow): boolean =>
  n.q.trim() !== "" || n.who !== null || n.lang !== null || n.role !== null;

export type Found = {
  path: string;
  lines: number | null;
  commits: number | null;
  last: number | null;
  owner: FileRow["owner"];
  hot: boolean;
};

export const FOUND_SHOWN = 200;

/** The files a search and the filters leave: by name when one is typed, else the longest first. A file the File table does not hold has no commits, owner or Role to be narrowed by. */
export function foundFiles(
  tree: Pick<GitTree, "paths" | "lines" | "last" | "lang" | "langs">,
  table: readonly FileRow[],
  narrow: Narrow,
): { rows: Found[]; total: number } {
  const facts = new Map(table.map((f) => [f.path, f]));
  const typed = narrow.q.trim();
  const order = typed ? find(tree.paths, typed, tree.paths.length) : tree.paths.map((_, i) => i);
  const rows: Found[] = [];
  for (const i of order) {
    const path = tree.paths[i]!;
    const row = facts.get(path);
    if (narrow.lang !== null && tree.langs[tree.lang[i] ?? -1] !== narrow.lang) continue;
    if (narrow.who !== null && row?.owner?.person.id !== narrow.who) continue;
    if (narrow.role !== null && !row) continue;
    rows.push({
      path,
      lines: row?.lines ?? tree.lines[i] ?? null,
      commits: row?.churn ?? null,
      last: row?.last_touched ?? tree.last[i] ?? null,
      owner: row?.owner ?? null,
      hot: row?.hot ?? false,
    });
  }
  if (!typed) rows.sort((a, b) => (b.lines ?? -1) - (a.lines ?? -1) || (a.path < b.path ? -1 : 1));
  return { rows: rows.slice(0, FOUND_SHOWN), total: rows.length };
}

export const shownLines = (n: number): string => (n >= 10_000 ? short(n) : num(n));
