import type { CoupledRow, Risk } from "@commitscape/data";
import { many, within } from "../format";

export const pct = (n: number): string => {
  const p = Math.round(n * 100);
  return p === 0 && n > 0 ? "<1%" : `${p}%`;
};

const nameOf = (path: string) => path.replace(/\/$/, "").split("/").at(-1) ?? path;

export type Rect = { x: number; y: number; w: number; h: number };

/** A squarified treemap: each item gets the share of `rect` its value is of the whole, largest first, each rectangle as near a square as the rest allow. */
export function squarify<T>(
  items: readonly T[],
  value: (item: T) => number,
  rect: Rect,
): (Rect & { item: T })[] {
  const list = items.filter((t) => value(t) > 0).sort((a, b) => value(b) - value(a));
  const total = list.reduce((n, t) => n + value(t), 0);
  const out: (Rect & { item: T })[] = [];
  if (total <= 0 || rect.w <= 0 || rect.h <= 0) return out;
  const scale = (rect.w * rect.h) / total;
  let r = { ...rect };
  const area = (t: T) => value(t) * scale;
  const worst = (row: readonly T[], side: number) => {
    const sum = row.reduce((n, t) => n + area(t), 0);
    const max = Math.max(...row.map(area));
    const min = Math.min(...row.map(area));
    return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
  };
  const lay = (row: readonly T[]) => {
    const sum = row.reduce((n, t) => n + area(t), 0);
    if (r.w >= r.h) {
      const w = sum / r.h;
      let y = r.y;
      for (const t of row) {
        const h = area(t) / w;
        out.push({ item: t, x: r.x, y, w, h });
        y += h;
      }
      r = { x: r.x + w, y: r.y, w: r.w - w, h: r.h };
    } else {
      const h = sum / r.w;
      let x = r.x;
      for (const t of row) {
        const w = area(t) / h;
        out.push({ item: t, x, y: r.y, w, h });
        x += w;
      }
      r = { x: r.x, y: r.y + h, w: r.w, h: r.h - h };
    }
  };
  let row: T[] = [];
  for (const t of list) {
    const side = Math.min(r.w, r.h);
    if (row.length === 0 || worst([...row, t], side) <= worst(row, side)) row.push(t);
    else {
      lay(row);
      row = [t];
    }
  }
  if (row.length > 0) lay(row);
  return out;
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

export type Coupled = "folder" | "across" | "test";

/** What ties a pair: a test and its source, two files in one folder, or two folders nothing in the code ties together. */
export function pairKind(c: CoupledRow): Coupled {
  return c.kind === "test_with_source" ? "test" : c.cross_folder ? "across" : "folder";
}

/** How many commits of the Window touched a file, read back from a pair it is in. */
export function commitsOf(path: string, pairs: readonly CoupledRow[]): number | null {
  for (const c of pairs) {
    if (c.first === path && c.second_given_first > 0)
      return Math.round(c.together / c.second_given_first);
    if (c.second === path && c.first_given_second > 0)
      return Math.round(c.together / c.first_given_second);
  }
  return null;
}

export type NetRow = { key: string; label: string; side: 0 | 1; y: number; file: boolean };

/** The coupling network's two columns: each folder goes to the side with fewer rows so far, its name over its files, a row each. */
export function networkOf(
  groups: readonly ArcGroup[],
  row = 22,
  gap = 10,
): { rows: NetRow[]; height: number } {
  const used: [number, number] = [0, 0];
  const rows: NetRow[] = [];
  for (const g of groups) {
    const side: 0 | 1 = used[1] < used[0] ? 1 : 0;
    let y = used[side] + (used[side] > 0 ? gap : 0);
    rows.push({ key: g.key, label: g.label, side, y, file: false });
    for (const f of g.files) {
      y += row;
      rows.push({ key: f, label: f.split("/").at(-1) ?? f, side, y, file: true });
    }
    used[side] = y + row;
  }
  return { rows, height: Math.max(...used) };
}

const CHURN_STEPS = [1, 2, 5, 10, 20, 40, 80, 100, 150, 200, 300, 500, 1000, 2000, 5000];

/** The top of the churn scale: the first round step above the busiest file. */
export function churnTop(max: number): number {
  return CHURN_STEPS.find((s) => s >= max * 1.05) ?? Math.ceil(max * 1.12);
}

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

export type Placed = { side: "right" | "left"; dy: number } | null;

const LIFTS = [0, -18, 18, -34, 34];

/** Where each dot's label goes: beside it on the right, else on the left, else lifted up or down with a leader back to the dot; never over another label or dot, nor out of the plot. */
export function placeLeaders(
  dots: readonly { x: number; y: number; r: number; w: number }[],
  bounds: Box,
): Placed[] {
  const placed: Box[] = dots.map((d) => ({ x: d.x - d.r, y: d.y - d.r, w: d.r * 2, h: d.r * 2 }));
  return dots.map((d) => {
    for (const dy of LIFTS)
      for (const side of ["right", "left"] as const) {
        const gap = dy === 0 ? 5 : 14;
        const x = side === "right" ? d.x + d.r + gap : d.x - d.r - gap - d.w;
        const box = { x, y: d.y + dy - 8, w: d.w, h: 16 };
        if (
          box.x < bounds.x ||
          box.x + box.w > bounds.x + bounds.w ||
          box.y < bounds.y ||
          box.y + box.h > bounds.y + bounds.h
        )
          continue;
        if (placed.some((p) => overlaps(p, box))) continue;
        placed.push(box);
        return { side, dy };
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
