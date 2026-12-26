import { beforeEach, describe, expect, test } from "vite-plus/test";
import { like } from "drizzle-orm";
import { forgetGitHubLimits, schema } from "@commitscape/server";
import { testDeps } from "#/test/deps";
import { heldBack } from "#/test/estate";
import { allow, ORG_LIMIT } from "./limits";
import {
  ESTATE_BATCH,
  forgetAllowance,
  lowAllowance,
  monthStarts,
  botOf,
  peopleOf,
  readEstate,
  repoOf,
  type Asking,
} from "./org-estate";

const AT = Math.floor(Date.now() / 1000);
const FIXED = Date.UTC(2026, 11, 24, 12) / 1000;
const ada: Asking = { userId: "u1", token: "ghu_ada" };
const bo: Asking = { userId: "u2", token: "ghu_bo" };

type Fake = {
  name: string;
  private?: boolean;
  archived?: boolean;
  commits?: string[];
  months?: number[];
  history?: boolean;
  pushed?: string;
};

const asNode = (n: unknown) => n as Parameters<typeof repoOf>[0];

const author = (name: string, login: string | null = name.toLowerCase()) => ({
  author: { name, user: login ? { login } : null },
});

function node(r: Fake, i: number, query?: string) {
  const target = r.history === false ? null : r.commits ? r.commits : [];
  const asksRecent = query === undefined || /recent: history/.test(query);
  const asksMonths = query === undefined || /m0: history/.test(query);
  const months = r.months ?? new Array<number>(12).fill(0);
  return {
    id: `R_${r.name}`,
    databaseId: 100 + i,
    nameWithOwner: `acme/${r.name}`,
    isPrivate: r.private ?? false,
    isArchived: r.archived ?? false,
    isEmpty: false,
    description: `The ${r.name}`,
    pushedAt: r.pushed ?? new Date().toISOString(),
    diskUsage: 1_200,
    stargazerCount: 3,
    primaryLanguage: { name: "TypeScript" },
    licenseInfo: { spdxId: "MIT" },
    languages: { edges: [{ size: 500, node: { name: "TypeScript" } }] },
    pullRequests: { totalCount: 2 },
    issues: { totalCount: 5 },
    defaultBranchRef: {
      target: target
        ? {
            last: { nodes: [{ committedDate: "2026-12-20T00:00:00Z", ...author("Ada") }] },
            ...(asksRecent
              ? {
                  recent: {
                    totalCount: target.length,
                    nodes: target.map((n) => author(n, n === "Bo" ? null : n.toLowerCase())),
                  },
                }
              : {}),
            ...(asksMonths
              ? Object.fromEntries(months.map((n, k) => [`m${k}`, { totalCount: n }]))
              : {}),
          }
        : null,
    },
  };
}

function github(
  repos: Fake[],
  over: { remaining?: number; fail?: (ids: string[]) => number | null; type?: string } = {},
) {
  const asked: {
    name: string;
    ids?: string[];
    after?: string | null;
    auth: string | null;
    query: string;
  }[] = [];
  const rate = () => ({
    cost: 1,
    remaining: over.remaining ?? 4_900,
    limit: 5_000,
    resetAt: new Date((AT + 3_000) * 1000).toISOString(),
  });
  const fetcher = (async (_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { query: string; variables: any };
    const name = /query (\w+)/.exec(body.query)?.[1] ?? "";
    const auth = new Headers(init?.headers).get("authorization");
    if (name === "EstateList") {
      asked.push({ name, after: body.variables.after, auth, query: body.query });
      if (body.variables.login === "nobody")
        return Response.json({ data: { repositoryOwner: null, viewer: { login: "ada" } } });
      const from = body.variables.after ? Number(body.variables.after) : 0;
      const page = repos.slice(from, from + 100);
      const end = from + page.length;
      return Response.json({
        data: {
          repositoryOwner: {
            __typename: over.type ?? "Organization",
            repositories: {
              totalCount: repos.length,
              pageInfo: { hasNextPage: end < repos.length, endCursor: String(end) },
              nodes: page.map((r, i) => ({
                id: `R_${r.name}`,
                databaseId: 100 + from + i,
                nameWithOwner: `acme/${r.name}`,
                isPrivate: r.private ?? false,
                isArchived: r.archived ?? false,
                pushedAt: r.pushed ?? new Date().toISOString(),
              })),
            },
          },
          viewer: { login: "ada" },
          rateLimit: rate(),
        },
      });
    }
    const ids = body.variables.ids as string[];
    asked.push({ name, ids, auth, query: body.query });
    const failed = over.fail?.(ids);
    if (failed) return new Response("{}", { status: failed });
    return Response.json({
      data: {
        nodes: ids.map((id) => {
          const i = repos.findIndex((r) => `R_${r.name}` === id);
          return i < 0 ? null : node(repos[i]!, i, body.query);
        }),
        rateLimit: rate(),
      },
    });
  }) as typeof fetch;
  return { asked, fetcher };
}

