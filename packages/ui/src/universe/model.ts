import { DAY_SECONDS, PRESENCE, WEEK_SECONDS, YEAR_SECONDS } from "@commitscape/data/universe";
import type { LensName } from "./lenses";

export type KeyRow = { label: string; short: string; colour: string };

export type KeyDef = { title: string; sub: string; rows: KeyRow[] };

const pale = (token: string) => `color-mix(in srgb, ${token} 42%, var(--surface))`;

const MIST = "var(--cat-mist)";

/** What each colour means in each lens. Violet and the Presence hues mean one thing in every lens; Active is pale so the exceptions carry the map. */
export function keyOf(lens: LensName, languages: readonly string[]): KeyDef {
  switch (lens) {
    case "holder":
      return {
        title: "Who holds each file",
        sub: "Its main owner by commits, and whether they are still here.",
        rows: [
          { label: "You", short: "You", colour: "var(--data)" },
          { label: "Active people", short: "Active", colour: pale("var(--presence-active)") },
          { label: "Quiet people", short: "Quiet", colour: "var(--presence-quiet)" },
          { label: "People who left", short: "Left", colour: "var(--presence-gone)" },
          { label: "No one", short: "No one", colour: "var(--presence-nobody)" },
        ],
      };
    case "role":
      return {
        title: "What each file is for",
        sub: "Read from its path and name, the way Code tells them apart.",
        rows: [
          { label: "Code", short: "Code", colour: pale("var(--cat-teal)") },
          { label: "Tests", short: "Tests", colour: "var(--cat-sky)" },
          { label: "Docs", short: "Docs", colour: "var(--cat-blue)" },
          { label: "CI, dependencies", short: "CI", colour: "var(--cat-slate)" },
          { label: "Generated", short: "Generated", colour: MIST },
        ],
      };
    case "stale":
      return {
        title: "When each file last changed",
        sub: "Time since the last commit that touched it.",
        rows: [
          { label: "In the last 90 days", short: "90 days", colour: "var(--heat-5)" },
          { label: "In the last year", short: "Year", colour: "var(--heat-3)" },
          { label: "1 to 2 years ago", short: "1–2 years", colour: "var(--heat-1)" },
          { label: "Over 2 years ago", short: "Older", colour: MIST },
        ],
      };
    case "language": {
      const tones = [
        pale("var(--cat-blue)"),
        "var(--cat-sky)",
        "var(--cat-teal)",
        "var(--cat-slate)",
      ];
      const named = languages.slice(0, LANGUAGE_ROWS);
      return {
        title: "What each file is written in",
        sub: "Its language, read from its name.",
        rows: [
          ...named.map((l, i) => ({ label: l, short: l, colour: tones[i] ?? MIST })),
          { label: named.length ? "The rest" : "Every language", short: "Rest", colour: MIST },
        ],
      };
    }
  }
}

const LANGUAGE_ROWS = 4;

const ROLE_ROW = [0, 3, 1, 2, 3, 4];

/** The key row a file falls in under a lens: its holder's Presence, its Role, how long since it changed, or its language. */
export function rowOf(
  lens: LensName,
  rank: number,
  files: { role: Float32Array; language: Float32Array },
  frame: { colour: Float32Array; touched: Float32Array } | null,
  week: number,
  languages: number,
): number {
  if (lens === "role") return ROLE_ROW[files.role[rank] as number] ?? 0;
  if (lens === "language") {
    const l = files.language[rank] as number;
    return l < Math.min(LANGUAGE_ROWS, languages) ? l : Math.min(LANGUAGE_ROWS, languages);
  }
  if (!frame) return lens === "stale" ? 3 : 4;
  if (lens === "stale") {
    const age = week - (frame.touched[rank] as number);
    return age < 13 ? 0 : age < 52 ? 1 : age < 104 ? 2 : 3;
  }
  const c = frame.colour[rank] as number;
  return c >= PRESENCE.yours && c <= PRESENCE.gone ? c : 4;
}

