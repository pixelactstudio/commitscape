import { gzipSync } from "node:zlib";
import { describe, expect, test, vi } from "vite-plus/test";
import { now, reportPrefix, schema, storeReport } from "@commitscape/server";
import { signedIn, testDeps, viewer as anyone } from "#/test/deps";
import { siteGitHub } from "./context";
import { allow, ORG_LIMIT } from "./limits";
import { ORG_PAGE, orgOf, readAll, viewerOrgs } from "./org";

vi.mock("./context", () => ({
  siteGitHub: vi.fn(() => ({ api: "http://github.test", token: "site token" })),
}));

const { repositories, session, user } = schema;

const VIEWER_TOKEN = "ghu_ada";

type Answer = { status?: number; body: unknown };

function fakeFetcher(answers: Record<string, Answer | unknown>) {
  const asked: { path: string; auth: string | null }[] = [];
  const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const path = `${url.pathname}${url.search}`;
    const headers = new Headers(init?.headers);
    asked.push({ path, auth: headers.get("authorization") });
    const found = answers[path] ?? answers[url.pathname];
    if (found === undefined) return Response.json({ message: "Not Found" }, { status: 404 });
    const answer =
      typeof found === "object" && found !== null && "body" in found
        ? (found as Answer)
        : { body: found };
    return Response.json(answer.body, { status: answer.status ?? 200 });
  };
  return { asked, fetcher: fetcher as typeof fetch };
}

const listed = (owner: string, name: string, extra: Record<string, unknown> = {}) => ({
  name,
  full_name: `${owner}/${name}`,
  private: false,
  archived: false,
  pushed_at: "2025-11-30T12:00:00Z",
  ...extra,
});

async function setUp(answers: Record<string, unknown>) {
  const github = fakeFetcher(answers);
  const deps = await testDeps({
    github: { api: "http://github.test", token: "site token", fetcher: github.fetcher },
  });
  await deps.db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com" });
  await deps.db
    .insert(session)
    .values({ id: "s1", token: "s1", userId: "u1", expiresAt: new Date(Date.now() + 3_600_000) });
  return { deps, github };
}

const viewer = () => signedIn({ token: async () => VIEWER_TOKEN });

const vitals = {
  anchor: 1_764_547_200,
  status: "active",
  last_commit: 1_764_500_000,
  maintainers: [],
  bus_factor: 2,
};

const people = (n: number) => ({
  window: "90d",
  people: Array.from({ length: n }, (_, i) => ({
    person: { id: i, name: `P${i}`, login: null, colour: 0 },
    commits: n - i,
    active_days: 1,
    first: 0,
    last: 0,
    lines_added: null,
    lines_removed: null,
    areas: 1,
    identities: 1,
  })),
  bots: [],
  suspects: [],
});

async function built(
  deps: Awaited<ReturnType<typeof setUp>>["deps"],
  id: string,
  extra: Partial<typeof repositories.$inferInsert> = {},
  data: Record<string, unknown> = {},
) {
  const [owner = "", name = ""] = id.split("/");
  const reportKey = reportPrefix(id, "b1");
  await deps.db
    .insert(repositories)
    .values({
      id,
      owner,
      name,
      status: "ok",
      githubId: id.length,
      reportKey,
      reportAt: now() - 60,
      factsAt: now(),
      ...extra,
    });
  const meta = {
    name: id,
    windows: ["90d", "1y"],
    window: "90d",
    anchor: 0,
    history: "full",
    lines: "counted",
    avatars: false,
  };
  await storeReport(
    deps.storage,
    reportKey,
    gzipSync(
      JSON.stringify({
        meta,
        data: { "/api/vitals?": vitals, "/api/people?window=90d": people(60), ...data },
      }),
    ),
  );
}

