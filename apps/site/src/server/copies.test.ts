import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { eq } from "drizzle-orm";
import { describe, expect, test } from "vite-plus/test";
import { NO_COPY, type CopyAsk, type Profile } from "@commitscape/data";
import {
  atlasKey,
  completeCopy,
  COPY_BYTES,
  copyKey,
  noteClosed,
  now,
  randomId,
  readCopyBody,
  schema,
  seedIndex,
} from "@commitscape/server";
import { fakeEngine, packed, repoFacts, signedIn, testDeps, viewer, type Asked } from "#/test/deps";
import { graphqlOf, hub, type Hub } from "#/test/estate";
import { answeringRequest, giveWay } from "./busy";
import {
  copiesFinishing,
  copiesOf,
  COPY_LIMIT,
  deleteCopy,
  finishPart,
  makeCopy as giveCopy,
  NOT_PUBLIC,
  readCopy,
  resumeCopies,
  sharedWork,
  type Maker,
} from "./copies";
import { copyAnswer, copyGit, NOT_IN_COPY } from "./copy-reads";
import { SIGN_IN_WORDS } from "./gate";
import { SiteError } from "./http";
import { deleteMyData } from "./me";
import { jsonOf } from "./packed";
import { saveChoices } from "./people";
import { projectsOf } from "./projects";
import { known, lookup, reportHead, requestBuild, resolve } from "./repos";
import { serveCopy } from "./serve-copy";
import { onWebhook, type Event } from "./webhooks";

const makeCopy = async (...args: Parameters<typeof giveCopy>) => {
  const made = await giveCopy(...args);
  await copiesFinishing();
  return made;
};

const {
  closings,
  copies,
  copyRepositories,
  proofs,
  rateLimits,
  repositories,
  session,
  storedIndexes,
  user,
} = schema;

const HERE = "203.0.113.9";
const ROCKET: CopyAsk = { kind: "report", owner: "acme", repo: "rocket" };
const RISK = "/api/risk?window=90d";

const meta = (name: string) => ({
  name,
  windows: ["30d", "90d", "1y", "all"],
  window: "90d",
  anchor: 3_456_000,
  history: "complete",
  lines: "counted",
  avatars: false,
});

const profileOf = (login: string, over: Partial<Profile> = {}): Profile => ({
  identity: {
    login,
    githubId: login.length,
    name: login.toUpperCase(),
    avatar: "",
    bio: null,
    company: null,
    location: null,
    website: null,
    twitter: null,
    followers: 0,
    createdAt: "2020-01-01T00:00:00Z",
    kind: "user",
  },
  fetchedAt: now() - 60,
  scope: "public",
  totals: {
    prsOpened: 3,
    prsMerged: 2,
    prsClosed: 0,
    prsOpen: 1,
    reviews: 4,
    commits: 9,
    issues: 0,
    hidden: 7,
    linesAdded: 10,
    linesRemoved: 2,
    hoursToMerge: 1,
    activeDays: 3,
    longestStreak: 2,
    currentStreak: 0,
    contributions: 16,
  },
  years: [],
  months: [],
  calendar: { firstDay: 20_000, days: [1, 0, 2] },
  repositories: ["rocket", "fuel"].map((name) => ({
    owner: "acme",
    name,
    private: false,
    stars: 5,
    language: "Rust",
    colour: null,
    commits: 9,
    prsOpened: 0,
    prsMerged: 2,
    reviews: 0,
    linesAdded: 0,
    linesRemoved: 0,
    first: null,
    last: null,
  })),
  partners: [],
  prs: [],
  read: { prs: 0, prsTotal: 0, requests: 0, complete: true, branches: true },
  ...over,
});

const dayAt = (ago: number) =>
  new Date((Math.floor(now() / 86_400) - ago) * 86_400_000).toISOString();

/** GitHub's answers about somebody with five public commits, a public review and a merged public pull request, and as much again in a private repository only the token "ghu_ann" can see. */
function privateFor(init: RequestInit): Response {
  const { query, variables } = JSON.parse(String(init.body)) as {
    query: string;
    variables: Record<string, string>;
  };
  const sees = new Headers(init.headers).get("authorization") === "Bearer ghu_ann";
  const repos = [false, ...(sees ? [true] : [])].map((isPrivate) => ({
    nameWithOwner: isPrivate ? "acme/hush" : "acme/rocket",
    isPrivate,
    stargazerCount: 1,
    primaryLanguage: { name: isPrivate ? "Zig" : "Rust", color: null },
  }));
  const author = { __typename: "User", login: "cy", avatarUrl: "" };
  const between = (from: string, to: string) => {
    const inside = (ago: number) =>
      Date.parse(dayAt(ago)) >= Date.parse(from) && Date.parse(dayAt(ago)) <= Date.parse(to);
    const total = (ago: number, n: number) => (inside(ago) ? n * repos.length : 0);
    const of = (ago: number, n: number) =>
      repos.map((repository) => ({
        repository,
        contributions: {
          totalCount: inside(ago) ? n : 0,
          pageInfo: { hasNextPage: false },
          nodes: inside(ago)
            ? [{ occurredAt: dayAt(ago), commitCount: n, pullRequest: { author } }]
            : [],
        },
        latest: { nodes: [] },
        earliest: { nodes: [] },
      }));
    return {
      totalCommitContributions: total(3, 5),
      totalPullRequestContributions: total(4, 1),
      totalPullRequestReviewContributions: total(5, 1),
      totalIssueContributions: 0,
      restrictedContributionsCount: 0,
      contributionCalendar: {
        weeks: [
          {
            contributionDays: [5, 4, 3, 2, 1, 0].filter(inside).map((ago) => ({
              date: dayAt(ago).slice(0, 10),
              contributionCount: ago < 3 ? 0 : total(ago, ago === 3 ? 5 : 1),
            })),
          },
        ],
      },
      commitContributionsByRepository: of(3, 5),
      pullRequestContributionsByRepository: of(4, 1),
      pullRequestReviewContributionsByRepository: of(5, 1),
      issueContributionsByRepository: [],
    };
  };
  const answer = (data: object) => Response.json({ data });
  const shown = (q = "") => repos.filter((r) => !(q.includes("is:public") && r.isPrivate));
  if (query.includes("repositoryOwner")) {
    const login = variables.login ?? "";
    const years = [...new Set([0, 5].map((ago) => Number(dayAt(ago).slice(0, 4))))];
    return answer({
      repositoryOwner: {
        __typename: "User",
        login,
        databaseId: login.length,
        name: login,
        avatarUrl: "",
        createdAt: "2020-01-01T00:00:00Z",
        contributionsCollection: { contributionYears: years },
        merged: { totalCount: repos.length },
        open: { totalCount: 0 },
        closed: { totalCount: 0 },
      },
    });
  }
  if (query.includes("closed: search("))
    return answer({
      merged: { issueCount: shown(variables.merged).length },
      open: { issueCount: 0 },
      closed: { issueCount: 0 },
    });
  if (query.includes("search(query") && !query.includes("contributionsCollection")) {
    const [, from = "", to = ""] = /created:(\S+)\.\.(\S+)/.exec(variables.q ?? "") ?? [];
    const day = dayAt(4).slice(0, 10);
    const nodes = (day >= from && day <= to ? shown(variables.q) : []).map((repository, i) => ({
      number: i + 1,
      title: "One",
      state: "MERGED",
      createdAt: dayAt(4),
      mergedAt: dayAt(3),
      additions: 10,
      deletions: 1,
      repository,
    }));
    return answer({
      search: { issueCount: nodes.length, pageInfo: { hasNextPage: false }, nodes },
    });
  }
  if (query.includes("pullRequests(first: 100"))
    return answer({
      user: {
        pullRequests: {
          nodes: repos.map((repository) => ({ repository, reviews: { nodes: [{ author }] } })),
        },
      },
    });
  const at = (said: string) => (said.startsWith("$") ? variables[said.slice(1)] : said) ?? "";
  const asked = query.matchAll(
    /(\w+): contributionsCollection\(from: "?([^",]+)"?, to: "?([^")]+)"?\)/g,
  );
  return answer({
    user: Object.fromEntries(
      [...asked].map(([, alias, from = "", to = ""]) => [alias, between(at(from), at(to))]),
    ),
    merged: { issueCount: shown(variables.q).length },
  });
}

