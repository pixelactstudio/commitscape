import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import pg from "pg";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { hearChanges } from "./changes";
import { createDb, runMigrations } from "./db/client";
import * as schema from "./db/schema";
import { holds, isHearing, Ledger, noteQuery, within } from "./ledger";

const url = process.env.TEST_DATABASE_URL;
const migrations = fileURLToPath(new URL("../drizzle", import.meta.url));
const { closings } = schema;

const until = async (ready: () => boolean) => {
  for (let i = 0; i < 200 && !ready(); i++) await new Promise((done) => setTimeout(done, 25));
  expect(ready()).toBe(true);
};

describe.skipIf(!url)("hearing of changes in Postgres", async () => {
  if (!url) return;
  const admin = new pg.Client(url);
  await admin.connect();
  await admin.query("drop database if exists commitscape_changes with (force)");
  await admin.query("create database commitscape_changes");
  const own = url.replace(/\/[^/?]+(\?|$)/, "/commitscape_changes$1");
  await runMigrations(own, migrations);
  const { db, pool } = createDb(own, 4, noteQuery);
  const changes = hearChanges(own);
  afterAll(async () => {
    await changes.stop();
    await pool.end();
    await admin.end();
  });

  const asked = async (key: string) => {
    const made = new Ledger();
    await within(made, async () => await db.select().from(closings).where(eq(closings.key, key)));
    return made;
  };

  test("whoever made a change reads nothing kept before it", async () => {
    await until(isHearing);
    for (let i = 0; i < 50; i++) {
      const [before, other] = [await asked(`key:${i}`), await asked("key:other")];
      expect([holds(before), holds(other)]).toEqual([true, true]);
      await db.insert(closings).values({ key: `key:${i}`, at: i });
      await changes.caughtUp();
      expect([holds(before), holds(other)]).toEqual([false, true]);
    }
  });

  test("many who made changes at once each wait for their own, asking one thing at a time", async () => {
    const warned: string[] = [];
    const warn = (w: Error) => warned.push(w.message);
    process.on("warning", warn);
    await Promise.all(
      Array.from({ length: 40 }, async (_, i) => {
        const before = await asked(`many:${i}`);
        await db.insert(closings).values({ key: `many:${i}`, at: i });
        await changes.caughtUp();
        expect(holds(before)).toBe(false);
      }),
    );
    await new Promise((done) => setTimeout(done, 5));
    process.off("warning", warn);
    expect(warned).toEqual([]);
  });

  test("a lost connection is opened again, and nothing from before it holds", async () => {
    const before = await asked("key:lost");
    expect(holds(before)).toBe(true);
    await admin.query(
      "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'commitscape_changes' and query like 'LISTEN%' or query = 'select 1' and datname = 'commitscape_changes'",
    );
    await until(() => !holds(before));
    await until(isHearing);
    expect(holds(before)).toBe(false);
    expect(holds(await asked("key:lost"))).toBe(true);
  });

  test("once stopped, nothing holds", async () => {
    const before = await asked("key:stopped");
    await changes.stop();
    expect([isHearing(), holds(before)]).toEqual([false, false]);
  });
});
