import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vite-plus/test";
import { checkSecondsOf, PULLS_VERSION, schema, type Db } from "@commitscape/server";
import { GitHubError, limited } from "./github";
import {
  closeRows,
  cursorsOf,
  cursorText,
  loginOf,
  pullRow,
  readPulls,
  reviewRows,
  type Node,
  type Pace,
} from "./pulls";

const { pullCloses, pullRequests, pullReviews, repositories } = schema;
const migrations = fileURLToPath(new URL("../../../packages/server/drizzle", import.meta.url));

const who = (login: string, type = "User") => ({ __typename: type, login });
const node = (
  number: number,
  updatedAt: string,
  author: ReturnType<typeof who>,
  reviewers: string[] = [],
  mergedAt: string | null = null,
  state: string = mergedAt ? "MERGED" : "OPEN",
): Node => ({
  number,
  title: `PR ${number}`,
  state,
  createdAt: "2026-01-01T00:00:00Z",
  mergedAt,
  updatedAt,
  additions: number * 10,
  deletions: number,
  headRefName: null,
  author,
  reviews: {
    nodes: reviewers.map((r, i) => ({
      author: who(r),
      submittedAt: `2026-02-0${i + 1}T00:00:00Z`,
      state: "COMMENTED",
    })),
  },
});

type Call = { states: string[] | null; after: string | null; first: number };
type Asked = { numbers: number[]; late: boolean; recent: boolean };

type Fake = {
  per?: number;
  decisions?: Record<number, string>;
  open?: Record<string, unknown> | null;
  answer?: (n: number, call: Call) => Response | Error | null;
  details?: (asked: Asked) => Response | null;
  rate?: (n: number) => { remaining: number; resetAt: string };
  private?: boolean;
  total?: number;
};

const DETAILS = [
  "additions",
  "deletions",
  "reviews",
  "headRefOid",
  "statusCheckRollup",
  "closingIssuesReferences",
  "changedFiles",
  "commits",
  "mergedBy",
  "headRepositoryOwner",
  "start",
  "files",
];

const listed = (n: Node) =>
  Object.fromEntries(Object.entries(n).filter(([field]) => !DETAILS.includes(field)));

const detailsOf = (n: Node, fields: string) =>
  Object.fromEntries(
    Object.entries({ commits: { totalCount: 1 }, ...n }).filter(
      ([field]) => DETAILS.includes(field) && new RegExp(`\\b${field}\\b`).test(fields),
    ),
  );

function github(all: Node[], how: Fake = {}) {
  const calls: Call[] = [];
  const asked: Asked[] = [];
  const decided: number[] = [];
  const sorted = () =>
    [...all].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.number - a.number);
  const fetcher = (async (_url: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body)) as {
      query: string;
      variables: { after: string | null; first: number; states: string[] | null };
    };
    if (query.includes("pullRequest(number:") && !query.includes("reviewDecision")) {
      const numbers = [...query.matchAll(/pullRequest\(number: (\d+)\)/g)].map((m) => Number(m[1]));
      const fields = query.slice(query.indexOf("fragment"));
      const one = {
        numbers,
        late: query.includes("mergedBy"),
        recent: query.includes("files(") || query.includes("headRefOid"),
      };
      asked.push(one);
      return (
        how.details?.(one) ??
        Response.json({
          data: {
            repository: Object.fromEntries(
              numbers.flatMap((number) => {
                const found = all.find((n) => n.number === number);
                return found ? [[`p${number}`, detailsOf(found, fields)]] : [];
              }),
            ),
          },
        })
      );
    }
    if (query.includes("pullRequest(number:")) {
      if (how.open) return Response.json({ data: { repository: how.open } });
      const numbers = [...query.matchAll(/pullRequest\(number: (\d+)\)/g)].map((m) => Number(m[1]));
      decided.push(...numbers);
      return Response.json({
        data: {
          repository: Object.fromEntries(
            numbers.map((n) => [
              `p${n}`,
              { number: n, reviewDecision: how.decisions?.[n] ?? null },
            ]),
          ),
        },
      });
    }
    const call: Call = {
      states: variables.states,
      after: variables.after,
      first: variables.first,
    };
    calls.push(call);
    const forced = how.answer?.(calls.length, call);
    if (forced instanceof Error) throw forced;
    if (forced) return forced;
    const of = sorted().filter((p) => !call.states || call.states.includes(p.state));
    const from = call.after ? Number(call.after) : 0;
    const take = Math.min(call.first, how.per ?? call.first);
    return Response.json({
      data: {
        ...(how.rate ? { rateLimit: how.rate(calls.length) } : {}),
        repository: {
          isPrivate: how.private ?? false,
          pullRequests: {
            totalCount: how.total ?? of.length,
            pageInfo: { hasNextPage: from + take < of.length, endCursor: String(from + take) },
            nodes: of.slice(from, from + take).map(listed),
          },
        },
      },
    });
  }) as unknown as typeof fetch;
  return { calls, asked, decided, gh: { api: "http://github.test", token: "t", fetcher } };
}

