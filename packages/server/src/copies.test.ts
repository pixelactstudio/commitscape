import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { cleanup } from "./cleanup";
import {
  closedAmong,
  COPIES_EACH,
  copiesChecked,
  copiesToCheck,
  copyKey,
  copyOf,
  copyPack,
  dropIndexes,
  dropPacks,
  keepCopy,
  noteClosed,
  readCopyBody,
  removeCopies,
  removeCopiesOf,
  sweepCopies,
  type NewCopy,
} from "./copies";
import type { Db } from "./db/client";
import * as schema from "./db/schema";
import { atlasKey, screensKey } from "./reports";
import { removeReports, settleRepository } from "./repos";
import { memoryStorage } from "./storage";
import { now } from "./time";

const migrations = fileURLToPath(new URL("../drizzle", import.meta.url));
const { closings, copies, keptPacks, repoNames, repositories, storedIndexes, user } = schema;
const file = { type: "application/octet-stream" };

let db: Db;
let storage: ReturnType<typeof memoryStorage>;
let pack: { si: number; key: string; bytes: number };

async function publish(name: string): Promise<{ si: number; key: string; bytes: number }> {
  const [index] = await db
    .insert(storedIndexes)
    .values({
      repoId: "acme/rocket",
      lineage: "l",
      kept: true,
      state: "live",
      lines: true,
      builtAt: 1,
    })
    .returning();
  const si = index?.id ?? 0;
  const key = `packs/acme/rocket/${si}/${name}-lines.pack`;
  await db.update(storedIndexes).set({ pack: key }).where(eq(storedIndexes.id, si));
  await storage.put(key, "pack", file);
  await storage.put(screensKey(key), "screens", file);
  await storage.put(atlasKey(si, key, "map"), "map", file);
  await storage.put(atlasKey(si, key, "names"), "names", file);
  return { si, key, bytes: 10 };
}

beforeEach(async () => {
  const pg = drizzle(new PGlite(), { schema });
  await migrate(pg, { migrationsFolder: migrations });
  db = pg as unknown as Db;
  storage = memoryStorage();
  await db.insert(user).values([
    { id: "u1", name: "Ann", email: "ann@example.com" },
    { id: "u2", name: "Bob", email: "bob@example.com" },
  ]);
  await db.insert(repositories).values({
    id: "acme/rocket",
    owner: "acme",
    name: "rocket",
    githubId: 1,
    status: "ok",
  });
  pack = await publish("a");
});

const about = (over: Partial<NewCopy> = {}): NewCopy => ({
  userId: "u1",
  kind: "report",
  path: (id) => `/gh/acme/rocket/copy/${id}`,
  title: "acme/rocket",
  people: [],
  repositories: [{ name: "acme/rocket", githubId: 1 }],
  version: "v1",
  since: now() - 10,
  parts: [{ body: { hello: "there" }, pack }],
  ...over,
});

async function made(over: Partial<NewCopy> = {}): Promise<string> {
  const kept = await keepCopy(db, storage, about(over));
  if (!("id" in kept)) throw new Error(kept.refused);
  return kept.id;
}

const held = () => [...storage.objects.keys()].sort();

describe("a Copy that is kept", () => {
  it("is stored with its address, its repositories and its pack, under an id nobody guesses", async () => {
    const id = await made();
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect((await copyOf(db, id))?.row.path).toBe(`/gh/acme/rocket/copy/${id}`);
    expect((await copyOf(db, id))?.repositories).toEqual([{ name: "acme/rocket", githubId: 1 }]);
    expect(await copyPack(db, id, 0)).toEqual({ si: pack.si, pack: pack.key });
    expect((await readCopyBody(storage, id, 0))?.body).toEqual({ hello: "there" });
    expect(await copyPack(db, id, 1)).toBeNull();
    expect(await copyOf(db, "x".repeat(22))).toBeNull();
  });

  it("is refused, with nothing left behind, for a pack that is not live or is a quick one", async () => {
    const before = held();
    const other = { ...pack, key: "packs/acme/rocket/1/old-lines.pack" };
    expect(await keepCopy(db, storage, about({ parts: [{ body: 1, pack: other }] }))).toEqual({
      refused: "moved",
    });
    const quick = "packs/acme/rocket/1/b-quick.pack";
    await db.update(storedIndexes).set({ pack: quick });
    expect(
      await keepCopy(db, storage, about({ parts: [{ body: 1, pack: { ...pack, key: quick } }] })),
    ).toEqual({ refused: "moved" });
    expect(held()).toEqual(before);
    expect(await db.select().from(copies)).toEqual([]);
  });

  it("is refused past what one person may have, and too large", async () => {
    await db.insert(copies).values(
      Array.from({ length: COPIES_EACH }, (_, i) => ({
        id: `c${i}`,
        userId: "u1",
        kind: "org" as const,
        path: "/",
        title: "",
        parts: 0,
        bytes: 0,
        version: "",
        since: 0,
        createdAt: 0,
      })),
    );
    expect(await keepCopy(db, storage, about())).toEqual({ refused: "too_many" });
    expect(await made({ userId: "u2" })).toBeTruthy();
    const noise = Array.from({ length: 1_500_000 }, () => Math.random());
    expect(
      await keepCopy(db, storage, about({ userId: "u2", parts: [{ body: noise, pack: null }] })),
    ).toEqual({ refused: "too_large" });
  });

  it("is refused when its packs would take more room than one person has", async () => {
    const large = { ...pack, bytes: 2 * 1024 ** 3 };
    expect(await keepCopy(db, storage, about({ parts: [{ body: 1, pack: large }] }))).toEqual({
      refused: "no_room",
    });
  });

  it("is refused when its repository closed while it was made", async () => {
    await noteClosed(db, [{ name: "acme/rocket" }]);
    expect(await keepCopy(db, storage, about())).toEqual({ refused: "closed" });
  });
});

