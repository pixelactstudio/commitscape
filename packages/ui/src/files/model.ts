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

/** The finding over the strip: the largest folder, and the one that changes the most, by their whole paths. */
export function filesTitle(told: Folders): string {
  const [largest] = told.folders;
  if (!largest) return told.files ? count(told.files, "file") : "No files yet";
  const busiest = told.folders.reduce((a, b) => (b.commits > a.commits ? b : a), largest);
  const name = (f: FolderRow) => bare(f.path);
  if (told.folders.length === 1)
    return largest.files >= told.files
      ? `Everything is in ${name(largest)}`
      : `${name(largest)} is the only folder`;
  return busiest === largest || busiest.commits === 0
    ? `${name(largest)} is the largest folder`
    : `${name(largest)} is the largest folder, ${name(busiest)} changes the most`;
}

export const filesSize = (told: Folders): string =>
  `${count(told.files, "file")} with ${short(told.lines)} lines of code. Text files, lockfiles and generated files are not code.`;

/** The strip's part for the code in none of its folders: no path can be this. */
export const OUTSIDE = "//";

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
    rows.push({
      id: OUTSIDE,
      name: told.place ? `outside ${bare(told.place)}` : "outside",
      lines: outside,
      parts: [{ id: OUTSIDE, name: "", lines: outside, density: null }],
    });
  return rows;
}

export type Row =
  | {
      kind: "folder";
      id: string;
      depth: number;
      name: string;
      open: boolean;
      lines: number | null;
      commits: number | null;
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
      lines: number | null;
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

type Head = Pick<GitTree, "paths" | "lines" | "last">;

/** The folders and files right inside a folder at HEAD as the git tree has them, counted or not. */
function headOf(tree: Head, dir: string) {
  const folders = new Map<string, number>();
  const files: { path: string; lines: number | null; last: number | null }[] = [];
  tree.paths.forEach((path, i) => {
    if (!path.startsWith(dir)) return;
    const cut = path.indexOf("/", dir.length);
    if (cut < 0) files.push({ path, lines: tree.lines[i] ?? null, last: tree.last[i] || null });
    else {
      const folder = path.slice(0, cut + 1);
      folders.set(folder, Math.max(folders.get(folder) ?? 0, tree.last[i] ?? 0));
    }
  });
  const byPath = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return {
    folders: [...folders].sort(([a], [b]) => byPath(a, b)),
    files: files.sort((a, b) => byPath(a.path, b.path)),
  };
}

/** The rows of the tree: every folder and file at the root of the repository, each open folder with its folders and files. Until the root is read, or in a Report without it, the Top folders stand in. */
export function treeRows(of: {
  told: Folders;
  open: ReadonlySet<string>;
  opened: ReadonlyMap<string, Opened>;
  /** The open folders whose every file is shown. */
  all: ReadonlySet<string>;
  yours: Yours | null;
  root: Opened | null;
  /** The git tree, which also holds the files no count does: lockfiles, generated and binary files. */
  head?: Head | null;
}): Row[] {
  const { told, open, opened, all, yours, root, head } = of;
  const mine = new Map((yours?.folders ?? []).map((f) => [bare(f.path), f.counts]));
  const rows: Row[] = [];
  const theirs = (f: InnerFolder | FolderRow) =>
    ("yours" in f ? f.yours?.counts : undefined) ?? mine.get(bare(f.path)) ?? null;
  const walk = (path: string, depth: number, inside: readonly InnerFolder[] | null) => {
    const known = opened.get(path) ?? { state: "loading" as const };
    if (known.state === "ready") {
      for (const f of known.facts.folders) {
        rows.push(folderRow(f, path, depth, open, theirs(f)));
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
    for (const f of inside ?? []) rows.push(folderRow(f, path, depth, new Set(), theirs(f)));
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
  const uncounted = (dir: string, depth: number, counted: ReadonlySet<string>) => {
    if (!head) return;
    const inside = headOf(head, dir);
    for (const [path, last] of inside.folders) {
      if (counted.has(path)) continue;
      rows.push({
        kind: "folder",
        id: path,
        depth,
        name: nameIn(path, dir),
        open: open.has(path),
        lines: null,
        commits: null,
        counts: [],
        yours: null,
        last: last || null,
        main: null,
      });
      if (open.has(path)) uncounted(path, depth + 1, new Set());
    }
    for (const f of inside.files)
      if (!counted.has(f.path))
        rows.push({
          kind: "file",
          id: f.path,
          depth,
          name: nameIn(f.path, dir),
          lines: f.lines,
          commits: null,
          counts: null,
          yours: null,
          last: f.last,
          main: null,
          hot: false,
        });
  };
  const top = root?.state === "ready" ? root.facts : null;
  const folders: readonly (InnerFolder | FolderRow)[] = top?.folders ?? told.folders;
  for (const f of folders) {
    rows.push(folderRow(f, top ? "" : told.place, 0, open, theirs(f)));
    if (open.has(f.path))
      walk(f.path, 1, told.folders.find((t) => t.path === f.path)?.inside ?? null);
  }
  const more = (top ? top.folders_total : told.total) - folders.length;
  if (more > 0)
    rows.push({ kind: "note", id: "folders:", depth: 0, words: `${count(more, "folder")} more` });
  if (top) {
    rows.push(...filesOf(top, "", 0, new Set([""]), ""));
    if (more <= 0 && top.rows_total <= top.rows.length)
      uncounted("", 0, new Set([...top.folders, ...top.rows].map((f) => f.path)));
  } else if (root?.state === "failed")
    rows.push({
      kind: "note",
      id: "failed:",
      depth: 0,
      words: "The files at the top could not be read.",
      retry: "",
    });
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
