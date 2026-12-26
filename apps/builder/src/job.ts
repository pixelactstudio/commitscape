import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { and, eq, sql } from "drizzle-orm";
import {
  besidePack,
  BUILD_FORMAT,
  type createDb,
  deleteIndexes,
  dropIndexes,
  dropPacks,
  liveIndex,
  LOADED,
  loadExport,
  makeLive,
  now,
  PRIORITY,
  randomId,
  recordBuildEvents,
  reportEvents,
  reportPrefix,
  schema,
  packKey,
  screensKey,
  type AtlasJob,
  type BuildJob,
  type Db,
  type GitHubApp,
  type Loaded,
  type Storage,
  type SurvivalJob,
  refsUnchanged,
} from "@commitscape/server";
import type { BuildFailure, Meta } from "@commitscape/data";
import { accountsFor } from "./accounts";
import { makeScreens, storeScreens, type Screens } from "./screens";
import { agesBeforeMonths } from "./survival";
import { cloneUrl, gitEnv, remoteRefs, type RemoteRefs } from "./clone";
import type { Config } from "./config";
import { repoDir } from "./disk";
import { versionsIn } from "./lean";
import type { SummaryPerson } from "./engine";
import type { GitHubApi } from "./github";
import { buildGitData } from "./gitdata";
import { pullsToken } from "./pulls";
import {
  build,
  BUILD_ATTEMPTS,
  timeLimitOf,
  type Deps,
  type Made,
  type Outcome,
  type Written,
} from "./run";
import { Phases, type Telemetry } from "./telemetry";
import { restoreState, saveState, stateKeys } from "./state";
import { makeAtlas, storeAtlas } from "./universe";
import { checkVisibility } from "./visibility";

const { builds, repoPeople, repositories, storedIndexes, surviving } = schema;

export const MORE_LINES_MAX = 3;
export const MORE_LINES_AFTER = 60;

const HEAD_CHECK_MS = 30_000;

export type JobContext = {
  db: Db;
  pool?: ReturnType<typeof createDb>["pool"];
  loadIndex?: (repoId: string, dir: string) => Promise<Loaded>;
  storage: Storage;
  cfg: Config;
  app: GitHubApp | null;
  run: Deps["run"];
  github: GitHubApi;
  tokenSecret?: string;
  log: (line: string) => void;
  telemetry?: Telemetry;
  queuePulls?: (repoId: string) => Promise<void>;
  queueCounts?: (job: SurvivalJob) => Promise<void>;
  saveState?: (repoId: string, root: string) => Promise<unknown>;
  prefetch?: Deps["prefetch"];
  queueBuild?: (
    job: BuildJob & { attempt: number },
    priority: number,
    startAfter?: number,
  ) => Promise<void>;
  queueAtlas?: (job: AtlasJob) => Promise<void>;
  queueGather?: (repoId: string) => Promise<void>;
  packFormat?: () => Promise<number>;
};

export type JobAsked = Pick<BuildJob, "userId" | "more">;

/** Runs one queued Build: claims it, publishes the Stored Index without lines as soon as it is loaded and with them after, and always leaves the Build ended or queued again. A lines Report published queues a gather of its Gathered Sections. One past its time limit is queued again to go on from the lines it counted; one that left commits not counted queues a quiet Build to count them, at once when it left out file versions of other branches, and the count of Surviving Lines that needs those is asked for after it. */
export async function runJob(
  buildId: string,
  ctx: JobContext,
  attempt = 1,
  asked: JobAsked = {},
): Promise<void> {
  const { db, log } = ctx;
  const [claimed] = await db
    .update(builds)
    .set({ state: "running", step: "cloning", startedAt: now(), reason: null, detail: null })
    .where(and(eq(builds.id, buildId), eq(builds.state, "queued")))
    .returning({ id: builds.id });
  if (!claimed) return;
  const tidying: Promise<unknown>[] = [];
  const later: Later = (work) =>
    void tidying.push(
      work.catch((e: unknown) =>
        log(`build ${buildId}: not all it replaced was deleted: ${(e as Error).message}`),
      ),
    );
  try {
    await claimedJob(buildId, ctx, attempt, asked, later);
  } catch (e) {
    log(`build ${buildId}: ${(e as Error).message}`);
  } finally {
    await db
      .update(builds)
      .set({
        state: "failed",
        step: null,
        reason: "error",
        detail: "the Build stopped unexpectedly",
        finishedAt: now(),
      })
      .where(and(eq(builds.id, buildId), eq(builds.state, "running")))
      .catch((e: unknown) => log(`build ${buildId} not ended: ${(e as Error).message}`));
    await Promise.all(tidying);
  }
}

