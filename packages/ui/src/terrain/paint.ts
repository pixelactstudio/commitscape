import { DAY_SECONDS } from "@commitscape/data/universe";
import { FILE_STATE, HOLDER, type Ground, type Scene } from "./engine";
import { EMPTY } from "./grid";
import { blend, rgbOf, type Rgb } from "./look";

export const COLOURINGS = ["changes", "owner", "age", "language"] as const;

export type Colouring = (typeof COLOURINGS)[number];

/** How a file is drawn: filled, hollow (its holder has gone) or open at the top (its holder is quiet). */
export const STYLE = { filled: 0, hollow: 1, open: 2 } as const;

/** Added to a style: the column is lit from within at night. */
export const GLOW = 4;

/** The height of a column with no lines, and what the longest file adds to it. */
export const LOW = 0.5;
export const RISE = 7.5;

export type Row = { label: string; colour: string; style: number; count: number; index: number };

export type Key = { title: string; rows: Row[]; deleted: number };

const RAMP = ["data-amount-2", "data-amount-4", "data-amount-6", "data-amount-7"];
const RAMPS: readonly (readonly number[])[] = [[], [1], [0, 2], [0, 1, 2], [0, 1, 2, 3]];
const LANGUAGES = ["data-amount-6", "data-amount-4", "data-amount-3", "data-amount-2"];
export const SUNK = -0.3;
const STEP_BACK = 0.74;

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
  const low = nice(at(0.68));
  const top = nice(at(0.9975));
  const ends = [low, nice(Math.sqrt(low * top)), top].filter(
    (end, i, all) => end < most && (i === 0 || end > (all[i - 1] as number)),
  );
  return [...ends, Infinity];
}

const bandWords = (from: number, to: number): string =>
  to === Infinity
    ? `${from.toLocaleString("en")} and over`
    : from === to
      ? `${from}`
      : `${from.toLocaleString("en")} to ${to.toLocaleString("en")}`;

const AGES: readonly [label: string, days: number, colour: string][] = [
  ["Under 3 months", 91, "data-new-5"],
  ["3 to 12 months", 365, "data-new-3"],
  ["1 to 2 years", 730, "data-old-3"],
  ["2 to 4 years", 1461, "data-old-2"],
  ["Over 4 years", Infinity, "data-old-1"],
];

type Sorting = {
  title: string;
  rows: Omit<Row, "count" | "index">[];
  rowOf: (rank: number) => number;
};

function sorting(
  by: Colouring,
  ground: Ground,
  scene: Scene,
  you: number,
  bands: readonly number[],
): Sorting {
  switch (by) {
    case "changes": {
      const ramp = RAMPS[bands.length] ?? [];
      return {
        title: "Commits",
        rows: [
          { label: "None", colour: "data-ground", style: STYLE.filled },
          ...bands.map((end, i) => ({
            label: bandWords((bands[i - 1] ?? 0) + 1, end),
            colour: RAMP[ramp[i] as number] as string,
            style: STYLE.filled,
          })),
        ],
        rowOf: (r) => {
          const n = scene.commits[r] as number;
          return n === 0 ? 0 : 1 + bands.findIndex((end) => n <= end);
        },
      };
    }
    case "owner":
      return {
        title: "Main owner",
        rows: [
          { label: "You", colour: "data-you", style: STYLE.filled },
          { label: "Active", colour: "data-held", style: STYLE.filled },
          { label: "Quiet", colour: "data-quiet", style: STYLE.open },
          { label: "Gone", colour: "status-act", style: STYLE.hollow },
          { label: "Nobody", colour: "data-ground", style: STYLE.filled },
        ],
        rowOf: (r) => {
          if (you >= 0 && scene.holder[r] === you) return 0;
          const p = scene.presence[r] as number;
          return p === HOLDER.nobody ? 4 : p;
        },
      };
    case "age":
      return {
        title: "Last changed",
        rows: AGES.map(([label, , colour]) => ({ label, colour, style: STYLE.filled })),
        rowOf: (r) => {
          const days = (scene.to - (scene.touched[r] as number)) / DAY_SECONDS;
          return AGES.findIndex(([, end]) => days <= end);
        },
      };
    case "language":
      return {
        title: "Language",
        rows: [
          ...ground.languages.map((label, i) => ({
            label,
            colour: LANGUAGES[i] as string,
            style: STYLE.filled,
          })),
          { label: "Others", colour: "data-ground", style: STYLE.filled },
        ],
        rowOf: (r) => ground.language[r] as number,
      };
  }
}

/** Where a column falls in the key when it does not stand. */
export const NO_ROW = 255;

export type Painted = {
  height: Float32Array;
  colour: Uint8Array;
  row: Uint8Array;
  tones: { colour: string; style: number }[];
  key: Key;
};

export type Asked = {
  by: Colouring;
  you: number;
  bands: readonly number[];
  only: number | null;
  inside: readonly [from: number, to: number] | null;
  rise: number;
};

/** The land as it is to be drawn, and the key that says what its colours mean: a height and a colour for every column. */
export function painted(
  ground: Ground,
  scene: Scene,
  o: Asked,
  read: (name: string) => string,
): Painted {
  const { title, rows, rowOf } = sorting(o.by, ground, scene, o.you, o.bands);
  const counts = rows.map(() => 0);
  const back = rgbOf(read("surface-sheet"));
  const colours = rows.map((r) => rgbOf(read(r.colour)));
  const shoal = rgbOf(read("data-shoal"));
  const n = ground.count;
  const height = new Float32Array(n);
  const colour = new Uint8Array(n * 4);
  const rowOfRank = new Uint8Array(n).fill(NO_ROW);
  for (let i = 0; i < n; i++) {
    const state = scene.state[i];
    let own: Rgb = shoal;
    let style = 0;
    let far = o.inside !== null && (i < o.inside[0] || i >= o.inside[1]);
    if (state === FILE_STATE.none) height[i] = EMPTY;
    else if (state === FILE_STATE.gone) height[i] = SUNK;
    else {
      const row = Math.max(0, rowOf(i));
      rowOfRank[i] = row;
      if (!far) counts[row]!++;
      far ||= o.only !== null && o.only !== row;
      own = colours[row] as Rgb;
      style =
        (rows[row] as Row).style +
        (o.by === "changes" && row >= rows.length - 2 && row > 1 ? GLOW : 0);
      height[i] = LOW + Math.min(1, (scene.lines[i] as number) / ground.scale) * o.rise;
    }
    if (far) {
      own = blend(own, back, STEP_BACK);
      style &= ~GLOW;
    }
    for (let p = 0; p < 3; p++) colour[i * 4 + p] = Math.round((own[p] as number) * 255);
    colour[i * 4 + 3] = style;
  }
  return {
    height,
    colour,
    row: rowOfRank,
    tones: rows.map((r) => ({ colour: r.colour, style: r.style })),
    key: {
      title,
      rows: rows
        .map((r, i) => ({ ...r, count: counts[i] as number, index: i }))
        .filter((r, i) => r.count > 0 || (o.by === "changes" && i > 0) || i === o.only),
      deleted: scene.gone,
    },
  };
}
