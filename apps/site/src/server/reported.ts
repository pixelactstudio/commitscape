import "@tanstack/react-start/server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { repoId, schema, type Db } from "@commitscape/server";

const { repositories } = schema;

export const REPORTED_MAX = 500;

/** Which of these repositories, named `owner/name`, are public and have a Report on the Site: their ids in lower case, sorted. */
export async function reportedOf(deps: { db: Db }, names: readonly string[]): Promise<string[]> {
  const ids = new Set<string>();
  for (const n of names.slice(0, REPORTED_MAX)) {
    const [owner = "", name = "", more] = n.split("/");
    const id = more === undefined ? repoId(owner, name) : null;
    if (id) ids.add(id);
  }
  if (ids.size === 0) return [];
  const rows = await deps.db
    .select({ id: repositories.id })
    .from(repositories)
    .where(
      and(
        inArray(repositories.id, [...ids]),
        isNotNull(repositories.reportKey),
        eq(repositories.isPrivate, false),
      ),
    );
  return rows.map((r) => r.id).sort();
}
