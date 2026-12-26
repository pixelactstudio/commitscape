import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { and, asc, count, eq, gt, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import { endsWhole, publicWork, repositoriesIn, type CopyKind, type Work } from "@commitscape/data";
import type { Db } from "./db/client";
import {
  closings,
  copies,
  copyPacks,
  copyRepositories,
  keptPacks,
  proofs,
  repoNames,
  repositories,
  storedIndexes,
  user,
} from "./db/schema";
import { randomId } from "./random";
import { besidePack, isQuickPack } from "./reports";
import type { Storage } from "./storage";
import { now } from "./time";

export const COPIES_EACH = 100;
export const COPY_BYTES = 8 * 1024 ** 2;
export const KEPT_EACH = 1024 ** 3;
export const KEPT_ALL = 50 * 1024 ** 3;
const COPY_REPOSITORIES = 2000;
const SWEPT = 200;
const CHUNK = 500;

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type CopyRow = typeof copies.$inferSelect;

export type CopiedRepository = { name: string; githubId: number | null };

export type NewCopy = {
  id?: string;
  userId: string;
  kind: CopyKind;
  path: (id: string) => string;
  title: string;
  people: string[];
  repositories: CopiedRepository[];
  version: string;
  since: number;
  createdAt?: number;
  parts: { body: unknown; pack: { si: number; key: string; bytes: number } | null }[];
};

export type NotKept = "too_many" | "too_large" | "no_room" | "moved" | "closed";

export const copyKey = (id: string, part: number) => `copies/${id}/${part}.json.gz`;

const nameKey = (name: string) => `name:${name.toLowerCase()}`;
const idKey = (githubId: number) => `id:${githubId}`;

function* chunks<T>(list: T[]): Generator<T[]> {
  for (let i = 0; i < list.length; i += CHUNK) yield list.slice(i, i + CHUNK);
}

/** Notes that repositories can no longer be read by everyone (turned private, deleted, or access to them ended), under their names, their earlier names and their GitHub ids. Every Copy with one of them made until now stops showing it for good, even when the repository is public again later or another one takes its name. */
export async function noteClosed(
  db: Db | Tx,
  gone: { name?: string; githubId?: number | null }[],
): Promise<void> {
  if (gone.length === 0) return;
  const byName = new Map(gone.flatMap((r) => (r.name ? [[r.name.toLowerCase(), r]] : [])));
  const names = new Set(byName.keys());
  const ids = new Set(gone.flatMap((r) => (r.githubId ? [r.githubId] : [])));
  const where = [
    ...[...chunks([...names])].map((some) => inArray(repositories.id, some)),
    ...[...chunks([...ids])].map((some) => inArray(repositories.githubId, some)),
  ];
  for (const w of where) {
    const rows = await db
      .select({ id: repositories.id, githubId: repositories.githubId, earlier: repoNames.id })
      .from(repositories)
      .leftJoin(repoNames, eq(repoNames.repoId, repositories.id))
      .where(w);
    for (const r of rows) {
      const said = byName.get(r.id)?.githubId;
      if (said && r.githubId && said !== r.githubId) continue;
      if (r.githubId) ids.add(r.githubId);
      names.add(r.id);
      if (r.earlier) names.add(r.earlier);
    }
  }
  const at = now();
  for (const keys of chunks([...[...names].map(nameKey), ...[...ids].map(idKey)]))
    await db
      .insert(closings)
      .values(keys.map((key) => ({ key, at })))
      .onConflictDoUpdate({
        target: closings.key,
        set: { at: sql`greatest(${closings.at}, excluded.at)` },
      });
}

/** Notes repositories a listing or a lookup just said not everyone can read, those only that the Site knows as public or that a Copy has, and marks their rows private until GitHub is asked again. */
export async function noteSeenClosed(
  db: Db,
  seen: { name: string; githubId?: number | null }[],
): Promise<void> {
  for (const some of chunks(seen)) {
    const names = some.map((r) => r.name.toLowerCase());
    const ids = some.flatMap((r) => (r.githubId ? [r.githubId] : []));
    const knownPublic = and(
      or(
        inArray(repositories.id, names),
        ids.length > 0 ? inArray(repositories.githubId, ids) : undefined,
      ),
      eq(repositories.isPrivate, false),
      eq(repositories.status, "ok"),
    );
    const [any] = await db
      .select({ id: repositories.id })
      .from(repositories)
      .where(knownPublic)
      .limit(1);
    const rows = any
      ? await db
          .update(repositories)
          .set({ isPrivate: true, factsAt: 0 })
          .where(knownPublic)
          .returning({ id: repositories.id, githubId: repositories.githubId })
      : [];
    const copied = await db
      .selectDistinct({ name: copyRepositories.name, githubId: copyRepositories.githubId })
      .from(copyRepositories)
      .where(
        or(
          inArray(copyRepositories.name, names),
          ids.length > 0 ? inArray(copyRepositories.githubId, ids) : undefined,
        ),
      );
    const known = new Set([...rows.map((r) => r.id), ...copied.map((c) => c.name)]);
    const knownIds = new Set([...rows, ...copied].map((r) => r.githubId));
    await noteClosed(
      db,
      some.filter(
        (r) => known.has(r.name.toLowerCase()) || (!!r.githubId && knownIds.has(r.githubId)),
      ),
    );
  }
}

/** The repositories among these that a Copy whose data was public at `since` may no longer show: closed since then, or known to be private or gone now. */
export async function closedAmong(
  db: Db | Tx,
  repos: CopiedRepository[],
  since: number,
): Promise<Set<string>> {
  if (repos.length === 0) return new Set();
  const names = sql`${sql.param(repos.map((r) => r.name.toLowerCase()))}::text[]`;
  const ids = sql`${sql.param(repos.flatMap((r) => r.githubId ?? []))}::bigint[]`;
  const keys = sql`${sql.param(
    repos.flatMap((r) => [nameKey(r.name), ...(r.githubId ? [idKey(r.githubId)] : [])]),
  )}::text[]`;
  const rows = await unionAll(
    db
      .select({ key: closings.key })
      .from(closings)
      .where(and(sql`${closings.key} = any(${keys})`, gte(closings.at, since))),
    db
      .select({
        key: sql<string>`unnest(array['name:' || ${repositories.id}, 'id:' || ${repositories.githubId}])`,
      })
      .from(repositories)
      .where(
        and(
          or(sql`${repositories.id} = any(${names})`, sql`${repositories.githubId} = any(${ids})`),
          or(
            eq(repositories.isPrivate, true),
            inArray(repositories.status, ["private", "not_found"]),
          ),
        ),
      ),
  );
  const shut = new Set(rows.map((r) => r.key));
  return new Set(
    repos
      .filter((r) => shut.has(nameKey(r.name)) || (r.githubId && shut.has(idKey(r.githubId))))
      .map((r) => r.name.toLowerCase()),
  );
}

/** A Copy's row with the repositories in it, or null when there is none. */
export async function copyOf(
  db: Db,
  id: string,
): Promise<{ row: CopyRow; repositories: CopiedRepository[] } | null> {
  const [row] = await db.select().from(copies).where(eq(copies.id, id));
  if (!row) return null;
  return {
    row,
    repositories: await db
      .select({ name: copyRepositories.name, githubId: copyRepositories.githubId })
      .from(copyRepositories)
      .where(eq(copyRepositories.copyId, id)),
  };
}

/** The pack one part of a Copy keeps, or null when it has none. */
export async function copyPack(
  db: Db,
  id: string,
  part: number,
): Promise<{ si: number; pack: string } | null> {
  const [row] = await db
    .select({ si: keptPacks.si, pack: keptPacks.pack })
    .from(copyPacks)
    .innerJoin(keptPacks, eq(keptPacks.pack, copyPacks.pack))
    .where(and(eq(copyPacks.copyId, id), eq(copyPacks.part, part)));
  return row ?? null;
}

/** One part of a Copy as it was stored, or null when its object is gone. */
export async function readCopyBody(
  storage: Storage,
  id: string,
  part: number,
): Promise<{ body: unknown; bytes: number } | null> {
  const object = await storage.get(copyKey(id, part));
  if (!object) return null;
  const text = await gunzipAsync(object.body);
  return { body: JSON.parse(text.toString("utf8")) as unknown, bytes: text.length };
}

class Refused extends Error {
  readonly why: NotKept;
  constructor(why: NotKept) {
    super(why);
    this.why = why;
  }
}

async function keepPacks(tx: Tx, userId: string, id: string, parts: NewCopy["parts"]) {
  const wanted = parts.flatMap((p, part) => (p.pack ? [{ ...p.pack, part }] : []));
  if (wanted.length === 0) return;
  for (const w of [...wanted].sort((a, b) => a.si - b.si)) {
    const [live] = await tx
      .select({ pack: storedIndexes.pack })
      .from(storedIndexes)
      .where(eq(storedIndexes.id, w.si))
      .for("update");
    if (live?.pack !== w.key || isQuickPack(w.key)) throw new Refused("moved");
  }
  const mine = tx
    .selectDistinct({ pack: copyPacks.pack })
    .from(copyPacks)
    .innerJoin(copies, eq(copies.id, copyPacks.copyId))
    .where(eq(copies.userId, userId));
  const sum = sql<number>`coalesce(sum(${keptPacks.bytes}), 0)::bigint`.mapWith(Number);
  const [own] = await tx
    .select({ bytes: sum })
    .from(keptPacks)
    .where(inArray(keptPacks.pack, mine));
  const [all] = await tx.select({ bytes: sum }).from(keptPacks);
  const already = new Set((await mine).map((r) => r.pack));
  const more = wanted
    .filter((w, i) => !already.has(w.key) && wanted.findIndex((x) => x.key === w.key) === i)
    .reduce((n, w) => n + w.bytes, 0);
  if ((own?.bytes ?? 0) + more > KEPT_EACH || (all?.bytes ?? 0) + more > KEPT_ALL)
    throw new Refused("no_room");
  for (const w of wanted) {
    await tx
      .insert(keptPacks)
      .values({ pack: w.key, si: w.si, bytes: w.bytes })
      .onConflictDoUpdate({ target: keptPacks.pack, set: { bytes: w.bytes } });
    await tx.insert(copyPacks).values({ copyId: id, part: w.part, pack: w.key });
  }
}

/** Stores a Copy: its parts as gzipped JSON in storage, its row, the repositories in it, and the live pack each part reads from, kept from now on. Refused with the reason when the person has as many as they may, it is too large, there is no room for its packs, a pack was replaced meanwhile, or a repository in it closed meanwhile. */
export async function keepCopy(
  db: Db,
  storage: Storage,
  copy: NewCopy,
): Promise<{ id: string } | { refused: NotKept }> {
  const id = copy.id ?? randomId();
  if (copy.repositories.length > COPY_REPOSITORIES) return { refused: "too_large" };
  const bodies: Buffer[] = [];
  let bytes = 0;
  for (const p of copy.parts) {
    const body = await gzipAsync(JSON.stringify(p.body));
    bytes += body.length;
    if (bytes > COPY_BYTES) return { refused: "too_large" };
    bodies.push(body);
  }
  const keys = bodies.map((_, part) => copyKey(id, part));
  try {
    for (const [part, body] of bodies.entries())
      await storage.put(copyKey(id, part), body, { type: "application/gzip" });
    await db.transaction(async (tx) => {
      const [maker] = await tx
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, copy.userId))
        .for("update");
      const [had] = await tx
        .select({ n: count() })
        .from(copies)
        .where(eq(copies.userId, copy.userId));
      if (!maker || (!copy.id && (had?.n ?? 0) >= COPIES_EACH)) throw new Refused("too_many");
      await tx.insert(copies).values({
        id,
        userId: copy.userId,
        kind: copy.kind,
        path: copy.path(id),
        title: copy.title,
        people: copy.people.map((p) => p.toLowerCase()),
        parts: bodies.length,
        bytes,
        version: copy.version,
        since: copy.since,
        createdAt: copy.createdAt ?? now(),
      });
      const named = new Map(copy.repositories.map((r) => [r.name.toLowerCase(), r.githubId]));
      for (const some of chunks([...named]))
        await tx
          .insert(copyRepositories)
          .values(some.map(([name, githubId]) => ({ copyId: id, name, githubId })));
      await keepPacks(tx, copy.userId, id, copy.parts);
      if (endsWhole(copy.kind) && (await closedAmong(tx, copy.repositories, copy.since)).size > 0)
        throw new Refused("closed");
    });
    return { id };
  } catch (e) {
    if (!copy.id) await storage.delete(keys).catch(() => undefined);
    if (e instanceof Refused) return { refused: e.why };
    throw e;
  }
}

