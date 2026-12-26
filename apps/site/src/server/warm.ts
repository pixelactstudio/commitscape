import "@tanstack/react-start/server-only";
import { and, desc, eq, gt, isNotNull } from "drizzle-orm";
import { key, OVERVIEW_TOP } from "@commitscape/data";
import {
  isQuickPack,
  listenForLoads,
  now,
  reportIndexOf,
  schema,
  watchRows,
  type Db,
  type Storage,
} from "@commitscape/server";
import { forgetPack, packOf } from "./answers";
import type { EngineService } from "./engine-service";

const { repositories } = schema;

const RECENT = 6;
const RECENT_FOR = 3 * 86_400;
const START_AFTER = 5_000;

export type Warming = {
  db: Db;
  storage: Storage;
  engine: EngineService;
  ahead?: {
    site: () => void;
    repository: (owner: string, name: string) => void;
    files: (repoId: string) => void;
    screens: (owner: string, name: string) => void;
  };
};

/** The answers a repository's first screen asks for, in one Window. */
export function firstAnswers(window: string): string[] {
  return [
    "/api/stats",
    key("/api/landscape", { window }),
    key("/api/outline", {}),
    key("/api/overview", { window, top: OVERVIEW_TOP }),
    key("/api/people", { window, top: OVERVIEW_TOP }),
    key("/api/people", { window }),
    key("/api/map", { window }),
    key("/api/activity", { window }),
  ];
}

type Warmable = Pick<
  typeof repositories.$inferSelect,
  | "id"
  | "indexId"
  | "reportKey"
  | "reportMeta"
  | "reportStats"
  | "owner"
  | "name"
  | "isPrivate"
  | "status"
  | "viewedAt"
>;

const warmable = {
  id: repositories.id,
  viewedAt: repositories.viewedAt,
  indexId: repositories.indexId,
  reportKey: repositories.reportKey,
  reportMeta: repositories.reportMeta,
  reportStats: repositories.reportStats,
  owner: repositories.owner,
  name: repositories.name,
  isPrivate: repositories.isPrivate,
  status: repositories.status,
};

const viewedLately = (repo: Warmable) => (repo.viewedAt ?? 0) >= now() - RECENT_FOR;

function makeFilesAhead(w: Warming, repo: Warmable): void {
  if (repo.status === "ok" && (!repo.isPrivate || viewedLately(repo))) w.ahead?.files(repo.id);
}

async function drawable(w: Warming, repo: Warmable): Promise<boolean> {
  if (repo.isPrivate || repo.status !== "ok") return false;
  const pack = await packOf(w.db, repo.indexId, { waits: 0 });
  return pack !== null && !isQuickPack(pack);
}

async function makeAhead(w: Warming, repo: Warmable): Promise<void> {
  if (!(await drawable(w, repo))) return;
  w.ahead?.repository(repo.owner, repo.name);
  w.ahead?.screens(repo.owner, repo.name);
}

async function warmRepo(w: Warming, repo: Warmable): Promise<number> {
  const pack = await packOf(w.db, repo.indexId, { waits: 0 });
  if (repo.indexId === null || pack === null) return 0;
  const index = await reportIndexOf(w.storage, repo).catch(() => null);
  const warmed = await w.engine.warm(pack, firstAnswers(index?.meta.window ?? "all"));
  return warmed;
}

/** Has the engine service read the packs of the repositories viewed most recently, and work out their first screen's answers, one after another. */
export async function warmRecent(w: Warming, count = RECENT): Promise<number> {
  const recent = await w.db
    .select(warmable)
    .from(repositories)
    .where(and(isNotNull(repositories.indexId), gt(repositories.viewedAt, now() - RECENT_FOR)))
    .orderBy(desc(repositories.viewedAt))
    .limit(count);
  let warmed = 0;
  for (const repo of recent) {
    if ((await warmRepo(w, repo).catch(() => 0)) > 0) warmed += 1;
    if (await drawable(w, repo).catch(() => false)) w.ahead?.screens(repo.owner, repo.name);
  }
  return warmed;
}

/** Draws the Cards of a public repository ahead once a Build has loaded or published its full Stored Index, makes its git files, and warms its pack when the repository was viewed lately, so its next visitor does not wait for them; nothing until it has a pack. */
export async function warmLoaded(w: Warming, si: number): Promise<boolean> {
  forgetPack(w.db, si);
  const [repo] = await w.db.select(warmable).from(repositories).where(eq(repositories.indexId, si));
  if (!repo) return false;
  await makeAhead(w, repo);
  makeFilesAhead(w, repo);
  if (!viewedLately(repo)) return false;
  return (await warmRepo(w, repo)) > 0;
}

/** Has the git files of a repository viewed lately made again once its git data or its pull requests have changed. */
export async function warmGit(w: Warming, repoId: string): Promise<void> {
  const [repo] = await w.db.select(warmable).from(repositories).where(eq(repositories.id, repoId));
  if (repo && viewedLately(repo)) makeFilesAhead(w, repo);
}

/** Listens for Stored Indexes the Builder loads and publishes and for the git data and pull requests it reads and warms them, and warms the recently viewed ones a few seconds after the Site starts; the returned function stops it. */
export function startWarming(url: string, warming: () => Warming): () => Promise<void> {
  let queue = Promise.resolve();
  const later = (work: () => Promise<unknown>) => {
    queue = queue.then(() =>
      work().then(
        () => undefined,
        () => undefined,
      ),
    );
  };
  const stop = listenForLoads(url, (si) => later(() => warmLoaded(warming(), si)));
  const unwatch = ["repo_git", "pull_requests"].map((table) =>
    watchRows(table, (id) => later(() => warmGit(warming(), id))),
  );
  const start = setTimeout(() => {
    warming().ahead?.site();
    later(() => warmRecent(warming()));
  }, START_AFTER);
  start.unref?.();
  return async () => {
    clearTimeout(start);
    for (const off of unwatch) off();
    await stop();
  };
}

const running = globalThis as { commitscapeWarming?: { by: symbol; stop: () => Promise<void> } };
const self = Symbol("warming");

/** Starts warming once per Site process, and again with the code the server now runs when it is loaded anew. */
export function warmSite(url: string, warming: () => Warming): void {
  const before = running.commitscapeWarming;
  if (before?.by === self) return;
  void before?.stop();
  running.commitscapeWarming = { by: self, stop: startWarming(url, warming) };
}
