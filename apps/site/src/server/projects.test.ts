import { eq } from "drizzle-orm";
import { expect, test, vi } from "vite-plus/test";
import { schema, seedIndex, type Db } from "@commitscape/server";
import { signedIn, testDeps, viewer } from "#/test/deps";
import { projectsOf, projectUse, toAsk } from "./projects";

vi.mock("./context", () => ({
  siteGitHub: vi.fn(() => ({ api: "http://github.test", token: "site token" })),
}));

const { pullRequests, repoPeople, repositories, session, user } = schema;

const DAY = 86_400;
const AT = Date.UTC(2026, 11, 20, 12) / 1000;
const sha = (n: number) => n.toString(16).padStart(40, "0");

async function repository(
  db: Db,
  name: string,
  commits: [person: number, daysAgo: number][],
  over: Partial<typeof repositories.$inferInsert> = {},
) {
  const id = `acme/${name}`;
  await db.insert(repositories).values({
    id,
    owner: "acme",
    name,
    githubId: name.length,
    status: "ok",
    factsAt: Math.floor(Date.now() / 1000),
    reportKey: `r/${name}`,
    reportAt: 300,
    pullsReadAt: 300,
    codeLines: 1000,
    ...over,
  });
  const people = [
    { id: 1, name: "Ada", login: "ada" },
    { id: 2, name: "Bo", login: "bo" },
  ];
  await db.insert(repoPeople).values(
    people
      .filter((p) => commits.some(([person]) => person === p.id))
      .map((p) => ({
        repoId: id,
        reportKey: `r/${name}`,
        personId: p.id,
        name: p.name,
        login: p.login,
        commits: commits.filter(([person]) => person === p.id).length,
        last:
          AT -
          Math.min(...commits.flatMap(([person, ago]) => (person === p.id ? [ago] : []))) * DAY,
      })),
  );
  await seedIndex(db, id, {
    anchor: AT,
    persons: people,
    files: [{ file: 1, path: "a.ts" }],
    commits: commits.map(([person, ago], i) => ({
      sha: sha(i + 1),
      at: AT - ago * DAY,
      person,
      files: [1],
      mainline: true,
    })),
  });
}

async function setUp() {
  const listed = (name: string, over = {}) => ({
    id: name.length,
    name,
    full_name: `acme/${name}`,
    private: false,
    archived: false,
    pushed_at: "2026-12-01T00:00:00Z",
    description: `The ${name}`,
    stargazers_count: 4,
    ...over,
  });
  const answers: Record<string, unknown> = {
    "/users/acme": { login: "acme", type: "Organization" },
    "/user": { login: "ada" },
    "/orgs/acme/repos": [listed("rocket"), listed("old"), listed("quiet"), listed("new")],
  };
  const fetcher = (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const found = answers[url.pathname];
    return found === undefined
      ? Response.json({}, { status: 404 })
      : Response.json(found, { status: 200 });
  }) as typeof fetch;
  const deps = await testDeps({ github: { api: "http://github.test", fetcher } });
  await deps.db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com" });
  await deps.db
    .insert(session)
    .values({ id: "s1", token: "s1", userId: "u1", expiresAt: new Date(Date.now() + 3_600_000) });
  await repository(deps.db, "rocket", [
    [1, 1],
    [1, 20],
    [1, 80],
    [2, 5],
    [2, 6],
  ]);
  await repository(deps.db, "old", [
    [2, 500],
    [2, 501],
    [1, 600],
  ]);
  await repository(deps.db, "quiet", [[1, 100]]);
  await repository(deps.db, "elsewhere", [[1, 1]], { isPrivate: true, status: "private" });
  await deps.db.insert(pullRequests).values({
    repoId: "acme/rocket",
    number: 1,
    author: "bo",
    state: "OPEN",
    title: "One",
    createdAt: 1,
    updatedAt: 1,
    additions: 1,
    deletions: 0,
  });
  return deps;
}

const me = () => signedIn({ token: async () => "ghu_ada" });

test("every project says who looks after it, whom to ask when nobody does, and its weeks", async () => {
  const deps = await setUp();
  const found = await projectsOf(deps, me(), "acme", AT);
  if (found.state !== "ok") throw new Error(found.state);
  const by = new Map(found.projects.map((p) => [p.name, p]));
  expect(by.get("rocket")).toMatchObject({
    description: "The rocket",
    lines: 1000,
    commits: 5,
    people: 2,
    open: 1,
    lastCommit: AT - DAY,
    keepers: [{ login: "ada", commits: 3 }],
    ask: null,
  });
  expect(by.get("rocket")?.weeks).toHaveLength(52);
  expect(by.get("rocket")?.weeks?.at(-1)).toBe(3);
  expect(by.get("old")).toMatchObject({
    commits: 0,
    people: 0,
    keepers: [],
    ask: { login: "bo", commits: 2, last: AT - 500 * DAY, why: "wrote_most" },
  });
  expect(by.get("new")).toMatchObject({ readAt: null, weeks: null, keepers: null, ask: null });
  expect(found.counts).toEqual({ projects: 4, read: 3, open: 1, nobody: 2, one: 1, several: 0 });
  expect(JSON.stringify(found)).not.toContain("elsewhere");
  expect(await projectsOf(deps, viewer(), "acme", AT)).toMatchObject({ state: "sign_in" });
});

test("a project that has the name of another repository the Site read shows nothing of that one", async () => {
  const deps = await setUp();
  await deps.db
    .update(repositories)
    .set({ githubId: 99, isPrivate: true })
    .where(eq(repositories.id, "acme/rocket"));
  const found = await projectsOf(deps, me(), "acme", AT);
  if (found.state !== "ok") throw new Error(found.state);
  expect(found.projects.find((p) => p.name === "rocket")).toMatchObject({
    readAt: null,
    lines: null,
    commits: null,
    weeks: null,
    open: null,
    keepers: null,
  });
});

test("who wrote the most is asked only while they still commit somewhere, else whoever changed it last", () => {
  const row = (login: string, commits: number, last: number) => ({
    id: "a/b",
    name: login,
    login,
    commits,
    recent: 0,
    last,
  });
  const people = [row("ada", 90, 10), row("bo", 5, 20)];
  expect(toAsk(people, new Set(["ada"]))).toMatchObject({ login: "ada", why: "wrote_most" });
  expect(toAsk(people, new Set())).toMatchObject({ login: "bo", why: "changed_last" });
  expect(toAsk([], new Set())).toBeNull();
});

test("which projects use another is known only among those that could be read", async () => {
  const deps = await setUp();
  const use = await projectUse(deps, me(), "acme");
  expect(use).toMatchObject({ usedBy: {}, of: 3 });
});
