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

const LEADING: readonly SearchKindId[] = ["page", "repository", "person", "github"];

/** Whether a repository, a page or a person is called what was typed: 0 exactly, 1 by the start of its name, 9 not, or not one of them. */
export function named(hit: SearchHit, q: string): number {
  const thing = hit.kind === "github" ? /^(repo|person):/.test(hit.id) : LEADING.includes(hit.kind);
  if (!q || !thing) return 9;
  const names = [
    hit.title,
    hit.title.split("/").at(-1) ?? "",
    hit.id.startsWith("person:") ? hit.id.slice("person:".length) : "",
  ];
  const far = Math.min(...names.map((n) => distance(n, q)));
  return far <= 1 ? far : 9;
}

/** The list with what was on screen down to the chosen line left as it was, and what has come late under it. */
export function holdAbove(
  before: readonly SearchGroup[],
  after: readonly SearchGroup[],
  chosen: string,
): readonly SearchGroup[] {
  const fresh = new Map(after.flatMap((g) => g.hits).map((h) => [h.id, h]));
  const at = before.findIndex((g) => g.hits.some((h) => h.id === chosen));
  const held = before[at];
  if (!held || !fresh.has(chosen)) return after;
  const row = held.hits.findIndex((h) => h.id === chosen);
  const kept = [...before.slice(0, at), { ...held, hits: held.hits.slice(0, row + 1) }].map(
    (g) => ({
      ...g,
      hits: g.hits.flatMap((h) => fresh.get(h.id) ?? []),
    }),
  );
  const shown = new Set(kept.flatMap((g) => g.hits.map((h) => h.id)));
  const rest = after.map((g) => ({ ...g, hits: g.hits.filter((h) => !shown.has(h.id)) }));
  const same = rest.find((g) => g.id === held.id);
  const above = new Set(kept.map((g) => g.id));
  return [
    ...kept.map((g, i) =>
      i === at ? { ...g, hits: [...g.hits, ...(same?.hits ?? [])], note: same?.note } : g,
    ),
    ...rest.flatMap((g) =>
      g === same || g.hits.length === 0 ? [] : [above.has(g.id) ? { ...g, id: `${g.id}:late` } : g],
    ),
  ].filter((g) => g.hits.length > 0);
}

/** What was found in groups, repositories, pages and people called what was typed first, then the group holding the closest name; a thing found twice is listed once, the first time. */
export function grouped(
  hits: readonly SearchHit[],
  q: string,
  kind: SearchKindId | null,
): SearchGroup[] {
  const seen = new Set<string>();
  const top: SearchHit[] = [];
  const leading = kind
    ? []
    : hits
        .filter((h) => named(h, q) < 9)
        .sort(
          (a, b) => named(a, q) - named(b, q) || LEADING.indexOf(a.kind) - LEADING.indexOf(b.kind),
        );
  for (const hit of leading)
    if (!seen.has(hit.id) && top.length < PER_GROUP) {
      seen.add(hit.id);
      top.push(hit);
    }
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
  const best = top.length > 0 ? [{ id: "best", label: "Best match", hits: top }] : [];
  const rest: SearchGroup[] = [...groups.values()]
    .map((g) => ({
      ...g,
      hits: g.hits.sort((a, b) => a.far - b.far),
      best: g.kind === "github" ? 9 : Math.min(...g.hits.map((h) => h.far)),
    }))
    .sort((a, b) => a.best - b.best || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
    .map((g) => {
      const matching = g.hits.filter((h) => h.far < FURTHER);
      return {
        id: g.label,
        label: g.label,
        hits: [...matching.slice(0, limit), ...g.hits.slice(matching.length)].map((h) => h.hit),
        note:
          matching.length > limit
            ? kind === "pull" && /^\d+$/.test(q)
              ? `and more of #${q}. Type the next number`
              : `and ${inFull(matching.length - limit)} more. Type on to narrow them`
            : undefined,
      };
    });
  return [...best, ...rest];
}

/** The same hits in the two groups of a phone: the repository on screen, and the rest. */
export function nearAndFar(groups: readonly SearchGroup[], here: string): SearchGroup[] {
  const all = groups.filter((g) => g.id !== "best").flatMap((g) => g.hits);
  return [
    ...groups.filter((g) => g.id === "best"),
    { id: "near", label: `In ${here}`, hits: all.filter((h) => h.near) },
    { id: "far", label: "Elsewhere", hits: all.filter((h) => !h.near) },
  ].filter((g) => g.hits.length > 0);
}
