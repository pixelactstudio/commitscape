import { describe, expect, test } from "vite-plus/test";
import { now, schema } from "@commitscape/server";
import { pullCycle } from "./pull-cycle";
import { testDeps, viewer } from "#/test/deps";

const { pullRequests, pullReviews, repositories } = schema;

const DAY = 86_400;
const JAN = Date.UTC(2026, 0, 10) / 1000;
const FEB = Date.UTC(2026, 1, 10) / 1000;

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
  });
  const pull = (number: number, createdAt: number, mergedAt: number, firstCommitAt?: number) => ({
    repoId: "acme/rocket",
    number,
    author: "ada",
    state: "MERGED",
    title: `pull ${number}`,
    createdAt,
    mergedAt,
    updatedAt: mergedAt,
    additions: 1,
    deletions: 0,
    firstCommitAt: firstCommitAt ?? null,
  });
  await deps.db
    .insert(pullRequests)
    .values([
      pull(1, JAN, JAN + 4 * DAY, JAN - DAY),
      pull(2, JAN, JAN + 2 * DAY, JAN - 3 * DAY),
      pull(3, FEB, FEB + DAY),
      { ...pull(4, FEB, FEB), state: "OPEN", mergedAt: null },
    ]);
  await deps.db.insert(pullReviews).values([
    {
      repoId: "acme/rocket",
      number: 1,
      reviewer: "bo",
      reviews: 2,
      firstAt: JAN + DAY,
      approvedAt: JAN + 3 * DAY,
    },
    { repoId: "acme/rocket", number: 1, reviewer: "cy", reviews: 1, firstAt: JAN + 2 * DAY },
    { repoId: "acme/rocket", number: 3, reviewer: "bo", reviews: 1, firstAt: FEB + DAY / 2 },
  ]);
  return deps;
}

describe("the cycle of merged pull requests", () => {
  test("takes each stage only from the pull requests whose data has both ends, over the Window and per month", async () => {
    const deps = await stored();
    const c = await pullCycle(deps, viewer(), "acme", "rocket", { window: "all" }, FEB + 10 * DAY);
    expect(c.merged).toBe(3);
    expect(c.stages).toEqual([
      { stage: "coding", n: 2, median: 2 * DAY },
      { stage: "pickup", n: 2, median: (DAY + DAY / 2) / 2 },
      { stage: "review", n: 1, median: 2 * DAY },
      { stage: "merge", n: 1, median: DAY },
    ]);
    expect(c.months?.from).toBe(Date.UTC(2026, 0, 1) / 1000);
    expect(c.months?.merged).toEqual([2, 1]);
    expect(c.months?.medians.pickup).toEqual([DAY, DAY / 2]);
    expect(c.months?.medians.review).toEqual([2 * DAY, null]);
  });
});
