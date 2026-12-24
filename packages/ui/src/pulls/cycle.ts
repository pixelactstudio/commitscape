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
  xl: { row: "1,000 or more", phrase: "over 1,000 lines" },
};

/** The page's finding: how long the first review takes, beside the year before, over what was merged. */
export function cycleLead(
  waits: PullWaits,
  window: string,
): { title: string; note: string; short: string } {
  const pickup = waits.steps.find((s) => s.stage === "pickup");
  const now = pickup?.median ?? null;
  const was = pickup?.before?.median ?? null;
  const span = IN_WINDOW[window] ?? " in the dates chosen";
  if (waits.merged === 0) {
    const note =
      window === "all" ? "Merged pull requests are timed here." : "A longer Window may show more.";
    return { title: `Nothing was merged${span}`, note, short: note };
  }
  const title =
    now === null
      ? "Nothing merged here was reviewed"
      : was !== null && took(was) !== took(now)
        ? `The first review comes in ${took(now)}, it was ${took(was)}`
        : `The first review comes in ${took(now)}`;
  const pin = waits.mergedBefore
    ? "The pin is the median, the dashed hill is the year before."
    : "The pin is the median.";
  const merged = `The ${grouped(waits.merged)} pull ${waits.merged === 1 ? "request" : "requests"} merged${span}, by how long each step took. The pin is the median`;
  return {
    title,
    note: waits.mergedBefore ? `${merged}; the dashed hill is the year before.` : `${merged}.`,
    short: `${grouped(waits.merged)} merged${span}. ${pin}`,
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

export function folderFinding(waits: PullWaits): { title: string; short: string } {
  const slowest = waits.folders[0];
  const even = waits.folders.length > 1 && waits.folders.every((f) => f.median === slowest?.median);
  if (!slowest || even) return { title: "Which folders wait", short: "Which folders wait" };
  const name = slowest.folder || "The root";
  const head = slowest.median > DAY ? `${name} waits over a day` : `${name} waits longest`;
  return { title: `${head} for its first review`, short: head };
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
  const past = late.past === null ? null : took(late.past);
  if (late.total === 0 || past === null)
    return {
      title: "Nothing waits longer than usual",
      note: "No open pull request is past the usual wait without a first review.",
      short: { title: "Nothing waits longer than usual", note: "Every open one is within it." },
    };
  const waited = `${capital(spelled(late.total))} ${late.total === 1 ? "has" : "have"} waited longer than that`;
  return {
    short: { title: waited, note: "Open now, and nobody has looked." },
    title: `${waited} already`,
    note: `Open pull requests past ${past} without a first review.${late.total > late.longest.length ? ` The ${spelled(late.longest.length)} longest.` : ""}`,
  };
}
