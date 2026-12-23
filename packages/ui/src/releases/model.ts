import {
  tagFamilyOf,
  type BuildDay,
  type HostedRelease,
  type HostedReleaseRow,
  type KindCount,
  type ReleaseCommits,
  type ReleaseSummary,
  type ReleaseArea,
  type ReleasePerson,
  type WaitingDays,
} from "@commitscape/data";
import { capital, inWords } from "../branches/model";
import { date, grouped, many } from "../format";

const DAY = 86_400;
const YEAR = 365 * DAY;

export type ReleaseLine = {
  tag: string;
  version: string;
  words: string;
  time: number;
  after: number | null;
  commits: number;
  pre: boolean;
  major: number | null;
};

/** A tag as its version alone, without the name its family puts before it. */
export function versionOf(tag: string): string {
  const { key, sep } = tagFamilyOf(tag);
  return key.startsWith("\u0000") || key === "" ? tag : tag.slice(key.length + sep.length) || tag;
}

const KIND_NOUNS: Record<string, [string, string]> = {
  features: ["feature", "features"],
  fixes: ["fix", "fixes"],
  performance: ["speed-up", "speed-ups"],
  docs: ["docs change", "docs changes"],
};

function summaryOf(kinds: readonly KindCount[]): string {
  return kinds
    .flatMap((k) => {
      const noun = KIND_NOUNS[k.kind];
      return noun && k.commits > 0 ? [many(k.commits, noun[0], noun[1])] : [];
    })
    .slice(0, 3)
    .join(", ");
}

/** What a release says of itself: the name GitHub gives it when that is more than the tag, else what it holds. */
export function wordsOf(row: HostedReleaseRow): string {
  const name = row.github?.name?.trim();
  const bare = versionOf(row.name);
  if (name && name !== row.name && name !== bare && name !== `v${bare}`) return name;
  return summaryOf(row.kinds) || row.why_empty || "";
}

export function isPre(row: Pick<HostedReleaseRow, "channel">): boolean {
  return row.channel === "pre-release";
}

function newestFirst(a: HostedReleaseRow, b: HostedReleaseRow): number {
  return (
    Math.floor(b.time / DAY) - Math.floor(a.time / DAY) ||
    (b.major ?? 0) - (a.major ?? 0) ||
    (b.minor ?? 0) - (a.minor ?? 0) ||
    (b.patch ?? 0) - (a.patch ?? 0) ||
    b.time - a.time
  );
}

/** The version tags, newest first, with or without the pre-releases, and of one major version when asked. */
export function linesOf(
  tags: readonly HostedReleaseRow[],
  { pre, major }: { pre: boolean; major?: number | null },
): ReleaseLine[] {
  return tags
    .filter(
      (t) =>
        t.channel !== null &&
        (pre || !isPre(t)) &&
        (major === undefined || major === null || t.major === major),
    )
    .sort(newestFirst)
    .map((t) => ({
      tag: t.name,
      version: versionOf(t.name),
      words: wordsOf(t),
      time: t.time,
      after: t.days_since_base,
      commits: t.commits,
      pre: isPre(t),
      major: t.major,
    }));
}

export function inYear(lines: readonly ReleaseLine[], anchor: number): number {
  return lines.filter((l) => l.time > anchor - YEAR && l.time <= anchor).length;
}

function ago(time: number, anchor: number): string {
  const days = Math.max(0, Math.floor(anchor / DAY) - Math.floor(time / DAY));
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return days < 60 ? `${days} days ago` : `on ${date(time)}`;
}

export function headline(latest: ReleaseLine | undefined, waiting: number, anchor: number): string {
  const wait =
    waiting === 0
      ? "nothing waits"
      : `${grouped(waiting)} ${waiting === 1 ? "commit waits" : "commits wait"}`;
  if (!latest) return waiting === 0 ? "No releases yet" : `No releases yet, ${wait}`;
  return `${latest.tag} came out ${ago(latest.time, anchor)}, ${wait}`;
}

export function note(summary: ReleaseSummary | null, repo: string, drawn: boolean): string {
  const every =
    summary?.typical_gap_days != null
      ? ` ${repo} releases every ${many(summary.typical_gap_days, "day", "days")}, by the median.`
      : "";
  return drawn
    ? `Commits not released yet, day by day. They rise until a release takes them.${every}`
    : `What has not been released yet.${every}`;
}

