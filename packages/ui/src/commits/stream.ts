import type { CommitRow, KindCount } from "@commitscape/data";
import { kindTone, type Tone } from "../sheet/tones";

export const DAY = 86_400;

export const DAY_SHOWN = 12;

export const KIND_WORDS: Record<string, { label: string; key: string }> = {
  features: { label: "Feature", key: "feature" },
  fixes: { label: "Fix", key: "fix" },
  docs: { label: "Docs", key: "docs" },
  refactors: { label: "Refactor", key: "refactor" },
  tests: { label: "Test", key: "test" },
  performance: { label: "Perf", key: "perf" },
  style: { label: "Style", key: "style" },
  "build and CI": { label: "Build", key: "build" },
  chores: { label: "Chore", key: "chore" },
  reverts: { label: "Revert", key: "revert" },
  dependencies: { label: "Dependencies", key: "build" },
  ci: { label: "CI", key: "ci" },
  other: { label: "Other", key: "other" },
};

/** A Commit Kind as the stream names it ("Feature" for features) and the colour it is marked in. */
export function kindOf(kind: string | undefined): { label: string; tone: Tone } {
  const k = KIND_WORDS[kind ?? "other"] ?? {
    label: kind ? kind[0]?.toUpperCase() + kind.slice(1) : "Other",
    key: "other",
  };
  return { label: k.label, tone: kindTone(k.key) };
}

/** The Window's commits by Kind for the strip: the biggest first, "other" last, the empty ones left out. */
export function stripOf(
  kinds: readonly KindCount[],
  names: readonly string[],
): { kind: string; index: number; commits: number }[] {
  return kinds
    .filter((k) => k.commits > 0)
    .map((k) => ({ kind: k.kind, index: names.indexOf(k.kind), commits: k.commits }))
    .sort(
      (a, b) =>
        (a.kind === "other" ? 1 : 0) - (b.kind === "other" ? 1 : 0) || b.commits - a.commits,
    );
}

export type Tag = {
  name: string;
  time: number;
  step: string | null;
  channel: string | null;
  commits: number;
  people: number;
};

export type StreamItem = { type: "row"; row: CommitRow } | { type: "tag"; tag: Tag };

export type DayGroup = {
  day: number;
  items: StreamItem[];
  rows: CommitRow[];
  cut: boolean;
  added: number | null;
  removed: number | null;
  people: number;
};

/** The day a commit landed on its author's own clock, as whole days since 1970. */
export const landedDay = (r: Pick<CommitRow, "landed" | "offset">): number =>
  Math.floor((r.landed + r.offset * 60) / DAY);

/** The loaded commits a day at a time, newest first, with the releases that cut the stream: a tag sits above the newest commit it holds, on the day it was made. `top` is true when nothing newer than the first commit is left out, so releases after it show too; the last day is cut when more pages may hold some of it. */
export function daysOf(
  rows: readonly CommitRow[],
  tags: readonly Tag[],
  { top, more }: { top: boolean; more: boolean },
): DayGroup[] {
  const out: DayGroup[] = [];
  const groupOf = (day: number): DayGroup => {
    let g = out.at(-1);
    if (!g || g.day !== day) {
      g = { day, items: [], rows: [], cut: false, added: null, removed: null, people: 0 };
      out.push(g);
    }
    return g;
  };
  const sorted = [...tags].sort((a, b) => b.time - a.time);
  let above = top ? Number.POSITIVE_INFINITY : null;
  for (const r of rows) {
    if (above !== null) {
      const ceiling = above;
      for (const t of sorted.filter((x) => x.time >= r.landed && x.time < ceiling))
        groupOf(Math.floor((t.time + r.offset * 60) / DAY)).items.push({ type: "tag", tag: t });
    }
    const g = groupOf(landedDay(r));
    g.items.push({ type: "row", row: r });
    g.rows.push(r);
    above = r.landed;
  }
  for (const g of out) {
    const counted = g.rows.filter((r) => r.added !== null);
    g.added = counted.length > 0 ? counted.reduce((s, r) => s + (r.added ?? 0), 0) : null;
    g.removed = counted.length > 0 ? counted.reduce((s, r) => s + (r.removed ?? 0), 0) : null;
    g.people = new Set(g.rows.map((r) => r.personId)).size;
  }
  const last = out.at(-1);
  if (last && more) last.cut = true;
  return out;
}

/** How a day is called in the stream: Today and Yesterday, a weekday within the week, else the weekday with the date under it. */
export function dayWords(day: number, today: number): { title: string; sub: string } {
  const d = new Date(day * DAY * 1000);
  const weekday = d.toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const month = d.toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  const date = `${d.getUTCDate()} ${month}`;
  const year = d.getUTCFullYear();
  const thisYear = new Date(today * DAY * 1000).getUTCFullYear();
  const dated = year === thisYear ? date : `${date} ${year}`;
  if (day === today) return { title: "Today", sub: `${weekday} ${dated}` };
  if (day === today - 1) return { title: "Yesterday", sub: `${weekday} ${dated}` };
  return { title: weekday, sub: dated };
}

/** A short day for "written Mon 7 Dec". */
export function shortDay(day: number): string {
  const d = new Date(day * DAY * 1000);
  return `${d.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })} ${d.getUTCDate()} ${d.toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}`;
}

/** The time of day on the author's own clock, "13:31". */
export function clock(at: number, offset: number): string {
  const local = (((at + offset * 60) % DAY) + DAY) % DAY;
  return `${String(Math.floor(local / 3600)).padStart(2, "0")}:${String(Math.floor((local % 3600) / 60)).padStart(2, "0")}`;
}
