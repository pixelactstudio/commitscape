import { describe, expect, test } from "vite-plus/test";
import { now, schema } from "@commitscape/server";
import { fileReviewers, REVIEWS_YEAR, reviewedFiles } from "./review-comments";
import { testDeps, viewer } from "#/test/deps";

const { pullRequests, repositories, reviewComments } = schema;

const AT = 2_000_000_000;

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
    reviewCommentsReadAt: AT,
  });
  await deps.db.insert(pullRequests).values(
    [1, 2].map((number) => ({
      repoId: "acme/rocket",
      number,
      author: number === 1 ? "bob" : "cy",
      state: "MERGED",
      title: `pull ${number}`,
      createdAt: AT - 100,
      updatedAt: AT - 50,
      additions: 1,
      deletions: 0,
    })),
  );
  const note = (id: number, number: number, path: string, author: string, ago = 10) => ({
    repoId: "acme/rocket",
    id,
    number,
    path,
    author,
    createdAt: AT - ago,
  });
  await deps.db
    .insert(reviewComments)
    .values([
      note(1, 1, "src/a.ts", "alice"),
      note(2, 1, "src/a.ts", "alice"),
      note(3, 2, "src/a.ts", "alice"),
      note(4, 2, "src/a.ts", "bob"),
      note(5, 1, "src/a.ts", "bob"),
      note(6, 1, "src/b.ts", "alice"),
      note(7, 1, "src/a.ts", "renovate[bot]"),
      note(8, 1, "src/a.ts", "dan", REVIEWS_YEAR + 5),
      note(9, 2, "docs/x.md", "alice"),
    ]);
  return deps;
}

describe("review comments by file", () => {
  test("a file leads to who reviews it, the author on their own pull request, bots and anything older than a year left out", async () => {
    const deps = await stored();
    expect(await fileReviewers(deps, viewer(), "acme", "rocket", "src/a.ts", AT)).toEqual({
      path: "src/a.ts",
      since: AT - REVIEWS_YEAR,
      read: true,
      reviewers: [
        { login: "alice", comments: 3, pulls: 2, lastAt: AT - 10 },
        { login: "bob", comments: 1, pulls: 1, lastAt: AT - 10 },
      ],
    });
    expect(
      (await fileReviewers(deps, viewer(), "acme", "rocket", "src/", AT)).reviewers.map((r) => [
        r.login,
        r.comments,
      ]),
    ).toEqual([
      ["alice", 4],
      ["bob", 1],
    ]);
  });

  test("a person leads to the files they review", async () => {
    const deps = await stored();
    expect(
      (await reviewedFiles(deps, viewer(), "acme", "rocket", "@Alice", AT)).files.map((f) => [
        f.path,
        f.comments,
        f.pulls,
      ]),
    ).toEqual([
      ["src/a.ts", 3, 2],
      ["docs/x.md", 1, 1],
      ["src/b.ts", 1, 1],
    ]);
  });
});
