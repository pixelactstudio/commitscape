import { f1 } from "./math";

const ROOM = 2000;
const GOLDEN = 2.39996;

/** One mark each up to 2,000; past that a mark stands for as many as it takes to stay under. */
export function marksOf(n: number): { marks: number; each: number } {
  const each = Math.max(1, Math.ceil(n / ROOM));
  return { marks: Math.round(n / each), each };
}

const SHARES = [
  [0.24, "data-amount-3"],
  [0.5, "data-amount-4"],
  [0.76, "data-amount-5"],
  [1, "data-amount-6"],
] as const;

/** A sunflower of marks, the newest outside, one path for each tone. */
export function layoutMarks(n: number, size: number) {
  const { marks, each } = marksOf(n);
  const half = size / 2;
  const small = marks <= 100;
  const radius = Math.min(
    4,
    Math.max(0.9, (half / Math.sqrt(Math.max(1, marks))) * 0.62),
  );
  const cuts = small ? ([[1, "data-amount-5"]] as const) : SHARES;
  let k = 0;
  const paths = cuts.map(([share, token]) => {
    let d = "";
    for (; k < Math.round(marks * share); k++) {
      const away =
        marks === 1 ? 0 : (half - radius - 1) * Math.sqrt((k + 0.5) / marks);
      const turn = k * GOLDEN;
      const x = half + Math.cos(turn) * away;
      const y = half + Math.sin(turn) * away;
      d += `M${f1(x - radius)} ${f1(y)}a${f1(radius)} ${f1(radius)} 0 1 0 ${f1(2 * radius)} 0a${f1(radius)} ${f1(radius)} 0 1 0 ${f1(-2 * radius)} 0z`;
    }
    return { token, d };
  });
  return { paths, marks, each };
}