async function gzippedWithin(
  body: { asked: Record<string, unknown> },
  room: number,
): Promise<Buffer> {
  const whole = await gzipAsync(JSON.stringify(body));
  if (whole.length <= room) return whole;
  const smallest = Object.entries(body.asked)
    .map(([name, answer]) => ({ name, answer, size: JSON.stringify(answer).length }))
    .sort((a, b) => a.size - b.size);
  let best = await gzipAsync(JSON.stringify({ ...body, asked: {} }));
  let [low, high] = [1, smallest.length - 1];
  while (low <= high) {
    const kept = (low + high) >> 1;
    const asked = Object.fromEntries(smallest.slice(0, kept).map((e) => [e.name, e.answer]));
    const tried = await gzipAsync(JSON.stringify({ ...body, asked }));
    if (tried.length <= room) {
      best = tried;
      low = kept + 1;
    } else high = kept - 1;
  }
  return best;
}

/** Puts a part of a Copy that was stored before all of it was gathered in place of it, unless the Copy was deleted meanwhile; the largest gathered answers that would take the Copy over its size limit are left out. */
export async function completeCopy(
  db: Db,
  storage: Storage,
  id: string,
  part: number,
  body: { asked: Record<string, unknown> },
): Promise<void> {
  const key = copyKey(id, part);
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ bytes: copies.bytes })
      .from(copies)
      .where(eq(copies.id, id))
      .for("update");
    const before = row && (await storage.get(key));
    if (!row || !before) return;
    const others = row.bytes - before.body.length;
    const whole = await gzippedWithin(body, COPY_BYTES - others);
    await storage.put(key, whole, { type: "application/gzip" });
    await tx
      .update(copies)
      .set({ bytes: others + whole.length })
      .where(eq(copies.id, id));
  });
}

