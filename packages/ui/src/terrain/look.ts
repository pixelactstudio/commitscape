export type Rgb = readonly [number, number, number];

export type Look = {
  night: boolean;
  sheet: Rgb;
  ink: Rgb;
  shoal: Rgb;
  shallow: Rgb;
  open: Rgb;
  spark: Rgb;
};

/** Reads a colour written as `#rrggbb` or `rgb(...)`, each part from 0 to 1. */
export function rgbOf(css: string): Rgb {
  const text = css.trim();
  const hex = /^#([0-9a-f]{6})/i.exec(text)?.[1];
  if (hex) {
    const n = Number.parseInt(hex, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  const parts = text.match(/[\d.]+/g)?.map(Number) ?? [];
  const [r = 128, g = 128, b = 128] = parts;
  return [r / 255, g / 255, b / 255];
}

export const blend = (a: Rgb, b: Rgb, k: number): Rgb => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];

/** The land's light and water in the theme a page shows, from the design's own colours: `read` gives a colour of the design by its name. */
export function lookOf(read: (name: string) => string): Look {
  const of = (name: string) => rgbOf(read(name));
  const sheet = of("surface-sheet");
  const night = sheet[0] + sheet[1] + sheet[2] < 1.5;
  const near = of("data-new-2");
  const wide = of("data-new-1");
  return {
    night,
    sheet,
    ink: of("text-primary"),
    shoal: of("data-shoal"),
    shallow: night ? near : blend(wide, near, 0.75),
    open: night ? blend(sheet, wide, 0.7) : blend(sheet, wide, 0.85),
    spark: night ? of("data-amount-7") : [1, 1, 1],
  };
}
