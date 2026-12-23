import { expect, test } from "vite-plus/test";
import type { Signs, Vitals } from "@commitscape/data";
import { checksOf, signsOf, signsTitle, stateTitle, stateWords } from "./model";

const point = (at: number, commits: number, bus: number | null, gap: number | null) => ({
  at,
  commits,
  people: 3,
  release_gap_days: gap,
  bus_factor: bus,
  without_active: null,
});

const signs: Signs = {
  before: 0,
  points: [point(0, 100, 4, null), point(365 * 86_400, 130, 3, 41)],
};

test("the signs say what moved, and leave out what was never measured", () => {
  expect(signsTitle(signs, null)).toBe("Busier, but carried by three people, not four");
  const drawn = signsOf(signs, null, false);
  expect(drawn.map((s) => s.id)).toEqual(["commits", "people", "gap", "bus"]);
  expect(drawn[0]).toMatchObject({ value: "130", was: "100 a year ago" });
  expect(drawn[2]).toMatchObject({ value: "41" });
  expect(drawn[2]!.was).toBeUndefined();
  expect(drawn[3]).toMatchObject({ value: "3", bad: true });
});

test("the state says why", () => {
  const vitals = {
    anchor: 100 * 86_400,
    status: "active",
    last_commit: 100 * 86_400 - 12 * 60,
    maintainers: [{}, {}],
    releases: { in_year: 1, typical_gap_days: null, since_last_days: 1.2 },
  } as unknown as Vitals;
  expect(stateTitle("atlas", "abandoned")).toBe("atlas has had no commit in a year");
  expect(stateWords(vitals)).toBe(
    "Two people each made three commits or more in the last 90 days. The last commit is 12 minutes old, the last release came out yesterday.",
  );
});

test("the checks most asked about come first", () => {
  const card = {
    date: "2026-12-07",
    score: 5,
    commit: null,
    url: "",
    checks: ["Token-Permissions", "CI-Tests", "Maintained"].map((name) => ({
      name,
      score: 1,
      reason: "",
      url: null,
    })),
  };
  expect(checksOf(card).map((c) => c.name)).toEqual([
    "Maintained",
    "CI tests",
    "Token permissions",
  ]);
});
