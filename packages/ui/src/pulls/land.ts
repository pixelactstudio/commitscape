import type { GitTree, PullInsight } from "@commitscape/data";
import type { PullLandFile } from "../lands/PullLand";
import { folderOf, nameOf } from "./insight";

export const PLACES_DRAWN = 3;

export type Landing = { files: PullLandFile[]; places: number; mine: boolean };

/** The folders a pull request changes, those with the most changed lines first. */
export function placesOf(insight: PullInsight): string[] {
  const sizes = new Map<string, number>();
  for (const f of insight.files) {
    const folder = folderOf(f.path);
    sizes.set(folder, (sizes.get(folder) ?? 0) + (f.added ?? 0) + (f.removed ?? 0));
  }
  return [...sizes.entries()].sort((a, b) => b[1] - a[1]).map(([folder]) => folder);
}

/** Every file of the folders a pull request changes most, marked where it changes them and where you are the main owner: what the small land is drawn from. */
export function landingOf(tree: GitTree, insight: PullInsight, you: string | null): Landing {
  const changed = new Map(insight.files.map((f) => [f.path, (f.added ?? 0) + (f.removed ?? 0)]));
  const places = placesOf(insight);
  const drawn = places.slice(0, PLACES_DRAWN);
  const login = you?.toLowerCase() ?? null;
  const owners = new Map(
    (insight.owners ?? []).map((o) => [o.path, o.person.login?.toLowerCase() ?? null]),
  );
  const ownerOf = (path: string, i: number | null): string | null => {
    if (owners.has(path)) return owners.get(path) ?? null;
    const first = i === null ? undefined : tree.owners[i]?.[0];
    return first === undefined ? null : (tree.people[first]?.login?.toLowerCase() ?? null);
  };
  const files: PullLandFile[] = [];
  const seen = new Set<string>();
  const add = (path: string, folder: string, lines: number, born: number, i: number | null) => {
    seen.add(path);
    files.push({
      id: path,
      folder: folder || "the root",
      lines,
      born,
      name: nameOf(path),
      ...(changed.has(path)
        ? { changed: true, mine: login !== null && ownerOf(path, i) === login }
        : {}),
    });
  };
  tree.paths.forEach((path, i) => {
    const folder = folderOf(path);
    if (drawn.includes(folder)) add(path, folder, tree.lines[i] ?? 0, tree.first[i] ?? 0, i);
  });
  for (const f of insight.files) {
    const folder = folderOf(f.path);
    if (drawn.includes(folder) && !seen.has(f.path))
      add(f.path, folder, f.added ?? 0, Number.MAX_SAFE_INTEGER, null);
  }
  for (const folder of drawn) {
    const most = files
      .filter((f) => f.folder === (folder || "the root") && f.changed)
      .sort((a, b) => (changed.get(b.id) ?? 0) - (changed.get(a.id) ?? 0))[0];
    if (most) most.pin = true;
  }
  return { files, places: places.length, mine: files.some((f) => f.mine) };
}
