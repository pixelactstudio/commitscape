import { heights, type Point } from "./math";

type Node = { at: number; slope: number };

const LONGEST = 48;
const OFF_BY = 0.12;

const tenth = (n: number): number => Math.round(n * 10);

const short = (tenths: number): string => {
  const last = tenths % 10;
  const whole = (tenths - last) / 10;
  if (last === 0) return String(whole);
  return `${tenths < 0 ? "-" : ""}${whole === 0 ? "" : Math.abs(whole)}.${Math.abs(last)}`;
};

/** Writes a path in tenths of a pixel, each step from where the last one ended and with no mark a reader can do without. */
export class Pen {
  #d = "";
  #command = "";
  #dotted = false;
  #x = 0;
  #y = 0;
  readonly #turned: boolean;

  /** `turned` swaps the axes, for a curve that runs down the page. */
  constructor(turned = false) {
    this.#turned = turned;
  }

  #write(command: string, ...steps: number[]) {
    let first = command !== this.#command;
    if (first) this.#d += command;
    for (const step of steps) {
      const text = short(step);
      const dotted = text.includes(".");
      const apart = text.startsWith("-") || (text.startsWith(".") && this.#dotted);
      if (!first && !apart) this.#d += " ";
      this.#d += text;
      this.#dotted = dotted;
      first = false;
    }
    this.#command = command;
  }

  #to(x: number, y: number): [number, number] {
    return this.#turned ? [tenth(y), tenth(x)] : [tenth(x), tenth(y)];
  }

  move(x: number, y: number): this {
    const [nx, ny] = this.#to(x, y);
    this.#command = "";
    this.#write("M", nx, ny);
    this.#command = "";
    this.#x = nx;
    this.#y = ny;
    return this;
  }

  line(x: number, y: number): this {
    const [nx, ny] = this.#to(x, y);
    const dx = nx - this.#x;
    const dy = ny - this.#y;
    if (dx !== 0 && dy !== 0) this.#write("l", dx, dy);
    else if (dx !== 0) this.#write("h", dx);
    else if (dy !== 0) this.#write("v", dy);
    this.#x = nx;
    this.#y = ny;
    return this;
  }

  curve(ax: number, ay: number, bx: number, by: number, x: number, y: number): this {
    const a = this.#to(ax, ay);
    const b = this.#to(bx, by);
    const [nx, ny] = this.#to(x, y);
    const from = [this.#x, this.#y] as const;
    this.#write(
      "c",
      a[0] - from[0],
      a[1] - from[1],
      b[0] - from[0],
      b[1] - from[1],
      nx - from[0],
      ny - from[1],
    );
    this.#x = nx;
    this.#y = ny;
    return this;
  }

  close(): this {
    this.#d += "Z";
    this.#command = "";
    return this;
  }

  toString(): string {
    return this.#d;
  }
}

function slopesOf(points: readonly Point[]): number[] {
  const n = points.length;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1]![0] - points[i]![0] || 1e-6;
    m[i] = (points[i + 1]![1] - points[i]![1]) / dx[i]!;
  }
  const t = [m[0]!];
  for (let i = 1; i < n - 1; i++)
    t[i] =
      m[i - 1]! * m[i]! <= 0
        ? 0
        : (3 * (dx[i - 1]! + dx[i]!)) /
          ((2 * dx[i]! + dx[i - 1]!) / m[i - 1]! + (dx[i]! + 2 * dx[i - 1]!) / m[i]!);
  t[n - 1] = m[n - 2]!;
  return t;
}

/** The fewest of the points a curve can go through and still pass every other one within an eighth of a pixel. */
function nodesOf(points: readonly Point[]): Node[] {
  const slopes = slopesOf(points);
  const passes = (i: number, j: number): boolean => {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[j]!;
    const run = bx - ax;
    if (run < 1e-3) return false;
    for (let k = i + 1; k < j; k++) {
      const u = (points[k]![0] - ax) / run;
      const v = 1 - u;
      const y =
        v * v * (1 + 2 * u) * ay +
        u * u * (3 - 2 * u) * by +
        u * v * run * (v * slopes[i]! - u * slopes[j]!);
      if (Math.abs(y - points[k]![1]) > OFF_BY) return false;
    }
    return true;
  };
  const nodes = [{ at: 0, slope: slopes[0]! }];
  let i = 0;
  while (i < points.length - 1) {
    let j = i + 1;
    while (j + 1 < points.length && j + 1 - i <= LONGEST && passes(i, j + 1)) j++;
    nodes.push({ at: j, slope: slopes[j]! });
    i = j;
  }
  return nodes;
}

function trace(pen: Pen, points: readonly Point[], nodes: readonly Node[]): void {
  for (let i = 1; i < nodes.length; i++) {
    const from = nodes[i - 1]!;
    const to = nodes[i]!;
    const [ax, ay] = points[from.at]!;
    const [bx, by] = points[to.at]!;
    const third = (bx - ax) / 3;
    const straight = (by - ay) / (bx - ax || 1e-6);
    const bend = Math.max(Math.abs(from.slope - straight), Math.abs(to.slope - straight));
    if (Math.abs(bend * third) * 0.75 < OFF_BY) pen.line(bx, by);
    else pen.curve(ax + third, ay + from.slope * third, bx - third, by - to.slope * third, bx, by);
  }
}