type Later = (work: Promise<unknown>) => void;

const said = (phases: Phases) =>
  Object.fromEntries(
    Object.entries(phases.seconds).map(([k, v]) => [`seconds_${k.replace(/ /g, "_")}`, v]),
  );

async function claimedJob(
  buildId: string,
  ctx: JobContext,
  attempt: number,
  asked: JobAsked,
  later: Later,
): Promise<void> {
  const { db, log } = ctx;
  const [found] = await db
    .select({ repo: repositories })
    .from(builds)
    .innerJoin(repositories, eq(repositories.id, builds.repoId))
    .where(eq(builds.id, buildId));
  if (!found) return;
  const { repo } = found;
  const more = asked.more ?? 0;
  const who = {
    userId: asked.userId,
    repo: repo.isPrivate ? `private:${buildId}` : repo.id,
  };
  const phases = new Phases();
  const about = {
    attempt,
    more,
    private: repo.isPrivate,
    seed: repo.seed,
    size_kb: repo.sizeKb ?? null,
  };
  ctx.telemetry?.capture("build started", who, about);
  const end = (
    state: "failed" | "done",
    set: {
      reason?: BuildFailure | null;
      detail?: string | null;
      seconds?: number;
      partial?: boolean;
    },
  ) =>
    db
      .update(builds)
      .set({
        state,
        step: null,
        finishedAt: now(),
        reason: set.reason ?? null,
        detail: set.detail ?? null,
        ...(set.seconds !== undefined ? { seconds: Math.round(set.seconds) } : {}),
        ...(set.partial !== undefined ? { partial: set.partial } : {}),
      })
      .where(eq(builds.id, buildId));

  const token = await pullsToken(db, ctx.app, ctx.tokenSecret, repo, null);
  if (repo.isPrivate && !token) {
    await end("failed", { reason: "private", detail: "no installation token" });
    ctx.telemetry?.capture("build failed", who, { ...about, reason: "private" });
    return;
  }
  const scope = repo.isPrivate ? repo.id : "public";
  const gh: GitHubApi = { ...ctx.github, token: token ?? ctx.github.token };
  const gitToken = repo.isPrivate ? token : ctx.github.token;
  let pullsQueued = !!more;
  const started = Date.now();
  const kept = repoDir(ctx.cfg, repo.owner, repo.name);
  const known =
    repo.reportKey !== null || ["full", "lean"].some((d) => existsSync(join(kept, d, ".git")));
  const remote =
    !more && attempt === 1 && known
      ? await remoteRefs(
          ctx.run,
          cloneUrl(ctx.cfg, repo.owner, repo.name),
          gitEnv(gitToken),
          HEAD_CHECK_MS,
        ).catch(() => null)
      : null;
  if (
    remote &&
    !(await agesBeforeMonths(db, repo.id)) &&
    (await keptUnchanged(ctx, repo, remote))
  ) {
    const seconds = (Date.now() - started) / 1000;
    await end("done", { seconds, partial: false });
    ctx.telemetry?.capture("build unchanged", who, { ...about, seconds });
    log(
      `build ${buildId} ${repo.id}: its head has not moved, so the Report is kept, in ${seconds.toFixed(2)} s`,
    );
    return;
  }
  const othersLeft = () => versionsIn(join(kept, "lean"))?.all === false;
  const counting = !!more && othersLeft();
  const load =
    ctx.loadIndex ??
    (ctx.pool
      ? (repoId: string, dir: string) =>
          loadExport(ctx.pool as NonNullable<JobContext["pool"]>, repoId, dir)
      : null);

  const drawn = new Map<string, Drawn>();
  const written = async (built: Written): Promise<void> => {
    if (built.phase !== "full") return;
    const drawing = draw(ctx, phases, built);
    drawn.set(built.dir, drawing);
    await Promise.allSettled([drawing.atlas, drawing.screens]);
  };
  const publish = async (made: Made): Promise<boolean> => {
    const continuing = made.phase === "quick" || (!!ctx.queueBuild && more < MORE_LINES_MAX);
    const refs = made.refs ?? remote?.refs ?? null;
    const target = await publishBuild(ctx, phases, buildId, made, continuing, refs, {
      drawn: drawn.get(made.dir) ?? null,
      later,
    });
    if (!target) return false;
    const at = (Date.now() - started) / 1000;
    if (made.phase === "quick") {
      await db.update(builds).set({ partial: true }).where(eq(builds.id, buildId));
      ctx.telemetry?.capture("build quick published", who, {
        ...about,
        kind: phases.kind,
        seconds: at,
        commits: made.manifest.total,
        ...said(phases),
      });
    } else {
      await end("done", { seconds: at, partial: false });
    }
    if (!pullsQueued) {
      pullsQueued = true;
      await ctx
        .queuePulls?.(target.id)
        .catch((e: unknown) => log(`pulls for ${target.id} not queued: ${(e as Error).message}`));
    }
    if (made.phase === "full")
      await ctx
        .queueGather?.(target.id)
        .catch((e: unknown) => log(`gather for ${target.id} not queued: ${(e as Error).message}`));
    if (made.phase === "full" && (target.fresh || (await agesBeforeMonths(db, target.id))))
      await queueEveryone(ctx, target.id, target.prefix, target.people).catch((e: unknown) =>
        log(`counts for ${target.id} not queued: ${(e as Error).message}`),
      );
    log(
      `build ${buildId} ${target.id}: ${made.phase} Report published after ${at.toFixed(1)} s, built in ${made.seconds} s`,
    );
    return true;
  };

  const stateTier = ctx.cfg.state
    ? { storage: ctx.storage, keys: stateKeys(ctx.cfg.state.secret), db, log }
    : null;
  const currentId = async () =>
    (await db.select({ id: builds.repoId }).from(builds).where(eq(builds.id, buildId)))[0]?.id ??
    repo.id;
  const gitCfg = ctx.cfg.git;
  const outcome = load
    ? await build(
        {
          id: buildId,
          repo: repo.id,
          owner: repo.owner,
          name: repo.name,
          sizeKb: repo.sizeKb ?? 0,
          private: repo.isPrivate,
          token: gitToken,
          seed: repo.seed,
          attempt,
          hasLines: !!repo.reportKey && repo.reportLines !== false,
          more: more > 0,
          lean: await leanReady(db, repo),
          forkOf: repo.isPrivate ? null : parentOf(repo.facts),
        },
        ctx.cfg,
        {
          run: ctx.run,
          log,
          phases,
          progress: async (step) => {
            await db
              .update(builds)
              .set({ step })
              .where(and(eq(builds.id, buildId), eq(builds.state, "running")));
          },
          accounts: async (signatures) => {
            const got = await accountsFor(
              db,
              gh,
              { owner: repo.owner, name: repo.name, scope },
              signatures,
              ctx.cfg.logins,
            );
            log(
              `build ${buildId}: logins for ${Object.keys(got.accounts).length} of ${signatures.length} emails, ${got.asked} asked in ${got.requests} requests`,
            );
            return got.accounts;
          },
          written,
          publish,
          ...(ctx.prefetch ? { prefetch: ctx.prefetch } : {}),
          ...(ctx.packFormat ? { packFormat: ctx.packFormat } : {}),
          ...(stateTier
            ? {
                state: {
                  restore: (root: string) => restoreState(stateTier, repo.id, root),
                  save: (root: string) => saveState(stateTier, repo.id, root),
                },
              }
            : {}),
          index: {
            live: async () => liveIndex(db, await currentId()),
            load: async (dir: string) => load(await currentId(), dir),
          },
          ...(gitCfg
            ? {
                git: (dir: string, env: NodeJS.ProcessEnv) =>
                  buildGitData({
                    db,
                    storage: ctx.storage,
                    cfg: gitCfg,
                    repoId: repo.id,
                    buildId,
                    dir,
                    env,
                    log,
                    private: repo.isPrivate,
                  }).then(() => undefined),
              }
            : {}),
        },
      )
    : ({
        published: null,
        seconds: 0,
        failure: { reason: "error", detail: "no database to load the Stored Index into" },
        resumable: false,
        kind: phases.kind,
        made: null,
      } satisfies Outcome);
  const why = outcome.failure;
  log(
    `build ${buildId} ${repo.id}: ${outcome.published ?? "nothing"} published${why ? `, ${why.reason}` : ""} in ${outcome.seconds} s, ${outcome.kind}, attempt ${attempt}${more ? `, more lines ${more}` : ""}`,
  );
  log(
    `build ${buildId} steps: ${
      Object.entries(phases.seconds)
        .map(([step, s]) => `${step} ${s} s`)
        .join(", ") || "none"
    }`,
  );
  const summary = {
    ...about,
    kind: outcome.kind,
    seconds: outcome.seconds,
    commits: outcome.made?.manifest.total ?? null,
    lines_left: outcome.made?.manifest.lines_left ?? null,
    ...said(phases),
  };
  if (why?.reason === "timed_out" && attempt < BUILD_ATTEMPTS && ctx.queueBuild) {
    await db
      .update(builds)
      .set({ state: "queued", step: null, startedAt: null, requestedAt: now() })
      .where(eq(builds.id, buildId));
    const again = {
      buildId,
      repoId: repo.id,
      attempt: attempt + 1,
      ...(asked.userId ? { userId: asked.userId } : {}),
      ...(more ? { more } : {}),
    };
    const queued = await ctx
      .queueBuild(again, more ? PRIORITY.lines : repo.seed ? PRIORITY.seed : PRIORITY.person)
      .then(() => true)
      .catch((e: unknown) => {
        log(`build ${buildId} not queued again: ${(e as Error).message}`);
        return false;
      });
    if (queued) {
      if (counting && !othersLeft()) await queueWaiting(ctx, await currentId(), false);
      ctx.telemetry?.capture("build failed", who, { ...summary, reason: why.reason, again: true });
      return;
    }
  }
  if (outcome.published === "full") {
    await end("done", { seconds: outcome.seconds, partial: false });
    const left = outcome.made?.manifest.lines_left ?? 0;
    const after = othersLeft() ? 0 : MORE_LINES_AFTER;
    const quiet = left > 0 && (await queueMoreLines(ctx, await currentId(), more + 1, after));
    if (othersLeft() ? !quiet : counting) await queueWaiting(ctx, await currentId(), othersLeft());
    ctx.telemetry?.capture("build done", who, summary);
    return;
  }
  if (counting) await queueWaiting(ctx, await currentId(), othersLeft());
  if (outcome.published === "quick") {
    await end("done", {
      seconds: outcome.seconds,
      partial: true,
      reason: why?.reason ?? "error",
      detail: why?.detail ?? null,
    });
    await linesOff(db, buildId).catch((e: unknown) =>
      log(`build ${buildId}: ${(e as Error).message}`),
    );
  } else {
    await end("failed", { reason: why?.reason ?? "error", detail: why?.detail ?? null });
    if (!repo.isPrivate && ctx.github.token && ["not_found", "private"].includes(why?.reason ?? ""))
      await checkVisibility(db, ctx.github, [{ name: repo.id, githubId: repo.githubId }]).catch(
        (e: unknown) => log(`visibility of ${repo.id}: ${(e as Error).message}`),
      );
  }
  ctx.telemetry?.capture("build failed", who, {
    ...summary,
    reason: why?.reason ?? "error",
    published: outcome.published,
  });
}

