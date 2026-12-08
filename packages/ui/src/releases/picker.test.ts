import { expect, test } from "vitest";
import type { ReleaseRow } from "@commitscape/data";
import { baseChoices, chosenRow, releaseAsk } from "./picker";

const row = (name: string, time: number, base: string | null, mainline = true): ReleaseRow => ({ name, time, commit: name, mainline, base, commits: 1, people: 1, first_time: 0, version: true, why_empty: null });

const v3 = row("v3.0.0", 40, "v2.0.0");
const hotfix = row("v2.1.0-hotfix", 35, null, false);
const first = row("v1.0.0", 10, null);
const rows: ReleaseRow[] = [v3, hotfix, row("v2.0.0", 30, "v1.0.0"), row("v1.1.0", 20, "v1.0.0"), first];

test("the tag on view is the one asked for, else the newest on the default branch", () => {
  expect(chosenRow(rows, "v1.1.0")?.name).toBe("v1.1.0");
  expect(chosenRow(rows, "v9")?.name).toBe("v3.0.0");
  expect(chosenRow([row("x", 1, null, false), row("y", 0, null)], undefined)?.name).toBe("y");
  expect(chosenRow([row("x", 1, null, false)], undefined)?.name).toBe("x");
  expect(chosenRow([], undefined)).toBeNull();
});

test("on the Site any earlier tag on the default branch can be the base", () => {
  expect(baseChoices(rows, v3, true)).toEqual([
    { value: "v2.0.0", label: "v2.0.0 (previous)" },
    { value: "v1.1.0", label: "v1.1.0" },
    { value: "v1.0.0", label: "v1.0.0" },
  ]);
  expect(releaseAsk(rows, v3, undefined, true)).toEqual({ kind: "ask", params: { base: "v2.0.0", tag: "v3.0.0" }, base: "v2.0.0" });
  expect(releaseAsk(rows, v3, "v1.1.0", true)).toEqual({ kind: "ask", params: { base: "v1.1.0", tag: "v3.0.0" }, base: "v1.1.0" });
  expect(releaseAsk(rows, v3, "v2.1.0-hotfix", true)).toEqual({ kind: "ask", params: { base: "v2.0.0", tag: "v3.0.0" }, base: "v2.0.0" });
  expect(releaseAsk(rows, hotfix, undefined, true)).toEqual({ kind: "off-mainline" });
  expect(baseChoices(rows, hotfix, true)).toEqual([]);
});

test("the first tag on the Site is asked without a base, from the start of history", () => {
  expect(baseChoices(rows, first, true)).toEqual([]);
  expect(releaseAsk(rows, first, undefined, true)).toEqual({ kind: "ask", params: { tag: "v1.0.0" }, base: null });
});

test("a Shared Report offers only each tag's default comparison", () => {
  expect(baseChoices(rows, v3, false)).toEqual([{ value: "v2.0.0", label: "v2.0.0 (previous)" }]);
  expect(releaseAsk(rows, v3, "v1.0.0", false)).toEqual({ kind: "ask", params: { base: "v2.0.0", tag: "v3.0.0" }, base: "v2.0.0" });
  expect(releaseAsk(rows, first, undefined, false)).toEqual({ kind: "not-held" });
  expect(releaseAsk(rows, hotfix, undefined, false)).toEqual({ kind: "off-mainline" });
});