const NOW = Date.parse("2026-04-01T00:00:00Z");

function pace(): Pace & { sleeps: number[] } {
  const sleeps: number[] = [];
  return {
    sleeps,
    at: () => NOW,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  };
}

const soon = () => Date.now() + 60_000;

async function database(version = PULLS_VERSION): Promise<Db> {
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: migrations });
  await db
    .insert(repositories)
    .values({ id: "acme/rocket", owner: "acme", name: "rocket", pullsVersion: version });
  return db;
}

const repo = async (db: Db) => (await db.select().from(repositories))[0];

test("the first read takes the open ones first, then the merged and closed ones newest first, with every review; later reads stop at the last one read", async () => {
  const db = await database(0);
  const first = github(
    [
      node(5, "2026-03-06T00:00:00Z", who("Alice")),
      node(
        4,
        "2026-03-05T00:00:00Z",
        who("Alice"),
        ["bob", "bob", "alice"],
        "2026-03-04T00:00:00Z",
      ),
      node(3, "2026-03-04T00:00:00Z", who("renovate", "Bot")),
      node(2, "2026-03-03T00:00:00Z", who("cy"), [], null, "CLOSED"),
      node(1, "2026-03-01T00:00:00Z", who("bob"), ["Alice"], "2026-03-01T00:00:00Z"),
    ],
    { per: 2 },
  );
  expect(
    await readPulls(db, first.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ pages: 4, late: 0, done: true, whole: true, wait: null });
  expect(first.calls.map((c) => [c.states, c.after])).toEqual([
    [["OPEN"], null],
    [["MERGED", "CLOSED"], null],
    [["MERGED", "CLOSED"], "2"],
    [null, null],
  ]);
  expect(
    (await db.select().from(pullRequests))
      .map((p) => [p.number, p.author, p.state, p.additions])
      .sort(),
  ).toEqual([
    [1, "bob", "MERGED", 10],
    [2, "cy", "CLOSED", 20],
    [3, "renovate[bot]", "OPEN", 30],
    [4, "alice", "MERGED", 40],
    [5, "alice", "OPEN", 50],
  ]);
  expect(
    (await db.select().from(pullReviews)).map((r) => [r.number, r.reviewer, r.reviews]).sort(),
  ).toEqual([
    [1, "alice", 1],
    [4, "bob", 2],
  ]);
  expect([...new Set(first.decided)].sort()).toEqual([3, 5]);
  expect(await repo(db)).toMatchObject({
    pullsAt: "2026-03-06T00:00:00Z",
    pullsVersion: PULLS_VERSION,
    pullsCursor: null,
    pullsMark: null,
  });
  const later = github([
    node(6, "2026-03-09T00:00:00Z", who("carol")),
    node(5, "2026-03-08T00:00:00Z", who("alice"), ["carol"], "2026-03-07T00:00:00Z"),
    node(4, "2026-03-05T00:00:00Z", who("alice"), ["bob"], "2026-03-04T00:00:00Z"),
  ]);
  expect(
    await readPulls(db, later.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ pages: 1, pulls: 2, done: true, whole: false });
  expect(later.calls.map((c) => [c.states, c.after])).toEqual([[null, null]]);
  expect((await db.select().from(pullReviews)).map((r) => [r.number, r.reviewer]).sort()).toEqual([
    [1, "alice"],
    [4, "bob"],
    [5, "carol"],
  ]);
  expect((await repo(db))?.pullsAt).toBe("2026-03-09T00:00:00Z");
});

test("a read past its time stops without moving the mark, so the next one starts again", async () => {
  const db = await database();
  const slow = github([node(1, "2026-03-01T00:00:00Z", who("bob"))]);
  expect(
    await readPulls(db, slow.gh, "acme/rocket", "acme", "rocket", Date.now() - 1, pace()),
  ).toMatchObject({ done: false, pages: 0 });
  expect((await repo(db))?.pullsAt).toBeNull();
});

