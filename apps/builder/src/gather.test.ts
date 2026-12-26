import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vite-plus/test";
import {
  gatheredEarlyKey,
  gatheredKey,
  lendToken,
  memoryStorage,
  readGathered,
  schema,
  type Db,
} from "@commitscape/server";
import type { Config } from "./config";
import { holdingRepo, repoDir } from "./disk";
import { flagOf } from "./fake";
import { gatherJob, githubStatusOf, type GatherContext } from "./gather";
import { pullsToken } from "./pulls";
import type { RunOptions } from "./run";

const migrations = fileURLToPath(new URL("../../../packages/server/drizzle", import.meta.url));
const SECRET = "builder secret";

type Call = { cmd: string; args: string[]; env: NodeJS.ProcessEnv };

async function setUp(stderr = "github: read\n") {
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: migrations });
  await db.insert(schema.user).values({ id: "u1", name: "Ada", email: "ada@example.com" });
  await db
    .insert(schema.repositories)
    .values({ id: "acme/rocket", owner: "acme", name: "rocket", reportHead: "abc" });
  const work = await mkdtemp(join(tmpdir(), "gather-"));
  const cfg = {
    bin: "commitscape",
    timeLimit: 60,
    cloneLimit: 60,
    nice: 10,
    work,
    gitBase: "https://github.test",
  } as Config;
  const storage = memoryStorage();
  const calls: Call[] = [];
  const run = async (
    cmd: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    _t: number,
    _o?: RunOptions,
  ) => {
    calls.push({ cmd, args, env });
    if (cmd === "commitscape")
      await writeFile(
        flagOf(args, "--out") ?? "",
        JSON.stringify({ "/api/responses?": { stars: 3 } }),
      );
    return { code: 0, stderr, timedOut: false };
  };
  const owns: (string | null)[] = [];
  const token: typeof pullsToken = (db, app, secret, repo, own) => {
    owns.push(own);
    return pullsToken(db, app, secret, repo, own);
  };
  const ctx: GatherContext = {
    db,
    storage,
    cfg,
    app: null,
    run,
    tokenSecret: SECRET,
    log: () => undefined,
    token,
  };
  return { db, storage, calls, owns, ctx, work };
}

