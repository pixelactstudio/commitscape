import { describe, expect, test } from "vite-plus/test";
import { now, schema, seedIndex, shaRange } from "@commitscape/server";
import {
  fakeEngine,
  fakeGitHub,
  packed,
  signedIn,
  testDeps,
  viewer,
  type Asked,
} from "#/test/deps";
import { commitDetail, commitPatch } from "./commit";
import type { SiteError } from "./http";

const one = "ab".repeat(20);
const twin = `abcdef1${"0".repeat(33)}`;
const other = `abcdef2${"0".repeat(33)}`;

const released = (asked: Asked) =>
  asked.endpoint === "/v1/answer" && asked.body.path === "/api/released"
    ? {
        commit: one,
        subject: "Fix the build (#7)",
        time: 300,
        mainline: true,
        stable: { name: "v1.2.0", time: 400, family: null, channel: "stable", days: 1 },
        any: { name: "v1.2.0-rc.1", time: 350, family: null, channel: "pre", days: 0 },
        tags: 2,
        why: null,
      }
    : undefined;

async function stored() {
  const deps = await testDeps({ engine: fakeEngine(released) });
  await deps.db.insert(schema.repositories).values({
    id: "acme/rocket",
    owner: "acme",
    name: "rocket",
    githubId: 1,
    status: "ok",
    factsAt: now(),
    reportKey: "reports/gh/acme/rocket/b1",
    reportAt: 500,
  });
  const si = await seedIndex(deps.db, "acme/rocket", {
    anchor: 1000,
    persons: [{ id: 3, name: "Alice", login: "alice" }],
    files: [
      { file: 0, path: "src/a.ts" },
      { file: 1, path: "README.md" },
    ],
    commits: [
      { sha: one, at: 300, person: 3, subject: "Fix the build (#7)", files: [0, 1], kind: 1 },
      { sha: twin, at: 200, person: null, subject: "twin", files: [0] },
      { sha: other, at: 100, person: null, subject: "other", files: [] },
    ],
  });
  await packed(deps.db, si);
  await deps.db.insert(schema.pullRequests).values({
    repoId: "acme/rocket",
    number: 7,
    author: "alice",
    state: "MERGED",
    title: "Fix the build",
    createdAt: 250,
    mergedAt: 300,
    updatedAt: 300,
    additions: 2,
    deletions: 0,
    mergeCommit: one,
  });
  return deps;
}

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: SiteError) => [e.status, e.message],
  );

describe("one commit", () => {
  test("is found by the start of its hash, with its person, files, pull request and release", async () => {
    const deps = await stored();
    const found = await commitDetail(deps, viewer(), "acme", "rocket", "abababa");
    expect(found).toMatchObject({
      sha: one,
      subject: "Fix the build (#7)",
      kind: "fixes",
      person: { id: 3, name: "Alice", login: "alice" },
      files: [
        { path: "src/a.ts", role: "code", change: "modified" },
        { path: "README.md", role: "code", change: "modified" },
      ],
      filesTotal: 2,
      pull: { number: 7, title: "Fix the build", state: "merged" },
      released: "v1.2.0",
      link: `https://github.com/acme/rocket/commit/${one}`,
    });
  });

  test("says the other paths a file lived at, which GitHub may name it by", async () => {
    const deps = await stored();
    const [index] = await deps.db.select().from(schema.storedIndexes);
    await deps.db
      .insert(schema.indexFilePaths)
      .values({ si: index!.id, file: 0, path: "lib/a.ts" });
    const found = await commitDetail(deps, viewer(), "acme", "rocket", one);
    expect(found.files[0]).toMatchObject({ path: "src/a.ts", was: ["lib/a.ts"] });
  });

  test("carries the checks of the pull request whose last commit it is, else of the one it came from", async () => {
    const deps = await stored();
    expect((await commitDetail(deps, viewer(), "acme", "rocket", "abababa")).checks).toBeNull();
    await deps.db.update(schema.pullRequests).set({ checks: "failure", headSha: twin });
    expect((await commitDetail(deps, viewer(), "acme", "rocket", "abababa")).checks).toEqual({
      state: "failure",
      pull: 7,
      head: false,
    });
    expect((await commitDetail(deps, viewer(), "acme", "rocket", twin)).checks).toEqual({
      state: "failure",
      pull: 7,
      head: true,
    });
  });

  test("says when the start of a hash names more than one commit, or none", async () => {
    const deps = await stored();
    const status = async (d: typeof deps, sha: string) =>
      (await failure(commitDetail(d, viewer(), "acme", "rocket", sha)))?.[0] ?? null;
    expect(await status(deps, "abcdef")).toBe(404);
    expect(await status(deps, "abcdef0")).toBe(404);
    expect(await status(deps, "abcdef1")).toBeNull();
    const many = await stored();
    await many.db.insert(schema.indexCommits).values({
      si: (await many.db.select().from(schema.storedIndexes))[0]!.id,
      sha: Buffer.from(`abcdef1${"1".repeat(33)}`, "hex"),
      at: 50,
      offset: 0,
      authorDelta: 0,
      signature: 3,
      kind: 10,
      flags: 0,
      subject: "third",
      files: [],
      changes: [],
    });
    expect(await status(many, "abcdef1")).toBe(400);
  });

  test("a hash prefix covers every stored sha it starts", () => {
    expect(shaRange("abc1234")).toEqual([`abc1234${"0".repeat(33)}`, `abc1234${"f".repeat(57)}`]);
    expect(shaRange("ABC12345")[0]).toHaveLength(40);
  });
});

