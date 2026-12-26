import { eq } from "drizzle-orm";
import { describe, expect, test } from "vite-plus/test";
import { GIT_FORMAT } from "@commitscape/data";
import { gitFileKey, now, PULLS_VERSION, putGitJson, schema } from "@commitscape/server";
import { SiteError } from "./http";
import { allow } from "./limits";
import { LINES_LIMIT, MANY_LINES } from "./pull-github";
import { gitStatus } from "./git";
import {
  listPulls,
  pullAuthors,
  pullChanges,
  pullConversation,
  pullHeader,
  pullLabels,
  spanOf,
} from "./pulls";
import { fakeGitHub, signedIn, testDeps, viewer } from "#/test/deps";

const { pullCloses, pullRequests, pullReviews, repoGit, repositories, session, user } = schema;

async function stored(over: Parameters<typeof testDeps>[0] = {}) {
  const deps = await testDeps(over);
  await deps.db.insert(repositories).values({
    id: "acme/rocket",
    owner: "acme",
    name: "rocket",
    githubId: 1,
    status: "ok",
    factsAt: now(),
    reportKey: "reports/gh/acme/rocket/b1",
    reportAt: 500,
    pullsReadAt: 5,
  });
  const pull = (number: number, state: string, author: string, title: string) => ({
    repoId: "acme/rocket",
    number,
    state,
    author,
    title,
    createdAt: number * 100,
    mergedAt: state === "MERGED" ? number * 100 + 10 : null,
    updatedAt: number * 100 + 20,
    additions: number,
    deletions: 1,
  });
  await deps.db
    .insert(pullRequests)
    .values([
      pull(1, "MERGED", "alice", "feat: launch the rocket"),
      pull(2, "OPEN", "bob", "fix: the fuel line"),
      pull(3, "CLOSED", "alice", "wip: staging"),
      pull(4, "OPEN", "alice", "fix: 100% of the fuel_lines"),
    ]);
  await deps.db.insert(pullReviews).values([
    { repoId: "acme/rocket", number: 2, reviewer: "alice", reviews: 3, firstAt: 250 },
    { repoId: "acme/rocket", number: 2, reviewer: "cy", reviews: 1, firstAt: 260 },
  ]);
  return deps;
}

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: SiteError) => [e.status, e.message, e.detail],
  );