function parentOf(facts: string | null): string | null {
  try {
    const parent = (JSON.parse(facts ?? "null") as { parent?: unknown } | null)?.parent;
    return typeof parent === "string" ? parent : null;
  } catch {
    return null;
  }
}

/** Whether a Build can end at its head check: the Report is whole, and the remote's HEAD and every branch and tag are as the Build that published it saw them, asked with one `git ls-remote`, without a clone, the engine or an upload. Records when that was found. */
async function keptUnchanged(
  ctx: JobContext,
  repo: typeof repositories.$inferSelect,
  remote: RemoteRefs,
): Promise<boolean> {
  const live = await liveIndex(ctx.db, repo.id);
  if (!refsUnchanged(repo, live, remote)) return false;
  await ctx.db.update(repositories).set({ checkedAt: now() }).where(eq(repositories.id, repo.id));
  return true;
}

/** Whether a public repository's Builds may read a blobless clone, fetching only the file versions they read: its Lines Changed are all counted and its Report's Surviving Lines are, so no Build or count needs the whole history's files again. */
async function leanReady(db: Db, repo: typeof repositories.$inferSelect): Promise<boolean> {
  if (repo.isPrivate || !repo.reportKey || repo.reportLines !== true) return false;
  const live = await liveIndex(db, repo.id);
  if (!live?.lines || (live.linesLeft ?? 0) > 0) return false;
  const counts = await db
    .select({ status: surviving.status })
    .from(surviving)
    .where(and(eq(surviving.repoId, repo.id), eq(surviving.reportKey, repo.reportKey)));
  return (
    counts.some((c) => c.status === "counted") &&
    !counts.some((c) => c.status === "queued" || c.status === "over_budget")
  );
}

