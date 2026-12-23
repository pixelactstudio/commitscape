import { f1, mono, type Point } from "./math";

export type Outline = "hills" | "river" | "strata" | "land";

const wave = (
  width: number,
  y: number,
  amp: number,
  phase: number,
): string => {
  const points: Point[] = Array.from({ length: 13 }, (_, i) => [
    (width * i) / 12,
    y - amp * (Math.sin(i * 0.9 + phase) + 0.4 * Math.sin(i * 2.1 + phase)),
  ]);
  return mono(points);
};

/** The dashed outline of the drawing that will stand here, in its own size. */
export function outline(shape: Outline, width: number, height: number) {
  const s = height / 120;
  let dashed = "";
  let faint = "";
  if (shape === "hills") {
    [22, 42, 64, 94].forEach((y, i) => {
      dashed += wave(width, y * s, (i === 3 ? 6 : 2.5) * s, i * 1.7);
      faint += `M0 ${f1((y + 8 + (i === 3 ? 8 : 0)) * s)}H${width}`;
    });
  } else if (shape === "river") {
    const half = height / 2;
    const top: Point[] = [];
    const bottom: Point[] = [];
    for (let i = 0; i <= 12; i++) {
      const w =
        (28 +
          10 * Math.sin((i * Math.PI) / 4) -
          14 * Math.exp(-(((i - 9) / 2) ** 2))) *
        s *
        1.4;
      top.push([(width * i) / 12, half - w]);
      bottom.push([(width * i) / 12, half + w]);
    }
    dashed = mono(top) + mono(bottom);
  } else if (shape === "strata") {
    const shares = [0.25, 0.19, 0.145, 0.12, 0.1, 0.08];
    let x = 0.5;
    const gap = 7;
    const free = width - gap * (shares.length - 1) - 1;
    const total = shares.reduce((a, b) => a + b, 0);
    for (const share of shares) {
      const w = (share / total) * free;
      for (const y of [1, height / 3, (height * 2) / 3, height - 1])
        dashed += `M${f1(x)} ${f1(y)}h${f1(w)}`;
      dashed += `M${f1(x)} 1V${height - 1}M${f1(x + w)} 1V${height - 1}`;
      x += w + gap;
    }
  } else {
    const y = height / 2;
    const ring = (cx: number, rx: number, ry: number) =>
      `M${f1(cx - rx)} ${y}C${f1(cx - rx)} ${f1(y - ry * 1.35)} ${f1(cx + rx)} ${f1(y - ry * 1.35)} ${f1(cx + rx)} ${y}C${f1(cx + rx)} ${f1(y + ry * 1.35)} ${f1(cx - rx)} ${f1(y + ry * 1.35)} ${f1(cx - rx)} ${y}Z`;
    dashed =
      ring(width * 0.35, width * 0.23, height * 0.33) +
      ring(width * 0.74, width * 0.165, height * 0.27);
  }
  return { dashed, faint };
}