test("a first read cut off keeps every page and goes on from where it stood, then reads what changed while it ran", async () => {
  const db = await database(0);
  const nodes = [
    node(3, "2026-03-03T00:00:00Z", who("ada")),
    node(2, "2026-03-02T00:00:00Z", who("ada")),
    node(1, "2026-03-01T00:00:00Z", who("ada"), [], "2026-03-01T00:00:00Z"),
  ];
  const first = github(nodes, { per: 1 });
  const slow = {
    ...first.gh,
    fetcher: (async (url: string, init: RequestInit) => {
      await new Promise((r) => setTimeout(r, 300));
      return (first.gh.fetcher as typeof fetch)(url, init);
    }) as unknown as typeof fetch,
  };
  expect(
    await readPulls(db, slow, "acme/rocket", "acme", "rocket", Date.now() + 150, pace()),
  ).toMatchObject({ done: false, whole: true, pages: 1, pulls: 1 });
  expect(await repo(db)).toMatchObject({
    pullsVersion: 0,
    pullsMark: "2026-03-31T23:59:00Z",
    pullsCursor: "1|",
    pullsAt: null,
    pullsReadAt: null,
  });
  const again = github(
    [node(4, "2026-03-09T00:00:00Z", who("bob"), [], "2026-03-09T00:00:00Z"), ...nodes],
    {
      per: 1,
    },
  );
  expect(
    await readPulls(db, again.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ done: true, whole: true });
  expect(again.calls.map((c) => [c.states, c.after])).toEqual([
    [["OPEN"], "1"],
    [["MERGED", "CLOSED"], null],
    [["MERGED", "CLOSED"], "1"],
    [null, null],
  ]);
  expect(
    (await db.select({ n: pullRequests.number }).from(pullRequests)).map((r) => r.n).sort(),
  ).toEqual([1, 2, 3, 4]);
  expect(await repo(db)).toMatchObject({
    pullsVersion: PULLS_VERSION,
    pullsAt: "2026-03-09T00:00:00Z",
    pullsCursor: null,
    pullsMark: null,
  });
});

test("a cursor from before the open ones were read first stands for the merged and closed ones, and the open ones are read from the start", async () => {
  const db = await database(0);
  await db.update(repositories).set({ pullsCursor: "1", pullsMark: "2026-03-05T00:00:00Z" });
  const read = github(
    [
      node(3, "2026-03-05T00:00:00Z", who("ada")),
      node(2, "2026-03-04T00:00:00Z", who("ada"), [], "2026-03-04T00:00:00Z"),
      node(1, "2026-03-03T00:00:00Z", who("ada"), [], "2026-03-03T00:00:00Z"),
    ],
    { per: 5 },
  );
  await readPulls(db, read.gh, "acme/rocket", "acme", "rocket", soon(), pace());
  expect(read.calls.slice(0, 2).map((c) => [c.states, c.after])).toEqual([
    [["OPEN"], null],
    [["MERGED", "CLOSED"], "1"],
  ]);
});

test("a cursor GitHub no longer knows is dropped and that part is read again from its start", async () => {
  const db = await database(0);
  await db.update(repositories).set({ pullsCursor: "7|", pullsMark: "2026-03-05T00:00:00Z" });
  const read = github([node(1, "2026-03-03T00:00:00Z", who("ada"))], {
    answer: (_n, call) =>
      call.after === "7" ? Response.json({ errors: [{ message: "bad cursor" }] }) : null,
  });
  expect(
    await readPulls(db, read.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ done: true });
  expect(read.calls.slice(0, 2).map((c) => [c.states, c.after])).toEqual([
    [["OPEN"], "7"],
    [["OPEN"], null],
  ]);
});

test("the cursors of a first read are kept as one text and read back", () => {
  expect(cursorText({ open: "a", rest: null })).toBe("a|");
  expect(cursorText({ open: "-", rest: "b" })).toBe("-|b");
  expect(cursorsOf(null)).toEqual({ open: null, rest: null });
  expect(cursorsOf("a|")).toEqual({ open: "a", rest: null });
  expect(cursorsOf("-|b")).toEqual({ open: "-", rest: "b" });
  expect(cursorsOf("legacy")).toEqual({ open: null, rest: "legacy" });
});

test("a page GitHub takes too long over, or answers broken, is asked for again in halves", async () => {
  const db = await database();
  const read = github([node(1, "2026-03-01T00:00:00Z", who("ada"), [], "2026-03-01T00:00:00Z")], {
    answer: (n) =>
      n === 1
        ? new Response("{}", { status: 502 })
        : n === 2
          ? new Response('{"data":', { status: 200 })
          : null,
  });
  const quick = pace();
  expect(
    await readPulls(db, read.gh, "acme/rocket", "acme", "rocket", soon(), quick),
  ).toMatchObject({ done: true, pulls: 1 });
  expect(read.calls.map((c) => c.first)).toEqual([25, 12, 6]);
  expect(quick.sleeps).toEqual([]);
});

