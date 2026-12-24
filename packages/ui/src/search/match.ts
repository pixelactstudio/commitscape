import { grouped as inFull } from "../format";
import type { SearchGroup, SearchHit, SearchKindId } from "./model";

export const KIND_LABEL: Record<SearchKindId, string> = {
  file: "Files",
  pull: "Pull requests",
  person: "People",
  branch: "Branches",
  release: "Releases",
  commit: "Commits",
  package: "Packages",
  repository: "Repositories",
  issue: "Issues",
  page: "Pages",
  action: "Do",
  github: "On GitHub",
};

const GROUP_LABEL: Partial<Record<SearchKindId, string>> = {
  file: "Files and folders",
  page: "Go to",
};

/** The kinds Tab walks through, in the order the groups stand when their names are as close. */
export const FILTERS: readonly SearchKindId[] = [
  "file",
  "pull",
  "person",
  "branch",
  "release",
  "commit",
  "package",
  "repository",
  "issue",
  "page",
];

const ORDER: readonly SearchKindId[] = [...FILTERS, "action", "github"];

const MARKS: Record<string, SearchKindId> = { "#": "pull", "@": "person", "/": "file" };

const PER_GROUP = 5;
const PER_KIND = 25;
/** A hit this far stands for a way to look further, so the limit of its group does not cut it. */
export const FURTHER = 5;

/** What was typed without the mark that names a kind, and that kind. */
export function asked(query: string, chosen: SearchKindId | null) {
  const trimmed = query.trim();
  const marked = MARKS[trimmed.charAt(0)];
  return {
    q: marked ? trimmed.slice(1).trim() : trimmed,
    kind: marked ?? chosen,
  };
}

/** Where the typed letters stand in a name: before, the letters, after; or the name alone. */
export function lit(title: string, q: string): [string, string, string] | null {
  const at = q ? title.toLowerCase().indexOf(q.toLowerCase()) : -1;
  return at < 0
    ? null
    : [title.slice(0, at), title.slice(at, at + q.length), title.slice(at + q.length)];
}

/** How far a name is from what was typed: 0 the name itself, 1 its start, 2 the start of a word in it, 3 somewhere in it, 4 not in the name. */
export function distance(title: string, q: string): number {
  const name = title.toLowerCase();
  const typed = q.toLowerCase();
  if (!typed) return 4;
  if (name === typed) return 0;
  if (name.startsWith(typed)) return 1;
  const at = name.indexOf(typed);
  if (at < 0) return 4;
  return /[\s/_.#-]/.test(name.charAt(at - 1)) ? 2 : 3;
}

/** What was found in groups, the group holding the closest name first; a thing found twice is listed once, the first time. */
export function grouped(
  hits: readonly SearchHit[],
  q: string,
  kind: SearchKindId | null,
): SearchGroup[] {
  const seen = new Set<string>();
  const groups = new Map<
    string,
    { label: string; kind: SearchKindId; hits: { hit: SearchHit; far: number }[] }
  >();
  for (const hit of hits) {
    if (seen.has(hit.id) || (kind && hit.kind !== kind && hit.kind !== "github")) continue;
    seen.add(hit.id);
    const label =
      kind && hit.group ? hit.group : (GROUP_LABEL[hit.kind] ?? KIND_LABEL[hit.kind] ?? "");
    const group = groups.get(label) ?? { label, kind: hit.kind, hits: [] };
    group.hits.push({ hit, far: hit.far ?? distance(hit.title, q) });
    groups.set(label, group);
  }
  const limit = kind ? PER_KIND : PER_GROUP;
  return [...groups.values()]
    .map((g) => ({
      ...g,
      hits: g.hits.sort((a, b) => a.far - b.far),
      best: g.kind === "github" ? 9 : Math.min(...g.hits.map((h) => h.far)),
    }))
    .sort((a, b) => a.best - b.best || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
    .map((g) => {
      const named = g.hits.filter((h) => h.far < FURTHER);
      return {
        id: g.label,
        label: g.label,
        hits: [...named.slice(0, limit), ...g.hits.slice(named.length)].map((h) => h.hit),
        note:
          named.length > limit
            ? kind === "pull" && /^\d+$/.test(q)
              ? `and more of #${q}. Type the next number`
              : `and ${inFull(named.length - limit)} more. Type on to narrow them`
            : undefined,
      };
    });
}

/** The same hits in the two groups of a phone: the repository on screen, and the rest. */
export function nearAndFar(groups: readonly SearchGroup[], here: string): SearchGroup[] {
  const all = groups.flatMap((g) => g.hits);
  return [
    { id: "near", label: `In ${here}`, hits: all.filter((h) => h.near) },
    { id: "far", label: "Elsewhere", hits: all.filter((h) => !h.near) },
  ].filter((g) => g.hits.length > 0);
}