async function setUp(estate?: Hub[]) {
  const asked: string[] = [];
  const github: Record<string, unknown> = {
    "/repos/acme/rocket": repoFacts(1),
    "/repos/acme/fuel": repoFacts(2, { full_name: "acme/fuel" }),
  };
  const world = { down: false, during: async (_: Asked): Promise<void> => undefined };
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    asked.push(url.pathname);
    if (world.down) return Response.json({}, { status: 502 });
    if (estate && url.pathname === "/graphql") return graphqlOf(estate)(input, init);
    const found = github[url.pathname];
    return found === undefined ? Response.json({}, { status: 404 }) : Response.json(found);
  }) as typeof fetch;
  const engine = fakeEngine(async (a) => {
    await world.during(a);
    return a.endpoint === "/v1/answer" && a.body.path === "/api/risk"
      ? { window: a.body.params.window, pack: a.body.pack }
      : a.endpoint === "/v1/answer" && a.body.path === "/api/vitals"
        ? { status: "active", maintainers: [{}], bus_factor: 1 }
        : undefined;
  });
  const deps = await testDeps({
    engine,
    github: { api: "http://github.test", token: "site", fetcher },
  });
  const { db, storage } = deps;
  await db.insert(user).values([
    { id: "u-ann", name: "Ann", email: "ann@example.com", login: "ann" },
    { id: "u-bob", name: "Bob", email: "bob@example.com", login: "bob" },
  ]);
  await db.insert(session).values(
    ["ann", "bob"].map((login) => ({
      id: `s-${login}`,
      token: login,
      userId: `u-${login}`,
      expiresAt: new Date(Date.now() + 3_600_000),
    })),
  );
  const packs: Record<string, string> = {};
  for (const [id, githubId] of [
    ["acme/rocket", 1],
    ["acme/fuel", 2],
  ] as const) {
    const [owner = "", name = ""] = id.split("/");
    await db.insert(repositories).values({
      id,
      owner,
      name,
      githubId,
      status: "ok",
      facts: JSON.stringify({ fullName: id, sizeKb: 1 }),
      factsAt: now(),
      reportKey: `reports/gh/${id}/b1`,
      reportAt: 500,
      reportBytes: 10,
      reportLines: true,
      reportMeta: meta(id) as never,
    });
    const si = await seedIndex(db, id, {
      anchor: 3_456_000,
      persons: [{ id: 3, name: "Alice" }],
      files: [{ file: 0, path: "a.ts" }],
      commits: [{ sha: "a1".repeat(20), at: 864_000, person: 3, subject: "one", files: [0] }],
    });
    packs[id] = await packed(db, si, `packs/${id}/${si}/${randomId()}-b1-lines.pack`);
    await storage.put(packs[id], "pack", { type: "application/octet-stream" });
  }
  return { deps, engine, github, asked, world, packs };
}

type World = Awaited<ReturnType<typeof setUp>>;

const as = (login: "ann" | "bob", over: Partial<Maker> = {}): Maker => ({
  ...signedIn({
    session: async () => ({ id: `s-${login}`, userId: `u-${login}` }),
    token: async () => `ghu_${login}`,
  }),
  login: async () => login,
  ...over,
});

const nobody: Maker = { ...viewer(), login: async () => null };

const failure = (run: Promise<unknown>) =>
  run.then(
    () => null,
    (e: unknown) => {
      if (e instanceof SiteError) return [e.status, e.message];
      throw e;
    },
  );

const status = async (run: Promise<unknown>) => (await failure(run))?.[0];

const GONE = [404, NO_COPY];

async function keepProfile(w: World, profile: Profile, scope = "public") {
  await w.deps.db.insert(schema.profiles).values({
    login: profile.identity.login,
    scope,
    identity: JSON.stringify(profile.identity),
    identityAt: now(),
    raw: JSON.stringify({
      months: {},
      listed: { spans: [], year: null, open: {}, unshown: {} },
    }),
    data: JSON.stringify(profile),
    fetchedAt: profile.fetchedAt,
  });
}

async function privatized(w: World, name = "acme/rocket", action = "privatized") {
  const repository = { id: name === "acme/rocket" ? 1 : 2, full_name: name };
  await onWebhook(w.deps, "repository", { action, repository } as Event);
}

