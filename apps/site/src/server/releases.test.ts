import { expect, test } from "vite-plus/test";
import { linkedNotes } from "@commitscape/data";
import { schema } from "@commitscape/server";
import { testDb } from "#/test/deps";
import { hostedIn, pullAsked, withGitHub } from "./releases";

const { githubReleases, pullRequests, repositories } = schema;

const repo = {
  id: "acme/rocket",
  owner: "acme",
  name: "rocket",
  releasesReadAt: 500,
  pullsReadAt: 600,
};

async function db() {
  const d = await testDb();
  await d
    .insert(repositories)
    .values({ id: repo.id, owner: repo.owner, name: repo.name, releasesReadAt: 500 });
  await d.insert(githubReleases).values([
    {
      repoId: repo.id,
      tag: "v1.1.0",
      name: "Rocket 1.1",
      prerelease: false,
      publishedAt: 400,
      url: "https://github.com/acme/rocket/releases/tag/v1.1.0",
      body: "Faster by a cache.",
    },
    {
      repoId: repo.id,
      tag: "v2.0.0-rc.1",
      name: null,
      prerelease: true,
      publishedAt: 450,
      url: "https://github.com/acme/rocket/releases/tag/v2.0.0-rc.1",
    },
  ]);
  await d.insert(pullRequests).values({
    repoId: repo.id,
    number: 12,
    author: "bob",
    state: "MERGED",
    title: "Add a cache",
    createdAt: 1,
    updatedAt: 2,
    additions: 1,
    deletions: 0,
    labels: [{ name: "feature", colour: "00ff00" }],
    mergeCommit: "c".repeat(40),
  });
  return d;
}

test("each tag lists with its GitHub release, or none", async () => {
  const d = await db();
  const joined = (await withGitHub(
    hostedIn(d, repo),
    "/api/releases",
    {},
    { tags: [{ name: "v1.1.0" }, { name: "v1.0.0" }] },
  )) as { tags: { name: string; github: unknown }[]; github: unknown };
  expect(joined.tags).toEqual([
    {
      name: "v1.1.0",
      github: {
        name: "Rocket 1.1",
        prerelease: false,
        published_at: 400,
        url: "https://github.com/acme/rocket/releases/tag/v1.1.0",
      },
    },
    { name: "v1.0.0", github: null },
  ]);
  expect(joined.github).toEqual({ read_at: 500, releases: 2, unmatched: 1 });
});

test("a release's pull requests get their title, labels and author, and its notes link them", async () => {
  const d = await db();
  const value = {
    tag: "v1.1.0",
    notes: "- Add a cache (#12) (abc1234)\n- Fix (#99) (def5678)\n",
    pulls: [
      { number: 12, commit: "c".repeat(40) },
      { number: 99, commit: "d".repeat(40) },
    ],
  };
  const joined = (await withGitHub(hostedIn(d, repo), "/api/release", {}, value)) as {
    notes: string;
    github: unknown;
    pulls: Record<string, unknown>[];
  };
  expect(joined.github).toMatchObject({ name: "Rocket 1.1", body: "Faster by a cache." });
  expect(joined.notes).toBe(
    "- Add a cache ([#12](https://github.com/acme/rocket/pull/12) by @bob) (abc1234)\n- Fix ([#99](https://github.com/acme/rocket/pull/99)) (def5678)\n",
  );
  expect(joined.pulls[0]).toMatchObject({
    number: 12,
    title: "Add a cache",
    author: "bob",
    labels: [{ name: "feature", colour: "00ff00" }],
    state: "merged",
  });
  expect(joined.pulls[1]).toMatchObject({
    number: 99,
    title: null,
    url: "https://github.com/acme/rocket/pull/99",
  });
  expect(await withGitHub(hostedIn(d, repo), "/api/overview", {}, value)).toBe(value);
  expect(await withGitHub(hostedIn(d, repo), "/api/release", {}, null)).toBeNull();
});

test("a pull request number is asked as the commit it was merged as", async () => {
  const d = await db();
  expect(await pullAsked(hostedIn(d, repo), "/api/released", { pull: "12" })).toEqual({
    pull: "12",
    sha: "c".repeat(40),
  });
  expect(await pullAsked(hostedIn(d, repo), "/api/released", { pull: "13" })).toBeNull();
  expect(await pullAsked(hostedIn(d, repo), "/api/released", { pull: "x" })).toBeNull();
  const bySha = { sha: "abc1234", pull: "12" };
  expect(await pullAsked(hostedIn(d, repo), "/api/released", bySha)).toBe(bySha);
  const joined = (await withGitHub(
    hostedIn(d, repo),
    "/api/released",
    { pull: "12" },
    { commit: "c".repeat(40), stable: { name: "v1.1.0" }, any: { name: "v1.0.0" } },
  )) as Record<string, any>;
  expect(joined.stable.github).toMatchObject({ name: "Rocket 1.1" });
  expect(joined.stable.github).not.toHaveProperty("body");
  expect(joined.any.github).toBeNull();
  expect(joined.pull).toMatchObject({ number: 12, title: "Add a cache", commit: "c".repeat(40) });
});

test("notes keep pull request links that are links already", () => {
  expect(linkedNotes("x ([#1](u)) (#2)", (n) => `p/${n}`)).toBe("x ([#1](u)) ([#2](p/2))");
});
