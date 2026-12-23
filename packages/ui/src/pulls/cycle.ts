import { PULL_SIZES, type PullSize, type PullWaits } from "@commitscape/data";
import { MONTHS } from "../drawings/format";
import { grouped } from "../format";
import { capital, lasted, spelled, took } from "./time";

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
  xl: { row: "1,000 or more", phrase: "of 1,000 lines or more" },
};

/** The page's finding: how long the first review takes, beside the year before, over what was merged. */
export function cycleLead(waits: PullWaits, window: string): { title: string; note: string } {
  const pickup = waits.steps.find((s) => s.stage === "pickup");
  const now = pickup?.median ?? null;
  const was = pickup?.before?.median ?? null;
  const title =
    now === null
      ? "Nobody was asked to wait: nothing merged here was reviewed"
      : was !== null && took(was) !== took(now)
        ? `The first review comes in ${took(now)}, it was ${took(was)}`
        : `The first review comes in ${took(now)}`;
  const merged = `The ${grouped(waits.merged)} pull ${waits.merged === 1 ? "request" : "requests"} merged${IN_WINDOW[window] ?? " in the dates chosen"}, by how long each step took. The pin is the median`;
  return {
    title,
    note: waits.mergedBefore ? `${merged}; the dashed hill is the year before.` : `${merged}.`,
  };
}

const wait = (seconds: number) =>
  seconds >= DAY && seconds < 13 * DAY
    ? `${spelled(Math.round(seconds / DAY))} ${Math.round(seconds / DAY) === 1 ? "day" : "days"}`
    : lasted(seconds);

export function sizeFinding(waits: PullWaits): { title: string; note: string } {
  const biggest = [...waits.sizes].reverse().find((s) => s.median !== null && s.merged > 0);
  const counts = waits.sizes
    .map((s) => `${grouped(s.merged)} ${PULL_SIZES.find((p) => p.id === s.size)?.label ?? s.size}`)
    .join(", ");
  return {
    title: biggest
      ? `A pull request ${SIZE_RANGE[biggest.size].phrase} takes ${wait(biggest.median as number)}`
      : "How long each size takes",
    note: `Opened to merged, by the median. ${counts}.`,
  };
}

export function folderFinding(waits: PullWaits): string {
  const slowest = waits.folders[0];
  if (!slowest) return "Which folders wait";
  return slowest.median > DAY
    ? `${slowest.folder} waits over a day for its first review`
    : `${slowest.folder} waits longest for its first review`;
}

export type Month = { label: string; name: string; median: number };

/** The last twelve months with a reviewed pull request, by the month each was opened. */
export function monthsOf(waits: PullWaits): Month[] {
  return waits.months
    .flatMap((m) => {
      if (m.median === null) return [];
      const d = new Date(m.start * 1000);
      const name = MONTHS[d.getUTCMonth()] ?? "";
      return [{ label: name.slice(0, 3), name, median: m.median }];
    })
    .slice(-12);
}

export function monthFinding(months: readonly Month[]): string {
  const recent = months.slice(-2);
  if (months.length < 3) return "The first review, month by month";
  const latest = recent.reduce((n, m) => n + m.median, 0) / recent.length;
  const earlier = months.slice(0, -2);
  const high = earlier.reduce((a, m) => (m.median >= a.median ? m : a));
  const low = earlier.reduce((a, m) => (m.median <= a.median ? m : a));
  if (high.median > latest * 1.25) return `It has come down since ${high.name}`;
  if (latest > low.median * 1.25) return `It has gone up since ${low.name}`;
  return `It has held around ${took(latest)}`;
}

export function lateFinding(late: PullWaits["late"]): { title: string; note: string } {
  const past = late.past === null ? null : took(late.past);
  if (late.total === 0 || past === null)
    return {
      title: "Nothing waits longer than usual",
      note: "No open pull request is past the usual wait without a first review.",
    };
  return {
    title: `${capital(spelled(late.total))} ${late.total === 1 ? "has" : "have"} waited longer than that already`,
    note: `Open pull requests past ${past} without a first review.${late.total > late.longest.length ? ` The ${spelled(late.longest.length)} longest.` : ""}`,
  };
}