test("a limit with a time from GitHub is waited out, and one with none is waited out for longer each time", async () => {
  const db = await database();
  const nodes = [node(1, "2026-03-01T00:00:00Z", who("ada"), [], "2026-03-01T00:00:00Z")];
  const told = github(nodes, {
    answer: (n) =>
      n === 1 ? new Response("{}", { status: 403, headers: { "retry-after": "30" } }) : null,
  });
  const first = pace();
  expect(
    await readPulls(db, told.gh, "acme/rocket", "acme", "rocket", soon(), first),
  ).toMatchObject({ done: true, pulls: 1 });
  expect(first.sleeps).toEqual([30_000]);

  const other = await database();
  const reset = Math.floor(Date.now() / 1000) + 20;
  const stamped = github(nodes, {
    answer: (n) =>
      n === 1
        ? new Response("{}", {
            status: 429,
            headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(reset) },
          })
        : null,
  });
  const second = pace();
  await readPulls(other, stamped.gh, "acme/rocket", "acme", "rocket", soon(), second);
  expect(second.sleeps).toHaveLength(1);
  expect(second.sleeps[0]).toBeGreaterThanOrEqual(19_000);
  expect(second.sleeps[0]).toBeLessThanOrEqual(21_000);

  const secondary = JSON.stringify({
    message:
      "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
  });
  const silent = github(nodes, {
    answer: (n) => (n <= 2 ? new Response(secondary, { status: 403 }) : null),
  });
  const third = pace();
  expect(
    await readPulls(
      await database(),
      silent.gh,
      "acme/rocket",
      "acme",
      "rocket",
      Date.now() + 600_000,
      third,
    ),
  ).toMatchObject({ done: false, pages: 0, wait: 120 });
  expect(third.sleeps).toEqual([60_000]);

  const long = github(nodes, {
    answer: () => new Response("{}", { status: 403, headers: { "retry-after": "3000" } }),
  });
  const fourth = pace();
  expect(
    await readPulls(await database(), long.gh, "acme/rocket", "acme", "rocket", soon(), fourth),
  ).toMatchObject({ done: false, pages: 0, wait: 3000 });
  expect(fourth.sleeps).toEqual([]);
});

test("a spent rate limit that GraphQL reports in its answer is waited out too", async () => {
  const db = await database();
  const read = github([node(1, "2026-03-01T00:00:00Z", who("ada"), [], "2026-03-01T00:00:00Z")], {
    answer: (n) =>
      n === 1
        ? Response.json(
            { errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] },
            { headers: { "retry-after": "12" } },
          )
        : null,
  });
  const waits = pace();
  expect(
    await readPulls(db, read.gh, "acme/rocket", "acme", "rocket", soon(), waits),
  ).toMatchObject({ done: true, pulls: 1 });
  expect(waits.sleeps).toEqual([12_000]);
});

test("a connection that resets is tried again after a growing pause, and given up after six", async () => {
  const db = await database();
  const nodes = [node(1, "2026-03-01T00:00:00Z", who("ada"), [], "2026-03-01T00:00:00Z")];
  const once = github(nodes, {
    answer: (n) => (n === 1 ? new TypeError("fetch failed") : null),
  });
  const first = pace();
  expect(
    await readPulls(db, once.gh, "acme/rocket", "acme", "rocket", soon(), first),
  ).toMatchObject({ done: true, pulls: 1 });
  expect(first.sleeps).toEqual([2000]);

  const down = github(nodes, { answer: () => new Response("{}", { status: 503 }) });
  const second = pace();
  expect(
    await readPulls(await database(), down.gh, "acme/rocket", "acme", "rocket", soon(), second),
  ).toMatchObject({ done: false, pages: 0, wait: 60 });
  expect(down.calls).toHaveLength(7);
  expect(second.sleeps).toEqual([2000, 4000, 8000, 16_000, 32_000, 60_000]);
});

test("a failure in the middle of a first read leaves every page read, and the next read goes on from the last", async () => {
  const db = await database(0);
  const nodes = [
    node(3, "2026-03-03T00:00:00Z", who("ada")),
    node(2, "2026-03-02T00:00:00Z", who("ada")),
    node(1, "2026-03-01T00:00:00Z", who("ada")),
  ];
  const broken = github(nodes, {
    per: 1,
    answer: (n) => (n >= 3 ? new Response("{}", { status: 503 }) : null),
  });
  expect(
    await readPulls(db, broken.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ done: false, pages: 2, pulls: 2, wait: 60 });
  expect((await db.select().from(pullRequests)).map((p) => p.number).sort()).toEqual([2, 3]);
  expect(await repo(db)).toMatchObject({ pullsCursor: "2|", pullsReadAt: null, pullsVersion: 0 });
  const mended = github(nodes, { per: 1 });
  expect(
    await readPulls(db, mended.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ done: true, whole: true });
  expect(mended.calls[0]).toMatchObject({ states: ["OPEN"], after: "2" });
  expect((await db.select().from(pullRequests)).map((p) => p.number).sort()).toEqual([1, 2, 3]);
});

