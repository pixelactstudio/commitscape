import { describe, expect, test } from "vite-plus/test";
import type { PersonDays, PersonRepositoryDays } from "@commitscape/data";
import { betweenWords, repositoriesOf, ringOf, totalOf } from "./seen";

const repo = (name: string, isPrivate: boolean): PersonRepositoryDays => ({
  owner: "acme",
  name,
  private: isPrivate,
  made: [1],
  reviewed: [0],
  total: 1,
  place: null,
});

const days = (made: number[], repositories: PersonRepositoryDays[]): PersonDays => ({
  login: "ada",
  scope: "public",
  firstDay: Math.floor(Date.UTC(2026, 0, 1) / 86_400_000),
  made,
  reviewed: made.map(() => 1),
  before: null,
  repositories,
  others: { repositories: 1, made: 0, reviewed: 0 },
  unnamed: { repositories: 2, made: 3, reviewed: 1 },
  source: "github",
  readAt: 0,
});

describe("what others see", () => {
  test("counts what is listed and what is only counted", () => {
    const d = days([5, 0], [repo("atlas", false)]);
    expect(totalOf(d)).toBe(11);
    expect(repositoriesOf(d)).toBe(4);
    expect(ringOf(d)).toMatchObject({ year: 2026, total: 7 });
    expect(ringOf(d).days.slice(0, 3)).toEqual([6, 1, 0]);
  });

  test("names what is between the two", () => {
    const theirs = days([5], [repo("atlas", false)]);
    const yours = days([9], [repo("atlas", false), repo("ledger", true)]);
    expect(betweenWords(theirs, yours, "hidden")).toBe(
      "The 4 between are in ledger. Others do not learn that anything is missing.",
    );
    expect(betweenWords(theirs, theirs, "hidden")).toBeNull();
  });
});
