import { existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Ages } from "@commitscape/data";
import { and, desc, eq, inArray, isNotNull, ne, notInArray, sql } from "drizzle-orm";
import {
  installationToken,
  liveIndex,
  now,
  randomId,
  schema,
  type Db,
  type SurvivalJob,
} from "@commitscape/server";
import { cloneUrl, ensureClone, gitEnv } from "./clone";
import { accountsFor, writeAccounts } from "./accounts";
import { peakMb } from "./admission";
import { copyCache, givePacks, packsIn, returnCache, viewClone, type CacheCopy } from "./aside";
import { cacheFor, holding, holdingRepo, privateDir, repoDir, scratchDir } from "./disk";
import { fetchBlobs, historyBlobs, versionsIn } from "./lean";
import type { JobContext } from "./job";
import { NAME, type Ran } from "./run";
import { hasCache } from "./state";

const { repoAges, repositories, surviving } = schema;

export const SURVIVING_BUDGET_MAX = 4 * 3600;

/** Whether the ages kept for a repository were counted before they held months, so a Build that keeps its Report counts them again. */
export async function agesBeforeMonths(db: Db, repoId: string): Promise<boolean> {
  const [row] = await db
    .select({ months: sql<boolean>`jsonb_exists(${repoAges.ages}, 'months')` })
    .from(repoAges)
    .where(eq(repoAges.repoId, repoId));
  return !!row && !row.months;
}

const EVERYONE_BYTES = 256 << 20;
const HEAD_MOVED = 3;
const BEHIND_BUILDS = 19;

type Aside = {
  head: string | null;
  dir: string;
  kept: "full" | "lean" | null;
  packs: Set<string>;
  cache: CacheCopy;
};

/** How long each person may take in one count of Surviving Lines: the budget, doubled for each attempt after the first, up to four hours. */
export function budgetOf(base: number, attempt = 0): number {
  return Math.min(base * 2 ** Math.max(attempt, 0), Math.max(base, SURVIVING_BUDGET_MAX));
}

type Counted = {
  id: number;
  status: "counted" | "over_budget" | "unknown_person";
  surviving: number | null;
  added: number | null;
  files: number;
  seconds: number;
  oldest?: number | null;
  years?: [year: number, lines: number][] | null;
};

/** Parses what `commitscape surviving --everyone` printed: the head, whether its ownership is whole, and then every person's count and the code lines by the year they were written. */
export function survivingOf(
  stdout: string,
): { head: string; complete: boolean; people: Counted[]; ages: Ages | null } | null {
  try {
    const answer = JSON.parse(stdout) as {
      head?: unknown;
      complete?: unknown;
      people?: unknown;
      ages?: Ages | null;
    };
    if (
      typeof answer.head !== "string" ||
      typeof answer.complete !== "boolean" ||
      !Array.isArray(answer.people)
    )
      return null;
    return {
      head: answer.head,
      complete: answer.complete,
      people: answer.people as Counted[],
      ages: answer.ages ?? null,
    };
  } catch {
    return null;
  }
}

