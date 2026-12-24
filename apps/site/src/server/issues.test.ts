import { describe, expect, test } from "vite-plus/test";
import { now, schema } from "@commitscape/server";
import { issueDetail, issueStats, listIssues, trendOf } from "./issues";
import { testDeps, viewer } from "#/test/deps";

const { issues, pullCloses, pullRequests, repositories } = schema;

const DAY = 86_400;
const WEEK = 7 * DAY;

async function stored() {
  const deps = await testDeps();
  await deps.db.insert(repositories).values({
    id: "acme/rocket",
    owner: "acme",
    name: "rocket",
    githubId: 1,
    status: "ok",
    factsAt: now(),
    reportKey: "reports/gh/acme/rocket/b1",
    reportAt: 500,
    issuesReadAt: 5,
  });
  const issue = (number: number, author: string, title: string, at: number, closed?: number) => ({
    repoId: "acme/rocket",
    number,
    author,
    state: closed === undefined ? "open" : "closed",
    title,
    createdAt: at,
    closedAt: closed ?? null,
    updatedAt: closed ?? at,
    labels: number === 2 ? [{ name: "bug", colour: "d73a4a" }] : [],
  });
  await deps.db
    .insert(issues)
    .values([
      issue(1, "alice", "The rocket shakes", 10 * DAY, 12 * DAY),
      issue(2, "bob", "Fuel leaks", 11 * DAY),
      issue(3, "alice", "Paint the fins", 20 * DAY, 21 * DAY),
    ]);
  await deps.db.insert(pullRequests).values({
    repoId: "acme/rocket",
    number: 7,
    state: "MERGED",
    author: "carol",
    title: "fix: stop the shaking",
    createdAt: 11 * DAY,
    mergedAt: 12 * DAY,
    updatedAt: 12 * DAY,
    additions: 3,
    deletions: 1,
  });
  await deps.db.insert(pullCloses).values({
    repoId: "acme/rocket",
    number: 7,
    issue: 1,
    title: "The rocket shakes",
    state: "closed",
  });
  return deps;
}

describe("issues", () => {
  test("lists newest first with their closing pull requests, by state, author, label and number", async () => {
    const deps = await stored();
    const all = await listIssues(deps, viewer(), "acme", "rocket", {}, 30 * DAY);
    expect(all.rows.map((r) => r.number)).toEqual([3, 2, 1]);
    expect(all.counts).toEqual({ open: 1, closed: 2 });
    expect(all.rows.find((r) => r.number === 1)?.closedBy).toEqual([7]);
    expect(all.read).toBe(true);
    const open = await listIssues(deps, viewer(), "acme", "rocket", { state: "open" }, 30 * DAY);
    expect(open.rows.map((r) => r.number)).toEqual([2]);
    const by = await listIssues(deps, viewer(), "acme", "rocket", { author: "Alice" }, 30 * DAY);
    expect(by.rows.map((r) => r.number)).toEqual([3, 1]);
    const bug = await listIssues(deps, viewer(), "acme", "rocket", { label: "bug" }, 30 * DAY);
    expect(bug.rows.map((r) => r.number)).toEqual([2]);
    const found = await listIssues(deps, viewer(), "acme", "rocket", { q: "#3" }, 30 * DAY);
    expect(found.rows.map((r) => r.number)).toEqual([3]);
    const words = await listIssues(deps, viewer(), "acme", "rocket", { q: "fuel" }, 30 * DAY);
    expect(words.rows.map((r) => r.number)).toEqual([2]);
  });

  test("adds up opened and closed over the Window, the backlog at each period's end, and who opened and closed them", async () => {
    const deps = await stored();
    const stats = await issueStats(deps, viewer(), "acme", "rocket", { window: "30d" }, 30 * DAY);
    expect(stats).toMatchObject({ total: 3, open: 1, opened: 3, closed: 2, read: true });
    expect(stats.trend?.unit).toBe("week");
    expect(stats.trend?.opened.reduce((a, b) => a + b, 0)).toBe(3);
    expect(stats.trend?.closed.reduce((a, b) => a + b, 0)).toBe(2);
    expect(stats.trend?.open.at(-1)).toBe(1);
    expect(stats.people).toEqual([
      { login: "alice", opened: 2, closedByPulls: 0 },
      { login: "bob", opened: 1, closedByPulls: 0 },
      { login: "carol", opened: 0, closedByPulls: 1 },
    ]);
  });

  test("a day and a week are days and weeks on the Report clock", async () => {
    const deps = await stored();
    await deps.db.update(repositories).set({
      reportMeta: {
        name: "acme/rocket",
        windows: ["all"],
        window: "all",
        anchor: 30 * DAY,
        history: "complete",
        lines: "complete",
        avatars: false,
        offset: -330,
      },
    });
    const ask = { from: 10, to: 10 };
    const list = await listIssues(deps, viewer(), "acme", "rocket", ask, 30 * DAY);
    expect(list.rows.map((r) => r.number)).toEqual([2]);
    const stats = await issueStats(deps, viewer(), "acme", "rocket", ask, 30 * DAY);
    expect(stats.trend).toMatchObject({ unit: "week", from: 4 * DAY, opened: [1] });
  });

  test("the backlog counts what was open before the first period", () => {
    expect(
      trendOf(
        "week",
        0,
        2 * WEEK,
        [
          { m: 0, n: 2 },
          { m: WEEK, n: 1 },
        ],
        [{ m: 2 * WEEK, n: 3 }],
        4,
      ),
    ).toEqual({ unit: "week", from: 0, opened: [2, 1, 0], closed: [0, 0, 3], open: [6, 7, 4] });
  });

  test("one issue leads to the pull request that closed it", async () => {
    const deps = await stored();
    expect(await issueDetail(deps, viewer(), "acme", "rocket", 1)).toMatchObject({
      number: 1,
      state: "closed",
      closedBy: [7],
      pulls: [{ number: 7, state: "merged", author: "carol", mergeCommit: null }],
      commit: null,
      url: "https://github.com/acme/rocket/issues/1",
    });
    await expect(issueDetail(deps, viewer(), "acme", "rocket", 99)).rejects.toThrow(
      "No such issue was read.",
    );
  });
});
