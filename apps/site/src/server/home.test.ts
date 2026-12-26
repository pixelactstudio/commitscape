import { eq, like } from "drizzle-orm";
import { describe, expect, test } from "vite-plus/test";
import type { NeedItem } from "@commitscape/data";
import { noteClosed, now, schema, seedIndex, type Db } from "@commitscape/server";
import { testDb } from "#/test/deps";
import { chooseRepositories, repositoriesOf } from "./dashboard";
import {
  followedOf,
  keepNeeds,
  keptNeeds,
  latelyIn,
  markNeed,
  marksOf,
  MARKS_KEPT,
  myRepositories,
  visitOf,
  withCommits,
} from "./home";
import type { Mine } from "./me";

const {
  doneNeeds,
  githubReleases,
  indexCommits,
  pullRequests,
  pullReviews,
  repoEvents,
  repoPeople,
  repositories,
  user,
  userRepositories,
} = schema;

const DAY = 86_400;
const AT = Date.UTC(2026, 11, 20, 12) / 1000;
const sha = (n: number) => n.toString(16).padStart(40, "0");

const installed = (...names: [string, boolean][]): Mine => ({
  user: { login: "Ada", name: "Ada", avatar: null },
  installations: [
    {
      id: 1,
      account: "acme",
      org: true,
      repositories: names.map(([name, isPrivate]) => ({
        githubId: null,
        name,
        private: isPrivate,
        description: null,
        language: null,
        stars: 0,
        pushedAt: null,
      })),
    },
  ],
  install: null,
});

async function seeded(): Promise<Db> {
  const db = await testDb();
  await db.insert(user).values([
    { id: "u1", name: "Ada", email: "ada@example.com" },
    { id: "u2", name: "Bo", email: "bo@example.com" },
  ]);
  await db.insert(repositories).values(
    ["rocket", "secret", "dust"].map((name) => ({
      id: `acme/${name}`,
      owner: "acme",
      name,
      isPrivate: name === "secret",
      status: name === "secret" ? "private" : "ok",
      reportKey: `r/${name}`,
      reportAt: 300,
      pullsReadAt: name === "dust" ? null : 300,
    })),
  );
  for (const name of ["rocket", "secret"]) {
    await db.insert(repoPeople).values([
      {
        repoId: `acme/${name}`,
        reportKey: `r/${name}`,
        personId: 1,
        name: "Ada",
        login: "Ada",
        commits: 3,
        first: AT - 300 * DAY,
      },
      {
        repoId: `acme/${name}`,
        reportKey: `r/${name}`,
        personId: 2,
        name: "Bo",
        login: "bo",
        commits: 1,
        first: AT - 2 * DAY,
      },
    ]);
    await seedIndex(db, `acme/${name}`, {
      anchor: AT,
      persons: [
        { id: 1, name: "Ada", login: "Ada" },
        { id: 2, name: "Bo", login: "bo" },
        { id: 3, name: "robot", bot: true },
      ],
      files: [{ file: 1, path: "a.ts" }],
      commits: [
        { sha: sha(1), at: AT - 300 * DAY, person: 1, files: [1], mainline: true },
        { sha: sha(2), at: AT - 2 * DAY, person: 1, files: [1], mainline: true },
        { sha: sha(3), at: AT - 2 * DAY, person: 2, files: [1], mainline: true },
        { sha: sha(4), at: AT - DAY, person: 1, files: [1], mainline: true, merge: true },
        { sha: sha(5), at: AT - DAY, person: 3, files: [1], mainline: true },
        { sha: sha(6), at: AT - DAY, person: 1, files: [1] },
      ],
    });
  }
  return db;
}

