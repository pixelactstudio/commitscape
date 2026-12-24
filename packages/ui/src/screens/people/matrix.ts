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

/** Who read whose pull requests: the six who read the most and everybody else, a row a reviewer. */
export function matrixOf(reviews: Pick<ReviewPairs, "people" | "pairs">): Matrix {
  const readers = reviews.people
    .filter((p) => p.reviewed > 0)
    .sort((a, b) => b.reviewed - a.reviewed);
  const named = readers.slice(0, NAMED);
  const rest = readers.slice(NAMED);
  const at = new Map(named.map((p, i) => [p.login, i]));
  const who = [...named.map((p) => p.login), ...(rest.length ? [OTHERS] : [])];
  const size = who.length;
  const counts = who.map(() => Array<number>(size).fill(0));
  const other = rest.length ? size - 1 : -1;
  for (const pair of reviews.pairs) {
    const r = at.get(pair.reviewer) ?? other;
    const a = at.get(pair.author) ?? other;
    if (r >= 0 && a >= 0) counts[r]![a]! += pair.pulls;
  }
  const cells = counts.map((row, r) =>
    row.map((v, a) => (r === a && who[r] !== OTHERS ? null : v)),
  );
  const totals = [
    ...named.map((p) => p.reviewed),
    ...(rest.length ? [rest.reduce((n, p) => n + p.reviewed, 0)] : []),
  ];
  return {
    who,
    cells,
    totals,
    most: Math.max(0, ...cells.flat().map((v) => v ?? 0)),
    all: readers.reduce((n, p) => n + p.reviewed, 0),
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
