import { DAY_SECONDS } from "@commitscape/data/universe";
import { grouped } from "../format";
import type { Laid, Scene } from "./engine";
import { YOUNG_AGES } from "./rows";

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

const count = (n: number, one: string, more = `${one}s`): string =>
  `${grouped(n)} ${n === 1 ? one : more}`;

/** A day as "2 April 2019", on the Report's clock. */
export function fullDate(seconds: number, offset = 0): string {
  const d = new Date((seconds + offset * 60) * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A month as "Mar 2021", on the Report's clock. */
export function shortMonth(seconds: number, offset = 0): string {
  const d = new Date((seconds + offset * 60) * 1000);
  return `${MONTHS[d.getUTCMonth()]!.slice(0, 3)} ${d.getUTCFullYear()}`;
}

/** How long before a moment something was: "today", "12 days ago", "3 months ago", "2 years ago". */
export function agoWords(then: number, now: number): string {
  const days = Math.max(0, Math.floor((now - then) / DAY_SECONDS));
  if (days < 1) return "today";
  if (days < 2) return "a day ago";
  if (days < 45) return `${days} days ago`;
  if (days < 730) return `${Math.round(days / 30.44)} months ago`;
  return `${Math.round(days / 365.25)} years ago`;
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

/** What a land holds: "11,768 files in 24 folders". */
export function holdsWords({ level }: Laid): string {
  const own = level.islands.filter((q) => !q.aside);
  const folders = own.filter((q) => q.kind === "folder").length;
  const files = own.reduce((n, q) => n + q.files, 0);
  return folders ? `${count(files, "file")} in ${count(folders, "folder")}` : count(files, "file");
}

function changedMost({ level }: Laid, scene: Scene, span: string): string {
  if (scene.total === 0) return `Nothing changed ${span}`;
  const ranked = level.islands
    .map((q, i) => ({ q, commits: scene.islands[i]?.commits ?? 0 }))
    .filter(({ q, commits }) => q.kind === "folder" && !q.aside && commits > 0)
    .sort((a, b) => b.commits - a.commits);
  const [a, b] = ranked;
  if (!a || (ranked.length === 1 && level.islands.length === 1))
    return `${count(scene.total, "commit")} changed these files ${span}`;
  if (b && b.commits * 2 > a.commits) return `${a.q.name} and ${b.q.name} change the most`;
  const share = Math.round((a.commits * 100) / scene.total);
  return `${a.q.name} changes the most: ${share}% of the commits touch it`;
}

/** The finding over the land, worked out from what it shows, with a plain fallback. */
export function findingOf(laid: Laid, scene: Scene, you: number, span: string): string {
  if (scene.by === "changes") return changedMost(laid, scene, span);
  const total = scene.rows.reduce((t, r) => t + r.count, 0);
  if (total === 0) return "No files stand here";
  const share = (n: number) => Math.round((n * 100) / total);
  if (scene.by === "owner") {
    const gone = scene.rows.find((r) => r.label === "Owner has gone")?.count ?? 0;
    if (gone * 5 >= total) return `The main owner of ${share(gone)}% of the files has gone`;
    const [top] = scene.rows
      .filter((r) => r.person !== undefined && r.count > 0)
      .sort((a, b) => b.count - a.count);
    if (!top) return "Nobody is the main owner here";
    return top.person === you
      ? `You are the main owner of ${share(top.count)}% of the files`
      : `${top.label} is the main owner of ${share(top.count)}% of the files`;
  }
  if (scene.by === "age") {
    const young = scene.rows[0]?.label === YOUNG_AGES[0]?.[0];
    const old = scene.rows.filter((r) => r.index >= 2).reduce((t, r) => t + r.count, 0);
    const since = young ? "month" : "year";
    return share(old) >= 50
      ? `${share(old)}% has not changed for over a ${since}`
      : `${100 - share(old)}% changed in the last ${since}`;
  }
  const [top] = [...scene.rows].sort((p, q) => q.count - p.count);
  if (!top || top.label === "Others") return "Many languages, none of them most";
  return `${share(top.count)}% of the files are ${top.label}`;
}

/** The last part of a path, and what comes before it. */
export function splitPath(path: string): [folder: string, name: string] {
  const i = path.lastIndexOf("/");
  return i < 0 ? ["", path] : [path.slice(0, i + 1), path.slice(i + 1)];
}

/** Where one step back after the other leads from a view of the Terrain: out of the chosen file, then folder by folder up. */
export function waysBack(
  trail: readonly { path: string }[],
  folder: string,
  path: string | null,
): { path?: null; folder: string | null }[] {
  const here = trail.findIndex((s) => s.path === folder);
  const up = trail
    .slice(0, here < 0 ? -1 : here)
    .reverse()
    .map((s) => ({ folder: s.path || null }));
  return path ? [{ path: null, folder: folder || null }, ...up] : up;
}
