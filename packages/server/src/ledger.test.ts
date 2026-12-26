import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { and, desc, eq, getTableName, inArray, is, or, sql } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import type { Db } from "./db/client";
import * as schema from "./db/schema";
import {
  about,
  aside,
  eachTime,
  heardChange,
  hearing,
  holds,
  holdsUntil,
  Ledger,
  moment,
  notAgain,
  noteQuery,
  NOTED,
  planOf,
  restsOn,
  scoped,
  sealed,
  stillAs,
  takesIn,
  watchRows,
  within,
} from "./ledger";
import { ROWS_CHANGED } from "./changes";

const { apiTokens, builds, indexCommits, pullRequests, pullReviews, repositories, user } = schema;
const migrations = fileURLToPath(new URL("../drizzle", import.meta.url));

const client = new PGlite();
const db = drizzle(client, {
  schema,
  logger: { logQuery: noteQuery },
}) as unknown as Db;
await migrate(db as never, { migrationsFolder: migrations });
const announced: string[] = [];
await client.listen(ROWS_CHANGED, (payload) => {
  announced.push(payload);
  heardChange(payload);
});

const heard = () => new Promise<void>((done) => setTimeout(done, 5));

beforeEach(() => hearing(true));

afterEach(async () => {
  await heard();
  hearing(false);
  announced.length = 0;
  vi.useRealTimers();
});

const notesOf = async (ask: () => PromiseLike<unknown>) => {
  const own = new Ledger();
  await within(own, async () => await ask());
  return [...own.reads.keys()].sort();
};

type Asking = { toSQL: () => { sql: string; params: unknown[] } };

const reads = (query: Asking) => {
  const { sql: text, params } = query.toSQL();
  return planOf(text).reads.map((r) => [r.table, r.params?.map((i) => params[i]) ?? null]);
};

test("whoever watches a table is told the key of each of its rows heard to change", () => {
  const seen: string[] = [];
  const stop = watchRows("repo_git", (id) => seen.push(id));
  heardChange("repo_git\nacme/rocket");
  heardChange("repo_git");
  heardChange("repositories\nacme/rocket");
  stop();
  heardChange("repo_git\nacme/old");
  expect(seen).toEqual(["acme/rocket"]);
});

describe("what a query rests on, from its words", () => {
  test("one that names its rows rests on those alone", () => {
    expect(reads(db.select().from(repositories).where(eq(repositories.id, "a/b")))).toEqual([
      ["repositories", ["a/b"]],
    ]);
    expect(
      reads(
        db
          .select()
          .from(pullRequests)
          .where(and(eq(pullRequests.repoId, "a/b"), eq(pullRequests.state, "OPEN")))
          .orderBy(desc(pullRequests.updatedAt))
          .limit(5),
      ),
    ).toEqual([["pull_requests", ["a/b"]]]);
    expect(
      reads(
        db
          .select()
          .from(repositories)
          .where(inArray(repositories.id, ["a/b", "c/d"])),
      ),
    ).toEqual([["repositories", ["a/b", "c/d"]]]);
  });

  test("a joined table is told apart by the row it is joined to", () => {
    const joined = db
      .select({ title: pullRequests.title })
      .from(pullReviews)
      .innerJoin(
        pullRequests,
        and(
          eq(pullRequests.repoId, pullReviews.repoId),
          eq(pullRequests.number, pullReviews.number),
        ),
      )
      .where(eq(pullReviews.repoId, "a/b"));
    expect(new Map(reads(joined) as [string, unknown][])).toEqual(
      new Map([
        ["pull_requests", ["a/b"]],
        ["pull_reviews", ["a/b"]],
      ]),
    );
  });

  test("one that could read other rows too rests on the whole table", () => {
    const whole = (query: Asking) => reads(query).every(([, keys]) => !keys);
    const either = or(eq(repositories.id, "a/b"), eq(repositories.isPrivate, true));
    expect(whole(db.select().from(repositories).where(either))).toBe(true);
    expect(whole(db.select().from(repositories))).toBe(true);
    expect(whole(db.select().from(repositories).where(eq(repositories.owner, "a")))).toBe(true);
    expect(whole(db.select().from(apiTokens).where(eq(apiTokens.hash, "h")))).toBe(true);
    expect(
      whole(
        db
          .select()
          .from(repositories)
          .where(
            sql`${repositories.id} in (select repo_id from builds where ${eq(repositories.id, "x")})`,
          ),
      ),
    ).toBe(true);
    expect(
      planOf('select r."id" from "repositories" r, "repositories" where "repositories"."id" = $1')
        .reads,
    ).toEqual([{ table: "repositories", params: null }]);
  });

  test("a Stored Index's rows change with the Stored Index", async () => {
    expect(
      await notesOf(() => db.select().from(indexCommits).where(eq(indexCommits.si, 7))),
    ).toEqual(["stored_indexes\n7"]);
  });

  test("only a change to a table that is noted counts as one", () => {
    const writes = (text: string) => planOf(text).writes;
    expect(writes('insert into "builds" ("id") values ($1)')).toBe(true);
    expect(writes('update "repositories" set "viewed_at" = $1')).toBe(true);
    expect(writes('delete from "session" where "session"."id" = $1')).toBe(true);
    expect(writes('insert into "rate_limits" ("key") values ($1)')).toBe(false);
    expect(writes('insert into "github_cache" ("key") values ($1)')).toBe(false);
    expect(writes('select * from "repositories" for update')).toBe(false);
  });
});

