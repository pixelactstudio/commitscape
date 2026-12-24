import {
  pullOf,
  type CommitDetail,
  type CommitFacts,
  type CommitPatch,
  type CommitQuery,
  type CommitRow,
  type HostedReleases,
  type Meta,
  type PullHeader,
} from "@commitscape/data";
import { dayAt, grouped, many } from "../format";
import type { Route } from "../route";
import { clock, DAY, KIND_WORDS } from "./stream";

export const LIST_PAGE = 100;
export const LIST_MORE = 200;

/** What the Commit List is asked for: the whole history, narrowed by the address. Merge Commits stay out unless words are searched, and only the Mainline unless every branch is asked for. */
export function commitQueryOf(route: Route): CommitQuery {
  const asked = route.q?.trim() || undefined;
  return {
    q: asked,
    person: route.who ?? route.person,
    kind: route.kind === undefined ? undefined : Number(route.kind),
    scope: route.scope,
    from: route.from === undefined ? undefined : route.from * DAY,
    to: route.to === undefined ? undefined : (route.to + 1) * DAY - 1,
    since: route.since,
    until: route.until,
    weekday: route.weekday,
    hour: route.hour,
    merges: route.merges === "in" || asked ? undefined : 0,
    mainline: route.branches === "all" ? undefined : 1,
    under: route.under ?? folderOf(route.folder),
    limit: LIST_PAGE,
  };
}

const folderOf = (folder: string | undefined) =>
  folder && folder !== "/" ? (folder.endsWith("/") ? folder : `${folder}/`) : undefined;

export const filteredOf = (route: Route): boolean =>
  !!route.q?.trim() ||
  [
    route.who ?? route.person,
    route.kind,
    route.scope,
    route.from,
    route.to,
    route.since,
    route.until,
    route.weekday,
    route.hour,
    route.under ?? folderOf(route.folder),
    route.tag,
  ].some((v) => v !== undefined);

export const WINDOW_SPANS: Record<string, { seconds: number; words: string }> = {
  "30d": { seconds: 30 * DAY, words: "30 days" },
  "90d": { seconds: 90 * DAY, words: "90 days" },
  "1y": { seconds: 365 * DAY, words: "12 months" },
};

/** The commits of one Window on the Mainline, asked only for their number. */
export function windowQueryOf(window: string, meta: Meta): CommitQuery | null {
  const span = WINDOW_SPANS[window];
  if (!span) return null;
  return {
    from: meta.anchor - span.seconds,
    to: meta.anchor,
    mainline: 1,
    merges: 0,
    limit: 1,
  };
}

