import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vite-plus/test";
import { forgetGitHubLimits, schema, type Db } from "@commitscape/server";
import { repo } from "./gitdata/fixture";
import {
  authorsIn,
  accountsFor,
  authorsQuery,
  COMMITS_PER_QUERY,
  FEWEST_PER_QUERY,
  noreplyLogin,
  QUERIES_AT_ONCE,
  signaturesOf,
  type Signature,
} from "./accounts";

const migrations = fileURLToPath(new URL("../../../packages/server/drizzle", import.meta.url));

async function database(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: migrations });
  return db as unknown as Db;
}

const sha = (n: number) => n.toString(16).padStart(40, "0");
const sig = (email: string, commits: number, n: number): Signature => ({
  email,
  name: email,
  commits,
  sha: sha(n),
});

type Asked = {
  url: string;
  owner: unknown;
  name: unknown;
  oids: string[];
  auth: string | undefined;
};

function graphqlGitHub(answer?: (oid: string) => string | null, status = 200) {
  const asked: Asked[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as {
      query: string;
      variables: Record<string, unknown>;
    };
    const fields = [...body.query.matchAll(/(c\d+): object\(oid: "([0-9a-f]{40})"\)/g)];
    asked.push({
      url,
      owner: body.variables.owner,
      name: body.variables.name,
      oids: fields.map((m) => m[2] ?? ""),
      auth: (init.headers as Record<string, string>).authorization,
    });
    if (status !== 200) return new Response("{}", { status });
    const repository = Object.fromEntries(
      fields.map((m) => {
        const oid = m[2] ?? "";
        const n = Number.parseInt(oid, 16);
        if (n % 7 === 0) return [m[1], null];
        const login = answer ? answer(oid) : `user${n}`;
        return [m[1], { author: { user: login ? { login } : null } }];
      }),
    );
    return Response.json({
      data: {
        repository,
        rateLimit: {
          limit: 5000,
          remaining: 4999,
          resetAt: new Date(Date.now() + 3600_000).toISOString(),
        },
      },
    });
  }) as unknown as typeof fetch;
  return { asked, fetcher };
}

test("signatures are read as commitscape writes them, and a noreply address names its login", () => {
  expect(
    signaturesOf(
      JSON.stringify([{ email: "a@x", name: "A", commits: 2, sha: sha(1) }, { email: 3 }]),
    ),
  ).toEqual([{ email: "a@x", name: "A", commits: 2, sha: sha(1) }]);
  expect(noreplyLogin("12345+Octo-Cat@users.noreply.github.com")).toBe("Octo-Cat");
  expect(noreplyLogin("octocat@users.noreply.github.com")).toBe("octocat");
  expect(noreplyLogin("49699333+dependabot[bot]@users.noreply.github.com")).toBe("dependabot[bot]");
  expect(noreplyLogin("ada@example.com")).toBeNull();
});

test("git tells of each author's commits what the engine will: how many, the newest by its time and then its id, most commits first", async () => {
  const r = repo();
  const first = r.commit({ a: "1" }, "one", "Ada", 0);
  const bob = r.commit({ a: "2" }, "two", "Bob", 1);
  r.sh(r.origin, "checkout", "-q", "-b", "side");
  const x = r.commit({ b: "1" }, "x", "Ada", 2);
  r.sh(r.origin, "checkout", "-q", "main");
  const y = r.commit({ c: "1" }, "y", "Ada", 2);
  const cy = r.commit({ d: "1" }, "older than its parent", "Cy", 1);
  r.sync();
  const told = await authorsIn(r.clone, {}, 30_000, []);
  expect(told.map((a) => [a.email, a.commits, a.sha])).toEqual([
    ["ada@example.com", 3, [x, y].sort().at(-1)],
    ["bob@example.com", 1, bob],
    ["cy@example.com", 1, cy],
  ]);
  const since = await authorsIn(r.clone, {}, 30_000, [first]);
  expect(since.map((a) => [a.email, a.commits])).toEqual([
    ["ada@example.com", 2],
    ["bob@example.com", 1],
    ["cy@example.com", 1],
  ]);
});

test("the authors of several commits are asked in one GraphQL query", () => {
  expect(authorsQuery([sha(1), sha(2)])).toBe(
    `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { c0: object(oid: "${sha(1)}") { ... on Commit { author { user { login } } } } c1: object(oid: "${sha(2)}") { ... on Commit { author { user { login } } } } } }`,
  );
});