describe("a person's repositories", () => {
  test("carry a year of days and of theirs, the last week, and what is open", async () => {
    const db = await seeded();
    await db.insert(pullRequests).values([
      {
        repoId: "acme/rocket",
        number: 1,
        author: "bo",
        state: "OPEN",
        title: "One",
        createdAt: AT - DAY,
        updatedAt: AT - DAY,
        additions: 1,
        deletions: 0,
        asked: [{ login: "ada", at: null }],
      },
    ]);
    const mine = await myRepositories(
      db,
      installed(["acme/rocket", false], ["acme/new", true]),
      "u1",
      AT,
    );
    const rocket = mine.repositories.find((r) => r.id === "acme/rocket");
    expect(rocket).toMatchObject({
      state: "ready",
      followed: true,
      commits: 4,
      yourCommits: 2,
      lastCommit: AT - 2 * DAY,
      open: 1,
      waiting: 1,
      week: {
        commits: 3,
        bots: 1,
        people: 2,
        newcomers: 1,
        opened: 1,
        merged: 0,
        reviews: 0,
        releases: 0,
      },
    });
    expect(rocket?.days).toHaveLength(365);
    expect(rocket?.days?.at(-3)).toBe(2);
    expect(rocket?.yours?.at(-3)).toBe(1);
    expect(mine.firstDay).toBe(Math.floor(AT / DAY) - 364);
    expect(mine.repositories.find((r) => r.id === "acme/new")).toMatchObject({
      state: "unread",
      followed: false,
      days: null,
      week: null,
      open: null,
    });
  });

  test("still name the last commit of one that has been quiet for over a year", async () => {
    const db = await seeded();
    const later = AT + 700 * DAY;
    const mine = await myRepositories(db, installed(["acme/rocket", false]), "u1", later);
    expect(mine.repositories.find((r) => r.id === "acme/rocket")).toMatchObject({
      state: "ready",
      commits: 0,
      lastCommit: AT - 2 * DAY,
    });
  });

  test("are all read, however many there are", async () => {
    const db = await seeded();
    const names = Array.from({ length: 120 }, (_, i) => `many${i}`);
    await db.insert(repositories).values(
      names.map((name) => ({
        id: `acme/${name}`,
        owner: "acme",
        name,
        status: "ok",
        reportKey: `r/${name}`,
        reportAt: 300,
      })),
    );
    await seedIndex(db, "acme/many0", {
      anchor: AT,
      persons: [{ id: 1, name: "Ada", login: "Ada" }],
      files: [{ file: 1, path: "a.ts" }],
      commits: [{ sha: sha(1), at: AT - DAY, person: 1, files: [1], mainline: true }],
    });
    const [index] = await db
      .select({ si: repositories.indexId })
      .from(repositories)
      .where(eq(repositories.id, "acme/many0"));
    await db
      .update(repositories)
      .set({ indexId: index?.si })
      .where(like(repositories.id, "acme/many%"));
    const mine = await myRepositories(
      db,
      installed(...names.map((name): [string, boolean] => [`acme/${name}`, false])),
      "u1",
      AT,
    );
    const read = mine.repositories.filter((r) => names.includes(r.name));
    expect(read).toHaveLength(names.length);
    expect(read.every((r) => r.lastCommit === AT - DAY && r.week?.commits === 1)).toBe(true);
  });

  test("place a commit on the day it landed, however long before that it was written", async () => {
    const db = await seeded();
    await db.update(indexCommits).set({ authorDelta: -40 * DAY });
    const mine = await myRepositories(db, installed(["acme/rocket", false]), "u1", AT);
    const rocket = mine.repositories.find((r) => r.id === "acme/rocket");
    expect([rocket?.days?.at(-3), rocket?.yours?.at(-3)]).toEqual([2, 1]);
  });

  test("never hold a private repository GitHub no longer lists for them, however often they opened or pinned it", async () => {
    const db = await seeded();
    await db.insert(userRepositories).values({
      userId: "u1",
      repoId: "acme/secret",
      viewedAt: AT,
      pinned: true,
      followed: true,
    });
    const without = await repositoriesOf(db, installed(), "u1");
    expect(without.map((r) => r.id)).toEqual(["acme/rocket"]);
    const listed = await repositoriesOf(db, installed(["acme/secret", true]), "u1");
    expect(listed.map((r) => r.id)).toContain("acme/secret");
  });

  test("name one GitHub no longer shows as gone, with nothing of what was in it", async () => {
    const db = await seeded();
    await db.insert(userRepositories).values({ userId: "u1", repoId: "acme/rocket", viewedAt: AT });
    await db
      .update(repositories)
      .set({ status: "not_found", isPrivate: true })
      .where(eq(repositories.id, "acme/rocket"));
    const mine = await myRepositories(db, installed(), "u1", AT);
    expect(mine.repositories).toMatchObject([
      { id: "acme/rocket", state: "gone", followed: false, days: null, week: null, open: null },
    ]);
  });

  test("are followed as they work in them until they choose, and never when left out", async () => {
    const db = await seeded();
    const mine = installed(["acme/rocket", false], ["acme/new", true]);
    const ids = async () => [...followedOf(await repositoriesOf(db, mine, "u1")).ids];
    expect(await ids()).toEqual(["acme/rocket"]);
    await chooseRepositories(
      db,
      "u1",
      [
        { id: "acme/new", followed: true },
        { id: "acme/rocket", followed: false },
      ],
      mine,
    );
    expect(await ids()).toEqual(["acme/new"]);
    const [row] = (await db.select().from(repositories)).filter((r) => r.id === "acme/new");
    expect(row).toMatchObject({ isPrivate: true, status: "private", factsAt: null });
    await chooseRepositories(db, "u1", [{ id: "acme/new", left: true }], mine);
    expect(await ids()).toEqual([]);
  });
});

