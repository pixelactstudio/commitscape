import type { DepartedFolder, FolderOwners, Hotspot, Island, Risk } from "@commitscape/data";

export type Partner = { path: string; together: number; degree: number; chance: number };

export type FolderFound = { kind: "folder"; path: string; folder: FolderOwners | null; exact: boolean; departed: DepartedFolder | null; island: Island | null };

export type FileFound = { kind: "file"; path: string; folder: FolderOwners | null; hotspot: Hotspot | null; partners: Partner[] };

export type Found = FolderFound | FileFound;

export const ROOT = "(root)";

type Picked = Pick<Risk, "folders" | "hotspots" | "coupling" | "departed" | "islands"> & Partial<Pick<Risk, "coupling_same_folder">>;

/** A folder as people read it: "(root)" for the top of the repository. */
export function folderLabel(folder: string): string {
  return folder === "" ? ROOT : folder;
}

/** What was typed as a path in the repository: no spaces at the ends, forward slashes, no leading "./" or "/". */
export function normalise(text: string): string {
  const trimmed = text.trim().replace(/\\/g, "/").replace(/\/{2,}/g, "/");
  if (trimmed === ROOT || trimmed === "/" || trimmed === "." || trimmed === "./") return "/";
  return trimmed.replace(/^(\.\/)+/, "").replace(/^\/+/, "");
}

/** The listed folder that holds a path: the deepest one it starts with, the root when that is listed. */
export function holderOf(folders: readonly FolderOwners[], path: string): FolderOwners | null {
  let best: FolderOwners | null = null;
  for (const f of folders) if (path.startsWith(f.folder) && (best === null || f.folder.length > best.folder.length)) best = f;
  return best;
}

/** Who knows a path, from the Risk Section alone: a folder's owners, or the folder above it when it is not listed; a file's owners when it is a Hotspot, and the files that change with it. */
export function lookup(risk: Picked, text: string): Found | null {
  const typed = normalise(text);
  if (typed === "") return null;
  let end = typed.length;
  while (end > 0 && typed[end - 1] === "/") end -= 1;
  const bare = typed.slice(0, end);
  const asFolder = typed.endsWith("/") || [...risk.folders, ...risk.departed, ...risk.islands].some((f) => f.folder === `${bare}/`);
  if (asFolder) {
    const path = bare === "" ? "" : `${bare}/`;
    const folder = holderOf(risk.folders, path);
    return { kind: "folder", path, folder, exact: folder?.folder === path, departed: risk.departed.find((d) => d.folder === path) ?? null, island: risk.islands.find((i) => i.folder === path) ?? null };
  }
  const partners: Partner[] = [];
  for (const c of [...risk.coupling, ...(risk.coupling_same_folder ?? [])]) {
    if (c.first === bare) partners.push({ path: c.second, together: c.together, degree: c.degree, chance: c.second_given_first });
    else if (c.second === bare) partners.push({ path: c.first, together: c.together, degree: c.degree, chance: c.first_given_second });
  }
  partners.sort((a, b) => b.chance - a.chance || b.together - a.together || a.path.localeCompare(b.path));
  return { kind: "file", path: bare, folder: holderOf(risk.folders, bare), hotspot: risk.hotspots.find((h) => h.path === bare) ?? null, partners };
}

/** Paths the Risk Section names that contain what was typed, folders first, the shortest first. */
export function suggest(risk: Picked, text: string, limit = 8): string[] {
  const asked = normalise(text).toLowerCase();
  if (asked === "") return [];
  const folders = new Set<string>([...risk.folders, ...risk.departed, ...risk.islands].map((f) => f.folder).filter((f) => f !== ""));
  const files = new Set<string>([...risk.hotspots.map((h) => h.path), ...[...risk.coupling, ...(risk.coupling_same_folder ?? [])].flatMap((c) => [c.first, c.second])]);
  const hit = (paths: Set<string>) => [...paths].filter((p) => p.toLowerCase().includes(asked)).sort((a, b) => a.length - b.length || a.localeCompare(b));
  return [...hit(folders), ...hit(files)].slice(0, limit);
}