describe("the pull requests list", () => {
  test("lists newest first with the counts of each state, the authors, and who reviewed", async () => {
    const deps = await stored();
    const all = await listPulls(deps, viewer(), "acme", "rocket");
    expect(all.rows.map((r) => r.number)).toEqual([4, 3, 2, 1]);
    expect(all.counts).toEqual({ open: 2, merged: 1, closed: 1 });
    expect(all.total).toBe(4);
    expect(all.rows.find((r) => r.number === 2)).toMatchObject({
      state: "open",
      author: "bob",
      reviewers: ["alice", "cy"],
      additions: 2,
      deletions: 1,
    });
    expect(all.read).toBe(true);
  });

  test("reads a page of the size asked for", async () => {
    const deps = await stored();
    const second = await listPulls(deps, viewer(), "acme", "rocket", { per: 3, page: 2 });
    expect(second.rows.map((r) => r.number)).toEqual([1]);
    expect([second.page, second.pages, second.total]).toEqual([2, 2, 4]);
  });

  test("narrows by state, author and the words of a title, each state's count honouring the other filters", async () => {
    const deps = await stored();
    expect(
      (await listPulls(deps, viewer(), "acme", "rocket", { state: "open" })).rows.map(
        (r) => r.number,
      ),
    ).toEqual([4, 2]);
    expect(
      (await listPulls(deps, viewer(), "acme", "rocket", { state: "merged" })).rows.map(
        (r) => r.number,
      ),
    ).toEqual([1]);
    const alice = await listPulls(deps, viewer(), "acme", "rocket", {
      author: "Alice",
      state: "all",
    });
    expect(alice.rows.map((r) => r.number)).toEqual([4, 3, 1]);
    expect(alice.counts).toEqual({ open: 1, merged: 1, closed: 1 });
    expect(
      (await listPulls(deps, viewer(), "acme", "rocket", { q: "fuel fix" })).rows.map(
        (r) => r.number,
      ),
    ).toEqual([4, 2]);
    expect(
      (await listPulls(deps, viewer(), "acme", "rocket", { q: "100%" })).rows.map((r) => r.number),
    ).toEqual([4]);
    expect((await listPulls(deps, viewer(), "acme", "rocket", { q: "%" })).total).toBe(1);
    expect(
      (
        await listPulls(deps, viewer(), "acme", "rocket", { reviewer: "CY", state: "all" })
      ).rows.map((r) => r.number),
    ).toEqual([2]);
    expect(
      (await listPulls(deps, viewer(), "acme", "rocket", { reviewer: "bob", state: "all" })).total,
    ).toBe(0);
  });

  test("sorts merged ones by when they were merged, closed ones by when they closed, and narrows by label, base, draft and number", async () => {
    const deps = await stored();
    await deps.db.update(pullRequests).set({ mergedAt: 900 }).where(eq(pullRequests.number, 1));
    await deps.db.insert(pullRequests).values({
      repoId: "acme/rocket",
      number: 5,
      state: "MERGED",
      author: "cy",
      title: "docs",
      createdAt: 450,
      mergedAt: 460,
      closedAt: 460,
      updatedAt: 470,
      additions: 900,
      deletions: 5,
      baseRef: "next",
      draft: false,
      labels: [{ name: "docs", colour: "0075ca" }],
      mergedBy: "bob",
      mergeCommit: "m".repeat(40),
      headRef: "patch-1",
      headOwner: "cy",
      fromFork: true,
      changedFiles: 2,
      commits: 1,
      comments: 4,
      reviewDecision: "approved",
    });
    await deps.db.update(pullRequests).set({ closedAt: 1000 }).where(eq(pullRequests.number, 3));
    await deps.db.insert(pullReviews).values({
      repoId: "acme/rocket",
      number: 5,
      reviewer: "bob",
      reviews: 2,
      firstAt: 455,
      lastAt: 458,
      state: "approved",
      approvedAt: 458,
    });
    expect(
      (await listPulls(deps, viewer(), "acme", "rocket", { state: "merged" })).rows.map(
        (r) => r.number,
      ),
    ).toEqual([1, 5]);
    expect(
      (await listPulls(deps, viewer(), "acme", "rocket", { sort: "size" })).rows.map(
        (r) => r.number,
      )[0],
    ).toBe(5);
    const docs = await listPulls(deps, viewer(), "acme", "rocket", { label: "docs" });
    expect(docs.rows.map((r) => r.number)).toEqual([5]);
    expect(await pullLabels(deps, viewer(), "acme", "rocket")).toEqual([
      { name: "docs", colour: "0075ca", pulls: 1 },
    ]);
    expect(docs.rows[0]).toMatchObject({
      base: "next",
      draft: false,
      mergedBy: "bob",
      mergeCommit: "m".repeat(40),
      head: "patch-1",
      headOwner: "cy",
      fork: true,
      changedFiles: 2,
      commits: 1,
      comments: 4,
      decision: "approved",
      closedAt: 460,
      reviewers: ["bob"],
      firstReviewAt: 455,
    });
    expect((await listPulls(deps, viewer(), "acme", "rocket", { base: "next" })).total).toBe(1);
    expect((await listPulls(deps, viewer(), "acme", "rocket", { draft: false })).total).toBe(1);
    expect(
      (await listPulls(deps, viewer(), "acme", "rocket", { q: "#3" })).rows.map((r) => r.number),
    ).toEqual([3]);
    expect((await pullHeader(deps, viewer(), "acme", "rocket", 5)).reviews).toEqual([
      { login: "bob", reviews: 2, firstAt: 455, lastAt: 458, state: "approved", approvedAt: 458 },
    ]);
  });

  test("pages by thirty and clamps a page that is not there", async () => {
    const deps = await stored();
    await deps.db.insert(pullRequests).values(
      Array.from({ length: 40 }, (_, i) => ({
        repoId: "acme/rocket",
        number: 100 + i,
        state: "CLOSED",
        author: "z",
        title: "t",
        createdAt: 1000 + i,
        updatedAt: 1000 + i,
        additions: 0,
        deletions: 0,
      })),
    );
    const first = await listPulls(deps, viewer(), "acme", "rocket", { page: 1 });
    expect([first.rows.length, first.pages, first.total]).toEqual([30, 2, 44]);
    const last = await listPulls(deps, viewer(), "acme", "rocket", { page: 99 });
    expect([last.page, last.rows.length]).toEqual([2, 14]);
  });
});

