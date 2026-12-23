import { and, eq, exists, inArray, isNull, ne, notExists, or, isNotNull, sql } from "drizzle-orm";
import {
  BUILD_FORMAT,
  PRIORITY,
  queueBuild,
  schema,
  type Db,
  type Queue,
} from "@commitscape/server";

const { builds, repoAges, repositories, storedIndexes } = schema;

/** Queues a Build at the lowest priority for every repository whose live Stored Index has no pack, which the engine service needs to answer for it, or was made by a Build of an earlier release (its build format is not BUILD_FORMAT); not for one already queued or building. */
export async function queueRebuilds(
  db: Db,
  queue: Queue,
): Promise<{ queued: number; repos: string[] }> {
  const waiting = db
    .select({ id: builds.id })
    .from(builds)
    .where(and(eq(builds.repoId, repositories.id), inArray(builds.state, ["queued", "running"])));
  const olderAges = db
    .select({ id: repoAges.repoId })
    .from(repoAges)
    .where(
      and(eq(repoAges.repoId, repositories.id), sql`not jsonb_exists(${repoAges.ages}, 'months')`),
    );
  const rows = await db
    .select({ id: repositories.id })
    .from(repositories)
    .innerJoin(
      storedIndexes,
      and(eq(storedIndexes.id, repositories.indexId), eq(storedIndexes.state, "live")),
    )
    .where(
      and(
        or(
          isNull(storedIndexes.pack),
          isNull(storedIndexes.buildFormat),
          ne(storedIndexes.buildFormat, BUILD_FORMAT),
          exists(olderAges),
        ),
        or(eq(repositories.status, "ok"), isNotNull(repositories.installationId)),
        notExists(waiting),
      ),
    )
    .orderBy(repositories.id);
  for (const r of rows) await queueBuild(db, queue, r.id, PRIORITY.rebuild);
  return { queued: rows.length, repos: rows.map((r) => r.id) };
}
