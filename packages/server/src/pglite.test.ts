import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vite-plus/test";

const folder = fileURLToPath(new URL("../drizzle", import.meta.url));
const applied = async (pg: PGlite) =>
  (await pg.query<{ n: number }>("select count(*)::int as n from drizzle.__drizzle_migrations"))
    .rows[0]?.n;

test("a new test database already has every migration, its own rows, and migrates to no effect", async () => {
  const all = readdirSync(folder).filter((f) => f.endsWith(".sql")).length;
  const first = new PGlite();
  const second = new PGlite();
  expect(await applied(first)).toBe(all);
  await migrate(drizzle(first), { migrationsFolder: folder });
  expect(await applied(first)).toBe(all);
  await first.query("create table only_here (n int)");
  await expect(second.query("select * from only_here")).rejects.toThrow("only_here");
});

let kept: PGlite;

test("a database a test opens is left open for the test after it", () => {
  kept = new PGlite();
});

test("as here", async () => {
  expect((await kept.query("select 1")).rows).toHaveLength(1);
});

test("and is closed once that one is done, so memory does not grow with every test", () => {
  expect(kept.closed).toBe(true);
});
