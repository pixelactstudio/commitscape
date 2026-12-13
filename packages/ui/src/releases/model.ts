import type { KindCount, ReleaseRow } from "@commitscape/data";
import type { Tone } from "../sheet/tones";
import { STEP } from "../sheet/tones";

export const DAY = 86_400;

export const YEAR = 365 * DAY;

export type StepKey = "major" | "minor" | "patch" | "pre";

/** A tag's step for its mark and badge: its own step, a pre-release as "pre", and a first stable release, which has no step, as a minor. */
export function stepOf(r: Pick<ReleaseRow, "step" | "channel">): StepKey {
  if (r.channel === "pre-release") return "pre";
  return r.step ?? "minor";
}

export const STEP_WORDS: Record<StepKey, string> = {
  major: "Major",
  minor: "Minor",
  patch: "Patch",
  pre: "Pre-release",
};

/** The colour a step is drawn in. */
export function stepTone(step: StepKey): Tone {
  return STEP[step] ?? "slate";
}

/** Whether a step's diamond is filled (majors and minors) or hollow (patches and pre-releases). */
export const filled = (step: StepKey): boolean => step === "major" || step === "minor";

/** The version tags of the main family, newest first: stable only, or with the pre-releases. */
export function listed(tags: readonly ReleaseRow[], withPre: boolean): ReleaseRow[] {
  return tags
    .filter((t) => t.version && (withPre || t.channel !== "pre-release"))
    .sort((a, b) => b.time - a.time);
}

/** The stable tags made in the span `[from, to]`, oldest first. */
export function inSpan(tags: readonly ReleaseRow[], from: number, to: number): ReleaseRow[] {
  return tags
    .filter((t) => t.version && t.channel !== "pre-release" && t.time > from && t.time <= to)
    .sort((a, b) => a.time - b.time);
}

/** The middle value of a list, or null for none. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1
    ? (s[mid] ?? null)
    : Math.round(((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2);
}

export type KindSplit = { feature: number; fix: number; other: number };

/** A release's commits as features, fixes and the rest, for the small bar in the list. */
export function splitOf(kinds: readonly KindCount[]): KindSplit {
  let feature = 0;
  let fix = 0;
  let other = 0;
  for (const k of kinds) {
    if (k.kind === "features") feature += k.commits;
    else if (k.kind === "fixes") fix += k.commits;
    else other += k.commits;
  }
  return { feature, fix, other };
}

/** Days as words: "1 day", "21 days", "3 hours" under a day. */
export function waitWords(seconds: number): string {
  if (seconds < DAY) {
    const h = Math.max(1, Math.round(seconds / 3600));
    return `${h} ${h === 1 ? "hour" : "hours"}`;
  }
  const d = Math.round(seconds / DAY);
  return `${d.toLocaleString("en")} ${d === 1 ? "day" : "days"}`;
}

/** How long ago something was, as a reader says it: "today", "yesterday", "5 days ago", "3 months ago". */
export function ago(seconds: number, now: number): string {
  const days = Math.floor((now - seconds) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 45) return `${days} days ago`;
  if (days < 365) return `${Math.round(days / 30)} months ago`;
  const y = Math.round((days / 365) * 10) / 10;
  return `${y} ${y === 1 ? "year" : "years"} ago`;
}

export type BuildPoint = { day: number; total: number; parts: { kind: string; value: number }[] };

/** A release building up a day at a time: for each day from its base to its tag, the commits that had reached main by then, by Kind. */
export function buildUp(
  days: readonly { day: number; kinds: readonly KindCount[] }[],
  kinds: readonly string[],
  from: number,
  to: number,
): BuildPoint[] {
  const start = Math.floor(from / DAY) * DAY;
  const end = Math.floor(to / DAY) * DAY;
  const by = new Map(days.map((d) => [d.day, d.kinds]));
  const running = new Map<string, number>(kinds.map((k) => [k, 0]));
  const out: BuildPoint[] = [];
  const first = Math.min(start, days[0]?.day ?? start);
  for (let d = first; d <= Math.max(end, days.at(-1)?.day ?? end) && out.length < 4000; d += DAY) {
    for (const k of by.get(d) ?? []) running.set(k.kind, (running.get(k.kind) ?? 0) + k.commits);
    const parts = kinds.map((k) => ({ kind: k, value: running.get(k) ?? 0 }));
    out.push({ day: d, total: parts.reduce((s, p) => s + p.value, 0), parts });
  }
  return out;
}

export type Note = { text: string; pull: number | null };

/** The notes Markdown as groups of plain items: each `### Title` with its `- item` lines, links reduced to their words, the commit link dropped and the pull request kept as a number. */
export function notesOf(markdown: string): { title: string; items: Note[] }[] {
  const out: { title: string; items: Note[] }[] = [];
  for (const line of markdown.split("\n")) {
    if (line.startsWith("### ")) out.push({ title: line.slice(4).trim(), items: [] });
    else if (line.startsWith("- ") && out.length > 0) {
      let text = line.slice(2);
      const pr = /\[#(\d+)\]\([^)]*\)|#(\d+)/.exec(text);
      text = text
        .replace(/\s*\(\[[0-9a-f]{7,40}\]\([^)]*\)\)\s*$/, "")
        .replace(/\s*\([0-9a-f]{7,40}\)\s*$/, "")
        .replace(/\s*\((?:\[#\d+\]\([^)]*\)|#\d+)\)/g, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/\\([\\*_<[\]~])/g, "$1");
      out.at(-1)?.items.push({ text, pull: pr ? Number(pr[1] ?? pr[2]) : null });
    }
  }
  return out.filter((g) => g.items.length > 0 && !/^thank/i.test(g.title));
}
