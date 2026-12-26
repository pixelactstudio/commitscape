import type { Point } from "./math";

export type Drawn = { through: Point[]; commands: number };

const TAKES: Record<string, number> = { M: 2, l: 2, h: 1, v: 1, c: 6 };

/** Reads a path the `Pen` wrote back, for the tests: every place it passes, a hundredth of a step at a time, and how many steps it has. */
export function drawn(d: string): Drawn {
  const through: Point[] = [];
  let [x, y] = [0, 0];
  let commands = 0;
  for (const [, command = "", rest = ""] of d.matchAll(/([MlhvcZ])([^MlhvcZ]*)/g)) {
    const n = (rest.match(/-?(?:\d+\.\d+|\.\d+|\d+)/g) ?? []).map(Number);
    const takes = TAKES[command] ?? 1;
    for (let i = 0; i < n.length; i += takes) {
      const [a = 0, b = 0, c = 0, e = 0, f = 0, g = 0] = n.slice(i, i + takes);
      commands++;
      if (command === "M") {
        [x, y] = [a, b];
        through.push([x, y]);
        continue;
      }
      const [dx, dy] =
        command === "h" ? [a, 0] : command === "v" ? [0, a] : command === "c" ? [f, g] : [a, b];
      for (let k = 1; k <= 100; k++) {
        const t = k / 100;
        const u = 1 - t;
        const at = (p: number, q: number, r: number) =>
          3 * u * u * t * p + 3 * u * t * t * q + t * t * t * r;
        through.push(
          command === "c" ? [x + at(a, c, f), y + at(b, e, g)] : [x + dx * t, y + dy * t],
        );
      }
      [x, y] = [x + dx, y + dy];
    }
  }
  return { through, commands };
}

const toStep = ([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number => {
  const [dx, dy] = [bx - ax, by - ay];
  const long = dx * dx + dy * dy;
  const t = long ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long)) : 0;
  return Math.hypot(ax + dx * t - x, ay + dy * t - y);
};

/** How far a point is from the nearest place of a line, for the tests. */
export const distance = (point: Point, through: readonly Point[]): number =>
  through.reduce(
    (least, at, i) => (i ? Math.min(least, toStep(point, through[i - 1]!, at)) : least),
    Infinity,
  );
