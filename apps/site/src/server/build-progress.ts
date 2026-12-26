import "@tanstack/react-start/server-only";
import { and, count, desc, eq, gt, isNotNull, lt } from "drizzle-orm";
import type { BuildProgress, BuildStepId, BuildStepNow, BuildStepState } from "@commitscape/data";
import { holdsUntil, now, schema, type Db } from "@commitscape/server";
import { lastBuild, resolve, type Deps, type Row, type Viewer } from "./repos";

const { builds, repositories } = schema;

type BuildRow = NonNullable<Awaited<ReturnType<typeof lastBuild>>>;

export const STEP_ORDER: readonly BuildStepId[] = [
  "history",
  "code",
  "lines",
  "hotspots",
  "github",
];

const SHARE: Record<BuildStepId, number> = {
  history: 0.45,
  code: 0,
  lines: 0.55,
  hotspots: 0,
  github: 0,
};

const PAST = 200;

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};

/** How long a Build of a repository this size takes, read from the last Builds that finished: the median of those of a size within four times it, else the median seconds a kilobyte times its size; null when none has finished. */
export async function expectedSeconds(db: Db, sizeKb: number | null): Promise<number | null> {
  const past = await db
    .select({ seconds: builds.seconds, sizeKb: repositories.sizeKb })
    .from(builds)
    .innerJoin(repositories, eq(repositories.id, builds.repoId))
    .where(and(eq(builds.state, "done"), gt(builds.seconds, 0), isNotNull(repositories.sizeKb)))
    .orderBy(desc(builds.finishedAt))
    .limit(PAST);
  const rows = past.flatMap((r) =>
    r.seconds !== null && r.sizeKb !== null
      ? [{ seconds: r.seconds, kb: Math.max(1, r.sizeKb) }]
      : [],
  );
  if (rows.length === 0) return null;
  const size = Math.max(1, sizeKb ?? 1);
  const near = rows.filter((r) => r.kb >= size / 4 && r.kb <= size * 4);
  if (near.length >= 3) return Math.round(median(near.map((r) => r.seconds)));
  return Math.max(10, Math.round(median(rows.map((r) => r.seconds / r.kb)) * size));
}

/** The steps of a Build as the repository's row and the Build's row tell them at `at`: reading the history and counting the code (both done when its Report without lines is published), lines over time, then Hotspots and coupling (done when the Report with lines is), then GitHub's pull requests and releases; how far it is, from the seconds it has run against `expected`. */
export function progressOf(
  row: Row,
  build: BuildRow,
  ahead: number,
  expected: number | null,
  at = now(),
): BuildProgress {
  const state = build.state as BuildProgress["state"];
  const since = build.startedAt ?? build.requestedAt;
  const fresh = !!row.reportKey && (row.reportAt ?? 0) >= since;
  const finished = state === "done";
  const read = fresh || finished;
  const lines = (fresh && row.reportLines !== false) || finished;
  const github = (row.pullsReadAt ?? 0) >= since && (row.releasesReadAt ?? 0) >= since;
  const going = state === "running";
  if (going) holdsUntil(Date.now() + 1000);
  const of = (id: BuildStepId): BuildStepState => {
    if (state === "queued") return "waiting";
    switch (id) {
      case "history":
        return read ? "done" : going ? "running" : "waiting";
      case "code":
        return read ? "done" : "waiting";
      case "lines":
        return lines ? "done" : going && fresh ? "running" : "waiting";
      case "hotspots":
        return lines ? "done" : "waiting";
      case "github":
        return github ? "done" : lines ? "running" : "waiting";
    }
  };
  const states = STEP_ORDER.map((id) => [id, of(id)] as const);
  const doneShare = states.reduce((n, [id, s]) => n + (s === "done" ? SHARE[id] : 0), 0);
  const running = states.find(([id, s]) => s === "running" && SHARE[id] > 0)?.[0] ?? null;
  const runShare = running ? SHARE[running] : 0;
  const elapsed =
    state === "queued" || build.startedAt === null
      ? 0
      : Math.max(0, (going ? at : (build.finishedAt ?? at)) - build.startedAt);
  const timed = expected !== null && expected > 0 ? elapsed / expected : null;
  const overall = finished
    ? 1
    : timed === null
      ? doneShare
      : Math.min(Math.max(timed, doneShare), doneShare + runShare * 0.95);
  const stats = row.reportStats;
  const quick =
    fresh && row.reportLines === false && build.startedAt !== null
      ? Math.max(0, (row.reportAt ?? 0) - build.startedAt)
      : null;
  const codeLines = stats?.code_lines ?? row.codeLines;
  const steps = states.map(([id, s]): BuildStepNow => {
    const percent =
      s === "running" && id === running
        ? Math.round(((overall - doneShare) / runShare) * 100)
        : null;
    const found =
      s !== "done"
        ? null
        : id === "history" && stats
          ? { commits: stats.commits, people: stats.people }
          : id === "code" && codeLines !== null
            ? { codeLines }
            : null;
    return {
      id,
      state: s,
      percent,
      found,
      seconds: id === "history" && s === "done" ? quick : null,
    };
  });
  const left = going && expected !== null && elapsed < expected ? expected - elapsed : null;
  return {
    state,
    requestedAt: build.requestedAt,
    startedAt: build.startedAt,
    ahead,
    elapsed,
    expected,
    left,
    percent: Math.min(finished ? 100 : 99, Math.round(overall * 100)),
    steps,
  };
}

/** The last Build of a repository, step by step, for the page that waits for its Report; null when it has none or the viewer may not see it. */
export async function buildProgress(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
): Promise<BuildProgress | null> {
  const { row, access } = await resolve(deps, viewer, owner, name);
  if ((row.status !== "ok" || row.isPrivate) && access !== "allowed") return null;
  const build = await lastBuild(deps.db, row.id);
  if (!build) return null;
  const [ahead] =
    build.state === "queued"
      ? await deps.db
          .select({ n: count() })
          .from(builds)
          .where(and(eq(builds.state, "queued"), lt(builds.requestedAt, build.requestedAt)))
      : [{ n: 0 }];
  return progressOf(row, build, ahead?.n ?? 0, await expectedSeconds(deps.db, row.sizeKb));
}