describe("a pack a Copy keeps", () => {
  it("stays with its screens and Atlas when a Build replaces it, until the Copy is gone", async () => {
    const id = await made();
    const mine = held();
    await dropPacks(db, storage, [{ si: pack.si, pack: pack.key }]);
    await dropIndexes(db, storage, [{ id: pack.si, pack: pack.key }]);
    expect(held()).toEqual(mine);
    await db.delete(storedIndexes);
    await sweepCopies(db, storage);
    expect(held()).toEqual(mine);
    await removeCopies(db, storage, [id]);
    await sweepCopies(db, storage);
    expect(held()).toEqual([]);
    expect(await db.select().from(keptPacks)).toEqual([]);
  });

  it("stays while another Copy still reads it, and while it is live", async () => {
    const [mine, theirs] = [await made(), await made({ userId: "u2" })];
    await removeCopiesOf(db, storage, "u1");
    await sweepCopies(db, storage);
    expect(await copyOf(db, mine)).toBeNull();
    expect(await copyPack(db, theirs, 0)).not.toBeNull();
    await removeCopies(db, storage, [theirs]);
    await sweepCopies(db, storage);
    expect(await db.select().from(keptPacks)).toEqual([]);
    expect(storage.objects.has(pack.key)).toBe(true);
  });

  it("does not keep other packs of the same Stored Index", async () => {
    await made();
    const newer = "packs/acme/rocket/1/b-lines.pack";
    await storage.put(newer, "pack", file);
    await storage.put(atlasKey(pack.si, newer, "map"), "map", file);
    await dropIndexes(db, storage, [{ id: pack.si, pack: newer }]);
    expect(storage.objects.has(newer)).toBe(false);
    expect(storage.objects.has(atlasKey(pack.si, newer, "map"))).toBe(false);
    expect(storage.objects.has(atlasKey(pack.si, pack.key, "map"))).toBe(true);
  });

  it("outlives its repository's stored Report", async () => {
    const id = await made();
    await removeReports(db, storage, await db.select().from(repositories));
    expect(await db.select().from(repositories)).toEqual([]);
    expect(storage.objects.has(pack.key)).toBe(true);
    expect(await copyPack(db, id, 0)).not.toBeNull();
  });
});

describe("a repository that closes", () => {
  const rocket = [{ name: "acme/rocket", githubId: 1 }];

  it("is closed for what was made before, and not for what is made after it is public again", async () => {
    const before = now() - 100;
    expect(await closedAmong(db, rocket, before)).toEqual(new Set());
    await noteClosed(db, [{ name: "Acme/Rocket" }]);
    expect(await closedAmong(db, rocket, before)).toEqual(new Set(["acme/rocket"]));
    expect(await closedAmong(db, rocket, now() + 1)).toEqual(new Set());
  });

  it("is closed under its earlier names and its id, so renaming or recreating it opens nothing", async () => {
    await db.insert(repoNames).values({ id: "acme/old", repoId: "acme/rocket", at: 1 });
    await noteClosed(db, [{ githubId: 1 }]);
    await db.delete(repositories);
    const since = now() - 100;
    expect(await closedAmong(db, [{ name: "acme/old", githubId: null }], since)).toEqual(
      new Set(["acme/old"]),
    );
    expect(await closedAmong(db, [{ name: "acme/moved", githubId: 1 }], since)).toEqual(
      new Set(["acme/moved"]),
    );
    expect(await closedAmong(db, [{ name: "acme/other", githubId: 2 }], since)).toEqual(new Set());
  });

  it("is closed while its row says private or gone, whoever wrote that", async () => {
    for (const set of [{ isPrivate: true }, { isPrivate: false, status: "not_found" }]) {
      await db.update(repositories).set(set);
      expect(await closedAmong(db, rocket, now())).toEqual(new Set(["acme/rocket"]));
    }
  });

  it("is marked private at the next cleanup when its row only says it is gone", async () => {
    await db.update(repositories).set({ status: "not_found" });
    await cleanup(db, storage);
    expect((await db.select().from(repositories))[0]?.isPrivate).toBe(true);
  });

  it("does not close the repository that has its name now when the closed one had another id", async () => {
    await db.update(repositories).set({ githubId: 9 });
    await noteClosed(db, [{ name: "acme/gone", githubId: 1 }]);
    expect((await db.select().from(closings)).map((c) => c.key).sort()).toEqual([
      "id:1",
      "name:acme/gone",
    ]);
  });

  it("closes what was shared of it when another repository takes its name", async () => {
    await settleRepository(db, storage, { githubId: 2, owner: "acme", name: "rocket" });
    expect(await closedAmong(db, rocket, now() - 100)).toEqual(new Set(["acme/rocket"]));
  });

  it("deletes the Copies about it at the next cleanup, and keeps those about people", async () => {
    const report = await made();
    const profile = await made({ kind: "profile", parts: [{ body: 1, pack: null }] });
    await noteClosed(db, rocket);
    expect(await cleanup(db, storage)).toMatchObject({ copies: 1 });
    expect(await copyOf(db, report)).toBeNull();
    expect(storage.objects.has(copyKey(report, 0))).toBe(false);
    expect(await copyOf(db, profile)).not.toBeNull();
  });
});

describe("checking what is still public", () => {
  it("asks for the names checked longest ago once each", async () => {
    await made();
    await made({ userId: "u2" });
    expect(await copiesToCheck(db, now() + 1, 10)).toEqual([{ name: "acme/rocket", githubId: 1 }]);
    await copiesChecked(db, ["acme/rocket"]);
    expect(await copiesToCheck(db, now() - 10, 10)).toEqual([]);
  });
});
