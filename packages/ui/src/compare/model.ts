import { reportSource, type Affiliation, type DataSource, type Dependencies, type Lookup, type MonthCount, type Report, type Responses, type Vitals, type VitalsStatus } from "@commitscape/data";
import { sectionOf, type Answer } from "../data";
import { compact, date, duration, grouped, many } from "../format";
import { hours } from "../profile/view";

export type CompareEntry = { name: string; source: DataSource | null; lookup?: Lookup; href?: string | null };

export const VITALS = "/api/vitals";
export const AFFILIATION = "/api/affiliation";
export const RESPONSES = "/api/responses";
export const DEPS = "/api/deps";
export const COMPARED = [VITALS, AFFILIATION, RESPONSES, DEPS] as const;

export const READING = "Reading it…";
export const ASKING = "Asking GitHub…";
export const NOT_ASKED = "GitHub was not asked";
export const NOT_HELD = "Not in this Report";

export type Got<T> = { state: "loading" } | { state: "gathering" } | { state: "missing" } | { state: "error"; error: string } | { state: "ok"; data: T };

export type Column = { absent: string | null; reading?: boolean; vitals: Got<Vitals>; affiliation: Got<Affiliation>; responses: Got<Responses>; deps?: Got<Dependencies> };

export type Cell = { kind: "loading" } | { kind: "note"; words: string } | { kind: "value"; text: string; sub?: string; n: number | null; months?: MonthCount[] };

export type Better = "higher" | "lower" | null;

export type CompareRow = { key: string; label: string; about: string; better: Better; cells: Cell[]; strongest: number[] };

/** What one asked answer says, for a column: still loading, gathering, missing (a null answer counts as missing), failed, or its data. */
export function gotOf<T>(answer: Answer<T> | undefined): Got<T> {
  if (!answer) return { state: "loading" };
  const s = sectionOf(answer);
  if (s.gathering) return { state: "gathering" };
  if (s.error) return { state: "error", error: s.error };
  if (s.missing || s.data === null || s.data === undefined) return { state: "missing" };
  return { state: "ok", data: s.data };
}

/** Whether a repository's Build is still on its way, so a Section its first, quick Report lacks is still being read. */
export function isReading(lookup: Lookup | undefined): boolean {
  return lookup?.build?.state === "queued" || lookup?.build?.state === "running";
}

/** Why a repository has no column of numbers yet: not found, private, a failed Build, or being read. */
export function absentOf(lookup: Lookup | undefined): string {
  if (!lookup) return NOT_HELD;
  if (lookup.status === "not_found") return "Not found";
  if (lookup.status === "private") return "Private: the Site may not read it";
  if (lookup.build?.state === "failed" && lookup.build.reason) return lookup.build.reason === "paused" ? "Builds are paused" : "Could not be read";
  return READING;
}

const STATUS_WORDS: Record<VitalsStatus, string> = { active: "Active", quiet: "Quiet", abandoned: "No commits in a year", archived: "Archived" };
const STATUS_RANK: Record<VitalsStatus, number> = { active: 3, quiet: 2, abandoned: 1, archived: 0 };

/** A repository's Status: the history's, with GitHub's word that it is archived over it, as `Vitals::archived` does. */
export function statusOf(vitals: Vitals, responses: Responses | null): VitalsStatus {
  return responses?.archived ? "archived" : vitals.status;
}

/** Commits in the last twelve of the 24 months. */
export function lastYearCommits(months: MonthCount[]): number {
  return months.slice(-12).reduce((n, m) => n + m.commits, 0);
}

/** The columns holding the strongest number of a row: none when fewer than two are known or all known ones are equal. */
export function strongest(cells: Cell[], better: Better): number[] {
  if (!better) return [];
  const known = cells.flatMap((c, i) => (c.kind === "value" && c.n !== null ? [{ i, n: c.n }] : []));
  if (known.length < 2) return [];
  const best = better === "higher" ? Math.max(...known.map((k) => k.n)) : Math.min(...known.map((k) => k.n));
  if (known.every((k) => k.n === best)) return [];
  return known.filter((k) => k.n === best).map((k) => k.i);
}

const percent = (n: number) => `${Math.round(n * 100)}%`;

type Spec = { key: string; label: string; about: string; better: Better; from: "vitals" | "affiliation" | "responses" | "deps"; cell: (c: Column) => Cell };

const fromVitals = (c: Column, f: (v: Vitals) => Cell): Cell => (c.vitals.state === "ok" ? f(c.vitals.data) : waiting(c.vitals, c.reading ? READING : NOT_HELD));
const fromAffiliation = (c: Column, f: (a: Affiliation) => Cell): Cell => (c.affiliation.state === "ok" ? f(c.affiliation.data) : waiting(c.affiliation, c.reading ? READING : NOT_HELD));
const fromResponses = (c: Column, f: (r: Responses) => Cell): Cell => (c.responses.state === "ok" ? f(c.responses.data) : waiting(c.responses, NOT_ASKED));