describe("an organisation's overview on the Site", () => {
  test("lists every page of an organisation's repositories, up to a short last page", async () => {
    const first = Array.from({ length: ORG_PAGE }, (_, i) => listed("acme", `r${i}`));
    const { deps, github } = await setUp({
      "/users/acme": { login: "acme", type: "Organization" },
      "/user": { login: "ada" },
      "/orgs/acme/repos?type=all&sort=pushed&per_page=100&page=1": first,
      "/orgs/acme/repos?type=all&sort=pushed&per_page=100&page=2": [listed("acme", "last")],
    });
    const found = await orgOf(deps, viewer(), "acme");
    expect(found.state).toBe("ok");
    if (found.state !== "ok") return;
    expect(found.kind).toBe("organization");
    expect(found.more).toBe(false);
    expect(found.org.rows).toHaveLength(ORG_PAGE + 1);
    expect(found.org.rows.at(-1)).toMatchObject({
      name: "last",
      remote: "acme/last",
      built: false,
      vitals: null,
      pushed_at: 1_764_504_000,
    });
    expect(
      github.asked.filter((a) => a.path.startsWith("/orgs/")).map((a) => a.path.split("page=")[2]),
    ).toEqual(["1", "2"]);
  });

  test("a user's own repositories are asked as theirs, another user's as that user's", async () => {
    const { deps, github } = await setUp({
      "/users/ada": { login: "ada", type: "User" },
      "/users/bob": { login: "bob", type: "User" },
      "/user": { login: "Ada" },
      "/user/repos?affiliation=owner&sort=pushed&per_page=100&page=1": [
        listed("ada", "diary", { private: true }),
      ],
      "/users/bob/repos?type=owner&sort=pushed&per_page=100&page=1": [listed("bob", "tools")],
    });
    const own = await orgOf(deps, viewer(), "ada");
    expect(own).toMatchObject({ state: "ok", kind: "user", mine: true });
    expect(own.state === "ok" && own.org.rows.map((r) => [r.remote, r.private])).toEqual([
      ["ada/diary", true],
    ]);
    const other = await orgOf(deps, viewer(), "bob");
    expect(other).toMatchObject({ state: "ok", kind: "user", mine: false });
    expect(other.state === "ok" && other.org.rows.map((r) => r.remote)).toEqual(["bob/tools"]);
    expect(github.asked.some((a) => a.path.startsWith("/orgs/"))).toBe(false);
  });

  test("with no session, no token or a token GitHub refuses, the viewer is asked to sign in again", async () => {
    const { deps, github } = await setUp({
      "/users/acme": { status: 401, body: { message: "Bad credentials" } },
      "/user": { status: 401, body: {} },
    });
    expect(await orgOf(deps, signedIn({ token: async () => null }), "acme")).toMatchObject({
      state: "sign_in",
    });
    expect(await orgOf(deps, signedIn({ session: async () => null }), "acme")).toMatchObject({
      state: "sign_in",
    });
    expect(github.asked).toEqual([]);
    expect(await orgOf(deps, viewer(), "acme")).toMatchObject({ state: "sign_in" });
    expect(await viewerOrgs(deps, signedIn({ token: async () => null }))).toMatchObject({
      state: "sign_in",
    });
  });

  test("a built repository brings its Vitals and 50 people; a private one the viewer cannot see stays without them", async () => {
    const { deps } = await setUp({
      "/users/acme": { login: "acme", type: "Organization" },
      "/user": { login: "ada" },
      "/orgs/acme/repos?type=all&sort=pushed&per_page=100&page=1": [
        listed("acme", "rocket"),
        listed("acme", "secret", { private: true }),
        listed("acme", "fresh"),
      ],
    });
    await built(deps, "acme/rocket");
    await built(deps, "acme/secret", { status: "private", isPrivate: true, installationId: 42 });
    const found = await orgOf(deps, viewer(), "acme");
    if (found.state !== "ok") throw new Error(found.state);
    const [rocket, secret, fresh] = found.org.rows;
    expect(rocket).toMatchObject({ built: true, vitals });
    expect(rocket?.people).toHaveLength(50);
    expect(rocket?.people[0]).toEqual({
      person: { id: 0, name: "P0", login: null, colour: 0 },
      commits: 60,
    });
    expect(secret).toMatchObject({
      name: "secret",
      private: true,
      built: true,
      vitals: null,
      people: [],
    });
    expect(fresh).toMatchObject({ built: false, vitals: null });
  });

  test("GitHub is asked only with the viewer's token, never the Site's", async () => {
    const { deps, github } = await setUp({
      "/users/acme": { login: "acme", type: "Organization" },
      "/user": { login: "ada" },
      "/user/orgs?per_page=100": [{ login: "acme", avatar_url: "https://avatars.test/acme" }],
      "/orgs/acme/repos?type=all&sort=pushed&per_page=100&page=1": [
        listed("acme", "rocket"),
        listed("acme", "secret", { private: true }),
      ],
    });
    await built(deps, "acme/rocket");
    await built(deps, "acme/secret", { status: "private", isPrivate: true, installationId: 42 });
    await orgOf(deps, viewer(), "acme");
    expect(await viewerOrgs(deps, viewer())).toEqual({
      state: "ok",
      orgs: [{ login: "acme", avatar: "https://avatars.test/acme" }],
    });
    expect(github.asked.length).toBeGreaterThan(3);
    expect(new Set(github.asked.map((a) => a.auth))).toEqual(new Set([`Bearer ${VIEWER_TOKEN}`]));
    expect(siteGitHub).not.toHaveBeenCalled();
  });

  test("one viewer's listing is never served to another, even from the cache", async () => {
    const asked: string[] = [];
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      const auth = new Headers(init?.headers).get("authorization");
      asked.push(`${auth} ${url.pathname}`);
      if (url.pathname === "/users/acme")
        return Response.json({ login: "acme", type: "Organization" });
      if (url.pathname === "/user")
        return Response.json({ login: auth === `Bearer ${VIEWER_TOKEN}` ? "ada" : "bob" });
      const repos =
        auth === `Bearer ${VIEWER_TOKEN}`
          ? [listed("acme", "rocket"), listed("acme", "vault", { private: true })]
          : [listed("acme", "rocket")];
      return Response.json(repos);
    }) as typeof fetch;
    const deps = await testDeps({
      github: { api: "http://github.test", token: "site token", fetcher },
    });
    await deps.db.insert(user).values([
      { id: "u1", name: "Ada", email: "ada@example.com" },
      { id: "u2", name: "Bob", email: "bob@example.com" },
    ]);
    const bob = anyone({
      session: async () => ({ id: "s2", userId: "u2" }),
      token: async () => "ghu_bob",
    });
    const ada = await orgOf(deps, viewer(), "acme");
    expect(ada.state === "ok" && ada.org.rows.map((r) => r.name)).toEqual(["rocket", "vault"]);
    const seen = await orgOf(deps, bob, "acme");
    expect(seen.state === "ok" && seen.org.rows.map((r) => r.name)).toEqual(["rocket"]);
    expect(asked.filter((a) => a.endsWith("/orgs/acme/repos"))).toEqual([
      `Bearer ${VIEWER_TOKEN} /orgs/acme/repos`,
      "Bearer ghu_bob /orgs/acme/repos",
    ]);
  });

  test("an old Report's facts are not asked of GitHub again from the overview", async () => {
    const { deps, github } = await setUp({
      "/users/acme": { login: "acme", type: "Organization" },
      "/user": { login: "ada" },
      "/orgs/acme/repos?type=all&sort=pushed&per_page=100&page=1": [listed("acme", "rocket")],
    });
    await built(deps, "acme/rocket", { factsAt: now() - 86_400 });
    const found = await orgOf(deps, viewer(), "acme");
    expect(found.state === "ok" && found.org.rows[0]?.vitals).toEqual(vitals);
    expect(github.asked.some((a) => a.path.startsWith("/repos/"))).toBe(false);
  });

  test("Worth a look names a Quiet repository resting on a Gone holder with pull requests waiting, and which repositories are building", async () => {
    const { deps } = await setUp({
      "/users/acme": { login: "acme", type: "Organization" },
      "/user": { login: "ada" },
      "/orgs/acme/repos?type=all&sort=pushed&per_page=100&page=1": [
        listed("acme", "probe", { language: "Rust" }),
        listed("acme", "fuel"),
        listed("acme", "fresh"),
      ],
    });
    const at = now();
    const quiet = { ...vitals, status: "quiet", bus_factor: 1, last_commit: at - 200 * 86_400 };
    const year = {
      ...people(2),
      bus_factor: {
        line: 0.5,
        commits: 9,
        held: 9,
        people: [{ person: { id: 0, name: "P0", login: null, colour: 0 }, commits: 2 }],
      },
    };
    year.people[0] = {
      ...year.people[0],
      state: "gone",
      last_commit: at - 400 * 86_400,
    } as (typeof year.people)[number];
    await built(deps, "acme/probe", {}, { "/api/vitals?": quiet, "/api/people?window=1y": year });
    await built(deps, "acme/fuel");
    await deps.db
      .insert(schema.repositories)
      .values({
        id: "acme/fresh",
        owner: "acme",
        name: "fresh",
        status: "ok",
        githubId: 3,
        factsAt: at,
      });
    await deps.db
      .insert(schema.builds)
      .values({ id: "b-fresh", repoId: "acme/fresh", state: "queued", requestedAt: at });
    await deps.db.insert(schema.pullRequests).values([
      {
        repoId: "acme/probe",
        number: 1,
        state: "OPEN",
        title: "a",
        createdAt: at - 30 * 86_400,
        updatedAt: at,
        additions: 1,
        deletions: 0,
      },
      {
        repoId: "acme/probe",
        number: 2,
        state: "OPEN",
        title: "b",
        createdAt: at - 3 * 86_400,
        updatedAt: at,
        additions: 1,
        deletions: 0,
      },
      {
        repoId: "acme/probe",
        number: 3,
        state: "MERGED",
        title: "c",
        createdAt: at - 90 * 86_400,
        updatedAt: at,
        additions: 1,
        deletions: 0,
      },
    ]);
    const found = await orgOf(deps, viewer(), "acme");
    if (found.state !== "ok") throw new Error(found.state);
    expect(found.languages).toEqual({
      "acme/probe": "Rust",
      "acme/fuel": null,
      "acme/fresh": null,
    });
    expect(found.building).toEqual(["acme/fresh"]);
    expect(found.worth?.map((f) => [f.kind, f.repo, f.screen])).toEqual([
      ["holder_gone", "acme/probe", "people"],
      ["waiting_pulls", "acme/probe", "pulls"],
    ]);
    expect(found.worth?.[1]?.title).toBe("probe has 2 open pull requests");
    expect(found.worth?.[1]?.why).toMatch(/the oldest waits 30 days\.$/);
  });

  test("each person may ask for 60 overviews an hour", async () => {
    const { deps, github } = await setUp({});
    for (let i = 0; i < ORG_LIMIT.max; i++) await allow(deps.db, ORG_LIMIT, "user:u1");
    await expect(orgOf(deps, viewer(), "acme")).rejects.toMatchObject({ status: 429 });
    expect(github.asked).toEqual([]);
  });

  test("Read all asks a Build of each unread repository and names the private ones the GitHub App cannot read", async () => {
    const { deps } = await setUp({
      "/users/acme": { login: "acme", type: "Organization" },
      "/user": { login: "ada" },
      "/orgs/acme/repos?type=all&sort=pushed&per_page=100&page=1": [
        listed("acme", "rocket"),
        listed("acme", "old", { archived: true }),
        listed("acme", "vault", { private: true }),
        listed("acme", "fresh"),
      ],
      "/repos/acme/vault": {
        id: 9,
        full_name: "acme/vault",
        private: true,
        size: 10,
        default_branch: "main",
        created_at: "2020-01-01T00:00:00Z",
      },
    });
    await built(deps, "acme/rocket");
    await deps.db.insert(repositories).values([
      {
        id: "acme/vault",
        owner: "acme",
        name: "vault",
        status: "private",
        isPrivate: true,
        githubId: 9,
        factsAt: now(),
      },
      {
        id: "acme/fresh",
        owner: "acme",
        name: "fresh",
        status: "ok",
        githubId: 2,
        factsAt: now(),
        facts: JSON.stringify({
          fullName: "acme/fresh",
          description: null,
          stars: 1,
          forks: 0,
          sizeKb: 10,
          languages: [],
          contributors: [],
          releases: [],
          topics: [],
        }),
      },
    ]);
    const done = await readAll(deps, viewer(), "acme");
    expect(done).toEqual({
      state: "ok",
      queued: ["acme/fresh"],
      connect: ["acme/vault"],
      failed: [],
      limited: false,
    });
    expect(deps.sent).toHaveLength(1);
  });
});
