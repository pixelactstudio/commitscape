import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vite-plus/test";
import { cleanup, RETAIN_FOR } from "./cleanup";
import type { Db } from "./db/client";
import * as schema from "./db/schema";
import { memoryStorage } from "./storage";
import { now } from "./time";

const migrations = fileURLToPath(new URL("../drizzle", import.meta.url));
const { personDays, profiles, user } = schema;

test("a Profile and days nobody looked at for thirty days are forgotten, but not those of somebody with an account", async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: migrations });
  const db = pg as unknown as Db;
  const old = now() - RETAIN_FOR - 60;
  const lately = now() - RETAIN_FOR + 3600;
  await db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com", login: "Ada" });
  const profile = (login: string, scope: string, identityAt: number, fetchedAt: number | null) => ({
    login,
    scope,
    identity: "{}",
    identityAt,
    fetchedAt,
  });
  await db
    .insert(profiles)
    .values([
      profile("ada", "public", old, old),
      profile("ada", "self", old, old),
      profile("bo", "public", old, old),
      profile("bo", "self", old, old),
      profile("cy", "public", lately, lately),
      profile("di", "public", old, null),
      profile("ed", "public", lately, old),
    ]);
  const days = (login: string, fetchedAt: number) => ({
    login,
    scope: "public" as const,
    data: { firstDay: 1, before: null, repositories: [] },
    fetchedAt,
  });
  await db.insert(personDays).values([days("ada", old), days("bo", old), days("cy", lately)]);
  expect(await cleanup(db, memoryStorage())).toMatchObject({ people: 3 });
  const kept = await db.select({ login: profiles.login, scope: profiles.scope }).from(profiles);
  expect(kept.map((r) => `${r.login} ${r.scope}`).sort()).toEqual([
    "ada public",
    "ada self",
    "cy public",
    "ed public",
  ]);
  const left = await db.select({ login: personDays.login }).from(personDays);
  expect(left.map((r) => r.login).sort()).toEqual(["ada", "cy"]);
});