describe("the pull requests list over the Window", () => {
  const DAY = 86_400;

  async function windowed() {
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
      pullsReadAt: 5,
    });
    const at = 1000 * DAY;
    const pull = (
      number: number,
      state: string,
      created: number,
      extra: Partial<typeof pullRequests.$inferInsert> = {},
    ) => ({
      repoId: "acme/rocket",
      number,
      state,
      author: "alice",
      title: `pull ${number}`,
      createdAt: at - created * DAY,
      mergedAt: null,
      updatedAt: at - DAY,
      additions: 1,
      deletions: 1,
      ...extra,
    });
    await deps.db.insert(pullRequests).values([
      pull(1, "MERGED", 200, { mergedAt: at - 150 * DAY, closedAt: at - 150 * DAY }),
      pull(2, "MERGED", 20, {
        mergedAt: at - 10 * DAY,
        closedAt: at - 10 * DAY,
        additions: 600,
        deletions: 500,
      }),
      pull(3, "CLOSED", 40, { closedAt: at - 20 * DAY }),
      pull(4, "OPEN", 300, { updatedAt: at - 200 * DAY }),
      pull(5, "OPEN", 5, { draft: true }),
      pull(6, "CLOSED", 90, { closedAt: null, updatedAt: at - 60 * DAY }),
    ]);
    await deps.db.insert(pullReviews).values([
      {
        repoId: "acme/rocket",
        number: 1,
        reviewer: "copilot-pull-request-reviewer[bot]",
        reviews: 1,
        firstAt: at - 30,
        state: "approved",
      },
      {
        repoId: "acme/rocket",
        number: 2,
        reviewer: "bob",
        reviews: 1,
        firstAt: at - 19 * DAY,
        state: "approved",
      },
      {
        repoId: "acme/rocket",
        number: 5,
        reviewer: "bob",
        reviews: 2,
        firstAt: at - 4 * DAY,
        state: "changes_requested",
      },
    ]);
    return { deps, at };
  }

  test("reads the Window from a name or from whole days, with no start for all time", () => {
    expect(spanOf({ window: "30d" }, 1000)).toEqual({ since: 1000 - 30 * DAY, until: 1000 });
    expect(spanOf({}, 1000)).toEqual({ since: null, until: 1000 });
    expect(spanOf({ from: 10, to: 11 }, 1000)).toEqual({ since: 10 * DAY, until: 12 * DAY - 1 });
  });

  test("lists open ones as they are now and merged and closed ones as they were merged or closed within the Window", async () => {
    const { deps, at } = await windowed();
    const ask = (more: object) =>
      listPulls(deps, viewer(), "acme", "rocket", { window: "30d", ...more }, at);
    const month = await ask({});
    expect(month.counts).toEqual({ open: 2, merged: 1, closed: 1 });
    expect(month.span).toEqual({ since: at - 30 * DAY, until: at });
    expect((await ask({ state: "merged" })).rows.map((r) => r.number)).toEqual([2]);
    expect((await ask({ state: "closed" })).rows.map((r) => r.number)).toEqual([3]);
    expect((await ask({ state: "open" })).rows.map((r) => r.number)).toEqual([5, 4]);
    expect(
      (
        await listPulls(deps, viewer(), "acme", "rocket", { window: "1y", state: "closed" }, at)
      ).rows.map((r) => r.number),
    ).toEqual([3, 6]);
    expect((await ask({ state: "merged", q: "#1" })).rows.map((r) => r.number)).toEqual([1]);
  });

  test("narrows by size, review, idleness and draft, and orders by size, age and comments", async () => {
    const { deps, at } = await windowed();
    const ask = (more: object) =>
      listPulls(deps, viewer(), "acme", "rocket", { window: "all", ...more }, at);
    expect((await ask({ size: "xl" })).rows.map((r) => r.number)).toEqual([2]);
    expect((await ask({ size: "xs" })).total).toBe(5);
    expect((await ask({ review: "none", state: "merged" })).rows.map((r) => r.number)).toEqual([1]);
    expect((await ask({ review: "approved" })).rows.map((r) => r.number)).toEqual([2]);
    expect((await ask({ review: "changes" })).rows.map((r) => r.number)).toEqual([5]);
    expect((await ask({ stale: true })).rows.map((r) => r.number)).toEqual([4]);
    expect((await ask({ draft: true })).rows.map((r) => r.number)).toEqual([5]);
    expect((await ask({ state: "open", sort: "oldest" })).rows.map((r) => r.number)).toEqual([
      4, 5,
    ]);
    expect((await ask({ sort: "size" })).rows[0]?.number).toBe(2);
    const row = (await ask({ review: "approved" })).rows[0];
    expect(row).toMatchObject({ reviewers: ["bob"], reviewStates: ["approved"] });
  });

  test("finds authors by some letters of a login, the best match and the most pull requests first", async () => {
    const { deps } = await windowed();
    await deps.db.insert(pullRequests).values([
      {
        repoId: "acme/rocket",
        number: 90,
        state: "OPEN",
        author: "alicia",
        title: "t",
        createdAt: 1,
        updatedAt: 1,
        additions: 0,
        deletions: 0,
      },
      {
        repoId: "acme/rocket",
        number: 91,
        state: "OPEN",
        author: "malice",
        title: "t",
        createdAt: 1,
        updatedAt: 1,
        additions: 0,
        deletions: 0,
      },
    ]);
    expect(await pullAuthors(deps, viewer(), "acme", "rocket", "")).toEqual([
      { login: "alice", pulls: 6 },
      { login: "alicia", pulls: 1 },
      { login: "malice", pulls: 1 },
    ]);
    expect(
      (await pullAuthors(deps, viewer(), "acme", "rocket", "@ali")).map((a) => a.login),
    ).toEqual(["alice", "alicia", "malice"]);
    expect(
      (await pullAuthors(deps, viewer(), "acme", "rocket", "mal")).map((a) => a.login),
    ).toEqual(["malice"]);
  });
});