const get = (w: World, id: string, path = `0/answer?path=${encodeURIComponent("/api/risk")}`) => {
  const [part = "", rest = ""] = path.split("/", 2);
  const [what = "", query = ""] = rest.split("?");
  return (headers: Record<string, string> = {}) =>
    serveCopy(
      w.deps,
      HERE,
      new Request(`https://commitscape.example/api/copies/${id}/${part}/${what}?${query}`, {
        headers,
      }),
      { id, part, what },
    );
};

const ASKS: CopyAsk[] = [
  ROCKET,
  { kind: "report", owner: "acme", repo: "secret" },
  { kind: "report", owner: "nobody", repo: "ever" },
  { kind: "compare", repos: ["acme/rocket", "acme/secret"] },
  { kind: "profile", login: "ann" },
  { kind: "versus", a: "ann", b: "bob" },
  { kind: "org", owner: "acme" },
  { kind: "work", login: "ann", from: "2026-09-01", to: "2026-09-30" },
];

describe("without an account", () => {
  test("a Report is refused in the same words whether its repository is public, private, unknown or read already, with nothing asked, queued or stored", async () => {
    const w = await setUp();
    await w.deps.db.insert(repositories).values({
      id: "acme/secret",
      owner: "acme",
      name: "secret",
      isPrivate: true,
      status: "private",
      installationId: 5,
      factsAt: now(),
    });
    const before = await w.deps.db.select().from(repositories);
    for (const name of ["rocket", "secret", "never-seen", "..", "-x"]) {
      for (const ask of [lookup, requestBuild, resolve])
        expect(await failure(ask(w.deps, viewer(), "acme", name)), name).toEqual([
          401,
          SIGN_IN_WORDS,
        ]);
    }
    expect(w.asked).toEqual([]);
    expect(w.engine.asked).toEqual([]);
    expect(w.deps.sent).toEqual([]);
    expect(await w.deps.db.select().from(rateLimits)).toEqual([]);
    expect(await w.deps.db.select().from(repositories)).toEqual(before);
  });

  test("nothing can be shared, in the same words for everything", async () => {
    const w = await setUp();
    for (const ask of ASKS)
      expect(await failure(makeCopy(w.deps, nobody, ask))).toEqual([401, SIGN_IN_WORDS]);
    expect(w.asked).toEqual([]);
    expect(await w.deps.db.select().from(copies)).toEqual([]);
  });
});

