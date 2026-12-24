import type { CoupledRow, Fall, Falls, Hotspot, Land, PersonRef } from "@commitscape/data";
import { share } from "../../format";
import { capital, firstName } from "../say";

export type Standing = "stays" | "goes" | "none";

/** A folder of the land: what it holds, and how its smaller files stand together as columns. `at` is where it stands among the folders counted, those outside every folder last. */
export type GroundFolder = {
  at: number;
  path: string;
  name: string;
  lines: number;
  nobody: number;
  pieces: number;
  smaller: number;
};

/** One column of the land: a long file by its path, or a share of the smaller files of its folder. */
export type GroundColumn = {
  folder: number;
  path: string | null;
  part: string;
  lines: number;
  person: number | null;
  active: boolean;
};

export type Ground = { folders: GroundFolder[]; columns: GroundColumn[] };

const OUTSIDE = "files outside folders";

const COLUMNS = 1150;

const FEWEST_PIECES = 4;

const HILL = 48;

const HILLS_AT_MOST = 9;

/** Whether taking this person away would leave more code without an Active main owner than now. */
export function takes(falls: Falls, chosen: Fall | null): boolean {
  return chosen !== null && chosen.nobody_after > falls.nobody / Math.max(1, falls.lines) + 0.0005;
}

const ALL = "all the code";

const NEAR: readonly [share: number, words: string, within: number][] = [
  [1, ALL, 0.005],
  [3 / 4, "three quarters of the code", 0.015],
  [2 / 3, "two thirds of the code", 0.015],
  [1 / 2, "half the code", 0.025],
  [1 / 3, "a third of the code", 0.015],
  [1 / 4, "a quarter of the code", 0.012],
];

export function shareWords(of: number): string {
  const near = NEAR.find(([at, , within]) => Math.abs(of - at) <= within);
  if (near) return near[1];
  return `${share(of * 1000, 1000)} of the code`;
}

export const isViewer = (
  person: Pick<PersonRef, "id" | "login">,
  viewer: string | null,
  logins: ReadonlyMap<number, string>,
): boolean => {
  if (!viewer) return false;
  const login = person.login ?? logins.get(person.id);
  return login !== undefined && login !== null && login.toLowerCase() === viewer.toLowerCase();
};

/** The finding the page opens with: what taking this person away would leave. */
export function headline(falls: Falls, chosen: Fall | null, you: boolean): string {
  if (falls.lines === 0) return "No code files yet";
  if (!chosen) {
    if (falls.nobody === 0) return "Every line of code has an Active owner";
    const nobody = shareWords(falls.nobody / falls.lines);
    return nobody === ALL
      ? "None of the code has an Active owner"
      : `${capital(nobody)} has no Active owner`;
  }
  const name = you ? "you" : firstName(chosen.person.name);
  if (!takes(falls, chosen))
    return `Without ${name}, nothing more would be left without an Active owner`;
  const then = shareWords(chosen.nobody_after);
  return then === ALL
    ? `Without ${name}, none of the code would have an Active owner`
    : `Without ${name}, ${then} would have no Active owner`;
}

export function change(falls: Falls, chosen: Fall | null): string | null {
  if (!takes(falls, chosen)) return null;
  return `Now ${share(falls.nobody, falls.lines)} of the code has no Active owner, then it would be ${share(chosen!.nobody_after * 1000, 1000)}.`;
}

/** What would fall inside one Top folder alone; null where the folder is not one of those counted or holds no code. */
export function narrowFalls(falls: Falls, folder: string): Falls | null {
  const at = falls.folders.findIndex((f) => f.path === folder);
  const only = falls.folders[at];
  if (!only || only.lines === 0) return null;
  const people = falls.people
    .map((p): Fall => {
      const held = p.by_folder[at] ?? 0;
      return {
        ...p,
        lines: held,
        share: held / only.lines,
        nobody_after: (only.nobody + (takes(falls, p) ? held : 0)) / only.lines,
        by_folder: [held],
        parts: [],
        parts_total: 0,
        lost: p.lost.filter((f) => f.path.startsWith(folder)),
        next: null,
      };
    })
    .sort((a, b) => b.lines - a.lines);
  return { ...falls, lines: only.lines, nobody: only.nobody, folders: [only], people };
}

/** The land of one Top folder alone. */
export function narrowLand(land: Land, folder: string): Land {
  const files = land.land.filter((f) => f.path.startsWith(folder));
  const rest = land.rest.filter((r) => r.folder === folder);
  return {
    ...land,
    land: files,
    rest,
    files: files.length + sum(rest.map((r) => r.files)),
    lines: sum(files.map((f) => f.lines)) + sum(rest.map((r) => r.lines)),
  };
}

