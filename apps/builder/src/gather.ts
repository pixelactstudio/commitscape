import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { eq } from "drizzle-orm";
import {
  gatheredEarlyKey,
  gatheredKey,
  liveIndex,
  now,
  randomId,
  readGathered,
  schema,
  type Db,
  type GatherJob,
  type GitHubApp,
  type Storage,
} from "@commitscape/server";
import { peakMb } from "./admission";
import { copyCache, returnCache, viewClone } from "./aside";
import { cloneUrl, gitEnv } from "./clone";
import type { Config } from "./config";
import { cacheFor, holding, holdingRepo, privateDir, repoDir, scratchDir } from "./disk";
import { pullsToken } from "./pulls";
import type { Runner } from "./run";

const { gathered, repositories } = schema;

export type GatherContext = {
  db: Db;
  storage: Storage;
  cfg: Config;
  app: GitHubApp | null;
  run: Runner;
  tokenSecret?: string;
  log: (line: string) => void;
  token?: typeof pullsToken;
};

export type GitHubStatus = "read" | "not_asked" | "failed";

export type Gathered = "gathered" | "gone" | "failed";

const LOOK_MS = 500;

type Ran = { error: string } | { github: GitHubStatus; body: Buffer };

/** What `commitscape gather` said on stderr of whether GitHub answered; failed when it said nothing. */
export function githubStatusOf(stderr: string): GitHubStatus {
  const word = /^github: (read|not_asked|failed)\b/m.exec(stderr)?.[1];
  return word === "read" || word === "not_asked" ? word : "failed";
}

/** The answers of a repository's last gather, written to `path` as well; null when there are none to read. */
async function writeBefore(
  ctx: GatherContext,
  repoId: string,
  path: string,
): Promise<Record<string, unknown> | null> {
  try {
    const [row] = await ctx.db
      .select({ key: gathered.key })
      .from(gathered)
      .where(eq(gathered.repoId, repoId));
    const answers = row?.key ? await readGathered(ctx.storage, row.key) : null;
    if (!answers) return null;
    await writeFile(path, JSON.stringify(answers));
    return answers;
  } catch {
    return null;
  }
}

/** Calls `then` with a file's text once the file is there; the function returned stops looking and waits for a call under way. */
function onceThere(path: string, then: (text: string) => Promise<void>): () => Promise<void> {
  let called: Promise<void> | null = null;
  const timer = setInterval(() => {
    if (called || !existsSync(path)) return;
    clearInterval(timer);
    called = readFile(path, "utf8").then(then);
    called.catch(() => undefined);
  }, LOOK_MS);
  return async () => {
    clearInterval(timer);
    await called?.catch(() => undefined);
  };
}

async function store(
  ctx: GatherContext,
  repoId: string,
  object: string,
  body: Buffer | string,
  row: Partial<typeof gathered.$inferInsert> & { state: "queued" | "done" },
): Promise<void> {
  await ctx.storage.put(object, gzipSync(body), { type: "application/gzip" });
  const [before] = await ctx.db
    .select({ key: gathered.key })
    .from(gathered)
    .where(eq(gathered.repoId, repoId));
  const at = now();
  const set = { ...row, key: object, gatheredAt: at };
  await ctx.db
    .insert(gathered)
    .values({ repoId, askedAt: at, ...set })
    .onConflictDoUpdate({ target: gathered.repoId, set });
  if (before?.key && before.key !== object)
    await ctx.storage.delete([before.key]).catch(() => undefined);
}