export type Life = { born: Float32Array; died: Float32Array };

/** Whether a file stands at a week since the first commit. */
export const standing = (life: Life, rank: number, week: number): boolean =>
  (life.born[rank] as number) <= week && (life.died[rank] as number) > week;

/** How many files stand at a week, in each key row, among ranks `from` to `to`. */
export function countRows(
  size: number,
  from: number,
  to: number,
  week: number,
  life: Life,
  row: (rank: number) => number,
): number[] {
  const out = Array.from({ length: size }, () => 0);
  for (let i = from; i < to; i++) {
    if (!standing(life, i, week)) continue;
    const k = row(i);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/** The first second of every calendar month from the one `origin` falls in to the one `newest` falls in. */
export function monthsOf(origin: number, newest: number): number[] {
  const d = new Date(origin * 1000);
  let y = d.getUTCFullYear();
  let m = d.getUTCMonth();
  const out: number[] = [];
  for (;;) {
    const t = Date.UTC(y, m, 1) / 1000;
    if (t > newest) break;
    out.push(t);
    m++;
    if (m === 12) {
      m = 0;
      y++;
    }
  }
  return out;
}

/** The month a time falls in, as an index into `monthsOf`. */
export function monthAt(starts: readonly number[], t: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if ((starts[mid] as number) <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export type MonthLife = { alive: number[]; arrived: number[]; deleted: number[] };

/** Files on the default branch at the end of each month, and how many arrived and were deleted in it, among ranks `from` to `to`. */
export function lifeByMonth(
  starts: readonly number[],
  origin: number,
  life: Life,
  from: number,
  to: number,
): MonthLife {
  const n = starts.length;
  const arrived = Array.from({ length: n }, () => 0);
  const deleted = Array.from({ length: n }, () => 0);
  for (let i = from; i < to; i++) {
    const born = origin + (life.born[i] as number) * WEEK_SECONDS;
    arrived[monthAt(starts, born)]++;
    const died = life.died[i] as number;
    if (died < 1e6) deleted[monthAt(starts, origin + died * WEEK_SECONDS)]++;
  }
  const alive: number[] = [];
  let run = 0;
  for (let k = 0; k < n; k++) {
    run += (arrived[k] as number) - (deleted[k] as number);
    alive.push(run);
  }
  return { alive, arrived, deleted };
}

/** The month that lost the most files, net, and how many; null when no month did. */
export function biggestDrop(m: MonthLife): { month: number; files: number } | null {
  let best: { month: number; files: number } | null = null;
  m.deleted.forEach((d, k) => {
    const net = d - (m.arrived[k] as number);
    if (net > 0 && (!best || net > best.files)) best = { month: k, files: net };
  });
  return best;
}

export type PresenceWord = "active" | "quiet" | "gone";

/** A person's Presence at a time from their last commit before it, as the map colours it: Active within 180 days, Quiet within a year, else Gone. */
export function presenceAt(seen: number | null, t: number): PresenceWord {
  if (seen === null) return "gone";
  const since = t - seen;
  return since <= 180 * DAY_SECONDS ? "active" : since <= YEAR_SECONDS ? "quiet" : "gone";
}

export type MomentKind =
  | "first"
  | "release"
  | "language"
  | "busiest"
  | "cleanup"
  | "left"
  | "joined"
  | "quiet";

/** What kind of Moment a picked one is, from the title `pickMoments` gives it. */
export function momentKind(title: string): MomentKind {
  if (title === "First commit") return "first";
  if (title === "Busiest day") return "busiest";
  if (title === "Biggest clean-up") return "cleanup";
  if (title === "Quiet stretch") return "quiet";
  if (title.endsWith(" takes over")) return "language";
  if (title.endsWith(" leaves") || title === "You leave") return "left";
  if (title.endsWith(" joins") || title === "You join") return "joined";
  return "release";
}
