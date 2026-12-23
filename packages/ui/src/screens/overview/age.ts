import type { Ages } from "@commitscape/data";
import { ageWords, type AgePlace } from "../../drawings";
import { grouped } from "./words";

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

export type AgeModel = {
  step: "year" | "month";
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
  const starts = data.months ?? [];
  const monthly = starts.length > 0 && (data.month_lines?.length ?? 0) === starts.length;
  const dates = starts.map((t) => new Date(t * 1000));
  const labels = monthly
    ? dates.map((d) => `${LONG[d.getUTCMonth()]} ${d.getUTCFullYear()}`)
    : data.years.map(String);
  const axis = monthly
    ? dates.map((d, i) =>
        i === 0 || d.getUTCMonth() === 0
          ? `${SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`
          : SHORT[d.getUTCMonth()]!,
      )
    : labels;
  const lines = (a: { lines: number[]; month_lines?: number[] }) =>
    monthly ? (a.month_lines ?? []) : a.lines;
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
    step: monthly ? "month" : "year",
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

const share = (part: number, whole: number) =>
  Math.max(1, Math.min(99, Math.round((part * 100) / Math.max(1, whole))));

/** What the code's age says first: how much is more than a year old, or how new half of it is. */
export function ageTitle(m: AgeModel): string {
  if (m.total <= 0) return "How old the code is";
  const made = m.byFile ? "is in files added" : "was written";
  if (m.before >= m.total) return "All of the code is more than a year old";
  if (m.before === 0 && m.middle === null) return "None of the code is more than a year old";
  if (m.before * 2 >= m.total) return `${share(m.before, m.total)}% of the code is more than a year old`;
  if (m.middle !== null) return `Half of the code ${made} in the last ${ageWords(m.middle)}`;
  return `${share(m.before, m.total)}% of the code is more than a year old`;
}

/** The line under the title: what is drawn, and the share older than a year when the title does not say it. */
export function ageNote(m: AgeModel): string {
  const by = m.byFile ? "their file was added" : "they were written";
  const unit = m.step === "month" ? "month" : "year";
  const older =
    m.before > 0 && m.before * 2 < m.total
      ? ` ${share(m.before, m.total)}% is more than a year old.`
      : "";
  return `Lines still in the code by the ${unit} ${by}, and each folder from its oldest lines to its newest.${older}`;
}
