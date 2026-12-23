import {
  kindOf,
  workKeyOf,
  type WorkItem,
  type WorkKind,
  type WorkMore,
} from "@commitscape/data";
import { capital, plural, SECONDS_A_DAY, times, word } from "../words";

/** The items as somebody with the link gets them: private work counted without a name or a title, or left out. */
export function asOthersGet(items: readonly WorkItem[], count: boolean): WorkItem[] {
  return items.flatMap((i) =>
    !i.private || i.repo === ""
      ? [i]
      : count
        ? [{ ...i, repo: "", title: "", url: "", number: null, sha: null }]
        : [],
  );
}

const KINDS: Record<WorkKind, string> = {
  feature: "new things",
  fix: "repairs",
  refactor: "tidied up",
  perf: "sped up",
  docs: "explained",
  test: "tested",
  chore: "upkeep",
  other: "other",
};

export type ProofRepository = { repo: string; name: string; items: WorkItem[] };

export type Proof = {
  pieces: number;
  days: number;
  firstDay: number;
  listed: WorkItem[];
  counted: number;
  repositories: ProofRepository[];
  kinds: { words: string; count: number }[];
  complete: boolean;
  released: (item: WorkItem) => string | null;
  releasedCount: number;
  reviewed: { read: number; of: number } | null;
  releases: { day: number; label: string }[];
  topReleases: { name: string; count: number } | null;
};

const dayOf = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 1000 / SECONDS_A_DAY);

const short = (repo: string) => repo.split("/").at(-1) ?? repo;

/** Everything a Proof of Work says, counted from its items and from what the repositories read here add to them. */
export function proofOf(
  items: readonly WorkItem[],
  from: string,
  to: string,
  more: WorkMore | null,
): Proof {
  const listed = items.filter((i) => i.repo !== "");
  const counted = items.length - listed.length;
  const firstDay = dayOf(from);
  const days = dayOf(to) - firstDay + 1;
  const by = new Map<string, WorkItem[]>();
  for (const i of listed) by.set(i.repo, [...(by.get(i.repo) ?? []), i]);
  const repositories = [...by]
    .map(([repo, list]) => ({
      repo,
      name: short(repo),
      items: list.sort((a, b) => b.at.localeCompare(a.at)),
    }))
    .sort((a, b) => b.items.length - a.items.length || a.repo.localeCompare(b.repo));
  const kinds = new Map<WorkKind, number>();
  for (const i of listed) kinds.set(kindOf(i.title), (kinds.get(kindOf(i.title)) ?? 0) + 1);
  const complete = more !== null && more.of > 0 && more.read === more.of;
  const released = (item: WorkItem) => more?.released[workKeyOf(item)] ?? null;
  const prs = listed.filter((i) => i.kind === "pr");
  const top = repositories[0];
  const tags = top
    ? (more?.releases ?? []).filter((r) => r.repo.toLowerCase() === top.repo.toLowerCase())
    : [];
  const shown = new Set(repositories.map((r) => r.repo.toLowerCase()));
  return {
    pieces: items.length,
    days,
    firstDay,
    listed,
    counted,
    repositories,
    kinds: [...kinds]
      .sort((a, b) => b[1] - a[1])
      .map(([kind, count]) => ({ words: KINDS[kind], count })),
    complete,
    released,
    releasedCount: listed.filter((i) => released(i) !== null).length,
    reviewed:
      complete && prs.length > 0
        ? {
            read: prs.filter((i) => (more?.reviewers[workKeyOf(i)]?.length ?? 0) > 0).length,
            of: prs.length,
          }
        : null,
    releases: (more?.releases ?? [])
      .filter((r) => shown.has(r.repo.toLowerCase()))
      .map((r) => ({ day: Math.floor(r.at / SECONDS_A_DAY) - firstDay, label: `${r.tag} out` }))
      .filter((r) => r.day >= 0 && r.day < days),
    topReleases: top && tags.length > 0 ? { name: top.name, count: tags.length } : null,
  };
}

export function proofTitle(p: Proof): string {
  if (p.pieces === 0) return "Nothing merged or committed in this period";
  const released =
    p.complete && p.releasedCount > 0
      ? `, ${p.releasedCount.toLocaleString("en-US")} already released`
      : "";
  return `${times(p.pieces, "piece of work", "pieces of work")} in ${times(p.days, "day")}${released}`;
}

export function proofNote(p: Proof): string {
  if (p.pieces === 0) return "A longer period may hold some.";
  const marks =
    "A mark is a piece of work on the day it was finished, taller when more was changed.";
  const r = p.reviewed;
  if (!r || r.read === 0) return marks;
  const rest = r.of - r.read;
  if (rest === 0)
    return r.of === 1 ? marks : `${marks} All pull requests were read by somebody else first.`;
  if (rest === 1) return `${marks} All pull requests but one were read by somebody else first.`;
  return `${marks} ${capital(word(r.read))} of the ${word(r.of)} pull requests were read by somebody else first.`;
}

export const repositoriesWords = (p: Proof): string =>
  `${plural(p.repositories.length, "repository", "repositories")}${p.counted > 0 ? " and private work" : ""}`;
