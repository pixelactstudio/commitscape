import { polygon } from "./curve";
import { round, type Point } from "./land-curves";

export type PackageLevel = "latest" | "patch" | "minor" | "major" | "majors";

export type PackagePriority = "act" | "plan" | "watch" | "fine";

export type TerracePackage = {
  name: string;
  level: PackageLevel;
  priority: PackagePriority;
  production: boolean;
  days: number;
};

export const TERRACE_LEVELS: readonly { level: PackageLevel; label: string }[] = [
  { level: "latest", label: "on the latest" },
  { level: "patch", label: "a patch behind" },
  { level: "minor", label: "a minor behind" },
  { level: "major", label: "a major behind" },
  { level: "majors", label: "two majors or more" },
];

export type TerraceBlock = {
  index: number;
  tone: string;
  tall: boolean;
  top: string;
  front: string;
  side: string;
  outline: Point[];
  mid: number;
  foot: number;
};

export type TerraceLayout = {
  width: number;
  height: number;
  stack: boolean;
  unit: number;
  ground: { d: string; tone: string }[];
  ops: { d: string; tone: string }[];
  edges: string;
  blocks: TerraceBlock[];
  labels: { index: number; x: number; y: number; tone: string; step: number }[];
  steps: {
    level: PackageLevel;
    label: string;
    count: number;
    days: number;
    x: number;
    y: number;
  }[];
};

/** The faces of blocks of one height that stand side by side, by their tone. */
type Faces = Map<string, { side: string; front: string; top: string }>;

const CROWDED = 400;
const NEED_TONE: Record<Exclude<PackagePriority, "fine">, string> = {
  act: "status-act",
  plan: "text-primary",
  watch: "status-watch",
};
const URGENCY: Record<PackagePriority, number> = { act: 0, plan: 1, watch: 2, fine: 3 };
const NARROW = 560;
const NAME_ROOM = 84;
const STEP_ROOM = 128;

export const terraceNameWidth = (name: string): number => name.length * 5.8;

const halfOf = (packages: readonly TerracePackage[], label: { index: number }) =>
  terraceNameWidth(packages[label.index]!.name) / 2;

function apartFrom(labels: TerraceLayout["labels"], packages: readonly TerracePackage[]) {
  const urgent = [...labels].sort(
    (a, b) => Number(b.tone === "text-act") - Number(a.tone === "text-act"),
  );
  const kept: TerraceLayout["labels"] = [];
  for (const label of urgent) {
    const met = kept.some(
      (k) =>
        k.step === label.step &&
        Math.abs(k.x - label.x) < halfOf(packages, k) + halfOf(packages, label) + 6,
    );
    if (!met) kept.push(label);
  }
  return kept;
}

/**
 * Ground that goes down a step for every kind of version further behind. A block is a package, and
 * the ones that need somebody stand taller in front with their names. A terrace is as long as it
 * has packages; on a narrow width the steps come towards you. Pure and deterministic.
 */
