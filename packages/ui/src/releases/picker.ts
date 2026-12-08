import type { Params, ReleaseRow } from "@commitscape/data";

export type BaseChoice = { value: string; label: string };

export type ReleaseAsk =
  | { kind: "ask"; params: Params; base: string | null }
  | { kind: "off-mainline" }
  | { kind: "not-held" };

/** The tag on view: the one named in the address when it is listed, else the newest on the default branch, else the newest; null with no tags. */
export function chosenRow(rows: readonly ReleaseRow[], tag: string | undefined): ReleaseRow | null {
  return rows.find((r) => r.name === tag) ?? rows.find((r) => r.mainline) ?? rows[0] ?? null;
}

/** The tags a release can be compared with: any earlier tag on the default branch when the source answers any pair, else only the tag's default base. */
export function baseChoices(rows: readonly ReleaseRow[], row: ReleaseRow, anyPair: boolean): BaseChoice[] {
  if (!row.mainline) return [];
  const label = (name: string) => (name === row.base ? `${name} (previous)` : name);
  if (!anyPair) return row.base ? [{ value: row.base, label: label(row.base) }] : [];
  return rows.filter((r) => r.name === row.base || (r.mainline && r.name !== row.name && r.time < row.time)).map((r) => ({ value: r.name, label: label(r.name) }));
}

/** What to ask for the release on view: its params with the base chosen (when the source can answer it) or its default one; or why there is nothing to ask. A Shared Report holds only each tag's default pair, so there a base in the address is passed over. */
export function releaseAsk(rows: readonly ReleaseRow[], row: ReleaseRow, base: string | undefined, anyPair: boolean): ReleaseAsk {
  if (!row.mainline) return { kind: "off-mainline" };
  const chosen = base !== undefined && baseChoices(rows, row, anyPair).some((c) => c.value === base) ? base : row.base;
  if (anyPair) return { kind: "ask", params: chosen ? { base: chosen, tag: row.name } : { tag: row.name }, base: chosen };
  if (!row.base) return { kind: "not-held" };
  return { kind: "ask", params: { base: row.base, tag: row.name }, base: row.base };
}