/** Who would know most of what the chosen person holds, best after them. */
export function whoNext(falls: Falls, chosen: Fall | null, you: boolean): string | null {
  if (!chosen || !takes(falls, chosen) || !chosen.next || chosen.parts_total === 0) return null;
  const next = firstName(chosen.next.person.name);
  const whose = you ? "your" : `${firstName(chosen.person.name)}’s`;
  if (chosen.parts_total === 1) return `${next} knows ${whose} one part best after them.`;
  return `${next} knows ${chosen.next.parts} of ${whose} ${chosen.parts_total} parts best after ${you ? "you" : "them"}.`;
}

/** The people who can be taken away: those who hold most, with the reader and the one chosen among them. */
export function choices(
  people: readonly Fall[],
  chosen: Fall | null,
  viewer: string | null,
  logins: ReadonlyMap<number, string>,
): Fall[] {
  const shown = people.slice(0, 4);
  const keep = [people.find((p) => isViewer(p.person, viewer, logins)), chosen ?? undefined].filter(
    (p): p is Fall => p !== undefined,
  );
  let last = shown.length - 1;
  for (const p of keep) {
    if (shown.some((s) => s.person.id === p.person.id)) continue;
    if (shown.length < 4) shown.push(p);
    else {
      while (keep.some((k) => k.person.id === shown[last]!.person.id)) last--;
      shown[last] = p;
    }
  }
  return shown;
}

const trimmed = (path: string) => path.replace(/\/$/, "");