/** The title over the last year's tags: the Release events they make, as Vitals and Compare count them, and how many tags that took when it is more; the tags alone where no events are counted. */
export function yearTitle(tags: number, releases: number | null): string {
  if (releases === null)
    return tags === 0
      ? "No tag in 12 months"
      : `${capital(inWords(tags))} ${tags === 1 ? "tag" : "tags"} in 12 months`;
  if (releases === 0) return "No release in 12 months";
  const title = `${capital(inWords(releases))} ${releases === 1 ? "release" : "releases"} in 12 months`;
  return tags > releases ? `${title}, in ${inWords(tags)} tags` : title;
}

export type TideInput = {
  days: number[];
  start: string;
  releases: { day: number; name: string }[];
};

/** The commits waiting at the end of each day as the commits each day added, so that a release takes what had gathered. */
export function tideOf(w: WaitingDays): TideInput {
  const releases = new Map<number, { commits: number; name: string }>();
  for (const r of w.releases) {
    const at = r.day - w.first_day;
    if (at < 0 || at >= w.counts.length) continue;
    const had = releases.get(at);
    releases.set(at, { commits: (had?.commits ?? 0) + r.commits, name: r.tag });
  }
  let before = 0;
  const days = w.counts.map((count, at) => {
    const release = releases.get(at);
    const brought = (release ? release.commits : count) - before;
    before = release ? 0 : count;
    return Math.max(0, brought);
  });
  return {
    days,
    start: new Date(w.first_day * DAY * 1000).toISOString().slice(0, 10),
    releases: [...releases].sort((a, b) => a[0] - b[0]).map(([day, r]) => ({ day, name: r.name })),
  };
}

export type Major = { major: number; releases: { time: number; first: boolean }[] };

/** Each major version's stable releases, oldest first, the newest major on top. */
export function majorsOf(tags: readonly HostedReleaseRow[]): Major[] {
  const by = new Map<number, number[]>();
  for (const t of tags) {
    if (t.channel !== "stable" || t.major === null) continue;
    by.set(t.major, [...(by.get(t.major) ?? []), t.time]);
  }
  return [...by]
    .sort((a, b) => b[0] - a[0])
    .map(([major, times]) => ({
      major,
      releases: times.sort((a, b) => a - b).map((time, i) => ({ time, first: i === 0 })),
    }));
}

export function majorsTitle(majors: readonly Major[]): string {
  const releases = majors.reduce((n, m) => n + m.releases.length, 0);
  return `${many(releases, "release", "releases")}, ${inWords(majors.length)} major ${majors.length === 1 ? "version" : "versions"}`;
}

export function overlapNote(majors: readonly Major[]): string {
  const rule = "A dot is a release, a larger one starts a major version.";
  const [next, older] = majors;
  const began = next?.releases[0]?.time;
  const ended = older?.releases.at(-1)?.time;
  if (!next || !older || began === undefined || ended === undefined) return rule;
  const months = Math.floor((ended - began) / (30.4 * DAY));
  return months >= 1
    ? `${rule} v${older.major} still had releases ${many(months, "month", "months")} after v${next.major} began.`
    : rule;
}

const KIND_WORD: Record<string, string> = {
  features: "Feature",
  fixes: "Fix",
  performance: "Performance",
  docs: "Docs",
  refactors: "Refactor",
  tests: "Test",
  style: "Style",
  "build and CI": "Build",
  chores: "Chore",
  reverts: "Revert",
};

