import type { Curves } from "../drawings/curve";
import { band, f1, mono, type Point } from "../drawings/math";

const place = ([x, y]: Point) => `${f1(x)} ${f1(y)}`;

/** Every shape through all of its points, so the picture of a Card somebody saved stays the same to the last byte. */
export const EVERY_POINT: Curves = {
  mono,
  band,
  polygon: (points) => `M${points.map(place).join("L")}Z`,
  loop: (points) => {
    const n = points.length;
    const at = (i: number) => points[(i + n) % n]!;
    let d = `M${place(at(0))}`;
    for (let i = 0; i < n; i++) {
      const a = at(i - 1);
      const b = at(i);
      const c = at(i + 1);
      const e = at(i + 2);
      d += `C${place([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6])} ${place([c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6])} ${place(c)}`;
    }
    return `${d}Z`;
  },
  sideways: (points, from, height) => {
    const line = mono(points).replace(
      /(-?[\d.]+) (-?[\d.]+)/g,
      (_, down: string, out: string) => `${f1(from - Number(out))} ${down}`,
    );
    return {
      line,
      area: points.length ? `${line}L${f1(from)} ${f1(height)}L${f1(from)} 0Z` : "",
    };
  },
};
