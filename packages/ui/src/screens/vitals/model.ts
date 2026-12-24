import type {
  ReviewTrend,
  Scorecard,
  SignPoint,
  Signs,
  StandardFile,
  Vitals,
  VitalsStatus,
} from "@commitscape/data";
import type { Sign } from "../../drawings";
import { hours, MONTHS } from "../../drawings/format";
import { date, dayAt, grouped } from "../../format";
import { ago, capital, inWords } from "../say";

export const STATES: readonly { state: VitalsStatus; word: string; means: string }[] = [
  { state: "active", word: "Active", means: "Somebody made 3 commits in 90 days" },
  { state: "quiet", word: "Quiet", means: "One commit or more in a year" },
  { state: "abandoned", word: "No commits in a year", means: "Perhaps finished, perhaps left" },
  { state: "archived", word: "Archived", means: "Its owner closed it on GitHub" },
];

export function stateTitle(name: string, status: VitalsStatus): string {
  if (status === "abandoned") return `${name} has had no commit in a year`;
  return `${name} is ${STATES.find((s) => s.state === status)!.word}`;
}

const DAY = 86_400;

function releasedWords(days: number): string {
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 45) return `${days} days ago`;
  if (days < 365) return `${Math.round(days / 30.4)} months ago`;
  return days < 730 ? "over a year ago" : `${Math.floor(days / 365)} years ago`;
}

/** Why the repository stands where it does, in sentences, its last commit and release told on the Report clock. */
export function stateWords(v: Vitals, { now, offset }: { now: number; offset: number }): string {
  const keep = v.maintainers.length;
  const why: Record<VitalsStatus, string> = {
    active:
      keep === 1
        ? "One person made three commits or more in the last 90 days."
        : `${capital(inWords(keep))} people each made three commits or more in the last 90 days.`,
    quiet:
      "Nobody made three commits in the last 90 days, but somebody committed in the last year.",
    abandoned: "Nobody committed in the last 365 days.",
    archived: "GitHub says its owner closed it.",
  };
  const facts: string[] = [];
  if (v.last_commit !== null) {
    const old = now - v.last_commit;
    facts.push(
      old < 30 * DAY
        ? `the last commit is ${ago(now, v.last_commit).replace(/ ago$|^yesterday$/, "") || "one day"} old`
        : `the last commit was on ${date(v.last_commit, offset)}`,
    );
  }
  if (v.releases.since_last_days !== null) {
    const released = v.anchor - v.releases.since_last_days * DAY;
    facts.push(
      `the last release came out ${releasedWords(dayAt(now, offset) - dayAt(released, offset))}`,
    );
  }
  return facts.length ? `${why[v.status]} ${capital(facts.join(", "))}.` : why[v.status];
}

export const inHours = (seconds: number) => hours(seconds / 3600);

/** The median wait of the month of the trend that stands nearest to each point; the last point is now, and has the trend's last. */
export function reviewAt(
  points: readonly SignPoint[],
  trend: ReviewTrend | null | undefined,
): (number | null)[] {
  const months = trend?.read ? trend.months : [];
  return points.map((p, i) => {
    if (i === points.length - 1) return months.at(-1)?.median ?? null;
    let found: number | null = null;
    let away = 45 * DAY;
    for (const m of months) {
      const d = Math.abs(m.until - p.at);
      if (d < away) {
        away = d;
        found = m.median;
      }
    }
    return found;
  });
}

type Shape = {
  id: string;
  name: string;
  phone: string;
  note: string;
  values: (number | null)[];
  format: (v: number) => string;
  worse?: (now: number, was: number) => boolean;
  step?: boolean;
};

/** The six signs as the recorder draws them; a sign with nothing to measure anywhere is left out. */
export function signsOf(signs: Signs, reviews: (number | null)[] | null, phone: boolean): Sign[] {
  const points = signs.points;
  const last = points.length - 1;
  const then = signs.before;
  const shapes: Shape[] = [
    {
      id: "commits",
      name: "Commits",
      phone: "Commits in 12 months",
      note: "In the 12 months up to then",
      values: points.map((p) => p.commits),
      format: grouped,
    },
    {
      id: "people",
      name: "People",
      phone: "People",
      note: "With a commit in 12 months",
      values: points.map((p) => p.people),
      format: grouped,
    },
    ...(reviews
      ? [
          {
            id: "review",
            name: "First review",
            phone: "First review",
            note: "Median wait, 12 months",
            values: reviews,
            format: inHours,
          },
        ]
      : []),
    {
      id: "gap",
      name: "Days between releases",
      phone: "Days between releases",
      note: "Median of 12 months",
      values: points.map((p) => p.release_gap_days),
      format: grouped,
    },
    {
      id: "bus",
      name: "Bus Factor",
      phone: "Bus Factor",
      note: "People behind 80% of commits",
      values: points.map((p) => p.bus_factor),
      format: grouped,
      worse: (now, was) => now < was,
      step: true,
    },
    {
      id: "unowned",
      name: "Code without an Active owner",
      phone: "No Active owner",
      note: "Share of the lines",
      values: points.map((p) => (p.without_active === null ? null : p.without_active * 100)),
      format: (v) => `${Math.round(v)}%`,
      worse: (now, was) => Math.round(now) > Math.round(was),
    },
  ];
  return shapes
    .filter((s) => s.values.some((v) => v !== null))
    .map((s) => {
      const now = s.values[last] ?? null;
      const was = then === null ? null : (s.values[then] ?? null);
      return {
        id: s.id,
        name: phone ? s.phone : s.name,
        note: s.note,
        values: s.values,
        value: now === null ? "–" : s.format(now),
        format: s.format,
        ...(was === null ? {} : { was: `${s.format(was)} a year ago` }),
        ...(now !== null && was !== null && s.worse?.(now, was) ? { bad: true } : {}),
        ...(s.step ? { step: true } : {}),
      };
    });
}