const partOf = (path: string, under: string): string => {
  const rest = path.slice(under.length).replace(/^\//, "");
  const cut = rest.indexOf("/");
  return cut < 0 ? "" : rest.slice(0, cut);
};

const folderAt = (folders: readonly { path: string }[], path: string): number => {
  let best = -1;
  folders.forEach((f, i) => {
    if (f.path && path.startsWith(f.path) && f.path.length > (folders[best]?.path.length ?? 0))
      best = i;
  });
  return best;
};

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** The hills some pieces stand in, each a little smaller than the one before. */
function hillsFor(pieces: number): number[] {
  const hills = Math.max(1, Math.min(HILLS_AT_MOST, Math.round(pieces / HILL)));
  return dealt(
    pieces,
    Array.from({ length: hills }, (_, i) => 1 / Math.sqrt(i + 1.5)),
  );
}

/**
 * The land of the files people wrote: each of the longest files as a column of its own, and the rest of every folder as
 * columns of its smaller files, all as tall as those are long on average. A folder with no code is left out. It is the
 * same whoever is taken away.
 */
export function groundOf(land: Land, falls: Falls): Ground {
  const outside = falls.folders.length;
  const counted = [
    ...falls.folders.map((f, at) => ({ ...f, at, name: trimmed(f.path) })),
    {
      at: outside,
      path: "",
      name: OUTSIDE,
      lines: falls.lines - sum(falls.folders.map((f) => f.lines)),
      nobody: falls.nobody - sum(falls.folders.map((f) => f.nobody)),
    },
  ];
  const coded = counted.filter((f) => f.lines > 0);
  const folders: GroundFolder[] = (coded.length ? coded : counted).map((f) => ({
    ...f,
    pieces: 0,
    smaller: 0,
  }));
  const where = new Map(folders.map((f, i) => [f.at, i]));
  const columns = land.land.flatMap((f): GroundColumn[] => {
    const at = folderAt(falls.folders, f.path);
    const folder = where.get(at < 0 ? outside : at);
    if (folder === undefined) return [];
    return [
      {
        folder,
        path: f.path,
        part: partOf(f.path, folders[folder]!.path),
        lines: f.lines,
        person: f.person,
        active: f.state === "active",
      },
    ];
  });
  const files = sum(land.rest.map((r) => r.files));
  const each = Math.min(1, COLUMNS / Math.max(1, files));
  for (const rest of land.rest) {
    const named = rest.folder ? falls.folders.findIndex((f) => f.path === rest.folder) : outside;
    const at = where.get(named);
    if (at === undefined || rest.files === 0) continue;
    const pieces = Math.min(rest.files, Math.max(FEWEST_PIECES, Math.round(rest.files * each)));
    folders[at]!.pieces = pieces;
    folders[at]!.smaller = rest.files;
    hillsFor(pieces).forEach((size, hill) => {
      for (let i = 0; i < size; i++)
        columns.push({
          folder: at,
          path: null,
          part: `/${hill}`,
          lines: rest.lines / rest.files,
          person: null,
          active: false,
        });
    });
  }
  return { folders, columns };
}

/** The land of a Report written before what falls was counted: its longest files, each with whether its main owner is Active. */
export function bareGround(land: Land): Ground {
  return groundOf(
    { ...land, rest: [] },
    {
      lines: land.lines,
      nobody: 0,
      folders: land.rest
        .filter((r) => r.folder)
        .map((r) => ({
          path: r.folder,
          lines:
            r.lines +
            sum(land.land.filter((f) => f.path.startsWith(r.folder)).map((f) => f.lines)),
          nobody: 0,
        })),
      people: [],
      people_total: 0,
    },
  );
}

/** Splits some pieces by weights: every weight over nothing gets a piece while there are enough. */
export function dealt(pieces: number, weights: readonly number[]): number[] {
  const total = sum(weights);
  if (total <= 0) return weights.map((_, i) => (i === 0 ? pieces : 0));
  const out = weights.map((w) => (w > 0 ? Math.max(1, Math.round((pieces * w) / total)) : 0));
  for (let over = sum(out) - pieces; over !== 0; over += over > 0 ? -1 : 1) {
    const most = out.indexOf(Math.max(...out));
    out[most]! += over > 0 ? -1 : 1;
  }
  return out;
}

/** How many of a person's lines lie in each folder of the land. */
export function heldIn(person: Fall, folders: readonly GroundFolder[]): number[] {
  const outside = Math.max(0, person.lines - sum(person.by_folder));
  return folders.map((f) => person.by_folder[f.at] ?? outside);
}

export type Whose = "theirs" | "other" | "none";

/**
 * What each column says of one person: `theirs` for the files they are the main owner of, `none` for those without an
 * Active one, `other` for the rest. The smaller files of a folder are shared out so that they say what the folder holds.
 */
export function whoseOf(ground: Ground, person: Fall | null, active = true): Whose[] {
  const id = person?.person.id ?? null;
  const known = ground.folders.map(() => ({ theirs: 0, none: 0, other: 0 }));
  const whose = ground.columns.map((c): Whose => {
    const is = id !== null && c.person === id ? "theirs" : c.active ? "other" : "none";
    if (c.path !== null) known[c.folder]![is] += c.lines;
    return is;
  });
  const held = person ? heldIn(person, ground.folders) : [];
  const shares = ground.folders.map((f, i) => {
    const has = known[i]!;
    const theirs = Math.max(0, (held[i] ?? 0) - has.theirs);
    const none = Math.max(0, f.nobody - (active ? 0 : (held[i] ?? 0)) - has.none);
    const listed = has.other + has.theirs + has.none;
    return dealt(f.pieces, [Math.max(0, f.lines - listed - theirs - none), theirs, none]);
  });
  const seen = ground.folders.map(() => 0);
  ground.columns.forEach((c, i) => {
    if (c.path !== null) return;
    const [other, theirs] = shares[c.folder] as [number, number, number];
    const k = seen[c.folder]!++;
    whose[i] = k < other ? "other" : k < other + theirs ? "theirs" : "none";
  });
  return whose;
}

const STANDS: Record<Whose, Standing> = { theirs: "goes", other: "stays", none: "none" };

/** Where every column of the land stands once somebody is taken away. */
export function standingOf(ground: Ground, falls: Falls | null, chosen: Fall | null): Standing[] {
  return whoseOf(ground, falls && takes(falls, chosen) ? chosen : null).map((w) => STANDS[w]);
}

export type HotRow = {
  path: string;
  name: string;
  folder: string;
  owner: PersonRef | null;
  state: "Active" | "Quiet" | "Gone";
  commits: number;
  lines: number;
  fixes: number;
};

const STATES = { active: "Active", quiet: "Quiet", gone: "Gone" } as const;

export function hotRows(hotspots: readonly Hotspot[], rank: "lines" | "complexity"): HotRow[] {
  const ranked =
    rank === "complexity"
      ? [...hotspots].sort((a, b) => b.complexity_score - a.complexity_score)
      : hotspots;
  return ranked.map((h) => {
    const cut = h.path.lastIndexOf("/") + 1;
    return {
      path: h.path,
      name: h.path.slice(cut),
      folder: trimmed(h.path.slice(0, cut)),
      owner: h.owner?.person ?? null,
      state: STATES[h.owner?.state ?? "gone"],
      commits: h.churn,
      lines: h.lines,
      fixes: h.fixes,
    };
  });
}

export type PairRow = {
  a: string;
  b: string;
  onlyA: number;
  both: number;
  onlyB: number;
  degree: number;
};

export function pairRows(pairs: readonly CoupledRow[]): PairRow[] {
  return pairs.map((c) => ({
    a: c.first,
    b: c.second,
    both: c.together,
    onlyA: Math.max(0, c.first_commits - c.together),
    onlyB: Math.max(0, c.second_commits - c.together),
    degree: c.degree,
  }));
}

/** How many commits the longest bar stands for, with a little room at both ends. */
export const pairScale = (rows: readonly PairRow[]): number =>
  Math.max(1, ...rows.map((r) => r.onlyA + r.both + r.onlyB)) * 1.12;
