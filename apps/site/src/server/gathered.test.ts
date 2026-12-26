import { gzipSync } from "node:zlib";
import { eq } from "drizzle-orm";
import { describe, expect, test } from "vite-plus/test";
import {
  gatheredKey,
  now,
  reportPrefix,
  schema,
  type GatherJob,
  type Queue,
} from "@commitscape/server";
import { signedIn, testDeps, viewer } from "#/test/deps";
import { jsonOf } from "./packed";
import { reportAnswer, reportEntry } from "./repos";

const { gathered, lentTokens, repositories, user } = schema;

const KEY = "/api/responses?";

async function setUp() {
  const asked: GatherJob[] = [];
  const queue: Queue = { send: async () => undefined, gather: async (job) => void asked.push(job) };
  const deps = await testDeps({ queue: async () => queue, tokenSecret: "site secret" });
  await deps.db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com" });
  await deps.db.insert(repositories).values({
    id: "acme/rocket",
    owner: "acme",
    name: "rocket",
    reportKey: reportPrefix("acme/rocket", "b1"),
    reportAt: now() - 60,
    reportHead: "abc",
    factsAt: now(),
  });
  return { deps, asked };
}

let stores = 0;

async function stored(
  deps: Awaited<ReturnType<typeof setUp>>["deps"],
  row: Partial<typeof gathered.$inferInsert>,
  answers: Record<string, unknown> = { [KEY]: { stars: 7 } },
) {
  const key = gatheredKey("acme/rocket", "abc");
  await deps.storage.put(key, gzipSync(JSON.stringify(answers)), { type: "application/gzip" });
  await deps.db.insert(gathered).values({
    repoId: "acme/rocket",
    head: "abc",
    key,
    github: "read",
    state: "done",
    askedAt: now() - 3600,
    gatheredAt: now() - 60 - 100 * stores++,
    ...row,
  });
}

const withToken = () => signedIn({ token: async () => "viewer token" });

describe("Gathered Sections on the Site", () => {
  test("a repository never gathered answers 202 gathering and queues one gather", async () => {
    const { deps, asked } = await setUp();
    const sent = await reportAnswer(deps, withToken(), "acme", "rocket", KEY, null);
    expect(sent.status).toBe(202);
    expect(sent.cacheControl).toBe("no-store");
    expect(sent.packed ? await jsonOf(sent.packed) : null).toEqual({ gathering: true });
    await expect.poll(() => asked).toEqual([{ repoId: "acme/rocket" }]);
    const [row] = await deps.db.select().from(gathered);
    expect(row).toMatchObject({ repoId: "acme/rocket", state: "queued", key: null });
    expect((await deps.db.select().from(lentTokens)).map((t) => t.userId)).toEqual(["u1"]);
  });

  test("asking again while it is gathered does not queue it twice", async () => {
    const { deps, asked } = await setUp();
    expect(await reportEntry(deps, withToken(), "acme", "rocket", KEY)).toEqual({
      gathering: true,
    });
    expect(await reportEntry(deps, withToken(), "acme", "rocket", KEY)).toEqual({
      gathering: true,
    });
    expect((await reportAnswer(deps, withToken(), "acme", "rocket", KEY, null)).status).toBe(202);
    expect(asked).toHaveLength(1);
  });

  test("a stored gather answers from R2 without queueing another", async () => {
    const { deps, asked } = await setUp();
    await stored(deps, {});
    expect(await reportEntry(deps, withToken(), "acme", "rocket", KEY)).toEqual({ stars: 7 });
    const sent = await reportAnswer(deps, withToken(), "acme", "rocket", KEY, null);
    expect(sent.status).toBeUndefined();
    expect(sent.packed ? await jsonOf(sent.packed) : null).toEqual({ stars: 7 });
    expect(
      (await reportAnswer(deps, withToken(), "acme", "rocket", KEY, null, sent.etag)).packed,
    ).toBeNull();
    expect(asked).toEqual([]);
  });

  test("a Gathered path asked with params answers the stored key without them", async () => {
    const { deps, asked } = await setUp();
    await stored(deps, {});
    expect(
      await reportEntry(deps, withToken(), "acme", "rocket", "/api/responses?window=30d"),
    ).toEqual({ stars: 7 });
    const sent = await reportAnswer(
      deps,
      withToken(),
      "acme",
      "rocket",
      "/api/responses?window=30d",
      null,
    );
    expect(sent.packed ? await jsonOf(sent.packed) : null).toEqual({ stars: 7 });
    expect(asked).toEqual([]);
  });

  test("a gather where GitHub was not asked is asked again for a viewer with a token, still answering the stored one", async () => {
    const { deps, asked } = await setUp();
    await stored(deps, { github: "not_asked" }, { [KEY]: null });
    expect(await reportEntry(deps, viewer(), "acme", "rocket", KEY)).toBeNull();
    expect(asked).toEqual([]);
    expect(await reportEntry(deps, withToken(), "acme", "rocket", KEY)).toBeNull();
    await expect.poll(() => asked).toEqual([{ repoId: "acme/rocket" }]);
    expect(
      (await deps.db.select().from(gathered).where(eq(gathered.repoId, "acme/rocket")))[0],
    ).toMatchObject({
      state: "queued",
      github: "not_asked",
      key: gatheredKey("acme/rocket", "abc"),
    });
  });

  test("a gather most registries did not answer is kept and asked again", async () => {
    const { deps, asked } = await setUp();
    const silent = { summary: { total: 3, unanswered: 2 } };
    await stored(deps, {}, { [KEY]: silent });
    expect(await reportEntry(deps, withToken(), "acme", "rocket", KEY)).toEqual(silent);
    await expect.poll(() => asked).toEqual([{ repoId: "acme/rocket" }]);
  });

  test("a gather a day old answers and is asked again", async () => {
    const { deps, asked } = await setUp();
    await stored(deps, { gatheredAt: now() - 2 * 86_400 });
    expect(await reportEntry(deps, withToken(), "acme", "rocket", KEY)).toEqual({ stars: 7 });
    await expect.poll(() => asked).toEqual([{ repoId: "acme/rocket" }]);
  });

  test("a gather stored without the key asked for, by an older commitscape, is gathered again", async () => {
    const { deps, asked } = await setUp();
    await stored(deps, {}, {});
    expect(await reportEntry(deps, withToken(), "acme", "rocket", KEY)).toEqual({
      gathering: true,
    });
    expect(asked).toHaveLength(1);
  });
});
