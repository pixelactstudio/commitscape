import { sql } from "drizzle-orm";
import { describe, expect, test } from "vite-plus/test";
import { GIT_FORMAT, type GitPull } from "@commitscape/data";
import {
  gitPullKey,
  now,
  putGitJson,
  schema,
  seedIndex,
  type SeedIndex,
} from "@commitscape/server";
import { fakeEngine, packed, testDeps, viewer, type Asked } from "#/test/deps";
import { SiteError } from "./http";
import { pullInsight, pullInsights } from "./pull-insight";

const { pullRequests, repoGit, repositories } = schema;

const DAY = 86_400;
const ANCHOR = 1000 * DAY;
const commit = (k: number) => `c${k}`.repeat(20);
const sha = (c: string) => c.repeat(40);

const seed: SeedIndex = {
  anchor: ANCHOR,
  head: sha("a"),
  persons: [
    { id: 3, name: "Alice Example", login: "alice" },
    { id: 4, name: "Bob Example", login: "bob" },
    { id: 5, name: "Cy Example", login: "cy" },
    { id: 6, name: "dependabot", login: "dependabot", bot: true },
  ],
  files: [
    { file: 0, path: "src/a.ts", born: 100, last: ANCHOR },
    { file: 1, path: "src/b.ts", born: 100, last: ANCHOR },
    { file: 2, path: "src/c.ts", born: 100, last: ANCHOR },
    { file: 3, path: "docs/x.md", born: 100, last: ANCHOR },
  ],
  headFiles: [0, 1, 2, 3].map((file) => ({
    file,
    blob: sha(String(file + 1)),
    bytes: 10,
    lines: 1,
    class: "source",
  })),
  commits: [
    { sha: commit(0), at: ANCHOR - 50 * DAY, person: 4, subject: "first", files: [0, 1, 2] },
    { sha: commit(1), at: ANCHOR - 49 * DAY, person: 4, subject: "again", files: [0, 2] },
    { sha: commit(2), at: ANCHOR - 40 * DAY, person: 3, subject: "docs", files: [0, 2, 3] },
    { sha: commit(3), at: ANCHOR - 30 * DAY, person: 3, subject: "more", files: [0, 2] },
    { sha: commit(4), at: ANCHOR - 20 * DAY, person: 5, subject: "other", files: [0, 1] },
    { sha: commit(5), at: ANCHOR - 15 * DAY, person: 6, subject: "chore: bump", files: [0, 2] },
    {
      sha: commit(6),
      at: ANCHOR - 5 * DAY,
      person: 3,
      subject: "feat: the thing (#7)",
      files: [0, 1],
      added: [10, 5],
      removed: [2, 1],
    },
    {
      sha: commit(7),
      at: ANCHOR - 4 * DAY,
      person: 4,
      subject: "fix: later (#8)",
      files: [2, 3],
      added: [3, 3],
      removed: [0, 0],
    },
  ],
};

let made = 0;

const insightOf = ({ endpoint, body }: Asked): unknown =>
  endpoint === "/v1/pulls/insight"
    ? {
        number: body.number,
        source: body.paths.length > 0 ? "kept" : "commit",
        touched: 0,
        known: 0,
        together: 0,
        holders: [],
        partners: [],
        landed: [],
        files: [],
        filesTotal: 0,
      }
    : undefined;

async function stored(kept: boolean, head = sha("a"), commits = seed.commits) {
  const prefix = `git/gh/acme/rocket${made++}`;
  const engine = fakeEngine(insightOf);
  const deps = await testDeps({ engine });
  await deps.db.insert(repositories).values({
    id: "acme/rocket",
    owner: "acme",
    name: "rocket",
    githubId: 1,
    status: "ok",
    isPrivate: false,
    factsAt: now(),
    reportKey: "reports/gh/acme/rocket/b1",
    reportAt: 500,
  });
  await deps.db.insert(repoGit).values({
    repoId: "acme/rocket",
    prefix,
    buildId: "b1",
    builtAt: ANCHOR,
    head: sha("b"),
    branch: "main",
    branches: 1,
    tags: 0,
    files: 4,
    stored: 0,
    pulls: 1,
    bytes: 10,
    logged: 8,
    complete: true,
  });
  await packed(
    deps.db,
    await seedIndex(deps.db, "acme/rocket", { ...seed, head, commits }),
    "packs/acme/rocket/1/pack.pack",
  );
  const base = {
    repoId: "acme/rocket",
    state: "MERGED",
    title: "x",
    createdAt: 1,
    mergedAt: 2,
    updatedAt: 3,
    additions: 1,
    deletions: 1,
  };
  await deps.db.insert(pullRequests).values([
    { ...base, number: 7, author: "alice", mergeCommit: commit(6) },
    { ...base, number: 8, author: "bob" },
    { ...base, number: 9, author: "bob" },
  ]);
  if (kept) {
    const pull: GitPull = {
      v: GIT_FORMAT,
      number: 7,
      head: sha("1"),
      base: sha("2"),
      basis: "fork",
      commits: [],
      commitsTotal: 0,
      files: ["src/a.ts", "src/b.ts"].map((path) => ({
        path,
        old: null,
        status: "M",
        added: 1,
        removed: 1,
        binary: false,
        patch: null,
        omitted: null,
      })),
      filesTotal: 2,
      added: 2,
      removed: 2,
    };
    await putGitJson(deps.storage, gitPullKey(prefix, 7), pull);
  }
  return Object.assign(deps, { engine });
}

