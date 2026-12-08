import { expect, test } from "vitest";
import type { ReleaseRow } from "@commitscape/data";
import { charted, daysText, heldAsk, kindsIn, linesOf, measureOf, noteItems, revertingItems, yearPoints } from "./model";

const row = (name: string, extra: Partial<ReleaseRow> = {}): ReleaseRow =>
  ({ name, time: 0, commit: name, version: true, mainline: true, base: null, commits: 1, people: 1, first_time: 0, why_empty: null, family: "", major: 1, minor: 0, patch: 0, pre: null, line: "1.0", channel: "stable", step: null, range: "mainline", merges: 0, files: 0, lines_added: null, lines_removed: null, lines_note: null, kinds: [], scopes: [], days_since_base: null, wait_median_days: null, wait_p90_days: null, breaking: 0, reverts: 0, areas: [], ...extra }) as ReleaseRow;

test("charts the newest tags with a range, oldest first, without the Unreleased row", () => {
  const rows = [row("HEAD"), row("v3"), row("v2", { range: null }), row("v1"), row("v0")];
  expect(charted(rows, 2).map((r) => r.name)).toEqual(["v1", "v3"]);
});

test("fills the years between the first and last release with zeros", () => {
  const years = [
    { year: 2020, stable: 2, pre_release: 1, stable_tags: 3, pre_release_tags: 1 },
    { year: 2022, stable: 1, pre_release: 0, stable_tags: 1, pre_release_tags: 0 },
  ];
  const points = yearPoints({ family: "", years, events: 3, in_year: 1, typical_gap_days: null, typical_gap_days_all: null, since_last_days: null, patches: 0, quick_patches: 0, event_hours: 24, quick_days: 7 });
  expect(points.map((p) => [p.label, p.stable, p.pre_release])).toEqual([
    ["2020", 2, 1],
    ["2021", 0, 0],
    ["2022", 1, 0],
  ]);
  expect(yearPoints(null)).toEqual([]);
});

test("lists the kinds in their own order and the lines highest first", () => {
  const rows = [row("a", { kinds: [{ kind: "fixes", commits: 2 }, { kind: "other", commits: 0 }] }), row("b", { kinds: [{ kind: "features", commits: 1 }] })];
  expect(kindsIn(rows)).toEqual(["features", "fixes"]);
  expect(linesOf([row("a", { line: "1.2", major: 1, minor: 2 }), row("b", { line: "2.0", major: 2, minor: 0 }), row("c", { line: "1.10", major: 1, minor: 10 }), row("d", { line: "1.2", major: 1, minor: 2 })])).toEqual(["2.0", "1.10", "1.2"]);
});

test("reads breaking changes, reverted commits and reverts of earlier commits from the notes", () => {
  const notes = "### Breaking changes\n\n- a parser (abc1234)\n\n### Other changes\n\n- Revert \"fix: old\" (def5678), reverting 1234567\n- bump (aaaaaaa)\n\n### Reverted in this release\n\n- a cache (bbbbbbb), reverted in ccccccc\n";
  expect(noteItems(notes, "Breaking changes")).toEqual(["a parser (abc1234)"]);
  expect(noteItems(notes, "Reverted in this release")).toEqual(["a cache (bbbbbbb), reverted in ccccccc"]);
  expect(revertingItems(notes)).toEqual(['Revert "fix: old" (def5678), reverting 1234567']);
});

test("asks by pull request number or by sha", () => {
  expect(heldAsk("#42")).toEqual({ pull: 42 });
  expect(heldAsk("42")).toEqual({ pull: 42 });
  expect(heldAsk("PR 7")).toEqual({ pull: 7 });
  expect(heldAsk(" ABCDEF1 ")).toEqual({ sha: "abcdef1" });
  expect(heldAsk("1234567")).toEqual({ sha: "1234567" });
  expect(heldAsk("abc")).toBeNull();
  expect(heldAsk(undefined)).toBeNull();
});

test("names the measure and the days", () => {
  expect(measureOf("lines")).toBe("lines");
  expect(measureOf("nonsense")).toBe("commits");
  expect(daysText(2.25)).toBe("2.3 days");
  expect(daysText(1)).toBe("1 day");
  expect(daysText(120.4)).toBe("120 days");
  expect(daysText(null)).toBe("—");
});