describe("one pull request", () => {
  test("has its header from Postgres and says whether its git data was kept", async () => {
    const deps = await stored();
    expect(await pullHeader(deps, viewer(), "acme", "rocket", 2)).toMatchObject({
      number: 2,
      state: "open",
      git: false,
      reviews: [
        { login: "alice", reviews: 3 },
        { login: "cy", reviews: 1 },
      ],
    });
    await deps.db.insert(repoGit).values({
      repoId: "acme/rocket",
      prefix: "git/gh/acme/rocket",
      buildId: "b",
      builtAt: 1,
      head: "h",
      branch: "main",
    });
    await putGitJson(deps.storage, gitFileKey("git/gh/acme/rocket", "pulls"), {
      v: GIT_FORMAT,
      builtAt: 1,
      pulls: { "2": { head: "h", stored: true, bytes: 1 } },
    });
    expect((await pullHeader(deps, viewer(), "acme", "rocket", 2)).git).toBe(true);
    expect((await pullHeader(deps, viewer(), "acme", "rocket", 1)).git).toBe(false);
    expect(await failure(pullHeader(deps, viewer(), "acme", "rocket", 99))).toEqual([
      404,
      "No such pull request.",
      {},
    ]);
    expect(await failure(pullHeader(deps, viewer(), "acme", "rocket", 0))).toEqual([
      400,
      "That is not a pull request's number.",
      {},
    ]);
  });
});