const many = (n: number): Fake[] =>
  Array.from({ length: n }, (_, i) => ({
    name: `p${String(i).padStart(2, "0")}`,
    commits: i % 2 ? ["Ada", "Ada", "Ada", "Bo"] : [],
    months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3],
  }));

const setUp = async (repos: Fake[], over?: Parameters<typeof github>[1]) => {
  const gh = github(repos, over);
  const deps = await testDeps({
    github: { api: "http://github.test", token: "site token", fetcher: gh.fetcher },
  });
  return { deps, gh };
};

beforeEach(() => {
  forgetAllowance();
  forgetGitHubLimits();
});

describe("what GitHub says of a repository", () => {
  test("its people are counted by login or name, bots left out, most commits first", () => {
    const rows = peopleOf([
      author("Ada"),
      author("Bo", null),
      author("Ada"),
      author("dependabot[bot]", null),
      { author: { name: null, user: { login: "cy" } } },
      { author: null },
    ]);
    expect(rows.map((r) => [r.name, r.login, r.commits])).toEqual([
      ["Ada", "ada", 2],
      ["Bo", null, 1],
      ["cy", "cy", 1],
    ]);
  });

  test("a bot that changed a repository three times or more is told by its name, the one that did most", () => {
    const bots = (names: string[]) => names.map((n) => author(n, n));
    expect(
      botOf(bots(["buildbot-x[bot]", "buildbot-x[bot]", "other-bot[bot]", "buildbot-x[bot]"])),
    ).toEqual({
      name: "buildbot-x",
      commits: 3,
    });
    expect(botOf(bots(["buildbot-x[bot]", "buildbot-x[bot]", "Ada"]))).toBeNull();
    expect(botOf(bots(["Ada", "Ada", "Ada"]))).toBeNull();
  });

  test("a bot is counted only where history was read", () => {
    const said = repoOf(
      asNode(
        node({ name: "a", commits: ["buildbot-x[bot]", "buildbot-x[bot]", "buildbot-x[bot]"] }, 0),
      ),
    );
    expect(said.bot).toEqual({ name: "buildbot-x", commits: 3 });
    expect(said.people).toEqual([]);
    expect(repoOf(asNode(node({ name: "b", history: false }, 1))).bot).toBeNull();
  });

  test("a repository only a bot changes has nobody to ask, and still a day it last changed", () => {
    const base = node({ name: "a", commits: ["bot"] }, 0);
    const botted = {
      ...base,
      defaultBranchRef: {
        target: {
          ...base.defaultBranchRef.target,
          last: {
            nodes: [{ committedDate: "2026-12-20T00:00:00Z", ...author("dependabot[bot]", null) }],
          },
        },
      },
    };
    const row = repoOf(asNode(botted));
    expect(row.last).toBeNull();
    expect(row.lastAt).toBe(Date.UTC(2026, 11, 20) / 1000);
  });

  test("a repository without a default branch is read as having no commits, one whose history is hidden as unknown", () => {
    const empty = repoOf(
      asNode({ ...node({ name: "a" }, 0), isEmpty: true, defaultBranchRef: null }),
    );
    expect([empty.shown, empty.commits90, empty.months?.length]).toEqual([true, 0, 12]);
    const hidden = repoOf(asNode(node({ name: "b", history: false }, 1)));
    expect([hidden.shown, hidden.commits90, hidden.months, hidden.people]).toEqual([
      false,
      null,
      null,
      [],
    ]);
  });

  test("a repository whose branch GitHub does not show is not read as empty, and one whose months did not come is not read as quiet", () => {
    const hidden = repoOf(asNode({ ...node({ name: "a" }, 0), defaultBranchRef: null }));
    expect([hidden.shown, hidden.commits90, hidden.months]).toEqual([false, null, null]);
    const cut = node({ name: "b" }, 1);
    const target = cut.defaultBranchRef.target as Record<string, unknown>;
    delete target.m0;
    expect(repoOf(asNode(cut)).months).toBeNull();
  });

  test("twelve calendar months end with the one in progress", () => {
    const starts = monthStarts(FIXED);
    expect(starts).toHaveLength(12);
    expect(new Date(starts[0]! * 1000).toISOString().slice(0, 10)).toBe("2026-01-01");
    expect(new Date(starts[11]! * 1000).toISOString().slice(0, 10)).toBe("2026-12-01");
  });
});

