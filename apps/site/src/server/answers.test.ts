import { brotliDecompressSync, gunzipSync, gzipSync } from "node:zlib";
import { eq } from "drizzle-orm";
import { describe, expect, test } from "vite-plus/test";
import { askOf, key, limited, OVERVIEW_TOP, type People, type Params } from "@commitscape/data";
import { now, schema, seedIndex, sha256, storeReport, type SeedIndex } from "@commitscape/server";
import { fakeEngine, packed, testDeps, viewer, type Asked } from "#/test/deps";
import { forgetPack, keptText, packOf, wholeDays } from "./answers";
import { NoPack } from "./engine-service";
import { SiteError } from "./http";
import { RANGE_LIMIT } from "./limits";
import { bodyOf, encodingOf } from "./packed";
import { reportAnswer, reportEntry } from "./repos";
import { firstAnswers, warmGit, warmLoaded } from "./warm";

const { rateLimits, repositories, storedIndexes } = schema;

const DAY = 86_400;

const seed: SeedIndex = {
  anchor: 40 * DAY,
  persons: [{ id: 3, name: "Alice Example", login: "alice" }],
  files: [{ file: 0, path: "a.ts" }],
  commits: [{ sha: "a1".repeat(20), at: 10 * DAY, person: 3, subject: "one", files: [0] }],
};

const people = {
  window: "all",
  people: [{ person: { id: 3, name: "Alice" } }, { person: { id: 4, name: "Bob" } }],
  bots: [],
  suspects: [],
};

function answering({ endpoint, body }: Asked): unknown {
  if (endpoint === "/v1/warm") return { made: (body.keys as string[]).length };
  if (endpoint !== "/v1/answer") return undefined;
  const params = body.params as Params;
  if (body.path === "/api/overview")
    return params.from !== undefined
      ? { window: "range", commits: 2 }
      : { window: params.window ?? "all", commits: 3 };
  if (body.path === "/api/people") return limited("/api/people", askOf(params), people);
  return undefined;
}

const overview = key("/api/overview", { window: "all" });

async function stored(handle: (asked: Asked) => unknown = answering) {
  const engine = fakeEngine(handle);
  const deps = await testDeps({ engine });
  await deps.db.insert(repositories).values([
    {
      id: "acme/rocket",
      owner: "acme",
      name: "rocket",
      githubId: 1,
      status: "ok",
      factsAt: now(),
      reportKey: "reports/gh/acme/rocket/b1",
      reportAt: 500,
    },
    {
      id: "acme/old",
      owner: "acme",
      name: "old",
      githubId: 2,
      status: "ok",
      factsAt: now(),
      reportKey: "reports/gh/acme/old/b1",
      reportAt: 700,
    },
  ]);
  const si = await seedIndex(deps.db, "acme/rocket", seed);
  const pack = await packed(deps.db, si);
  const meta = {
    name: "old",
    windows: ["all"],
    window: "all",
    anchor: 0,
    history: "full",
    lines: "counted",
    avatars: false,
  };
  await storeReport(
    deps.storage,
    "reports/gh/acme/old/b1",
    gzipSync(
      JSON.stringify({
        meta,
        data: {
          "/api/people?window=all": {
            ...people,
            people: [{ person: { name: "Ann" } }, { person: { name: "Ben" } }],
          },
        },
      }),
    ),
  );
  return { deps, si, pack, engine };
}

const brotliJson = async (sent: Awaited<ReturnType<typeof reportAnswer>>) =>
  JSON.parse(
    brotliDecompressSync((await sent.packed?.br) ?? new Uint8Array()).toString(),
  ) as unknown;

const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: SiteError) => [e.status, e.message],
  );

test("a text is handed out before its compression ends, and packed all the same", async () => {
  const text = JSON.stringify("x".repeat(40_000));
  const got = await keptText("early", async () => text);
  expect(got?.text).toBe(text);
  expect(brotliDecompressSync((await got?.br) ?? new Uint8Array()).toString()).toBe(text);
});