describe("whether what an answer rests on is as it was", () => {
  const made = async (ask: () => PromiseLike<unknown>) => {
    const own = new Ledger();
    await within(own, async () => await ask());
    return own;
  };
  const addRepository = (id: string) =>
    db.insert(repositories).values({ id, owner: id.split("/")[0] ?? "", name: "b" });

  test("a change to its rows is one it does not outlive, a change to others is", async () => {
    await addRepository("a/one");
    await addRepository("a/two");
    await heard();
    const own = await made(() =>
      db.select().from(repositories).where(eq(repositories.id, "a/one")),
    );
    const all = await made(() => db.select().from(repositories));
    expect([holds(own), holds(all)]).toEqual([true, true]);
    await db.update(repositories).set({ stars: 1 }).where(eq(repositories.id, "a/two"));
    await heard();
    expect([holds(own), holds(all)]).toEqual([true, false]);
    await db.update(repositories).set({ stars: 1 }).where(eq(repositories.id, "a/one"));
    await heard();
    expect(holds(own)).toBe(false);
  });

  test("a row that was not there and is now is a change too, and so is one gone", async () => {
    const none = await made(() =>
      db.select().from(repositories).where(eq(repositories.id, "a/three")),
    );
    expect(holds(none)).toBe(true);
    await addRepository("a/three");
    await heard();
    expect(holds(none)).toBe(false);
    const one = await made(() =>
      db.select().from(repositories).where(eq(repositories.id, "a/three")),
    );
    await db.delete(repositories).where(eq(repositories.id, "a/three"));
    await heard();
    expect(holds(one)).toBe(false);
  });

  test("a change heard while it is made counts, though the rows were read before it", async () => {
    await addRepository("a/four");
    await heard();
    const own = await made(async () => {
      await db.select().from(repositories).where(eq(repositories.id, "a/four"));
      await db.update(repositories).set({ stars: 4 }).where(eq(repositories.id, "a/four"));
      await heard();
    });
    expect(own.wrote).toBe(true);
    expect(holds(own)).toBe(false);
  });

  test("a note of a view and one of a token used change nothing for anybody", async () => {
    await addRepository("a/five");
    await db.insert(user).values({ id: "u", name: "U", email: "u@example.com" });
    await db.insert(apiTokens).values({
      id: "t",
      userId: "u",
      name: "t",
      prefix: "p",
      hash: "h",
      createdAt: 1,
    });
    await heard();
    const own = await made(async () => {
      await db.select().from(repositories).where(eq(repositories.id, "a/five"));
      await db.select().from(apiTokens).where(eq(apiTokens.userId, "u"));
    });
    await db.update(repositories).set({ viewedAt: 5, checkedAt: 6 });
    await db.update(apiTokens).set({ usedAt: 7 });
    await heard();
    expect(holds(own)).toBe(true);
    await db.update(apiTokens).set({ usedAt: 8, name: "renamed" });
    await heard();
    expect(holds(own)).toBe(false);
  });

  test("a change to many rows at once counts for every row", async () => {
    await db.insert(builds).values(
      Array.from({ length: 40 }, (_, i) => ({
        id: `b${i}`,
        repoId: "a/one",
        state: "done",
        requestedAt: i,
      })),
    );
    await db
      .insert(repositories)
      .values(
        Array.from({ length: 40 }, (_, i) => ({ id: `many/${i}`, owner: "many", name: `${i}` })),
      );
    await heard();
    expect(announced).toEqual(["builds\na/one", "repositories"]);
    const own = await made(() =>
      db.select().from(repositories).where(eq(repositories.id, "a/one")),
    );
    await db.update(repositories).set({ stars: 9 }).where(eq(repositories.owner, "many"));
    await heard();
    expect(holds(own)).toBe(false);
  });

  test("raw SQL about some repositories rests on those alone, and on whole tables otherwise", async () => {
    const count = sql`select count(*) from pull_requests p join repositories r on r.id = p.repo_id join index_commits c on c.si = r.index_id`;
    expect(await notesOf(() => db.execute(count))).toEqual([
      "pull_requests",
      "repositories",
      "stored_indexes",
    ]);
    expect(await notesOf(() => scoped(db, ["a/b"], [3, null]).execute(count))).toEqual([
      "pull_requests\na/b",
      "repositories\na/b",
      "stored_indexes\n3",
    ]);
    expect(
      await notesOf(() =>
        about(["a/b"], [], () => db.select().from(user).where(eq(user.login, "x"))),
      ),
    ).toEqual(["user"]);
  });

  test("nothing holds while changes are not heard, nor what was made before they were heard again", async () => {
    const own = await made(() =>
      db.select().from(repositories).where(eq(repositories.id, "a/one")),
    );
    const since = moment();
    expect([holds(own), stillAs("repositories", "a/one", since)]).toEqual([true, true]);
    hearing(false);
    expect([holds(own), stillAs("repositories", "a/one", since)]).toEqual([false, false]);
    hearing(true);
    expect([holds(own), stillAs("repositories", "a/one", since)]).toEqual([false, false]);
  });

  test("it holds no longer than the first thing it was told runs out", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 });
    const own = await made(async () => {
      holdsUntil(1_009_000);
      holdsUntil(1_005_000);
      holdsUntil(1_030_000);
    });
    expect(holds(own)).toBe(true);
    vi.setSystemTime(1_005_000);
    expect(holds(own)).toBe(false);
  });

  test("what one answer rests on counts for the answer made with it, unless it is aside", async () => {
    const effects: string[] = [];
    const request = new Request("http://site.test/");
    const outer = await made(async () => {
      restsOn("user", "u");
      await aside(async () => {
        restsOn("session", null);
        notAgain();
      });
      const inner = new Ledger();
      await within(inner, async () => {
        restsOn("repositories", "a/b");
        eachTime(request, (r) => effects.push(r.url));
        holdsUntil(Date.now() + 60_000);
      });
      takesIn(inner);
    });
    expect([...outer.reads.keys()]).toEqual(["user\nu", "repositories\na/b"]);
    expect([outer.spoiled, outer.effects.length, effects]).toEqual([false, 1, [request.url]]);
    expect(outer.until).toBeLessThan(Number.POSITIVE_INFINITY);
    const kept = sealed(outer);
    within(outer, () => notAgain());
    expect([holds(outer), holds(kept)]).toEqual([false, true]);
    kept.open = 1;
    expect(holds(sealed(kept))).toBe(false);
  });
});

