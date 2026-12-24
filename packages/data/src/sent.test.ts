import { expect, test } from "vite-plus/test";
import { arrivedDays, arrivedProfile, daysOf, daysText, sentDays, sentProfile } from "./sent";
import type { PersonDays } from "./person-days";
import type { Profile } from "./profile";

test("days sent as text arrive as they were", () => {
  for (const days of [
    [],
    [0],
    [7],
    [0, 0],
    [0, 3, 0],
    [12, 0, 0, 1],
    new Array<number>(365).fill(0),
  ])
    expect(daysOf(daysText(days))).toEqual(days);
  expect(daysText([0, 0, 3, 0])).toBe(",,3,");
});

const days: PersonDays = {
  login: "ada",
  scope: "public",
  firstDay: 20_000,
  made: [0, 2, 0],
  reviewed: [1, 0, 0],
  before: { made: 4, reviewed: 0 },
  repositories: [
    {
      owner: "acme",
      name: "rocket",
      private: false,
      made: [0, 2, 0],
      reviewed: [1, 0, 0],
      commits: [0, 1, 0],
      opened: [0, 1, 0],
      total: 3,
      place: null,
    },
  ],
  others: { repositories: 0, made: 0, reviewed: 0 },
  unnamed: { repositories: 0, made: 0, reviewed: 0 },
  source: "github",
  readAt: 5,
};

test("a year of a person's days arrives with all a page draws of it, and is not there while nothing is read", () => {
  const [repository] = days.repositories;
  const { commits: _, opened: __, ...drawn } = repository!;
  expect(arrivedDays(sentDays(days))).toEqual({ ...days, repositories: [drawn] });
  const waiting = { ...days, made: [], reviewed: [], repositories: [], reading: true };
  expect(arrivedDays(sentDays(waiting))).toBeUndefined();
  expect(arrivedDays(sentDays({ ...days, reading: true }))?.made).toEqual(days.made);
});

test("a Profile arrives with its calendar and its last months, and is not there while nothing is read", () => {
  const profile = {
    fetchedAt: 9,
    years: [],
    months: Array.from({ length: 30 }, (_, i) => ({ month: `m${i}` })),
    calendar: { firstDay: 1, days: [0, 5, 0] },
    year: { firstDay: 1, commits: [1], reviews: [] },
    repositories: [{ owner: "acme" }],
    prs: [{ number: 1 }],
    read: { complete: true },
  } as unknown as Profile;
  const sent = sentProfile(profile);
  expect(JSON.stringify(sent)).not.toContain("acme");
  expect(arrivedProfile(sent)).toMatchObject({ fetchedAt: 9, calendar: profile.calendar });
  expect(sent.months.at(0)?.month).toBe("m17");
  expect(
    arrivedProfile({ ...sent, read: { ...sent.read, waiting: true, reading: true } }),
  ).toBeUndefined();
});