describe("what a pull request closes and its checks", () => {
  test("lists the issues it closes and its head commit's checks", async () => {
    const deps = await stored();
    await deps.db
      .update(pullRequests)
      .set({ checks: "success", headSha: "c".repeat(40) })
      .where(eq(pullRequests.number, 1));
    await deps.db.insert(pullCloses).values([
      { repoId: "acme/rocket", number: 1, issue: 9, title: "Launch fails", state: "closed" },
      { repoId: "acme/rocket", number: 1, issue: 7, title: "Fuel", state: "open" },
    ]);
    expect(await pullHeader(deps, viewer(), "acme", "rocket", 1)).toMatchObject({
      closes: [
        { issue: 7, title: "Fuel", state: "open" },
        { issue: 9, title: "Launch fails", state: "closed" },
      ],
      checks: "success",
      headSha: "c".repeat(40),
    });
    expect(await pullHeader(deps, viewer(), "acme", "rocket", 2)).toMatchObject({
      closes: [],
      checks: null,
    });
  });
});

describe("the pull request counts of the git status", () => {
  test("counts every pull request and those open now, for the sidebar", async () => {
    const deps = await stored();
    await deps.db.insert(repoGit).values({
      repoId: "acme/rocket",
      prefix: "git/gh/acme/rocket",
      buildId: "b",
      builtAt: 1,
      head: "h",
      branch: "main",
      pulls: 1,
    });
    expect(await gitStatus(deps, viewer(), "acme", "rocket")).toMatchObject({
      openPulls: 2,
      pullsTotal: 4,
      pulls: 1,
    });
  });
});

describe("a pull request's conversation", () => {
  const answers = {
    "/repos/acme/rocket/pulls/2": {
      state: "open",
      draft: false,
      merged: false,
      body: "Fixes the fuel line.",
      user: { login: "bob" },
      created_at: "2026-01-01T00:00:00Z",
      head: { ref: "fuel" },
      base: { ref: "main" },
      labels: [{ name: "bug", color: "ff0000" }],
      html_url: "https://github.com/acme/rocket/pull/2",
    },
    "/repos/acme/rocket/issues/2/comments": [
      {
        id: 1,
        user: { login: "alice" },
        created_at: "2026-01-02T00:00:00Z",
        body: "Looks good",
        html_url: "u",
      },
    ],
    "/repos/acme/rocket/pulls": [
      {
        number: 2,
        draft: false,
        requested_reviewers: [{ login: "Cy" }, { login: "bob" }],
        requested_teams: [{ slug: "core" }],
      },
      { number: 3, draft: false, requested_reviewers: [{ login: "cy" }], requested_teams: [] },
      { number: 4, draft: true, requested_reviewers: [{ login: "bob" }], requested_teams: [] },
    ],
    "/repos/acme/rocket/pulls/2/reviews": [
      {
        id: 5,
        user: { login: "cy" },
        state: "APPROVED",
        submitted_at: "2026-01-03T00:00:00Z",
        body: "",
        html_url: "r",
      },
      { id: 6, user: { login: "x" }, state: "PENDING", body: "", html_url: "r" },
    ],
  };

  async function signed() {
    const github = fakeGitHub(answers);
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher };
    await deps.db.insert(user).values({ id: "u1", name: "U", email: "u@example.com" });
    await deps.db.insert(session).values({
      id: "s1",
      expiresAt: new Date(Date.now() + 1e6),
      token: "t",
      userId: "u1",
      updatedAt: new Date(),
    });
    return { deps, github };
  }

  test("is read from GitHub with the signed-in person's own token and kept for them", async () => {
    const { deps, github } = await signed();
    const mine = signedIn({ token: async () => "their-token" });
    const read = await pullConversation(deps, mine, "acme", "rocket", 2);
    expect(read).toMatchObject({
      body: "Fixes the fuel line.",
      login: "bob",
      head: "fuel",
      base: "main",
      labels: [{ name: "bug", colour: "ff0000" }],
      comments: [{ login: "alice", body: "Looks good" }],
      reviews: [{ login: "cy", state: "APPROVED" }],
    });
    expect(github.asked).toHaveLength(3);
    await pullConversation(deps, mine, "acme", "rocket", 2);
    expect(github.asked).toHaveLength(3);
  });

  test("is not sent to someone signed out, nor read without the person's token, and spends no request", async () => {
    const { deps, github } = await signed();
    expect(await failure(pullConversation(deps, viewer(), "acme", "rocket", 2))).toEqual([
      401,
      "Sign in with GitHub to read the conversation.",
      {},
    ]);
    expect((await failure(pullConversation(deps, signedIn(), "acme", "rocket", 2)))?.[0]).toBe(401);
    expect(github.asked).toEqual([]);
  });

  test("says so when GitHub will not show the signed-in person the pull request", async () => {
    const { deps } = await signed();
    const mine = signedIn({ token: async () => "their-token" });
    expect(await failure(pullConversation(deps, mine, "acme", "rocket", 3))).toEqual([
      502,
      "GitHub did not let your token read this pull request.",
      {},
    ]);
  });
});