export function terraceLayout(
  packages: readonly TerracePackage[],
  options: { width: number },
): TerraceLayout {
  const W = options.width;
  const stack = W < NARROW;
  const crowded = packages.length > CROWDED;
  const steps = TERRACE_LEVELS.map(({ level, label }) => ({
    level,
    label,
    list: packages.map((p, index) => ({ ...p, index })).filter((p) => p.level === level),
  }));
  const n = steps.length;
  const D = crowded ? Math.max(6, Math.ceil(Math.sqrt(packages.length) / 2)) : 6;
  const G = crowded ? 2 : 0.7;
  const least = crowded ? Math.round(D * 0.6) : 3;
  const vx = crowded ? 0.43 : 0.34;
  const vy = crowded ? 0.44 : 0.38;
  const widthsOf = (at: number) => {
    const columns = steps.map((s) => Math.max(at, Math.ceil(s.list.length / D)));
    const total = columns.reduce((a, c) => a + c + G * 2, 0);
    return {
      gapped: columns,
      across: total,
      unit: stack ? 20 : Math.max(1.5, Math.min(35, (W - 40) / (total + D * vx - G * 0.3))),
    };
  };
  const first = widthsOf(least);
  const { gapped, across, unit } = stack
    ? first
    : widthsOf(Math.max(least, Math.ceil(STEP_ROOM / first.unit - G * 2)));
  const U = unit;
  const V: Point = [U * vx, -U * vy];
  const dz = crowded ? 26 : 34;
  const bz = U * 0.27;
  const tz = crowded ? U * 2.3 : U * 0.9;
  const bw = 0.8;
  const foot = 104;
  const rise = 88;
  const spare = stack ? 0 : Math.max(0, (W - 40) / U - (across + D * vx - G * 0.3)) / n;
  const more = Math.floor(spare);
  const pad = G + (spare - more) / 2;
  const per = stack ? Math.max(1, Math.floor((W - 16 - 6 * V[0] - 8) / U - G * 2)) : 0;
  const cols = steps.map((_, i) => (stack ? per : gapped[i]! + more));
  const deep = steps.map((s) => (stack ? Math.max(1, Math.ceil(s.list.length / per)) : D));
  const X0 = (stack ? 16 : 24) - G * U * 0.3;
  const TOP: number[] = [];
  let y = 12 + tz * 0.8 + (deep[0]! + 0.3) * -V[1];
  steps.forEach((_, i) => {
    TOP.push(y);
    y += stack ? rise + (i < n - 1 ? (deep[i + 1]! + 0.6) * -V[1] : 0) : dz;
  });
  const H = stack ? TOP[n - 1]! + rise : TOP[n - 1]! + foot;
  const off: number[] = [];
  let used = 0;
  steps.forEach((_, i) => {
    off.push(stack ? 0 : used);
    used += cols[i]! + pad * 2;
  });
  const at = (a: number, b: number, z: number, i: number): Point => [
    X0 + a * U + b * V[0],
    TOP[i]! + b * V[1] - z,
  ];
  const ground: { d: string; tone: string }[] = [];
  const ops: { d: string; tone: string }[] = [];
  const earth = (points: readonly Point[], tone: string) =>
    ground.push({ d: polygon(points), tone });
  let edges = "";
  const places: TerraceLayout["steps"] = [];
  steps.forEach((step, i) => {
    const w = cols[i]! + pad * 2;
    const a0 = off[i]!;
    const a1 = a0 + w;
    const e0 = i === 0 || stack ? -(X0 + 240) / U : 0;
    const e1 = i === n - 1 || stack ? (W + 60) / U : 0;
    const far = deep[i]! + 0.3;
    earth(
      [
        at(a0 + e0, -0.3, 0, i),
        at(a1 + e1, -0.3, 0, i),
        at(a1 + e1, far, 0, i),
        at(a0 + e0, far, 0, i),
      ],
      "surface-selected",
    );
    const left = at(a0 + e0, -0.3, 0, i);
    const right = at(a1 + e1, -0.3, 0, i);
    const under = stack && i < n - 1 ? TOP[i + 1]! + (deep[i + 1]! + 0.3) * V[1] : H;
    earth([left, right, [right[0], under], [left[0], under]], "surface-sunken");
    if (!stack && i < n - 1) {
      earth(
        [at(a1, -0.3, 0, i), at(a1, far, 0, i), at(a1, far, -dz, i), at(a1, -0.3, -dz, i)],
        "line-strong",
      );
    }
    edges += `M${round(Math.max(0, left[0]))} ${round(left[1])}H${round(Math.min(W, right[0]))}`;
    const x = Math.max(stack ? 16 : 24, at(a0, -0.3, 0, i)[0] + (i && !stack ? 14 : 0));
    places.push({
      level: step.level,
      label: step.label,
      count: step.list.length,
      days: step.list.reduce((a, p) => Math.max(a, p.days), 0),
      x: Math.round(x),
      y: Math.round(left[1]),
    });
  });

  const blocks: TerraceBlock[] = [];
  const labels: TerraceLayout["labels"] = [];
  steps.forEach((step, i) => {
    const C = cols[i]!;
    const R = deep[i]!;
    const need = step.list
      .filter((p) => p.priority !== "fine")
      .sort(
        (a, b) => URGENCY[a.priority] - URGENCY[b.priority] || b.days - a.days || a.index - b.index,
      );
    const apart = Math.ceil(NAME_ROOM / U);
    const room = crowded ? 1 : Math.max(1, Math.floor((C - 1) / apart) + 1);
    const named = need
      .filter((p) => p.name)
      .slice(0, room)
      .sort((a, b) => a.index - b.index);
    const chosen = new Set(named.map((p) => p.index));
    const rest = step.list
      .filter((p) => p.priority === "fine")
      .sort((a, b) => (a.production ? 0 : 1) - (b.production ? 0 : 1) || a.index - b.index);
    const unnamed = need.filter((p) => !chosen.has(p.index));
    type Put = { p: (typeof step.list)[number]; a: number; b: number };
    const put: Put[] = [];
    const gap =
      named.length > 1 ? Math.max(1, Math.min(apart, Math.floor((C - 1) / (named.length - 1)))) : 0;
    if (stack) {
      const front = Math.min(
        C,
        Math.max(
          step.list.length - C * (R - 1),
          (named.length - 1) * gap + 1,
          named.length ? 3 : 0,
        ),
      );
      const cells: [number, number][] = [];
      for (let a = 0; a < front; a++) cells.push([a, 0]);
      for (let b = R - 1; b > 0; b--) for (let a = 0; a < C; a++) cells.push([a, b]);
      const columns = named.map((_, j) =>
        Math.min(front - 1, Math.max(0, front - 2 - gap * (named.length - 1 - j))),
      );
      named.forEach((p, j) => put.push({ p, a: columns[j]!, b: 0 }));
      const free = cells
        .filter(([a, b]) => b || !columns.includes(a))
        .slice(0, step.list.length - named.length);
      [
        ...unnamed,
        ...rest.filter((p) => !p.production),
        ...rest.filter((p) => p.production),
      ].forEach((p, j) => {
        const cell = free[j];
        if (cell) put.push({ p, a: cell[0], b: cell[1] });
      });
    } else {
      const taken = new Set<string>();
      const end = Math.max(0, C - 1 - (crowded ? 5 : 1));
      named.forEach((p, j) => {
        const a = Math.max(0, end - gap * (named.length - 1 - j));
        taken.add(`${a},0`);
        put.push({ p, a, b: 0 });
      });
      const front: [number, number][] = [];
      for (let b = 0; b < R; b++) {
        for (let a = C - 1; a >= 0; a--) if (!taken.has(`${a},${b}`)) front.push([a, b]);
      }
      unnamed.forEach((p, j) => {
        const cell = front[j];
        if (!cell) return;
        taken.add(`${cell[0]},${cell[1]}`);
        put.push({ p, a: cell[0], b: cell[1] });
      });
      const back: [number, number][] = [];
      for (let b = R - 1; b >= 0; b--) {
        for (let a = 0; a < C; a++) if (!taken.has(`${a},${b}`)) back.push([a, b]);
      }
      const ok = back.slice(back.length - rest.length);
      rest.forEach((p, j) => {
        const cell = ok[j];
        if (cell) put.push({ p, a: cell[0], b: cell[1] });
      });
    }
    put.sort((x, z) => x.a - z.a);
    for (let b = R - 1; b >= 0; b--) {
      const plain: Faces = new Map();
      const tall: (Put & { tone: string })[] = [];
      const solids: { put: Put; tone: string; solid: ReturnType<typeof boxAt> }[] = [];
      for (const q of put) {
        if (q.b !== b) continue;
        if (q.p.priority !== "fine") {
          tall.push({ ...q, tone: NEED_TONE[q.p.priority] });
          continue;
        }
        const tone = q.p.production ? "data-amount-5" : "data-amount-3";
        const solid = boxAt(i, q.a, b, bz);
        stand(plain, solid, tone);
        solids.push({ put: q, tone, solid });
      }
      paint(plain);
      for (const { put: q, tone, solid } of solids) keepBlock(q.p.index, tone, false, solid);
      let row: Faces = new Map();
      let high = false;
      for (const q of tall) {
        const isNamed = chosen.has(q.p.index);
        if (isNamed !== high) {
          paint(row);
          row = new Map();
          high = isNamed;
        }
        const solid = boxAt(i, q.a, b, isNamed ? tz : Math.max(bz * 1.25, tz * 0.55));
        stand(row, solid, q.tone);
        keepBlock(q.p.index, q.tone, true, solid);
        if (isNamed) {
          const half = terraceNameWidth(q.p.name) / 2;
          labels.push({
            index: q.p.index,
            step: i,
            x: Math.max((stack ? 16 : 24) + half, Math.min(W - half - 6, solid.mid)),
            y: Math.round(TOP[i]! - 0.3 * V[1]) + 18,
            tone: q.p.priority === "act" ? "text-act" : "text-primary",
          });
        }
      }
      paint(row);
    }
  });

  function stand(faces: Faces, solid: ReturnType<typeof boxAt>, tone: string) {
    const own = faces.get(tone) ?? { side: "", front: "", top: "" };
    own.side += polygon(solid.side);
    own.front += polygon(solid.front);
    own.top += polygon(solid.top);
    faces.set(tone, own);
  }

  function paint(faces: Faces) {
    for (const part of ["side", "front", "top"] as const)
      for (const [tone, own] of faces) {
        ops.push({ d: own[part], tone });
        if (part !== "top")
          ops.push({ d: own[part], tone: part === "side" ? "data-shade-far" : "data-shade-near" });
      }
  }

  function boxAt(i: number, a: number, b: number, h: number) {
    const x = off[i]! + pad + a + (1 - bw) / 2;
    const x2 = x + bw;
    const y1 = b + 0.12;
    const y2 = b + 0.88;
    const A = at(x, y1, 0, i);
    const B = at(x2, y1, 0, i);
    const At = at(x, y1, h, i);
    const Bt = at(x2, y1, h, i);
    const Ct = at(x2, y2, h, i);
    const Dt = at(x, y2, h, i);
    const C0 = at(x2, y2, 0, i);
    return {
      front: [A, B, Bt, At],
      side: [B, C0, Ct, Bt],
      top: [At, Bt, Ct, Dt],
      outline: [A, B, C0, Ct, Dt, At],
      mid: (A[0] + B[0]) / 2,
      foot: A[1],
    };
  }

  function keepBlock(index: number, tone: string, tall: boolean, solid: ReturnType<typeof boxAt>) {
    blocks.push({
      index,
      tone,
      tall,
      top: polygon(solid.top),
      front: polygon(solid.front),
      side: polygon(solid.side),
      outline: solid.outline,
      mid: solid.mid,
      foot: solid.foot,
    });
  }

  return {
    width: W,
    height: Math.round(H),
    stack,
    unit,
    ground,
    ops,
    edges,
    blocks,
    labels: apartFrom(labels, packages),
    steps: places,
  };
}