test("a gather never asks with the Site's token: only a lent one reaches commitscape", async () => {
  const before = process.env.GITHUB_TOKEN;
  process.env.GITHUB_TOKEN = "the site's token";
  try {
    const { db, calls, owns, ctx } = await setUp();
    expect(await gatherJob({ repoId: "acme/rocket" }, ctx)).toBe("gathered");
    expect(owns).toEqual([null]);
    const gather = calls.find((c) => c.cmd === "commitscape");
    expect(gather?.env.GITHUB_TOKEN).toBeUndefined();
    expect(gather?.env.GH_TOKEN).toBeUndefined();

    await lendToken(db, SECRET, "acme/rocket", "u1", "lent token");
    calls.length = 0;
    expect(await gatherJob({ repoId: "acme/rocket" }, ctx)).toBe("gathered");
    expect(owns).toEqual([null, null]);
    const lent = calls.find((c) => c.cmd === "commitscape")?.env;
    expect(lent?.GITHUB_TOKEN).toBe("lent token");
    expect(lent?.GIT_TERMINAL_PROMPT).toBe("0");
    expect(Object.values(lent ?? {})).toContain(
      `AUTHORIZATION: basic ${Buffer.from("x-access-token:lent token").toString("base64")}`,
    );
    expect(JSON.stringify(calls)).not.toContain("the site's token");
  } finally {
    if (before === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = before;
  }
});

test("a gather clones shallow without file contents, stores what commitscape wrote under the head and records whether GitHub answered", async () => {
  const { db, storage, calls, ctx } = await setUp(
    "reading\ngithub: not_asked: there is no GitHub token\n",
  );
  await storage.put(gatheredKey("acme/rocket", "old"), "{}", { type: "application/gzip" });
  await db.insert(schema.gathered).values({
    repoId: "acme/rocket",
    head: "old",
    key: gatheredKey("acme/rocket", "old"),
    github: "read",
    state: "queued",
    askedAt: 1,
  });
  expect(await gatherJob({ repoId: "acme/rocket" }, ctx)).toBe("gathered");
  const clone = calls.find((c) => c.cmd === "git");
  expect(clone?.args.slice(0, 5)).toEqual([
    "clone",
    "--quiet",
    "--depth",
    "1",
    "--filter=blob:none",
  ]);
  expect(clone?.args).toContain("https://github.test/acme/rocket.git");
  const gather = calls.find((c) => c.cmd === "commitscape");
  expect(flagOf(gather?.args ?? [], "--before")).toMatch(/before\.json$/);
  const key = gatheredKey("acme/rocket", "abc");
  expect(
    JSON.parse(gunzipSync(storage.objects.get(key)?.body ?? new Uint8Array()).toString()),
  ).toEqual({ "/api/responses?": { stars: 3 } });
  expect(storage.objects.has(gatheredKey("acme/rocket", "old"))).toBe(false);
  const [row] = await db
    .select()
    .from(schema.gathered)
    .where(eq(schema.gathered.repoId, "acme/rocket"));
  expect(row).toMatchObject({ head: "abc", key, github: "not_asked", state: "done", askedAt: 1 });
  expect(row?.gatheredAt).toBeGreaterThan(0);
});

test("a gather reads a view of the kept clone when there is one, so a Build that replaces the clone meanwhile neither waits for it nor takes the clone from under it", async () => {
  const { calls, ctx, work } = await setUp();
  const kept = join(repoDir(ctx.cfg, "acme", "rocket"), "full");
  const pack = join(".git", "objects", "pack", "pack-1.pack");
  await mkdir(join(kept, ".git", "objects", "pack"), { recursive: true });
  await writeFile(join(kept, pack), "objects");
  const run = ctx.run;
  let built = false;
  ctx.run = async (cmd, args, env, t, opts) => {
    await holdingRepo(repoDir(ctx.cfg, "acme", "rocket"), async () => {
      await rm(kept, { recursive: true });
      built = true;
    });
    expect(existsSync(join(args.at(-1) ?? "", pack))).toBe(true);
    return run(cmd, args, env, t, opts);
  };
  expect(await gatherJob({ repoId: "acme/rocket" }, ctx)).toBe("gathered");
  expect(built).toBe(true);
  expect(calls.map((c) => c.cmd)).toEqual(["commitscape"]);
  expect(calls[0]?.args.at(-1)).toMatch(/jobs\/gather-[^/]+\/clone$/);
  expect(existsSync(calls[0]?.args.at(-1) ?? work)).toBe(false);
});

test("a gather reads the manifests' history from a copy of the kept clone's cache and puts back what it read, and has none for a passing clone", async () => {
  const { calls, ctx, work } = await setUp();
  await gatherJob({ repoId: "acme/rocket" }, ctx);
  const passing = calls.at(-1)?.args ?? [];
  expect(flagOf(passing, "--cache-dir")).toMatch(/gather-[^/]+\/cache$/);
  const cache = join(work, "caches", "acme", "rocket");
  expect(existsSync(cache)).toBe(false);
  await mkdir(join(work, "repos", "acme", "rocket", "lean", ".git"), { recursive: true });
  await mkdir(join(cache, "key-1"), { recursive: true });
  const inCache = (name: string) => join(cache, "key-1", name);
  await writeFile(inCache("manifests"), "read before");
  await writeFile(inCache("index.current"), "one");
  const run = ctx.run;
  ctx.run = async (cmd, args, env, t, o) => {
    const own = join(flagOf(args, "--cache-dir") ?? "", "key-1", "manifests");
    expect(await readFile(own, "utf8")).toBe("read before");
    await writeFile(own, "read now");
    await writeFile(inCache("index.current"), "a Build's");
    return run(cmd, args, env, t, o);
  };
  expect(await gatherJob({ repoId: "acme/rocket" }, ctx)).toBe("gathered");
  const kept = calls.at(-1)?.args ?? [];
  expect(flagOf(kept, "--cache-dir")).toMatch(/gather-[^/]+\/cache$/);
  expect(flagOf(kept, "--cache-key")).toBe("acme/rocket");
  expect(await readFile(inCache("manifests"), "utf8")).toBe("read now");
  expect(await readFile(inCache("index.current"), "utf8")).toBe("a Build's");
});

test("what is ready early is stored over the answers of the gather before while the row stays queued, then replaced", async () => {
  const { db, storage, ctx } = await setUp();
  const run = ctx.run;
  await gatherJob({ repoId: "acme/rocket" }, ctx);
  const first = gatheredKey("acme/rocket", "abc");
  const early = gatheredEarlyKey("acme/rocket", "abc");
  const row = async () => (await db.select().from(schema.gathered))[0];
  await db.update(schema.gathered).set({ state: "queued" });
  let seen: { row: Awaited<ReturnType<typeof row>>; answers: unknown } | null = null;
  ctx.run = async (cmd, args, env, t, o) => {
    if (cmd !== "commitscape") return run(cmd, args, env, t, o);
    await writeFile(
      flagOf(args, "--early") ?? "",
      JSON.stringify({ "/api/signals?": { stars: 4 } }),
    );
    await expect.poll(async () => (await row())?.key, { timeout: 5000 }).toBe(early);
    seen = { row: await row(), answers: await readGathered(storage, early) };
    await expect.poll(() => storage.objects.has(first)).toBe(false);
    return run(cmd, args, env, t, o);
  };
  expect(await gatherJob({ repoId: "acme/rocket" }, ctx)).toBe("gathered");
  expect(seen).toMatchObject({
    row: { state: "queued", key: early },
    answers: { "/api/responses?": { stars: 3 }, "/api/signals?": { stars: 4 } },
  });
  expect(await row()).toMatchObject({ state: "done", key: first });
  expect([...storage.objects.keys()]).toEqual([first]);
});

test("a gather that fails marks its row failed and stores nothing", async () => {
  const { db, storage, ctx } = await setUp();
  ctx.run = async () => ({ code: 1, stderr: "no such repository\n", timedOut: false });
  expect(await gatherJob({ repoId: "acme/rocket" }, ctx)).toBe("failed");
  expect(storage.objects.size).toBe(0);
  expect((await db.select().from(schema.gathered))[0]?.state).toBe("failed");
});

test("the GitHub status comes from the line commitscape gather writes", () => {
  expect(githubStatusOf("github: read\n")).toBe("read");
  expect(githubStatusOf("x\ngithub: not_asked: it has no GitHub remote\n")).toBe("not_asked");
  expect(githubStatusOf("github: failed: GitHub answered 502\n")).toBe("failed");
  expect(githubStatusOf("")).toBe("failed");
});

test("a gather whose upload fails marks its row failed rather than leaving it queued", async () => {
  const { db, storage, ctx } = await setUp();
  await db.insert(schema.gathered).values({ repoId: "acme/rocket", state: "queued", askedAt: 1 });
  storage.put = async () => {
    throw new Error("R2 is down");
  };
  expect(await gatherJob({ repoId: "acme/rocket" }, ctx)).toBe("failed");
  expect((await db.select().from(schema.gathered))[0]?.state).toBe("failed");
});