/** Asks for the count of Surviving Lines that waited for the other branches' file versions, from a full clone when they never came. */
async function queueWaiting(ctx: JobContext, repoId: string, full: boolean): Promise<void> {
  const [waiting] = await ctx.db
    .select({ reportKey: surviving.reportKey })
    .from(surviving)
    .innerJoin(
      repositories,
      and(eq(repositories.id, surviving.repoId), eq(repositories.reportKey, surviving.reportKey)),
    )
    .where(and(eq(surviving.repoId, repoId), eq(surviving.status, "queued")))
    .limit(1);
  if (!waiting) return;
  const job = { repoId, reportKey: waiting.reportKey, personIds: [], everyone: true };
  await ctx
    .queueCounts?.({ ...job, ...(full ? { full } : {}) })
    .catch((e: unknown) => ctx.log(`counts for ${repoId} not queued: ${(e as Error).message}`));
}

async function queueMoreLines(
  ctx: JobContext,
  repoId: string,
  more: number,
  after: number,
): Promise<boolean> {
  if (!ctx.queueBuild || more > MORE_LINES_MAX) return false;
  const id = randomId();
  await ctx.db.insert(builds).values({ id, repoId, state: "queued", requestedAt: now() });
  return ctx
    .queueBuild({ buildId: id, repoId, attempt: 1, more }, PRIORITY.lines, after)
    .then(() => true)
    .catch(async (e: unknown) => {
      ctx.log(`more lines for ${repoId} not queued: ${(e as Error).message}`);
      await ctx.db
        .update(builds)
        .set({ state: "failed", reason: "paused", detail: String(e), finishedAt: now() })
        .where(eq(builds.id, id));
      return false;
    });
}

