import "@tanstack/react-start/server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { now, schema, type Db } from "@commitscape/server";
import { SiteError } from "./http";

const { pins } = schema;

export const PIN_LIMIT = 6;

/** The repositories a person pinned to their panel, oldest pin first, as lowercased `owner/name`. */
export async function pinsOf(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ repoId: pins.repoId })
    .from(pins)
    .where(eq(pins.userId, userId))
    .orderBy(asc(pins.pinnedAt), asc(pins.repoId));
  return rows.map((r) => r.repoId);
}

/** Pins a repository to a person's panel or unpins it. Only one of `theirs`, the repositories the GitHub App may read for them, can be pinned, and six at most. */
export async function setPin(
  db: Db,
  userId: string,
  repo: string,
  pinned: boolean,
  theirs: readonly string[],
): Promise<string[]> {
  const id = repo.toLowerCase();
  if (!pinned) {
    await db.delete(pins).where(and(eq(pins.userId, userId), eq(pins.repoId, id)));
    return pinsOf(db, userId);
  }
  if (!theirs.some((r) => r.toLowerCase() === id))
    throw new SiteError(404, "That is not one of your repositories.");
  const [held] = await db.select({ n: count() }).from(pins).where(eq(pins.userId, userId));
  const already = await db
    .select({ repoId: pins.repoId })
    .from(pins)
    .where(and(eq(pins.userId, userId), eq(pins.repoId, id)));
  if (already.length === 0 && (held?.n ?? 0) >= PIN_LIMIT)
    throw new SiteError(409, "Six repositories are pinned already. Unpin one first.");
  await db.insert(pins).values({ userId, repoId: id, pinnedAt: now() }).onConflictDoNothing();
  return pinsOf(db, userId);
}
