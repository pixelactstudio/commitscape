import { areaOf, monotone, round, seeded, softened, type Point } from "./land-curves";

export type DriftState = "flight" | "waiting" | "abandoned";

export type DriftBranch = {
  name: string;
  ahead: number;
  days: number;
  state: DriftState;
  mine?: boolean;
};

export type DriftOptions = {
  width: number;
  height: number;
  down?: boolean;
  seed?: number;
  words?: boolean;
  zones?: boolean;
};

export type DriftPiece = {
  index: number;
  x: number;
  y: number;
  r: number;
  up: number;
  tone: string;
  flat: boolean;
  shadow: string;
  side: string;
  top: string;
  outlined: boolean;
  relief: { d: string; tone: string }[];
  outline: Point[];
  label?: { x: number; y: number };
};

export type DriftLayout = {
  width: number;
  height: number;
  down: boolean;
  seas: { d: string; tone: string }[];
  coast: { d: string; tone: string }[];
  main: { x: number; y: number };
  heads: { state: DriftState; x: number; y: number; count: number; commits: number }[];
  ticks: { x: number; y: number; label: string }[];
  flats: { tone: string; d: string }[];
  pieces: DriftPiece[];
};

export const DRIFT_STATES: readonly { state: DriftState; label: string; from: number }[] = [
  { state: "flight", label: "In flight", from: 0 },
  { state: "waiting", label: "Waiting", from: 30 },
  { state: "abandoned", label: "Abandoned", from: 90 },
];

const MANY = 200;
const NAMED_EACH_STATE = 3;
const RELIEF: Record<string, string[]> = {
  "data-amount-5": ["data-amount-6", "data-amount-7"],
  "data-you": ["data-you-line"],
  "data-quiet": ["status-watch"],
};

const toneOf = (b: DriftBranch): string =>
  b.mine && b.state !== "abandoned"
    ? "data-you"
    : b.state === "abandoned"
      ? "data-held"
      : b.state === "waiting"
        ? "data-quiet"
        : "data-amount-5";

const coastLine = (x0: number, across: number, amp: number, seed: number): Point[] => {
  const r = seeded(seed);
  const waves = Array.from({ length: 6 }, (_, i) => [
    (i + 1) * (0.7 + r() * 0.6),
    r() * 6.28,
    1 / (i + 1),
  ]);
  return Array.from({ length: 49 }, (_, i) => {
    const t = (i / 48) * 6.28;
    const x = x0 + amp * waves.reduce((a, [f, p, m]) => a + m! * Math.sin(t * f! * 0.6 + p!), 0);
    return [x, (across * i) / 48] as const;
  });
};

const flowAcross = (points: readonly Point[]): string =>
  monotone(points.map(([x, y]) => [y, x] as const)).replace(/(-?[\d.]+) (-?[\d.]+)/g, "$2 $1");

export const driftLabelWidth = (b: DriftBranch, down = false): number =>
  (b.name.length + String(b.ahead).length + 1) * (down ? 7.4 : 6.4) + 4;

type Box = [number, number, number, number];

const overlap = (a: Box, b: Box, give: number): number =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]) + give) *
  Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]) + give);

const headLines = (
  count: number,
  commits: number,
  label: string,
  words: boolean,
  down: boolean,
) => ({
  w: Math.max(
    (label.length + String(count).length + 1) * (down ? 8.6 : 7.6),
    words ? (String(commits).length + 8) * (down ? 7.1 : 6.6) : 0,
  ),
  h: words ? (down ? 44 : 38) : 20,
});

type Placed = { along: number; cross: number; r: number; index: number };

/**
 * Branches as pieces of land that broke off main. main is the coast; a branch is as large as the
 * commits main does not have and lies as far out as its last commit is ago, on a scale that
 * stretches the last days. Pure and deterministic.
 */
