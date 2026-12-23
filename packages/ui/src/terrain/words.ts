import { DAY_SECONDS } from "@commitscape/data/universe";
import { grouped } from "../format";
import type { Colouring, Key } from "./paint";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** A day as "2 April 2019". */
export function fullDate(seconds: number): string {
  const d = new Date(seconds * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A month as "Mar 2021". */
export function shortMonth(seconds: number): string {
  const d = new Date(seconds * 1000);
  return `${MONTHS[d.getUTCMonth()]!.slice(0, 3)} ${d.getUTCFullYear()}`;
}

/** The time a Window spans, as it follows a count: "in 12 months", "in all of its history". */
export function spanWords(from: number, to: number, origin: number): string {
  if (from < origin) return "in all of its history";
  const days = Math.round((to - from) / DAY_SECONDS);
  if (days === 30) return "in 30 days";
  if (days === 90) return "in 90 days";
  if (days >= 364 && days <= 366) return "in 12 months";
  if (days < 60) return `in ${days} days`;
  if (days < 730) return `in ${Math.round(days / 30.44)} months`;
  return `in ${Math.round(days / 365.25)} years`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The finding over the land, worked out from what it shows, with a plain fallback. */
export function findingOf(
  by: Colouring,
  key: Key | null,
  busiest: readonly string[],
  span: string,
): string {
  if (by === "changes") {
    const [a, b] = busiest;
    if (a && b) return `${capital(a)} and ${b} change the most`;
    if (a) return `${capital(a)} changes the most`;
    return `Nothing changed ${span}`;
  }
  const rows = key?.rows ?? [];
  if (by === "owner") {
    const gone = rows.find((r) => r.label === "Gone")?.count ?? 0;
    if (gone > 0)
      return `${grouped(gone)} ${gone === 1 ? "file belongs" : "files belong"} to somebody who has gone`;
    const quiet = rows.find((r) => r.label === "Quiet")?.count ?? 0;
    if (quiet > 0)
      return `${grouped(quiet)} ${quiet === 1 ? "file belongs" : "files belong"} to somebody gone quiet`;
    return "Every file belongs to somebody who is here";
  }
  const total = rows.reduce((t, r) => t + r.count, 0);
  if (total === 0) return "No files stand here";
  if (by === "age") {
    const old = rows.filter((r) => r.index >= 2).reduce((t, r) => t + r.count, 0);
    const p = Math.round((old * 100) / total);
    return p >= 50
      ? `${p}% has not changed for over a year`
      : `${100 - p}% changed in the last year`;
  }
  const top = [...rows].sort((p, q) => q.count - p.count)[0];
  if (!top || top.label === "Others") return "Many languages, none of them most";
  return `${Math.round((top.count * 100) / total)}% of the files are ${top.label}`;
}

/** The line under the finding: what a column is and what its colour says. */
export function legendOf(by: Colouring, per: number, phone: boolean): string {
  if (phone) return "An island is a folder. Touch one to open it.";
  const column = per > 1 ? `A column is ${grouped(per)} files` : "A column is a file";
  switch (by) {
    case "changes":
      return `${column}: taller has more lines, a stronger colour has more commits.`;
    case "owner":
      return `${column}. Hollow: its main owner is Gone. Open top: Quiet.`;
    case "age":
      return `${column}: taller has more lines, its colour says when it last changed.`;
    case "language":
      return `${column}: taller has more lines, its colour is its language.`;
  }
}

/** The last part of a path, and what comes before it. */
export function splitPath(path: string): [folder: string, name: string] {
  const i = path.lastIndexOf("/");
  return i < 0 ? ["", path] : [path.slice(0, i + 1), path.slice(i + 1)];
}