describe("a Report's answers as plain JSON", () => {
  test("say a repository is archived when GitHub does, whatever its history says", async () => {
    const { deps } = await stored(({ body }) =>
      body.path === "/api/vitals" ? { status: "active", bus_factor: 1 } : undefined,
    );
    const vitals = key("/api/vitals", {});
    const status = async () =>
      brotliJson(await reportAnswer(deps, viewer(), "acme", "rocket", vitals, 500));
    expect(await status()).toEqual({ status: "active", bus_factor: 1 });
    await deps.db.update(repositories).set({ facts: JSON.stringify({ archived: true }) });
    expect(await status()).toEqual({ status: "archived", bus_factor: 1 });
  });

  test("are asked of the engine service with the Stored Index's pack once, the same as the server's pages get, and kept for good when pinned to the Report", async () => {
    const { deps, pack, engine } = await stored();
    const sent = await reportAnswer(deps, viewer(), "acme", "rocket", overview, 500);
    expect(sent.cacheControl).toBe("public, max-age=31536000, immutable");
    expect(await brotliJson(sent)).toEqual({ window: "all", commits: 3 });
    expect(engine.asked).toEqual([
      { endpoint: "/v1/answer", body: { pack, path: "/api/overview", params: { window: "all" } } },
    ]);
    expect(await reportEntry(deps, viewer(), "acme", "rocket", overview)).toEqual({
      window: "all",
      commits: 3,
    });
    expect((await reportAnswer(deps, viewer(), "acme", "rocket", overview, 1)).cacheControl).toBe(
      "public, max-age=60",
    );
    expect((await reportAnswer(deps, viewer(), "acme", "rocket", overview, null)).packed).toBe(
      sent.packed,
    );
    expect(engine.asked).toHaveLength(1);
  });

  test("of the age of the lines are the engine's by file until the Builder has counted them line by line, and never kept for good", async () => {
    const ages = (by: "files" | "lines", total: number) => ({
      by,
      at: 1,
      place: "",
      years: [1970],
      total,
      before_year: 0,
      median_days: null,
      lines: [total],
      months: [],
      month_lines: [],
      folders: [],
      more: null,
    });
    const { deps } = await stored((asked) =>
      asked.body.path === "/api/ages" ? ages("files", 5) : answering(asked),
    );
    const asked = key("/api/ages", {});
    const first = await reportAnswer(deps, viewer(), "acme", "rocket", asked, 500);
    expect(first.cacheControl).toBe("public, max-age=60");
    expect(await brotliJson(first)).toEqual(ages("files", 5));
    await deps.db.insert(schema.repoAges).values({
      repoId: "acme/rocket",
      head: "b".repeat(40),
      ages: ages("lines", 7),
      countedAt: now(),
    });
    expect(await reportEntry(deps, viewer(), "acme", "rocket", asked)).toEqual(ages("lines", 7));
  });

  test("of a pack published again at the same head under the same Report are the new pack's, with a new ETag", async () => {
    const lines = (pack: string) => (pack.includes("-b4-") ? 25 : 10);
    const { deps } = await stored((asked) =>
      asked.endpoint === "/v1/answer" && String(asked.body.pack).includes("head-b")
        ? { window: "all", commits: 9, lines: lines(String(asked.body.pack)) }
        : answering(asked),
    );
    await deps.db.insert(repositories).values({
      id: "acme/again",
      owner: "acme",
      name: "again",
      githubId: 4,
      status: "ok",
      factsAt: now(),
      reportKey: "reports/gh/acme/again/b3",
      reportAt: 900,
    });
    const si = await seedIndex(deps.db, "acme/again", seed);
    await packed(deps.db, si, `packs/acme/${si}/head-b3-lines.pack`);
    const before = await reportAnswer(deps, viewer(), "acme", "again", overview, null);
    expect(await brotliJson(before)).toEqual({ window: "all", commits: 9, lines: 10 });
    await packed(deps.db, si, `packs/acme/${si}/head-b4-lines.pack`);
    const after = await reportAnswer(deps, viewer(), "acme", "again", overview, null, before.etag);
    expect(after.etag).not.toBe(before.etag);
    expect(await brotliJson(after)).toEqual({ window: "all", commits: 9, lines: 25 });
    expect(await reportEntry(deps, viewer(), "acme", "again", overview)).toEqual({
      window: "all",
      commits: 9,
      lines: 25,
    });
  });

  test("answer an ETag they gave with no body, whatever params the answer does not depend on, and another once the pack is another", async () => {
    const { deps, si, engine } = await stored();
    const sent = await reportAnswer(deps, viewer(), "acme", "rocket", overview, 500);
    const again = await reportAnswer(
      deps,
      viewer(),
      "acme",
      "rocket",
      key("/api/overview", { window: "all", person: 3, folder: "src/" }),
      500,
      `W/${sent.etag}`,
    );
    expect(again.packed).toBeNull();
    expect(again.etag).toBe(sent.etag);
    expect(
      (
        await reportAnswer(
          deps,
          viewer(),
          "acme",
          "rocket",
          key("/api/people", { window: "all" }),
          500,
          sent.etag,
        )
      ).packed,
    ).not.toBeNull();
    await packed(deps.db, si, "packs/test/next.pack");
    const fresh = await reportAnswer(deps, viewer(), "acme", "rocket", overview, 500, sent.etag);
    expect(fresh.etag).not.toBe(sent.etag);
    expect(engine.asked.at(-1)?.body.pack).toBe("packs/test/next.pack");
  });

  test("cut to the first people asked for, as the engine cuts them", async () => {
    const { deps } = await stored();
    const whole = (await reportEntry(
      deps,
      viewer(),
      "acme",
      "rocket",
      key("/api/people", { window: "all" }),
    )) as People;
    const cut = (await brotliJson(
      await reportAnswer(
        deps,
        viewer(),
        "acme",
        "rocket",
        key("/api/people", { window: "all", top: 1 }),
        500,
      ),
    )) as People;
    expect(whole.people).toHaveLength(2);
    expect(cut).toEqual({
      ...whole,
      people: whole.people.slice(0, 1),
      lists: { people: { ...whole.lists.people, shown: 1 } },
    });
    expect(cut.lists.people).toMatchObject({ total: 2, shown: 1, complete: true });
  });

  test("come from the stored Report of a repository without a pack, cut the same way", async () => {
    const { deps, engine } = await stored();
    const sent = await reportAnswer(
      deps,
      viewer(),
      "acme",
      "old",
      key("/api/people", { window: "all", top: 1 }),
      700,
    );
    expect(await brotliJson(sent)).toMatchObject({
      people: [{ person: { name: "Ann" } }],
      lists: { people: { total: 2, shown: 1 } },
    });
    expect(
      await reportEntry(deps, viewer(), "acme", "old", key("/api/people", { window: "all" })),
    ).toMatchObject({ people: [{}, {}] });
    expect(
      await failure(
        reportAnswer(deps, viewer(), "acme", "old", key("/api/activity", { window: "all" }), 700),
      ),
    ).toEqual([404, expect.stringContaining("without it")]);
    expect(
      await reportEntry(deps, viewer(), "acme", "old", key("/api/activity", { window: "all" })),
    ).toBeNull();
    const si = await seedIndex(deps.db, "acme/old", seed);
    expect(
      await reportEntry(deps, viewer(), "acme", "old", key("/api/people", { window: "all" })),
    ).toMatchObject({ people: [{ person: { name: "Ann" } }, {}] });
    expect(await packOf(deps.db, si, { waits: 0 })).toBeNull();
    expect(engine.asked).toEqual([]);
  });

  test("say an answer the engine does not have is not in the Report", async () => {
    const { deps } = await stored();
    expect(
      await failure(
        reportAnswer(
          deps,
          viewer(),
          "acme",
          "rocket",
          key("/api/activity", { window: "all" }),
          500,
        ),
      ),
    ).toEqual([404, expect.stringContaining("without it")]);
    expect(
      await reportEntry(deps, viewer(), "acme", "rocket", key("/api/activity", { window: "all" })),
    ).toBeNull();
  });

  test("ask again with the pack a newer publish left when the engine no longer has the one read", async () => {
    let si = 0;
    const { deps, engine } = await stored(async (asked) => {
      if (asked.body.pack === "packs/test/gone.pack") {
        await packed(deps.db, si, "packs/test/new.pack");
        throw new NoPack(String(asked.body.pack));
      }
      return answering(asked);
    });
    si = (await deps.db.select({ id: storedIndexes.id }).from(storedIndexes))[0]?.id ?? 0;
    await packed(deps.db, si, "packs/test/gone.pack");
    expect(await reportEntry(deps, viewer(), "acme", "rocket", overview)).toEqual({
      window: "all",
      commits: 3,
    });
    expect(engine.asked.map((a) => a.body.pack)).toEqual([
      "packs/test/gone.pack",
      "packs/test/new.pack",
    ]);
  });

  test("wait a moment for the pack of a Stored Index a Build has just loaded", async () => {
    const { deps, si, engine } = await stored();
    await deps.db
      .update(storedIndexes)
      .set({ pack: null, loadedAt: now() })
      .where(eq(storedIndexes.id, si));
    setTimeout(() => void packed(deps.db, si, "packs/test/published.pack"), 300);
    expect(await reportEntry(deps, viewer(), "acme", "rocket", overview)).toEqual({
      window: "all",
      commits: 3,
    });
    expect(engine.asked.map((a) => a.body.pack)).toEqual(["packs/test/published.pack"]);
    await deps.db
      .update(storedIndexes)
      .set({ pack: null, loadedAt: now() - 3600 })
      .where(eq(storedIndexes.id, si));
    expect(await packOf(deps.db, si)).toBe("packs/test/published.pack");
    forgetPack(deps.db, si);
    const started = Date.now();
    expect(await packOf(deps.db, si)).toBeNull();
    expect(Date.now() - started).toBeLessThan(200);
  });

  test("a range of dates only as whole days, and only so many new ones an hour from one address", async () => {
    const { deps } = await stored();
    const range = (from: number, to: number) => key("/api/overview", { from, to });
    expect(
      await brotliJson(
        await reportAnswer(deps, viewer(), "acme", "rocket", range(5 * DAY, 25 * DAY - 1), 500),
      ),
    ).toMatchObject({ window: "range", commits: 2 });
    expect(
      await failure(
        reportAnswer(deps, viewer(), "acme", "rocket", range(5 * DAY + 7, 25 * DAY - 1), 500),
      ),
    ).toEqual([400, expect.stringContaining("start of one day")]);
    expect(
      await failure(reportEntry(deps, viewer(), "acme", "rocket", range(5 * DAY, 25 * DAY))),
    ).toEqual([400, expect.stringContaining("start of one day")]);
    const address = viewer().address;
    const window = Math.floor(now() / RANGE_LIMIT.seconds);
    await deps.db
      .insert(rateLimits)
      .values({
        key: `${RANGE_LIMIT.action}:${sha256(`${RANGE_LIMIT.action}:${address}`)}:${window}`,
        count: RANGE_LIMIT.max,
        until: (window + 1) * RANGE_LIMIT.seconds,
      })
      .onConflictDoUpdate({ target: rateLimits.key, set: { count: RANGE_LIMIT.max } });
    expect(
      await failure(
        reportAnswer(deps, viewer(), "acme", "rocket", range(6 * DAY, 25 * DAY - 1), 500),
      ),
    ).toEqual([429, expect.stringContaining("date ranges")]);
    expect(
      await reportAnswer(deps, viewer(), "acme", "rocket", range(5 * DAY, 25 * DAY - 1), 500),
    ).toMatchObject({ cacheControl: "public, max-age=31536000, immutable" });
    expect(
      await reportAnswer(
        deps,
        viewer({ address: "198.51.100.1" }),
        "acme",
        "rocket",
        range(6 * DAY, 25 * DAY - 1),
        500,
      ),
    ).toMatchObject({ etag: expect.any(String) });
  });

  test("refuse what is not a question to a Report", async () => {
    const { deps } = await stored();
    expect(
      await failure(reportAnswer(deps, viewer(), "acme", "rocket", "/etc/passwd", 500)),
    ).toEqual([400, expect.any(String)]);
  });
});

