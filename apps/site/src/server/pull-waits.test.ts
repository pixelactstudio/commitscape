import { describe, expect, test } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { now, schema } from "@commitscape/server";
import { KEPT_FOR, pullWaits, reviewPairs, reviewTrend, spread } from "./pull-waits";
import { testDeps, viewer } from "#/test/deps";

const { pullRequests, pullReviews, repositories } = schema;

const DAY = 86_400;
const HOUR = 3600;
const AT = Date.UTC(2026, 11, 20) / 1000;

const pull = (
  number: number,
  createdAt: number,
  over: Partial<typeof pullRequests.$inferInsert> = {},
) => ({
  repoId: "acme/rocket",
  number,
  author: "ada",
  state: "OPEN",
  title: `pull ${number}`,
  createdAt,
  updatedAt: createdAt,
  additions: 5,
  deletions: 0,
  ...over,
});
const review = (number: number, reviewer: string, firstAt: number, approvedAt?: number) => ({
  repoId: "acme/rocket",
  number,
  reviewer,
  reviews: 1,
  firstAt,
  approvedAt: approvedAt ?? null,
});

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
    pullsReadAt: AT,
  });
  const merged = (number: number, at: number, took: number, over = {}) =>
    pull(number, at - took, { state: "MERGED", mergedAt: at, ...over });
  await deps.db.insert(pullRequests).values([
    merged(1, AT - 10 * DAY, 4 * DAY, {
      firstCommitAt: AT - 15 * DAY,
      folders: ["src/engine", "docs"],
    }),
    merged(2, AT - 5 * DAY, 2 * DAY, { additions: 300, folders: ["src/engine"], author: "bo" }),
    merged(3, AT - 370 * DAY, 8 * DAY),
    pull(4, AT - 3 * DAY, { folders: ["src/engine"], checksSeconds: 600 }),
    pull(5, AT - 9 * DAY, { folders: ["src/engine"], checksSeconds: 420 }),
    pull(6, AT - 9 * DAY, { draft: true }),
    pull(7, AT - HOUR),
    merged(8, AT - 2 * DAY, DAY, { author: "dependabot[bot]" }),
  ]);
  await deps.db
    .insert(pullReviews)
    .values([
      review(1, "bo", AT - 13 * DAY, AT - 11 * DAY),
      review(1, "cy", AT - 12 * DAY),
      review(2, "ada", AT - 7 * DAY + 2 * HOUR, AT - 6 * DAY),
      review(3, "bo", AT - 377 * DAY, AT - 375 * DAY),
      review(8, "bo", AT - 3 * DAY),
      review(1, "lint[bot]", AT - 14 * DAY + 60, AT - 14 * DAY + 60),
      review(4, "github-advanced-security[bot]", AT - 3 * DAY + 60),
      review(5, "ada", AT - 9 * DAY + 60),
    ]);
  return deps;
}