describe("reading an account from GitHub alone", () => {
  test("lists every repository, asks for their details in batches and keeps the whole for the same reader", async () => {
    const { deps, gh } = await setUp(many(40));
    const found = await readEstate(deps, ada, "acme", 10_000, AT);
    if (found.state !== "ok") throw new Error("not ok");
    expect([found.kind, found.mine, found.total, found.done, found.more]).toEqual([
      "organization",
      false,
      40,
      40,
      false,
    ]);
    expect(found.repos.map((r) => r.name).slice(0, 3)).toEqual(["p00", "p01", "p02"]);
    expect(found.repos[1]).toMatchObject({
      sizeKb: 1_200,
      pulls: 2,
      issues: 5,
      license: "MIT",
      commits90: 4,
      people: [
        { name: "Ada", commits: 3 },
        { name: "Bo", commits: 1 },
      ],
    });
    const details = gh.asked.filter((a) => a.name === "EstateDetail");
    expect(details).toHaveLength(Math.ceil(40 / ESTATE_BATCH));
    expect(details.every((d) => d.ids!.length <= ESTATE_BATCH && d.auth === "Bearer ghu_ada")).toBe(
      true,
    );
    const before = gh.asked.length;
    const again = await readEstate(deps, ada, "acme", 10_000, AT);
    expect(again).toEqual(found);
    expect(gh.asked).toHaveLength(before);
  });

  test("a second reader asks again with their own token: nothing kept for one is told to another", async () => {
    const { deps, gh } = await setUp(many(3));
    await readEstate(deps, ada, "acme", 10_000, AT);
    const before = gh.asked.length;
    await readEstate(deps, bo, "acme", 10_000, AT);
    const mine = gh.asked.slice(before);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((a) => a.auth === "Bearer ghu_bo")).toBe(true);
  });

  test("only a repository pushed to lately is asked for its history, one pushed to this year for its months, an older one for neither", async () => {
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const { deps, gh } = await setUp([
      {
        name: "live",
        commits: ["Ada", "Ada", "Ada"],
        months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1],
      },
      {
        name: "mid",
        pushed: ago(200),
        commits: ["Ada"],
        months: [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0],
      },
      {
        name: "dead",
        pushed: ago(400),
        commits: ["Ada"],
        months: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      },
    ]);
    const found = await readEstate(deps, ada, "acme", 10_000, AT);
    if (found.state !== "ok") throw new Error("not ok");
    const asked = gh.asked
      .filter((a) => a.name === "EstateDetail")
      .map((a) => [a.ids, /recent: history/.test(a.query), /m0: history/.test(a.query)])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    expect(asked).toEqual([
      [["R_dead"], false, false],
      [["R_live"], true, true],
      [["R_mid"], false, true],
    ]);
    expect(
      found.repos.map((r) => [r.name, r.commits90, r.months?.reduce((a, b) => a + b, 0)]),
    ).toEqual([
      ["live", 3, 3],
      ["mid", 0, 1],
      ["dead", 0, 0],
    ]);
    expect(found.repos.map((r) => r.people.length)).toEqual([1, 0, 0]);
  });

  test("the list of an account is asked again every ten minutes: a repository that left it is gone and one that turned private says so, while the details stay kept", async () => {
    const fakes: Fake[] = [
      { name: "live", commits: ["Ada", "Ada", "Ada"] },
      { name: "vault", private: true, commits: ["Ada"] },
      { name: "site", commits: [] },
    ];
    const { deps, gh } = await setUp(fakes);
    const count = (name: string) => gh.asked.filter((a) => a.name === name).length;
    const expire = () =>
      deps.db
        .update(schema.githubCache)
        .set({ until: 1 })
        .where(like(schema.githubCache.body, '%"repositoryOwner"%'));
    const first = await readEstate(deps, ada, "acme", 10_000, AT);
    if (first.state !== "ok") throw new Error("not ok");
    expect(first.repos.map((r) => r.name)).toEqual(["live", "vault", "site"]);
    const lists = count("EstateList");
    const details = count("EstateDetail");
    await readEstate(deps, ada, "acme", 10_000, AT);
    expect([count("EstateList"), count("EstateDetail")]).toEqual([lists, details]);
    await expire();
    fakes[0]!.private = true;
    const turned = await readEstate(deps, ada, "acme", 10_000, AT);
    if (turned.state !== "ok") throw new Error("not ok");
    expect(count("EstateList")).toBe(lists + 1);
    expect(count("EstateDetail")).toBe(details);
    expect(turned.repos.map((r) => [r.name, r.private])).toEqual([
      ["live", true],
      ["vault", true],
      ["site", false],
    ]);
    await expire();
    fakes.splice(1, 1);
    const left = await readEstate(deps, ada, "acme", 10_000, AT);
    if (left.state !== "ok") throw new Error("not ok");
    expect(left.repos.map((r) => r.name)).toEqual(["live", "site"]);
    expect(left.total).toBe(2);
  });

  test("with no time to wait it says how far it is, and whoever asks meanwhile joins the one reading", async () => {
    const gh = github(many(40));
    const { fetcher, go } = heldBack(gh.fetcher);
    const deps = await testDeps({
      github: { api: "http://github.test", token: "site token", fetcher },
    });
    const first = await readEstate(deps, ada, "acme", 0, AT);
    expect(first).toEqual({ state: "reading", total: 0, done: 0 });
    const waiting = Promise.all([
      readEstate(deps, ada, "acme", 10_000, AT),
      readEstate(deps, ada, "acme", 10_000, AT),
    ]);
    go();
    const both = await waiting;
    expect(both.map((e) => e.state === "ok" && e.done)).toEqual([40, 40]);
    expect(gh.asked.filter((a) => a.name === "EstateList")).toHaveLength(1);
    expect(gh.asked.filter((a) => a.name === "EstateDetail")).toHaveLength(
      Math.ceil(40 / ESTATE_BATCH),
    );
  });

  test("a reading that could not finish is told to who asks next without waiting, not begun again", async () => {
    let asked = 0;
    const { fetcher, go } = heldBack((async () => {
      asked++;
      return new Response("{}", { status: 401 });
    }) as typeof fetch);
    const deps = await testDeps({ github: { api: "http://github.test", fetcher } });
    expect(await readEstate(deps, ada, "acme", 0, AT)).toMatchObject({ state: "reading" });
    go();
    expect(await readEstate(deps, ada, "acme", 1_000, AT)).toEqual({ state: "sign_in" });
    expect(await readEstate(deps, ada, "acme", 0, AT)).toEqual({ state: "sign_in" });
    expect(asked).toBe(1);
  });

  test("it stops kindly when GitHub says the reader's allowance is below what is kept back", async () => {
    const { deps } = await setUp(many(60), { remaining: 50 });
    const found = await readEstate(deps, ada, "acme", 10_000, AT);
    if (found.state !== "ok") throw new Error("not ok");
    expect(found.done).toBeLessThan(found.total);
    expect(found.stopped?.resetAt).toBe(AT + 3_000);
    expect(lowAllowance("u1")).toEqual({ resetAt: AT + 3_000 });
    expect(lowAllowance("u2")).toBeNull();
  });

  test("a batch GitHub cannot answer is halved, and a repository that still fails is kept as a name", async () => {
    const { deps, gh } = await setUp(many(4), {
      fail: (ids) => (ids.includes("R_p01") ? 502 : null),
    });
    const found = await readEstate(deps, ada, "acme", 10_000, AT);
    if (found.state !== "ok") throw new Error("not ok");
    expect(found.done).toBe(4);
    expect(found.repos.map((r) => [r.name, r.shown])).toEqual([
      ["p00", true],
      ["p01", false],
      ["p02", true],
      ["p03", true],
    ]);
    expect(gh.asked.filter((a) => a.name === "EstateDetail").length).toBeGreaterThan(2);
  });

  test("an account GitHub does not know, and a token GitHub no longer takes", async () => {
    const { deps } = await setUp(many(1));
    expect(await readEstate(deps, ada, "nobody", 1_000, AT)).toEqual({ state: "not_found" });
    const lost = await testDeps({
      github: {
        api: "http://github.test",
        fetcher: (async () => new Response("{}", { status: 401 })) as typeof fetch,
      },
    });
    expect(await readEstate(lost, ada, "acme", 1_000, AT)).toEqual({ state: "sign_in" });
  });

  test("a person's own account is theirs, and the hourly limit counts a reading, not each look", async () => {
    const { deps } = await setUp(many(2), { type: "User" });
    const mine = await readEstate(deps, ada, "ada", 10_000, AT);
    if (mine.state !== "ok") throw new Error("not ok");
    expect([mine.kind, mine.mine]).toEqual(["user", true]);
    for (let i = 0; i < ORG_LIMIT.max + 5; i++) await readEstate(deps, ada, "ada", 10_000, AT);
  });

  test("a reader who has started many readings this hour is asked to wait before GitHub is asked", async () => {
    const { deps, gh } = await setUp(many(2));
    for (let i = 0; i < ORG_LIMIT.max; i++) await allow(deps.db, ORG_LIMIT, "user:u1");
    await expect(readEstate(deps, ada, "acme", 10_000, AT)).rejects.toMatchObject({ status: 429 });
    expect(gh.asked).toEqual([]);
  });
});