/** A commit subject as a title: without its Commit Kind prefix and pull request number. */
export function titleOf(subject: string): string {
  return capital(subject.replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, "").replace(/\s*\(#\d+\)\s*$/, ""));
}

export type WaitingCommit = {
  sha: string;
  title: string;
  where: string;
  author: string;
  login: string | null;
};

export function waitingCommits(list: ReleaseCommits): WaitingCommit[] {
  const people = new Map(list.people.map((p) => [p.id, p]));
  return list.commits.map((c) => {
    const kind = KIND_WORD[list.kinds[c.kind] ?? ""] ?? "Change";
    const person = people.get(c.person);
    return {
      sha: c.sha,
      title: titleOf(c.subject),
      where: c.scope ? `${kind} in ${c.scope}` : kind,
      author: person?.name ?? "",
      login: person?.login ?? null,
    };
  });
}

export const BUILD_KINDS = ["Features", "Fixes", "Refactors", "Docs", "Everything else"] as const;
export const BUILD_TONES = [
  "bg-data-amount-6",
  "bg-data-amount-5",
  "bg-data-amount-4",
  "bg-data-amount-3",
  "bg-data-amount-2",
];

const BUILD_OF: Record<string, number> = { features: 0, fixes: 1, refactors: 2, docs: 3 };

/** Commits by the five kinds a release is drawn with. */
export function kindTotals(kinds: readonly KindCount[]): number[] {
  const out = BUILD_KINDS.map(() => 0);
  for (const k of kinds) out[BUILD_OF[k.kind] ?? 4]! += k.commits;
  return out;
}

/** A release's days from its base to its tag, a row for each of the five kinds; days with nothing count as none. */
export function buildUp(days: readonly BuildDay[], from: number | null, to: number): number[][] {
  const dayOf = (time: number) => Math.floor(time / DAY);
  if (days.length === 0) return BUILD_KINDS.map(() => []);
  const first = dayOf(days[0]!.day);
  const start = Math.min(from === null ? first : dayOf(from) + 1, first);
  const end = Math.max(dayOf(to), dayOf(days.at(-1)!.day));
  const rows = BUILD_KINDS.map(() => new Array<number>(end - start + 1).fill(0));
  for (const d of days) {
    kindTotals(d.kinds).forEach((commits, k) => {
      rows[k]![dayOf(d.day) - start] = commits;
    });
  }
  return rows;
}

export type NoteItem = {
  title: string;
  pull: number | null;
  by: string | null;
  words?: string | null;
};

export type NoteGroup = { title: string; count: string; items: NoteItem[] };

const GROUP_WORDS: Record<string, [string, string, string]> = {
  Features: ["New", "feature", "features"],
  Fixes: ["Fixed", "fix", "fixes"],
  Performance: ["Faster", "change", "changes"],
};

/** The release notes as parts of a document, each item with who wrote its pull request. */
export function noteGroups(
  groups: readonly { title: string; items: readonly { text: string; pull: number | null }[] }[],
  release: Pick<HostedRelease, "pulls" | "people">,
  isYou: (person: ReleasePerson["person"]) => boolean,
): NoteGroup[] {
  const authors = new Map(release.pulls.map((p) => [p.number, p.author ?? null]));
  const people = new Map(
    release.people.flatMap((p) =>
      p.person.login ? [[p.person.login.toLowerCase(), p.person] as const] : [],
    ),
  );
  const by = (pull: number | null) => {
    const login = pull === null ? null : authors.get(pull);
    if (!login) return null;
    const person = people.get(login.toLowerCase());
    if (!person) return `@${login}`;
    return isYou(person) ? "you" : person.name;
  };
  return groups.map((g) => {
    const [title, one, more] = GROUP_WORDS[g.title] ?? [g.title, "commit", "commits"];
    return {
      title,
      count: many(g.items.length, one, more),
      items: g.items.map((i) => ({ title: titleOf(i.text), pull: i.pull, by: by(i.pull) })),
    };
  });
}

/** The folders a release changed most: its Areas joined by their first folder. */
export function changedFolders(areas: readonly ReleaseArea[]): { name: string; commits: number }[] {
  const by = new Map<string, number>();
  for (const a of areas) {
    const name = a.folder.split("/")[0] || "the root";
    by.set(name, (by.get(name) ?? 0) + a.commits);
  }
  return [...by]
    .map(([name, commits]) => ({ name, commits }))
    .sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name))
    .slice(0, 6);
}

/** The notes Markdown as groups of plain items: each `### Title` with its `- item` lines, links reduced to their words, the commit link and author dropped and the pull request kept as a number. */
export function notesOf(
  markdown: string,
): { title: string; items: { text: string; pull: number | null }[] }[] {
  const out: { title: string; items: { text: string; pull: number | null }[] }[] = [];
  for (const line of markdown.split("\n")) {
    if (line.startsWith("### ")) out.push({ title: line.slice(4).trim(), items: [] });
    else if (line.startsWith("- ") && out.length > 0) {
      const raw = line.slice(2);
      const pr = /\[#(\d+)\]\([^)]*\)|#(\d+)/.exec(raw);
      const text = raw
        .replace(/\s*\(\[[0-9a-f]{7,40}\]\([^)]*\)\)\s*$/, "")
        .replace(/\s*\([0-9a-f]{7,40}\)\s*$/, "")
        .replace(/\s*\((?:\[#\d+\]\([^)]*\)|#\d+)\)( by @[\w-]+(\[bot\])?)?/g, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\\([\\*_<[\]~])/g, "$1");
      out.at(-1)?.items.push({ text, pull: pr ? Number(pr[1] ?? pr[2]) : null });
    }
  }
  return out.filter((g) => g.items.length > 0 && !/^thank/i.test(g.title));
}