describe("making a Copy", () => {
  test("another site cannot make one with somebody's session", async () => {
    const w = await setUp();
    const forged = as("ann", { sameOrigin: false });
    expect(await failure(makeCopy(w.deps, forged, ROCKET))).toEqual([403, "Not from this Site."]);
  });

  test("a person makes only so many an hour", async () => {
    const w = await setUp();
    const theirs: CopyAsk = { kind: "work", login: "bob", from: "2026-09-01", to: "2026-09-02" };
    for (let i = 0; i < COPY_LIMIT.max; i++)
      expect(await status(makeCopy(w.deps, as("ann"), theirs))).toBe(403);
    expect(await status(makeCopy(w.deps, as("ann"), ROCKET))).toBe(429);
  });

  test("a Report's is about its pack, at an address that names it, and is the same one when made again within the hour", async () => {
    const w = await setUp();
    const made = await makeCopy(w.deps, as("ann"), ROCKET);
    expect(made.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(made.path).toBe(`/gh/acme/rocket/copy/${made.id}`);
    expect(await makeCopy(w.deps, as("ann"), ROCKET)).toEqual({ ...made, made: false });
    const theirs = await makeCopy(w.deps, as("bob"), ROCKET);
    expect(theirs.id).not.toBe(made.id);
    const copy = await readCopy(w.deps, made.id);
    expect(copy).toMatchObject({
      kind: "report",
      title: "acme/rocket",
      takenOut: 0,
      reports: [{ part: 0, owner: "acme", name: "rocket", builtAt: 500 }],
    });
    expect(copy.at).toBeGreaterThan(now() - 60);
  });

  test("a private repository is never copied, though its maker may read it, and neither is one GitHub does not know", async () => {
    const w = await setUp();
    w.github["/repos/acme/rocket"] = repoFacts(1, { private: true });
    expect(await failure(makeCopy(w.deps, as("ann"), ROCKET))).toEqual([404, NOT_PUBLIC]);
    delete w.github["/repos/acme/fuel"];
    const both: CopyAsk = { kind: "compare", repos: ["acme/rocket", "acme/fuel"] };
    expect(await failure(makeCopy(w.deps, as("ann"), both))).toEqual([404, NOT_PUBLIC]);
    expect(await w.deps.db.select().from(copies)).toEqual([]);
  });

  test("whether a repository is public is asked of GitHub at that moment, and nothing is made when GitHub cannot say", async () => {
    const w = await setUp();
    await known(w.deps, "acme", "rocket");
    w.world.down = true;
    expect(await status(makeCopy(w.deps, as("ann"), ROCKET))).toBe(503);
    w.world.down = false;
    w.github["/repos/acme/rocket"] = repoFacts(9);
    expect(await status(makeCopy(w.deps, as("ann"), ROCKET))).toBe(409);
  });

  test("finding a repository private while sharing it ends the Copies there are of it", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("bob"), ROCKET);
    w.github["/repos/acme/rocket"] = repoFacts(1, { private: true });
    await failure(makeCopy(w.deps, as("ann"), ROCKET));
    expect(await failure(readCopy(w.deps, id))).toEqual(GONE);
  });

  test("a Report still being read is not copied", async () => {
    const w = await setUp();
    const [row] = await w.deps.db
      .select({ si: repositories.indexId })
      .from(repositories)
      .where(eq(repositories.id, "acme/rocket"));
    await packed(w.deps.db, row?.si ?? 0, "packs/acme/rocket/1/head-b1-quick.pack");
    expect(await status(makeCopy(w.deps, as("ann"), ROCKET))).toBe(409);
  });

  test("an organisation's Copy leaves out a repository the listing now says is private, though what was read of the organisation still says it is open", async () => {
    const pushed = new Date().toISOString();
    const w = await setUp([
      hub("rocket", { pushed }),
      hub("site", { pushed }),
      hub("turned", { pushed }),
    ]);
    const reads = w.deps.github.fetcher;
    let told = "";
    w.deps.github.fetcher = (async (input: string, init?: RequestInit) => {
      const answer = await reads!(input, init);
      told += await answer.clone().text();
      return answer;
    }) as unknown as typeof fetch;
    const warm = await projectsOf(w.deps, as("ann"), "acme", now());
    expect(warm).toMatchObject({ state: "ok", counts: { projects: 3 } });
    const listed = (name: string, isPrivate = false) => ({
      name,
      full_name: `acme/${name}`,
      private: isPrivate,
      archived: false,
      pushed_at: "2025-11-30T12:00:00Z",
    });
    w.github["/users/acme"] = { login: "acme", type: "Organization" };
    w.github["/user"] = { login: "ann" };
    w.github["/orgs/acme/repos"] = [listed("rocket"), listed("turned", true), listed("site")];
    const made = await makeCopy(w.deps, as("ann"), { kind: "org", owner: "acme" });
    const copy = await readCopy(w.deps, made.id);
    expect(told).toContain("R_turned");
    expect(copy.kind === "org" && copy.projects).toMatchObject({
      projects: [{ name: "rocket" }, { name: "site" }],
      counts: { projects: 2 },
    });
    expect(JSON.stringify(copy)).not.toContain("turned");
  });

  test("a Profile's holds what everyone sees: nothing of the private work its maker sees or shows", async () => {
    const w = await setUp();
    const secret = {
      ...(profileOf("ann").repositories[0] as Profile["repositories"][number]),
      name: "secret",
      private: true,
    };
    await keepProfile(w, profileOf("ann"));
    await keepProfile(w, profileOf("ann", { scope: "self", repositories: [secret] }), "self");
    await saveChoices(w.deps, "u-ann", "ann", { privateShow: "named" });
    const made = await makeCopy(w.deps, as("ann"), { kind: "profile", login: "ann" });
    expect(made.path).toBe(`/u/ann/copy/${made.id}`);
    const copy = await readCopy(w.deps, made.id);
    expect(JSON.stringify(copy)).not.toContain("secret");
    expect(copy).toMatchObject({
      kind: "profile",
      profile: { scope: "public", repositories: [{ name: "rocket" }, { name: "fuel" }] },
    });
    expect(copy.kind === "profile" && copy.windows.map((s) => s.span)).toEqual([
      "30d",
      "90d",
      "1y",
      "all",
    ]);
  });

  test("a Profile's and a Versus' count public work only, though GitHub counts private work for their maker", async () => {
    const w = await setUp();
    const reads = w.deps.github.fetcher;
    w.deps.github.fetcher = (async (input: string, init?: RequestInit) =>
      String(input).endsWith("/graphql")
        ? privateFor(init ?? {})
        : reads?.(input, init)) as unknown as typeof fetch;
    const said = async (maker: Maker, ask: CopyAsk) => {
      const { id } = await makeCopy(w.deps, maker, ask);
      const copy = await readCopy(w.deps, id);
      await w.deps.db.delete(schema.profiles);
      await w.deps.db.delete(schema.personDays);
      return JSON.stringify(copy, (key, value: unknown) =>
        ["id", "path", "at", "to", "from", "fetchedAt", "readAt", "since", "read"].includes(key)
          ? undefined
          : value,
      );
    };
    const stranger = as("bob", { token: async () => "ghu_stranger" });
    for (const ask of [
      { kind: "profile", login: "ann" },
      { kind: "versus", a: "ann", b: "bob" },
    ] as CopyAsk[]) {
      const own = await said(as("ann"), ask);
      expect(own).toContain('"commits":5');
      expect(own).toBe(await said(stranger, ask));
    }
  });

  test("a Proof of Work is shared by its own person only", async () => {
    const w = await setUp();
    const ask: CopyAsk = { kind: "work", login: "ann", from: "2026-09-01", to: "2026-09-30" };
    expect(await status(makeCopy(w.deps, as("bob"), ask))).toBe(403);
  });

  test("an organisation's lists its public repositories, not the private ones its maker sees", async () => {
    const pushed = new Date().toISOString();
    const w = await setUp([
      hub("rocket", { pushed }),
      hub("secret", { pushed, private: true }),
      hub("site", { pushed }),
    ]);
    const reads = w.deps.github.fetcher;
    let told = "";
    w.deps.github.fetcher = (async (input: string, init?: RequestInit) => {
      const answer = await reads!(input, init);
      told += await answer.clone().text();
      return answer;
    }) as unknown as typeof fetch;
    const listed = (name: string, isPrivate = false) => ({
      name,
      full_name: `acme/${name}`,
      private: isPrivate,
      archived: false,
      pushed_at: "2025-11-30T12:00:00Z",
    });
    w.github["/users/acme"] = { login: "acme", type: "Organization" };
    w.github["/user"] = { login: "ann" };
    w.github["/orgs/acme/repos"] = [listed("rocket"), listed("secret", true), listed("site")];
    const made = await makeCopy(w.deps, as("ann"), { kind: "org", owner: "acme" });
    expect(made.path).toBe(`/org/acme/copy/${made.id}`);
    const copy = await readCopy(w.deps, made.id);
    expect(copy.kind === "org" && copy.org.rows.map((r) => r.name)).toEqual(["rocket", "site"]);
    expect(copy.kind === "org" && copy.projects).toMatchObject({
      mine: false,
      projects: [{ name: "rocket" }, { name: "site" }],
      counts: { projects: 2 },
    });
    expect(told).toContain("R_secret");
    expect(JSON.stringify(copy)).not.toContain("secret");
  });
});

