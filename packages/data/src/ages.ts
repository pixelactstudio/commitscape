import type { Ages } from "./types";

export type AgeStep = "year" | "quarter" | "month";

export type AgePeriods = {
  step: AgeStep;
  labels: string[];
  axis: string[];
  lines: (a: { lines: number[]; month_lines?: number[] | undefined }) => number[];
};

export const MONTHS_MOST = 18;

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

/** The periods the age of the code is told in: by the year, or by the month while the code is young, or by the quarter when the months would be more than eighteen. */
export function agePeriods(data: Pick<Ages, "years" | "months" | "month_lines">): AgePeriods {
  const starts = data.months ?? [];
  if (starts.length === 0 || (data.month_lines?.length ?? 0) !== starts.length) {
    const labels = data.years.map(String);
    return { step: "year", labels, axis: labels, lines: (a) => a.lines };
  }
  const dates = starts.map((t) => new Date(t * 1000));
  if (starts.length <= MONTHS_MOST) {
    return {
      step: "month",
      labels: dates.map((d) => `${LONG[d.getUTCMonth()]} ${d.getUTCFullYear()}`),
      axis: dates.map((d, i) =>
        i === 0 || d.getUTCMonth() === 0
          ? `${SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`
          : SHORT[d.getUTCMonth()]!,
      ),
      lines: (a) => a.month_lines ?? [],
    };
  }
  const quarters: { year: number; quarter: number }[] = [];
  const of = dates.map((d) => {
    const year = d.getUTCFullYear();
    const quarter = Math.floor(d.getUTCMonth() / 3);
    const last = quarters.at(-1);
    if (!last || last.year !== year || last.quarter !== quarter) quarters.push({ year, quarter });
    return quarters.length - 1;
  });
  return {
    step: "quarter",
    labels: quarters.map(
      ({ year, quarter }) => `${LONG[quarter * 3]} to ${LONG[quarter * 3 + 2]} ${year}`,
    ),
    axis: quarters.map(({ year, quarter }, i) =>
      i === 0 || quarter === 0 ? `Q${quarter + 1} ${year}` : `Q${quarter + 1}`,
    ),
    lines: (a) => {
      const out = Array<number>(quarters.length).fill(0);
      (a.month_lines ?? []).forEach((n, i) => {
        out[of[i]!] = out[of[i]!]! + n;
      });
      return out;
    },
  };
}