test("logins are asked for the emails with most commits, up to the cap, a few commits to a query, and each commit's answer is kept for the next Build", async () => {
  forgetGitHubLimits();
  const db = await database();
  const gh = graphqlGitHub();
  const api = { api: "http://gh.test/", token: "t", fetcher: gh.fetcher };
  const list = [
    ...Array.from({ length: 260 }, (_, i) => sig(`p${i}@x`, 1000 - i, i + 1)),
    sig("1+bot[bot]@users.noreply.github.com", 5000, 9999),
  ];
  const first = await accountsFor(
    db,
    api,
    { owner: "acme", name: "rocket", scope: "public" },
    list,
    250,
  );
  const queries = QUERIES_AT_ONCE;
  expect(gh.asked.map((a) => a.oids.length)).toEqual([...Array(queries - 1).fill(21), 19]);
  expect(
    gh.asked.every(
      (a) =>
        a.url === "http://gh.test/graphql" &&
        a.owner === "acme" &&
        a.name === "rocket" &&
        a.auth === "Bearer t",
    ),
  ).toBe(true);
  expect(gh.asked.flatMap((a) => a.oids).sort()).toEqual(
    Array.from({ length: 250 }, (_, i) => sha(i + 1)),
  );
  expect(first).toMatchObject({ asked: 250, requests: queries });
  expect(first.accounts["1+bot[bot]@users.noreply.github.com"]).toBe("bot[bot]");
  expect(first.accounts["p0@x"]).toBe("user1");
  expect(first.accounts["p6@x"]).toBeUndefined();
  expect(first.accounts["p250@x"]).toBeUndefined();
  expect(Object.keys(first.accounts)).toHaveLength(1 + 250 - Math.floor(250 / 7));

  const again = await accountsFor(
    db,
    api,
    { owner: "acme", name: "rocket", scope: "public" },
    list,
    250,
  );
  expect(again.accounts).toEqual(first.accounts);
  const missing = Math.floor(250 / 7);
  const few = Math.ceil(missing / FEWEST_PER_QUERY);
  expect(again).toMatchObject({ requests: few, asked: missing });
  const late = gh.asked.slice(queries).flatMap((a) => a.oids);
  expect(late.every((o) => Number.parseInt(o, 16) % 7 === 0)).toBe(true);

  await accountsFor(db, api, { owner: "acme", name: "rocket", scope: "acme/rocket" }, list, 250);
  expect(gh.asked.length).toBe(queries + few + queries);
});

test("the queries of a Build are asked at once, not one after another", async () => {
  forgetGitHubLimits();
  const db = await database();
  const gh = graphqlGitHub();
  let open = 0;
  let most = 0;
  const fetcher = (async (url: string, init: RequestInit) => {
    most = Math.max(most, ++open);
    await new Promise((r) => setTimeout(r, 40));
    open--;
    return gh.fetcher(url, init);
  }) as unknown as typeof fetch;
  await accountsFor(
    db,
    { api: "http://gh.test", token: "t", fetcher },
    { owner: "a", name: "b", scope: "public" },
    Array.from({ length: 4 * FEWEST_PER_QUERY }, (_, i) => sig(`p${i}@x`, 1000 - i, i + 1)),
    300,
  );
  expect(most).toBe(4);
});

test("a commit whose author GitHub links to no account is kept as having none, and nothing is asked without a token", async () => {
  forgetGitHubLimits();
  const db = await database();
  const gh = graphqlGitHub(() => null);
  const list = [sig("one@x", 3, 1), sig("two@x", 2, 2)];
  const none = await accountsFor(
    db,
    { api: "http://gh.test", token: null, fetcher: gh.fetcher },
    { owner: "a", name: "b", scope: "public" },
    list,
    300,
  );
  expect(none).toEqual({ accounts: {}, asked: 0, requests: 0 });
  expect(gh.asked).toHaveLength(0);
  const found = await accountsFor(
    db,
    { api: "http://gh.test", token: "t", fetcher: gh.fetcher },
    { owner: "a", name: "b", scope: "public" },
    list,
    300,
  );
  expect(found).toEqual({ accounts: {}, asked: 2, requests: 1 });
  expect(
    (
      await accountsFor(
        db,
        { api: "http://gh.test", token: "t", fetcher: gh.fetcher },
        { owner: "a", name: "b", scope: "public" },
        list,
        300,
      )
    ).requests,
  ).toBe(0);
});

test("a rate limit stops the asking and keeps what was found", async () => {
  forgetGitHubLimits();
  const db = await database();
  const gh = graphqlGitHub(undefined, 403);
  const most = 2 * QUERIES_AT_ONCE * COMMITS_PER_QUERY;
  const list = Array.from({ length: most }, (_, i) => sig(`p${i}@x`, most - i, i + 1));
  const found = await accountsFor(
    db,
    { api: "http://gh.test", token: "t", fetcher: gh.fetcher },
    { owner: "a", name: "b", scope: "public" },
    list,
    most,
  );
  expect(found.accounts).toEqual({});
  expect(gh.asked.length).toBeLessThanOrEqual(QUERIES_AT_ONCE);
});