describe("reading a Copy", () => {
  test("answers in any Window from the pack it was made with, though the repository was read again since, asking GitHub nothing and queueing nothing", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    const mine = w.packs["acme/rocket"];
    await w.deps.db
      .update(storedIndexes)
      .set({ pack: "packs/acme/rocket/1/newer-lines.pack" })
      .where(eq(storedIndexes.repoId, "acme/rocket"));
    await w.deps.db
      .update(repositories)
      .set({ factsAt: 0, reportAt: now(), indexId: null })
      .where(eq(repositories.id, "acme/rocket"));
    w.asked.length = 0;
    w.engine.asked.length = 0;
    for (const window of ["30d", "90d", "1y", "all"]) {
      const sent = await get(w, id, `0/answer?path=%2Fapi%2Frisk&window=${window}`)();
      expect(sent.status).toBe(200);
      expect(await sent.json()).toEqual({ window, pack: mine });
    }
    await readCopy(w.deps, id);
    for (const [name, about] of [
      ["pullBoard", null],
      ["reviewTrend", null],
      ["pullWaits", { window: "1y" }],
      ["reviewPairs", { window: "all" }],
      ["pulls", { window: "all", state: "open" }],
    ] as const)
      expect((await copyGit(w.deps, HERE, id, 0, name, about)).value, name).not.toBeNull();
    expect(new Set(w.engine.asked.map((a) => a.body.pack))).toEqual(new Set([mine]));
    expect(w.asked).toEqual([]);
    expect(w.deps.sent).toEqual([]);
  });

  test("the age of the lines is the one counted when the Copy was made, though the repository's was counted again since", async () => {
    const w = await setUp();
    const { repoAges } = schema;
    const counted = (year: number) => ({ years: [{ year, lines: 7 }] }) as never;
    await w.deps.db
      .insert(repoAges)
      .values({ repoId: "acme/rocket", ages: counted(2024), head: "a", countedAt: 1 } as never);
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    await w.deps.db.update(repoAges).set({ ages: counted(2026) });
    expect(await (await get(w, id, "0/answer?path=%2Fapi%2Fages")()).json()).toEqual(counted(2024));
  });

  test("one GitHub says is archived is archived in its Vitals and in its week, kept or not", async () => {
    const w = await setUp();
    const facts = { archived: true };
    w.github["/repos/acme/rocket"] = repoFacts(1, facts);
    await w.deps.db
      .update(repositories)
      .set({ facts: JSON.stringify({ fullName: "acme/rocket", sizeKb: 1, ...facts }) })
      .where(eq(repositories.id, "acme/rocket"));
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    const said = async (path: string) => {
      const { value } = await copyAnswer(w.deps, HERE, id, 0, path);
      return value && jsonOf(value);
    };
    expect(await said("/api/vitals?")).toEqual({
      status: "archived",
      maintainers: [{}],
      bus_factor: 1,
    });
    expect(await said("/api/digest?")).toMatchObject({ vitals: { now: { status: "archived" } } });
  });

  test("a comparison answers each part from its own pack, and no part it has not", async () => {
    const w = await setUp();
    const both: CopyAsk = { kind: "compare", repos: ["acme/rocket", "acme/fuel"] };
    const { id, path } = await makeCopy(w.deps, as("ann"), both);
    expect(path).toBe(`/compare/copy/${id}`);
    expect(await readCopy(w.deps, id)).toMatchObject({
      comparison: { sides: [{ asked: "acme/rocket", yours: null }, { asked: "acme/fuel" }] },
    });
    for (const [part, name] of ["acme/rocket", "acme/fuel"].entries())
      expect(await (await get(w, id, `${part}/answer?path=%2Fapi%2Frisk`)()).json()).toMatchObject({
        pack: w.packs[name],
      });
    for (const part of ["2", "9", "00", "-1", "1e0", "0x0", "../0", "", "NaN"])
      expect((await get(w, id, `${part}/answer?path=%2Fapi%2Frisk`)()).status, part).toBe(404);
  });

  test("what is gathered after the link is given is waited for, and gathered by the first to ask when nothing is gathering it", async () => {
    const w = await setUp();
    const pulls = (id: string) =>
      copyGit(w.deps, HERE, id, 0, "pulls", { window: "all", state: "open" }).then((r) => r.value);
    const stored = async (id: string) =>
      (await readCopyBody(w.deps.storage, id, 0))?.body as { pending?: true; asked: object };
    const first = await giveCopy(w.deps, as("ann"), ROCKET);
    expect(await pulls(first.id)).not.toBeNull();
    expect((await stored(first.id)).pending).toBeUndefined();
    const { id } = await makeCopy(w.deps, as("bob"), ROCKET);
    await w.deps.storage.put(
      copyKey(id, 0),
      gzipSync(JSON.stringify({ ...(await stored(id)), asked: {}, pending: true })),
      { type: "application/gzip" },
    );
    expect(await pulls(id)).not.toBeNull();
    expect((await stored(id)).pending).toBeUndefined();
  });

  test("what a restart left ungathered is gathered when the Site starts again", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    const stored = async () =>
      (await readCopyBody(w.deps.storage, id, 0))?.body as { pending?: true; asked: object };
    const whole = await stored();
    await w.deps.storage.put(
      copyKey(id, 0),
      gzipSync(JSON.stringify({ ...whole, asked: {}, pending: true })),
      { type: "application/gzip" },
    );
    await resumeCopies(w.deps);
    expect((await stored()).pending).toBeUndefined();
    expect(Object.keys((await stored()).asked).sort()).toEqual(Object.keys(whole.asked).sort());
  });

  test("work gathered ahead gives way to a request, until somebody waits for it", async () => {
    let awaited = false;
    await answeringRequest(async () => {
      const gathering = giveWay(() => awaited, 60_000).then(() => "gathering");
      expect(await Promise.race([gathering, sleep(100).then(() => "given way")])).toBe("given way");
      awaited = true;
      expect(await gathering).toBe("gathering");
      await giveWay(() => false, 10);
    });
  });

  test.each([
    ["turned private", { isPrivate: true }],
    ["another repository took the name of", { githubId: 99 }],
  ])("nothing is gathered for a repository %s since its link was given", async (_, change) => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    const waiting = {
      ...((await readCopyBody(w.deps.storage, id, 0))?.body as object),
      asked: {},
      pending: true,
    };
    await w.deps.storage.put(copyKey(id, 0), gzipSync(JSON.stringify(waiting)), {
      type: "application/gzip",
    });
    await w.deps.db.update(repositories).set(change).where(eq(repositories.id, "acme/rocket"));
    await finishPart(w.deps, as("ann"), id, 0);
    expect((await readCopyBody(w.deps.storage, id, 0))?.body).toEqual(waiting);
  });

  test("the largest gathered answers that would take a Copy over its size are left out", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    const whole = (await readCopyBody(w.deps.storage, id, 0))?.body as object;
    const huge = randomBytes(9 * 1024 ** 2).toString("base64");
    await completeCopy(w.deps.db, w.deps.storage, id, 0, {
      ...whole,
      asked: { huge, small: "kept", other: "kept too" },
    });
    expect((await readCopyBody(w.deps.storage, id, 0))?.body).toEqual({
      ...whole,
      asked: { small: "kept", other: "kept too" },
    });
    const [row] = await w.deps.db
      .select({ bytes: copies.bytes })
      .from(copies)
      .where(eq(copies.id, id));
    expect(row?.bytes).toBeLessThanOrEqual(COPY_BYTES);
  });

  test("a Copy deleted while it is still gathered leaves nothing stored", async () => {
    const w = await setUp();
    const { id } = await giveCopy(w.deps, as("ann"), ROCKET);
    await deleteCopy(w.deps, "u-ann", id);
    await copiesFinishing();
    expect([...w.deps.storage.objects.keys()].filter((k) => k.startsWith("copies/"))).toEqual([]);
  });

  test("what was not kept says so, and is not fetched instead", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    w.asked.length = 0;
    for (const name of ["blob", "blame", "conversation", "asks", "constructor", "__proto__"])
      expect(await failure(copyGit(w.deps, HERE, id, 0, name, null)), name).toEqual([
        404,
        NOT_IN_COPY,
      ]);
    expect((await get(w, id, "0/atlas?part=map")()).status).toBe(404);
    expect(w.asked).toEqual([]);
  });

  test("the Atlas is the one its pack was published with", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    const [row] = await w.deps.db
      .select()
      .from(storedIndexes)
      .where(eq(storedIndexes.repoId, "acme/rocket"));
    const pack = w.packs["acme/rocket"] ?? "";
    for (const file of ["map", "names"] as const)
      await w.deps.storage.put(atlasKey(row?.id ?? 0, pack, file), brotliCompressSync(file), {
        type: "application/octet-stream",
      });
    const sent = await get(w, id, "0/atlas?part=names")();
    expect(sent.status).toBe(200);
    expect(await sent.text()).toBe("names");
    expect((await get(w, id, "0/atlas?part=../../x")()).status).toBe(400);
  });

  test("nothing in an address reads anything but the Copy: no other pack, repository, question or part", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    w.engine.asked.length = 0;
    const smuggled = await get(
      w,
      id,
      "0/answer?path=%2Fapi%2Frisk&window=all&pack=packs/other.pack&owner=acme&repo=fuel&id=x",
    )();
    expect([200, 400]).toContain(smuggled.status);
    for (const a of w.engine.asked) expect(a.body.pack).toBe(w.packs["acme/rocket"]);
    for (const path of ["/v1/answer", "../../fuel/api/risk", "/api/nope", "", "/api/../api/risk"]) {
      const sent = await get(w, id, `0/answer?path=${encodeURIComponent(path)}`)();
      expect(sent.status, path).toBeGreaterThanOrEqual(400);
      expect(sent.status, path).toBeLessThan(500);
    }
    for (const what of ["blob", "raw", "", "answers"])
      expect((await get(w, id, `0/${what}`)()).status, what).toBe(404);
    expect((await get(w, id, `0/git?name=story&ask=${"x".repeat(5000)}`)()).status).toBe(400);
    expect((await get(w, id, "0/git?name=story&ask={")()).status).toBe(400);
    expect((await get(w, id, "0/git?name=story&ask=%7B%7D")()).status).toBe(400);
    expect(
      (await get(w, id, "0/git?name=log&ask=%7B%22path%22%3A%22%22%2C%22page%22%3A-1%7D")()).status,
    ).toBe(400);
    expect((await get(w, id, "0/git?name=commit&ask=%22zz%22")()).status).toBe(400);
    expect(w.asked.filter((p) => p.includes("fuel"))).toEqual([]);
  });

  test("an id that is not one opens nothing, in the same words as one deleted and one that ended", async () => {
    const w = await setUp();
    const deleted = await makeCopy(w.deps, as("ann"), ROCKET);
    await deleteCopy(w.deps, "u-ann", deleted.id);
    const ended = await makeCopy(w.deps, as("bob"), ROCKET);
    await privatized(w);
    for (const id of [
      deleted.id,
      ended.id,
      randomId(),
      "",
      "x",
      "%",
      "' or 1=1 --",
      "a".repeat(5000),
    ])
      expect(await failure(readCopy(w.deps, id)), id.slice(0, 30)).toEqual(GONE);
    const words = await Promise.all(
      [deleted.id, ended.id, randomId()].map(async (id) => {
        const sent = await get(w, id)();
        return [sent.status, sent.headers.get("cache-control"), await sent.text()];
      }),
    );
    expect(new Set(words.map((x) => JSON.stringify(x))).size).toBe(1);
    expect(words[0]?.[1]).toBe("no-store");
  });

  test("a Copy of one kind does not open as another", async () => {
    const w = await setUp();
    await keepProfile(w, profileOf("ann"));
    const report = await makeCopy(w.deps, as("ann"), ROCKET);
    const profile = await makeCopy(w.deps, as("ann"), { kind: "profile", login: "ann" });
    expect(await failure(sharedWork(w.deps, report.id))).toEqual(GONE);
    expect(await failure(copyAnswer(w.deps, HERE, profile.id, 0, RISK))).toEqual(GONE);
  });

  test("a browser asks again each time, and is not told to keep using what it has once the Copy ended", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    const first = await get(w, id)();
    const etag = first.headers.get("etag") ?? "";
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
    expect(first.headers.get("x-robots-tag")).toBe("noindex");
    expect((await get(w, id)({ "if-none-match": etag })).status).toBe(304);
    await privatized(w);
    const after = await get(w, id)({ "if-none-match": etag });
    expect(after.status).toBe(404);
    expect(after.headers.get("cache-control")).toBe("no-store");
  });
});

