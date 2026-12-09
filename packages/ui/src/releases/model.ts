import type { ReleaseRow, ReleaseSummary } from "@commitscape/data";
import { hasRange, UNRELEASED } from "./picker";

export const CHARTED = 40;

export const KIND_ORDER = ["features", "fixes", "docs", "refactors", "tests", "performance", "style", "build and CI", "chores", "reverts", "other"] as const;

export const KIND_COLOUR: Record<string, string> = {
  features: "var(--s1)",
  fixes: "var(--s2)",
  docs: "var(--s4)",
  refactors: "var(--s3)",
  tests: "var(--s5)",
  performance: "var(--s7)",
  style: "var(--s6)",
  "build and CI": "var(--s8)",
  chores: "var(--ink-3)",
  reverts: "var(--removed-solid)",
  other: "var(--other)",
};

export type Measure = "commits" | "lines" | "people";

export const MEASURES: { value: Measure; label: string }[] = [
  { value: "commits", label: "Commits" },
  { value: "lines", label: "Lines Changed" },
  { value: "people", label: "People" },
];

/** The measure the address names for the size chart, commits when it names none. */
export function measureOf(by: string | undefined): Measure {
  return by === "lines" || by === "people" ? by : "commits";
}

/** The listed tags a chart draws: the newest ones with a Release range, at most `most`, oldest first so time runs left to right. */
export function charted(rows: readonly ReleaseRow[], most = CHARTED): ReleaseRow[] {
  return rows
    .filter((r) => r.name !== UNRELEASED && hasRange(r))
    .slice(0, most)
    .reverse();
}

export type YearPoint = { key: string; label: string; stable: number; pre_release: number; stable_tags: number; pre_release_tags: number };

/** Release events per year, every year from the first to the last with a tag, a year with none as zero. */
export function yearPoints(summary: ReleaseSummary | null | undefined): YearPoint[] {
  const years = summary?.years ?? [];
  const first = years[0]?.year;
  const last = years.at(-1)?.year;
  if (first === undefined || last === undefined) return [];
  const by = new Map(years.map((y) => [y.year, y]));
  const out: YearPoint[] = [];
  for (let y = first; y <= last; y++) {
    const e = by.get(y);
    out.push({ key: String(y), label: String(y), stable: e?.stable ?? 0, pre_release: e?.pre_release ?? 0, stable_tags: e?.stable_tags ?? 0, pre_release_tags: e?.pre_release_tags ?? 0 });
  }
  return out;
}

/** The Commit Kinds the charted releases hold, in the Kinds' own order. */
export function kindsIn(rows: readonly ReleaseRow[]): string[] {
  const seen = new Set(rows.flatMap((r) => (r.kinds ?? []).filter((k) => k.commits > 0).map((k) => k.kind)));
  const known: string[] = KIND_ORDER.filter((k) => seen.has(k));
  return [...known, ...[...seen].filter((k) => !known.includes(k)).sort()];
}

/** The release lines a list of tags holds, highest version first. */
export function linesOf(rows: readonly ReleaseRow[]): string[] {
  const lines = new Map<string, [number, number]>();
  for (const r of rows) if (r.line && !lines.has(r.line)) lines.set(r.line, [r.major ?? 0, r.minor ?? 0]);
  return [...lines.entries()].sort(([, a], [, b]) => b[0] - a[0] || b[1] - a[1]).map(([l]) => l);
}

/** The items listed under one heading of a release's Markdown notes, each without its leading dash. */
export function noteItems(notes: string, heading: string): string[] {
  const out: string[] = [];
  let inside = false;
  for (const line of notes.split("\n")) {
    if (line.startsWith("### ")) {
      inside = line.slice(4).trim() === heading;
      continue;
    }
    if (inside && line.startsWith("- ")) out.push(line.slice(2));
  }
  return out;
}

/** The note lines that are reverts of a commit outside the release, the revert named and the commit it reverts. */
export function revertingItems(notes: string): string[] {
  return notes.split("\n").filter((l) => l.startsWith("- ") && /, reverting [0-9a-f]{7,40}$/.test(l)).map((l) => l.slice(2));
}

export type HeldAsk = { sha: string } | { pull: number } | null;

/** What the "which release holds it" box asks for: a pull request by `#123` or a bare number of up to six digits, else a commit by a sha of at least seven hex digits; null for anything else. */
export function heldAsk(text: string | undefined): HeldAsk {
  const t = (text ?? "").trim().toLowerCase();
  const named = /^(?:#|pr\s*#?|pull\s*#?)(\d{1,9})$/.exec(t);
  if (named) return { pull: Number(named[1]) };
  if (/^\d{1,6}$/.test(t)) return { pull: Number(t) };
  if (/^[0-9a-f]{7,40}$/.test(t)) return { sha: t };
  return null;
}

/** Days as a short number with its unit, one decimal under ten. */
export function daysText(days: number | null | undefined): string {
  if (days === null || days === undefined) return "—";
  const shown = days < 10 ? Math.round(days * 10) / 10 : Math.round(days);
  return `${shown.toLocaleString("en")} ${shown === 1 ? "day" : "days"}`;
}
