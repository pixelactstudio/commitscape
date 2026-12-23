import { describe, expect, test } from "vite-plus/test";
import { GIT_FORMAT, type GitBranches } from "@commitscape/data";
import { now, schema, writeBranches } from "@commitscape/server";
import { fakeGitHub, signedIn, testDeps, viewer } from "#/test/deps";
import { branchLive } from "./branch-github";
import { SiteError } from "./http";
import { allow } from "./limits";
import { LINES_LIMIT, MANY_LINES } from "./pull-github";

const { access, repoGit, repositories, session, user } = schema;

const sha = (c: string) => c.repeat(40);

const tip = (name: string, over: object = {}) => ({
  name,
  sha: sha("b"),
  at: 800,
  author: "Alice",
  login: "alice",
  subject: "work",
  ahead: 3,
  behind: 2,
  base: sha("a"),
  baseAt: 150,
  merged: false,
  squashed: false,
  parent: "main",
  shared: 0,
  ...over,
});

const branches: GitBranches = {
  v: GIT_FORMAT,
  builtAt: 900,
  default: "main",
  head: sha("a"),
  total: 4,
  inferred: false,
  branches: [
    tip("main", { ahead: 0, behind: 0, parent: null }),
    tip("feature/x #1"),
    tip("old/done", { merged: true, ahead: 0 }),
  ],
  tags: [],
  tagsTotal: 0,
};

async function stored() {
  const deps = await testDeps();
  await deps.db.insert(repositories).values([
    {
      id: "acme/rocket",
      owner: "acme",
      name: "rocket",
      githubId: 1,
      status: "ok",
      factsAt: now(),
      reportKey: "reports/gh/acme/rocket/b1",
      reportAt: 500,
    },
    {
      id: "acme/secret",
      owner: "acme",
      name: "secret",
      githubId: 2,
      status: "private",
      isPrivate: true,
      installationId: 5,
      factsAt: now(),
      reportKey: "reports/gh/acme/secret/b1",
      reportAt: 600,
    },
  ]);
  for (const id of ["acme/rocket", "acme/secret"]) {
    await deps.db.insert(repoGit).values({
      repoId: id,
      prefix: `git/gh/${id}`,
      buildId: "b1",
      builtAt: 900,
      head: sha("a"),
      branch: "main",
      branches: 3,
      tags: 0,
      files: 3,
      stored: 3,
      pulls: 0,
      bytes: 10,
      logged: 3,
      complete: true,
    });
    await writeBranches(deps.db, id, branches, new Map());
  }
  return deps;
}

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: SiteError) => [e.status, e.message],
  );

const COMPARE = "/repos/acme/rocket/compare/main...feature%2Fx%20%231";

const commit = (n: number, message: string, at: string) => ({
  sha: `${n}`.repeat(40),
  commit: { message, author: { name: `Author ${n}`, date: at } },
  author: { login: `author${n}` },
});

const answer = {
  ahead_by: 3,
  behind_by: 2,
  commits: [
    commit(1, "first\n\nwith a body", "2026-03-01T10:00:00Z"),
    commit(2, "second", "2026-03-02T10:00:00Z"),
    commit(3, "third", "2026-03-03T10:00:00Z"),
  ],
  files: [
    {
      filename: "src/small.ts",
      status: "modified",
      additions: 1,
      deletions: 1,
      changes: 2,
      patch: "@@",
    },
    {
      filename: "src/big.ts",
      status: "modified",
      additions: 40,
      deletions: 5,
      changes: 45,
      patch: "@@",
    },
    { filename: "logo.png", status: "added", additions: 0, deletions: 0, changes: 0 },
    { filename: "src/moved.ts", status: "renamed", additions: 0, deletions: 0, changes: 0 },
  ],
};