describe("how long pull requests take", () => {
  test("gives every single wait of each step in order, beside the same days a year before", async () => {
    const waits = await pullWaits(
      await stored(),
      viewer(),
      "acme",
      "rocket",
      { window: "90d" },
      AT,
    );
    expect([waits.merged, waits.mergedBefore, waits.sampled]).toEqual([3, 1, false]);
    expect(waits.steps.map((s) => [s.stage, s.waits, s.median])).toEqual([
      ["coding", [DAY], DAY],
      ["pickup", [0, 2 * HOUR, DAY], 2 * HOUR],
      ["review", [22 * HOUR, 2 * DAY], 35 * HOUR],
      ["merge", [DAY, DAY], DAY],
    ]);
    expect(waits.steps[1]?.before).toEqual({ n: 1, median: DAY, waits: [DAY] });
    expect([waits.folders, waits.folderPulls]).toEqual([[], { n: 2, of: 3 }]);
    expect(waits.sizes.map((s) => [s.size, s.merged, s.median])).toEqual([
      ["xs", 2, 2.5 * DAY],
      ["s", 0, null],
      ["m", 0, null],
      ["l", 1, 2 * DAY],
      ["xl", 0, null],
    ]);
  });

  test("calls none late while too few were reviewed to say what is usual", async () => {
    const { late } = await pullWaits(
      await stored(),
      viewer(),
      "acme",
      "rocket",
      { window: "90d" },
      AT,
    );
    expect(late).toEqual({ past: null, total: 0, folder: null, longest: [] });
  });

  test("names the open ones past the usual wait, drafts aside, and the folder most of them are in", async () => {
    const deps = await stored();
    await deps.db
      .insert(pullRequests)
      .values([
        pull(21, AT - 20 * DAY, { state: "CLOSED" }),
        pull(22, AT - 20 * DAY, { state: "CLOSED" }),
      ]);
    await deps.db
      .insert(pullReviews)
      .values([review(21, "bo", AT - 20 * DAY), review(22, "bo", AT - 19 * DAY)]);
    const { late } = await pullWaits(deps, viewer(), "acme", "rocket", { window: "90d" }, AT);
    expect([late.past, late.total, late.folder]).toEqual([2 * HOUR, 2, "src/engine"]);
    expect(late.longest.map((p) => p.number)).toEqual([5, 4]);
  });

  test("has nothing before all time, and nothing at all where nothing was merged", async () => {
    const deps = await stored();
    const all = await pullWaits(deps, viewer(), "acme", "rocket", { window: "all" }, AT);
    expect([all.merged, all.mergedBefore, all.steps[0]?.before]).toEqual([4, null, null]);
    await deps.db.delete(pullRequests);
    const none = await pullWaits(deps, viewer(), "acme", "rocket", {}, AT);
    expect(none).toMatchObject({
      merged: 0,
      folders: [],
      months: [],
      late: { past: null, total: 0 },
    });
  });

  test("the checks usually take the median of those read, and nothing is said of fewer than three", async () => {
    const deps = await stored();
    const checks = async (at = AT) =>
      (await pullWaits(deps, viewer(), "acme", "rocket", { window: "90d" }, at)).checks;
    expect(await checks()).toBeNull();
    await deps.db
      .update(pullRequests)
      .set({ checksSeconds: 480 })
      .where(eq(pullRequests.number, 7));
    expect(await checks(AT + KEPT_FOR)).toBe(480);
  });

  test("folders are told apart at the least depth that tells enough of them apart", async () => {
    const deps = await stored();
    await deps.db.delete(pullRequests);
    const waited = [
      ...[1, 2, 2, 3].map((wait) => ({ folder: "a", wait })),
      ...[7, 8, 8, 9].map((wait) => ({ folder: "b", wait })),
      ...[5, 5].map((wait) => ({ folder: "c", wait })),
    ];
    await deps.db.insert(pullRequests).values(
      waited.map(({ folder }, i) =>
        pull(100 + i, AT - DAY, {
          folders: [`packages/kit/${folder}/deep`, `packages/kit/${folder}/deep/er`],
        }),
      ),
    );
    await deps.db
      .insert(pullReviews)
      .values(waited.map(({ wait }, i) => review(100 + i, "bo", AT - DAY + wait * HOUR)));
    const waits = await pullWaits(deps, viewer(), "acme", "rocket", { window: "90d" }, AT);
    expect(waits.folders).toEqual([
      { folder: "packages/kit/b", pulls: 4, median: 8 * HOUR },
      { folder: "packages/kit/a", pulls: 4, median: 2 * HOUR },
    ]);
    expect(waits.folderPulls).toEqual({ n: 10, of: 10 });
    expect(waits.months).toEqual([
      { start: Date.UTC(2026, 11, 1) / 1000, pulls: 10, median: 5 * HOUR },
    ]);
  });

  test("more waits than are kept are spread evenly over all of them, and counted all the same", async () => {
    const deps = await stored();
    await deps.db.delete(pullRequests);
    await deps.db
      .insert(pullRequests)
      .values(
        Array.from({ length: 2001 }, (_, i) =>
          pull(i + 1, AT - 5000, { state: "MERGED", mergedAt: AT, firstCommitAt: AT - 5000 - i }),
        ),
      );
    const waits = await pullWaits(deps, viewer(), "acme", "rocket", { window: "90d" }, AT);
    const all = Array.from({ length: 2001 }, (_, i) => i);
    expect(waits).toMatchObject({ merged: 2001, sampled: true });
    expect(waits.steps[0]).toMatchObject({ n: 2001, median: 1000, waits: spread(all) });
  });

  test("what was counted is kept for a few minutes, until the pull requests are read again", async () => {
    const deps = await stored();
    const merged = async (at = AT) =>
      (await pullWaits(deps, viewer(), "acme", "rocket", { window: "90d" }, at)).merged;
    expect(await merged()).toBe(3);
    await deps.db.delete(pullRequests);
    expect(await merged()).toBe(3);
    expect(await merged(AT + KEPT_FOR)).toBe(0);
    await deps.db.update(repositories).set({ pullsReadAt: AT + 1 });
    expect(await merged()).toBe(0);
  });

  test("a long list is spread from its first to its last", () => {
    const list = Array.from({ length: 101 }, (_, i) => i);
    expect(spread(list, 5)).toEqual([0, 25, 50, 75, 100]);
    expect(spread([1, 2], 5)).toEqual([1, 2]);
  });
});

test("who reviewed whom leaves out bots and one's own work", async () => {
  const deps = await stored();
  await deps.db.insert(pullReviews).values(review(2, "bo", AT - 6 * DAY));
  const pairs = await reviewPairs(deps, viewer(), "acme", "rocket", { window: "90d" }, AT);
  expect(pairs.pairs).toEqual([
    { reviewer: "ada", author: "bo", pulls: 1 },
    { reviewer: "bo", author: "ada", pulls: 1 },
    { reviewer: "cy", author: "ada", pulls: 1 },
  ]);
  expect(pairs.pairsTotal).toBe(3);
  expect(pairs.people.find((p) => p.login === "ada")).toEqual({
    login: "ada",
    opened: 5,
    merged: 1,
    reviewed: 1,
  });
  expect(pairs.people.some((p) => p.login.endsWith("[bot]"))).toBe(false);
});

test("the usual first review is worked out over the twelve months up to each month's end", async () => {
  const trend = await reviewTrend(await stored(), viewer(), "acme", "rocket", AT);
  expect(trend.months).toHaveLength(49);
  expect(trend.months.at(-1)).toEqual({ until: AT, pulls: 3, median: 2 * HOUR });
  expect(trend.months.at(-2)).toEqual({
    until: Date.UTC(2026, 11, 1) / 1000 - 1,
    pulls: 1,
    median: DAY,
  });
  expect(trend.months[0]).toMatchObject({ pulls: 0, median: null });
});

test("the usual first review of an even number of pull requests is between the middle two", async () => {
  const deps = await stored();
  await deps.db.insert(pullRequests).values(pull(31, AT - 5 * DAY));
  await deps.db.insert(pullReviews).values(review(31, "bo", AT - 5 * DAY + 10 * HOUR));
  const trend = await reviewTrend(deps, viewer(), "acme", "rocket", AT);
  expect(trend.months.at(-1)).toEqual({ until: AT, pulls: 4, median: 6 * HOUR });
});
