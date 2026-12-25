import "@tanstack/react-start/server-only";
import { eq, sql } from "drizzle-orm";
import { OTHER_TAGS, tagFamilyOf } from "@commitscape/data";
import { schema, scoped, type Db } from "@commitscape/server";
import { rowsOf } from "./pulls";

const { indexCommits, storedIndexes } = schema;

export type TagArrival = { tag: string; at: number };

const STABLE = /^v?\d+(\.\d+)*$/;

/** The stable tags of the main family among some tag names: the plain family when there is one, else the one with the most stable tags. */
export function mainTags(names: readonly string[]): Set<string> {
  const families = new Map<string, string[]>();
  for (const name of names) {
    const { key, sep } = tagFamilyOf(name);
    const version = name.slice(key.length + sep.length);
    if (key === OTHER_TAGS || !STABLE.test(version) || /^v?[0.]+$/.test(version)) continue;
    families.set(key, [...(families.get(key) ?? []), name]);
  }
  const most = [...families.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  )[0];
  return new Set(families.get("") ?? most?.[1] ?? []);
}

const parts = (tag: string) => tag.split(".").length;

/** When each release of a Stored Index, a stable tag of its main family, reached the default branch, the first one first; tags on one commit are one release, under the name that says the most of its version; a release cut from another branch has no such moment and is left out. */
export async function releaseArrivals(db: Db, si: number): Promise<TagArrival[]> {
  const [index] = await db
    .select({ snapshot: storedIndexes.snapshot })
    .from(storedIndexes)
    .where(eq(storedIndexes.id, si));
  const shas = index?.snapshot?.release_shas ?? {};
  const main = mainTags(Object.keys(shas));
  const bySha = new Map<string, string>();
  for (const [tag, sha] of Object.entries(shas)) {
    if (!main.has(tag) || !/^[0-9a-f]{40,64}$/i.test(sha)) continue;
    const other = bySha.get(sha);
    if (!other || parts(tag) > parts(other) || (parts(tag) === parts(other) && tag > other))
      bySha.set(sha, tag);
  }
  const named = [...bySha];
  if (named.length === 0) return [];
  const found = rowsOf<{ tag: string; at: number | string }>(
    await scoped(db, [], [si]).execute(sql`
      select t.tag, c.arrival as at
      from unnest(${sql.param(named.map(([, tag]) => tag))}::text[], ${sql.param(named.map(([sha]) => sha))}::text[]) as t(tag, sha)
      join ${indexCommits} c on c.si = ${si} and c.sha = decode(t.sha, 'hex')
      where c.arrival is not null`),
  );
  return found
    .map((r) => ({ tag: r.tag, at: Number(r.at) }))
    .sort((a, b) => a.at - b.at || a.tag.localeCompare(b.tag));
}

/** The first release that reached the default branch no earlier than a commit did, or null when none has. */
export function releasedBy(tags: readonly TagArrival[], arrival: number): TagArrival | null {
  let lo = 0;
  let hi = tags.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((tags[mid]?.at ?? 0) < arrival) lo = mid + 1;
    else hi = mid;
  }
  return tags[lo] ?? null;
}