const THREE = {
  number: 9,
  title: "Three is the number",
  state: "closed",
  merged: true,
  created_at: "2026-03-01T10:00:00Z",
  updated_at: "2026-03-02T10:00:00Z",
  closed_at: "2026-03-02T10:00:00Z",
  merged_at: "2026-03-02T10:00:00Z",
  user: { login: "Bob" },
  merged_by: { login: "alice" },
  merge_commit_sha: "c".repeat(40),
  additions: 3,
  deletions: 1,
  changed_files: 2,
  commits: 1,
  comments: 0,
  draft: false,
  labels: [{ name: "bug", color: "ff0000" }],
  head: {
    ref: "three",
    sha: "d".repeat(40),
    repo: { full_name: "cy/rocket", owner: { login: "cy" } },
  },
  base: { ref: "main" },
};

describe("a pull request nobody has read yet", () => {
  async function readFrom(answers: Record<string, unknown>, token?: string) {
    const github = fakeGitHub(answers);
    const deps = await stored();
    deps.github = {
      api: "http://github.test",
      fetcher: github.fetcher,
      ...(token ? { token } : {}),
    };
    return { deps, github };
  }

  test("is asked from GitHub with the signed-in person's own token and shown as a header", async () => {
    const { deps, github } = await readFrom({ "/repos/acme/rocket/pulls/9": THREE });
    const head = await pullHeader(
      deps,
      signedIn({ token: async () => "mine" }),
      "acme",
      "rocket",
      9,
    );
    expect(head).toMatchObject({
      number: 9,
      title: "Three is the number",
      state: "merged",
      author: "bob",
      mergedBy: "alice",
      additions: 3,
      changedFiles: 2,
      head: "three",
      headOwner: "cy",
      fork: true,
      base: "main",
      labels: [{ name: "bug", colour: "ff0000" }],
      git: false,
      reviews: [],
    });
    expect(github.asked).toEqual(["/repos/acme/rocket/pulls/9"]);
  });

  test("is asked with the Site's token for someone signed out on a public repository, and says there is none when GitHub has none", async () => {
    const { deps } = await readFrom({ "/repos/acme/rocket/pulls/9": THREE }, "site-token");
    expect((await pullHeader(deps, viewer(), "acme", "rocket", 9)).title).toBe(
      "Three is the number",
    );
    expect(await failure(pullHeader(deps, viewer(), "acme", "rocket", 10))).toEqual([
      404,
      "No such pull request.",
      {},
    ]);
  });

  test("is not asked for when there is no token to ask with", async () => {
    const { deps, github } = await readFrom({ "/repos/acme/rocket/pulls/9": THREE });
    expect((await failure(pullHeader(deps, viewer(), "acme", "rocket", 9)))?.[0]).toBe(404);
    expect(github.asked).toEqual([]);
  });
});