/** A subject without the pull request it names, and that pull request. */
export function titleOf(subject: string): { title: string; pull: number | null } {
  const pull = pullOf(subject);
  const title = pull === null ? subject : subject.replace(/\s*\(#\d+\)\s*$/, "");
  return { title: title || "(no subject)", pull };
}

export function kindWord(kind: string | undefined): string {
  const known = KIND_WORDS[kind ?? "other"];
  if (known) return known.label;
  return kind ? `${kind[0]?.toUpperCase()}${kind.slice(1)}` : "Other";
}

/** "Fix in render": the Commit Kind, and the Commit Scope when the message names one. */
export const kindLine = (kind: string | undefined, scope: string | null | undefined): string =>
  scope ? `${kindWord(kind)} in ${scope}` : kindWord(kind);

export type DayOfCommits = { day: number; rows: CommitRow[] };

/** The loaded commits a day at a time on the Report's clock, the newest day first. */
export function dayGroups(rows: readonly CommitRow[], offset = 0): DayOfCommits[] {
  const days = new Map<number, CommitRow[]>();
  for (const row of rows) {
    const day = dayAt(row.landed, offset);
    const held = days.get(day);
    if (held) held.push(row);
    else days.set(day, [row]);
  }
  return [...days].sort(([a], [b]) => b - a).map(([day, rows]) => ({ day, rows }));
}

const atDay = (day: number) => new Date(day * DAY * 1000);

const dayMonth = (day: number, today: number): string => {
  const d = atDay(day);
  const words = `${d.getUTCDate()} ${d.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" })}`;
  return d.getUTCFullYear() === atDay(today).getUTCFullYear()
    ? words
    : `${words} ${d.getUTCFullYear()}`;
};

/** How a day is headed: Today, Yesterday, or "Tuesday 8 December". */
export function dayTitle(day: number, today: number): string {
  if (day === today) return "Today";
  if (day === today - 1) return "Yesterday";
  const weekday = atDay(day).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  return `${weekday} ${dayMonth(day, today)}`;
}

export type Tag = { name: string; time: number };

/** The stable releases on the Mainline, oldest first. */
export function stableTags(releases: Pick<HostedReleases, "tags"> | null): Tag[] {
  return (releases?.tags ?? [])
    .filter((t) => t.version && t.mainline !== false && t.channel !== "pre-release")
    .map((t) => ({ name: t.name, time: t.time }))
    .sort((a, b) => a.time - b.time);
}

export const releaseAfter = (at: number, tags: readonly Tag[]): Tag | null =>
  tags.find((t) => t.time >= at) ?? null;

export type ReleaseNote = { words: string; tag: string | null };

/** What the head of a day says of the releases its commits are in; null when there is no release at all. */
export function dayRelease(
  rows: readonly Pick<CommitRow, "landed">[],
  tags: readonly Tag[],
): ReleaseNote | null {
  if (tags.length === 0 || rows.length === 0) return null;
  const newest = releaseAfter(rows[0]!.landed, tags);
  const oldest = releaseAfter(rows.at(-1)!.landed, tags);
  if (newest) return { words: "Released in ", tag: newest.name };
  if (oldest) return { words: "Partly released in ", tag: oldest.name };
  return { words: "Not released yet", tag: null };
}

/** The line under the count of commits: how many are of the Window, and what waits for a release. */
export function listSub({
  window,
  inWindow,
  waiting,
  today,
  released,
}: {
  window: string;
  inWindow: number | null;
  waiting: number | null;
  today: number;
  released: boolean;
}): string {
  const parts: string[] = [];
  const span = WINDOW_SPANS[window];
  if (span && inWindow !== null) parts.push(`${grouped(inWindow)} in ${span.words}.`);
  if (!released) parts.push("Nothing has been released yet.");
  else if (waiting === 0) parts.push("All of them are in a release.");
  else if (waiting !== null)
    parts.push(
      waiting === today
        ? `The ${grouped(waiting)} from today ${waiting === 1 ? "is" : "are"} not in a release yet.`
        : `${grouped(waiting)} ${waiting === 1 ? "is" : "are"} not in a release yet.`,
    );
  return parts.join(" ");
}

/** The headline of the list: how many commits people made, and how many Bots made beside them. */
export function listTitle(commits: number, people: number, bots = 0): string {
  const made = `${many(commits - bots, "commit", "commits")} by ${many(people, "person", "people")}`;
  return bots > 0 ? `${made}, ${grouped(bots)} by bots` : made;
}

const TRAILER = /^(co-authored-by|signed-off-by|reviewed-by|acked-by|tested-by|reported-by):\s*/i;
const LIST_LINE = /^\s*([-*•]|\d+[.)])\s/;

/** A commit's message under its subject as paragraphs, with its trailers taken out and the people who wrote it with the author. */
export function messageOf(message: string): { body: string[]; coauthors: string[] } {
  const lines = message.replace(/\r/g, "").split("\n").slice(1);
  const coauthors: string[] = [];
  const kept: string[] = [];
  for (const line of lines) {
    const trailer = TRAILER.exec(line);
    if (!trailer) kept.push(line);
    else if (trailer[1]?.toLowerCase() === "co-authored-by") {
      const name = line.slice(trailer[0].length).trim();
      if (name && !coauthors.includes(name)) coauthors.push(name);
    }
  }
  const body = kept
    .join("\n")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const parts = p.split("\n");
      return parts.some((l) => LIST_LINE.test(l)) ? parts.join("\n") : parts.join(" ");
    });
  return { body, coauthors };
}

export const toldByMessage = (subject: string): boolean => /^[a-z]+(\([^)]*\))?!?:/i.test(subject);

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

export const inWords = (n: number): string => NUMBERS[n] ?? grouped(n);

const SPANS: [number, string][] = [
  [365 * DAY, "year"],
  [30 * DAY, "month"],
  [DAY, "day"],
  [3600, "hour"],
  [60, "minute"],
];