const named = (k: number, at: number, subject: string) => ({ sha: commit(k), at, subject });

describe("a pull request against the Stored Index", () => {
  test("asks the engine with the files git kept, its author, and the commits that name it", async () => {
    const deps = await stored(true);
    const insight = await pullInsight(deps, viewer(), "acme", "rocket", 7);
    expect(insight).toMatchObject({ number: 7, source: "kept" });
    expect(deps.engine.asked).toEqual([
      {
        endpoint: "/v1/pulls/insight",
        body: {
          pack: "packs/acme/rocket/1/pack.pack",
          number: 7,
          paths: ["src/a.ts", "src/b.ts"],
          author: "alice",
          named: [named(6, ANCHOR - 5 * DAY, "feat: the thing (#7)")],
        },
      },
    ]);
  });

  test("names the commit that merged it, and no files when git kept none", async () => {
    const deps = await stored(false);
    await deps.db
      .update(pullRequests)
      .set({ mergeCommit: commit(2) })
      .where(sql`number = 8`);
    await pullInsight(deps, viewer(), "acme", "rocket", 8);
    expect(deps.engine.asked[0]?.body).toMatchObject({
      number: 8,
      paths: [],
      author: "bob",
      named: [named(7, ANCHOR - 4 * DAY, "fix: later (#8)"), named(2, ANCHOR - 40 * DAY, "docs")],
    });
  });

  test("leaves out commits other branches hold once the index knows the Mainline", async () => {
    const deps = await stored(true, sha("e"));
    await deps.db.execute(
      sql`update index_commits set flags = 8 where encode(sha, 'hex') <> ${commit(6)}`,
    );
    await pullInsight(deps, viewer(), "acme", "rocket", 7);
    expect(deps.engine.asked[0]?.body.named).toEqual([]);
  });

  test("says what it can without a Stored Index or its pack", async () => {
    const deps = await stored(false);
    await deps.db.update(schema.storedIndexes).set({ pack: null });
    expect(await pullInsight(deps, viewer(), "acme", "rocket", 9)).toEqual({
      number: 9,
      source: "none",
      touched: 0,
      known: 0,
      together: 0,
      holders: [],
      partners: [],
      landed: [],
      files: [],
      filesTotal: 0,
    });
    expect(deps.engine.asked).toEqual([]);
  });

  test("refuses a number that is not one, and says nothing against a pull request not read yet", async () => {
    const deps = await stored(true);
    const failure = (p: Promise<unknown>) =>
      p.then(
        () => null,
        (e: SiteError) => e.status,
      );
    expect(await failure(pullInsight(deps, viewer(), "acme", "rocket", 0))).toBe(400);
    expect(await pullInsight(deps, viewer(), "acme", "rocket", 99)).toMatchObject({ number: 99 });
  });

  test("reads no more of the commits that mention a number than the newest forty", async () => {
    const commitOf = (hex: string, at: number, subject: string) => ({
      sha: hex.padStart(40, "f"),
      at,
      person: 3,
      subject,
      files: [0],
    });
    const later = Array.from({ length: 45 }, (_, k) =>
      commitOf(k.toString(16), ANCHOR - 3 * DAY + k, "chore: part (#12)"),
    );
    const deps = await stored(true, sha("a"), [
      commitOf("abc", ANCHOR - 60 * DAY, "fix: first (#1)"),
      ...seed.commits,
      ...later,
    ]);
    const named = async (number: number) => {
      await pullInsight(deps, viewer(), "acme", "rocket", number);
      return deps.engine.asked.at(-1)?.body.named as { sha: string }[];
    };
    expect((await named(12)).map((c) => c.sha)).toEqual(
      later
        .slice(-40)
        .reverse()
        .map((c) => c.sha),
    );
    expect(await named(1)).toEqual([]);
  });

  test("asks of many pull requests together what it asks of each alone", async () => {
    const one = await stored(true);
    const many = await stored(true);
    for (const deps of [one, many])
      await deps.db
        .update(pullRequests)
        .set({ mergeCommit: commit(2) })
        .where(sql`number = 8`);
    const numbers = [7, 8, 9, 99];
    const alone = [];
    for (const number of numbers)
      alone.push([number, await pullInsight(one, viewer(), "acme", "rocket", number)]);
    expect([...(await pullInsights(many, viewer(), "acme", "rocket", numbers))]).toEqual(alone);
    const bodies = (asked: Asked[]) =>
      asked
        .map((a) => ({ ...a.body, number: a.body.number as number, pack: 0 }))
        .sort((a, b) => a.number - b.number);
    expect(bodies(many.engine.asked)).toEqual(bodies(one.engine.asked));
  });
});
