import {
  reportSource,
  type Affiliation,
  type DataSource,
  type Lookup,
  type MonthCount,
  type PullCycle,
  type Report,
  type Responses,
  type Signals,
  type Vitals,
  type VitalsStatus,
} from "@commitscape/data";
import { sectionOf, type Answer } from "../data";
import { compact, duration, grouped } from "../format";
import { countAt, missing } from "../signals/model";

export type CompareEntry = {
  name: string;
  source: DataSource | null;
  lookup?: Lookup;
  href?: string | null;
  cycle?: () => Promise<PullCycle>;
};

export const VITALS = "/api/vitals";
export const AFFILIATION = "/api/affiliation";
export const RESPONSES = "/api/responses";
export const SIGNALS = "/api/signals";
export const COMPARED = [VITALS, AFFILIATION, RESPONSES, SIGNALS] as const;

export const READING = "Reading it…";
export const ASKING = "Asking GitHub…";
export const NOT_ASKED = "GitHub was not asked";
export const NOT_HELD = "Not in this Report";

export type Got<T> =
  | { state: "loading" }
  | { state: "gathering" }
  | { state: "missing" }
  | { state: "error"; error: string }
  | { state: "ok"; data: T };

export type Column = {
  absent: string | null;
  reading?: boolean;
  vitals: Got<Vitals>;
  affiliation: Got<Affiliation>;
  responses: Got<Responses>;
  cycle?: Got<PullCycle>;
  signals?: Got<Signals>;
};

export type Cell =
  | { kind: "loading" }
  | { kind: "note"; words: string }
  | { kind: "value"; text: string; aux?: string; n: number | null };

export type Scale = "max" | "share" | "none";

export type Measure = {
  key: string;
  label: string;
  about: string;
  scale: Scale;
  flag?: "gone";
  cells: Cell[];
};

export type MeasureGroup = { title: string; measures: Measure[] };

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
  if (lookup.build?.state === "failed" && lookup.build.reason)
    return lookup.build.reason === "paused" ? "Builds are paused" : "Could not be read";
  return READING;
}

/** A repository's Status: the history's, with GitHub's word that it is archived over it, as `Vitals::archived` does. */
export function statusOf(vitals: Vitals, responses: Responses | null): VitalsStatus {
  return responses?.archived ? "archived" : vitals.status;
}

/** Commits in the last twelve of the 24 months. */
export function lastYearCommits(months: MonthCount[]): number {
  return months.slice(-12).reduce((n, m) => n + m.commits, 0);
}

/** Commits or people in the Window's months: the last one, three, twelve or all 24 of them; 90 days reads the Vitals' own count. */
export function inWindow(
  vitals: Vitals,
  months: number,
  measure: "commits" | "people" = "commits",
): number {
  if (months === 3 && measure === "commits") return vitals.trend.commits;
  if (months === 3) return vitals.trend.people;
  const last = vitals.months.slice(-months);
  return measure === "commits"
    ? last.reduce((n, m) => n + m.commits, 0)
    : Math.max(0, ...last.map((m) => m.people));
}