test("a mark is one person's own, and taking it back forgets it", async () => {
  const db = await seeded();
  await markNeed(db, "u1", "review:acme/rocket#1", true, 50);
  await markNeed(db, "u1", "review:acme/rocket#1", true, 60);
  expect(await marksOf(db, "u1")).toEqual(new Map([["review:acme/rocket#1", 60]]));
  expect((await marksOf(db, "u2")).size).toBe(0);
  await markNeed(db, "u1", "review:acme/rocket#1", false);
  expect((await marksOf(db, "u1")).size).toBe(0);
});

test("only a person's newest marks are kept, however many they send", async () => {
  const db = await seeded();
  await db
    .insert(doneNeeds)
    .values(
      Array.from({ length: MARKS_KEPT }, (_, i) => ({ userId: "u1", key: `k${i}`, at: 100 + i })),
    );
  await markNeed(db, "u2", "theirs", true, 1);
  await markNeed(db, "u1", "new", true, 5000);
  const marks = await marksOf(db, "u1");
  expect([marks.size, marks.has("new"), marks.has("k0"), marks.has("k1")]).toEqual([
    MARKS_KEPT,
    true,
    false,
    true,
  ]);
  expect((await marksOf(db, "u2")).size).toBe(1);
});

test("a visit remembers the one before it until half an hour away starts the next", async () => {
  const db = await seeded();
  expect(await visitOf(db, "u1", AT)).toEqual({ since: AT - 7 * DAY, first: true });
  expect((await visitOf(db, "u1", AT + 600)).first).toBe(true);
  expect(await visitOf(db, "u1", AT + 4000)).toEqual({ since: AT + 600, first: false });
  expect(await visitOf(db, "u1", AT + 4100)).toEqual({ since: AT + 600, first: false });
});