describe("every table", () => {
  const tables = Object.values(schema)
    .filter((t) => is(t, PgTable))
    .map((t) => getTableName(t as PgTable));

  test("is noted by a key, with its Stored Index, or says itself how long its rows hold", () => {
    const noted = [...Object.keys(NOTED.by), ...NOTED.withIndex, ...NOTED.ownClock];
    expect(new Set(noted).size).toBe(noted.length);
    expect([...noted].sort()).toEqual([...tables].sort());
  });

  test("announces its changes by the key they are noted by", async () => {
    const { rows } = await client.query<{ on: string; name: string; does: string }>(
      `select c.relname as on, t.tgname as name, pg_get_triggerdef(t.oid) as does
       from pg_trigger t join pg_class c on c.oid = t.tgrelid where t.tgname like 'note_%'`,
    );
    for (const [table, key] of Object.entries(NOTED.by)) {
      const own = rows.filter((r) => r.on === table);
      expect([table, own.map((r) => r.name).sort()]).toEqual([
        table,
        ["note_deletes", "note_inserts", "note_updates"],
      ]);
      for (const { does } of own) expect(does).toMatch(new RegExp(`note_changes\\('${key}'`));
    }
    expect(new Set(rows.map((r) => r.on)).size).toBe(Object.keys(NOTED.by).length);
  });
});
