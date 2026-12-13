import type { CoupledRow, MapBlock, Risk } from "@commitscape/data";
import { many, within } from "../format";

export const pct = (n: number): string => {
  const p = Math.round(n * 100);
  return p === 0 && n > 0 ? "<1%" : `${p}%`;
};

const nameOf = (path: string) => path.replace(/\/$/, "").split("/").at(-1) ?? path;

/** The Areas the holders' map draws: the top-level folders, the largest opened into the folders inside it while it holds most of the code, largest first. */
export function areasOf(children: readonly MapBlock[], max = 12): MapBlock[] {
  let list = children.filter((b) => !b.file && b.lines > 0);
  const total = list.reduce((n, b) => n + b.lines, 0);
  for (let step = 0; step < 4; step++) {
    const big = [...list].sort((a, b) => b.lines - a.lines)[0];
    if (!big || big.lines < total * 0.4) break;
    const inner = big.inside.filter((b) => !b.file && b.lines > 0);
    if (inner.length < 2) break;
    list = [...list.filter((b) => b !== big), ...inner];
  }
  return [...list].sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path)).slice(0, max);
}

/** How many Areas go on each of the map's rows: three, then five, then the rest. */
export function rowsOf(n: number): number[] {
  if (n <= 0) return [];
  if (n <= 3) return [n];
  if (n <= 8) return [3, n - 3];
  return [3, 5, n - 8];
}

/** Each row's height: its share of the lines, never under the least a row needs to be read. */
export function rowHeights(
  lines: readonly number[],
  height: number,
  least = 72,
  gap = 4,
): number[] {
  const room = height - gap * Math.max(0, lines.length - 1);
  const total = lines.reduce((n, v) => n + v, 0) || 1;
  const raw = lines.map((v) => Math.max(least, (room * v) / total));
  const over = raw.reduce((n, v) => n + v, 0) - room;
  if (over <= 0) return raw;
  const give = raw.map((v) => Math.max(0, v - least));
  const spare = give.reduce((n, v) => n + v, 0) || 1;
  return raw.map((v, i) => v - (over * (give[i] ?? 0)) / spare);
}

export type ArcGroup = { key: string; label: string; files: string[] };

export type Arc = { a: string; b: string; degree: number; across: boolean };

/** The files that change together most and the arcs between them, the files grouped by the folder they sit in, the folders with most files first. */
export function arcsOf(
  pairs: readonly CoupledRow[],
  max = 14,
): { groups: ArcGroup[]; arcs: Arc[] } {
  const chosen = [...pairs]
    .sort((a, b) => b.degree - a.degree || b.together - a.together)
    .slice(0, max);
  const files = new Map<string, string[]>();
  const folderOf = (p: string) => p.slice(0, p.lastIndexOf("/") + 1);
  for (const c of chosen)
    for (const p of [c.first, c.second]) {
      const f = folderOf(p);
      const list = files.get(f) ?? [];
      if (!list.includes(p)) list.push(p);
      files.set(f, list);
    }
  const keys = [...files.keys()];
  const short = keys.map((k) => (k === "" ? "root" : nameOf(k)));
  const groups = keys
    .map((key, i) => {
      const twin = short.filter((s) => s === short[i]).length > 1;
      const parts = key.replace(/\/$/, "").split("/");
      const label =
        key === ""
          ? "root"
          : twin && parts.length > 1
            ? `${parts.at(-2)} / ${parts.at(-1)}`
            : (short[i] ?? key);
      return { key, label, files: files.get(key) ?? [] };
    })
    .sort((a, b) => b.files.length - a.files.length || a.key.localeCompare(b.key));
  const arcs = chosen.map((c) => ({
    a: c.first,
    b: c.second,
    degree: c.degree,
    across: folderOf(c.first) !== folderOf(c.second),
  }));
  return { groups, arcs };
}

export const CHAR = 7;

const STEP = 30;
const GAP = 44;

