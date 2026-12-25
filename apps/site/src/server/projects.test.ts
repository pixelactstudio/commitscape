import { eq } from "drizzle-orm";
import { expect, test, vi } from "vite-plus/test";
import { schema, seedIndex, type Db } from "@commitscape/server";
import { signedIn, testDeps, viewer } from "#/test/deps";
import { graphqlOf, heldBack, hub, type Hub } from "#/test/estate";
import { forgetBriefly } from "./briefly";
import { allow, PROJECTS_LIMIT } from "./limits";
import { projectsOf, projectUse, toAsk } from "./projects";

vi.mock("./context", () => ({
  siteGitHub: vi.fn(() => ({ api: "http://github.test", token: "site token" })),
}));

const { repoPeople, repositories, session, user } = schema;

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

const REPOS: Hub[] = [
  hub("rocket"),
  hub("old"),
  hub("quiet"),
  hub("new", { commits: ["Ada", "Ada", "Ada"], months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2] }),
  hub("vault", { private: true }),
];

async function setUp(repos: Hub[] = REPOS, fetcher: typeof fetch = graphqlOf(repos)) {
  const deps = await testDeps({
    github: { api: "http://github.test", fetcher },
  });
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
  return deps;
}

const me = () => signedIn({ token: async () => "ghu_ada" });

test("every project says who looks after it, whom to ask when nobody does, and its months, from a Report where there is one and from GitHub where there is not", async () => {
  const deps = await setUp();
  const found = await projectsOf(deps, me(), "acme", AT);
  if (found.state !== "ok") throw new Error(found.state);
  const by = new Map(found.projects.map((p) => [p.name, p]));
  expect(by.get("rocket")).toMatchObject({
    description: "The rocket",
    lines: 1000,
    commits: 5,
    commits90: 5,
    people: 2,
    open: 2,
    sizeKb: 1_200,
    from: "report",
    lastCommit: AT - DAY,
    keepers: [{ login: "ada", commits: 3 }],
    ask: null,
  });
  expect(by.get("rocket")?.weeks).toHaveLength(52);
  expect(by.get("rocket")?.weeks?.at(-1)).toBe(3);
  expect(by.get("rocket")?.months).toHaveLength(12);
  expect(by.get("rocket")?.months?.reduce((a, b) => a + b, 0)).toBe(5);
  expect(by.get("old")).toMatchObject({
    commits: 0,
    people: 0,
    keepers: [],
    ask: { login: "bo", commits: 2, last: AT - 500 * DAY, why: "wrote_most" },
  });
  expect(by.get("new")).toMatchObject({
    readAt: null,
    weeks: null,
    from: "github",
    commits: 3,
    commits90: 3,
    languages: [{ name: "Rust", bytes: 900 }],
    keepers: [{ login: "ada", commits: 3 }],
    ask: null,
  });
  expect(by.get("vault")).toMatchObject({
    private: true,
    keepers: [],
    readable: "app",
    ask: { login: "ada", why: "changed_last" },
  });
  expect(found.counts).toEqual({ projects: 5, read: 3, open: 10, nobody: 3, one: 2, several: 0 });
  expect(JSON.stringify(found)).not.toContain("elsewhere");
  expect(await projectsOf(deps, viewer(), "acme", AT)).toMatchObject({ state: "sign_in" });
});

test("a private project the App is installed on can be read, one it is not installed on says so", async () => {
  const deps = await setUp();
  const before = await projectsOf(deps, me(), "acme", AT);
  if (before.state !== "ok") throw new Error(before.state);
  expect(before.app).toEqual({
    configured: false,
    install: null,
    manage: null,
    installed: false,
    covers: null,
    owners: "https://github.com/orgs/acme/people",
  });
  await deps.db.insert(repositories).values({
    id: "acme/vault",
    owner: "acme",
    name: "vault",
    githubId: 5,
    status: "private",
    isPrivate: true,
    installationId: 77,
  });
  const after = await projectsOf(deps, me(), "acme", AT);
  if (after.state !== "ok") throw new Error(after.state);
  expect(after.projects.find((p) => p.name === "vault")?.readable).toBe("yes");
});

