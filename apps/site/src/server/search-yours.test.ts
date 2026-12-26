import { describe, expect, test } from "vite-plus/test";
import type { SearchRow } from "@commitscape/data";
import { hearing, schema, seedIndex, type Db } from "@commitscape/server";
import { eq } from "drizzle-orm";
import { heard, heardDb, testDb } from "#/test/deps";
import { fileListsRead } from "./file-lists";
import {
  apart,
  closest,
  CONTENT_KINDS,
  NAME_KINDS,
  searchYours,
  wordsOf,
  type SearchAsk,
  type SearchRepo,
} from "./search-yours";

const {
  githubReleases,
  indexFiles,
  people,
  pullRequests,
  repoBranches,
  repoPeople,
  repositories,
  repoTags,
  storedIndexes,
} = schema;

const sha = (n: number) => n.toString(16).padStart(40, "a");

const listed = (name: string, over: Partial<SearchRepo> = {}): SearchRepo => ({
  id: `acme/${name}`,
  owner: "acme",
  name,
  private: false,
  description: null,
  language: null,
  stars: null,
  builtAt: 1,
  viewedAt: null,
  pinned: false,
  left: false,
  gone: false,
  ...over,
});

async function repository(db: Db, name: string) {
  const repoId = `acme/${name}`;
  await db
    .insert(repositories)
    .values({ id: repoId, owner: "acme", name, reportKey: `r/${name}`, reportAt: 1 });
  await db.insert(pullRequests).values([
    {
      repoId,
      number: 12,
      author: "bo",
      state: "OPEN",
      title: `Launch the ${name} 100% faster`,
      createdAt: 1,
      updatedAt: 2,
      additions: 1,
      deletions: 0,
    },
    {
      repoId,
      number: 13,
      author: "bo",
      state: "MERGED",
      title: "Launch pad",
      createdAt: 1,
      mergedAt: 9,
      updatedAt: 9,
      additions: 1,
      deletions: 0,
    },
  ]);
  await db.insert(repoPeople).values([
    {
      repoId,
      reportKey: `r/${name}`,
      personId: 1,
      name: "Launa Reyes",
      login: "lreyes",
      commits: 5,
    },
    { repoId, reportKey: "r/old", personId: 2, name: "Launa Old", login: "old", commits: 5 },
  ]);
  await db.insert(repoBranches).values({
    repoId,
    position: 0,
    name: "launch-window",
    sha: sha(1),
    at: 5,
    author: "Bo",
    subject: "x",
    ahead: 1,
    behind: 0,
    base: sha(2),
    baseAt: 1,
    merged: false,
    shared: 0,
  });
  await db.insert(githubReleases).values({
    repoId,
    tag: "v2.0.0",
    name: "Launch day",
    prerelease: false,
    publishedAt: 7,
    url: "u",
  });
  await db.insert(repoTags).values([
    { repoId, position: 0, name: "v2.0.0", sha: sha(3), at: 6 },
    { repoId, position: 1, name: "launch-1", sha: sha(4), at: 4 },
  ]);
  await seedIndex(db, repoId, {
    anchor: 100,
    persons: [{ id: 1, name: "Launa Reyes", login: "lreyes" }],
    files: [
      { file: 1, path: "src/launch/pad.ts" },
      { file: 2, path: "src/launch.ts" },
      { file: 3, path: "gone/launch.ts", alive: false },
    ],
    commits: [
      { sha: sha(5), at: 50, person: 1, files: [1], subject: "Launch it", mainline: true },
      { sha: sha(6), at: 60, person: 1, files: [1], subject: "Tidy", mainline: true },
    ],
  });
}

const deps = {
  packages: [
    { name: "launchpad", ecosystem: "npm", wanted: "^1", resolved: "1.2.0", vulns: [] },
    { name: "react", ecosystem: "npm", wanted: "^19", resolved: null, vulns: [] },
  ],
};