test("what happened since then comes only from the repositories asked for, newest first, without bots", async () => {
  const db = await seeded();
  const pull = (repoId: string, number: number, over = {}) => ({
    repoId,
    number,
    author: "bo",
    state: "OPEN",
    title: `T${number}`,
    createdAt: AT - 100,
    updatedAt: AT - 100,
    additions: 1,
    deletions: 0,
    ...over,
  });
  await db
    .insert(pullRequests)
    .values([
      pull("acme/rocket", 1),
      pull("acme/rocket", 2, { createdAt: 5, state: "MERGED", mergedAt: AT - 50, author: "ada" }),
      pull("acme/rocket", 3, { author: "renovate[bot]" }),
      pull("acme/rocket", 4, { createdAt: 5 }),
      pull("acme/secret", 9),
    ]);
  await db.insert(pullReviews).values({
    repoId: "acme/rocket",
    number: 4,
    reviewer: "ada",
    reviews: 1,
    firstAt: AT - 80,
    lastAt: AT - 70,
    state: "approved",
  });
  await db.insert(githubReleases).values({
    repoId: "acme/rocket",
    tag: "v2",
    name: "",
    prerelease: false,
    publishedAt: AT - 20,
    url: "https://github.com/acme/rocket/releases/v2",
  });
  await db.insert(repoEvents).values([
    {
      id: "e1",
      repoId: "acme/rocket",
      kind: "push",
      actor: "bo",
      title: "go",
      count: 4,
      at: AT - 10,
    },
    { id: "e2", repoId: "acme/rocket", kind: "star", actor: "cy", at: AT - 5 },
  ]);
  const lately = await latelyIn(db, ["acme/rocket"], "Ada", { since: AT - DAY, first: false }, AT);
  expect(lately.events.map((e) => [e.kind, e.number, e.who, e.yours])).toEqual([
    ["push", null, "bo", false],
    ["release", null, null, false],
    ["merged", 2, "ada", true],
    ["approved", 4, "ada", true],
    ["opened", 1, "bo", false],
  ]);
  expect(lately.events[1]).toMatchObject({ title: "v2", tag: "v2", count: null });
  expect(lately.events[4]?.url).toBe("https://github.com/acme/rocket/pull/1");
  expect(lately.totals).toEqual({ opened: 1, merged: 1, reviews: 1, releases: 1 });
  expect(JSON.stringify(lately)).not.toContain("secret");
  expect((await latelyIn(db, [], "ada", { since: 0, first: true }, AT)).events).toEqual([]);
  const asked: string[] = [];
  const counted = await withCommits(lately, "Ada", async (repo, tag) => {
    asked.push(`${repo} ${tag}`);
    return {
      commits: 9,
      people: [
        { person: { login: null }, commits: 5 },
        { person: { login: "ada" }, commits: 4 },
      ],
    };
  });
  expect(asked).toEqual(["acme/rocket v2"]);
  expect(counted.events[1]).toMatchObject({ kind: "release", count: 9, yourCommits: 4 });
  expect(counted.events[0]).toEqual(lately.events[0]);
  for (const answer of [
    async () => null,
    async () => Promise.reject(new Error("no Report")),
    () => new Promise(() => undefined),
  ])
    expect((await withCommits(lately, "ada", answer, 20)).events).toEqual(lately.events);
});

describe("the last list of what waits", () => {
  const waits = (name: string, isPrivate?: boolean): NeedItem => ({
    kind: "review",
    key: `review:${name}#1`,
    repo: name,
    ...(isPrivate === undefined ? {} : { private: isPrivate }),
    number: 1,
    title: `Title in ${name}`,
    url: "u",
    who: "bo",
    at: 5,
    files: null,
    additions: null,
    deletions: null,
    checks: null,
    approvers: [],
  });
  const shown = async (db: Db, mine: Mine) =>
    (await keptNeeds(db, "u1", await repositoriesOf(db, mine, "u1")))?.items.map((i) => i.repo);

  test("holds a private repository only while GitHub lists it for them, and one nobody said was public never", async () => {
    const db = await seeded();
    const list = [waits("Acme/Secret", true), waits("acme/rocket", false), waits("else/where")];
    await keepNeeds(db, "u1", list, now());
    expect(await shown(db, installed(["acme/secret", true]))).toEqual([
      "Acme/Secret",
      "acme/rocket",
    ]);
    expect(await shown(db, installed())).toEqual(["acme/rocket"]);
  });

  test("loses a public repository that closed since it was read, known to the Site or not", async () => {
    const db = await seeded();
    const list = [
      waits("acme/rocket", false),
      waits("else/where", false),
      waits("other/one", false),
    ];
    await keepNeeds(db, "u1", list, now() - 10);
    await db
      .update(repositories)
      .set({ isPrivate: true, status: "private" })
      .where(eq(repositories.id, "acme/rocket"));
    await noteClosed(db, [{ name: "else/where" }]);
    expect(await shown(db, installed())).toEqual(["other/one"]);
    expect(await shown(db, installed(["acme/rocket", true]))).toEqual(["acme/rocket", "other/one"]);
  });
});
