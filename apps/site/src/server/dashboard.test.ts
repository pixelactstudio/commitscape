import { expect, test } from "vite-plus/test";
import { schema } from "@commitscape/server";
import { testDb } from "#/test/deps";
import {
  allowanceOf,
  dashboardOf,
  pinRepository,
  repositoriesOf,
  sawRepository,
} from "./dashboard";

test("a person's allowance is read from GitHub's rate limit, and nothing is shown when GitHub does not answer", async () => {
  const db = await testDb();
  const fetcher = (async () =>
    Response.json({
      resources: {
        core: { remaining: 4200, limit: 5000, reset: 1 },
        graphql: { remaining: 10, limit: 5000, reset: 2 },
      },
    })) as unknown as typeof fetch;
  expect(
    await allowanceOf({ db, github: { api: "http://github.test", fetcher } }, "ghu_x"),
  ).toEqual({
    core: { remaining: 4200, limit: 5000, reset: 1 },
    graphql: { remaining: 10, limit: 5000, reset: 2 },
  });
  const down = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
  expect(
    await allowanceOf({ db, github: { api: "http://github.test", fetcher: down } }, "ghu_y"),
  ).toBeNull();
});

test("what GitHub said of an allowance a moment ago is answered at once, to its own token only", async () => {
  const db = await testDb();
  let asked = 0;
  const fetcher = (async () => {
    asked++;
    const left = { remaining: 5000 - asked, limit: 5000, reset: 1 };
    return Response.json({ resources: { core: left, graphql: left } });
  }) as unknown as typeof fetch;
  const deps = { db, github: { api: "http://github.test", fetcher } };
  const [first, joined] = await Promise.all([
    allowanceOf(deps, "ghu_a"),
    allowanceOf(deps, "ghu_a"),
  ]);
  expect(first?.core.remaining).toBe(4999);
  expect(joined).toEqual(first);
  expect(await allowanceOf(deps, "ghu_a")).toEqual(first);
  expect(asked).toBe(1);
  expect((await allowanceOf(deps, "ghu_b"))?.core.remaining).toBe(4998);
});

test("a dashboard lists every connected repository, read or not, without a token", async () => {
  const db = await testDb();
  const d = await dashboardOf(
    { db, github: { api: "http://github.test" } },
    {
      user: { login: null, name: null, avatar: null },
      installations: [
        {
          id: 1,
          account: "acme",
          org: true,
          repositories: [
            {
              githubId: 1,
              name: "acme/Rocket",
              private: true,
              description: null,
              language: null,
              stars: 0,
              pushedAt: null,
            },
          ],
        },
      ],
      install: null,
    },
    null,
  );
  expect(d.repositories).toEqual([
    expect.objectContaining({
      id: "acme/rocket",
      owner: "acme",
      name: "rocket",
      private: true,
      builtAt: null,
      building: false,
    }),
  ]);
  expect(d.allowance).toBeNull();
});