describe("what a pull request changes", () => {
  const answers = {
    "/repos/acme/rocket/pulls/2/files": [
      {
        filename: "src/fuel.ts",
        status: "modified",
        additions: 2,
        deletions: 1,
        patch: "@@ -1,2 +1,3 @@\n a\n-b\n+c\n+d",
      },
      { filename: "logo.png", status: "added", additions: 0, deletions: 0 },
      {
        filename: "src/pump.ts",
        status: "renamed",
        previous_filename: "src/valve.ts",
        additions: 0,
        deletions: 0,
      },
    ],
    "/repos/acme/rocket/pulls/2/comments": [
      {
        id: 7,
        path: "src/fuel.ts",
        line: 3,
        side: "RIGHT",
        user: { login: "alice" },
        created_at: "2026-03-02T09:00:00Z",
        body: "Why d?",
        html_url: "https://github.com/acme/rocket/pull/2#r7",
      },
      {
        id: 8,
        in_reply_to_id: 7,
        path: "src/fuel.ts",
        original_line: 3,
        side: "RIGHT",
        user: { login: "bob" },
        created_at: "2026-03-02T09:30:00Z",
        body: "Because.",
        html_url: "",
      },
    ],
  };

  test("are read with the signed-in person's own token: the files with their lines, and the notes of a review", async () => {
    const github = fakeGitHub(answers);
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher };
    const mine = signedIn({ token: async () => "mine" });
    const read = await pullChanges(deps, mine, "acme", "rocket", 2);
    expect(read).toMatchObject({ read: true, page: 1, more: false, total: null });
    expect(read.files.map((f) => [f.path, f.status, f.added, f.removed, f.patch === null])).toEqual(
      [
        ["src/fuel.ts", "modified", 2, 1, false],
        ["logo.png", "added", 0, 0, true],
        ["src/pump.ts", "renamed", 0, 0, true],
      ],
    );
    expect(read.files[2]?.old).toBe("src/valve.ts");
    expect(read.notes.map((n) => [n.id, n.replyTo, n.line, n.side, n.login])).toEqual([
      [7, null, 3, "new", "alice"],
      [8, 7, 3, "new", "bob"],
    ]);
    await pullChanges(deps, mine, "acme", "rocket", 2);
    expect(github.asked).toHaveLength(2);
  });

  test("have more files when a page is full and the pull request says it has more", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      filename: `f${i}.ts`,
      status: "added",
      additions: 1,
      deletions: 0,
      patch: "@@ -0,0 +1 @@\n+x",
    }));
    const github = fakeGitHub({ "/repos/acme/rocket/pulls/2/files": many });
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher };
    await deps.db.update(pullRequests).set({ changedFiles: 45 }).where(eq(pullRequests.number, 2));
    const mine = signedIn({ token: async () => "mine" });
    expect(await pullChanges(deps, mine, "acme", "rocket", 2)).toMatchObject({
      more: true,
      total: 45,
    });
    expect(await pullChanges(deps, mine, "acme", "rocket", 2, 2)).toMatchObject({
      more: false,
      page: 2,
    });
  });

  test("are not read for someone signed out, who is told so, and spend no request", async () => {
    const github = fakeGitHub(answers);
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher, token: "site-token" };
    expect(await pullChanges(deps, viewer(), "acme", "rocket", 2)).toMatchObject({
      read: false,
      files: [],
    });
    expect(github.asked).toEqual([]);
  });

  test("say so when GitHub will not show the signed-in person the pull request", async () => {
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: fakeGitHub({}).fetcher };
    expect(
      (
        await failure(
          pullChanges(deps, signedIn({ token: async () => "mine" }), "acme", "rocket", 3),
        )
      )?.[0],
    ).toBe(404);
  });

  test("are refused with words to a person who has read the most an hour allows, and still read for another", async () => {
    const github = fakeGitHub(answers);
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher };
    const mine = signedIn({ token: async () => "mine" });
    for (let i = 0; i < LINES_LIMIT.max; i++) await allow(deps.db, LINES_LIMIT, "user:u1");
    expect(await failure(pullChanges(deps, mine, "acme", "rocket", 2))).toEqual([
      429,
      MANY_LINES,
      {},
    ]);
    expect(github.asked).toEqual([]);
    const other = signedIn({
      session: async () => ({ id: "s2", userId: "u2" }),
      token: async () => "theirs",
    });
    expect(await pullChanges(deps, other, "acme", "rocket", 2)).toMatchObject({ read: true });
  });
});

