import { agePeriods, type AgeStep, type Ages } from "@commitscape/data";
import { halfWords, type AgePlace } from "../../drawings";
import { grouped } from "./words";

export type AgeModel = {
  step: AgeStep;
  at: number;
  labels: string[];
  axis: string[];
  whole: number[];
  places: AgePlace[];
  total: number;
  before: number;
  middle: number | null;
  byFile: boolean;
};

const YEAR = 365 * 86_400;

/** What the age of the code draws, from an answer that may be older than the months it now holds. No line is called older than a year in a repository whose first commit is younger than that. */
export function ageModel(data: Ages, firstCommit: number | null = null): AgeModel {
  const young = firstCommit !== null && data.at - firstCommit < YEAR;
  const before = (n: number) => (young ? 0 : n);
  const { step, labels, axis, lines } = agePeriods(data);
  const places: AgePlace[] = [
    ...data.folders.map((f) => ({
      id: f.path,
      name: f.path.replace(/\/$/, ""),
      lines: lines(f),
      before: before(f.before_year),
      middle: f.median_days ?? null,
    })),
    ...(data.more
      ? [
          {
            id: "more",
            name: `${grouped(data.more.folders)} more`,
            lines: lines(data.more),
            before: before(data.more.before_year),
            middle: data.more.median_days ?? null,
          },
        ]
      : []),
  ].filter((p) => p.lines.some((n) => n > 0));
  return {
    step,
    at: data.at,
    labels,
    axis,
    whole: lines(data),
    places,
    total: data.total,
    before: before(data.before_year),
    middle: data.median_days ?? null,
    byFile: data.by === "files",
  };
}

/** Whether all of the code dates from one period, so no drawing of it would say more than one bar. */
export const ageIsOnePeriod = (m: AgeModel): boolean => m.whole.filter((n) => n > 0).length < 2;

const share = (part: number, whole: number) =>
  Math.max(1, Math.min(99, Math.round((part * 100) / Math.max(1, whole))));

/** What the code's age says first: how much is more than a year old, or how new half of it is, counted back from `now`. */
export function ageTitle(m: AgeModel, now: number = m.at): string {
  if (m.total <= 0) return "How old the code is";
  const made = m.byFile ? "is in files added" : "was written";
  if (m.before >= m.total) return "All of the code is more than a year old";
  if (m.before === 0 && m.middle === null) return "None of the code is more than a year old";
  if (m.before * 2 >= m.total)
    return `${share(m.before, m.total)}% of the code is more than a year old`;
  if (m.middle !== null) {
    const since = m.middle + Math.max(0, Math.floor((now - m.at) / 86_400));
    return `Half of the code ${made} ${halfWords(now, since)}`;
  }
  return `${share(m.before, m.total)}% of the code is more than a year old`;
}

/** The line under the title: what is drawn, and the share older than a year when the title does not say it. */
export function ageNote(m: AgeModel): string {
  const by = m.byFile ? "their file was added" : "they were written";
  const unit = m.step;
  const older =
    m.before > 0 && m.before * 2 < m.total
      ? ` ${share(m.before, m.total)}% is more than a year old.`
      : "";
  return `Lines still in the code by the ${unit} ${by}, and each folder from its oldest lines to its newest.${older}`;
}
