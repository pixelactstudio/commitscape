import { describe, expect, test } from "vite-plus/test";
import { readShared, type ComparisonNumbers, type ComparisonSide } from "@commitscape/data";
import fixture from "./fixtures/compare.json";
import {
  ageBins,
  amount,
  apartData,
  apartFinding,
  leadOf,
  NOT_ASKED,
  NOT_IN_LINK,
  numberRows,
  peopleFinding,
  releaseFinding,
  sideOfAnswer,
  sideOfReport,
  subOf,
  timesWords,
  wordRows,
  type Side,
} from "./model";

const numbers = (n: Partial<ComparisonNumbers> = {}): ComparisonNumbers => ({
  maintainers: null,
  busFactor: null,
  people: null,
  lines: null,
  stars: null,
  commits: null,
  merged: null,
  firstReview: null,
  releases: null,
  withoutActiveOwner: null,
  oldCode: null,
  scorecard: null,
  ...n,
});

const side = (name: string, n: Partial<ComparisonNumbers>): Side => ({
  id: `o/${name}`,
  owner: "o",
  name,
  href: `/gh/o/${name}`,
  state: "ready",
  description: null,
  status: "active",
  lastCommit: 1_000,
  language: null,
  licence: null,
  led: null,
  yours: null,
  numbers: numbers(n),
  releaseGap: null,
  why: {},
  series: null,
  people: [],
  peopleTotal: 0,
  age: [],
  reviews: null,
  tide: null,
});

const atlas = side("atlas", {
  maintainers: 8,
  busFactor: 3,
  people: 24,
  lines: 612_000,
  stars: 4212,
  commits: 2184,
  merged: 909,
  firstReview: 13_200,
  releases: 9,
  withoutActiveOwner: 0.24,
  oldCode: 0.4,
  scorecard: 7.4,
});
const fenwick = side("fenwick", {
  maintainers: 41,
  busFactor: 11,
  people: 188,
  lines: 1_400_000,
  stars: 21_500,
  commits: 5210,
  merged: 1974,
  firstReview: 22_200,
  releases: 26,
  withoutActiveOwner: 0.09,
  oldCode: 0.52,
  scorecard: 8.6,
});
const kestrel = side("kestrel", {
  people: 4302,
  lines: 28_100_000,
  commits: 61_240,
  firstReview: 68_400,
});

describe("what a comparison says", () => {
  test("two sizes read as times, with whether more is looked after", () => {
    expect(leadOf([atlas, fenwick])).toBe(
      "fenwick has two to eight times the code, commits and people of atlas",
    );
    expect(subOf([atlas, fenwick])).toBe(
      "More of its code is looked after, too. Both are counted the same way, over the same 12 months.",
    );
  });

  test("what follows the heading is about the repository the heading is about", () => {
    const big = side("big", { lines: 287_000, commits: 69, stars: 5, withoutActiveOwner: 0.1 });
    const small = side("small", { lines: 4172, commits: 6, stars: 26_055 });
    const lost = { ...small, numbers: { ...small.numbers, withoutActiveOwner: 0.4 } };
    const kept = { ...small, numbers: { ...small.numbers, withoutActiveOwner: 0 } };
    expect(leadOf([big, lost])).toBe("small has 5,211 times the stars of big");
    expect(subOf([big, lost])).toMatch(/^Less of its code is looked after, though\. /);
    expect(subOf([big, kept])).toMatch(/^More of its code is looked after, too\. /);
    const plain = { ...lost, numbers: { ...lost.numbers, stars: null } };
    expect(leadOf([big, plain])).toBe("big has 69 times the code of small");
    expect(subOf([big, plain])).toMatch(/^More of its code/);
    expect(numberRows([big, plain], 2023).find((r) => r.key === "lines")?.times).toBe(
      "69 times smaller",
    );
  });

  test("how often one releases is the median between its releases", () => {
    const often = { ...side("often", { releases: 7 }), releaseGap: 6 };
    const weekly = { ...side("weekly", { releases: 5 }), releaseGap: 7 };
    expect(releaseFinding([often, weekly]).title).toBe(
      "often releases every six days, weekly every week",
    );
  });

  test("three name the smallest and the fastest, and how far the furthest stands", () => {
    expect(leadOf([atlas, fenwick, kestrel])).toBe(
      "atlas is the smallest and reviews the fastest",
    );
    expect(apartFinding([atlas, fenwick, kestrel])).toBe(
      "kestrel has 179 times the people of atlas and five times the wait",
    );
  });

  test("who makes the commits and how often they release", () => {
    expect(peopleFinding([atlas, fenwick]).title).toBe(
      "3 people make 80% of atlas, 11 make 80% of fenwick",
    );
    expect(releaseFinding([atlas, fenwick]).title).toBe(
      "fenwick releases every two weeks, atlas every six",
    );
  });
});

