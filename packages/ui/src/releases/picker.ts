import type { Params, RangeBy, ReleaseRow, Releases } from "@commitscape/data";

export type BaseChoice = { value: string; label: string };

export type ReleaseAsk = { kind: "ask"; params: Params; base: string | null } | { kind: "none"; why: string } | { kind: "not-held" };

export const UNRELEASED = "HEAD";

/** Whether a tag has a Release range; a row of a Report written before ranges were followed off the default branch has one when it is on it. */
export function hasRange(r: ReleaseRow): boolean {
  const range: RangeBy | null | undefined = r.range;
  return range === undefined ? r.mainline : range !== null;
}

/** The Unreleased work on HEAD as a row of the tag list, so it can be chosen and asked for like a tag; null when the Report has no head or no base for it. */
export function unreleasedRow(data: Releases, time: number): ReleaseRow | null {
  const u = data.unreleased;
  if (!u) return null;
  return { name: UNRELEASED, time, commit: "", version: false, mainline: true, base: u.base, commits: u.commits, people: u.people, first_time: u.first_time, why_empty: null, family: data.main_family, major: null, minor: null, patch: null, pre: null, line: null, channel: null, step: null, range: "mainline", merges: 0, files: 0, lines_added: null, lines_removed: null, lines_note: null, kinds: [], scopes: [], days_since_base: u.days_since_base, wait_median_days: null, wait_p90_days: null, breaking: 0, reverts: 0, areas: [] };
}

/** The tag on view: the one named in the address when it is listed, else the newest tag with a Release range, else the newest; null with no tags. */
export function chosenRow(rows: readonly ReleaseRow[], tag: string | undefined): ReleaseRow | null {
  return rows.find((r) => r.name === tag) ?? rows.find((r) => r.name !== UNRELEASED && hasRange(r)) ?? rows[0] ?? null;
}

/** The tags a release can be compared with: any earlier tag when the source answers any pair (one the release does not reach is answered as diverged), else only the tag's default base. */
export function baseChoices(rows: readonly ReleaseRow[], row: ReleaseRow, anyPair: boolean): BaseChoice[] {
  if (!hasRange(row)) return [];
  const label = (name: string) => (name === row.base ? `${name} (previous)` : name);
  if (!anyPair) return row.base ? [{ value: row.base, label: label(row.base) }] : [];
  return rows.filter((r) => r.name !== UNRELEASED && (r.name === row.base || (hasRange(r) && r.name !== row.name && r.time < row.time))).map((r) => ({ value: r.name, label: label(r.name) }));
}

/** What to ask for the release on view: its params with the base chosen (when the source can answer it) or its default one; or why there is nothing to ask. A Shared Report holds only each tag's default pair, so there a base in the address is passed over. */
export function releaseAsk(rows: readonly ReleaseRow[], row: ReleaseRow, base: string | undefined, anyPair: boolean): ReleaseAsk {
  if (!hasRange(row)) return { kind: "none", why: row.why_empty ?? `${row.name} has no Release range` };
  const chosen = base !== undefined && baseChoices(rows, row, anyPair).some((c) => c.value === base) ? base : row.base;
  if (anyPair) return { kind: "ask", params: chosen ? { base: chosen, tag: row.name } : { tag: row.name }, base: chosen };
  if (!row.base || row.detail === false) return { kind: "not-held" };
  return { kind: "ask", params: { base: row.base, tag: row.name }, base: row.base };
}
