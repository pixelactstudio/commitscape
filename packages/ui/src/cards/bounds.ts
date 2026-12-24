export type Box = { x: number; y: number; width: number; height: number };

type Matrix = readonly [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

const numbers = (text: string): number[] =>
  (text.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

function transformOf(attribute: string | undefined): Matrix {
  let out = IDENTITY;
  for (const [, name, args] of (attribute ?? "").matchAll(/(translate|scale|rotate)\(([^)]*)\)/g)) {
    const [a = 0, b] = numbers(args ?? "");
    if (name === "translate") out = times(out, [1, 0, 0, 1, a, b ?? 0]);
    else if (name === "scale") out = times(out, [a, 0, 0, b ?? a, 0, 0]);
    else {
      const turn = (a * Math.PI) / 180;
      out = times(out, [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn), 0, 0]);
    }
  }
  return out;
}

type Point = readonly [number, number];

const STEPS: Record<string, number> = {
  M: 2,
  L: 2,
  T: 2,
  H: 1,
  V: 1,
  C: 6,
  S: 4,
  Q: 4,
  A: 7,
  Z: 0,
};

/** Every point a path passes or is pulled towards, absolute; curves count by their control points, so the box is never smaller than the drawing. */
function pathPoints(d: string): Point[] {
  const points: Point[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  for (const [, command = "", rest = ""] of d.matchAll(
    /([MmLlHhVvCcSsQqTtAaZz])([^MmLlHhVvCcSsQqTtAaZz]*)/g,
  )) {
    const v = numbers(rest);
    const relative = command === command.toLowerCase();
    const kind = command.toUpperCase();
    const at = (nx: number, ny: number): Point => (relative ? [x + nx, y + ny] : [nx, ny]);
    const step = STEPS[kind] ?? 0;
    if (kind === "Z") {
      x = startX;
      y = startY;
      continue;
    }
    for (let i = 0; i + step <= v.length && step > 0; i += step) {
      const a = v.slice(i, i + step);
      if (kind === "H") {
        x = relative ? x + a[0]! : a[0]!;
      } else if (kind === "V") {
        y = relative ? y + a[0]! : a[0]!;
      } else if (kind === "A") {
        const [from, to] = [[x, y], at(a[5]!, a[6]!)] as const;
        const [mx, my] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
        const [rx, ry] = [Math.abs(a[0]!), Math.abs(a[1]!)];
        points.push([mx - rx, my - ry], [mx + rx, my + ry]);
        [x, y] = to;
      } else {
        for (let k = 0; k + 1 < a.length; k += 2) points.push(at(a[k]!, a[k + 1]!));
        const last = points[points.length - 1]!;
        [x, y] = last;
      }
      points.push([x, y]);
      if (kind === "M" && i === 0) {
        startX = x;
        startY = y;
      }
    }
  }
  return points;
}

const attribute = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

const SKIPPED = new Set(["defs", "clipPath", "mask", "linearGradient", "style"]);

/** The box that holds everything an SVG draws, with its strokes: the elements, groups and transforms the Cards' drawings are made of. Null when it draws nothing. */
export function svgBounds(svg: string): Box | null {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const stack: Matrix[] = [IDENTITY];
  let skipping = 0;
  const add = (m: Matrix, px: number, py: number, pad: number) => {
    const x = m[0] * px + m[2] * py + m[4];
    const y = m[1] * px + m[3] * py + m[5];
    const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    [x0, y0, x1, y1] = [
      Math.min(x0, x - pad * scale),
      Math.min(y0, y - pad * scale),
      Math.max(x1, x + pad * scale),
      Math.max(y1, y + pad * scale),
    ];
  };
  const tags = Array.from(
    svg.matchAll(/<(\/?)([a-zA-Z]+)\b[^>]*?(\/?)>/g),
    (m) => [m[0], m[1], m[2], m[3]] as const,
  );
  for (const [tag, closing = "", name = "", self = ""] of tags) {
    if (SKIPPED.has(name)) {
      if (closing) skipping = Math.max(0, skipping - 1);
      else if (!self) skipping++;
      continue;
    }
    if (skipping) continue;
    if (name === "g") {
      if (closing) stack.pop();
      else if (!self)
        stack.push(times(stack[stack.length - 1]!, transformOf(attribute(tag, "transform"))));
      continue;
    }
    if (closing) continue;
    const m = times(stack[stack.length - 1]!, transformOf(attribute(tag, "transform")));
    const stroke = attribute(tag, "stroke");
    const pad = stroke && stroke !== "none" ? Number(attribute(tag, "stroke-width") ?? 1) / 2 : 0;
    const num = (n: string) => Number(attribute(tag, n) ?? 0);
    if (name === "rect") {
      const [x, y, w, h] = [num("x"), num("y"), num("width"), num("height")];
      for (const [px, py] of [
        [x, y],
        [x + w, y + h],
      ] as const)
        add(m, px, py, pad);
    } else if (name === "circle") {
      const [cx, cy, r] = [num("cx"), num("cy"), num("r")];
      add(m, cx - r, cy - r, pad);
      add(m, cx + r, cy + r, pad);
    } else if (name === "path") {
      for (const [px, py] of pathPoints(attribute(tag, "d") ?? "")) add(m, px, py, pad);
    }
  }
  return x0 > x1 ? null : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Whether two boxes share any area, the first grown by `gap` on every side. */
export function touches(a: Box, b: Box, gap = 0): boolean {
  return (
    a.x - gap < b.x + b.width &&
    b.x < a.x + a.width + gap &&
    a.y - gap < b.y + b.height &&
    b.y < a.y + a.height + gap
  );
}

/** Whether the first box lies inside the second, within `slack`. */
export function within(inner: Box, outer: Box, slack = 0.5): boolean {
  return (
    inner.x >= outer.x - slack &&
    inner.y >= outer.y - slack &&
    inner.x + inner.width <= outer.x + outer.width + slack &&
    inner.y + inner.height <= outer.y + outer.height + slack
  );
}
