import { expect, test } from "vite-plus/test";
import { now, schema } from "@commitscape/server";
import { signedIn, testDeps, viewer } from "#/test/deps";
import { pullLive } from "./pull-live";

const { pullRequests, repositories } = schema;

async function setUp() {
  const asked: string[] = [];
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    asked.push(`${new Headers(init?.headers).get("authorization")} ${url.pathname}`);
    if (url.pathname.includes("/compare/")) return Response.json({ behind_by: 14 });
    return Response.json({
      data: {
        repository: {
          pullRequest: {
            mergeable: "CONFLICTING",
            reviewRequests: { nodes: [{ requestedReviewer: { login: "Bo" } }] },
            requests: { nodes: [] },
            closingIssuesReferences: {
              nodes: [
                {
                  number: 3,
                  title: "It breaks",
                  createdAt: "2026-12-01T00:00:00Z",
                  participants: { totalCount: 4 },
                },
              ],
            },
            head: {
              nodes: [
                {
                  commit: {
                    statusCheckRollup: {
                      contexts: {
                        checkRunCountsByState: [
                          { state: "SUCCESS", count: 1 },
                          { state: "IN_PROGRESS", count: 1 },
                        ],
                        statusContextCountsByState: [{ state: "FAILURE", count: 1 }],
                      },
                      list: {
                        nodes: [
                          {
                            __typename: "CheckRun",
                            name: "test",
                            status: "COMPLETED",
                            conclusion: "SUCCESS",
                            startedAt: "2026-12-01T00:00:00Z",
                            completedAt: "2026-12-01T00:03:00Z",
                            detailsUrl: "u",
                          },
                          { __typename: "CheckRun", name: "e2e", status: "IN_PROGRESS" },
                          { __typename: "StatusContext", context: "ci", state: "FAILURE" },
                        ],
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      },
    });
  }) as unknown as typeof fetch;
  const deps = await testDeps({ github: { api: "http://github.test", token: "site", fetcher } });
  await deps.db.insert(repositories).values({
    id: "acme/rocket",
    owner: "acme",
    name: "rocket",
    githubId: 1,
    status: "ok",
    factsAt: now(),
    reportKey: "r",
    reportAt: 1,
  });
  await deps.db.insert(pullRequests).values({
    repoId: "acme/rocket",
    number: 7,
    author: "ada",
    state: "OPEN",
    title: "x",
    createdAt: 1,
    updatedAt: 1,
    additions: 1,
    deletions: 0,
    baseRef: "main",
    headSha: "f".repeat(40),
  });
  return { deps, asked };
}

test("a pull request's checks, conflicts and issues are asked with the viewer's own token, never the Site's", async () => {
  const { deps, asked } = await setUp();
  const live = await pullLive(
    deps,
    signedIn({ token: async () => "ghu_ada" }),
    "acme",
    "rocket",
    7,
  );
  expect(live).toMatchObject({
    read: true,
    mergeable: "conflicts",
    behind: 14,
    asked: [{ login: "bo", at: null }],
    counts: { passed: 1, failed: 1, running: 1, total: 3 },
    issues: [{ number: 3, people: 4 }],
  });
  expect(live.runs.map((r) => [r.name, r.state])).toEqual([
    ["test", "passed"],
    ["e2e", "running"],
    ["ci", "failed"],
  ]);
  expect((live.runs[0]?.finishedAt ?? 0) - (live.runs[0]?.startedAt ?? 0)).toBe(180);
  expect(asked.every((a) => a.startsWith("Bearer ghu_ada "))).toBe(true);
});

test("nobody signed in asks GitHub nothing, and a number nobody has is a 404", async () => {
  const { deps, asked } = await setUp();
  expect((await pullLive(deps, viewer(), "acme", "rocket", 7)).read).toBe(false);
  expect(asked).toEqual([]);
  await expect(pullLive(deps, viewer(), "acme", "rocket", 8)).rejects.toMatchObject({
    status: 404,
  });
});