/** Counts everyone's Surviving Lines in one repository at its stored Report's head, from who owns each line, which the cache keeps from one head to the next so a new head works out only the files that changed, and records every person's answer, whoever asked. It reads a view of the kept clone and a copy of the cache, holding the repository only while it takes them and puts back what it made, so a Build never waits for it. A Build that publishes another Report meanwhile does not stop it: who owns each line at the older head is what the next count goes on from. Ownership not worked out within the budget is kept, and the count is queued again with twice the budget to go on from it. A clone still without the file versions of its other branches, which a count reads to follow the files moved there, leaves the count waiting: the quiet Build that fetches them asks for it again. What was asked of a Report replaced since is forgotten, as the Build that replaced it asked for everyone's again, and so are the counts of earlier Reports once this one's are kept. */
export async function runSurvival(
  job: SurvivalJob,
  ctx: JobContext & { budget: number },
): Promise<void> {
  const { db, cfg } = ctx;
  const ofReport = and(eq(surviving.repoId, job.repoId), eq(surviving.reportKey, job.reportKey));
  const mark = (status: string, ids: number[]) =>
    db
      .update(surviving)
      .set({ status, countedAt: now() })
      .where(
        and(
          ofReport,
          job.personIds.length === 0
            ? eq(surviving.status, "queued")
            : inArray(surviving.personId, ids),
        ),
      );
  const forget = () => db.delete(surviving).where(and(ofReport, ne(surviving.status, "counted")));
  const [repo] = await db.select().from(repositories).where(eq(repositories.id, job.repoId));
  if (!repo || repo.reportKey !== job.reportKey) {
    await forget();
    return;
  }
  if (!NAME.test(repo.owner) || !NAME.test(repo.name)) {
    await mark("failed", job.personIds);
    return;
  }
  let token: string | null = repo.isPrivate ? null : ctx.github.token;
  if (repo.isPrivate) {
    token =
      repo.installationId && ctx.app
        ? await installationToken(ctx.app, repo.installationId, repo.name)
        : null;
    if (!token) {
      await mark("failed", job.personIds);
      return;
    }
  }
  const attempt = job.attempt ?? 0;
  const budget = budgetOf(ctx.budget, attempt);
  const key = `surviving-${randomId()}`;
  const scratch = scratchDir(cfg, key);
  const home = repo.isPrivate ? privateDir(cfg, key) : repoDir(cfg, repo.owner, repo.name);
  const env = gitEnv(token);
  const started = Date.now();
  const current = async () =>
    (
      await db
        .select({ reportKey: repositories.reportKey, reportHead: repositories.reportHead })
        .from(repositories)
        .where(eq(repositories.id, job.repoId))
    )[0];
  const setAside = async (): Promise<Aside | "replaced" | "waiting"> => {
    const report = await current();
    if (report?.reportKey !== job.reportKey) return "replaced";
    if (!job.full && versionsIn(join(home, "lean"))?.all === false) return "waiting";
    const at = (name: string) => existsSync(join(home, name, ".git"));
    const kept = at("full") ? "full" : at("lean") && !job.full ? "lean" : null;
    const dir = join(scratch, kept ?? "full");
    if (kept) await viewClone(join(home, kept), dir);
    const root = await cacheFor(cfg, {
      isPrivate: repo.isPrivate,
      owner: repo.owner,
      name: repo.name,
      home,
    });
    return {
      head: report.reportHead,
      dir,
      kept,
      packs: await packsIn(dir),
      cache: await copyCache(root, join(scratch, "cache")),
    };
  };
  const putBack = async (aside: Aside): Promise<void> => {
    if (aside.kept === "lean") await givePacks(aside.dir, aside.packs, join(home, "lean"));
    if (!aside.kept && !existsSync(join(home, "full"))) {
      await mkdir(home, { recursive: true });
      await rename(aside.dir, join(home, "full"));
    }
    if (!(await returnCache(aside.cache)))
      ctx.log(
        `surviving ${job.repoId}: a Build changed the cache meanwhile, so only who owns each line is kept`,
      );
    if (ctx.saveState && (await hasCache(aside.cache.of)))
      await ctx
        .saveState(repo.id, aside.cache.of)
        .catch((e: unknown) => ctx.log(`state of ${repo.id} not saved: ${(e as Error).message}`));
  };
  const countAside = async (): Promise<
    { ran: Ran; head: string | null; leaned: boolean } | "replaced" | "waiting" | "stale" | "failed"
  > => {
    holding.add(key);
    try {
      await mkdir(scratch, { recursive: true });
      const aside = await holdingRepo(home, setAside);
      if (aside === "replaced" || aside === "waiting") return aside;
      const { dir } = aside;
      const leaned = aside.kept === "lean";
      if (leaned) await prefetch(ctx, repo.id, dir, env);
      if (!aside.kept) {
        const cloned = await ensureClone(ctx.run, {
          url: cloneUrl(cfg, repo.owner, repo.name),
          dir,
          blobless: false,
          checkout: false,
          env,
          timeoutMs: cfg.cloneLimit * 1000,
          sizeKb: repo.sizeKb ?? 0,
          opts: { nice: BEHIND_BUILDS, lane: "last" },
        });
        if (!cloned.ok) {
          ctx.log(`surviving ${job.repoId}: clone ${cloned.reason}`);
          return "failed";
        }
      }
      const gh = { ...ctx.github, token: token ?? ctx.github.token };
      const scope = repo.isPrivate ? repo.id : "public";
      const cache = ["--cache-dir", aside.cache.root, "--cache-key", repo.id];
      const engineEnv = {
        ...env,
        ...(cfg.threads ? { COMMITSCAPE_THREADS: String(cfg.threads) } : {}),
      };
      const sized = {
        commits: (await liveIndex(db, repo.id))?.commits ?? 0,
        sizeKb: repo.sizeKb ?? 0,
      };
      const accounts = await writeAccounts(
        ctx.run,
        {
          bin: cfg.bin,
          dir,
          scratch,
          cache,
          env: engineEnv,
          timeoutMs: cfg.timeLimit * 1000,
          nice: BEHIND_BUILDS,
          memoryMb: peakMb("signatures", sized),
          lane: "last",
          log: ctx.log,
        },
        async (signatures) =>
          (
            await accountsFor(
              db,
              gh,
              { owner: repo.owner, name: repo.name, scope },
              signatures,
              cfg.logins,
            )
          ).accounts,
      );
      const args = [
        "surviving",
        "--everyone",
        "--budget-seconds",
        String(budget),
        ...cache,
        "--offline",
        "--max-changeset-size",
        String(cfg.bulkFiles),
      ];
      if (aside.head) args.push("--head", aside.head);
      if (accounts) args.push("--accounts", accounts);
      args.push("--", dir);
      const count = () =>
        ctx.run(cfg.bin, args, engineEnv, (budget + cfg.timeLimit) * 1000, {
          nice: BEHIND_BUILDS,
          maxStdout: EVERYONE_BYTES,
          memoryMb: peakMb("surviving", sized),
          lane: "last",
        });
      let ran = await count();
      const missing =
        leaned && ran.code !== 0 && !ran.timedOut
          ? [...ran.stderr.matchAll(/could not fetch file contents ([0-9a-f]{40,64})/g)].map(
              (m) => m[1] ?? "",
            )
          : [];
      if (missing.length > 0) {
        await fetchBlobs({ dir, env, deadline: Date.now() + cfg.cloneLimit * 1000 }, missing).catch(
          (e: unknown) =>
            ctx.log(`surviving ${job.repoId}: file versions not fetched: ${(e as Error).message}`),
        );
        ctx.log(
          `surviving ${job.repoId}: the blobless clone lacked ${missing.length} file versions, so they are fetched and the count made once more`,
        );
        ran = await count();
      }
      if (ran.code === HEAD_MOVED) {
        ctx.log(
          `surviving ${job.repoId}: the clone's head is not the Report's, so nothing is counted for it`,
        );
        return "stale";
      }
      if (!repo.isPrivate && ran.code === 0) await holdingRepo(home, () => putBack(aside));
      return (await current())?.reportKey === job.reportKey
        ? { ran, head: aside.head, leaned }
        : "replaced";
    } finally {
      await rm(scratch, { recursive: true, force: true });
      if (repo.isPrivate) await rm(home, { recursive: true, force: true });
      holding.delete(key);
    }
  };
  const held = await countAside();
  if (held === "replaced") {
    await forget();
    return;
  }
  if (held === "waiting") {
    ctx.log(
      `surviving ${job.repoId}: counted once a quiet Build has fetched the other branches' file versions`,
    );
    return;
  }
  if (held === "stale" || held === "failed") {
    await mark(held, job.personIds);
    return;
  }
  const { ran, leaned } = held;
  const parsed = ran.code === 0 ? survivingOf(ran.stdout ?? "") : null;
  const answer = parsed && held.head && parsed.head !== held.head ? null : parsed;
  ctx.log(
    `surviving ${job.repoId}: ${answer ? (answer.complete ? `${answer.people.length} people counted` : "ownership not whole yet") : ran.timedOut ? "timed out" : "failed"} in ${((Date.now() - started) / 1000).toFixed(1)} s, budget ${budget} s`,
  );
  const again = async () => {
    if (budget >= budgetOf(ctx.budget, attempt + 1) || !ctx.queueCounts) {
      await mark("over_budget", job.personIds);
      return;
    }
    await ctx
      .queueCounts({
        repoId: job.repoId,
        reportKey: job.reportKey,
        personIds: job.personIds,
        everyone: true,
        attempt: attempt + 1,
      })
      .catch(async (e: unknown) => {
        ctx.log(`surviving ${job.repoId} not queued again: ${(e as Error).message}`);
        await mark("over_budget", job.personIds);
      });
  };
  if (!answer) {
    if (ran.timedOut) await again();
    else if (leaned && ctx.queueCounts) {
      ctx.log(
        `surviving ${job.repoId}: the blobless clone lacked what blame read, so it is counted again from a full clone`,
      );
      await ctx.queueCounts({ ...job, full: true }).catch(async (e: unknown) => {
        ctx.log(`surviving ${job.repoId} not queued again: ${(e as Error).message}`);
        await mark("failed", job.personIds);
      });
    } else await mark("failed", job.personIds);
    return;
  }
  if (!answer.complete) {
    await again();
    return;
  }
  const at = now();
  for (let i = 0; i < answer.people.length; i += 500) {
    const rows = answer.people.slice(i, i + 500).map((p) => ({
      repoId: job.repoId,
      reportKey: job.reportKey,
      personId: p.id,
      status: "counted",
      lines: p.surviving,
      added: p.added,
      files: p.files,
      seconds: p.seconds,
      head: answer.head,
      oldest: p.oldest ?? null,
      years: p.years ?? null,
      askedAt: at,
      countedAt: at,
    }));
    await db
      .insert(surviving)
      .values(rows)
      .onConflictDoUpdate({
        target: [surviving.repoId, surviving.reportKey, surviving.personId],
        set: {
          status: sql`excluded.status`,
          lines: sql`excluded.lines`,
          added: sql`excluded.added`,
          files: sql`excluded.files`,
          seconds: sql`excluded.seconds`,
          head: sql`excluded.head`,
          oldest: sql`excluded.oldest`,
          years: sql`excluded.years`,
          countedAt: sql`excluded.counted_at`,
        },
      });
  }
  if (answer.ages) {
    const kept = { head: answer.head, ages: answer.ages, countedAt: at };
    await db
      .insert(repoAges)
      .values({ repoId: job.repoId, ...kept })
      .onConflictDoUpdate({ target: repoAges.repoId, set: kept });
  }
  const counted = new Set(answer.people.map((p) => p.id));
  await mark(
    "failed",
    job.personIds.filter((id) => !counted.has(id)),
  );
  await db
    .delete(surviving)
    .where(
      and(
        eq(surviving.repoId, job.repoId),
        ne(surviving.reportKey, job.reportKey),
        notInArray(
          surviving.reportKey,
          sql`(select report_key from ${repositories} where id = ${job.repoId} and report_key is not null)`,
        ),
      ),
    );
}

async function prefetch(
  ctx: JobContext,
  repoId: string,
  dir: string,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  const [last] = await ctx.db
    .select({ head: surviving.head })
    .from(surviving)
    .where(
      and(eq(surviving.repoId, repoId), eq(surviving.status, "counted"), isNotNull(surviving.head)),
    )
    .orderBy(desc(surviving.countedAt))
    .limit(1);
  if (!last?.head) return;
  const g = { dir, env, deadline: Date.now() + ctx.cfg.cloneLimit * 1000 };
  try {
    const wanted = await historyBlobs(g, last.head);
    await fetchBlobs(g, wanted);
    ctx.log(`surviving ${repoId}: ${wanted.length} file versions fetched into the blobless clone`);
  } catch (e) {
    ctx.log(
      `surviving ${repoId}: file versions not fetched ahead, so a count that lacks one is made again from a full clone: ${(e as Error).message}`,
    );
  }
}
