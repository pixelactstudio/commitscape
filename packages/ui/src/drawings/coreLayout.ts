import { clamp, f1, sum } from "./math";

/** Lines written together, in their order in the file, coloured by their year unless a token says otherwise. */
export type Run = { lines: number; year?: number; token?: string };

export type Part = { name: string; from: number };

const PAD = 16;

/** Newest strongest: this year is the sixth step of the ramp, each year back one step lighter. */
export const coreTone = (year: number, now: number): string =>
  `data-amount-${clamp(6 - (now - year), 1, 7)}`;

export function layoutCore(
  runs: readonly Run[],
  parts: readonly Part[],
  o: { height: number; left: number; bar: number; now: number },
) {
  const lines = Math.max(1, sum(runs.map((r) => r.lines)));
  const y = (line: number) => PAD + ((o.height - PAD * 2) * line) / lines;
  const paths = new Map<string, string>();
  let at = 0;
  for (const run of runs) {
    const token = run.token ?? coreTone(run.year ?? o.now, o.now);
    const top = y(at);
    at += run.lines;
    paths.set(
      token,
      `${paths.get(token) ?? ""}M${o.left} ${f1(top)}h${o.bar}v${f1(y(at) - top + 0.3)}h${-o.bar}z`,
    );
  }
  let breaks = "";
  let shown = -99;
  const names: { name: string; y: number; index: number }[] = [];
  parts.forEach((p, index) => {
    breaks += `M${o.left} ${f1(y(p.from))}h${o.bar + 6}`;
    const top = Math.round(y(p.from)) - 1;
    if (top - shown < 15) return;
    shown = top;
    names.push({ name: p.name, y: top, index });
  });
  return {
    paths: [...paths],
    breaks,
    names,
    lines,
    y,
    line: (py: number) =>
      clamp(Math.round(((py - PAD) / (o.height - PAD * 2)) * lines), 0, lines - 1),
    /** The frame around what is being read, never thinner than four. */
    frame(from: number, to: number) {
      const top = y(from);
      return { y: top - 2, height: Math.max(4, y(to) - top) + 4 };
    },
    part: (line: number) => {
      let found = 0;
      parts.forEach((p, i) => {
        if (p.from <= line) found = i;
      });
      return found;
    },
  };
}
