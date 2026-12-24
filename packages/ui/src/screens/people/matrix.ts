import type { ReviewPairs } from "@commitscape/data";

export const OTHERS = "";

const NAMED = 6;

export type Matrix = {
  who: string[];
  cells: (number | null)[][];
  totals: number[];
  most: number;
  all: number;
};

const sum = (values: readonly number[]) => values.reduce((n, v) => n + v, 0);

/** Who read whose pull requests: the six who read the most and everybody else, a row a reviewer, each total the sum of its row. */
export function matrixOf(reviews: Pick<ReviewPairs, "people" | "pairs">): Matrix {
  const readers = reviews.people
    .filter((p) => p.reviewed > 0)
    .sort((a, b) => b.reviewed - a.reviewed);
  const named = readers.slice(0, NAMED);
  const at = new Map(named.map((p, i) => [p.login, i]));
  const other = named.length;
  const reviewed = [
    ...named.map((p) => p.reviewed),
    sum(readers.slice(NAMED).map((p) => p.reviewed)),
  ];
  const counts = reviewed.map(() => Array<number>(reviewed.length).fill(0));
  for (const pair of reviews.pairs)
    counts[at.get(pair.reviewer) ?? other]![at.get(pair.author) ?? other]! += pair.pulls;
  reviewed.forEach((n, r) => {
    counts[r]![other]! += Math.max(0, n - sum(counts[r]!));
  });
  const others = counts.some((row, r) => row[other]! > 0 || (r === other && sum(row) > 0));
  const who = [...named.map((p) => p.login), ...(others ? [OTHERS] : [])];
  const cells = who.map((login, r) =>
    who.map((_, a) => (r === a && login !== OTHERS ? null : counts[r]![a]!)),
  );
  const totals = who.map((_, r) => sum(counts[r]!));
  return {
    who,
    cells,
    totals,
    most: Math.max(0, ...cells.flat().map((v) => v ?? 0)),
    all: sum(totals),
  };
}

/** The square's colour, the same scale for every square: the stronger, the more. */
export function strength(value: number, most: number): string {
  if (most === 0 || value === 0) return "bg-surface-sunken";
  const share = value / most;
  if (share >= 0.6) return "bg-data-amount-3";
  if (share >= 0.25) return "bg-data-amount-2";
  if (share >= 0.08) return "bg-data-amount-1";
  return "bg-surface-sunken";
}