describe("pull requests read in part", () => {
  const total = { "/graphql": { data: { repository: { pullRequests: { totalCount: 12 } } } } };

  test("show the ones kept, how many GitHub has and whether reading goes on, and nothing when all are read", async () => {
    const github = fakeGitHub(total);
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher, token: "site-token" };
    await deps.db
      .update(repositories)
      .set({ pullsReadAt: null, pullsCursor: "1|", pullsVersion: 0 });
    const list = await listPulls(deps, viewer(), "acme", "rocket");
    expect(list.read).toBe(true);
    expect(list.reading).toEqual({ have: 4, of: 12, going: true });
    await deps.db
      .update(repositories)
      .set({ pullsReadAt: 5, pullsCursor: null, pullsVersion: PULLS_VERSION });
    expect((await listPulls(deps, viewer(), "acme", "rocket")).reading).toBeNull();
  });

  test("show no total and note the repository as closed when GitHub says it is private now", async () => {
    const github = fakeGitHub({
      "/graphql": { data: { repository: { isPrivate: true, pullRequests: { totalCount: 12 } } } },
    });
    const deps = await stored();
    deps.github = { api: "http://github.test", fetcher: github.fetcher, token: "site-token" };
    await deps.db
      .update(repositories)
      .set({ pullsReadAt: null, pullsCursor: "1|", pullsVersion: 0 });
    const list = await listPulls(deps, viewer(), "acme", "rocket");
    expect(list.reading).toEqual({ have: 4, of: null, going: true });
    expect((await deps.db.select().from(repositories))[0]?.isPrivate).toBe(true);
    expect((await deps.db.select().from(schema.closings)).map((c) => c.key).sort()).toEqual([
      "id:1",
      "name:acme/rocket",
    ]);
  });

  test("count the pull requests kept as read, though the first read has not ended", async () => {
    const deps = await stored();
    await deps.db.update(repositories).set({ pullsReadAt: null, pullsCursor: null });
    expect((await listPulls(deps, viewer(), "acme", "rocket")).read).toBe(true);
    await deps.db.delete(pullRequests);
    const none = await listPulls(deps, viewer(), "acme", "rocket");
    expect(none.read).toBe(false);
    expect(none.reading).toEqual({ have: 0, of: null, going: false });
  });

  test("are asked of the Builder by a signed-in visitor, once in a while", async () => {
    const sent: string[] = [];
    const deps = await stored({
      queue: async () => ({
        send: async () => undefined,
        pulls: async (job) => void sent.push(job.repoId),
      }),
    });
    deps.github = { api: "http://github.test", fetcher: fakeGitHub({}).fetcher };
    await deps.db.delete(pullRequests);
    await deps.db.update(repositories).set({ pullsReadAt: null });
    const mine = signedIn({ token: async () => "mine" });
    const first = await listPulls(deps, mine, "acme", "rocket");
    expect(first.reading?.going).toBe(true);
    await listPulls(deps, mine, "acme", "rocket");
    expect(sent).toEqual(["acme/rocket"]);
  });
});