describe("one commit's change", () => {
  const answer = {
    commit: { message: "Fix the build\n\nIt broke.\n\nCo-authored-by: Bo <bo@example.com>" },
    stats: { additions: 3, deletions: 1 },
    files: [{ filename: "src/a.ts", additions: 3, deletions: 1, patch: "@@ -1 +1,3 @@\n-a\n+b" }],
  };

  test("is read with the signed-in person's own token, kept, and carries no addresses", async () => {
    const deps = await stored();
    const github = fakeGitHub({ [`/repos/acme/rocket/commits/${one}`]: answer });
    deps.github.fetcher = github.fetcher;
    const mine = signedIn({ token: async () => "their-token" });
    const read = await commitPatch(deps, mine, "acme", "rocket", one);
    expect(read).toEqual({
      message: "Fix the build\n\nIt broke.\n\nCo-authored-by: Bo",
      files: [
        { path: "src/a.ts", old: null, added: 3, removed: 1, patch: "@@ -1 +1,3 @@\n-a\n+b" },
      ],
      added: 3,
      removed: 1,
      more: false,
    });
    await commitPatch(deps, mine, "acme", "rocket", one);
    expect(github.asked).toHaveLength(1);
  });

  test("reads the pages after GitHub's first 300 files when asked for the rest", async () => {
    const deps = await stored();
    const asked: string[] = [];
    deps.github.fetcher = (async (input: string | URL | Request) => {
      const page = new URL(input instanceof Request ? input.url : input).searchParams.get("page");
      asked.push(page ?? "1");
      const size = page === "3" ? 5 : 300;
      const files = Array.from({ length: size }, (_, i) => ({ filename: `p${page ?? 1}/${i}` }));
      return Response.json({ ...answer, files });
    }) as typeof fetch;
    const mine = signedIn({ token: async () => "their-token" });
    const first = await commitPatch(deps, mine, "acme", "rocket", one);
    expect([first.files.length, first.more, asked]).toEqual([300, true, ["1"]]);
    const rest = await commitPatch(deps, mine, "acme", "rocket", one, true);
    expect([rest.files.length, rest.more, asked]).toEqual([305, false, ["1", "2", "3"]]);
  });

  test("asks nothing for someone signed out, and says when GitHub refuses", async () => {
    const deps = await stored();
    const github = fakeGitHub({});
    deps.github.fetcher = github.fetcher;
    expect((await failure(commitPatch(deps, viewer(), "acme", "rocket", one)))?.[0]).toBe(401);
    expect(github.asked).toHaveLength(0);
    const mine = signedIn({ token: async () => "their-token" });
    expect((await failure(commitPatch(deps, mine, "acme", "rocket", one)))?.[0]).toBe(502);
  });
});