test("every number stands furthest apart first, with how many times", () => {
  const rows = numberRows([atlas, fenwick], 2023);
  expect(rows.map((r) => r.key).slice(0, 4)).toEqual([
    "people",
    "maintainers",
    "stars",
    "busFactor",
  ]);
  expect(rows.find((r) => r.key === "withoutActiveOwner")?.times).toBe("2.7 times smaller");
  expect(rows.find((r) => r.key === "stars")?.values.map((v) => v.text)).toEqual([
    "4,212",
    "21.5k",
  ]);
  expect(timesWords(10, 10)).toBe("the same");
  expect(timesWords(null, 4)).toBe("");
});

test("a number the first repository lacks is told in words, not measured", () => {
  const data = apartData([side("a", { releases: 0 }), side("b", { releases: 26 })], 2023);
  expect(data.rows).toEqual([]);
  expect(data.outside).toEqual([{ name: "Releases", words: "a 0, b 26" }]);
});

test("short numbers keep one decimal under a hundred", () => {
  expect([4212, 21_500, 88_000, 138_000, 1_400_000, 28_100_000].map(amount)).toEqual([
    "4,212",
    "21.5k",
    "88k",
    "138k",
    "1.4M",
    "28.1M",
  ]);
});

test("a repository without a Report says where it stands", () => {
  const answer = {
    asked: "o/loom",
    lookup: {
      id: "o/loom",
      owner: "o",
      name: "loom",
      status: "ok",
      facts: null,
      report: null,
      build: { id: "b", state: "running", step: null, reason: null, requestedAt: 0 },
      stale: false,
      canBuild: false,
      access: "public",
    },
    words: { status: null, lastCommit: null, language: null, licence: null, description: null },
    yours: null,
    numbers: numbers(),
    releaseGap: null,
    weeks: null,
    people: [],
    peopleTotal: 0,
    age: [],
    oldBefore: 2023,
    reviews: null,
    tide: null,
  } satisfies ComparisonSide;
  const loom = sideOfAnswer(answer);
  expect([loom.state, loom.href]).toEqual(["reading", "/gh/o/loom"]);
  expect(numberRows([atlas, loom], 2023)[0]?.values[1]?.text).toBe("Being read…");
  expect(wordRows([atlas, loom], 2_000)[0]?.cells[1]?.text).toBe("Being read…");
});

test("lines are cut into the six newest years and everything before", () => {
  const at = Date.UTC(2026, 11, 10) / 1000;
  expect(
    ageBins(
      [
        { year: 2014, lines: 5 },
        { year: 2020, lines: 7 },
        { year: 2026, lines: 3 },
      ],
      at,
    ).map((b) => [b.name, b.lines]),
  ).toEqual([
    ["2026", 3],
    ["2025", 0],
    ["2024", 0],
    ["2023", 0],
    ["2022", 0],
    ["2021", 0],
    ["2020 and before", 12],
  ]);
});

test("a Shared bundle's Report gives what it holds and says why the rest is missing", async () => {
  const shared = await readShared(new TextEncoder().encode(JSON.stringify(fixture)));
  if (shared.kind !== "compare") throw new Error("not a compare bundle");
  const [first] = shared.reports.map(sideOfReport);
  expect(first?.name).toBe("rockets");
  expect(first?.series?.step).toBe("month");
  expect(first?.numbers.commits).toBeGreaterThan(0);
  expect(first?.why.people).toBe(NOT_IN_LINK);
  const offline = sideOfReport({ ...shared.reports[0]!, data: {} });
  expect(offline.why.stars).toBe(NOT_ASKED);
});
