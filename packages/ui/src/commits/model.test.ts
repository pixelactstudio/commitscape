import { expect, test } from "vite-plus/test";
import type { CommitFacts, CommitRow } from "@commitscape/data";
import {
  changedFiles,
  commitQueryOf,
  dayGroups,
  dayRelease,
  dayTitle,
  filteredOf,
  journeyOf,
  kindLine,
  listSub,
  listTitle,
  messageOf,
  titleOf,
  whyNoLines,
  worthKnowing,
} from "./model";

const DAY = 86_400;
const today = Date.UTC(2026, 11, 10) / 1000 / DAY;

const row = (over: Partial<CommitRow>): CommitRow => ({
  sha: "a",
  at: today * DAY,
  landed: today * DAY + 36_000,
  offset: 0,
  personId: 1,
  subject: "x",
  kind: 0,
  merge: false,
  mainline: true,
  files: 1,
  added: 1,
  removed: 0,
  ...over,
});

test("the list is the whole history of the Mainline without Merge Commits, narrowed by the address", () => {
  expect(commitQueryOf({ screen: "commits", window: "30d" })).toMatchObject({
    mainline: 1,
    merges: 0,
    from: undefined,
  });
  expect(commitQueryOf({ screen: "commits", q: " fix ", branches: "all", from: 10 })).toMatchObject(
    { q: "fix", merges: undefined, mainline: undefined, from: 10 * DAY },
  );
  expect(filteredOf({ screen: "commits", window: "1y" })).toBe(false);
  expect(filteredOf({ screen: "commits", who: 3 })).toBe(true);
});

test("the headline says what Bots made of the commits", () => {
  expect(listTitle(2184, 1, 534)).toBe("1,650 commits by 1 person, 534 by bots");
  expect(listTitle(2184, 20)).toBe("2,184 commits by 20 people");
});

test("commits are grouped by the day they landed and headed as people read days", () => {
  const groups = dayGroups([
    row({}),
    row({ sha: "c", landed: (today - 1) * DAY + 7200 }),
    row({ sha: "b" }),
  ]);
  expect(groups.map((g) => [g.day, g.rows.length])).toEqual([
    [today, 2],
    [today - 1, 1],
  ]);
  expect(dayTitle(today, today)).toBe("Today");
  expect(dayTitle(today - 1, today)).toBe("Yesterday");
  expect(dayTitle(today - 2, today)).toBe("Tuesday 8 December");
  expect(dayTitle(today - 365, today)).toBe("Wednesday 10 December 2025");
  expect(
    dayGroups([row({ landed: today * DAY - 3600, offset: 0 })], 330).map((g) => g.day),
  ).toEqual([today]);
});

test("a day says which release holds it", () => {
  const tags = [{ name: "v1.0.0", time: 100 }];
  expect(dayRelease([{ landed: 90 }], tags)).toEqual({ words: "Released in ", tag: "v1.0.0" });
  expect(dayRelease([{ landed: 120 }, { landed: 90 }], tags)?.words).toBe("Partly released in ");
  expect(dayRelease([{ landed: 120 }], tags)).toEqual({ words: "Not released yet", tag: null });
  expect(dayRelease([{ landed: 120 }], [])).toBeNull();
});

test("the line under the count says what waits", () => {
  expect(listSub({ window: "1y", inWindow: 2184, waiting: 12, today: 12, released: true })).toBe(
    "2,184 in 12 months. The 12 from today are not in a release yet.",
  );
  expect(listSub({ window: "all", inWindow: null, waiting: 0, today: 0, released: true })).toBe(
    "All of them are in a release.",
  );
});

test("a subject loses its pull request, a kind gains its scope", () => {
  expect(titleOf("Fix the build (#7)")).toEqual({ title: "Fix the build", pull: 7 });
  expect(kindLine("fixes", "render")).toBe("Fix in render");
  expect(kindLine("chores", null)).toBe("Chore");
});

test("a message loses its trailers and keeps the people who wrote it", () => {
  const read = messageOf(
    "Subject\n\nA line that\nruns on.\n\n- one\n- two\n\nCo-authored-by: Priya Nair\nSigned-off-by: Me",
  );
  expect(read).toEqual({
    body: ["A line that runs on.", "- one\n- two"],
    coauthors: ["Priya Nair"],
  });
});