test("a read stops to spare the token's allowance when it runs low, and waits for GitHub's reset", async () => {
  const nodes = [
    node(2, "2026-03-02T00:00:00Z", who("ada"), [], "2026-03-02T00:00:00Z"),
    node(1, "2026-03-01T00:00:00Z", who("ada"), [], "2026-03-01T00:00:00Z"),
  ];
  const low = () => ({ remaining: 40, resetAt: new Date(Date.now() + 30_000).toISOString() });
  const near = github(nodes, { per: 1, rate: low });
  const waits = pace();
  await readPulls(await database(), near.gh, "acme/rocket", "acme", "rocket", soon(), waits);
  expect(waits.sleeps).toHaveLength(1);
  expect(waits.sleeps[0]).toBeGreaterThanOrEqual(30_000);
  expect(waits.sleeps[0]).toBeLessThanOrEqual(32_000);

  const far = github(nodes, { per: 1, rate: low });
  const short = await readPulls(
    await database(),
    far.gh,
    "acme/rocket",
    "acme",
    "rocket",
    Date.now() + 5000,
    pace(),
  );
  expect(short).toMatchObject({ done: false, pages: 1 });
  expect(short.wait).toBeGreaterThanOrEqual(30);
  expect(short.wait).toBeLessThanOrEqual(32);
});

test("merged and closed ones older than a year are read with fewer fields, and keep what an earlier read stored of them", async () => {
  const db = await database(0);
  const old = node(1, "2023-01-01T00:00:00Z", who("ada"), [], "2023-01-01T00:00:00Z");
  await db.insert(pullRequests).values(
    pullRow("acme/rocket", {
      ...old,
      headRefOid: "b".repeat(40),
      statusCheckRollup: { state: "SUCCESS" },
      files: { nodes: [{ path: "src/a.ts" }] },
    }),
  );
  await db
    .insert(pullCloses)
    .values({ repoId: "acme/rocket", number: 1, issue: 9, title: "Bug", state: "closed" });
  const read = github([
    node(3, "2026-03-20T00:00:00Z", who("ada"), [], "2026-03-20T00:00:00Z"),
    node(2, "2024-01-01T00:00:00Z", who("ada"), [], "2024-01-01T00:00:00Z"),
    {
      ...old,
      headRefOid: "c".repeat(40),
      statusCheckRollup: { state: "FAILURE" },
      files: { nodes: [] },
      commits: { totalCount: 4 },
    },
  ]);
  await readPulls(db, read.gh, "acme/rocket", "acme", "rocket", soon(), pace());
  expect(read.asked).toEqual([
    { numbers: [3], late: false, recent: true },
    { numbers: [2, 1], late: false, recent: false },
    { numbers: [3], late: true, recent: true },
    { numbers: [2, 1], late: true, recent: false },
  ]);
  const [one] = await db.select().from(pullRequests).where(eq(pullRequests.number, 1));
  expect(one).toMatchObject({
    checks: "success",
    folders: ["src"],
    headSha: "b".repeat(40),
    commits: 4,
  });
  expect(await db.select().from(pullCloses)).toHaveLength(1);
});

const merged = (number: number, day: number, more: Partial<Node> = {}): Node => ({
  ...node(
    number,
    `2026-03-0${day}T00:00:00Z`,
    who("ada"),
    ["bob"],
    `2026-03-0${day}T00:00:00Z`,
  ),
  ...more,
});

test("the whole list is kept before what GitHub is slow to say, and a read cut short there goes on with that alone", async () => {
  const db = await database(0);
  const nodes = [
    merged(3, 3, { commits: { totalCount: 7 }, mergedBy: who("Cy") }),
    merged(2, 2, { commits: { totalCount: 0 }, headRefOid: "a".repeat(40) }),
    merged(1, 1),
  ];
  const cut = github(nodes, {
    total: 1000,
    details: (asked) => (asked.late ? new Response("{}", { status: 503 }) : null),
  });
  expect(
    await readPulls(db, cut.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ done: false, pulls: 3, late: 0, wait: 60 });
  expect(
    (await db.select().from(pullRequests).orderBy(pullRequests.number)).map((p) => [
      p.additions,
      p.commits,
      p.mergedBy,
    ]),
  ).toEqual([
    [10, null, null],
    [20, null, null],
    [30, null, null],
  ]);
  expect(await db.select().from(pullReviews)).toHaveLength(3);
  expect(await repo(db)).toMatchObject({ pullsCursor: "-|-", pullsReadAt: null, pullsVersion: 0 });
  const again = github(nodes, { total: 1000 });
  expect(
    await readPulls(db, again.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ done: true, whole: true, late: 3 });
  expect(again.calls.map((c) => c.states)).toEqual([null]);
  expect(await repo(db)).toMatchObject({ pullsCursor: null, pullsVersion: PULLS_VERSION });
  expect(
    (await db.select().from(pullRequests).orderBy(pullRequests.number)).map((p) => [
      p.commits,
      p.mergedBy,
      p.headSha,
    ]),
  ).toEqual([
    [1, null, null],
    [0, null, null],
    [7, "cy", null],
  ]);
});