/** A length of time in words: "45 minutes", "2 days". */
export function spanWords(seconds: number): string {
  for (const [size, unit] of SPANS)
    if (seconds >= size) return many(Math.floor(seconds / size), unit, `${unit}s`);
  return "less than a minute";
}

/** "Today, 09:48" or "8 December, 16:20" on the Report's clock. */
export function momentWords(at: number, offset: number, today: number): string {
  const day = dayAt(at, offset);
  const date = day === today ? "Today" : day === today - 1 ? "Yesterday" : dayMonth(day, today);
  return `${date}, ${clock(at, offset)}`;
}

export type JourneyStep = {
  key: string;
  state: "done" | "next";
  title: string;
  when: string;
};

/** A commit's way from being written to a release, as far as the Report knows it. */
export function journeyOf({
  at,
  offset,
  today,
  pull,
  released,
  tags,
  nameOf,
}: {
  at: number;
  offset: number;
  today: number;
  pull: PullHeader | null;
  released: string | null;
  tags: readonly Tag[];
  nameOf: (login: string) => string;
}): JourneyStep[] {
  const moment = (t: number) => momentWords(t, offset, today);
  const steps: JourneyStep[] = [
    { key: "written", state: "done", title: "Written", when: moment(at) },
  ];
  if (pull) {
    steps.push({
      key: "opened",
      state: "done",
      title: `Opened as #${pull.number}`,
      when:
        pull.createdAt > at ? `${spanWords(pull.createdAt - at)} later` : moment(pull.createdAt),
    });
    const approval = pull.reviews
      .flatMap((r) => (r.approvedAt === null ? [] : [{ login: r.login, at: r.approvedAt }]))
      .sort((a, b) => a.at - b.at)[0];
    if (approval)
      steps.push({
        key: "approved",
        state: "done",
        title: `Approved by ${nameOf(approval.login)}`,
        when: moment(approval.at),
      });
    if (pull.mergedAt !== null)
      steps.push({
        key: "merged",
        state: "done",
        title: pull.mergedBy ? `Merged by ${nameOf(pull.mergedBy)}` : "Merged",
        when: moment(pull.mergedAt),
      });
  }
  if (released) {
    const tag = tags.find((t) => t.name === released);
    steps.push({
      key: "released",
      state: "done",
      title: `Released in ${released}`,
      when: tag ? moment(tag.time) : "",
    });
  } else if (tags.length > 0) {
    const last = tags.at(-1)!;
    const ago = today - dayAt(last.time, offset);
    steps.push({
      key: "released",
      state: "next",
      title: "Not released yet",
      when: `${last.name} came out ${ago <= 0 ? "today" : ago === 1 ? "yesterday" : `${grouped(ago)} days ago`}`,
    });
  }
  return steps;
}

export type ChangedFile = {
  path: string;
  old: string | null;
  /** The name GitHub gives the file when it counts this path as the old one of a rename. */
  movedTo: string | null;
  /** GitHub's answer holds this file. */
  listed: boolean;
  change: CommitDetail["files"][number]["change"] | null;
  added: number | null;
  removed: number | null;
  patch: string | null;
  hotspot: boolean;
  churn: number;
};

/** A commit's files with what each source knows of them: the lines from GitHub, the Hotspots from the Report. GitHub names a file as it was then, the Report as it is now, so each is looked for under every path it lived at. Most changed first once the lines are known. */
export function changedFiles(
  detail: Pick<CommitDetail, "files" | "filesTotal"> | null,
  patch: CommitPatch | null,
  facts: CommitFacts | null,
): ChangedFile[] {
  const fact = new Map(facts?.files.map((f) => [f.path, f]));
  const lines = new Map(patch?.files.map((f) => [f.path, f]));
  const renamed = new Map(patch?.files.flatMap((f) => (f.old ? [[f.old, f.path] as const] : [])));
  const named = detail?.files.length ? detail.files : null;
  const used = new Set<string>();
  const changed = (path: string, known?: CommitDetail["files"][number]): ChangedFile => {
    const paths = [path, ...(known?.was ?? [])];
    const l = paths.map((p) => lines.get(p)).find((f) => f !== undefined);
    if (l) used.add(l.path);
    const silent = !!l && !l.patch && !l.old && l.added + l.removed === 0;
    return {
      path,
      old: l?.old ?? null,
      movedTo: l ? null : (paths.map((p) => renamed.get(p)).find((p) => p !== undefined) ?? null),
      listed: !!l,
      change: known?.change ?? null,
      added: !l || silent ? null : l.added,
      removed: !l || silent ? null : l.removed,
      patch: l?.patch ?? null,
      hotspot: fact.get(path)?.hotspot ?? false,
      churn: fact.get(path)?.churn ?? 0,
    };
  };
  const unnamed: readonly { path: string }[] = patch?.files.length
    ? patch.files
    : (facts?.files ?? []);
  const out = named
    ? named.map((f) => changed(f.path, f))
    : unnamed.map((f) => changed(f.path));
  if (named && detail && detail.filesTotal > named.length)
    for (const f of patch?.files ?? []) if (!used.has(f.path)) out.push(changed(f.path));
  return patch
    ? out.sort((a, b) => (b.added ?? 0) + (b.removed ?? 0) - ((a.added ?? 0) + (a.removed ?? 0)))
    : out;
}