const label = (r: SearchRow) =>
  r.kind === "pull"
    ? r.number
    : r.kind === "person"
      ? r.login
      : r.kind === "release"
        ? r.tag
        : r.kind === "file"
          ? r.path
          : r.kind === "commit"
            ? r.subject
            : r.kind === "repository"
              ? r.repo
              : r.name;

async function setUp() {
  const db = await testDb();
  await repository(db, "rocket");
  await repository(db, "secret");
  const search = (ask: SearchAsk, kinds = NAME_KINDS, repos = [listed("rocket")]) =>
    searchYours(db, repos, ask, kinds, async () => deps);
  return { db, search };
}

describe("search in every repository of a person", () => {
  test("finds pull requests, people, branches and releases by name, and never what is in a repository they cannot open", async () => {
    const { search } = await setUp();
    const found = await search({ q: "laun" });
    expect(found.groups.map((g) => [g.kind, g.rows.map(label)])).toEqual([
      ["pull", [12, 13]],
      ["person", ["lreyes"]],
      ["branch", ["launch-window"]],
      ["release", ["v2.0.0", "launch-1"]],
    ]);
    expect(found.repositories).toBe(1);
    const contents = await search({ q: "launch" }, CONTENT_KINDS);
    expect(contents.groups.map((g) => [g.kind, g.rows.map(label)])).toEqual([
      ["file", ["src/launch", "src/launch.ts", "src/launch/pad.ts"]],
      ["commit", ["Launch it"]],
    ]);
    for (const answer of [found, contents, await search({ q: "secret" })])
      expect(JSON.stringify({ ...answer, q: "" })).not.toContain("secret");
    expect((await search({ q: "launch", repo: "acme/secret" })).groups).toEqual([]);
  });

  test("one kind gives more rows, a number finds its pull request, a sha its commit, and one repository its dependencies", async () => {
    const { search } = await setUp();
    const both = [listed("rocket"), listed("secret", { private: true })];
    const one = await search({ q: "#13", kind: "pull" }, NAME_KINDS, both);
    expect(one.groups[0]?.rows).toMatchObject([
      { repo: "acme/rocket", number: 13, state: "merged", at: 9 },
      { repo: "acme/secret", private: true, number: 13 },
    ]);
    const commit = await search({ q: sha(5).slice(0, 38) }, CONTENT_KINDS);
    expect(commit.groups.map((g) => g.kind)).toEqual(["commit"]);
    const inside = await search(
      { q: "launch", repo: "acme/Rocket", kind: "package" },
      CONTENT_KINDS,
    );
    expect(inside.groups).toEqual([
      {
        kind: "package",
        more: false,
        rows: [
          {
            repo: "acme/rocket",
            private: false,
            kind: "package",
            name: "launchpad",
            ecosystem: "npm",
            version: "1.2.0",
          },
        ],
      },
    ]);
  });

  test("a search whose asker left asks the database nothing more, and says what it left out", async () => {
    const { db } = await setUp();
    const left = await searchYours(
      db,
      [listed("rocket")],
      { q: "laun" },
      NAME_KINDS,
      async () => deps,
      { signal: AbortSignal.abort() },
    );
    expect(left).toMatchObject({
      groups: [],
      late: ["pull", "person", "branch", "release"],
      close: null,
    });
  });

  test("letters that mean something to the database are only letters", async () => {
    const { search } = await setUp();
    expect((await search({ q: "100%" })).groups.map((g) => g.kind)).toEqual(["pull"]);
    expect((await search({ q: "1_0" })).groups).toEqual([]);
    expect((await search({ q: "' or 1=1 --" })).groups).toEqual([]);
  });

  test("nothing typed gives what was opened last, and nothing found the nearest name", async () => {
    const { search } = await setUp();
    const repos = [
      listed("rocket", { viewedAt: 5 }),
      listed("engine", { viewedAt: 9 }),
      listed("new"),
    ];
    const start = await search({ q: " " }, NAME_KINDS, repos);
    expect(start.groups.map((g) => g.rows.map(label))).toEqual([["acme/engine", "acme/rocket"]]);
    expect((await search({ q: "rokcet" }, NAME_KINDS, repos)).close).toBe("rocket");
    expect((await search({ q: "zzzzzz" }, NAME_KINDS, repos)).close).toBeNull();
  });

  test("somebody who chose to stay out of lists is not the nearest name either", async () => {
    const { db, search } = await setUp();
    expect((await search({ q: "lreyse" })).close).toBe("lreyes");
    await db.insert(people).values({ login: "lreyes", listed: false, updatedAt: 1 });
    expect((await search({ q: "lreyse" })).close).toBeNull();
  });
});

