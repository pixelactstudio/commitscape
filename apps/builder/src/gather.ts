import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { eq } from "drizzle-orm";
import {
  gatheredKey,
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
import { viewClone } from "./aside";
import { cloneUrl, gitEnv } from "./clone";
import type { Config } from "./config";
import { holding, holdingRepo, privateDir, repoDir, scratchDir } from "./disk";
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

type Ran = { error: string } | { github: GitHubStatus; body: Buffer };

/** What `commitscape gather` said on stderr of whether GitHub answered; failed when it said nothing. */
export function githubStatusOf(stderr: string): GitHubStatus {
  const word = /^github: (read|not_asked|failed)\b/m.exec(stderr)?.[1];
  return word === "read" || word === "not_asked" ? word : "failed";
}

/** Writes the answers of a repository's last gather to `path`; false when there are none to read. */
async function writeBefore(ctx: GatherContext, repoId: string, path: string): Promise<boolean> {
  try {
    const [row] = await ctx.db
      .select({ key: gathered.key })
      .from(gathered)
      .where(eq(gathered.repoId, repoId));
    const answers = row?.key ? await readGathered(ctx.storage, row.key) : null;
    if (!answers) return false;
    await writeFile(path, JSON.stringify(answers));
    return true;
  } catch {
    return false;
  }
}

/** Gathers a repository's Gathered Sections with `commitscape gather`, from a view of its kept clone or else a shallow blobless one, with the answers of the gather before for what nobody answers now, asking GitHub with the repository's installation token or the token a signed-in person lent, never the Site's own; stores them gzipped in R2 under the Report's head, records them in its `gathered` row and deletes the object they replace. */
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
        if (clone) await viewClone(clone, dir);
        return !!clone;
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
      const known = (await writeBefore(ctx, repo.id, before)) ? ["--before", before] : [];
      const done = await ctx.run(
        cfg.bin,
        ["gather", "--out", out, ...known, "--", dir],
        asked,
        cfg.timeLimit * 1000,
        {
          nice: cfg.nice,
          memoryMb: peakMb("gather", { commits: 0, sizeKb: 0 }),
          lane: "last",
        },
      );
      if (done.code !== 0 || done.timedOut)
        return {
          error: done.timedOut
            ? "commitscape gather took too long"
            : `commitscape gather failed: ${done.stderr.trim().split("\n").at(-1) ?? ""}`,
        };
      return { github: githubStatusOf(done.stderr), body: await readFile(out) };
    } finally {
      await rm(scratch, { recursive: true, force: true });
      if (repo.isPrivate) await rm(home, { recursive: true, force: true });
      holding.delete(key);
    }
  })().catch((e: unknown): Ran => ({ error: (e as Error).message }));
  if ("error" in ran) return fail(ran.error);
  const object = gatheredKey(repo.id, repo.reportHead);
  const stored = await (async () => {
    await ctx.storage.put(object, gzipSync(ran.body), { type: "application/gzip" });
    const [before] = await db
      .select({ key: gathered.key })
      .from(gathered)
      .where(eq(gathered.repoId, repo.id));
    const at = now();
    const row = {
      head: repo.reportHead,
      key: object,
      github: ran.github,
      state: "done" as const,
      gatheredAt: at,
    };
    await db
      .insert(gathered)
      .values({ repoId: repo.id, askedAt: at, ...row })
      .onConflictDoUpdate({ target: gathered.repoId, set: row });
    return before?.key;
  })().catch((e: unknown) => new Error(`storing it failed: ${(e as Error).message}`));
  if (stored instanceof Error) return fail(stored.message).catch(() => "failed" as const);
  if (stored && stored !== object) await ctx.storage.delete([stored]).catch(() => undefined);
  ctx.log(`gather ${repo.id}: stored, GitHub ${ran.github}`);
  return "gathered";
}