describe("a packed body", () => {
  test("is sent as brotli, else gzip, else as it is, as the request accepts", async () => {
    const { deps } = await stored();
    const sent = await reportAnswer(deps, viewer(), "acme", "rocket", overview, 500);
    const body = sent.packed;
    if (!body) throw new Error("not packed");
    expect(encodingOf("gzip, deflate, br")).toBe("br");
    expect(encodingOf("gzip, br;q=0")).toBe("gzip");
    expect(encodingOf(null)).toBe("identity");
    const gz = await bodyOf(body, "gzip");
    expect(gz.encoding).toBe("gzip");
    expect(JSON.parse(gunzipSync(gz.body as Uint8Array).toString())).toMatchObject({ commits: 3 });
    const plain = await bodyOf(body, "identity");
    expect(
      JSON.parse(
        typeof plain.body === "string" ? plain.body : new TextDecoder().decode(plain.body),
      ),
    ).toMatchObject({ commits: 3 });
  });

  test("whole days run from the start of one day to the end of another", () => {
    expect(wholeDays({ from: 2 * DAY, to: 3 * DAY - 1 })).toBe(true);
    expect(wholeDays({ from: 2 * DAY })).toBe(true);
    expect(wholeDays({ from: 2 * DAY + 1 })).toBe(false);
    expect(wholeDays({ to: 3 * DAY })).toBe(false);
    expect(wholeDays({ from: "soon" })).toBe(false);
  });
});

