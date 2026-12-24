export const COLOURINGS = ["changes", "owner", "age", "language"] as const;

export type Colouring = (typeof COLOURINGS)[number];

/** How a column is drawn: filled, hollow (its main owner has gone) or open at the top. */
export const STYLE = { filled: 0, hollow: 1, open: 2 } as const;

/** One colour of the key: what it means, how it is drawn, how many files have it, and whose they are when it is a person's. */
export type Row = {
  label: string;
  colour: string;
  style: number;
  count: number;
  index: number;
  person?: number;
  login?: string | null;
};

type Age = readonly [label: string, days: number, colour: string];

export const AGES: readonly Age[] = [
  ["Under 3 months", 91, "data-new-5"],
  ["3 to 12 months", 365, "data-new-3"],
  ["1 to 2 years", 730, "data-old-3"],
  ["2 to 4 years", 1461, "data-old-2"],
  ["Over 4 years", Infinity, "data-old-1"],
];

export const YOUNG_DAYS = 730;

/** The ages of files in a repository younger than two years. */
export const YOUNG_AGES: readonly Age[] = [
  ["This week", 7, "data-new-5"],
  ["1 to 4 weeks", 30, "data-new-3"],
  ["1 to 3 months", 91, "data-old-3"],
  ["3 to 6 months", 183, "data-old-2"],
  ["Over 6 months", Infinity, "data-old-1"],
];

export const RAMP = ["data-amount-2", "data-amount-4", "data-amount-6", "data-amount-7"];
export const RAMPS: readonly (readonly number[])[] = [[], [1], [0, 2], [0, 1, 2], [0, 1, 2, 3]];

const NICE = [1, 2, 3, 5, 7].concat(
  [10, 100, 1_000, 10_000, 100_000].flatMap((k) => [1, 1.5, 2, 3, 4, 5, 7].map((b) => b * k)),
);

const nice = (v: number): number =>
  NICE.reduce(
    (best, n) => (Math.abs(Math.log(n / v)) < Math.abs(Math.log(best / v)) ? n : best),
    1,
  );

/** The upper ends of the bands that amounts fall in, the last open: most of them in the first, a handful in the last, the one between halfway on a log scale, every end a readable number; one band a value when there are few. */
export function bandsOf(amounts: ArrayLike<number>): number[] {
  const some = Array.from(amounts)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);
  const most = some[some.length - 1];
  if (most === undefined) return [];
  if (most <= 4) return Array.from({ length: most }, (_, i) => (i + 1 < most ? i + 1 : Infinity));
  const at = (part: number) =>
    some[Math.min(some.length - 1, Math.floor(some.length * part))] as number;
  const under = NICE.reduce((best, n) => (n < most ? n : best), 1);
  const low = Math.min(nice(at(0.68)), under);
  const top = nice(at(0.9975));
  const ends = [low, nice(Math.sqrt(low * top)), top].filter(
    (end, i, all) => end < most && (i === 0 || end > (all[i - 1] as number)),
  );
  return [...ends, Infinity];
}