/** What changed over the last year, as one sentence. */
export function signsTitle(signs: Signs, reviews: (number | null)[] | null): string {
  const now = signs.points.at(-1);
  const was = signs.before === null ? undefined : signs.points[signs.before];
  if (!now || !was) return "Its life so far";
  const moved: string[] = [];
  const review = reviews?.at(-1);
  const reviewWas = signs.before === null ? null : reviews?.[signs.before];
  if (review != null && reviewWas != null && review !== reviewWas) {
    if (review <= reviewWas * 0.8) moved.push("faster");
    else if (review >= reviewWas * 1.25) moved.push("slower");
  }
  if (now.commits >= was.commits * 1.1) moved.push("busier");
  else if (now.commits <= was.commits * 0.9) moved.push("quieter");
  const head = capital(moved.join(" and "));
  const bus = now.bus_factor;
  const busWas = was.bus_factor;
  if (bus === null) return head ? `${head} than a year ago` : "Much as it was a year ago";
  const people = `${inWords(bus)} ${bus === 1 ? "person" : "people"}`;
  if (busWas === null || bus === busWas)
    return head
      ? `${head} than a year ago, carried by ${people}`
      : `Carried by ${people}, as a year ago`;
  const carried = `carried by ${people}, not ${inWords(busWas)}`;
  if (!head) return capital(carried);
  const better = moved.every((m) => m === "faster" || m === "busier");
  return `${head}, ${better === bus < busWas ? "but" : "and"} ${carried}`;
}

export function span(signs: Signs): string {
  const first = signs.points[0];
  const last = signs.points.at(-1);
  if (!first || !last) return "over time";
  const years = Math.round((last.at - first.at) / (365.25 * DAY));
  if (years >= 2) return `over ${inWords(years)} years`;
  const since = new Date(first.at * 1000);
  return `since ${MONTHS[since.getUTCMonth()]} ${since.getUTCFullYear()}`;
}

const CHECKS: Record<string, string> = {
  Maintained: "Maintained",
  "CI-Tests": "CI tests",
  "Code-Review": "Code review",
  "Dependency-Update-Tool": "Dependency updates",
  License: "Licence",
  "Security-Policy": "Security policy",
  "Pinned-Dependencies": "Pinned dependencies",
  "Branch-Protection": "Branch protection",
  "Signed-Releases": "Signed releases",
  Fuzzing: "Fuzzing",
};

/** The Scorecard's checks in plain words, the ten most asked about first. */
export function checksOf(card: Scorecard): { name: string; score: number | null; why: string }[] {
  const known = Object.keys(CHECKS);
  const rank = (name: string) => {
    const at = known.indexOf(name);
    return at < 0 ? known.length : at;
  };
  return [...card.checks]
    .sort((a, b) => rank(a.name) - rank(b.name))
    .map((c) => ({
      name: CHECKS[c.name] ?? capital(c.name.replaceAll("-", " ").toLowerCase()),
      score: c.score,
      why: c.reason,
    }));
}

/** GitHub's community standards with the description, as the page lists them. */
export function standardsOf(
  files: readonly StandardFile[],
  licence: string | null,
  about: string | null | undefined,
): { name: string; found: boolean; url: string | null }[] {
  const listed = files.map((f) => ({
    name:
      f.name === "Contributing"
        ? "How to contribute"
        : f.name === "Licence" && licence
          ? `Licence, ${licence}`
          : f.name,
    found: f.found,
    url: f.url,
  }));
  if (about === undefined) return listed;
  return [{ name: "Description", found: Boolean(about), url: null }, ...listed];
}

export function answeredWords(hoursTaken: number): string {
  if (hoursTaken < 1) return "within an hour";
  if (hoursTaken < 48) return `within ${Math.round(hoursTaken)} hours`;
  return `within ${Math.round(hoursTaken / 24)} days`;
}
