import { expect, test } from "vitest";
import type { ReleaseRow, Releases } from "@commitscape/data";
import { baseChoices, chosenRow, releaseAsk, unreleasedRow } from "./picker";

const row = (name: string, time: number, base: string | null, mainline = true, ranged = true): ReleaseRow => ({
  name,
  time,
  commit: name,
  mainline,
  base,
  commits: 1,
  people: 1,
  first_time: 0,
  version: true,
  why_empty: ranged ? null : `${name} points at a commit the history does not hold`,
  family: "",
  major: null,
  minor: null,
  patch: null,
  pre: null,
  line: null,
  channel: "stable",
  step: null,
  range: ranged ? (mainline ? "mainline" : "ancestry") : null,
  merges: 0,
  files: 0,
  lines_added: null,
  lines_removed: null,
  lines_note: null,
  kinds: [],
  scopes: [],
  days_since_base: null,
  wait_median_days: null,
  wait_p90_days: null,
  breaking: 0,
  reverts: 0,
  areas: [],
});

const v3 = row("v3.0.0", 40, "v2.0.0");
const hotfix = row("v2.0.1", 35, "v2.0.0", false);
const lost = row("v2.0.2", 36, null, false, false);
const first = row("v1.0.0", 10, null);
const rows: ReleaseRow[] = [v3, lost, hotfix, row("v2.0.0", 30, "v1.0.0"), row("v1.1.0", 20, "v1.0.0"), first];

test("the tag on view is the one asked for, else the newest with a Release range", () => {
  expect(chosenRow(rows, "v1.1.0")?.name).toBe("v1.1.0");
  expect(chosenRow(rows, "v9")?.name).toBe("v3.0.0");
  expect(chosenRow([lost, first], undefined)?.name).toBe("v1.0.0");
  expect(chosenRow([lost], undefined)?.name).toBe("v2.0.2");
  expect(chosenRow([], undefined)).toBeNull();
});

test("on the Site any earlier tag can be the base, on the default branch or off it", () => {
  expect(baseChoices(rows, v3, true).map((c) => c.value)).toEqual(["v2.0.1", "v2.0.0", "v1.1.0", "v1.0.0"]);
  expect(releaseAsk(rows, v3, undefined, true)).toEqual({ kind: "ask", params: { base: "v2.0.0", tag: "v3.0.0" }, base: "v2.0.0" });
  expect(releaseAsk(rows, v3, "v2.0.1", true)).toEqual({ kind: "ask", params: { base: "v2.0.1", tag: "v3.0.0" }, base: "v2.0.1" });
  expect(releaseAsk(rows, hotfix, undefined, true)).toEqual({ kind: "ask", params: { base: "v2.0.0", tag: "v2.0.1" }, base: "v2.0.0" });
  expect(releaseAsk(rows, lost, undefined, true)).toEqual({ kind: "none", why: "v2.0.2 points at a commit the history does not hold" });
  expect(baseChoices(rows, lost, true)).toEqual([]);
});

test("the first tag on the Site is asked without a base, from the start of history", () => {
  expect(baseChoices(rows, first, true)).toEqual([]);
  expect(releaseAsk(rows, first, undefined, true)).toEqual({ kind: "ask", params: { tag: "v1.0.0" }, base: null });
});

test("a Shared Report offers only each tag's default comparison", () => {
  expect(baseChoices(rows, v3, false)).toEqual([{ value: "v2.0.0", label: "v2.0.0 (previous)" }]);
  expect(releaseAsk(rows, v3, "v1.0.0", false)).toEqual({ kind: "ask", params: { base: "v2.0.0", tag: "v3.0.0" }, base: "v2.0.0" });
  expect(releaseAsk(rows, first, undefined, false)).toEqual({ kind: "not-held" });
  expect(releaseAsk(rows, hotfix, undefined, false)).toEqual({ kind: "ask", params: { base: "v2.0.0", tag: "v2.0.1" }, base: "v2.0.0" });
  expect(releaseAsk(rows, { ...hotfix, detail: false }, undefined, false)).toEqual({ kind: "not-held" });
  expect(releaseAsk(rows, { ...v3, detail: true }, undefined, false)).toEqual({ kind: "ask", params: { base: "v2.0.0", tag: "v3.0.0" }, base: "v2.0.0" });
});

test("the Unreleased work is a row asked for as HEAD against its base", () => {
  const data: Releases = { tags: rows, main_family: "", families: [], lists: {}, summary: { family: "", years: [], events: 0, in_year: 0, typical_gap_days: null, typical_gap_days_all: null, since_last_days: null, patches: 0, quick_patches: 0, event_hours: 24, quick_days: 7 }, unreleased: { base: "v3.0.0", base_time: 40, commits: 4, people: 2, first_time: 1, oldest: 41, days_waiting: 3, days_since_base: 5 } };
  const head = unreleasedRow(data, 50);
  expect(head && releaseAsk(rows, head, undefined, false)).toEqual({ kind: "ask", params: { base: "v3.0.0", tag: "HEAD" }, base: "v3.0.0" });
  expect(unreleasedRow({ ...data, unreleased: null }, 50)).toBeNull();
});