test("pages asked for ahead are kept in their order, and none after one that could not be read", async () => {
  const db = await database(0);
  const nodes = [merged(4, 4), merged(3, 3), merged(2, 2), merged(1, 1)];
  const cut = github(nodes, {
    per: 1,
    details: (asked) => (asked.numbers.includes(3) ? new Response("{}", { status: 503 }) : null),
  });
  expect(
    await readPulls(db, cut.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ done: false, pulls: 1, wait: 60 });
  expect((await db.select().from(pullRequests)).map((p) => p.number)).toEqual([4]);
  expect((await repo(db))?.pullsCursor).toBe("-|1");
  const again = github(nodes, { per: 1 });
  await readPulls(db, again.gh, "acme/rocket", "acme", "rocket", soon(), pace());
  expect(again.calls[0]).toMatchObject({ after: "1" });
  expect((await db.select().from(pullRequests)).map((p) => p.number).sort()).toEqual([1, 2, 3, 4]);
});

test("details GitHub takes too long over are asked for again in halves", async () => {
  const db = await database();
  const read = github([merged(3, 3), merged(2, 2), merged(1, 1)], {
    details: (asked) =>
      asked.numbers.length > 1 ? new Response("{}", { status: 502 }) : null,
  });
  const quick = pace();
  expect(
    await readPulls(db, read.gh, "acme/rocket", "acme", "rocket", soon(), quick),
  ).toMatchObject({ done: true, pulls: 3 });
  expect(quick.sleeps).toEqual([]);
  expect(await db.select().from(pullReviews)).toHaveLength(3);
});

