export type Rgb = readonly [number, number, number];

export type Look = {
  night: boolean;
  sheet: Rgb;
  ink: Rgb;
  shoal: Rgb;
  shallow: Rgb;
  deep: Rgb;
  contour: Rgb;
  shade: Rgb;
  spark: Rgb;
  beach: Rgb;
};

/** Reads a colour written as `rgb(r, g, b)`, each part from 0 to 1. */
export function rgbOf(css: string): Rgb {
  const [r = 128, g = 128, b = 128] = css.match(/[\d.]+/g)?.map(Number) ?? [];
  return [r / 255, g / 255, b / 255];
}

/** Gives the colours of the design by name, as the page shows them in its theme. */
export function reader(within?: Element): (name: string) => string {
  const known = new Map<string, string>();
  return (name) => {
    const had = known.get(name);
    if (had) return had;
    const probe = document.createElement("span");
    (within ?? document.body).append(probe);
    probe.style.color = `var(--${name})`;
    const css = getComputedStyle(probe).color;
    probe.remove();
    known.set(name, css);
    return css;
  };
}

export const blend = (a: Rgb, b: Rgb, k: number): Rgb => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];

/** The colour of the water at rest, for the page around and before a land. */
export const SEA =
  "light-dark(color-mix(in srgb, var(--data-new-1) 82%, var(--data-new-2)), color-mix(in srgb, var(--surface-sheet) 38%, var(--data-new-1)))";

const WHITE: Rgb = [1, 1, 1];
const DAY_SHADE: Rgb = [0.8, 0.845, 0.885];
const NIGHT_SHADE: Rgb = [0.56, 0.62, 0.74];

/** The light and the water of the land in the theme a page shows: a clear day in light, a night with lit crests in dark. `read` gives a colour of the design by its name. */
export function lookOf(read: (name: string) => string): Look {
  const of = (name: string) => rgbOf(read(name));
  const sheet = of("surface-sheet");
  const night = sheet[0] + sheet[1] + sheet[2] < 1.5;
  const near = of("data-new-1");
  const mid = of("data-new-2");
  const far = of("data-new-3");
  return {
    night,
    sheet,
    ink: of("text-primary"),
    shoal: of("data-shoal"),
    shallow: night ? blend(near, mid, 0.85) : blend(near, WHITE, 0.55),
    deep: night ? blend(sheet, near, 0.62) : blend(near, mid, 0.18),
    contour: night ? blend(near, far, 0.42) : blend(mid, far, 0.25),
    shade: night ? NIGHT_SHADE : DAY_SHADE,
    spark: night ? of("data-amount-7") : WHITE,
    beach: night
      ? blend(of("data-shoal"), of("data-ground"), 0.55)
      : blend(blend(of("data-amount-1"), of("data-shoal"), 0.5), WHITE, 0.2),
  };
}