/** Where the arc chart puts each file and each folder's bracket: a folder takes the room its files or its name need, whichever is wider, and the whole is scaled to the width, never more than 1.6 times. */
export function arcLayout(
  groups: readonly ArcGroup[],
  width: number,
): {
  files: { path: string; x: number }[];
  spans: { g: ArcGroup; x0: number; x1: number; room: number }[];
  scale: number;
} {
  const files: { path: string; x: number }[] = [];
  const spans: { g: ArcGroup; x0: number; x1: number; room: number }[] = [];
  let x = 0;
  for (const g of groups) {
    const need = Math.max((g.files.length - 1) * STEP, g.label.length * CHAR - 18);
    const inner = (g.files.length - 1) * STEP;
    const start = x + (need - inner) / 2;
    g.files.forEach((f, i) => files.push({ path: f, x: start + i * STEP }));
    spans.push({ g, x0: start, x1: start + inner, room: need + 18 });
    x += need + GAP;
  }
  const end = Math.max(1, x - GAP);
  return { files, spans, scale: Math.min(1.6, width / end) };
}

const CHURN_STEPS = [1, 2, 5, 10, 20, 40, 60, 100, 150, 200, 300, 500, 1000, 2000, 5000];

/** The churn scale's ticks under its top, on a square-root axis, kept apart by at least `gap` pixels. */
export function churnTicks(top: number, height: number, gap = 16): number[] {
  const y = (v: number) => (Math.sqrt(v) / Math.sqrt(Math.max(1, top))) * height;
  const out: number[] = [];
  for (const t of CHURN_STEPS) {
    if (t > top) break;
    const last = out.at(-1);
    if (last === undefined || y(t) - y(last) >= gap) out.push(t);
  }
  return out;
}

const LINE_STEPS = [1, 2.5, 5];

/** The lines scale's ticks between its ends on a log axis: 10, 25, 50, 100, 250… */
export function lineTicks(lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let mag = 1; mag <= hi * 10; mag *= 10)
    for (const s of LINE_STEPS) if (s * mag >= lo && s * mag <= hi) out.push(s * mag);
  return out;
}

export type Box = { x: number; y: number; w: number; h: number };

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Where each dot's label goes: right of it, else left, else nowhere, never over another label or out of the plot. */
export function placeLabels(
  dots: readonly { x: number; y: number; r: number; w: number }[],
  bounds: Box,
  taken: Box[] = [],
): ("right" | "left" | null)[] {
  const placed: Box[] = [...taken];
  return dots.map((d) => {
    for (const side of ["right", "left"] as const) {
      const x = side === "right" ? d.x + d.r + 5 : d.x - d.r - 5 - d.w;
      const box = { x, y: d.y - 8, w: d.w, h: 16 };
      if (box.x < bounds.x || box.x + box.w > bounds.x + bounds.w || box.y < bounds.y) continue;
      if (placed.some((p) => overlaps(p, box))) continue;
      placed.push(box);
      return side;
    }
    return null;
  });
}

/** The ends of the "if this person left" scale: 5% steps around today's share and the largest after, at least 10 points apart. */
export function leaveScale(now: number, afters: readonly number[]): [number, number] {
  const lo = Math.max(0, Math.floor(now * 20) / 20);
  let hi = Math.min(1, Math.ceil(Math.max(now, ...afters) * 20) / 20);
  if (hi - lo < 0.1) hi = Math.min(1, lo + 0.1);
  return [lo, hi];
}

/** Why the Hotspots list is empty: what the Window changed, what a Hotspot needs, and a longer Window that has some. */
export function hotspotsWhy(risk: Risk): string {
  const h = risk.basis.hotspots;
  const needs =
    h.least_churn !== null && h.least_lines !== null
      ? `at least ${Math.max(h.min_churn, h.least_churn)} commits and ${many(h.least_lines, "line", "lines")}`
      : `at least ${h.min_churn} commits and to be in the top quarter by commits and lines`;
  const then = h.wider ? ` There are some ${within(h.wider)}.` : "";
  return `${many(risk.basis.commits, "commit", "commits")} changed ${many(risk.basis.code_files, "code file", "code files")}; a Hotspot needs ${needs}.${then}`;
}