/** Gathers a repository's Gathered Sections with `commitscape gather`, from a view of its kept clone and a copy of its engine cache, or else a shallow blobless clone, with the answers of the gather before for what nobody answers now, asking GitHub with the repository's installation token or the token a signed-in person lent, never the Site's own; stores them gzipped in R2 under the Report's head, records them in its `gathered` row and deletes the object they replace. What is ready while the dependencies are still asked about is stored first, over the answers of the gather before, with the row still queued. It holds the repository only while it takes the view and the copy and puts back what it kept in the cache, so no Build waits for it. */
export async function gatherJob(job: GatherJob, ctx: GatherContext): Promise<Gathered> {
  const { db, cfg } = ctx;
  const [repo] = await db.select().from(repositories).where(eq(repositories.id, job.repoId));
  if (!repo) return "gone";
  const fail = async (why: string): Promise<Gathered> => {
    ctx.log(`gather ${repo.id}: ${why}`);
    await db
      .insert(gathered)
      .values({ repoId: repo.id, state: "failed", askedAt: now() })
      .onConflictDoUpdate({ target: gathered.repoId, set: { state: "failed" } });
    return "failed";
  };
  const token = await (ctx.token ?? pullsToken)(db, ctx.app, ctx.tokenSecret, repo, null);
  if (repo.isPrivate && !token) return fail("no installation token for a private repository");
  const key = `gather-${randomId()}`;
  const scratch = scratchDir(cfg, key);
  const home = repo.isPrivate ? privateDir(cfg, key) : repoDir(cfg, repo.owner, repo.name);
  const env = gitEnv(token);
  const out = join(scratch, "gathered.json");
  const ran = await (async (): Promise<Ran> => {
    holding.add(key);
    try {
      await mkdir(scratch, { recursive: true });
      const dir = join(scratch, "clone");
      const kept = await holdingRepo(home, async () => {
        const clone = ["full", "lean"]
          .map((d) => join(home, d))
          .find((d) => existsSync(join(d, ".git")));
        if (!clone) return null;
        await viewClone(clone, dir);
        const { isPrivate, owner, name } = repo;
        return copyCache(
          await cacheFor(cfg, { isPrivate, owner, name, home }),
          join(scratch, "cache"),
        );
      });
      if (!kept) {
        const cloned = await ctx.run(
          "git",
          [
            "clone",
            "--quiet",
            "--depth",
            "1",
            "--filter=blob:none",
            "--",
            cloneUrl(cfg, repo.owner, repo.name),
            dir,
          ],
          { ...env, GIT_CEILING_DIRECTORIES: scratch },
          cfg.cloneLimit * 1000,
          {
            memoryMb: peakMb("blobless", { commits: 0, sizeKb: 0 }),
            lane: "last",
          },
        );
        if (cloned.code !== 0 || cloned.timedOut)
          return {
            error: `clone ${cloned.timedOut ? "timed out" : (cloned.stderr.trim().split("\n").at(-1) ?? "failed")}`,
          };
      }
      const asked: NodeJS.ProcessEnv = token ? { ...env, GITHUB_TOKEN: token } : env;
      const before = join(scratch, "before.json");
      const known = await writeBefore(ctx, repo.id, before);
      const early = join(scratch, "early.json");
      const commits = kept ? ((await liveIndex(db, repo.id))?.commits ?? 0) : 0;
      const settled = onceThere(early, (text) =>
        store(
          ctx,
          repo.id,
          gatheredEarlyKey(repo.id, repo.reportHead),
          JSON.stringify({ ...known, ...(JSON.parse(text) as Record<string, unknown>) }),
          { head: repo.reportHead, state: "queued" },
        ),
      );
      const done = await ctx
        .run(
          cfg.bin,
          [
            "gather",
            "--out",
            out,
            "--early",
            early,
            "--cache-dir",
            join(scratch, "cache"),
            "--cache-key",
            repo.id,
            ...(known ? ["--before", before] : []),
            "--",
            dir,
          ],
          asked,
          cfg.timeLimit * 1000,
          { nice: cfg.nice, memoryMb: peakMb("gather", { commits, sizeKb: 0 }), lane: "last" },
        )
        .finally(settled);
      if (done.code !== 0 || done.timedOut)
        return {
          error: done.timedOut
            ? "commitscape gather took too long"
            : `commitscape gather failed: ${done.stderr.trim().split("\n").at(-1) ?? ""}`,
        };
      if (kept) await holdingRepo(home, () => returnCache(kept));
      return { github: githubStatusOf(done.stderr), body: await readFile(out) };
    } finally {
      await rm(scratch, { recursive: true, force: true });
      if (repo.isPrivate) await rm(home, { recursive: true, force: true });
      holding.delete(key);
    }
  })().catch((e: unknown): Ran => ({ error: (e as Error).message }));
  if ("error" in ran) return fail(ran.error);
  const failed = await store(ctx, repo.id, gatheredKey(repo.id, repo.reportHead), ran.body, {
    head: repo.reportHead,
    github: ran.github,
    state: "done",
  }).then(
    () => null,
    (e: unknown) => `storing it failed: ${(e as Error).message}`,
  );
  if (failed) return fail(failed).catch(() => "failed" as const);
  ctx.log(`gather ${repo.id}: stored, GitHub ${ran.github}`);
  return "gathered";
}