test("a pull request GitHub lists and then gives nothing of is not left out in silence", async () => {
  const db = await database();
  const read = github([merged(1, 1)], {
    details: () => Response.json({ data: { repository: { p1: null } } }),
  });
  await expect(
    readPulls(db, read.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).rejects.toThrow("pull request 1");
  expect((await repo(db))?.pullsReadAt).toBeNull();
});

test("a pull request keeps who merged it, where it came from and went, its labels, counts and merge commit, and an open one its review decision", async () => {
  const db = await database();
  const full: Node = {
    ...node(7, "2026-03-07T00:00:00Z", who("Ada"), [], "2026-03-06T00:00:00Z"),
    closedAt: "2026-03-06T00:00:00Z",
    changedFiles: 4,
    isDraft: false,
    headRefName: "patch-1",
    baseRefName: "main",
    isCrossRepository: true,
    headRepositoryOwner: { login: "Ada" },
    mergedBy: who("Bob"),
    mergeCommit: { oid: "a".repeat(40) },
    labels: { nodes: [{ name: "bug", color: "d73a4a" }] },
    comments: { totalCount: 3 },
    commits: { totalCount: 2 },
  };
  const open = node(8, "2026-03-06T00:00:00Z", who("Cy"));
  const read = github([full, open], { decisions: { 8: "CHANGES_REQUESTED" } });
  await readPulls(db, read.gh, "acme/rocket", "acme", "rocket", soon(), pace());
  expect(read.decided).toEqual([8]);
  const [row, other] = await db.select().from(pullRequests).orderBy(pullRequests.number);
  expect(other?.reviewDecision).toBe("changes_requested");
  expect(row).toMatchObject({
    closedAt: Date.parse("2026-03-06T00:00:00Z") / 1000,
    changedFiles: 4,
    draft: false,
    headRef: "patch-1",
    baseRef: "main",
    fromFork: true,
    headOwner: "ada",
    mergedBy: "bob",
    mergeCommit: "a".repeat(40),
    reviewDecision: null,
    labels: [{ name: "bug", colour: "d73a4a" }],
    comments: 3,
    commits: 2,
  });
});

test("a reviewer's last word stands over later comments, and their first approval is kept", () => {
  const at = (d: number) => `2026-02-0${d}T00:00:00Z`;
  const n: Node = {
    ...node(1, at(9), who("ada")),
    reviews: {
      nodes: [
        { author: who("bob"), submittedAt: at(1), state: "COMMENTED" },
        { author: who("bob"), submittedAt: at(2), state: "CHANGES_REQUESTED" },
        { author: who("bob"), submittedAt: at(3), state: "APPROVED" },
        { author: who("bob"), submittedAt: at(4), state: "COMMENTED" },
        { author: who("cy"), submittedAt: at(5), state: "COMMENTED" },
        { author: who("cy"), submittedAt: null, state: "PENDING" },
        { author: who("ada"), submittedAt: at(6), state: "APPROVED" },
      ],
    },
  };
  const s = (d: string) => Date.parse(d) / 1000;
  expect(reviewRows("r", [n])).toEqual([
    {
      repoId: "r",
      number: 1,
      reviewer: "bob",
      reviews: 4,
      firstAt: s(at(1)),
      lastAt: s(at(4)),
      state: "approved",
      approvedAt: s(at(3)),
    },
    {
      repoId: "r",
      number: 1,
      reviewer: "cy",
      reviews: 1,
      firstAt: s(at(5)),
      lastAt: s(at(5)),
      state: "commented",
      approvedAt: null,
    },
  ]);
});

test("a bot's login is marked as one", () => {
  expect(loginOf(who("dependabot", "Bot"))).toBe("dependabot[bot]");
  expect(loginOf(who("github-actions[bot]", "Bot"))).toBe("github-actions[bot]");
  expect(loginOf(who("Alice"))).toBe("alice");
  expect(loginOf(null)).toBeNull();
});

test("a pull request keeps its head's checks, its first commit and the issues of its own repository it closes", () => {
  const n: Node = {
    ...node(7, "2026-03-05T00:00:00Z", who("ada"), [], "2026-03-05T00:00:00Z"),
    closingIssuesReferences: {
      nodes: [
        {
          number: 12,
          title: "It breaks",
          state: "CLOSED",
          repository: { nameWithOwner: "Acme/Rocket" },
        },
        {
          number: 3,
          title: "Elsewhere",
          state: "OPEN",
          repository: { nameWithOwner: "acme/other" },
        },
      ],
    },
    headRefOid: "a".repeat(40),
    statusCheckRollup: { state: "FAILURE" },
    start: { nodes: [{ commit: { authoredDate: "2025-12-31T00:00:00Z" } }] },
  };
  expect(pullRow("acme/rocket", n)).toMatchObject({
    headSha: "a".repeat(40),
    checks: "failure",
    firstCommitAt: Date.parse("2025-12-31T00:00:00Z") / 1000,
  });
  expect(closeRows("acme/rocket", [n], "acme", "rocket")).toEqual([
    { repoId: "acme/rocket", number: 7, issue: 12, title: "It breaks", state: "closed" },
  ]);
  expect(pullRow("acme/rocket", node(8, "2026-03-05T00:00:00Z", who("ada")))).toMatchObject({
    headSha: null,
    checks: null,
    firstCommitAt: null,
  });
});

test("an open pull request keeps who is asked to review it and when, how many checks passed and failed, and the folders of its files", async () => {
  const db = await database();
  const one: Node = {
    ...node(8, "2026-03-06T00:00:00Z", who("Cy")),
    files: {
      nodes: [
        { path: "src/engine/burn.ts" },
        { path: "src/engine/heat.ts" },
        { path: "README.md" },
      ],
    },
  };
  const read = github([one], {
    open: {
      p8: {
        number: 8,
        reviewDecision: "REVIEW_REQUIRED",
        reviewRequests: {
          nodes: [{ requestedReviewer: { login: "Ada" } }, { requestedReviewer: {} }],
        },
        requests: {
          nodes: [
            { createdAt: "2026-03-01T00:00:00Z", requestedReviewer: { login: "Ada" } },
            { createdAt: "2026-03-04T00:00:00Z", requestedReviewer: { login: "Ada" } },
            { createdAt: "2026-03-05T00:00:00Z", requestedReviewer: { login: "Bob" } },
          ],
        },
        head: {
          nodes: [
            {
              commit: {
                statusCheckRollup: {
                  state: "FAILURE",
                  contexts: {
                    checkRunCountsByState: [
                      { state: "SUCCESS", count: 11 },
                      { state: "FAILURE", count: 2 },
                      { state: "IN_PROGRESS", count: 1 },
                      { state: "SKIPPED", count: 3 },
                    ],
                    statusContextCountsByState: [{ state: "SUCCESS", count: 1 }],
                  },
                  times: {
                    pageInfo: { hasNextPage: false },
                    nodes: [
                      { startedAt: "2026-03-05T00:00:00Z", completedAt: "2026-03-05T00:08:00Z" },
                    ],
                  },
                },
              },
            },
          ],
        },
      },
    },
  });
  await readPulls(db, read.gh, "acme/rocket", "acme", "rocket", soon(), pace());
  const [row] = await db.select().from(pullRequests);
  expect(row).toMatchObject({
    reviewDecision: "review_required",
    asked: [{ login: "ada", at: Date.parse("2026-03-04T00:00:00Z") / 1000 }],
    checks: "failure",
    checksPassed: 12,
    checksFailed: 2,
    checksTotal: 15,
    checksSeconds: null,
    folders: ["src/engine", ""],
  });
});

test("checks took from the first one starting to the last one finishing, once none runs and all are listed", () => {
  const nodes = [
    { startedAt: "2026-03-05T00:01:00Z", completedAt: "2026-03-05T00:09:00Z" },
    { startedAt: "2026-03-05T00:00:00Z", completedAt: "2026-03-05T00:03:00Z" },
    {},
    null,
  ];
  const counts = { passed: 3, failed: 0, running: 0, total: 3 };
  const whole = { pageInfo: { hasNextPage: false }, nodes };
  expect(checkSecondsOf(whole, counts)).toBe(540);
  expect(checkSecondsOf(whole, { ...counts, running: 1 })).toBeNull();
  expect(checkSecondsOf({ ...whole, pageInfo: { hasNextPage: true } }, counts)).toBeNull();
  expect(checkSecondsOf({ ...whole, nodes: [{}] }, counts)).toBeNull();
  expect(checkSecondsOf(undefined, null)).toBeNull();
});

test("a 403 that says nothing of a limit stops the read at once, and is not taken for one", async () => {
  const nodes = [node(1, "2026-03-01T00:00:00Z", who("ada"))];
  const none = github(nodes, {
    answer: () =>
      Response.json({ message: "Resource not accessible by integration" }, { status: 403 }),
  });
  const waits = pace();
  const failure = await readPulls(
    await database(),
    none.gh,
    "acme/rocket",
    "acme",
    "rocket",
    soon(),
    waits,
  ).catch((e: unknown) => e);
  expect(failure).toBeInstanceOf(GitHubError);
  expect(limited(failure)).toBe(false);
  expect(none.calls).toHaveLength(1);
  expect(waits.sleeps).toEqual([]);
});

test("a wait of more than a minute is handed back and not slept through inside the read", async () => {
  const nodes = [
    node(2, "2026-03-02T00:00:00Z", who("ada"), [], "2026-03-02T00:00:00Z"),
    node(1, "2026-03-01T00:00:00Z", who("ada"), [], "2026-03-01T00:00:00Z"),
  ];
  const far = github(nodes, {
    per: 1,
    rate: () => ({ remaining: 40, resetAt: new Date(Date.now() + 18 * 60_000).toISOString() }),
  });
  const waits = pace();
  const spare = await readPulls(
    await database(),
    far.gh,
    "acme/rocket",
    "acme",
    "rocket",
    Date.now() + 3_600_000,
    waits,
  );
  expect(spare).toMatchObject({ done: false, pages: 1 });
  expect(spare.wait).toBeGreaterThanOrEqual(1080);
  expect(spare.wait).toBeLessThanOrEqual(1082);
  expect(waits.sleeps).toEqual([]);

  const told = github(nodes, {
    answer: () => new Response("{}", { status: 403, headers: { "retry-after": "300" } }),
  });
  const again = pace();
  expect(
    await readPulls(
      await database(),
      told.gh,
      "acme/rocket",
      "acme",
      "rocket",
      Date.now() + 3_600_000,
      again,
    ),
  ).toMatchObject({ done: false, pages: 0, wait: 300 });
  expect(again.sleeps).toEqual([]);
});

test("the mark of a first read is the time it began, and stays when the merged and closed ones are read again from the start", async () => {
  const db = await database(0);
  await db.update(repositories).set({ pullsCursor: "-|7", pullsMark: "2026-03-01T00:00:00Z" });
  const read = github(
    [
      node(9, "2026-03-02T00:00:00Z", who("zed")),
      node(2, "2026-03-31T23:58:00Z", who("ada"), [], "2026-03-31T23:58:00Z"),
      node(1, "2026-03-01T00:00:00Z", who("ada"), [], "2026-03-01T00:00:00Z"),
    ],
    {
      answer: (_n, call) =>
        call.after === "7" ? Response.json({ errors: [{ message: "bad cursor" }] }) : null,
    },
  );
  await readPulls(db, read.gh, "acme/rocket", "acme", "rocket", soon(), pace());
  expect(read.calls.map((c) => [c.states, c.after])).toEqual([
    [["MERGED", "CLOSED"], "7"],
    [["MERGED", "CLOSED"], null],
    [null, null],
  ]);
  expect((await db.select().from(pullRequests)).map((p) => p.number).sort()).toEqual([1, 2, 9]);
});

test("a repository GitHub does not give back is not marked as read", async () => {
  const db = await database(0);
  const gone = github([], { answer: () => Response.json({ data: { repository: null } }) });
  expect(
    await readPulls(db, gone.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ done: false, pages: 0, pulls: 0, missing: true, closed: false });
  expect(await repo(db)).toMatchObject({
    pullsReadAt: null,
    pullsAt: null,
    pullsVersion: 0,
  });
});

test("a repository that is private on GitHub while its row says public stops the read and is noted as closed", async () => {
  const db = await database(0);
  const nodes = [node(1, "2026-03-01T00:00:00Z", who("ada"))];
  const turned = github(nodes, { private: true });
  expect(
    await readPulls(db, turned.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ done: false, pages: 0, pulls: 0, closed: true, missing: false });
  expect(turned.calls).toHaveLength(1);
  expect(await db.select().from(pullRequests)).toEqual([]);
  expect(await repo(db)).toMatchObject({ isPrivate: true, pullsReadAt: null });
  expect((await db.select().from(schema.closings)).map((c) => c.key).sort()).toEqual([
    "name:acme/rocket",
  ]);

  const kept = await database(0);
  await kept.update(repositories).set({ isPrivate: true });
  const mine = github(nodes, { private: true });
  expect(
    await readPulls(kept, mine.gh, "acme/rocket", "acme", "rocket", soon(), pace()),
  ).toMatchObject({ done: true, pulls: 1, closed: false });
});
