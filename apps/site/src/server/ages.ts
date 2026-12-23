import "@tanstack/react-start/server-only";
import { eq } from "drizzle-orm";
import { schema, type Db } from "@commitscape/server";

const { repoAges } = schema;

export const AGES_PATH = "/api/ages";

/** The code lines by the year they were written as the Builder last counted them line by line, at the head it counted; null while it has not. */
export async function linesByYear(db: Db, repoId: string): Promise<unknown> {
  const [row] = await db
    .select({ ages: repoAges.ages })
    .from(repoAges)
    .where(eq(repoAges.repoId, repoId));
  return row?.ages ?? null;
}