/** Why there are no lines to draw for a file once GitHub has answered; `cut` says its answer stops before the commit's last file. */
export function whyNoLines(file: ChangedFile, cut: boolean): string {
  if (!file.listed) {
    if (file.movedTo)
      return `GitHub counts this as a rename to ${file.movedTo}, and sends its lines there.`;
    return cut
      ? "GitHub's answer stops before this file: it sends only so many files of one commit."
      : "GitHub does not list this file for this commit.";
  }
  if ((file.added ?? 0) + (file.removed ?? 0) > 0)
    return "GitHub leaves these lines out: the diff of this file, or of the whole commit, is over its size limit.";
  if (file.old) return `Renamed from ${file.old}. No line of text changed.`;
  return "No lines to show: the file is binary or empty, or only its mode changed.";
}

export const fileName = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

export type Worth = {
  key: "hotspots" | "test" | "after";
  watch: boolean;
  title: string;
  detail: string;
};

const capital = (s: string) => `${s[0]?.toUpperCase()}${s.slice(1)}`;

/** What is worth knowing of one commit, from written rules: the Hotspots it changes, whether a test came with it and what happened to its files since. */
export function worthKnowing(
  facts: CommitFacts | null,
  files: readonly ChangedFile[],
  committed: { at: number; merged: boolean },
  now: number,
): Worth[] {
  if (!facts) return [];
  const out: Worth[] = [];
  const hot = facts.files.filter((f) => f.hotspot).sort((a, b) => b.churn - a.churn);
  if (facts.hotspots > 0)
    out.push({
      key: "hotspots",
      watch: true,
      title: `It changes ${inWords(facts.hotspots)} ${facts.hotspots === 1 ? "Hotspot" : "Hotspots"}`,
      detail: `${hot
        .slice(0, 2)
        .map((f, i) =>
          i === 0
            ? `${fileName(f.path)} changed ${many(f.churn, "time", "times")} in 12 months`
            : `${fileName(f.path)} ${many(f.churn, "time", "times")}`,
        )
        .join(", ")}.`,
    });
  if (facts.test === "with") {
    const test = facts.files.find((f) => f.role === "test");
    const added = test ? files.find((f) => f.path === test.path)?.added : null;
    out.push({
      key: "test",
      watch: false,
      title: "Its test came with it",
      detail: !test
        ? "A test file changed too."
        : added
          ? `${fileName(test.path)} has ${many(added, "new line", "new lines")}.`
          : `${fileName(test.path)} changed with it.`,
    });
  } else if (facts.test === "without")
    out.push({
      key: "test",
      watch: false,
      title: "No test came with it",
      detail: "Code changed and no test file did.",
    });
  out.push(
    facts.after_total === 0
      ? {
          key: "after",
          watch: false,
          title: "Nothing has changed these files since",
          detail: `It was ${committed.merged ? "merged" : "committed"} ${spanWords(Math.max(0, now - committed.at))} ago.`,
        }
      : {
          key: "after",
          watch: false,
          title: `${capital(inWords(facts.after_total))} ${facts.after_total === 1 ? "commit has" : "commits have"} changed these files since`,
          detail: `The newest: ${titleOf(facts.after[0]?.subject ?? "").title}`,
        },
  );
  return out;
}
