import { describe, expect, test } from "vite-plus/test";
import { now, schema } from "@commitscape/server";
import { pullBoard } from "./pull-board";
import { signedIn, testDeps, viewer } from "#/test/deps";

const { pullRequests, pullReviews, repositories, session, user } = schema;

const DAY = 86_400;
const AT = Date.UTC(2026, 11, 20) / 1000;

const as = (login: string | null, over = viewer()) => ({ ...over, login: async () => login });

const pull = (number: number, over: Partial<typeof pullRequests.$inferInsert> = {}) => ({
  repoId: "acme/rocket",
  number,
  author: "ada",
  state: "OPEN",
  title: `pull ${number}`,
  createdAt: AT - 5 * DAY,
  updatedAt: AT - DAY,
  additions: 40,
  deletions: 2,
  ...over,
});

const review = (number: number, reviewer: string, state: string | null, at: number) => ({
  repoId: "acme/rocket",
  number,
  reviewer,
  reviews: 1,
  firstAt: at,
  lastAt: at,
  state,
  approvedAt: state === "approved" ? at : null,
});

async function stored(over: Partial<typeof repositories.$inferInsert> = {}) {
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
    pullsReadAt: AT - 60,
    ...over,
  });
  await deps.db.insert(pullRequests).values([
    pull(1, { asked: [{ login: "bo", at: AT - 3600 }], folders: ["src/engine"] }),
    pull(2, { createdAt: AT - 50 * DAY, updatedAt: AT - 40 * DAY }),
    pull(3, { draft: true }),
    pull(4, {
      checks: "failure",
      checksPassed: 12,
      checksFailed: 2,
      checksTotal: 15,
      fromFork: true,
      headOwner: "cy",
    }),
    pull(5),
    pull(6, { reviewDecision: "approved" }),
    pull(7, { createdAt: AT - 120 * DAY, updatedAt: AT - 100 * DAY }),
    pull(8, { author: "bo", fromFork: true, headOwner: "cy" }),
    pull(9),
    pull(10, { state: "MERGED", mergedAt: AT - DAY }),
  ]);
  await deps.db
    .insert(pullReviews)
    .values([
      review(5, "bo", "changes_requested", AT - 2 * DAY),
      review(6, "bo", "approved", AT - 3 * DAY),
      review(8, "ada", "changes_requested", AT - 7200),
      review(9, "bo", "commented", AT - 4 * DAY),
      review(2, "copilot-pull-request-reviewer[bot]", "commented", AT - 49 * DAY),
      review(9, "lint[bot]", "approved", AT - DAY),
    ]);
  return deps;
}

describe("the board of open pull requests", () => {
  test("puts each one with whoever acts next, since it became their turn", async () => {
    const deps = await stored();
    const board = await pullBoard(deps, as("Bo"), "acme", "rocket", AT);
    expect(board.rows.map((r) => [r.number, r.group, AT - r.since])).toEqual([
      [8, "you", 7200],
      [1, "you", 3600],
      [2, "first_review", 50 * DAY],
      [9, "reviewers", 4 * DAY],
      [3, "author", 5 * DAY],
      [5, "author", 2 * DAY],
      [4, "author", DAY],
      [6, "merge", 3 * DAY],
      [7, "idle", 120 * DAY],
    ]);
    expect(board.groups).toEqual({
      you: 2,
      first_review: 1,
      reviewers: 1,
      author: 3,
      merge: 1,
      idle: 1,
    });
    expect(board.counts).toEqual({ open: 9, merged: 1, closed: 0, drafts: 1 });
    expect(board.forks).toEqual({ pulls: 2, owners: 1 });
    expect(board.rows.find((r) => r.number === 4)?.checkCounts).toEqual({
      passed: 12,
      failed: 2,
      running: 1,
      total: 15,
    });
    expect(board.rows.find((r) => r.number === 2)?.reviewers).toEqual([]);
    expect(board.rows.find((r) => r.number === 1)).toMatchObject({
      folders: ["src/engine"],
      size: "s",
      yours: false,
    });
  });

  test("gives nobody signed in no turn of their own", async () => {
    const board = await pullBoard(await stored(), as(null), "acme", "rocket", AT);
    expect(board.you).toBeNull();
    expect(board.groups.you).toBe(0);
    expect(board.rows.find((r) => r.number === 1)?.group).toBe("first_review");
  });

  test("answers a private repository only to those GitHub shows it to", async () => {
    const deps = await stored({ isPrivate: true, status: "private", installationId: 5 });
    await expect(pullBoard(deps, as("bo"), "acme", "rocket", AT)).rejects.toMatchObject({
      status: 404,
    });
    await deps.db.insert(user).values({ id: "u1", name: "Bo", email: "bo@example.com" });
    await deps.db
      .insert(session)
      .values({ id: "s1", token: "s1", userId: "u1", expiresAt: new Date(Date.now() + 3_600_000) });
    const denied = as("bo", signedIn({ token: async () => "ghu_bo" }));
    deps.github.fetcher = (async () => new Response("{}", { status: 404 })) as typeof fetch;
    await expect(pullBoard(deps, denied, "acme", "rocket", AT)).rejects.toMatchObject({
      status: 404,
    });
  });
});
