import "@tanstack/react-start/server-only";
import { count, eq } from "drizzle-orm";
import type { PullsReading } from "@commitscape/data";
import {
  notAgain,
  noteSeenClosed,
  now,
  PULLS_VERSION,
  schema,
  type Db,
} from "@commitscape/server";
import { graphql } from "./graphql";
import type { Deps, Row, Viewer } from "./repos";

const { pullRequests } = schema;

export const TOTAL_FOR = 600;
export const TOTAL_WAIT_MS = 1500;
export const ASK_EVERY = 600;
const ASKED_KEPT = 10_000;
const asked = new Map<string, number>();

const QUERY = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { isPrivate pullRequests { totalCount } }
}`;

type Total = { repository: { isPrivate?: boolean; pullRequests: { totalCount: number } } | null };

export type PullsState = { read: boolean; reading: PullsReading | null };

/** How many pull requests of a repository are kept in Postgres. */
export async function pullsHave(db: Db, repoId: string): Promise<number> {
  const [found] = await db
    .select({ n: count() })
    .from(pullRequests)
    .where(eq(pullRequests.repoId, repoId));
  return found?.n ?? 0;
}

/** Whether every pull request of a repository was read and nothing is left to go on from. */
export const readWhole = (row: Pick<Row, "pullsReadAt" | "pullsCursor" | "pullsVersion">) =>
  row.pullsReadAt !== null && row.pullsCursor === null && row.pullsVersion >= PULLS_VERSION;

async function totalOf(deps: Deps, viewer: Viewer, row: Row): Promise<number | null> {
  const session = await viewer.session().catch(() => null);
  const mine = session ? await viewer.token().catch(() => null) : null;
  const token = mine ?? (row.isPrivate ? null : (deps.github.token ?? null));
  if (!token) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answer = await Promise.race([
    graphql<Total>(
      {
        api: deps.github.api,
        token,
        fetcher: deps.github.fetcher,
        cache: {
          db: deps.db,
          scope: row.isPrivate && session ? `user:${session.userId}` : "public",
        },
      },
      QUERY,
      { owner: row.owner, name: row.name },
      TOTAL_FOR,
    ),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), TOTAL_WAIT_MS);
    }),
  ])
    .catch(() => null)
    .finally(() => clearTimeout(timer));
  if (answer?.repository?.isPrivate === true && !row.isPrivate) {
    await noteSeenClosed(deps.db, [{ name: row.id, githubId: row.githubId }]).catch(
      () => undefined,
    );
    return null;
  }
  if (!answer) notAgain();
  const total = answer?.repository?.pullRequests.totalCount;
  return typeof total === "number" ? total : null;
}

async function askToRead(deps: Deps, viewer: Viewer, row: Row): Promise<boolean> {
  if ((asked.get(row.id) ?? 0) > now() - ASK_EVERY) return true;
  if (!(await viewer.session().catch(() => null))) return false;
  const queue = await deps.queue().catch(() => null);
  if (!queue?.pulls) return false;
  const sent = await queue.pulls({ repoId: row.id }).then(
    () => true,
    () => false,
  );
  if (sent) {
    asked.set(row.id, now());
    if (asked.size > ASKED_KEPT) asked.delete(asked.keys().next().value as string);
  }
  return sent;
}

/** Whether a repository's pull requests show: some are kept or all were read. While they are not all read, how many are kept, how many GitHub says there are, and whether reading goes on; a signed-in visitor asks the Builder to read them at most every ten minutes. */
export async function pullsStateOf(
  deps: Deps,
  viewer: Viewer,
  row: Row,
  have?: number,
): Promise<PullsState> {
  const kept = have ?? (await pullsHave(deps.db, row.id));
  const read = kept > 0 || row.pullsReadAt !== null;
  if (readWhole(row)) return { read, reading: null };
  const [of, asking] = await Promise.all([
    totalOf(deps, viewer, row),
    askToRead(deps, viewer, row),
  ]);
  return {
    read,
    reading: {
      have: kept,
      of: of === null ? null : Math.max(of, kept),
      going: asking || row.pullsCursor !== null,
    },
  };
}
