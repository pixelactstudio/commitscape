import "@tanstack/react-start/server-only";
import { sql } from "drizzle-orm";
import { now, schema, sha256, type Db } from "@commitscape/server";

export type Limit = { action: string; max: number; seconds: number };

/** Counts one more action for an address and says whether it is within the limit. */
export async function allow(db: Db, limit: Limit, address: string): Promise<boolean> {
  const window = Math.floor(now() / limit.seconds);
  const key = `${limit.action}:${sha256(`${limit.action}:${address}`)}:${window}`;
  const [row] = await db
    .insert(schema.rateLimits)
    .values({ key, count: 1, until: (window + 1) * limit.seconds })
    .onConflictDoUpdate({
      target: schema.rateLimits.key,
      set: { count: sql`${schema.rateLimits.count} + 1` },
    })
    .returning({ count: schema.rateLimits.count });
  return (row?.count ?? 1) <= limit.max;
}

export const RANGE_LIMIT: Limit = { action: "range", max: 240, seconds: 3600 };
export const GATHER_LIMIT: Limit = { action: "gather", max: 30, seconds: 3600 };
export const PDF_LIMIT: Limit = { action: "pdf", max: 30, seconds: 3600 };
export const ORG_LIMIT: Limit = { action: "org", max: 60, seconds: 3600 };
export const PROJECTS_LIMIT: Limit = { action: "projects", max: 300, seconds: 60 };