const fromDeps = (c: Column, f: (d: Dependencies) => Cell): Cell => (c.deps?.state === "ok" ? f(c.deps.data) : waiting(c.deps ?? { state: "missing" }, NOT_HELD));

/** The dependencies that need a look, as the Dependencies screen flags them: retired, abandoned or kept by one person. */
export function depsToActOn(d: Dependencies): { act: number; of: number } {
  const of = d.lists?.packages?.total ?? d.packages.length;
  return { act: d.packages.filter((p) => p.status === "retired" || p.status === "abandoned" || p.status === "one_person").length, of };
}

function waiting(got: Got<unknown>, missing: string): Cell {
  if (got.state === "loading") return { kind: "loading" };
  if (got.state === "gathering") return { kind: "note", words: ASKING };
  if (got.state === "error") return { kind: "note", words: got.error };
  return { kind: "note", words: missing };
}

function median(h: number | null, done: number, of: number, verb: string, none: string): Cell {
  if (h === null) return { kind: "value", text: "—", sub: of === 0 ? none : `${grouped(done)} of ${grouped(of)} ${verb}`, n: null };
  return { kind: "value", text: hours(h), sub: `typical, ${grouped(done)} of ${grouped(of)} ${verb}`, n: h };
}

const SPECS: Spec[] = [
  {
    key: "status",
    label: "Status",
    about: "Active with a Maintainer, Quiet with a commit in the last year but no Maintainer, else no commits in a year; Archived when GitHub says so.",
    better: "higher",
    from: "vitals",
    cell: (c) =>
      fromVitals(c, (v) => {
        const status = statusOf(v, c.responses.state === "ok" ? c.responses.data : null);
        return { kind: "value", text: STATUS_WORDS[status], sub: v.last_commit === null ? "no commits" : `last commit ${date(v.last_commit)}`, n: STATUS_RANK[status] };
      }),
  },
  {
    key: "stars",
    label: "Stars",
    about: "GitHub stars: how many people follow it, not how well it is kept, so not ranked.",
    better: null,
    from: "responses",
    cell: (c) => fromResponses(c, (r) => ({ kind: "value", text: grouped(r.stars), n: r.stars })),
  },
  {
    key: "maintainers",
    label: "Maintainers",
    about: "People with at least 3 commits in the last 90 days.",
    better: "higher",
    from: "vitals",
    cell: (c) =>
      fromVitals(c, (v) => {
        const names = v.maintainers.slice(0, 3).map((m) => m.person.login ?? m.person.name);
        const more = v.maintainers.length - names.length;
        return { kind: "value", text: grouped(v.maintainers.length), sub: names.length === 0 ? "nobody in 90 days" : `${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}`, n: v.maintainers.length };
      }),
  },
  {
    key: "bus",
    label: "Bus Factor",
    about: "The fewest people who made half the last year's commits.",
    better: "higher",
    from: "vitals",
    cell: (c) => fromVitals(c, (v) => (v.bus_factor === null ? { kind: "value", text: "—", sub: "no commits in a year", n: null } : { kind: "value", text: grouped(v.bus_factor), n: v.bus_factor })),
  },
  {
    key: "releases",
    label: "Release rhythm",
    about: "Release events in the last year (stable tags of the main family; tags less than 24 hours apart count once), the typical gap between them, and how long since the last.",
    better: "higher",
    from: "vitals",
    cell: (c) =>
      fromVitals(c, ({ releases: r }) => {
        if (r.since_last_days === null) return { kind: "value", text: "No releases", n: 0 };
        const parts = [r.typical_gap_days === null ? null : `about every ${duration(r.typical_gap_days)}`, `last ${duration(r.since_last_days)} ago`].filter(Boolean);
        return { kind: "value", text: `${grouped(r.in_year)} in a year`, sub: parts.join(" · "), n: r.in_year };
      }),
  },
  {
    key: "issues",
    label: "Issues answered in",
    about: "The median time to a first comment by someone else, over the last 100 issues.",
    better: "lower",
    from: "responses",
    cell: (c) => fromResponses(c, (r) => median(r.issues.typical_hours, r.issues.answered, r.issues.asked, "answered", "no issues")),
  },
  {
    key: "reviews",
    label: "Pull requests reviewed in",
    about: "The median time to a first review or comment by someone else, over the last 100 pull requests.",
    better: "lower",
    from: "responses",
    cell: (c) => fromResponses(c, (r) => median(r.pulls.typical_review_hours, r.pulls.reviewed, r.pulls.opened, "reviewed", "no pull requests")),
  },
  {
    key: "merges",
    label: "Pull requests merged in",
    about: "The median time from opening to merging, over the last 100 pull requests.",
    better: "lower",
    from: "responses",
    cell: (c) => fromResponses(c, (r) => median(r.pulls.typical_merge_hours, r.pulls.merged, r.pulls.opened, "merged", "no pull requests")),
  },
  {
    key: "old",
    label: "Code older than a year",
    about: "The share of Source lines in files whose Code Age is more than a year.",
    better: null,
    from: "vitals",
    cell: (c) =>
      fromVitals(c, (v) => (v.older_than_year === null ? { kind: "value", text: "—", sub: "no Source lines", n: null } : { kind: "value", text: percent(v.older_than_year), sub: `of ${v.code_lines >= 10_000 ? `${compact(v.code_lines)} lines` : many(v.code_lines, "line", "lines")}`, n: v.older_than_year })),
  },
  {
    key: "concentration",
    label: "Where the changes go",
    about: "The share of the last year's changes to code files that the busiest 20% of them took. Near 20% the work is spread out; near 100% a few files take nearly all of it.",
    better: null,
    from: "vitals",
    cell: (c) =>
      fromVitals(c, (v) => {
        const k = (v as Partial<Vitals>).concentration;
        if (k === undefined) return { kind: "note", words: NOT_HELD };
        if (k === null) return { kind: "value", text: "—", sub: "no code changed in a year", n: null };
        return { kind: "value", text: percent(k.share), sub: `of ${grouped(k.changes)} changes went to ${many(k.files, "file", "files")}`, n: k.share };
      }),
  },
  {
    key: "gone",
    label: "Code whose owners are gone",
    about: "The share of code lines whose main owner (most commits on the file) has had no commit in a year. Quiet owners (no commit in 180 days) are named under it.",
    better: "lower",
    from: "vitals",
    cell: (c) =>
      fromVitals(c, (v) => {
        const k = (v as Partial<Vitals>).knowledge;
        if (k === undefined) return { kind: "note", words: NOT_HELD };
        if (k.lines === 0) return { kind: "value", text: "—", sub: "no code lines", n: null };
        return { kind: "value", text: percent(k.gone_share), sub: `${percent(k.quiet_share)} quiet · ${percent(k.active_share)} Active`, n: k.gone_share };
      }),
  },
  {
    key: "deps",
    label: "Dependencies to act on",
    about: "Dependencies whose project is retired, abandoned or kept by one person.",
    better: "lower",
    from: "deps",
    cell: (c) =>
      fromDeps(c, (d) => {
        const { act, of } = depsToActOn(d);
        if (of === 0) return { kind: "value", text: "—", sub: "no dependencies found", n: null };
        return { kind: "value", text: grouped(act), sub: `of ${many(of, "dependency", "dependencies")}`, n: act };
      }),
  },
  {
    key: "work",
    label: "Who does the work",
    about: "By the address each person used most in the last year: company-led when one company's domain made half the commits.",
    better: null,
    from: "affiliation",
    cell: (c) =>
      fromAffiliation(c, (a) => {
        const top = a.domains[0];
        if (a.lead) return { kind: "value", text: `company-led (${a.lead})`, sub: top ? `${percent(top.share)} of ${grouped(a.commits)} commits` : undefined, n: null };
        const sub = a.commits === 0 ? "no commits in a year" : top ? `largest: ${top.domain}, ${percent(top.share)}` : `${percent(a.personal_commits / a.commits)} from personal addresses`;
        return { kind: "value", text: "community", sub, n: null };
      }),
  },
  {
    key: "trend",
    label: "Activity",
    about: "Commits each month over the last 24 months.",
    better: "higher",
    from: "vitals",
    cell: (c) =>
      fromVitals(c, (v) => {
        const n = lastYearCommits(v.months);
        return { kind: "value", text: `${grouped(n)} ${n === 1 ? "commit" : "commits"}`, sub: "in the last 12 months", n, months: v.months };
      }),
  },
];

/** Every row of a comparison, one cell per column, with the columns holding each row's strongest number. */
export function rowsOf(columns: Column[]): CompareRow[] {
  return SPECS.map((s) => {
    const cells = columns.map((c): Cell => (c.absent ? { kind: "note", words: c.absent } : s.cell(c)));
    return { key: s.key, label: s.label, about: s.about, better: s.better, cells, strongest: strongest(cells, s.better) };
  });
}

/** A Shared compare bundle's Reports as columns, each read through its own in-memory Data Source. */
export function compareEntries(reports: Report[], id: string): CompareEntry[] {
  return reports.map((r, i) => ({ name: r.meta.name, source: reportSource(r, `${id}:${i}`), href: /^[\w.-]+\/[\w.-]+$/.test(r.meta.name) ? `/gh/${r.meta.name}` : null }));
}
