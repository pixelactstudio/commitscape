import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { asc, eq } from "drizzle-orm";
import { expect, test } from "vite-plus/test";
import type { Db } from "./db/client";
import * as schema from "./db/schema";
import {
  buildEventId,
  forgetBuildEvent,
  recordBuildEvents,
  reportEvents,
  tagEvents,
} from "./events";

const migrations = fileURLToPath(new URL("../drizzle", import.meta.url));

async function database(): Promise<Db> {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: migrations });
  const d = db as unknown as Db;
  await d.insert(schema.repositories).values({ id: "acme/rocket", owner: "acme", name: "rocket" });
  return d;
}

const ada = { name: "Ada", login: "Ada", first: 10 };
const bob = { name: "Bob", login: null, first: 20 };
const bot = { name: "renovate[bot]", login: "renovate[bot]", first: 30 };
const cy = { name: "Cy", login: "cy", first: 40 };

test("a Report shows a new head with the commits it added and the people whose first commit it holds, and nothing when it is the first", () => {
  expect(
    reportEvents(
      { head: "a1", commits: 100, people: [ada, bob] },
      { head: "b2", commits: 103, people: [ada, bob, bot, cy, { ...bob, name: "BOB" }] },
      500,
    ),
  ).toEqual([
    { kind: "push", ref: "b2", count: 3, at: 500 },
    { kind: "first_commit", ref: "cy", actor: "cy", title: "Cy", at: 40 },
  ]);
  expect(
    reportEvents(
      { head: "a1", commits: null, people: [ada] },
      { head: "a1", commits: 3, people: [ada] },
    ),
  ).toEqual([]);
  expect(reportEvents(null, { head: "a1", commits: 3, people: [ada, cy] })).toEqual([]);
});

test("only version tags the Build before did not read are new, and none on the first read", () => {
  const after = [
    { name: "v1.1.0", at: 30 },
    { name: "v1.0.0", at: 10 },
    { name: "nightly", at: 40 },
    { name: "tools-0.2.0", at: 20 },
  ];
  expect(tagEvents(["v1.0.0"], after)).toEqual([
    { kind: "tag_created", ref: "v1.1.0", title: "v1.1.0", at: 30 },
    { kind: "tag_created", ref: "tools-0.2.0", title: "tools-0.2.0", at: 20 },
  ]);
  expect(tagEvents([], after)).toEqual([]);
});

test("a Build's events are written once, skip what a webhook told of by kind and ref, and give way to a later webhook", async () => {
  const db = await database();
  await db.insert(schema.repoEvents).values([
    {
      id: "d1",
      repoId: "acme/rocket",
      kind: "push",
      url: "https://github.com/acme/rocket/commit/b2",
      count: 3,
      at: 1,
    },
    { id: "d2", repoId: "acme/rocket", kind: "release", title: "v2.0.0", at: 1 },
  ]);
  const events = [
    { kind: "push" as const, ref: "b2", count: 3, at: 5 },
    { kind: "tag_created" as const, ref: "v2.0.0", title: "v2.0.0", at: 5 },
    { kind: "tag_created" as const, ref: "v2.1.0", title: "v2.1.0", at: 6 },
    { kind: "first_commit" as const, ref: "cy", actor: "cy", title: "Cy", at: 4 },
  ];
  expect(await recordBuildEvents(db, "acme/rocket", events)).toBe(2);
  expect(await recordBuildEvents(db, "acme/rocket", events)).toBe(0);
  const kept = () =>
    db
      .select({ id: schema.repoEvents.id, kind: schema.repoEvents.kind })
      .from(schema.repoEvents)
      .where(eq(schema.repoEvents.repoId, "acme/rocket"))
      .orderBy(asc(schema.repoEvents.id));
  expect(await kept()).toEqual([
    { id: buildEventId("acme/rocket", "first_commit", "cy"), kind: "first_commit" },
    { id: buildEventId("acme/rocket", "tag_created", "v2.1.0"), kind: "tag_created" },
    { id: "d1", kind: "push" },
    { id: "d2", kind: "release" },
  ]);
  await forgetBuildEvent(db, "acme/rocket", "tag_created", "v2.1.0");
  expect((await kept()).map((e) => e.id)).not.toContain(
    buildEventId("acme/rocket", "tag_created", "v2.1.0"),
  );
});