/** A duration in hours as "40 min", "19 h" or "3 days". */
export function hours(h: number): string {
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} days`;
}

const percent = (n: number) => `${Math.round(n * 100)}%`;

const fromVitals = (c: Column, f: (v: Vitals) => Cell): Cell =>
  c.vitals.state === "ok" ? f(c.vitals.data) : waiting(c.vitals, c.reading ? READING : NOT_HELD);
const fromAffiliation = (c: Column, f: (a: Affiliation) => Cell): Cell =>
  c.affiliation.state === "ok"
    ? f(c.affiliation.data)
    : waiting(c.affiliation, c.reading ? READING : NOT_HELD);
const fromCycle = (c: Column, f: (p: PullCycle) => Cell): Cell =>
  c.cycle?.state === "ok" ? f(c.cycle.data) : waiting(c.cycle ?? { state: "missing" }, NOT_HELD);
const stage = (p: PullCycle, id: string): Cell => {
  const s = p.stages.find((x) => x.stage === id);
  if (p.merged === 0) return none("none merged");
  if (!s || s.n === 0 || s.median === null) return none("unknown");
  return timed(s.median / 3600, `${grouped(s.n)} of ${grouped(p.merged)}`);
};
const fromResponses = (c: Column, f: (r: Responses) => Cell): Cell =>
  c.responses.state === "ok" ? f(c.responses.data) : waiting(c.responses, NOT_ASKED);

function waiting(got: Got<unknown>, absent: string): Cell {
  if (got.state === "loading") return { kind: "loading" };
  if (got.state === "gathering") return { kind: "note", words: ASKING };
  if (got.state === "error") return { kind: "note", words: got.error };
  return { kind: "note", words: absent };
}

const fromSignals = (c: Column, f: (s: Signals) => Cell): Cell =>
  c.signals?.state === "ok"
    ? f(c.signals.data)
    : waiting(c.signals ?? { state: "missing" }, NOT_ASKED);

const YEAR = 365 * 86_400;

/** Stars or forks now, with how many came in the last year when GitHub listed them. */
export function grewBy(s: Signals, which: "stars" | "forks"): Cell {
  const line = s[which];
  if (!line) return { kind: "note", words: missing(s, which) ?? NOT_ASKED };
  const before = countAt(line.points, s.read_at - YEAR);
  return {
    kind: "value",
    text: grouped(line.total),
    aux: `${grouped(Math.max(0, line.total - before))} in a year`,
    n: line.total,
  };
}

const none = (aux?: string): Cell => ({ kind: "value", text: "–", aux, n: null });
const count = (n: number | null, aux?: string): Cell =>
  n === null ? none(aux) : { kind: "value", text: grouped(n), aux, n };
const share = (n: number | null, aux?: string): Cell =>
  n === null ? none(aux) : { kind: "value", text: percent(n), aux, n };
const days = (n: number | null, aux?: string): Cell =>
  n === null ? none(aux) : { kind: "value", text: duration(n), aux, n };
const timed = (h: number | null, aux?: string): Cell =>
  h === null ? none(aux) : { kind: "value", text: hours(h), aux, n: h };

type Spec = {
  key: string;
  label: string;
  about: string;
  scale: Scale;
  flag?: "gone";
  cell: (c: Column, first: boolean) => Cell;
};

const GROUPS: { title: string; specs: Spec[]; when?: (columns: Column[]) => boolean }[] = [
  {
    title: "Is it kept?",
    specs: [
      {
        key: "maintainers",
        label: "Maintainers",
        about: "People with at least 3 commits in the last 90 days.",
        scale: "max",
        cell: (c) => fromVitals(c, (v) => count(v.maintainers.length)),
      },
      {
        key: "bus",
        label: "Bus Factor",
        about: "The fewest people who made half the last year's commits.",
        scale: "max",
        cell: (c) =>
          fromVitals(c, (v) =>
            count(v.bus_factor, v.bus_factor === null ? "no commits in a year" : undefined),
          ),
      },
      {
        key: "people",
        label: "People in 90 days",
        about: "Everyone with a commit in the last 90 days.",
        scale: "max",
        cell: (c) => fromVitals(c, (v) => count(v.trend.people)),
      },
      {
        key: "concentration",
        label: "Busiest 20% of files take",
        about:
          "The share of the last year's changes to code files that the busiest 20% of them took.",
        scale: "share",
        cell: (c, first) =>
          fromVitals(c, (v) => {
            const k = (v as Partial<Vitals>).concentration;
            if (k === undefined) return { kind: "note", words: NOT_HELD };
            return share(
              k?.share ?? null,
              k ? (first ? "of changes" : undefined) : "no code changed",
            );
          }),
      },
    ],
  },
  {
    title: "Who holds the code",
    specs: [
      {
        key: "lines",
        label: "Code lines",
        about: "Lines of Source at HEAD.",
        scale: "max",
        cell: (c) =>
          fromVitals(c, (v) => ({ kind: "value", text: compact(v.code_lines), n: v.code_lines })),
      },
      {
        key: "old",
        label: "Older than a year",
        about: "The share of Source lines in files whose Code Age is more than a year.",
        scale: "share",
        cell: (c) => fromVitals(c, (v) => share(v.older_than_year)),
      },
      {
        key: "gone",
        label: "Main owner Gone",
        about: "The share of code lines whose main owner has had no commit in a year.",
        scale: "share",
        flag: "gone",
        cell: (c, first) =>
          fromVitals(c, (v) => {
            const k = (v as Partial<Vitals>).knowledge;
            if (k === undefined) return { kind: "note", words: NOT_HELD };
            return k.lines === 0
              ? none("no code lines")
              : share(k.gone_share, first ? "of code lines" : undefined);
          }),
      },
      {
        key: "work",
        label: "Affiliation",
        about:
          "By the address each person used most in the last year: company-led when one company's domain made half the commits.",
        scale: "none",
        cell: (c) =>
          fromAffiliation(c, (a) => {
            const top = a.domains[0];
            if (a.commits === 0) return none("no commits in a year");
            if (a.lead)
              return {
                kind: "value",
                text: `Company-led, ${a.lead}${top ? ` ${percent(top.share)}` : ""}`,
                n: null,
              };
            if (a.domains.length === 0)
              return {
                kind: "value",
                text: "Community",
                aux: `${percent(a.personal_commits / a.commits)} from personal addresses`,
                n: null,
              };
            return {
              kind: "value",
              text: `Community, ${a.domains.length === 1 ? "1 domain" : `${grouped(a.domains.length)} domains`}`,
              n: null,
            };
          }),
      },
      {
        key: "elephant",
        label: "Elephant Factor",
        about:
          "The fewest companies (email domains) whose people made half of the last year's commits from company addresses. Personal addresses and commits with no address are left out.",
        scale: "max",
        cell: (c, first) =>
          fromAffiliation(c, (a) => {
            const e = (a as Partial<Affiliation>).elephant;
            if (e === undefined) return { kind: "note", words: NOT_HELD };
            if (e === null) return none("no company addresses");
            return count(
              e,
              `${percent(a.elephant_left_out)} ${first ? "of commits left out" : "left out"}`,
            );
          }),
      },
    ],
  },
  {
    title: "How it ships",
    specs: [
      {
        key: "releases",
        label: "Release events in a year",
        about:
          "Stable tags of the main family in the last year; tags less than 24 hours apart count once.",
        scale: "max",
        cell: (c) => fromVitals(c, (v) => count(v.releases.in_year)),
      },
      {
        key: "gap",
        label: "Typical gap",
        about: "The typical time between two release events.",
        scale: "max",
        cell: (c) =>
          fromVitals(c, (v) =>
            days(
              v.releases.typical_gap_days,
              v.releases.typical_gap_days === null ? "no releases" : undefined,
            ),
          ),
      },
      {
        key: "since",
        label: "Since the last",
        about: "How long since the last release event.",
        scale: "max",
        cell: (c) =>
          fromVitals(c, (v) =>
            days(
              v.releases.since_last_days,
              v.releases.since_last_days === null ? "no releases" : undefined,
            ),
          ),
      },
    ],
  },
  {
    title: "How it answers",
    specs: [
      {
        key: "issues",
        label: "Issues answered",
        about:
          "The share of the last 100 issues with a first comment by someone else, and the typical time to it.",
        scale: "share",
        cell: (c) =>
          fromResponses(c, (r) =>
            r.issues.asked === 0
              ? none("no issues")
              : share(
                  r.issues.answered / r.issues.asked,
                  r.issues.typical_hours === null
                    ? undefined
                    : `in ${hours(r.issues.typical_hours)}`,
                ),
          ),
      },
      {
        key: "reviews",
        label: "Pull requests, first review",
        about:
          "The typical time to a first review or comment by someone else, over the last 100 pull requests.",
        scale: "max",
        cell: (c) =>
          fromResponses(c, (r) =>
            timed(
              r.pulls.typical_review_hours,
              r.pulls.opened === 0 ? "no pull requests" : undefined,
            ),
          ),
      },
      {
        key: "merges",
        label: "Pull requests, to merge",
        about: "The typical time from opening to merging, over the last 100 pull requests.",
        scale: "max",
        cell: (c) =>
          fromResponses(c, (r) =>
            timed(
              r.pulls.typical_merge_hours,
              r.pulls.opened === 0 ? "no pull requests" : undefined,
            ),
          ),
      },
    ],
  },
  {
    title: "How it merges",
    when: (columns) => columns.some((c) => c.cycle !== undefined),
    specs: (
      [
        [
          "coding",
          "First commit to open",
          "The median time from a pull request's first commit to opening it, over the pull requests merged in the last year.",
        ],
        [
          "pickup",
          "Open to first review",
          "The median time from opening to the first review by someone else, over the pull requests merged in the last year.",
        ],
        [
          "review",
          "First review to approval",
          "The median time from the first review to the first approval, over the pull requests merged in the last year.",
        ],
        [
          "merge",
          "Approval to merge",
          "The median time from the first approval to the merge, over the pull requests merged in the last year.",
        ],
      ] as const
    ).map(([key, label, about]): Spec => ({
      key: `cycle-${key}`,
      label,
      about,
      scale: "max",
      cell: (c) => fromCycle(c, (p) => stage(p, key)),
    })),
  },
];

GROUPS.push({
  title: "What others say",
  specs: [
    {
      key: "stars",
      label: "Stars",
      about: "Stars on GitHub now, and how many came in the last year by GitHub's list of them.",
      scale: "max",
      cell: (c) => fromSignals(c, (s) => grewBy(s, "stars")),
    },
    {
      key: "forks",
      label: "Forks",
      about: "Forks on GitHub now, and how many were made in the last year.",
      scale: "max",
      cell: (c) => fromSignals(c, (s) => grewBy(s, "forks")),
    },
    {
      key: "scorecard",
      label: "OpenSSF Scorecard",
      about: "The repository's OpenSSF Scorecard score out of 10, and when it was scored.",
      scale: "max",
      cell: (c) =>
        fromSignals(c, (s) =>
          s.scorecard
            ? {
                kind: "value",
                text: s.scorecard.score.toFixed(1),
                aux: s.scorecard.date,
                n: s.scorecard.score,
              }
            : { kind: "note", words: "Not scored" },
        ),
    },
    {
      key: "used",
      label: "Used by",
      about: "Packages that depend on the packages it publishes, by deps.dev.",
      scale: "max",
      cell: (c) =>
        fromSignals(c, (s) =>
          s.dependents === null
            ? { kind: "note", words: missing(s, "dependents") ?? NOT_ASKED }
            : s.dependents.length === 0
              ? none("no published package")
              : count(s.dependents.reduce((n, p) => n + p.total, 0)),
        ),
    },
  ],
});

/** Every measure of a comparison in its group, one cell per column; a column without numbers says why in each. */
export function measuresOf(columns: Column[]): MeasureGroup[] {
  return GROUPS.filter((g) => !g.when || g.when(columns)).map((g) => ({
    title: g.title,
    measures: g.specs.map((s) => ({
      key: s.key,
      label: s.label,
      about: s.about,
      scale: s.scale,
      flag: s.flag,
      cells: columns.map((c, i): Cell =>
        c.absent ? { kind: "note", words: c.absent } : s.cell(c, i === 0),
      ),
    })),
  }));
}

/** How full a cell's Meter is: against the largest of its row, or against 100% for a share; null for none. */
export function fillOf(measure: Measure, i: number): number | null {
  const cell = measure.cells[i];
  if (measure.scale === "none" || cell?.kind !== "value" || cell.n === null) return null;
  if (measure.scale === "share") return Math.max(0, Math.min(1, cell.n));
  const top = Math.max(
    0,
    ...measure.cells.map((c) => (c.kind === "value" && c.n !== null ? c.n : 0)),
  );
  return top > 0 ? cell.n / top : 0;
}

/** A Shared compare bundle's Reports as columns, each read through its own in-memory Data Source. */
export function compareEntries(reports: Report[], id: string): CompareEntry[] {
  return reports.map((r, i) => ({
    name: r.meta.name,
    source: reportSource(r, `${id}:${i}`),
    href: /^[\w.-]+\/[\w.-]+$/.test(r.meta.name) ? `/gh/${r.meta.name}` : null,
  }));
}
