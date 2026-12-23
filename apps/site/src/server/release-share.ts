import "@tanstack/react-start/server-only";
import { and, eq, sql } from "drizzle-orm";
import { isLogin, OTHER_TAGS, tagFamilyOf, type ReleaseShare } from "@commitscape/data";
import { schema, type Db } from "@commitscape/server";
import { SiteError } from "./http";
import { isHidden } from "./people";
import { rowsOf } from "./pulls";
import { readable, type Deps, type Viewer } from "./repos";

const { indexCommits, indexPeople, repoPeople, storedIndexes } = schema;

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

/** When each release of a Stored Index, a stable tag of its main family, reached the default branch, the first one first; a release cut from another branch has no such moment and is left out. */
export async function releaseArrivals(db: Db, si: number): Promise<TagArrival[]> {
  const [index] = await db
    .select({ snapshot: storedIndexes.snapshot })
    .from(storedIndexes)
    .where(eq(storedIndexes.id, si));
  const shas = index?.snapshot?.release_shas ?? {};
  const main = mainTags(Object.keys(shas));
  const named = Object.entries(shas).filter(
    ([tag, sha]) => main.has(tag) && /^[0-9a-f]{40,64}$/i.test(sha),
  );
  if (named.length === 0) return [];
  const found = rowsOf<{ tag: string; at: number | string }>(
    await db.execute(sql`
      select t.tag, c.arrival as at
      from unnest(${sql.param(named.map(([tag]) => tag))}::text[], ${sql.param(named.map(([, sha]) => sha))}::text[]) as t(tag, sha)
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

/** How many of a person's commits on the default branch each release was the first to hold, the newest release first, and how many wait for the next one; the viewer's own when no login is given. */
export async function releaseShare(
  deps: Deps,
  viewer: Viewer & { login: () => Promise<string | null> },
  owner: string,
  name: string,
  asked?: string,
): Promise<ReleaseShare | null> {
  const row = await readable(deps, viewer, owner, name);
  const me = await viewer.login().catch(() => null);
  const login = (asked ?? me)?.toLowerCase();
  if (!login) return null;
  if (!isLogin(login)) throw new SiteError(400, "That is not a GitHub username.");
  if (login !== me?.toLowerCase() && (await isHidden(deps, login))) return null;
  if (row.indexId === null) return { login, releases: [], waiting: 0 };
  const [tags, commits] = await Promise.all([
    releaseArrivals(deps.db, row.indexId),
    deps.db
      .select({ at: indexCommits.arrival, n: sql<number>`count(*)::int` })
      .from(repoPeople)
      .innerJoin(
        indexPeople,
        and(eq(indexPeople.si, row.indexId), eq(indexPeople.person, repoPeople.personId)),
      )
      .innerJoin(
        indexCommits,
        and(eq(indexCommits.si, row.indexId), eq(indexCommits.signature, indexPeople.signature)),
      )
      .where(
        and(
          eq(repoPeople.repoId, row.id),
          eq(repoPeople.reportKey, row.reportKey),
          sql`lower(${repoPeople.login}) = ${login}`,
          sql`(${indexCommits.flags} & 1) = 0`,
          sql`${indexCommits.arrival} is not null`,
        ),
      )
      .groupBy(indexCommits.arrival),
  ]);
  const held = new Map<string, number>();
  let waiting = 0;
  for (const c of commits) {
    const tag = releasedBy(tags, Number(c.at));
    if (tag) held.set(tag.tag, (held.get(tag.tag) ?? 0) + c.n);
    else waiting += c.n;
  }
  return {
    login,
    releases: [...tags]
      .reverse()
      .flatMap((t) => (held.has(t.tag) ? [{ tag: t.tag, commits: held.get(t.tag) ?? 0 }] : [])),
    waiting,
  };
}
