import type { PullInsight } from "@commitscape/data";

export const folderOf = (path: string) => {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
};

export const nameOf = (path: string) => path.split("/").at(-1) ?? path;

export type Group = {
  folder: string;
  files: { path: string; added: number | null; removed: number | null; head: boolean }[];
  missing: { partner: string; changed: string; probability: number }[];
};

/** The files a pull request changes, by the folder each lives in, the biggest folder first, each with the partners it usually changes with that the pull request left out. */
export function groupsOf(insight: PullInsight): Group[] {
  const by = new Map<string, Group>();
  for (const f of insight.files) {
    const k = folderOf(f.path);
    const g = by.get(k) ?? { folder: k, files: [], missing: [] };
    g.files.push(f);
    by.set(k, g);
  }
  for (const m of insight.companion?.missing ?? []) {
    const g = by.get(folderOf(m.changed));
    if (g && !g.missing.some((x) => x.partner === m.partner))
      g.missing.push({ partner: m.partner, changed: m.changed, probability: m.probability });
  }
  const size = (g: Group) => g.files.reduce((s, f) => s + (f.added ?? 0) + (f.removed ?? 0), 0);
  return [...by.values()].sort((a, b) => size(b) - size(a));
}
