import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vite-plus/test";
import type { Db } from "./db/client";
import * as schema from "./db/schema";
import { buildNotice, digestsDue, sendDigests, type Notice } from "./notices";

const migrations = fileURLToPath(new URL("../drizzle", import.meta.url));

async function database(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: migrations });
  return db as unknown as Db;
}

const AT = 2_000_000_000;

async function person(
  db: Db,
  id: string,
  email: string,
  settings: Partial<typeof schema.personSettings.$inferInsert>,
) {
  await db.insert(schema.user).values({ id, name: id, email, login: id });
  await db.insert(schema.personSettings).values({ userId: id, updatedAt: AT, ...settings });
}

test("a digest is due for those who chose its cadence, mail can reach, and were not sent one within the period", async () => {
  const db = await database();
  await person(db, "weekly", "w@example.com", { digest: "weekly" });
  await person(db, "sent", "s@example.com", { digest: "weekly", digestSentAt: AT - 86_400 });
  await person(db, "daily", "d@example.com", { digest: "daily" });
  await person(db, "noreply", "1+n@users.noreply.github.com", { digest: "weekly" });
  await person(db, "off", "o@example.com", {});
  expect((await digestsDue(db, "weekly", AT)).map((r) => r.userId)).toEqual(["weekly"]);
  const sent: Notice[] = [];
  expect(await sendDigests(db, { cadence: "weekly" }, AT, async (n) => void sent.push(n))).toBe(1);
  expect(sent[0]?.to.email).toBe("w@example.com");
  expect(sent[0]?.text).toContain("Home");
  expect(await digestsDue(db, "weekly", AT + 3600)).toEqual([]);
  expect((await digestsDue(db, "weekly", AT + 7 * 86_400)).map((r) => r.userId).sort()).toEqual([
    "sent",
    "weekly",
  ]);
});

test("a Build tells whoever started it when it ends, only if they asked", async () => {
  const db = await database();
  await db.insert(schema.repositories).values({ id: "acme/rocket", owner: "acme", name: "rocket" });
  await person(db, "wants", "w@example.com", { buildDone: true });
  await person(db, "not", "n@example.com", {});
  await db.insert(schema.builds).values([
    { id: "b1", repoId: "acme/rocket", state: "done", requestedAt: AT },
    { id: "b2", repoId: "acme/rocket", state: "failed", requestedAt: AT },
    { id: "b3", repoId: "acme/rocket", state: "running", requestedAt: AT },
  ]);
  expect((await buildNotice(db, "b1", "wants"))?.subject).toBe(
    "The Report of acme/rocket is ready",
  );
  expect((await buildNotice(db, "b2", "wants"))?.subject).toBe("The Build of acme/rocket failed");
  expect(await buildNotice(db, "b3", "wants")).toBeNull();
  expect(await buildNotice(db, "b1", "not")).toBeNull();
  expect(await buildNotice(db, "b1", "nobody")).toBeNull();
});
