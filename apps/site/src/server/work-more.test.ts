import { expect, test } from "vite-plus/test";
import type { WorkItem } from "@commitscape/data";
import { schema, seedIndex } from "@commitscape/server";
import { testDb } from "#/test/deps";
import { mainTags, releasedBy } from "./release-arrivals";
import { workMoreOf } from "./work-more";

const { pullRequests, pullReviews, repositories } = schema;

const sha = (n: number) => n.toString(16).padStart(40, "0");
const at = (iso: string) => Date.parse(iso) / 1000;

const item = (repo: string, over: Partial<WorkItem>): WorkItem => ({
  kind: "commit",
  repo,
  private: false,
  title: "x",
  url: "",
  at: "2026-12-02T00:00:00Z",
  number: null,
  sha: null,
  additions: 1,
  deletions: 0,
  ...over,
});

async function setUp() {
  const db = await testDb();
  for (const name of ["rocket", "secret"]) {
    const id = `acme/${name}`;
    await db.insert(repositories).values({
      id,
      owner: "acme",
      name,
      isPrivate: name === "secret",
      reportKey: "r",
      reportAt: 1,
    });
    await seedIndex(db, id, {
      anchor: 1,
      persons: [{ id: 1, name: "Ada", login: "ada" }],
      files: [{ file: 1, path: "a.ts" }],
      commits: [1, 2, 3].map((n) => ({
        sha: sha(n),
        at: n * 100,
        arrival: n * 100,
        person: 1,
        files: [1],
        mainline: true,
      })),
      releases: { "v1.0.0": sha(2) },
    });
    await db.insert(pullRequests).values(
      [7, 8].map((number) => ({
        repoId: id,
        number,
        author: number === 7 ? "ada" : "bo",
        state: "MERGED",
        title: "x",
        createdAt: 1,
        updatedAt: 1,
        additions: 1,
        deletions: 0,
        mergeCommit: sha(1),
      })),
    );
    const review = (number: number, reviewer: string, when: string) => ({
      repoId: id,
      number,
      reviewer,
      reviews: 1,
      firstAt: at(when),
    });
    await db
      .insert(pullReviews)
      .values([
        review(7, "bo", "2026-12-03T00:00:00Z"),
        review(7, "robot[bot]", "2026-12-02T00:00:00Z"),
        review(8, "ada", "2026-12-31T23:00:00Z"),
      ]);
  }
  return db;
}

const work = {
  login: "Ada",
  from: "2026-12-01",
  to: "2026-12-31",
  filter: null,
  items: [
    item("acme/Rocket", { kind: "pr", number: 7 }),
    item("acme/Rocket", { sha: sha(2) }),
    item("acme/Rocket", { sha: sha(3) }),
    item("acme/secret", { sha: sha(1), private: true }),
    item("ada/notes", { sha: sha(9) }),
  ],
};

const viewer = (sees: boolean) => ({
  login: async () => "ada",
  token: async () => null,
  sees: async () => sees,
});

test("each item is given the release that first held it and who read it, and the reviews given in the period, from repositories the viewer can open", async () => {
  const db = await setUp();
  const more = await workMoreOf({ db }, viewer(false), work);
  expect(more).toEqual({
    released: { "acme/rocket#7": "v1.0.0", [`acme/rocket@${sha(2)}`]: "v1.0.0" },
    releases: [{ repo: "acme/rocket", tag: "v1.0.0", at: 200, items: 2 }],
    reviewers: { "acme/rocket#7": ["bo"] },
    reviews: { pulls: 1, repositories: [{ repo: "acme/rocket", pulls: 1 }] },
    read: 1,
    of: 3,
  });
  const own = await workMoreOf({ db }, viewer(true), work);
  expect(own.released[`acme/secret@${sha(1)}`]).toBe("v1.0.0");
  expect(own.reviews.pulls).toBe(2);
  const only = await workMoreOf({ db }, viewer(true), {
    ...work,
    filter: "acme/secret",
    items: [],
  });
  expect(only.reviews.repositories).toEqual([{ repo: "acme/secret", pulls: 1 }]);
});

test("a commit is released by the first release that arrived no earlier, and only stable tags of the main family are releases", () => {
  const tags = [
    { tag: "v1", at: 10 },
    { tag: "v2", at: 20 },
  ];
  expect([5, 10, 11, 21].map((a) => releasedBy(tags, a)?.tag ?? null)).toEqual([
    "v1",
    "v1",
    "v2",
    null,
  ]);
  expect([...mainTags(["v1.0.0", "v1.1.0-rc.1", "cli-1.0.0", "cli-1.1.0", "nightly"])]).toEqual([
    "v1.0.0",
  ]);
  expect([...mainTags(["cli-1.0.0", "cli-1.1.0", "ui-1.0.0"])]).toEqual(["cli-1.0.0", "cli-1.1.0"]);
});