describe("what a branch changes, read from GitHub", () => {
  test("is its commits newest first and its files most changed first, from the signed-in person's own token", async () => {
    const github = fakeGitHub({ [COMPARE]: answer });
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher, token: "site-token" };
    const mine = signedIn({ token: async () => "mine" });
    const read = await branchLive(deps, mine, "acme", "rocket", "feature/x #1");
    expect(read).toMatchObject({ read: true, cut: false });
    if (!read.read) throw new Error("not read");
    expect(read.detail).toMatchObject({
      name: "feature/x #1",
      against: "main",
      commitsTotal: 3,
      filesTotal: 4,
      added: 41,
      removed: 6,
    });
    expect(read.detail.commits.map((c) => [c.subject, c.author, c.at])).toEqual([
      ["third", "Author 3", Date.parse("2026-03-03T10:00:00Z") / 1000],
      ["second", "Author 2", Date.parse("2026-03-02T10:00:00Z") / 1000],
      ["first", "Author 1", Date.parse("2026-03-01T10:00:00Z") / 1000],
    ]);
    expect(read.detail.files.map((f) => [f.path, f.added, f.removed])).toEqual([
      ["src/big.ts", 40, 5],
      ["src/small.ts", 1, 1],
      ["logo.png", null, null],
      ["src/moved.ts", 0, 0],
    ]);
    await branchLive(deps, mine, "acme", "rocket", "feature/x #1");
    expect(github.asked).toEqual([COMPARE]);
  });

  test("says when GitHub's list stops short of the branch", async () => {
    const commits = Array.from({ length: 250 }, (_, i) =>
      commit(i % 9, `c${i}`, "2026-03-01T10:00:00Z"),
    );
    const github = fakeGitHub({ [COMPARE]: { ...answer, ahead_by: 312, commits } });
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher };
    const read = await branchLive(
      deps,
      signedIn({ token: async () => "mine" }),
      "acme",
      "rocket",
      "feature/x #1",
    );
    expect(read).toMatchObject({ read: true, cut: true });
    if (read.read) expect(read.detail).toMatchObject({ commitsTotal: 312 });
    if (read.read) expect(read.detail.commits).toHaveLength(250);
  });

  test("is not read for someone signed out, who is told so, and spends no request", async () => {
    const github = fakeGitHub({ [COMPARE]: answer });
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher, token: "site-token" };
    expect(await branchLive(deps, viewer(), "acme", "rocket", "feature/x #1")).toEqual({
      read: false,
    });
    expect(github.asked).toEqual([]);
  });

  test("says in words that GitHub no longer has a branch, and refuses to ask about one the Build never saw", async () => {
    const github = fakeGitHub({});
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher };
    const mine = signedIn({ token: async () => "mine" });
    expect(await failure(branchLive(deps, mine, "acme", "rocket", "feature/x #1"))).toEqual([
      404,
      "GitHub no longer has this branch. It was deleted after the last read.",
    ]);
    expect(await failure(branchLive(deps, mine, "acme", "rocket", "nobody/made-this"))).toEqual([
      404,
      "No such branch.",
    ]);
    expect(await failure(branchLive(deps, mine, "acme", "rocket", "main"))).toEqual([
      404,
      "No such branch.",
    ]);
    expect(github.asked).toEqual([COMPARE]);
  });

  test("is refused with words to a person who has read the most an hour allows, and spends no request", async () => {
    const github = fakeGitHub({ [COMPARE]: answer });
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher };
    const mine = signedIn({ token: async () => "mine" });
    for (let i = 0; i < LINES_LIMIT.max; i++) await allow(deps.db, LINES_LIMIT, "user:u1");
    expect(
      (await failure(branchLive(deps, mine, "acme", "rocket", "feature/x #1")))?.slice(0, 2),
    ).toEqual([429, MANY_LINES]);
    expect(github.asked).toEqual([]);
  });

  test("refuses a name that is not a branch's", async () => {
    const deps = await stored();
    const mine = signedIn({ token: async () => "mine" });
    expect(await failure(branchLive(deps, mine, "acme", "rocket", ""))).toEqual([
      400,
      "That is not a branch.",
    ]);
    expect(await failure(branchLive(deps, mine, "acme", "rocket", "a\nb"))).toEqual([
      400,
      "That is not a branch.",
    ]);
    expect(await failure(branchLive(deps, mine, "acme", "rocket", "x".repeat(256)))).toEqual([
      400,
      "That is not a branch.",
    ]);
  });

  test.each([
    [403, "GitHub did not let your token read this branch."],
    [500, "GitHub could not be asked just now. Try again in a moment."],
  ])("says so when GitHub answers %i", async (status, words) => {
    const deps = await stored();
    deps.github = {
      api: "http://github.test",
      fetcher: (async () => new Response("{}", { status })) as typeof fetch,
    };
    const mine = signedIn({ token: async () => "mine" });
    expect(await failure(branchLive(deps, mine, "acme", "rocket", "feature/x #1"))).toEqual([
      502,
      words,
    ]);
  });

  describe("of a private repository", () => {
    const SECRET = "/repos/acme/secret/compare/main...feature%2Fx%20%231";

    async function seen(allowed: boolean) {
      const github = fakeGitHub({ [SECRET]: answer });
      const deps = await stored();
      deps.github = { api: "http://github.test", fetcher: github.fetcher, token: "site-token" };
      await deps.db.insert(user).values({ id: "u1", name: "U", email: "u@example.com" });
      await deps.db.insert(session).values({
        id: "s1",
        expiresAt: new Date(Date.now() + 1e6),
        token: "t",
        userId: "u1",
        updatedAt: new Date(),
      });
      await deps.db
        .insert(access)
        .values({ sessionId: "s1", repoId: "acme/secret", allowed, until: now() + 100 });
      return { deps, github };
    }

    test("is kept from someone signed out and from someone who cannot see the repository, and GitHub is not asked", async () => {
      const { deps, github } = await seen(false);
      const refused = [404, "No Report of this repository yet."];
      expect(await failure(branchLive(deps, viewer(), "acme", "secret", "feature/x #1"))).toEqual(
        refused,
      );
      const mine = signedIn({ token: async () => "tok" });
      expect(await failure(branchLive(deps, mine, "acme", "secret", "feature/x #1"))).toEqual(
        refused,
      );
      expect(github.asked).toEqual([]);
    });

    test("is read for someone who may see the repository, with their own token", async () => {
      const { deps, github } = await seen(true);
      const mine = signedIn({ token: async () => "tok" });
      expect(await branchLive(deps, mine, "acme", "secret", "feature/x #1")).toMatchObject({
        read: true,
        cut: false,
      });
      expect(github.asked).toEqual([SECRET]);
    });
  });
});