async function linesOff(db: Db, buildId: string): Promise<void> {
  const [named] = await db
    .select({ id: repositories.id })
    .from(builds)
    .innerJoin(repositories, eq(repositories.id, builds.repoId))
    .where(eq(builds.id, buildId));
  if (!named) return;
  await db
    .update(repositories)
    .set({ reportMeta: sql`jsonb_set(${repositories.reportMeta}, '{lines}', '"off"')` })
    .where(
      and(
        eq(repositories.id, named.id),
        eq(repositories.reportLines, false),
        sql`${repositories.reportMeta}->>'lines' = 'counting'`,
      ),
    );
}

type Drawn = { atlas: Promise<string> | null; screens: Promise<Screens> };

/** Begins what is made of a Build's pack alone, its Atlas and its standard screens, both at once and beside the load of its rows. */
function draw(ctx: JobContext, phases: Phases, built: Written): Drawn {
  const { cfg, run } = ctx;
  const how = {
    bin: cfg.bin,
    dir: built.dir,
    timeoutMs: timeLimitOf(cfg) * 1000,
    nice: cfg.nice,
    commits: built.manifest.total,
  };
  const { atlas } = cfg;
  return {
    atlas: atlas
      ? phases.time(`atlas ${built.phase}`, "atlas", () =>
          makeAtlas(run, { ...how, quality: atlas.quality, file: built.pack }),
        )
      : null,
    screens: phases.time(`screens ${built.phase}`, "screens", () =>
      makeScreens(run, {
        ...how,
        pack: built.pack,
        env: cfg.threads ? { COMMITSCAPE_THREADS: String(cfg.threads) } : {},
      }),
    ),
  };
}