test("two letters swapped are one step apart", () => {
  expect(apart("rokcet", "rocket", 2)).toBe(1);
  expect(apart("rocket", "rocket", 2)).toBe(0);
  expect(apart("rocket", "engine", 2)).toBe(3);
  expect(closest("ab", ["abc"])).toBeNull();
  expect(wordsOf("  #Fix  The Pad ")).toEqual(["fix", "the", "pad"]);
});

describe("files searched from the lists kept in memory", () => {
  const PATHS = [
    "src/Launch/Pad.ts",
    "src/launch.ts",
    "src/relaunch/a_b%c.ts",
    "docs/launch/README.md",
    "docs/launching.md",
    "lib/\u00fcnit/L\u00c4unch.ts",
    "lib/unit/launch.ts",
    "launch",
    "tools/pad/launch-pad.sh",
  ];
  const asks = ["launch", "Pad", "src launch", "ts", "a_b%c", "unit", "lib/", "md", "none-at-all"];

  async function seeded(db: Db, name: string) {
    const repoId = `acme/${name}`;
    await db
      .insert(repositories)
      .values({ id: repoId, owner: "acme", name, reportKey: `r/${name}`, reportAt: 1 });
    return seedIndex(db, repoId, {
      anchor: 100,
      persons: [{ id: 1, name: "Bo" }],
      files: [
        ...PATHS.map((path, i) => ({ file: i + 1, path })),
        { file: 90, path: "gone/launch.ts", alive: false },
      ],
      commits: [],
    });
  }

  test("are the files the database finds, in its order, and are read again once the index changes", async () => {
    const asked: string[] = [];
    const db = await heardDb(asked);
    try {
      const si = await seeded(db, "rocket");
      await seeded(db, "fuel");
      await heard();
      const repos = [listed("rocket"), listed("fuel")];
      const all = () =>
        Promise.all(
          [undefined, "acme/rocket"].flatMap((repo) =>
            asks.map(async (q) => {
              const said = await searchYours(
                db,
                repos,
                { q, kind: "file", repo },
                CONTENT_KINDS,
                async () => null,
              );
              return said.groups;
            }),
          ),
        );
      hearing(false);
      const fromDatabase = await all();
      hearing(true);
      await all();
      await fileListsRead();
      asked.length = 0;
      expect(await all()).toEqual(fromDatabase);
      expect(
        asked.filter((query) => query.includes("ilike") && query.includes("union all")),
      ).toEqual([]);
      await db.insert(indexFiles).values({
        si,
        file: 91,
        path: "launch.new",
        folder: 0,
        born: 0,
        last: 0,
        alive: true,
      });
      await db.update(storedIndexes).set({ loadedAt: 101 }).where(eq(storedIndexes.id, si));
      await heard();
      const said = await searchYours(
        db,
        repos,
        { q: "launch.new", kind: "file", repo: "acme/rocket" },
        CONTENT_KINDS,
        async () => null,
      );
      expect(said.groups[0]?.rows).toMatchObject([{ path: "launch.new" }]);
      await fileListsRead();
    } finally {
      hearing(false);
    }
  });
});