test("a commit's way ends at the release it is not in yet", () => {
  const steps = journeyOf({
    at: today * DAY,
    offset: 0,
    today,
    pull: null,
    released: null,
    tags: [{ name: "v3.4.0", time: (today - 1) * DAY }],
    nameOf: (l) => l,
  });
  expect(steps.map((s) => [s.title, s.when, s.state])).toEqual([
    ["Written", "Today, 00:00", "done"],
    ["Not released yet", "v3.4.0 came out yesterday", "next"],
  ]);
});

test("what is worth knowing follows written rules, and files stand by what changed most", () => {
  const facts: CommitFacts = {
    sha: "a",
    files: [
      { path: "src/a.ts", role: "code", lines: 10, churn: 44, hotspot: true },
      { path: "src/a.test.ts", role: "test", lines: 10, churn: 3, hotspot: false },
    ],
    files_total: 2,
    hotspots: 1,
    test: "with",
    after: [],
    after_total: 0,
  };
  const files = changedFiles(
    {
      files: [
        { path: "src/a.ts", role: "code", change: "modified" },
        { path: "src/a.test.ts", role: "test", change: "added" },
      ],
      filesTotal: 2,
    },
    {
      message: "",
      files: [
        { path: "src/a.ts", old: null, added: 2, removed: 1, patch: null },
        { path: "src/a.test.ts", old: null, added: 74, removed: 0, patch: null },
      ],
      added: 76,
      removed: 1,
    },
    facts,
  );
  expect(files.map((f) => f.path)).toEqual(["src/a.test.ts", "src/a.ts"]);
  expect(worthKnowing(facts, files, { at: 0, merged: true }, 7200).map((w) => w.detail)).toEqual([
    "a.ts changed 44 times in 12 months.",
    "a.test.ts has 74 new lines.",
    "It was merged 2 hours ago.",
  ]);
});

test("a file is found under the names it had, and says why it has no lines", () => {
  const change = "modified" as const;
  const files = changedFiles(
    {
      files: [
        { path: "new/moved.ts", role: "code", change, was: ["old/moved.ts"] },
        { path: "gone.ts", role: "code", change: "deleted" },
        { path: "logo.png", role: "code", change },
        { path: "huge.json", role: "code", change },
        { path: "missing.ts", role: "code", change },
      ],
      filesTotal: 7,
    },
    {
      message: "",
      added: 90_005,
      removed: 2,
      files: [
        { path: "old/moved.ts", old: null, added: 3, removed: 1, patch: "@@ -1 +1 @@" },
        { path: "here.ts", old: "gone.ts", added: 1, removed: 1, patch: "@@ -1 +1 @@" },
        { path: "logo.png", old: null, added: 0, removed: 0, patch: null },
        { path: "huge.json", old: null, added: 90_000, removed: 0, patch: null },
        { path: "past.ts", old: null, added: 1, removed: 0, patch: "@@ -1 +1 @@" },
      ],
    },
    null,
  );
  const by = new Map(files.map((f) => [f.path, f]));
  expect(files.map((f) => f.path).sort()).toEqual([
    "gone.ts",
    "here.ts",
    "huge.json",
    "logo.png",
    "missing.ts",
    "new/moved.ts",
    "past.ts",
  ]);
  expect(by.get("new/moved.ts")).toMatchObject({ added: 3, removed: 1 });
  expect(whyNoLines(by.get("gone.ts")!, false)).toBe(
    "GitHub counts this as a rename to here.ts, and sends its lines there.",
  );
  expect(by.get("logo.png")).toMatchObject({ added: null, removed: null });
  expect(whyNoLines(by.get("logo.png")!, false)).toMatch(/binary or empty/);
  expect(whyNoLines(by.get("huge.json")!, false)).toMatch(/size limit/);
  expect(whyNoLines(by.get("missing.ts")!, true)).toMatch(/stops before this file/);
  expect(whyNoLines(by.get("missing.ts")!, false)).toBe(
    "GitHub does not list this file for this commit.",
  );
});