/** What a shared Proof of Work is kept as: the Work itself, its address and the repositories in it. */
export const workCopy = (work: Work, userId: string) => ({
  userId,
  kind: "work" as const,
  path: (id: string) => `/u/${work.login}/work/${id}`,
  title: `${work.name ?? work.login}, ${work.from} to ${work.to}`,
  people: [],
  repositories: repositoriesIn(work.items).map((name) => ({ name, githubId: null })),
  parts: [{ body: work, pack: null }],
});

/** Makes Copies, under the same ids, of the Proofs of Work shared before there were Copies: the one named, or the next few. Nothing of a private repository but how much was done in it comes along. */
export async function adoptProofs(db: Db, storage: Storage, id?: string): Promise<number> {
  const old = await db
    .select()
    .from(proofs)
    .where(id === undefined ? undefined : eq(proofs.id, id))
    .limit(SWEPT);
  for (const proof of old) {
    const [had] = await db.select({ id: copies.id }).from(copies).where(eq(copies.id, proof.id));
    if (!had) {
      const kept = await keepCopy(db, storage, {
        ...workCopy(publicWork(JSON.parse(proof.data) as Work, true), proof.userId),
        id: proof.id,
        version: proof.id,
        since: proof.createdAt,
        createdAt: proof.createdAt,
      }).catch(() => null);
      if (!kept || "refused" in kept) continue;
    }
    await db.delete(proofs).where(eq(proofs.id, proof.id));
  }
  return old.length;
}

