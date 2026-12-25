import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { PGlite, PGliteOptions } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeEach, vi } from "vite-plus/test";

let testing = false;
let opened: PGlite[] = [];
let earlier: PGlite[] = [];

const closing = (databases: PGlite[]) =>
  Promise.all(databases.filter((pg) => !pg.closed).map((pg) => pg.close()));

beforeEach(() => {
  testing = true;
});

afterEach(async () => {
  testing = false;
  const done = earlier;
  earlier = opened;
  opened = [];
  await closing(done);
});

afterAll(() => closing([...earlier, ...opened]));

async function migrated(Real: typeof PGlite): Promise<Blob> {
  const folder = fileURLToPath(new URL("../../drizzle", import.meta.url));
  const hash = createHash("sha256").update(
    createRequire(import.meta.url).resolve("@electric-sql/pglite"),
  );
  for (const file of readdirSync(folder)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    hash.update(file).update(readFileSync(join(folder, file)));
  }
  const path = join(tmpdir(), `commitscape-pglite-${hash.digest("hex")}.tar`);
  if (!existsSync(path)) {
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const pg = new Real();
    await migrate(drizzle(pg), { migrationsFolder: folder });
    const dump = await pg.dumpDataDir("none");
    const part = `${path}.${process.pid}`;
    writeFileSync(part, Buffer.from(await dump.arrayBuffer()));
    renameSync(part, path);
    await pg.close();
  }
  return new Blob([readFileSync(path)]);
}

vi.mock("@electric-sql/pglite", async (original) => {
  const real = await original<typeof import("@electric-sql/pglite")>();
  const snapshot = await migrated(real.PGlite);
  class Migrated extends real.PGlite {
    constructor(options?: PGliteOptions) {
      super(options ?? { loadDataDir: snapshot });
      if (testing) opened.push(this);
    }
  }
  return { ...real, PGlite: Migrated };
});