export function driftLayout(list: readonly DriftBranch[], options: DriftOptions): DriftLayout {
  const { width: W, height: H, down = false, seed = 9, words = true, zones = false } = options;
  const out = down ? H : W;
  const across = down ? W : H;
  const many = list.length > MANY;
  const random = seeded(seed);
  const x0 = down ? 56 : many ? 70 : 74;
  const off = down ? 52 : many ? 50 : 84;
  const pr = down ? 60 : many ? 50 : 80;
  const furthest = list.reduce((a, b) => Math.max(a, b.days), 0);
  const max = Math.max(760, furthest * 1.05);
  const alongOf = (days: number) =>
    x0 + off + ((out - x0 - off - pr) * Math.log(1 + days)) / Math.log(1 + max);
  const top = down ? 0 : many && !words ? 40 : many ? 60 : 58;
  const bottom = down ? 0 : 30;
  const total = list.reduce((a, b) => a + b.ahead, 0);
  const largest = list.reduce((a, b) => Math.max(a, b.ahead), 0);
  const area = Math.max(1, (out - x0 - off - pr) * (across - top - bottom));
  const unit = Math.min(
    down ? 190 : 300,
    (0.45 * area) / Math.max(1, total),
    ((many ? 0.05 : 0.12) * area) / Math.max(1, largest),
  );
  const radius = (ahead: number) => Math.sqrt((ahead * unit) / Math.PI);
  const rise = (b: DriftBranch) =>
    b.state === "abandoned"
      ? 0
      : b.state === "waiting"
        ? 3
        : Math.min(10, 3 + radius(b.ahead) * 0.16);
  const xy = (along: number, cross: number): [number, number] =>
    down ? [cross, along] : [along, cross];

  const named = new Set<number>();
  if (!many) {
    list.forEach((b, i) => b.name && named.add(i));
  } else {
    for (const { state } of DRIFT_STATES) {
      list
        .map((_, i) => i)
        .filter((i) => list[i]!.state === state)
        .sort((a, b) => list[b]!.ahead - list[a]!.ahead || a - b)
        .slice(0, NAMED_EACH_STATE)
        .forEach((i) => list[i]!.name && named.add(i));
    }
  }

  const heads = DRIFT_STATES.map(({ state, label, from }) => {
    const members = list.filter((b) => b.state === state);
    const commits = members.reduce((a, b) => a + b.ahead, 0);
    const x = down ? 16 : from ? alongOf(from) + 16 : x0 + 22;
    const y = down ? (from ? alongOf(from) + 12 : x0 + 18) : 14;
    const size = headLines(members.length, commits, label, words, down);
    return {
      state,
      label,
      count: members.length,
      commits,
      x: Math.round(x),
      y: Math.round(y),
      ...size,
    };
  }).filter((h) => h.count > 0 || zones);
  const waiting = heads.find((h) => h.state === "waiting");
  const abandoned = heads.find((h) => h.state === "abandoned");
  if (!down && waiting && abandoned) {
    waiting.x = Math.min(waiting.x, abandoned.x - Math.round(waiting.w) - 20);
  }

  const order = list.map((_, i) => i).sort((a, b) => list[b]!.ahead - list[a]!.ahead || a - b);
  const placed: Placed[] = [];
  if (many) {
    const G = 26;
    const grid = new Map<number, [number, number, number][]>();
    const nearest = (x: number, y: number, R: number) => {
      let m = 1e9;
      const n = Math.ceil((R + 14) / G) + 1;
      const a = Math.floor(x / G);
      const b = Math.floor(y / G);
      for (let i = a - n; i <= a + n; i++) {
        for (let j = b - n; j <= b + n; j++) {
          for (const p of grid.get(i * 999 + j) ?? []) {
            m = Math.min(m, Math.hypot(p[0] - x, p[1] - y) - p[2] - R);
          }
        }
      }
      return m;
    };
    const hold = (x: number, y: number, R: number) => {
      const key = Math.floor(x / G) * 999 + Math.floor(y / G);
      const cell = grid.get(key);
      if (cell) cell.push([x, y, R]);
      else grid.set(key, [[x, y, R]]);
    };
    for (const i of order) {
      const b = list[i]!;
      const R = radius(b.ahead);
      const has = named.has(i);
      let best: [number, number, number] | undefined;
      for (let t = 0; t < (has ? 90 : 14); t++) {
        const cross =
          R + top + 4 + (across - 2 * R - top - bottom - 8 - (has && !down ? 22 : 0)) * random();
        const along = Math.max(
          x0 + R + 8,
          Math.min(out - R - 6, alongOf(b.days) + (random() - 0.5) * 14),
        );
        const v = -nearest(along, cross, R + (has ? 26 : 0));
        if (!best || v < best[0]) best = [v, along, cross];
      }
      const [, along, cross] = best!;
      placed.push({ along, cross, r: R, index: i });
      hold(along, cross, R + (has ? 5 : 0));
      if (has) {
        const [cx, cy] = xy(along, cross);
        const half = driftLabelWidth(b, down) / 2 - 2;
        for (let z = -half; z <= half; z += 9) {
          const [px, py] = xy(cx + z, cy + R + 12);
          hold(px, py, 10);
        }
      }
    }
  } else {
    const keep: Box[] = heads.map((h) => [h.x - 6, h.y - 4, h.x + h.w + 8, h.y + h.h + 6]);
    const boxesOf = (i: number, along: number, cross: number, R: number): Box[] => {
      const b = list[i]!;
      const [x, y] = xy(along, cross);
      const t = named.has(i) ? driftLabelWidth(b, down) : 0;
      const land: Box = [x - R * 1.12, y - R * 0.96 - rise(b), x + R * 1.12, y + R * 0.96];
      return t ? [land, [x - t / 2, y + R * 0.96, x + t / 2, y + R * 0.96 + 19]] : [land];
    };
    let win: { total: number; placed: Placed[] } | undefined;
    const tries = list.length > 80 ? 2 : list.length > 40 ? 6 : 48;
    for (let go = 0; go < tries; go++) {
      const sequence = go
        ? order
            .map((i, k) => [k + random() * list.length * 0.9, i] as const)
            .sort((a, b) => a[0] - b[0])
            .map(([, i]) => i)
        : order;
      const boxes = [...keep];
      const here: Placed[] = [];
      let sum = 0;
      for (const i of sequence) {
        const b = list[i]!;
        const R = radius(b.ahead);
        const a0 = Math.max(x0 + R + 14, Math.min(out - R - 10, alongOf(b.days)));
        const lo = (down ? 16 : top) + R + (down ? 0 : rise(b));
        const hi = across - (down ? 16 : bottom) - R - (down ? 0 : 19);
        const today = b.days < 1;
        const slack = today ? (alongOf(1) - alongOf(b.days)) * 0.9 : 0;
        let best: { v: number; along: number; cross: number; boxes: Box[] } | undefined;
        for (let da = today ? Math.min(0, x0 + R + 16 - a0) : 0; da <= slack; da += 6) {
          for (let cross = lo; cross <= Math.max(lo, hi); cross += 5) {
            const mine = boxesOf(i, a0 + da, cross, R);
            let v =
              Math.abs(da) * (today ? 0.1 : 0.6) +
              random() * 4 +
              Math.abs(cross - (lo + hi) / 2) * 0.05;
            for (const z of mine) {
              v +=
                (down ? 0 : Math.max(0, x0 + 16 - z[0]) * 60) +
                (Math.max(0, 8 - z[0]) + Math.max(0, z[2] - W + 8) + Math.max(0, z[3] - H + 4)) *
                  60;
              for (const p of boxes) v += overlap(z, p, 10) * 2;
            }
            if (here.length) {
              let n = 1e9;
              for (const p of here) {
                n = Math.min(n, Math.hypot(p.along - a0, p.cross - cross) - p.r - R);
              }
              v += Math.max(0, 90 - n) * 0.5;
            }
            if (!best || v < best.v) best = { v, along: a0 + da, cross, boxes: mine };
          }
        }
        sum += best!.v;
        here.push({ along: best!.along, cross: best!.cross, r: R, index: i });
        boxes.push(...best!.boxes);
      }
      if (!win || sum < win.total) win = { total: sum, placed: here };
    }
    const taken = [...keep];
    for (const p of win?.placed ?? []) {
      const b = list[p.index]!;
      const hidden = placed.some(
        (q) => Math.hypot(q.along - p.along, q.cross - p.cross) < (q.r + p.r) * 0.8,
      );
      if (hidden) {
        const lo = (down ? 16 : top) + p.r + (down ? 0 : rise(b));
        const hi = across - (down ? 16 : bottom) - p.r - (down ? 0 : 19);
        const since = b.state === "abandoned" ? alongOf(90) : alongOf(30);
        const from = Math.min(p.along, b.state === "flight" ? x0 + p.r + 14 : since + p.r);
        const until = b.state === "waiting" ? alongOf(90) : since;
        const to = Math.max(p.along, b.state === "abandoned" ? out - p.r - 10 : until - p.r);
        search: for (let da = 0; da <= to - from; da += 12) {
          for (const along of [p.along - da, p.along + da]) {
            if (along < from || along > to) continue;
            for (let cross = lo; cross <= hi; cross += 5) {
              const mine = boxesOf(p.index, along, cross, p.r);
              const inside = mine.every((z) => z[0] >= 8 && z[2] <= W - 8 && z[3] <= H - 4);
              if (inside && !mine.some((z) => taken.some((o) => overlap(z, o, 0) > 0))) {
                p.along = along;
                p.cross = cross;
                break search;
              }
            }
          }
        }
      }
      taken.push(...boxesOf(p.index, p.along, p.cross, p.r));
      placed.push(p);
    }
  }

  const outlineOf = (ahead: number, cx: number, cy: number): Point[] => {
    const n = ahead * unit < 60 ? 5 : 7 + Math.floor(random() * 3);
    const turn = random() * 6.28;
    const points = Array.from({ length: n }, (_, i) => {
      const t = turn + ((i + (random() - 0.5) * 0.6) / n) * 6.283;
      const z = 0.84 + random() * 0.32;
      return [Math.cos(t) * z * 1.14, Math.sin(t) * z * 0.88] as const;
    });
    const k = Math.sqrt((ahead * unit) / areaOf(points));
    return points.map(([x, y]) => [cx + x * k, cy + y * k] as const);
  };

  const flats = new Map<string, string>();
  const pieces = placed
    .map((p) => ({ ...p, at: xy(p.along, p.cross) }))
    .sort((a, b) => a.at[1] - b.at[1])
    .map(({ index, r, at: [x, y] }): DriftPiece => {
      const b = list[index]!;
      const outline = outlineOf(b.ahead, x, y);
      const tone = toneOf(b);
      const corner = Math.min(12, r * 0.42);
      const piece: DriftPiece = {
        index,
        x,
        y,
        r,
        up: 0,
        tone,
        flat: many && r < 9,
        shadow: "",
        side: "",
        top: "",
        outlined: false,
        relief: [],
        outline,
      };
      if (piece.flat) {
        const d =
          r < 2.2
            ? `M${round(x - r)} ${round(y)}h${round(2 * r)}v${round(r)}h${round(-2 * r)}Z`
            : softened(outline, corner);
        flats.set(tone, (flats.get(tone) ?? "") + d);
        piece.top = d;
        return piece;
      }
      const up = many ? Math.min(rise(b), 4) : rise(b);
      piece.up = up;
      const g = (r + (many ? 2 : 5)) / r;
      piece.shadow = softened(
        outline.map(([a, c]) => [x + (a - x) * g, y + (c - y) * g] as const),
        corner * g,
      );
      piece.side = softened(outline, corner);
      piece.top = softened(
        outline.map(([a, c]) => [a, c - up] as const),
        corner,
      );
      piece.outlined = b.state === "abandoned" && !many;
      (RELIEF[tone] ?? []).forEach((inner, j) => {
        const k = j ? 0.3 : 0.62;
        if (r * k < (j ? 11 : 5)) return;
        const e = outlineOf(
          b.ahead * k * k,
          x - r * (0.12 + 0.1 * j),
          y - up - r * (0.1 + 0.05 * j),
        );
        piece.relief.push({ d: softened(e, corner * k + 2), tone: inner });
      });
      return piece;
    });

  const taken: Box[] = heads.map((h) => [h.x, h.y, h.x + h.w, h.y + h.h]);
  for (const piece of [...pieces].sort(
    (a, b) => list[b.index]!.ahead - list[a.index]!.ahead || a.index - b.index,
  )) {
    if (!named.has(piece.index)) continue;
    const w = driftLabelWidth(list[piece.index]!, down);
    const x = Math.max(6 + w / 2, Math.min(W - w / 2 - 6, piece.x));
    const y = Math.max(...piece.outline.map((p) => p[1])) + 3;
    const box: Box = [x - w / 2, y, x + w / 2, y + 16];
    if (taken.some((t) => overlap(box, t, -2) > 0)) continue;
    taken.push(box);
    piece.label = { x, y };
  }

  const line = (p: readonly Point[]) =>
    down ? monotone(p.map(([a, b]) => [b, a] as const)) : flowAcross(p);
  const far = down ? `L${W} ${H}L0 ${H}Z` : `L${W} ${H}L${W} 0Z`;
  const near = down ? `L${W} 0L0 0Z` : `L0 ${H}L0 0Z`;
  const seas = [
    { days: 30, tone: "surface-sunken" },
    { days: 90, tone: "surface-canvas" },
  ].map(({ days, tone }) => ({
    d: line(coastLine(alongOf(days), across, 8, days + 3)) + far,
    tone,
  }));
  const coast = [
    { dx: 0, tone: "data-amount-5" },
    { dx: -0.3, tone: "data-amount-6" },
    { dx: -0.62, tone: "data-amount-7" },
  ].map(({ dx, tone }) => ({
    d: line(coastLine(x0 * (1 + dx), across, 11 * (1 + dx * 0.6), 9)) + near,
    tone,
  }));

  const years = Math.floor(max / 365.25);
  const tickDays: [string, number][] = [
    ["Today", 0],
    ["1 week", 7],
    ["30 days", 30],
    ["90 days", 90],
    ["1 year", 365],
    ...(years > 6 ? ([["4 years", 1461]] as [string, number][]) : []),
    years > 3 ? [`${years} years`, Math.round(years * 365.25)] : ["2 years", 730],
  ];
  const ticks = down
    ? []
    : tickDays.map(([label, days]) => ({
        label,
        x: days ? alongOf(days) : Math.max(x0 + 22 + label.length * 2.8, alongOf(0)),
        y: H - 12,
      }));

  return {
    width: W,
    height: H,
    down,
    seas,
    coast,
    main: { x: down ? 16 : Math.round((x0 - 32) / 2 - 6), y: 14 },
    heads: heads.map(({ state, x, y, count, commits }) => ({ state, x, y, count, commits })),
    ticks,
    flats: [...flats].map(([tone, d]) => ({ tone, d })),
    pieces,
  };
}