/** Deletes Copies with what they store; the packs only they kept go with the next sweep. */
export async function removeCopies(db: Db, storage: Storage, ids: string[]): Promise<void> {
  for (const some of chunks(ids)) {
    const gone = await db
      .delete(copies)
      .where(inArray(copies.id, some))
      .returning({ id: copies.id, parts: copies.parts });
    await storage.delete(
      gone.flatMap((c) => Array.from({ length: c.parts }, (_, part) => copyKey(c.id, part))),
    );
  }
}

/** Deletes every Copy a person made. */
export async function removeCopiesOf(db: Db, storage: Storage, userId: string): Promise<void> {
  await db.delete(proofs).where(eq(proofs.userId, userId));
  const own = await db.select({ id: copies.id }).from(copies).where(eq(copies.userId, userId));
  await removeCopies(
    db,
    storage,
    own.map((c) => c.id),
  );
}

/** Deletes packs with their screens and Atlases, except those a Copy keeps. */
export async function dropPacks(
  db: Db,
  storage: Storage,
  packs: { si: number; pack: string }[],
): Promise<void> {
  for (const some of chunks(packs)) {
    const kept = new Set(
      (
        await db
          .select({ pack: keptPacks.pack })
          .from(keptPacks)
          .where(
            inArray(
              keptPacks.pack,
              some.map((p) => p.pack),
            ),
          )
      ).map((k) => k.pack),
    );
    const gone = some.filter((p) => !kept.has(p.pack));
    if (gone.length === 0) continue;
    await storage.delete(gone.map((p) => p.pack));
    for (const p of gone)
      for (const beside of besidePack(p.si, p.pack)) await storage.deletePrefix(beside);
  }
}

/** Deletes what was stored for Stored Indexes that are gone, their packs, screens and Atlases, except what a Copy keeps. */
export async function dropIndexes(
  db: Db,
  storage: Storage,
  indexes: { id: number; pack: string | null }[],
): Promise<void> {
  await dropPacks(
    db,
    storage,
    indexes.flatMap((x) => (x.pack ? [{ si: x.id, pack: x.pack }] : [])),
  );
  for (const some of chunks([...new Set(indexes.map((x) => x.id))])) {
    const kept = await db.select().from(keptPacks).where(inArray(keptPacks.si, some));
    for (const si of some) {
      const prefix = `atlas/${si}/`;
      const mine = kept.filter((k) => k.si === si);
      if (mine.length === 0) {
        await storage.deletePrefix(prefix);
        continue;
      }
      const stay = mine.flatMap((k) => besidePack(k.si, k.pack));
      const all = (await storage.keys?.(prefix)) ?? [];
      await storage.delete(all.filter((k) => !stay.some((s) => k.startsWith(s))));
    }
  }
}

