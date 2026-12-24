import { PULL_SIZES, REVIEWS_USUAL, type PullSize, type PullWaits } from "@commitscape/data";
import { MONTHS } from "../drawings/format";
import { grouped } from "../format";
import { briefly, capital, lasted, spelled, took } from "./time";

const DAY = 86_400;

const IN_WINDOW: Record<string, string> = {
  "30d": " in 30 days",
  "90d": " in 90 days",
  "1y": " in 12 months",
  all: "",
};

export const STEP_NAMES: Record<string, string> = {
  coding: "First commit to opened",
  pickup: "Opened to first review",
  review: "First review to approved",
  merge: "Approved to merged",
};

export const SIZE_RANGE: Record<PullSize, { row: string; phrase: string }> = {
  xs: { row: "under 10 lines", phrase: "under 10 lines" },
  s: { row: "under 50", phrase: "under 50 lines" },
  m: { row: "under 250", phrase: "under 250 lines" },
  l: { row: "under 1,000", phrase: "under 1,000 lines" },
  xl: { row: "1,000 or more", phrase: "over 1,000 lines" },
};

/** How long a step up to a review usually takes here; null while too few were reviewed to call it usual. */
export function usualWait(
  waits: PullWaits | null | undefined,
  stage: "pickup" | "review" = "pickup",
): number | null {
  const step = waits?.steps.find((s) => s.stage === stage);
  return step && step.n >= REVIEWS_USUAL ? step.median : null;
}

/** The page's finding: how long the First review takes, beside the year before, or that nobody gave one. */
export function cycleLead(
  waits: PullWaits,
  window: string,
): { title: string; note: string; short: string } {
  const pickup = waits.steps.find((s) => s.stage === "pickup");
  const now = pickup?.median ?? null;
  const was = pickup?.before?.median ?? null;
  const span = IN_WINDOW[window] ?? " in the dates chosen";
  if (waits.merged === 0 && now === null) {
    const note =
      window === "all" ? "Merged pull requests are timed here." : "A longer Window may show more.";
    return { title: `Nothing was merged${span}`, note, short: note };
  }
  const title =
    now === null
      ? window === "all"
        ? "Nobody has reviewed a pull request yet"
        : `Nobody reviewed a pull request${span}`
      : was !== null && briefly(was) !== briefly(now)
        ? `The first review comes in ${briefly(now)}, it was ${briefly(was)}`
        : `The first review comes in ${briefly(now)}`;
  const pin = waits.mergedBefore
    ? "The pin is the median, the dashed hill is the year before."
    : "The pin is the median.";
  const merged =
    waits.merged === 0
      ? `Nothing was merged${span}`
      : `The ${grouped(waits.merged)} pull ${waits.merged === 1 ? "request" : "requests"} merged${span}, by how long each step took`;
  const reviews =
    now === null || !pickup
      ? " A review by a bot does not count."
      : ` The first review is over the ${grouped(pickup.n)} opened${window === "all" ? "" : " then"} that got one.`;
  return {
    title,
    note: `${merged}.${reviews} ${pin}`,
    short: `${grouped(waits.merged)} merged${span}.${reviews} ${pin}`,
  };
}

const wait = (seconds: number) => {
  if (seconds < 60) return "under a minute";
  if (seconds < DAY || seconds >= 13 * DAY) return lasted(seconds);
  const days = Math.round(seconds / DAY);
  return `${spelled(days)} ${days === 1 ? "day" : "days"}`;
};

export function sizeFinding(waits: PullWaits): {
  title: string;
  note: string;
  short: { title: string; note: string };
} {
  const biggest = [...waits.sizes].reverse().find((s) => s.median !== null && s.merged > 0);
  const counts = waits.sizes
    .map((s) => `${grouped(s.merged)} ${PULL_SIZES.find((p) => p.id === s.size)?.label ?? s.size}`)
    .join(", ");
  const phrase = biggest ? SIZE_RANGE[biggest.size].phrase : "";
  const takes = biggest ? `takes ${wait(biggest.median as number)}` : "";
  const title = biggest ? `A pull request ${phrase} ${takes}` : "How long each size takes";
  return {
    title,
    note: `Opened to merged, by the median. ${counts}.`,
    short: {
      title: biggest ? `${capital(phrase)} ${takes}` : title,
      note: "Opened to merged, by the median.",
    },
  };
}

