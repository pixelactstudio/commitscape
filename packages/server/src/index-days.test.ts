import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { asc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vite-plus/test";
import type { Db } from "./db/client";
import * as schema from "./db/schema";
import { fillIndexDays } from "./index-days";

const { indexCommits, indexDays } = schema;
const migrations = fileURLToPath(new URL("../drizzle", import.meta.url));

type Commit = { n: number; at: number; offset: number; signature: number; flags: number };

const db = drizzle(new PGlite(), { schema }) as unknown as Db;
await migrate(db as never, { migrationsFolder: migrations });

const sha = (n: number) => Buffer.from(n.toString(16).padStart(40, "0"), "hex");

function randomly(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s / 2_147_483_648;
  };
}

function history(seed: number, from: number, count: number, days: number, marks: boolean) {
  const next = randomly(seed);
  return Array.from({ length: count }, (_, i): Commit => {
    const merge = next() < 0.2 ? 1 : 0;
    const mainline = marks && next() < 0.7 ? 8 : 0;
    return {
      n: from + i,
      at: Math.floor(next() * days * 86_400) - 5 * 86_400,
      offset: [0, 330, -480, 840, -720, 20_000][Math.floor(next() * 6)] ?? 0,
      signature: Math.floor(next() * 7),
      flags: merge | mainline | 16,
    };
  });
}

function slowly(commits: Commit[]) {
  const marked = commits.some((c) => c.flags & 8);
  const days = new Map<number, Map<number, { n: number; last: number }>>();
  for (const c of commits) {
    if (c.flags & 1 || (marked && !(c.flags & 8))) continue;
    const at = Math.floor((c.at + c.offset * 60) / 86_400);
    const day = days.get(at) ?? new Map<number, { n: number; last: number }>();
    days.set(at, day);
    const one = day.get(c.signature) ?? { n: 0, last: -Infinity };
    day.set(c.signature, { n: one.n + 1, last: Math.max(one.last, c.at) });
  }
  return [...days]
    .sort(([a], [b]) => a - b)
    .map(([day, by]) => {
      const each = [...by].sort(([a], [b]) => a - b);
      return {
        day,
        commits: each.reduce((n, [, one]) => n + one.n, 0),
        signatures: each.map(([signature]) => signature),
        counts: each.map(([, one]) => one.n),
        lasts: each.map(([, one]) => one.last),
      };
    });
}

const insert = (si: number, commits: Commit[], on = db) =>
  commits.length === 0
    ? undefined
    : on.insert(indexCommits).values(
        commits.map((c) => ({
          si,
          sha: sha(c.n),
          at: c.at,
          offset: c.offset,
          authorDelta: 0,
          signature: c.signature,
          kind: 10,
          flags: c.flags,
          subject: "",
          files: [],
          changes: [],
        })),
      );

const kept = (si: number) =>
  db
    .select({
      day: indexDays.day,
      commits: indexDays.commits,
      signatures: indexDays.signatures,
      counts: indexDays.counts,
      lasts: indexDays.lasts,
    })
    .from(indexDays)
    .where(eq(indexDays.si, si))
    .orderBy(asc(indexDays.day));

test.each([
  ["no commits", [] as Commit[]],
  ["only merges", history(1, 1, 5, 9, true).map((c) => ({ ...c, flags: 9 }))],
  ["a default branch and others", history(2, 1, 400, 40, true)],
  ["no word on which is the default branch", history(3, 1, 400, 40, false)],
])("the days of %s are what counting one commit after another gives", async (_, commits) => {
  await db.delete(indexCommits);
  await insert(1, commits);
  await insert(2, history(9, 10_000, 20, 40, true));
  await fillIndexDays(db, 1);
  expect(await kept(1)).toEqual(slowly(commits));
  expect(await kept(2)).toEqual([]);
});

test.each([
  ["a few commits, and older ones a merge brings to the default branch", true, 6, 12],
  ["nothing new", true, 0, 0],
  ["the first word on which is the default branch", false, 4, 9],
])("after an append of %s only what moved is counted, and right", async (_, marks, more, moved) => {
  await db.delete(indexCommits);
  const before = history(4, 1, 300, 60, marks);
  await insert(3, before);
  await fillIndexDays(db, 3);
  const appended = history(5, 1000, more, 60, true);
  const onto = before.filter((c) => !(c.flags & 8)).slice(0, moved);
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`create temp table s_commits (sha bytea, at bigint, "offset" smallint) on commit drop`,
    );
    await tx.execute(sql`create temp table s_mainline (sha bytea) on commit drop`);
    await insert(3, appended, tx as unknown as Db);
    for (const c of appended)
      await tx.execute(sql`insert into s_commits values (${sha(c.n)}, ${c.at}, ${c.offset})`);
    for (const c of onto) {
      await tx.execute(sql`insert into s_mainline values (${sha(c.n)})`);
      await tx.execute(
        sql`update index_commits set flags = ${c.flags | 8} where si = 3 and sha = ${sha(c.n)}`,
      );
    }
    await fillIndexDays(tx as unknown as Db, 3, false);
  });
  const now = [
    ...before.map((c) => (onto.includes(c) ? { ...c, flags: c.flags | 8 } : c)),
    ...appended,
  ];
  expect(await kept(3)).toEqual(slowly(now));
});