const shut = sql`(
  exists (select 1 from ${closings} where ${closings.at} >= ${copies.since} and (${closings.key} = 'name:' || ${copyRepositories.name} or ${closings.key} = 'id:' || ${copyRepositories.githubId}))
  or exists (select 1 from ${repositories} where (${repositories.id} = ${copyRepositories.name} or ${repositories.githubId} = ${copyRepositories.githubId}) and (${repositories.isPrivate} or ${repositories.status} in ('private', 'not_found')))
)`;

/** Deletes the Copies of a Report or a comparison with a repository that closed, which nobody can open any more, and the packs no Copy keeps now, unless they are live. */
export async function sweepCopies(db: Db, storage: Storage): Promise<number> {
  const ended = await db
    .selectDistinct({ id: copies.id })
    .from(copies)
    .innerJoin(copyRepositories, eq(copyRepositories.copyId, copies.id))
    .where(and(inArray(copies.kind, ["report", "compare"]), shut))
    .limit(SWEPT);
  await removeCopies(
    db,
    storage,
    ended.map((c) => c.id),
  );
  const loose = await db
    .select({ pack: keptPacks.pack })
    .from(keptPacks)
    .leftJoin(copyPacks, eq(copyPacks.pack, keptPacks.pack))
    .where(isNull(copyPacks.pack))
    .limit(SWEPT);
  for (const { pack } of loose) {
    const free = await db.transaction(async (tx) => {
      const [held] = await tx
        .select({ si: keptPacks.si })
        .from(keptPacks)
        .where(eq(keptPacks.pack, pack))
        .for("update");
      const [used] = await tx
        .select({ id: copyPacks.copyId })
        .from(copyPacks)
        .where(eq(copyPacks.pack, pack))
        .limit(1);
      if (!held || used) return null;
      await tx.delete(keptPacks).where(eq(keptPacks.pack, pack));
      const [live] = await tx
        .select({ id: storedIndexes.id })
        .from(storedIndexes)
        .where(eq(storedIndexes.pack, pack))
        .limit(1);
      return live ? null : { si: held.si, pack };
    });
    if (free) await dropPacks(db, storage, [free]);
  }
  return ended.length;
}

/** The repositories in Copies whose visibility was last known before `before`, those asked about longest ago first, so one GitHub gives no clear answer for waits its turn behind the others. */
export async function copiesToCheck(
  db: Db,
  before: number,
  limit: number,
): Promise<CopiedRepository[]> {
  return db
    .select({
      name: copyRepositories.name,
      githubId: sql<number | null>`max(${copyRepositories.githubId})`.mapWith((v) =>
        v === null ? null : Number(v),
      ),
    })
    .from(copyRepositories)
    .where(or(isNull(copyRepositories.checkedAt), lt(copyRepositories.checkedAt, before)))
    .groupBy(copyRepositories.name)
    .orderBy(
      asc(sql`coalesce(min(${copyRepositories.askedAt}), min(${copyRepositories.checkedAt}), 0)`),
      asc(copyRepositories.name),
    )
    .limit(limit);
}

/** Notes that GitHub is being asked about repositories in Copies, whatever it answers. */
export async function copiesAsked(db: Db, names: string[], at: number = now()): Promise<void> {
  for (const some of chunks(names))
    await db
      .update(copyRepositories)
      .set({ askedAt: at })
      .where(inArray(copyRepositories.name, some));
}

/** Notes when repositories in Copies were last seen public. */
export async function copiesChecked(db: Db, names: string[]): Promise<void> {
  for (const some of chunks(names))
    await db
      .update(copyRepositories)
      .set({ checkedAt: now() })
      .where(inArray(copyRepositories.name, some));
}

/** A Copy the same person made of the same thing in the last `within` seconds, so sharing it twice gives one link. */
export async function sameCopy(
  db: Db,
  userId: string,
  kind: CopyKind,
  version: string,
  within: number,
): Promise<CopyRow | null> {
  const [row] = await db
    .select()
    .from(copies)
    .where(
      and(
        eq(copies.userId, userId),
        eq(copies.kind, kind),
        eq(copies.version, version),
        gt(copies.createdAt, now() - within),
      ),
    )
    .limit(1);
  return row ?? null;
}