/** How many pull requests the folders are told over, when that is not all the reviewed ones. */
export function folderNote({ folderPulls: over }: PullWaits): string {
  return over && over.n < over.of
    ? ` Over ${grouped(over.n)} of the ${grouped(over.of)} reviewed, those whose files were read.`
    : "";
}

export function folderFinding(waits: PullWaits): { title: string; short: string } {
  const slowest = waits.folders[0];
  const even = waits.folders.length > 1 && waits.folders.every((f) => f.median === slowest?.median);
  if (!slowest || even) return { title: "Which folders wait", short: "Which folders wait" };
  const name = slowest.folder || "The root";
  const head = slowest.median > DAY ? `${name} waits over a day` : `${name} waits longest`;
  return { title: `${head} for its first review`, short: head };
}

export type Month = { label: string; name: string; median: number };

const monthNumber = (start: number) => {
  const d = new Date(start * 1000);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};

const reviewedMonths = (waits: PullWaits) =>
  waits.months.filter((m) => m.median !== null).slice(-12);

/** The last twelve months with a reviewed pull request, by the month each was opened, in order; with their years when they are not all of one. */
export function monthsOf(waits: PullWaits): Month[] {
  const found = reviewedMonths(waits);
  const years = new Set(found.map((m) => new Date(m.start * 1000).getUTCFullYear()));
  return found.map((m) => {
    const d = new Date(m.start * 1000);
    const name = MONTHS[d.getUTCMonth()] ?? "";
    const year = years.size > 1 ? ` ${d.getUTCFullYear()}` : "";
    return {
      label: `${name.slice(0, 3)}${year}`,
      name: `${name}${year}`,
      median: m.median as number,
    };
  });
}

/** What the months are, whether some between them are left out, and what the dashed line is. */
export function monthNote(waits: PullWaits, yearBefore: number | null): string {
  const found = reviewedMonths(waits).map((m) => monthNumber(m.start));
  const gaps = (found.at(-1) ?? 0) - (found[0] ?? 0) >= found.length;
  return [
    "The wait for a first review by the month a pull request was opened.",
    ...(gaps ? ["Months without a review are left out."] : []),
    ...(yearBefore === null
      ? []
      : [`The dashed line is the ${took(yearBefore)} of the year before.`]),
  ].join(" ");
}

export function monthFinding(months: readonly Month[]): string {
  const recent = months.slice(-2);
  if (months.length < 3) return "The first review, month by month";
  const latest = recent.reduce((n, m) => n + m.median, 0) / recent.length;
  const earlier = months.slice(0, -2);
  const high = Math.max(...earlier.map((m) => m.median));
  const low = Math.min(...earlier.map((m) => m.median));
  const after = (held: (m: Month) => boolean) =>
    months[earlier.reduce((at, m, i) => (held(m) ? i : at), 0) + 1]?.name;
  if (high > latest * 1.25) return `It has come down since ${after((m) => m.median >= high * 0.9)}`;
  if (latest > low * 1.25) return `It has gone up since ${after((m) => m.median <= low * 1.1)}`;
  return `It has held around ${took(latest)}`;
}

export function lateFinding(late: PullWaits["late"]): {
  title: string;
  note: string;
  short: { title: string; note: string };
} {
  if (late.past === null)
    return {
      title: "No usual wait yet",
      note: "Too few pull requests got a first review to say which wait too long.",
      short: { title: "No usual wait yet", note: "Too few got a first review to say." },
    };
  const past = briefly(late.past);
  if (late.total === 0)
    return {
      title: "Nothing waits longer than usual",
      note: `Drafts aside, every open pull request without a first review was opened less than ${past} ago.`,
      short: { title: "Nothing waits longer than usual", note: "Every open one is within it." },
    };
  const title = `${capital(spelled(late.total))} ${late.total === 1 ? "has" : "have"} been open longer than that`;
  return {
    short: { title, note: "Nobody has reviewed them." },
    title,
    note: `Pull requests opened more than ${past} ago without a first review.${late.total > late.longest.length ? ` The ${spelled(late.longest.length)} longest.` : ""}`,
  };
}