describe("warming", () => {
  test("a Stored Index a Build loaded or published has the engine read its pack and first answers when its repository was viewed lately, and not otherwise", async () => {
    const { deps, si, pack, engine } = await stored();
    const made: string[] = [];
    const files: string[] = [];
    const ahead = {
      site: () => undefined,
      repository: (owner: string, name: string) => made.push(`${owner}/${name}`),
      files: (repoId: string) => files.push(repoId),
    };
    const w = { db: deps.db, storage: deps.storage, engine, ahead };
    expect(firstAnswers("1y")).toContain(key("/api/overview", { window: "1y", top: OVERVIEW_TOP }));
    expect(await warmLoaded(w, si + 100)).toBe(false);
    expect(await warmLoaded(w, si)).toBe(false);
    expect(engine.asked).toEqual([]);
    expect(made).toEqual(["acme/rocket"]);
    expect(files).toEqual(["acme/rocket"]);
    made.length = 0;
    await deps.db
      .update(storedIndexes)
      .set({ pack: pack.replace(/\.pack$/, "-quick.pack") })
      .where(eq(storedIndexes.id, si));
    await warmLoaded(w, si);
    expect(made).toEqual([]);
    await deps.db.update(storedIndexes).set({ pack }).where(eq(storedIndexes.id, si));
    await deps.db.update(repositories).set({ isPrivate: true }).where(eq(repositories.indexId, si));
    made.length = 0;
    files.length = 0;
    await warmLoaded(w, si);
    await warmGit(w, "acme/rocket");
    expect(made).toEqual([]);
    expect(files).toEqual([]);
    await deps.db
      .update(repositories)
      .set({ isPrivate: false })
      .where(eq(repositories.indexId, si));
    await warmGit(w, "acme/rocket");
    expect(files).toEqual([]);
    await deps.db
      .update(repositories)
      .set({ viewedAt: now() })
      .where(eq(repositories.id, "acme/rocket"));
    await warmGit(w, "acme/rocket");
    expect(files).toEqual(["acme/rocket"]);
    expect(await warmLoaded(w, si)).toBe(true);
    expect(engine.asked).toEqual([
      { endpoint: "/v1/warm", body: { pack, keys: firstAnswers("all") } },
    ]);
    await deps.db.update(storedIndexes).set({ pack: null }).where(eq(storedIndexes.id, si));
    engine.asked.length = 0;
    expect(await warmLoaded(w, si)).toBe(false);
    expect(engine.asked).toEqual([]);
  });
});
