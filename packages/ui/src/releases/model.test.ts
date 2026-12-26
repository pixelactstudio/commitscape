import { describe, expect, test } from "vite-plus/test";
import type { HostedReleaseRow, WaitingDays } from "@commitscape/data";
import { tideSegments } from "../drawings/tideLayout";
import {
  buildUp,
  changedFolders,
  headline,
  linesOf,
  majorsOf,
  majorsTitle,
  notesOf,
  overlapNote,
  tideOf,
  titleOf,
  versionOf,
  wordsOf,
  yearTitle,
} from "./model";

const DAY = 86_400;

const tag = (
  name: string,
  day: number,
  more: Partial<HostedReleaseRow> = {},
): HostedReleaseRow => ({
  name,
  time: day * DAY,
  commit: "",
  version: true,
  mainline: true,
  base: null,
  commits: 4,
  people: 1,
  first_time: 0,
  why_empty: null,
  family: "",
  major: 1,
  minor: 0,
  patch: 0,
  pre: null,
  line: null,
  channel: "stable",
  step: null,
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
  ...more,
});

test("the year's title counts releases as Vitals and Compare do, and calls tags tags", () => {
  expect(yearTitle(3, 3)).toBe("Three releases in 12 months");
  expect(yearTitle(5, 1)).toBe("One release in 12 months, in five tags");
  expect(yearTitle(0, 0)).toBe("No release in 12 months");
  expect(yearTitle(12, null)).toBe("Twelve tags in 12 months");
  expect(yearTitle(1, null)).toBe("One tag in 12 months");
});

test("versionOf drops the family before the version", () => {
  expect(versionOf("ignore-0.4.33")).toBe("0.4.33");
  expect(versionOf("v19.1.0")).toBe("v19.1.0");
  expect(versionOf("status")).toBe("status");
});

test("wordsOf takes a release's own name, else what it holds", () => {
  expect(wordsOf(tag("v1.2.0", 1, { github: { name: "Typed links" } as never }))).toBe(
    "Typed links",
  );
  expect(
    wordsOf(
      tag("v1.2.0", 1, {
        github: { name: "v1.2.0" } as never,
        kinds: [
          { kind: "features", commits: 1 },
          { kind: "fixes", commits: 3 },
        ],
      }),
    ),
  ).toBe("1 feature, 3 fixes");
});

test("linesOf keeps the releases of a package, whose tags are not a version alone", () => {
  const tags = [tag("tools-0.1.0", 1, { version: false, family: "tools", major: 0 })];
  expect(linesOf(tags, { pre: false }).map((l) => l.version)).toEqual(["0.1.0"]);
});

test("linesOf leaves pre-releases out unless asked and keeps one major", () => {
  const tags = [
    tag("v1.0.0", 1),
    tag("v2.0.0-rc.1", 2, { version: false, channel: "pre-release", major: 2 }),
    tag("v2.0.0", 3, { major: 2 }),
    tag("docs", 4, { version: false, channel: null }),
  ];
  expect(linesOf(tags, { pre: false }).map((l) => l.tag)).toEqual(["v2.0.0", "v1.0.0"]);
  expect(linesOf(tags, { pre: true, major: 2 }).map((l) => l.tag)).toEqual([
    "v2.0.0",
    "v2.0.0-rc.1",
  ]);
});

test("headline", () => {
  const [latest] = linesOf([tag("v3.4.0", 9)], { pre: false });
  expect(headline(latest, 12, 10 * DAY)).toBe("v3.4.0 came out yesterday, 12 commits wait");
  expect(headline(latest, 1, 9 * DAY)).toBe("v3.4.0 came out today, 1 commit waits");
  expect(headline(undefined, 0, 0)).toBe("No releases yet");
});

test("a release's day is told on the Report's clock", () => {
  const [late] = linesOf([tag("v1.0.0", 9, { time: 10 * DAY - 3600 })], { pre: false });
  expect(headline(late, 0, 10 * DAY + 60, 120)).toBe("v1.0.0 came out today, nothing waits");
  expect(headline(late, 0, 10 * DAY + 60)).toBe("v1.0.0 came out yesterday, nothing waits");
});

describe("tideOf", () => {
  const waiting = (counts: number[], releases: WaitingDays["releases"]): WaitingDays => ({
    window: "1y",
    released: true,
    first_day: 100,
    counts,
    most: 0,
    now: counts.at(-1) ?? 0,
    oldest: null,
    releases,
  });

  test("a release takes what gathered, and what came after it waits on", () => {
    const input = tideOf(
      waiting([2, 5, 1, 3], [{ tag: "v1", time: 0, day: 102, commits: 6, days_since: null }]),
    );
    const segments = tideSegments(input.days, input.releases);
    expect(segments.map((s) => [s.name, s.commits])).toEqual([
      ["v1", 6],
      [null, 3],
    ]);
  });

  test("starts on the first day", () => {
    expect(tideOf(waiting([1], [])).start).toBe("1970-04-11");
  });
});

test("majorsOf and the note of a major that outlived the next", () => {
  const majors = majorsOf([
    tag("v1.0.0", 0),
    tag("v1.0.1", 200, { patch: 1 }),
    tag("v2.0.0", 100, { major: 2 }),
  ]);
  expect(majors.map((m) => [m.major, m.releases.length])).toEqual([
    [2, 1],
    [1, 2],
  ]);
  expect(majorsTitle(majors)).toBe("3 tags, two major versions");
  expect(overlapNote(majors)).toContain("v1 still had releases 3 months after v2 began.");
});

test("titleOf drops the kind and the number", () => {
  expect(titleOf("perf(router): cache the route manifest (#12)")).toBe("Cache the route manifest");
});

test("releases of one day are listed from the highest version down", () => {
  const same = [
    tag("v19.1.10", 5, { major: 19, minor: 1, patch: 10 }),
    tag("v19.3.1", 5, { major: 19, minor: 3, patch: 1 }),
    tag("v19.3.0", 2, { major: 19, minor: 3, patch: 0 }),
  ];
  expect(linesOf(same, { pre: false }).map((l) => l.tag)).toEqual([
    "v19.3.1",
    "v19.1.10",
    "v19.3.0",
  ]);
});

test("buildUp fills every day from the base to the tag", () => {
  const rows = buildUp(
    [{ day: 12 * DAY, kinds: [{ kind: "fixes", commits: 2 }] }],
    10 * DAY,
    13 * DAY,
  );
  expect(rows[1]).toEqual([0, 2, 0]);
});

test("changedFolders names each Area with its own count, never a sum", () => {
  const area = (folder: string, commits: number) => ({
    folder,
    commits,
    files: 1,
    lines_added: null,
    lines_removed: null,
  });
  expect(changedFolders([area("a/c/", 3), area("a/b/", 2), area("", 1)])).toEqual([
    { name: "a/c", commits: 3 },
    { name: "a/b", commits: 2 },
    { name: "the root", commits: 1 },
  ]);
});

test("notesOf keeps the pull request and drops links and authors", () => {
  const notes = [
    "### Features",
    "- Split route manifests ([#12](https://x/pull/12)) by @ana ([abc1234](https://x/c/abc1234))",
    "- Add shell completion (#251 by @bo) (#251) by @bo",
    "### Thanks",
    "- ana",
  ].join("\n");
  expect(notesOf(notes)).toEqual([
    {
      title: "Features",
      items: [
        { text: "Split route manifests", pull: 12 },
        { text: "Add shell completion", pull: 251 },
      ],
    },
  ]);
});