/** Draws on along the points; the same points the other way round give the same curve, so what lies on both sides of it meets. */
function follow(pen: Pen, points: readonly Point[]): void {
  if (points.length < 2) return;
  const back = points.at(-1)![0] < points[0]![0];
  const along = back ? [...points].reverse() : points;
  const nodes = nodesOf(along);
  if (!back) return trace(pen, along, nodes);
  const last = along.length - 1;
  trace(pen, points, nodes.map(({ at, slope }) => ({ at: last - at, slope })).reverse());
}

/** A smooth path through the points that never overshoots them (monotone cubic). */
export function mono(points: readonly Point[], turned = false): string {
  const first = points[0];
  if (!first) return "";
  const pen = new Pen(turned).move(...first);
  follow(pen, points);
  return pen.toString();
}

/** The points' curve closed down to the line at `base`. */
export function land(points: readonly Point[], base: number, turned = false): string {
  const first = points[0];
  if (!first) return "";
  const pen = new Pen(turned).move(...first);
  follow(pen, points);
  return pen.line(points.at(-1)![0], base).line(first[0], base).close().toString();
}

/** The hill of values spread from `left` to `right`, standing on `base`. */
export const areaUnder = (
  values: readonly number[],
  left: number,
  right: number,
  base: number,
  scale: number,
): string => land(heights(values, left, right, base, scale), base);

/** A band between two curves over the same x positions. */
export function band(upper: readonly Point[], lower: readonly Point[]): string {
  const first = upper[0];
  if (!first) return "";
  const back = [...lower].reverse();
  const pen = new Pen().move(...first);
  follow(pen, upper);
  if (back[0]) pen.line(...back[0]);
  follow(pen, back);
  return pen.close().toString();
}

/** The line of a hill, only where there is a hill. */
export function crest(values: readonly number[], points: readonly Point[], min = 0.02): string {
  const pen = new Pen();
  let from = -1;
  for (let i = 0; i <= values.length; i++) {
    const on = i < values.length && values[i]! > min;
    if (on && from < 0) from = i;
    if (!on && from >= 0) {
      if (i - from > 2) {
        pen.move(...points[from]!);
        follow(pen, points.slice(from, i));
      }
      from = -1;
    }
  }
  return pen.toString();
}

/** A smooth closed line round through the points, as Catmull and Rom draw it, by the fewest of them that pass every other one within an eighth of a pixel. */
export function loop(points: readonly Point[]): string {
  const n = points.length;
  if (n < 3) return polygon(points);
  const at = (i: number) => points[(i + n) % n]!;
  const pull = (i: number): Point => {
    const [ax, ay] = at(i - 1);
    const [bx, by] = at(i + 1);
    return [(bx - ax) / 2, (by - ay) / 2];
  };
  const passes = (i: number, j: number): boolean => {
    const span = j - i;
    const [p, q] = [at(i), at(j)];
    const [a, b] = [pull(i), pull(j)];
    const between = (u: number, axis: 0 | 1) => {
      const v = 1 - u;
      return (
        v * v * (1 + 2 * u) * p[axis] +
        u * u * (3 - 2 * u) * q[axis] +
        u * v * span * (v * a[axis] - u * b[axis])
      );
    };
    for (let k = i + 1; k < j; k++) {
      const u = (k - i) / span;
      const [x, y] = at(k);
      if (Math.hypot(between(u, 0) - x, between(u, 1) - y) > OFF_BY) return false;
    }
    return true;
  };
  const pen = new Pen().move(...at(0));
  let i = 0;
  while (i < n) {
    let j = i + 1;
    while (j < n && j + 1 - i <= LONGEST && passes(i, j + 1)) j++;
    const third = (j - i) / 3;
    const [px, py] = at(i);
    const [qx, qy] = at(j);
    const [ax, ay] = pull(i);
    const [bx, by] = pull(j);
    pen.curve(px + ax * third, py + ay * third, qx - bx * third, qy - by * third, qx, qy);
    i = j;
  }
  return pen.close().toString();
}

/** A closed shape with straight sides. */
export function polygon(points: readonly Point[]): string {
  const [first, ...rest] = points;
  if (!first) return "";
  const pen = new Pen().move(...first);
  for (const p of rest) pen.line(...p);
  return pen.close().toString();
}

const inLine = (a: Point, b: Point, c: Point): boolean =>
  Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 1e-6 &&
  (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) >= 0;

/** A line straight from each point to the next. */
export function straight(points: readonly Point[]): string {
  const [first, ...rest] = points;
  if (!first) return "";
  const pen = new Pen().move(...first);
  let from = first;
  rest.forEach((p, i) => {
    const next = rest[i + 1];
    if (next && inLine(from, p, next)) return;
    pen.line(...p);
    from = p;
  });
  return pen.toString();
}

/** How a layout writes its shapes as paths. */
export type Curves = {
  mono: (points: readonly Point[]) => string;
  band: (upper: readonly Point[], lower: readonly Point[]) => string;
  loop: (points: readonly Point[]) => string;
  polygon: (points: readonly Point[]) => string;
  /** The hill that stands sideways out from the upright line at `from`: how far down each point is, then how far out. */
  sideways: (
    points: readonly Point[],
    from: number,
    height: number,
  ) => { line: string; area: string };
};

/** Every shape by the fewest points that keep it, as the pages draw them. */
export const FEWEST: Curves = {
  mono,
  band,
  loop,
  polygon,
  sideways: (points, from) => {
    const placed = points.map(([down, out]): Point => [down, from - out]);
    return { line: mono(placed, true), area: land(placed, from, true) };
  },
};