test("a project nobody looks after says which bot changes it, when a bot changed it three times or more", async () => {
  const bot = "buildbot-x[bot]";
  const deps = await setUp([
    hub("robotic", { commits: [bot, bot, bot, "Ada"] }),
    hub("twice", { commits: [bot, bot] }),
    hub("staffed", { commits: ["Ada", "Ada", "Ada", bot, bot, bot] }),
  ]);
  const found = await projectsOf(deps, me(), "acme", AT);
  if (found.state !== "ok") throw new Error(found.state);
  const by = new Map(found.projects.map((p) => [p.name, p]));
  expect(by.get("robotic")).toMatchObject({ keepers: [], bot: { name: "buildbot-x", commits: 3 } });
  expect(by.get("twice")).toMatchObject({ keepers: [], bot: null });
  expect(by.get("staffed")).toMatchObject({ keepers: [{ login: "ada" }], bot: null });
});

test("a view of what is open lists only those repositories, never a private one, and counts only them", async () => {
  const deps = await setUp();
  const found = await projectsOf(
    deps,
    me(),
    "acme",
    AT,
    new Set(["acme/rocket", "acme/old", "acme/vault"]),
  );
  if (found.state !== "ok") throw new Error(found.state);
  expect(found.projects.map((p) => p.name).sort()).toEqual(["old", "rocket"]);
  expect(found.counts.projects).toBe(2);
  expect(found.app).toBeNull();
  expect(JSON.stringify(found)).not.toContain("vault");
});

const seeing = (repos: Hub[], sees: boolean) => {
  const estate = graphqlOf(repos);
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.pathname === "/graphql") return estate(input, init);
    return sees ? Response.json({ id: "vault".length }) : Response.json({}, { status: 404 });
  }) as typeof fetch;
};

test("a private project with a Report is listed, and counted in what projects use, only while GitHub still shows it to the reader", async () => {
  for (const sees of [true, false]) {
    const deps = await setUp(REPOS, seeing(REPOS, sees));
    await repository(
      deps.db,
      "vault",
      [
        [1, 1],
        [1, 2],
        [1, 3],
      ],
      { isPrivate: true },
    );
    const found = await projectsOf(deps, me(), "acme", AT);
    if (found.state !== "ok") throw new Error(found.state);
    expect(found.projects.some((p) => p.name === "vault")).toBe(sees);
    expect(found.counts.projects).toBe(sees ? 5 : 4);
    if (!sees) expect(JSON.stringify(found)).not.toContain("vault");
    const use = await projectUse(deps, me(), "acme", null, AT);
    expect(use).toMatchObject({ of: sees ? 4 : 3 });
  }
});

test("the same reader asking again within seconds is answered without reading the Reports again", async () => {
  const deps = await setUp();
  const execute = vi.spyOn(deps.db, "execute");
  await projectsOf(deps, me(), "acme", AT);
  const once = execute.mock.calls.length;
  expect(once).toBeGreaterThan(0);
  await projectsOf(deps, me(), "acme", AT);
  expect(execute.mock.calls.length).toBe(once);
  forgetBriefly(deps.db);
  await projectsOf(deps, me(), "acme", AT);
  expect(execute.mock.calls.length).toBe(once * 2);
});

test("a reader who asks for the page more than three hundred times a minute is told to wait", async () => {
  const deps = await setUp();
  for (let i = 0; i < PROJECTS_LIMIT.max; i++) await allow(deps.db, PROJECTS_LIMIT, "user:u1");
  await expect(projectsOf(deps, me(), "acme", AT)).rejects.toMatchObject({ status: 429 });
  await expect(projectUse(deps, me(), "acme", null, AT)).rejects.toMatchObject({ status: 429 });
});

test("while GitHub is still being read it says how far, and a signed-out visitor is asked to sign in", async () => {
  const { fetcher, go } = heldBack(graphqlOf(REPOS));
  const deps = await setUp(REPOS, fetcher);
  const waiting = await projectsOf(deps, me(), "acme", AT, null, 0);
  expect(waiting).toEqual({ state: "reading", owner: "acme", done: 0, of: 0 });
  go();
  expect(await projectsOf(deps, me(), "acme", AT)).toMatchObject({
    state: "ok",
    counts: { projects: 5 },
  });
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
    weeks: null,
    from: "github",
    keepers: [],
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

test("which projects use another is known only among those that could be read, and once the account is read", async () => {
  const { fetcher, go } = heldBack(graphqlOf(REPOS));
  const deps = await setUp(REPOS, fetcher);
  expect(await projectUse(deps, me(), "acme", null, AT)).toEqual({
    usedBy: {},
    advisories: {},
    read: 0,
    of: 0,
  });
  go();
  await projectsOf(deps, me(), "acme", AT);
  expect(await projectUse(deps, me(), "acme", null, AT)).toMatchObject({ usedBy: {}, of: 3 });
});
