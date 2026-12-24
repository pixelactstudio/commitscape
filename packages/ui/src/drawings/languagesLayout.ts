import { FEWEST, type Curves } from "./curve";
import { peak, spread, sum, type Point } from "./math";

export type Language = {
  name: string;
  /** Commits in repositories that are mostly in it, one for each year. */
  values: number[];
};

export const SHOWN = 6;

const TONES: Record<string, string> = {
  TypeScript: "data-amount-5",
  JavaScript: "data-amount-3",
  Elm: "data-amount-2",
  Go: "data-amount-4",
  Rust: "data-amount-6",
  Astro: "data-amount-7",
  Python: "data-amount-4",
  Java: "data-amount-6",
  Ruby: "data-amount-7",
  Others: "data-rest",
};

/** The same language keeps its tone on every page. */
export function languageTone(name: string): string {
  const known = TONES[name];
  if (known) return known;
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `data-amount-${2 + (h % 6)}`;
}

/** The six largest, then Others. */
export function topLanguages(languages: readonly Language[]): Language[] {
  const sorted = [...languages]
    .filter((l) => sum(l.values) > 0)
    .sort(
      (a, b) =>
        Number(a.name === "Others") - Number(b.name === "Others") || sum(b.values) - sum(a.values),
    );
  const named = sorted.filter((l) => l.name !== "Others").slice(0, SHOWN);
  const rest = sorted.filter((l) => !named.includes(l));
  if (!rest.length) return named;
  const n = peak(rest.map((l) => l.values.length));
  return [
    ...named,
    {
      name: "Others",
      values: Array.from({ length: n }, (_, i) => sum(rest.map((l) => l.values[i] ?? 0))),
    },
  ];
}

export function layoutLanguages(
  languages: readonly Language[],
  o: { width: number; height: number; legend: number },
  { band, mono }: Curves = FEWEST,
) {
  const stack = topLanguages(languages);
  const n = peak(stack.map((l) => l.values.length));
  const totals = Array.from({ length: n }, (_, i) => sum(stack.map((l) => l.values[i] ?? 0)));
  const top = peak(totals, 1);
  const scale = (o.height - 8) / top;
  const plot = Math.max(1, o.width - o.legend);
  const x = (i: number) => (n > 1 ? (plot * i) / (n - 1) : 0);
  let acc = totals.map(() => 0);
  const layers = stack.map((l) => {
    const lo = acc;
    const hi = lo.map((v, i) => v + (l.values[i] ?? 0));
    acc = hi;
    const line = (values: number[]): Point[] => values.map((v, i) => [x(i), o.height - v * scale]);
    return {
      name: l.name,
      tone: languageTone(l.name),
      values: l.values,
      area: band(line(hi), line(lo)),
      edge: mono(line(hi)),
      lo,
      hi,
      middle: o.height - (((lo.at(-1) ?? 0) + (hi.at(-1) ?? 0)) / 2) * scale,
    };
  });
  const named = layers
    .filter((l) => (l.values.at(-1) ?? 0) > 0 || layers.length === 1)
    .sort((a, b) => a.middle - b.middle);
  const places = spread(
    named.map((l) => l.middle),
    17,
  );
  const over = Math.max(0, (places.at(-1) ?? 0) - (o.height - 7));
  const every = n < 8 ? 1 : Math.max(2, Math.ceil((n * 44) / plot));
  return {
    layers,
    legend: named.map((l, i) => ({
      name: l.name,
      tone: l.tone,
      y: Math.round(places[i]! - over),
    })),
    totals,
    x,
    plot,
    n,
    every,
    year: (px: number) => Math.max(0, Math.min(n - 1, Math.round((px / plot) * (n - 1)))),
    layer(i: number, y: number): number {
      const value = (o.height - y) / scale;
      const j = layers.findIndex((l) => value <= l.hi[i]!);
      return j < 0 ? layers.length - 1 : j;
    },
  };
}