test("a person's repositories join App installs, Reports they opened, public ones they committed to and pins, each tagged with where it comes from", async () => {
  const db = await testDb();
  await db.insert(schema.user).values({ id: "u1", name: "Alice", email: "a@example.com" });
  await db.insert(schema.repositories).values([
    { id: "acme/rocket", owner: "acme", name: "rocket", reportKey: "r/rocket", reportAt: 300 },
    { id: "facebook/react", owner: "facebook", name: "react", reportKey: "r/react", reportAt: 200 },
    { id: "acme/tools", owner: "acme", name: "tools", reportKey: "r/tools", reportAt: 100 },
    {
      id: "acme/secret",
      owner: "acme",
      name: "secret",
      reportKey: "r/secret",
      reportAt: 400,
      isPrivate: true,
    },
    { id: "acme/stale", owner: "acme", name: "stale", reportKey: "r/stale/b2", reportAt: 50 },
  ]);
  const person = (repoId: string, reportKey: string) => ({
    repoId,
    reportKey,
    personId: 1,
    name: "Alice",
    login: "Alice",
    commits: 3,
  });
  await db
    .insert(schema.repoPeople)
    .values([
      person("acme/tools", "r/tools"),
      person("acme/secret", "r/secret"),
      person("acme/stale", "r/stale/b1"),
    ]);
  await db.insert(schema.builds).values({
    id: "b1",
    repoId: "acme/tools",
    state: "running",
    requestedAt: Math.floor(Date.now() / 1000),
  });
  await sawRepository(db, "u1", "facebook/react");
  await pinRepository(db, "u1", "acme/tools", true);
  const mine = {
    user: { login: "alice", name: "Alice", avatar: null },
    installations: [
      {
        id: 1,
        account: "acme",
        org: true,
        repositories: [
          {
            githubId: 1,
            name: "acme/Rocket",
            private: false,
            description: null,
            language: null,
            stars: 0,
            pushedAt: null,
          },
        ],
      },
    ],
    install: null,
  };
  const listed = await repositoriesOf(db, mine, "u1");
  expect(listed.map((r) => [r.id, r.sources, r.build])).toEqual([
    ["acme/tools", ["committed", "pinned"], "running"],
    ["acme/rocket", ["installed"], null],
    ["facebook/react", ["viewed"], null],
  ]);
  expect(listed[0]).toMatchObject({ pinned: true, building: true });
  expect(listed[2]?.viewedAt).toBeGreaterThan(0);

  await pinRepository(db, "u1", "acme/tools", false);
  await pinRepository(db, "u1", "facebook/react", true);
  const again = await repositoriesOf(db, mine, "u1");
  expect(again.map((r) => [r.id, r.sources])).toEqual([
    ["facebook/react", ["viewed", "pinned"]],
    ["acme/rocket", ["installed"]],
    ["acme/tools", ["committed"]],
  ]);
  expect(
    (await dashboardOf({ db, github: { api: "http://github.test" } }, mine, null, "u1"))
      .repositories,
  ).toEqual(again);
  expect(await repositoriesOf(db, { ...mine, installations: [] }, "u2")).toEqual([
    expect.objectContaining({ id: "acme/tools", sources: ["committed"] }),
  ]);
});

test("a person pins six repositories at most, and pinning one again keeps one pin", async () => {
  const db = await testDb();
  await db.insert(schema.user).values({ id: "u1", name: "Alice", email: "a@example.com" });
  const ids = ["a/1", "a/2", "a/3", "a/4", "a/5", "a/6", "a/7"];
  await db
    .insert(schema.repositories)
    .values(ids.map((id) => ({ id, owner: "a", name: id.slice(2) })));
  for (const id of ids.slice(0, 6)) await pinRepository(db, "u1", id, true);
  await pinRepository(db, "u1", "a/6", true);
  await expect(pinRepository(db, "u1", "a/7", true)).rejects.toMatchObject({ status: 409 });
  await pinRepository(db, "u1", "a/1", false);
  await pinRepository(db, "u1", "a/7", true);
  const pinned = await db.select().from(schema.userRepositories);
  expect(
    pinned
      .filter((r) => r.pinned)
      .map((r) => r.repoId)
      .sort(),
  ).toEqual(ids.slice(1));
});

test("a connected repository is the one with its GitHub id: a renamed one keeps its Report, and one whose name another held takes nothing of that one", async () => {
  const db = await testDb();
  await db.insert(schema.user).values({ id: "u1", name: "Alice", email: "a@example.com" });
  await db.insert(schema.repositories).values([
    {
      id: "acme/rocket",
      owner: "acme",
      name: "rocket",
      githubId: 1,
      reportAt: 300,
      isPrivate: true,
    },
    {
      id: "acme/reused",
      owner: "acme",
      name: "reused",
      githubId: 2,
      reportAt: 200,
      isPrivate: true,
    },
    { id: "acme/plain", owner: "acme", name: "plain", reportAt: 100, isPrivate: true },
  ]);
  await db.insert(schema.repoEvents).values({
    id: "e1",
    repoId: "acme/reused",
    kind: "build",
    title: "Of the other repository",
    at: 1,
  });
  const connected = (githubId: number, name: string) => ({
    githubId,
    name,
    private: true,
    description: null,
    language: null,
    stars: 0,
    pushedAt: null,
  });
  const mine = {
    user: { login: "alice", name: "Alice", avatar: null },
    installations: [
      {
        id: 1,
        account: "acme",
        org: true,
        repositories: [
          connected(1, "acme/Missile"),
          connected(7, "acme/reused"),
          connected(3, "acme/plain"),
          connected(4, "acme/new"),
        ],
      },
    ],
    install: null,
  };
  const d = await dashboardOf({ db, github: { api: "http://github.test" } }, mine, null, "u1");
  expect(d.repositories.map((r) => [r.id, r.owner, r.name, r.builtAt])).toEqual([
    ["acme/rocket", "acme", "Missile", 300],
    ["acme/plain", "acme", "plain", 100],
    ["acme/new", "acme", "new", null],
  ]);
  expect(d.events).toEqual([]);
});