type Published = { id: string; prefix: string; people: SummaryPerson[]; fresh: boolean };

/** Uploads a Build's pack, with the Atlas and the screens made of it, then makes its Stored Index the repository's Report: the pack's key on the Stored Index, the Report's meta and stats on the repository, its people, and the version the rest compares against. The rows, the pack and the Report objects it replaces are deleted after, by `later`. What it shows new against the Report before it goes to the repository's feed. A quick one never replaces one with lines, and one of the same head and Stored Index keeps its version, so counts made for it stay. */
async function publishBuild(
  ctx: JobContext,
  phases: Phases,
  buildId: string,
  made: Made,
  continuing: boolean,
  refs: string | null,
  { drawn, later }: { drawn: Drawn | null; later: Later },
): Promise<Published | null> {
  const { db, storage } = ctx;
  const [named] = await db
    .select({
      id: repositories.id,
      reportKey: repositories.reportKey,
      reportLines: repositories.reportLines,
    })
    .from(builds)
    .innerJoin(repositories, eq(repositories.id, builds.repoId))
    .where(eq(builds.id, buildId));
  if (!named) return null;
  if (made.phase === "quick" && named.reportKey && named.reportLines !== false) return null;
  const si = made.loaded.si;
  const pack = packKey(named.id, si, made.manifest.head ?? null, buildId, made.phase === "quick");
  let atlasPending = false;
  const beside = Promise.all([
    drawn?.atlas
      ?.then((out) => storeAtlas(storage, si, pack, out))
      .catch((e: unknown) => {
        atlasPending = true;
        ctx.log(`atlas of ${named.id}: ${(e as Error).message}, so it is made later`);
      }),
    drawn?.screens
      .then((screens) => storeScreens(storage, screensKey(pack), screens))
      .catch((e: unknown) =>
        ctx.log(
          `screens of ${named.id}: ${(e as Error).message}, so the engine service answers them`,
        ),
      ),
  ]);
  const forget = async () => {
    await storage.delete([pack]).catch(() => undefined);
    for (const prefix of besidePack(si, pack))
      await storage.deletePrefix(prefix).catch(() => undefined);
  };
  const body = await readFile(made.pack);
  try {
    await phases.time(`upload ${made.phase}`, "http.client", () =>
      storage.put(pack, body, { type: "application/octet-stream" }),
    );
  } catch (e) {
    await beside;
    await forget();
    throw e;
  }
  await beside;
  const lines = made.phase === "full" && made.manifest.lines_mainline;
  const same =
    made.phase === "full" &&
    named.reportLines === true &&
    !made.loaded.full &&
    made.before?.id === si &&
    made.before.head === made.manifest.head;
  const prefix =
    same && named.reportKey
      ? named.reportKey
      : reportPrefix(named.id, made.phase === "full" ? buildId : `${buildId}-quick`);
  const { stats, people } = made.summary;
  const meta: Meta = {
    ...made.summary.meta,
    lines: lines ? "counted" : continuing ? "counting" : "off",
  };
  const target = await db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        id: repositories.id,
        reportKey: repositories.reportKey,
        reportHead: repositories.reportHead,
        reportStats: repositories.reportStats,
      })
      .from(builds)
      .innerJoin(repositories, eq(repositories.id, builds.repoId))
      .where(eq(builds.id, buildId));
    if (!current) return null;
    const [index] = await tx
      .select({ pack: storedIndexes.pack })
      .from(storedIndexes)
      .where(eq(storedIndexes.id, si));
    await tx
      .update(storedIndexes)
      .set({ pack, buildFormat: BUILD_FORMAT })
      .where(eq(storedIndexes.id, si));
    const dropped = await makeLive(tx, current.id, si);
    await tx
      .update(repositories)
      .set({
        reportKey: prefix,
        reportHead: made.manifest.head ?? null,
        ...(refs ? { reportRefs: refs } : {}),
        reportAt: sql`greatest(${now()}, coalesce(${repositories.reportAt}, 0) + 1)`,
        reportBytes: body.length,
        reportLines: lines,
        reportMeta: meta,
        reportStats: stats,
        busFactor: stats.bus_factor,
        maintainers: stats.maintainers,
        commits30d: stats.commits_30d,
        codeLines: stats.code_lines,
      })
      .where(eq(repositories.id, current.id));
    const rows = people.map((p) => ({
      repoId: current.id,
      personId: p.person_id,
      name: p.name,
      login: p.login,
      commits: p.commits,
      linesAdded: lines ? p.lines_added : null,
      linesRemoved: lines ? p.lines_removed : null,
      first: p.first,
      last: p.last,
      reportKey: prefix,
    }));
    const was = await tx
      .select({ name: repoPeople.name, login: repoPeople.login, first: repoPeople.first })
      .from(repoPeople)
      .where(eq(repoPeople.repoId, current.id));
    const events = reportEvents(
      current.reportKey
        ? {
            head: current.reportHead,
            commits: current.reportStats?.commits ?? null,
            people: was.map((p) => ({ ...p, first: p.first ?? 0 })),
          }
        : null,
      { head: made.manifest.head ?? null, commits: stats.commits, people },
    );
    await tx.delete(repoPeople).where(eq(repoPeople.repoId, current.id));
    for (let i = 0; i < rows.length; i += 1000)
      await tx.insert(repoPeople).values(rows.slice(i, i + 1000));
    await tx.execute(sql`SELECT pg_notify(${LOADED}, ${String(si)})`);
    return { current, replaced: index?.pack ?? null, dropped, events };
  });
  if (!target) {
    await forget();
    if (prefix !== named.reportKey) await storage.deletePrefix(`${prefix}/`).catch(() => undefined);
    return null;
  }
  const { current, replaced, dropped, events } = target;
  if (atlasPending)
    await ctx
      .queueAtlas?.({ repoId: current.id, si, pack })
      .catch((e: unknown) => ctx.log(`atlas of ${current.id} not queued: ${(e as Error).message}`));
  later(
    recordBuildEvents(db, current.id, events).catch((e: unknown) =>
      ctx.log(`events of ${current.id}: ${(e as Error).message}`),
    ),
  );
  if (replaced && replaced !== pack) later(dropPacks(db, storage, [{ si, pack: replaced }]));
  if (dropped.length > 0)
    later(
      deleteIndexes(
        db,
        dropped.map((x) => x.id),
      ).then(() => dropIndexes(db, storage, dropped)),
    );
  if (current.reportKey && current.reportKey !== prefix)
    later(storage.deletePrefix(`${current.reportKey}/`));
  return { id: current.id, prefix, people, fresh: current.reportKey !== prefix };
}

async function queueEveryone(
  ctx: JobContext,
  repoId: string,
  reportKey: string,
  people: SummaryPerson[],
): Promise<void> {
  if (!ctx.queueCounts) return;
  const at = now();
  const ids = people.map((p) => p.person_id);
  for (let i = 0; i < ids.length; i += 1000) {
    await ctx.db
      .insert(surviving)
      .values(
        ids
          .slice(i, i + 1000)
          .map((personId) => ({ repoId, reportKey, personId, status: "queued", askedAt: at })),
      )
      .onConflictDoNothing();
  }
  await ctx.queueCounts({ repoId, reportKey, personIds: [], everyone: true });
}
