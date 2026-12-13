import { describe, expect, it } from "vite-plus/test";
import type { ReleaseRow } from "@commitscape/data";
import { buildUp, DAY, inSpan, listed, median, splitOf, stepOf, waitWords } from "./model";

const tag = (name: string, time: number, extra: Partial<ReleaseRow> = {}): ReleaseRow => ({
  name,
  time,
  commit: "",
  version: true,
  mainline: true,
  base: null,
  commits: 1,
  people: 1,
  first_time: 0,
  why_empty: null,
  family: "",
  major: 1,
  minor: 0,
  patch: 0,
  pre: null,
  line: "1.0",
  channel: "stable",
  step: "patch",
  range: "mainline",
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
  ...extra,
});

describe("releases", () => {
  it("reads a tag's step, a pre-release apart and a first release as a minor", () => {
    expect(stepOf(tag("v1.0.1", 1))).toBe("patch");
    expect(stepOf(tag("v1.1.0-rc.1", 1, { channel: "pre-release" }))).toBe("pre");
    expect(stepOf(tag("v1.0.0", 1, { step: null }))).toBe("minor");
  });

  it("lists stable tags newest first and keeps a span's stable tags oldest first", () => {
    const tags = [tag("a", 10), tag("b", 30), tag("rc", 20, { channel: "pre-release" })];
    expect(listed(tags, false).map((t) => t.name)).toEqual(["b", "a"]);
    expect(listed(tags, true).map((t) => t.name)).toEqual(["b", "rc", "a"]);
    expect(inSpan(tags, 5, 30).map((t) => t.name)).toEqual(["a", "b"]);
  });

  it("splits Kinds, takes the middle and says waits in words", () => {
    expect(
      splitOf([
        { kind: "features", commits: 2 },
        { kind: "fixes", commits: 3 },
        { kind: "docs", commits: 1 },
        { kind: "tests", commits: 1 },
      ]),
    ).toEqual({ feature: 2, fix: 3, other: 2 });
    expect(median([5, 1, 3])).toBe(3);
    expect(median([])).toBeNull();
    expect(waitWords(1800)).toBe("1 hour");
    expect(waitWords(3 * DAY)).toBe("3 days");
  });

  it("builds a release up a day at a time from its base to its tag", () => {
    const points = buildUp(
      [
        { day: 2 * DAY, kinds: [{ kind: "fixes", commits: 2 }] },
        { day: 4 * DAY, kinds: [{ kind: "features", commits: 1 }] },
      ],
      ["features", "fixes"],
      DAY + 100,
      4 * DAY + 50,
    );
    expect(points.map((p) => p.total)).toEqual([0, 2, 2, 3]);
    expect(points.at(-1)?.parts).toEqual([
      { kind: "features", value: 1 },
      { kind: "fixes", value: 2 },
    ]);
  });
});
