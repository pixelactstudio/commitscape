import { expect, test } from "vite-plus/test";
import type { Profile } from "@commitscape/data";
import { calendarSlice, youWindowOf } from "./you-window";

const DAY = 86_400;
const days = Array.from({ length: 800 }, (_, i) => (i % 2 === 0 ? 1 : 0));
const profile = {
  identity: { login: "alice" },
  fetchedAt: 20_000 * DAY,
  scope: "self",
  calendar: { firstDay: 20_000 - 799, days },
  totals: { commits: 30, prsMerged: 3, reviews: 5, issues: 2 },
} as unknown as Profile;

test("a span takes the calendar's last days and the same number just before them", () => {
  const year = calendarSlice(profile, "1y");
  expect(year.days).toHaveLength(365);
  expect(year.before).toHaveLength(365);
  expect(year.firstDay).toBe(20_000 - 364);
  expect(calendarSlice(profile, "all").before).toBeNull();
});

test("all time reads the Profile's totals; a shorter span asks GitHub for exactly its days, and says nothing it was not told", async () => {
  const all = await youWindowOf(profile, "all", null);
  expect(all).toMatchObject({
    span: "all",
    contributions: 400,
    activeDays: 400,
    commits: 30,
    prsMerged: 3,
    reviews: 5,
    read: "profile",
    before: null,
  });
  let asked: Record<string, unknown> = {};
  const fetcher = (async (_url: string, init: RequestInit) => {
    asked = (JSON.parse(String(init.body)) as { variables: Record<string, unknown> }).variables;
    return Response.json({
      data: {
        user: {
          w: {
            totalCommitContributions: 12,
            totalPullRequestReviewContributions: 4,
            totalIssueContributions: 1,
          },
        },
        opened: { issueCount: 5 },
        merged: { issueCount: 2 },
      },
    });
  }) as unknown as typeof fetch;
  const month = await youWindowOf(profile, "30d", {
    api: "http://github.test",
    token: "t",
    fetcher,
  });
  expect(month).toMatchObject({
    commits: 12,
    reviews: 4,
    issues: 1,
    prsOpened: 5,
    prsMerged: 2,
    days: 30,
    read: "github",
    failed: null,
  });
  expect(String(asked.q)).toContain("is:merged author:alice merged:");
  const silent = await youWindowOf(profile, "30d", null);
  expect(silent).toMatchObject({
    commits: null,
    reviews: null,
    prsMerged: null,
    contributions: 15,
    failed: "token_lost",
  });
});

test("a public Profile that holds a year by day answers for it alone, and GitHub is not asked", async () => {
  const at = (day: number) => new Date(day * DAY * 1000).toISOString();
  const ones = Array.from({ length: 365 }, () => 1);
  const open = {
    ...profile,
    scope: "public",
    year: { firstDay: 20_000 - 364, commits: ones, reviews: ones.map((n) => n * 2) },
    prs: [
      { createdAt: at(19_990), mergedAt: at(19_999) },
      { createdAt: at(19_900), mergedAt: at(19_995) },
      { createdAt: at(19_998), mergedAt: null },
    ],
    read: { complete: true },
  } as unknown as Profile;
  const gh = {
    api: "http://github.test",
    token: "t",
    fetcher: (() => {
      throw new Error("GitHub was asked");
    }) as unknown as typeof fetch,
  };
  expect(await youWindowOf(open, "30d", gh)).toMatchObject({
    commits: 30,
    reviews: 60,
    prsOpened: 2,
    prsMerged: 2,
    read: "profile",
    failed: null,
  });
});

test("a refused token and a failing GitHub each say so, never as zero", async () => {
  const answering = (status: number) =>
    (async () => new Response("{}", { status })) as unknown as typeof fetch;
  const gh = (status: number) => ({
    api: "http://github.test",
    token: "t",
    fetcher: answering(status),
  });
  expect(await youWindowOf(profile, "30d", gh(401))).toMatchObject({
    commits: null,
    failed: "token_lost",
  });
  expect(await youWindowOf(profile, "30d", gh(502))).toMatchObject({
    commits: null,
    failed: "github",
  });
  expect((await youWindowOf(profile, "all", null)).failed).toBeNull();
});