describe("when a repository is no longer public", () => {
  const ENDS: [how: string, run: (w: World) => Promise<unknown>][] = [
    ["GitHub says it was made private", (w) => privatized(w)],
    ["GitHub says it was deleted", (w) => privatized(w, "acme/rocket", "deleted")],
    [
      "any webhook carries it as private",
      (w) =>
        onWebhook(w.deps, "star", {
          action: "created",
          repository: { id: 1, full_name: "acme/rocket", private: true },
        } as Event),
    ],
    [
      "the App is removed from it",
      (w) =>
        onWebhook(w.deps, "installation_repositories", {
          action: "removed",
          installation: { id: 5 },
          repositories_removed: [{ full_name: "acme/rocket" }],
        }),
    ],
    [
      "the App is uninstalled",
      (w) =>
        onWebhook(w.deps, "installation", {
          action: "deleted",
          installation: { id: 5 },
          repositories: [{ full_name: "acme/rocket" }],
        }),
    ],
    [
      "somebody looks it up and GitHub does not show it",
      async (w) => {
        delete w.github["/repos/acme/rocket"];
        await w.deps.db.delete(schema.githubCache);
        await w.deps.db.update(repositories).set({ factsAt: 0 });
        await lookup(w.deps, as("bob"), "acme", "rocket");
      },
    ],
    [
      "its row was marked private by anything else",
      (w) =>
        w.deps.db
          .update(repositories)
          .set({ isPrivate: true })
          .where(eq(repositories.id, "acme/rocket")),
    ],
    [
      "another repository takes its name",
      async (w) => {
        w.github["/repos/acme/rocket"] = repoFacts(77);
        await w.deps.db.delete(schema.githubCache);
        await w.deps.db.update(repositories).set({ factsAt: 0 });
        await lookup(w.deps, as("bob"), "acme", "rocket");
      },
    ],
  ];

  test.each(ENDS)("%s: its Report's Copy and a comparison with it end", async (_, end) => {
    const w = await setUp();
    const report = await makeCopy(w.deps, as("ann"), ROCKET);
    const both = await makeCopy(w.deps, as("ann"), {
      kind: "compare",
      repos: ["acme/fuel", "acme/rocket"],
    });
    const other = await makeCopy(w.deps, as("ann"), {
      kind: "report",
      owner: "acme",
      repo: "fuel",
    });
    await end(w);
    for (const { id } of [report, both]) {
      expect(await failure(readCopy(w.deps, id))).toEqual(GONE);
      expect(await failure(copyAnswer(w.deps, HERE, id, 0, RISK))).toEqual(GONE);
      expect(await failure(copyGit(w.deps, HERE, id, 0, "tree", null))).toEqual(GONE);
    }
    expect((await readCopy(w.deps, other.id)).kind).toBe("report");
    expect((await copiesOf(w.deps, "u-ann")).map((c) => [c.id, c.ended]).sort()).toEqual(
      [
        [report.id, true],
        [both.id, true],
        [other.id, false],
      ].sort(),
    );
  });

  test("a Copy does not open again when the repository is public again, and a new one can be made", async () => {
    const w = await setUp();
    const old = await makeCopy(w.deps, as("ann"), ROCKET);
    await privatized(w);
    await privatized(w, "acme/rocket", "publicized");
    expect(await failure(readCopy(w.deps, old.id))).toEqual(GONE);
    await w.deps.db.update(copies).set({ since: now() - 200, createdAt: now() - 200 });
    await w.deps.db.update(closings).set({ at: now() - 100 });
    expect(await failure(readCopy(w.deps, old.id))).toEqual(GONE);
    const again = await makeCopy(w.deps, as("ann"), ROCKET);
    expect(again.id).not.toBe(old.id);
    expect((await readCopy(w.deps, again.id)).kind).toBe("report");
  });

  test("a repository renamed first and made private after ends the Copies made under its old name", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    const moved = { id: 1, full_name: "acme/rocket2", name: "rocket2", owner: { login: "acme" } };
    await onWebhook(w.deps, "repository", { action: "renamed", repository: moved });
    expect((await readCopy(w.deps, id)).title).toBe("acme/rocket");
    await onWebhook(w.deps, "repository", { action: "privatized", repository: moved });
    expect(await failure(readCopy(w.deps, id))).toEqual(GONE);
  });

  test("an answer being worked out while the repository turns private is not sent", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    w.world.during = async (a) => {
      if (a.body.path === "/api/risk") await privatized(w);
    };
    expect((await get(w, id)()).status).toBe(404);
  });

  test("a repository that turned private while it was being shared is not shared", async () => {
    const w = await setUp();
    let once = false;
    w.world.during = async () => {
      if (once) return;
      once = true;
      await privatized(w);
    };
    expect(await status(makeCopy(w.deps, as("ann"), ROCKET))).toBe(404);
    expect(once).toBe(true);
    expect(await w.deps.db.select().from(copies)).toEqual([]);
  });

  test("a Profile and a Versus stop showing that repository and keep the rest", async () => {
    const w = await setUp();
    await keepProfile(w, profileOf("ann"));
    await keepProfile(w, profileOf("bob"));
    const profile = await makeCopy(w.deps, as("ann"), { kind: "profile", login: "ann" });
    const versus = await makeCopy(w.deps, as("ann"), { kind: "versus", a: "ann", b: "bob" });
    expect(JSON.stringify(await readCopy(w.deps, versus.id))).toContain("rocket");
    await privatized(w);
    for (const { id } of [profile, versus]) {
      const copy = await readCopy(w.deps, id);
      expect(copy.takenOut).toBe(1);
      expect(JSON.stringify(copy)).not.toContain("rocket");
    }
    expect(await readCopy(w.deps, profile.id)).toMatchObject({
      profile: { repositories: [{ name: "fuel" }], totals: { commits: 9 } },
    });
  });

  test("a Versus stops naming that repository in an Achievement too, though nothing else names it", async () => {
    const w = await setUp();
    const merged = {
      repo: "big/star",
      number: 12,
      title: "One",
      state: "MERGED" as const,
      createdAt: "2026-01-01T00:00:00Z",
      mergedAt: "2026-01-02T00:00:00Z",
      additions: 1,
      deletions: 0,
      private: false,
      stars: 20_000,
    };
    await keepProfile(w, profileOf("ann", { prs: [merged] }));
    await keepProfile(w, profileOf("bob"));
    const { id } = await makeCopy(w.deps, as("ann"), { kind: "versus", a: "ann", b: "bob" });
    expect(JSON.stringify(await readCopy(w.deps, id))).toContain("big/star#12");
    await noteClosed(w.deps.db, [{ name: "big/star" }]);
    const copy = await readCopy(w.deps, id);
    expect(copy.takenOut).toBe(1);
    expect(JSON.stringify(copy)).not.toContain("big/star");
  });

  test("a hidden person's Copies open nothing until they choose to be seen again", async () => {
    const w = await setUp();
    await keepProfile(w, profileOf("ann"));
    await keepProfile(w, profileOf("bob"));
    const versus = await makeCopy(w.deps, as("ann"), { kind: "versus", a: "ann", b: "bob" });
    await saveChoices(w.deps, "u-bob", "bob", { hidden: true });
    expect(await failure(readCopy(w.deps, versus.id))).toEqual(GONE);
    await saveChoices(w.deps, "u-bob", "bob", { hidden: false });
    expect((await readCopy(w.deps, versus.id)).kind).toBe("versus");
  });

  test("somebody who stops taking part in Versus ends those with them, and one who hides where they live is shown without it", async () => {
    const w = await setUp();
    const { identity } = profileOf("bob");
    await keepProfile(w, profileOf("ann"));
    await keepProfile(w, profileOf("bob", { identity: { ...identity, location: "Leeds" } }));
    const profile = await makeCopy(w.deps, as("ann"), { kind: "profile", login: "bob" });
    const versus = await makeCopy(w.deps, as("ann"), { kind: "versus", a: "ann", b: "bob" });
    for (const { id } of [profile, versus])
      expect(JSON.stringify(await readCopy(w.deps, id))).toContain("Leeds");
    await saveChoices(w.deps, "u-bob", "bob", { showLocation: false });
    for (const { id } of [profile, versus])
      expect(JSON.stringify(await readCopy(w.deps, id))).not.toContain("Leeds");
    await saveChoices(w.deps, "u-bob", "bob", { versus: false });
    expect(await failure(readCopy(w.deps, versus.id))).toEqual(GONE);
    expect((await readCopy(w.deps, profile.id)).kind).toBe("profile");
  });

  test("an answer GitHub gave before the repository turned private does not make it public again", async () => {
    const w = await setUp();
    await w.deps.db.update(repositories).set({ factsAt: 0 });
    expect(await lookup(w.deps, as("bob"), "acme", "rocket")).toMatchObject({ status: "ok" });
    await privatized(w);
    delete w.github["/repos/acme/rocket"];
    await w.deps.db.update(repositories).set({ factsAt: 0 });
    expect(await lookup(w.deps, as("bob"), "acme", "rocket")).toMatchObject({
      status: "not_found",
      facts: null,
      report: null,
    });
  });

  test("a live Report found private still shows only to those who may read it", async () => {
    const w = await setUp();
    await privatized(w);
    expect(await status(reportHead(w.deps, viewer(), "acme", "rocket"))).toBe(404);
  });
});

