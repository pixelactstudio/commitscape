import type { Laid, Scene } from "./engine";
import { EMPTY } from "./grid";
import type { Shown } from "./land";
import { blend, rgbOf, type Rgb } from "./look";
import type { Row } from "./rows";
import { heightOf, riseOf } from "./tall";

/** Added to a style: the column is lit from within at night. */
export const GLOW = 4;

/** Where a column falls in the key when it does not stand. */
export const NO_ROW = 255;

const STEP_BACK = 0.8;
const ASIDE = 0.62;

export type Key = { title: string; rows: Row[]; aside: number };

export type Painted = Shown & {
  row: Uint8Array;
  tones: { colour: string; style: number }[];
  key: Key;
};

/** How far the tallest column of a land rises over its lowest. */
export const riseOfLand = ({ level }: Laid): number =>
  riseOf(level.count + level.ground.x.length);

/** The land as it is to be drawn, and the key that says what its colours mean: a height and a colour for every column. With `only`, the columns of other rows step back. */
export function painted(
  laid: Laid,
  scene: Scene,
  only: number | null,
  read: (name: string) => string,
): Painted {
  const { level, scale } = laid;
  const rise = riseOfLand(laid);
  const back = rgbOf(read("surface-sheet"));
  const colours = scene.rows.map((r) => rgbOf(read(r.colour)));
  const n = level.count;
  const height = new Float32Array(n).fill(EMPTY);
  const colour = new Uint8Array(n * 4);
  const row = new Uint8Array(n).fill(NO_ROW);
  const last = scene.rows.length - 1;
  for (let i = 0; i < n; i++) {
    const at = scene.there[i] ? (scene.row[i] as number) : NO_ROW;
    let own: Rgb = back;
    let style = 0;
    if (at !== NO_ROW) {
      row[i] = at;
      own = colours[at] as Rgb;
      style = (scene.rows[at] as Row).style;
      if (scene.by === "changes" && at >= last - 1 && at > 1) style += GLOW;
      height[i] = heightOf(scene.lines[i] as number, scale, rise);
      const far = only !== null && only !== at;
      const aside = level.islands[level.island[i] as number]?.aside;
      if (far || aside) {
        own = blend(own, back, far ? STEP_BACK : ASIDE);
        style &= ~GLOW;
      }
    }
    for (let p = 0; p < 3; p++) colour[i * 4 + p] = Math.round((own[p] as number) * 255);
    colour[i * 4 + 3] = style;
  }
  return {
    height,
    colour,
    there: Uint8Array.from(scene.islands, (q) => (q.files > 0 ? 1 : 0)),
    row,
    tones: scene.rows.map((r) => ({ colour: r.colour, style: r.style })),
    key: {
      title: scene.title,
      rows: scene.rows.filter((r) => r.count > 0 || r.index === only),
      aside: level.islands.reduce((t, q) => t + (q.aside ? q.files : 0), 0),
    },
  };
}
