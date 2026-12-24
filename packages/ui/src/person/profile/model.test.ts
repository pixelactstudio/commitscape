import { expect, test } from "vite-plus/test";
import type { ArchetypeCheck, PersonDays, ProfileMonth } from "@commitscape/data";
import { howFinding, missingWords, privateWork, twelveMonths } from "./model";

const NOW = Date.UTC(2026, 11, 10) / 1000;
const calendar = { firstDay: NOW / 86_400 - 399, days: Array.from({ length: 400 }, () => 1) };
const months: ProfileMonth[] = [
  {
    month: "2026-11",
    contributions: 30,
    prsMerged: 4,
    prs: { merged: 4, open: 1, closed: 1 },
    kinds: { commits: 20, prs: 6, reviews: 9, issues: 0, hidden: 0 },
  },
];

test("the last twelve months are 365 days, and what was counted for exactly those days goes before the months", () => {
  const asked = { commits: 12, reviews: 3, prsOpened: 5, prsMerged: 2 };
  expect(twelveMonths(calendar, months, asked, NOW)).toMatchObject({
    contributions: 365,
    days: 365,
    commits: 12,
    reviews: 3,
    opened: 5,
    merged: 2,
  });
  expect(twelveMonths(calendar, months, null, NOW)).toMatchObject({
    commits: 20,
    reviews: 9,
    opened: 6,
    merged: 4,
  });
  expect(twelveMonths(calendar, [], null, NOW)).toMatchObject({ commits: null, opened: null });
});

test("which Archetype fits is not said before it is read", () => {
  const twelve = twelveMonths(calendar, months, null, NOW);
  const check = (met: boolean): ArchetypeCheck => ({
    id: "reviewer",
    title: "Reviewer",
    rule: "",
    met,
    numbers: "9 reviews",
    evidence: [],
  });
  expect(howFinding(twelve, "loading", true).note).toContain("Reading which one fits.");
  expect(howFinding(twelve, "failed", true).note).not.toMatch(/fits/);
  expect(howFinding(twelve, [check(false)], true).note).toContain("None fits yet.");
  expect(howFinding(twelve, [check(true)], false)).toMatchObject({
    title: "They review more than they open",
    note: expect.stringContaining("That makes them a Reviewer"),
  });
});

test("the years GitHub did not answer for are named, the oldest first", () => {
  expect(missingWords(undefined)).toBe("");
  expect(missingWords([])).toBe("");
  expect(missingWords([2024])).toBe(
    " GitHub did not answer for 2024, so that year is left out.",
  );
  expect(missingWords([2024, 2021])).toBe(
    " GitHub did not answer for 2021 and 2024, so those years are left out.",
  );
});

test("private work is the number the Site was told, else what its repositories and the unnamed ones add up to", () => {
  const row = (name: string, isPrivate: boolean, total: number) =>
    ({ owner: "ada", name, private: isPrivate, total }) as PersonDays["repositories"][number];
  const days = {
    repositories: [row("open", false, 9), row("secret", true, 4)],
    unnamed: { repositories: 1, made: 2, reviewed: 1 },
  } as PersonDays;
  expect(privateWork(days)).toEqual({ total: 7, names: ["secret"] });
  expect(privateWork({ ...days, inPrivate: 40 })).toEqual({ total: 40, names: ["secret"] });
});