describe("a person's own Copies", () => {
  test("only their maker sees and deletes them, and another person is told what someone with none is", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    expect(await copiesOf(w.deps, "u-bob")).toEqual([]);
    const theirs = await failure(deleteCopy(w.deps, "u-bob", id));
    expect(theirs).toEqual(await failure(deleteCopy(w.deps, "u-bob", randomId())));
    expect(theirs?.[0]).toBe(404);
    expect((await readCopy(w.deps, id)).kind).toBe("report");
    expect(await deleteCopy(w.deps, "u-ann", id)).toBe("report");
    expect(await failure(readCopy(w.deps, id))).toEqual(GONE);
    expect(await w.deps.db.select().from(copyRepositories)).toEqual([]);
    expect([...w.deps.storage.objects.keys()].filter((k) => k.startsWith("copies/"))).toEqual([]);
  });

  test("they go with the account of the person who made them", async () => {
    const w = await setUp();
    const { id } = await makeCopy(w.deps, as("ann"), ROCKET);
    const theirs = await makeCopy(w.deps, as("bob"), ROCKET);
    await deleteMyData(w.deps.db, w.deps.storage, "u-ann");
    expect(await failure(readCopy(w.deps, id))).toEqual(GONE);
    expect((await readCopy(w.deps, theirs.id)).kind).toBe("report");
    expect([...w.deps.storage.objects.keys()].some((k) => k.startsWith(`copies/${id}/`))).toBe(
      false,
    );
  });

  test("a Proof of Work shared before there were Copies keeps its link, names nothing private, and ends like the others", async () => {
    const w = await setUp();
    const item = {
      kind: "pr" as const,
      number: 1,
      sha: null,
      url: "https://github.com/acme/rocket/pull/1",
      title: "Lift off",
      at: "2026-09-02T00:00:00Z",
      additions: 1,
      deletions: 1,
      private: false,
    };
    const old = {
      login: "ann",
      name: "Ann",
      from: "2026-09-01",
      to: "2026-09-30",
      filter: null,
      items: [
        { ...item, repo: "acme/rocket" },
        { ...item, repo: "acme/vault", title: "Open the vault", private: true },
      ],
      scope: "self",
      at: now() - 100,
      shared: null,
      capped: { prDays: [], repositoryDays: [] },
    };
    await w.deps.db.insert(proofs).values({
      id: "OldLinkOldLinkOldLink1",
      login: "ann",
      userId: "u-ann",
      data: JSON.stringify(old),
      createdAt: now() - 100,
    });
    const work = await sharedWork(w.deps, "OldLinkOldLinkOldLink1");
    expect(work).toMatchObject({ shared: "OldLinkOldLinkOldLink1", login: "ann" });
    expect(work.items).toHaveLength(2);
    expect(JSON.stringify(work)).not.toMatch(/vault/i);
    expect(await w.deps.db.select().from(proofs)).toEqual([]);
    expect(await copiesOf(w.deps, "u-ann")).toMatchObject([
      { id: "OldLinkOldLinkOldLink1", kind: "work", ended: false },
    ]);
    await privatized(w);
    expect((await sharedWork(w.deps, "OldLinkOldLinkOldLink1")).items).toHaveLength(1);
    await deleteCopy(w.deps, "u-ann", "OldLinkOldLinkOldLink1");
    expect(await failure(sharedWork(w.deps, "OldLinkOldLinkOldLink1"))).toEqual(GONE);
  });
});
