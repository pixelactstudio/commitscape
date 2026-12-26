import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { and, asc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { createDb, runMigrations, type Db } from "./db/client";
import * as schema from "./db/schema";
import {
  indexCommitLines,
  indexCommits,
  indexFilePaths,
  indexFiles,
  indexFolders,
  indexPeople,
  repositories,
  storedIndexes,
} from "./db/schema";
import {
  appendable,
  deleteIndexes,
  EXPORT_FORMAT,
  linesOf,
  listenForLoads,
  liveIndex,
  loadExport,
  looseIndexes,
  makeLive,
  type ExportManifest,
} from "./stored-index";

const url = process.env.TEST_DATABASE_URL;
const migrations = fileURLToPath(new URL("../drizzle", import.meta.url));

const hex = (n: number) => n.toString(16).padStart(40, "0");
const sha = (n: number) => `\\\\x${hex(n)}`;

type Commit = {
  n: number;
  at: number;
  signature: number;
  files: number[];
  added: (number | null)[] | null;
  flags?: number;
  arrival?: number | null;
};

type Extra = {
  people?: (string | number)[][];
  mainline?: { n: number; flags: number; arrival: number | null }[];
  lines?: { n: number; added: (number | null)[] }[];
  releases?: Record<string, string>;
  tree?: {
    folders: (string | number)[][];
    files: (string | number)[][];
    paths: (string | number)[][];
  };
};

function writeExport(
  manifest: Partial<ExportManifest>,
  commits: Commit[],
  extra: Extra = {},
): string {
  const dir = mkdtempSync(join(tmpdir(), "export-"));
  const full: ExportManifest = {
    format: EXPORT_FORMAT,
    lineage: "7",
    kept: true,
    full: true,
    lines: true,
    lines_counted: commits.length,
    lines_mainline: true,
    lines_left: 0,
    head: "a".repeat(40),
    frontier: ["a".repeat(40)],
    commits: commits.length,
    total: commits.length,
    anchor: 3 * 86_400,
    max_changeset_size: 50,
    coupling_support: 5,
    ownership_min_commits: 10,
    mark: "full mark",
    changes_only: false,
    ...manifest,
  };
  const arr = (xs: (number | null)[] | null) =>
    xs ? `{${xs.map((x) => x ?? "NULL").join(",")}}` : "\\N";
  const zeros = (xs: (number | null)[]) => xs.map((x) => (x === null ? null : 0));
  const tsv = (rows: (string | number)[][]) => rows.map((r) => `${r.join("\t")}\n`).join("");
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(full));
  writeFileSync(
    join(dir, "commits.tsv"),
    tsv(
      commits.map((c) => [
        sha(c.n),
        c.at,
        0,
        0,
        c.signature,
        10,
        c.flags ?? 24,
        c.arrival === undefined ? c.at : (c.arrival ?? "\\N"),
        `commit ${c.n}`,
        arr(c.files),
        arr(c.files.map(() => 1)),
        arr(c.added),
        arr(c.added ? zeros(c.added) : null),
        "\\N",
      ]),
    ),
  );
  writeFileSync(
    join(dir, "mainline.tsv"),
    tsv((extra.mainline ?? []).map((m) => [sha(m.n), m.flags, m.arrival ?? "\\N"])),
  );
  writeFileSync(
    join(dir, "lines.tsv"),
    tsv((extra.lines ?? []).map((l) => [sha(l.n), arr(l.added), arr(zeros(l.added))])),
  );
  writeFileSync(
    join(dir, "files.tsv"),
    tsv(
      extra.tree?.files ?? [
        [0, "src/a.ts", "src", 0, 10, "t", 0, "TypeScript", "f", "f"],
        [1, "b.md", "", 0, 10, "t", 3, "\\N", "f", "f"],
      ],
    ),
  );
  if (extra.tree) writeFileSync(join(dir, "file_paths.tsv"), tsv(extra.tree.paths));
  writeFileSync(
    join(dir, "persons.tsv"),
    tsv([
      [0, 0, 1, 2],
      [1, 0, 1, 1],
    ]),
  );
  writeFileSync(
    join(dir, "folders.tsv"),
    tsv(
      extra.tree?.folders ?? [
        ["", "\\N", 0],
        ["src", "", 1],
      ],
    ),
  );
  writeFileSync(
    join(dir, "people.tsv"),
    tsv(
      extra.people ?? [
        [0, "Ada", 0, "Ada", 1, "ada", "f"],
        [1, "Bob", 1, "Bob", "\\N", "\\N", "f"],
      ],
    ),
  );
  writeFileSync(
    join(dir, "snapshot.json"),
    JSON.stringify({
      commits: commits.length,
      merges: 0,
      oldest: null,
      newest: null,
      languages: [],
      code_age: [],
      suspects: [],
      releases: Object.keys(extra.releases ?? {}).map((name) => [name, 1]),
      release_shas: extra.releases ?? {},
    }),
  );
  return dir;
}

describe("appendable", () => {
  const live = {
    id: 1,
    lineage: "7",
    kept: true,
    frontier: ["a"],
    lines: true,
    linesLeft: 0,
    head: "a",
    pack: null,
    mark: null,
    buildFormat: null,
    commits: 0,
  };
  test("only a kept Stored Index with a frontier takes what is new", () => {
    expect(appendable(live)).toBe(true);
    expect(appendable(null)).toBe(false);
    expect(appendable({ ...live, kept: false })).toBe(false);
    expect(appendable({ ...live, frontier: [] })).toBe(false);
  });

  test("a Stored Index without lines takes the lines counted since", () => {
    expect(appendable({ ...live, lines: false })).toBe(true);
  });
});

test("a commit's lines are added up over its files, and one with none counted is told from one nothing is said of", () => {
  expect(linesOf("{3,NULL,4}", "{1,NULL,0}")).toEqual([7, 1]);
  expect(linesOf("{}", "{}")).toEqual([0, 0]);
  expect(linesOf("{0}", "{NULL}")).toEqual([0, 0]);
  expect(linesOf("{NULL,NULL}", "{NULL,NULL}")).toBe("none");
  expect(linesOf("\\N", "\\N")).toBeNull();
});

test("deleting a Stored Index deletes its rows, with no foreign key checked on each row loaded", async () => {
  const db = drizzle(new PGlite(), { schema }) as unknown as Db;
  await migrate(db as never, { migrationsFolder: migrations });
  await db.insert(repositories).values({ id: "acme/rocket", owner: "acme", name: "rocket" });
  const [row] = await db
    .insert(storedIndexes)
    .values({
      repoId: "acme/rocket",
      lineage: "1",
      kept: true,
      state: "live",
      lines: true,
      builtAt: 1,
    })
    .returning({ id: storedIndexes.id });
  const si = row?.id ?? 0;
  await db.insert(indexCommits).values({
    si,
    sha: Buffer.from(hex(1), "hex"),
    at: 1,
    offset: 0,
    authorDelta: 0,
    signature: 0,
    kind: 10,
    flags: 0,
    subject: "",
    files: [],
    changes: [],
  });
  await db
    .insert(indexCommitLines)
    .values({ si, sha: Buffer.from(hex(1), "hex"), added: 3, removed: 1 });
  await db
    .insert(indexFiles)
    .values({ si, file: 0, path: "a", folder: 0, born: 1, last: 1, alive: true });
  await db.delete(repositories).where(eq(repositories.id, "acme/rocket"));
  expect(await db.select().from(indexCommits)).toEqual([]);
  expect(await db.select().from(indexCommitLines)).toEqual([]);
  expect(await db.select().from(indexFiles)).toEqual([]);
});

describe.skipIf(!url)("loading an export into Postgres", async () => {
  if (!url) return;
  await runMigrations(url, migrations);
  const { db, pool } = createDb(url);
  afterAll(() => pool.end());
  const repo = "t/indexed";

  const fresh = async () => {
    await db.delete(repositories).where(eq(repositories.id, repo));
    await db.insert(repositories).values({ id: repo, owner: "t", name: "indexed" });
  };

  const commitRows = (si: number) =>
    db
      .select({
        sha: sql<string>`encode(${indexCommits.sha}, 'hex')`,
        flags: indexCommits.flags,
        arrival: indexCommits.arrival,
        added: indexCommitLines.added,
        removed: indexCommitLines.removed,
      })
      .from(indexCommits)
      .leftJoin(
        indexCommitLines,
        and(eq(indexCommitLines.si, indexCommits.si), eq(indexCommitLines.sha, indexCommits.sha)),
      )
      .where(eq(indexCommits.si, si))
      .orderBy(asc(indexCommits.at));

  test("a full export is loaded beside the live Stored Index and becomes live only when published, with each commit's Mainline", async () => {
    await fresh();
    const dir = writeExport(
      {},
      [
        { n: 1, at: 86_400, signature: 0, files: [0, 1], added: [3, 4] },
        {
          n: 2,
          at: 2 * 86_400,
          signature: 1,
          files: [0],
          added: [5],
          flags: 8,
          arrival: 3 * 86_400,
        },
      ],
      { releases: { "v1.0": hex(2) } },
    );
    const loaded = await loadExport(pool, repo, dir);
    expect(loaded).toMatchObject({ full: true, total: 2, mainline: 0, lines: 0 });
    expect(await liveIndex(db, repo)).toBeNull();
    expect(await db.transaction((tx) => makeLive(tx, repo, loaded.si))).toEqual([]);
    const live = await liveIndex(db, repo);
    expect(live).toMatchObject({
      id: loaded.si,
      lineage: "7",
      lines: true,
      kept: true,
      mark: "full mark",
    });
    expect(
      await db
        .select({ person: indexPeople.person, login: indexPeople.login })
        .from(indexPeople)
        .where(eq(indexPeople.si, loaded.si)),
    ).toHaveLength(2);
    expect(
      (await commitRows(loaded.si)).map((r) => [r.flags, r.arrival, r.added, r.removed]),
    ).toEqual([
      [24, 86_400, 7, 0],
      [8, 3 * 86_400, 5, 0],
    ]);
    const [index] = await db
      .select({ snapshot: storedIndexes.snapshot })
      .from(storedIndexes)
      .where(eq(storedIndexes.id, loaded.si));
    expect(index?.snapshot?.release_shas).toEqual({ "v1.0": hex(2) });
  });

  test("what is new is appended, and a merge that brings older commits into the Mainline moves them", async () => {
    const live = await liveIndex(db, repo);
    if (!live) throw new Error("no live Stored Index");
    const [before] = await db
      .select({ loadedAt: storedIndexes.loadedAt })
      .from(storedIndexes)
      .where(eq(storedIndexes.id, live.id));
    const dir = writeExport(
      { full: false, total: 3, mark: "appended mark", changes_only: true },
      [
        {
          n: 3,
          at: 2 * 86_400 + 60,
          signature: 0,
          files: [1],
          added: [1],
          flags: 25,
          arrival: 2 * 86_400 + 60,
        },
      ],
      {
        mainline: [
          { n: 1, flags: 24, arrival: 86_400 },
          { n: 2, flags: 8, arrival: 2 * 86_400 + 60 },
          { n: 3, flags: 25, arrival: 2 * 86_400 + 60 },
        ],
      },
    );
    const loaded = await loadExport(pool, repo, dir);
    expect(loaded).toMatchObject({ si: live.id, full: false, commits: 1, total: 3, mainline: 1 });
    expect((await liveIndex(db, repo))?.mark).toBe("appended mark");
    expect((await commitRows(live.id)).map((r) => [r.flags, r.arrival])).toEqual([
      [24, 86_400],
      [8, 2 * 86_400 + 60],
      [25, 2 * 86_400 + 60],
    ]);
    const [after] = await db
      .select({ loadedAt: storedIndexes.loadedAt })
      .from(storedIndexes)
      .where(eq(storedIndexes.id, live.id));
    expect(after?.loadedAt).toBeGreaterThan(before?.loadedAt ?? 0);
    const tree = await db
      .select({ id: indexFolders.id, path: indexFolders.path, parent: indexFolders.parent })
      .from(indexFolders)
      .where(eq(indexFolders.si, live.id))
      .orderBy(indexFolders.path);
    expect(tree).toEqual([
      { id: 0, path: "", parent: null },
      { id: 1, path: "src", parent: 0 },
    ]);
  });

  test("lines counted after a quick load are filled in on the same Stored Index, lines sent again replace what was there, and lines show once the Mainline's are all counted", async () => {
    await fresh();
    const quick = await loadExport(
      pool,
      repo,
      writeExport({ lines: false, lines_counted: 0, lines_mainline: false, lines_left: null }, [
        { n: 1, at: 86_400, signature: 0, files: [0], added: null },
        { n: 2, at: 2 * 86_400, signature: 0, files: [0, 1], added: null },
      ]),
    );
    await makeLive(db, repo, quick.si);
    expect(await liveIndex(db, repo)).toMatchObject({
      id: quick.si,
      lines: false,
      linesLeft: null,
    });
    const partly = await loadExport(
      pool,
      repo,
      writeExport(
        {
          full: false,
          lines: false,
          lines_counted: 1,
          lines_mainline: false,
          lines_left: 1,
          total: 2,
        },
        [],
        { lines: [{ n: 2, added: [7, 8] }] },
      ),
    );
    expect(partly).toMatchObject({ si: quick.si, commits: 0, lines: 1 });
    expect(await liveIndex(db, repo)).toMatchObject({ id: quick.si, lines: false, linesLeft: 1 });
    const mainline = await loadExport(
      pool,
      repo,
      writeExport(
        {
          full: false,
          lines: false,
          lines_counted: 1,
          lines_mainline: true,
          lines_left: 1,
          total: 2,
        },
        [],
      ),
    );
    expect(mainline).toMatchObject({ si: quick.si, commits: 0, lines: 0 });
    expect(await liveIndex(db, repo)).toMatchObject({ id: quick.si, lines: true, linesLeft: 1 });
    const filled = await loadExport(
      pool,
      repo,
      writeExport({ full: false, lines: true, total: 2 }, [], {
        lines: [
          { n: 1, added: [9] },
          { n: 2, added: [1, 1] },
        ],
      }),
    );
    expect(filled).toMatchObject({ si: quick.si, commits: 0, lines: 2 });
    expect(await liveIndex(db, repo)).toMatchObject({ id: quick.si, lines: true, linesLeft: 0 });
    expect((await commitRows(quick.si)).map((r) => r.added)).toEqual([9, 2]);
    const same = await loadExport(
      pool,
      repo,
      writeExport({ full: false, lines: true, total: 2 }, [], { lines: [{ n: 1, added: [9] }] }),
    );
    expect(same).toMatchObject({ lines: 0 });
    expect(
      await db.select().from(storedIndexes).where(eq(storedIndexes.repoId, repo)),
    ).toHaveLength(1);
  });

  test("a commit none of whose lines are counted has no lines, not zero, and loses the ones it had", async () => {
    await fresh();
    const first = await loadExport(
      pool,
      repo,
      writeExport({}, [
        { n: 1, at: 86_400, signature: 0, files: [0, 1], added: [null, null] },
        { n: 2, at: 2 * 86_400, signature: 0, files: [0, 1], added: [null, 4] },
        { n: 3, at: 3 * 86_400, signature: 0, files: [0], added: [0] },
        { n: 4, at: 4 * 86_400, signature: 0, files: [], added: [] },
      ]),
    );
    await makeLive(db, repo, first.si);
    expect((await commitRows(first.si)).map((r) => [r.added, r.removed])).toEqual([
      [null, null],
      [4, 0],
      [0, 0],
      [0, 0],
    ]);
    const again = await loadExport(
      pool,
      repo,
      writeExport({ full: false, total: 4 }, [], { lines: [{ n: 2, added: [null, null] }] }),
    );
    expect(again).toMatchObject({ lines: 1 });
    expect((await commitRows(first.si)).map((r) => r.added)).toEqual([null, null, 0, 0]);
  });

  test("a full export from another lineage replaces the old Stored Index and its rows once published, not before", async () => {
    const before = await liveIndex(db, repo);
    await db
      .update(storedIndexes)
      .set({ pack: "packs/old.pack" })
      .where(eq(storedIndexes.id, before?.id ?? -1));
    const loaded = await loadExport(
      pool,
      repo,
      writeExport({ lineage: "8" }, [{ n: 5, at: 86_400, signature: 0, files: [0], added: [1] }]),
    );
    expect(loaded.si).not.toBe(before?.id);
    expect((await liveIndex(db, repo))?.id).toBe(before?.id);
    const others = await db.transaction((tx) => makeLive(tx, repo, loaded.si));
    expect(others).toEqual([{ id: before?.id, pack: "packs/old.pack" }]);
    expect((await liveIndex(db, repo))?.id).toBe(loaded.si);
    const loose = (await looseIndexes(db)).map((x) => x.id);
    expect([loose.includes(before?.id ?? -1), loose.includes(loaded.si)]).toEqual([true, false]);
    await deleteIndexes(db, [loaded.si, ...others.map((x) => x.id)]);
    expect(
      await db.select().from(storedIndexes).where(eq(storedIndexes.repoId, repo)),
    ).toHaveLength(1);
    expect(
      await db
        .select()
        .from(indexCommits)
        .where(and(eq(indexCommits.si, before?.id ?? -1))),
    ).toHaveLength(0);
    expect(
      await db
        .select()
        .from(indexCommitLines)
        .where(eq(indexCommitLines.si, before?.id ?? -1)),
    ).toHaveLength(0);
  });

  test("an export of what is new from another lineage is refused and changes nothing", async () => {
    const before = await liveIndex(db, repo);
    await expect(
      loadExport(
        pool,
        repo,
        writeExport({ full: false, lineage: "9" }, [
          { n: 6, at: 86_400, signature: 0, files: [0], added: [1] },
        ]),
      ),
    ).rejects.toThrow();
    expect(await liveIndex(db, repo)).toEqual(before);
    await db.delete(repositories).where(eq(repositories.id, repo));
  });

  test("a whole export that fails to load leaves no Stored Index and no rows", async () => {
    await fresh();
    const dir = writeExport({}, [{ n: 1, at: 86_400, signature: 0, files: [0], added: [1] }], {
      people: [["not a number", "Ada", 0, "Ada", 1, "ada", "f"]],
    });
    const rows = async () =>
      (await db.select({ si: indexCommits.si }).from(indexCommits)).length +
      (await db.select({ si: indexCommitLines.si }).from(indexCommitLines)).length +
      (await db.select({ si: indexFiles.si }).from(indexFiles)).length;
    const before = await rows();
    await expect(loadExport(pool, repo, dir)).rejects.toThrow();
    expect(await db.select().from(storedIndexes).where(eq(storedIndexes.repoId, repo))).toEqual([]);
    expect(await rows()).toBe(before);
  });

  test("a whole export gives each folder its parent and each file its folder, whatever they are called, and an old path once", async () => {
    const file = (n: number, path: string, folder: string) =>
      [n, path, folder, 0, 10, "t", 0, "\\N", "f", "f"] as (string | number)[];
    const loaded = await loadExport(
      pool,
      repo,
      writeExport({ lineage: "tree" }, [], {
        tree: {
          folders: [
            ["", "\\N", 0],
            ["a", "", 1],
            ["a/b", "a", 2],
            ["tab\\there", "", 1],
            ["ünï", "", 1],
          ],
          files: [
            file(0, "top", ""),
            file(1, "a/b/c", "a/b"),
            file(2, "tab\\there/x", "tab\\there"),
            file(3, "ünï/é", "ünï"),
          ],
          paths: [
            [1, "old"],
            [1, "older"],
            [1, "old"],
          ],
        },
      }),
    );
    const folders = await db
      .select({ id: indexFolders.id, path: indexFolders.path, parent: indexFolders.parent })
      .from(indexFolders)
      .where(eq(indexFolders.si, loaded.si));
    const pathOf = new Map(folders.map((f) => [f.id, f.path]));
    expect(
      Object.fromEntries(
        folders.map((f) => [f.path, f.parent === null ? null : pathOf.get(f.parent)]),
      ),
    ).toEqual({ "": null, a: "", "a/b": "a", "tab\there": "", ünï: "" });
    const files = await db
      .select({ path: indexFiles.path, folder: indexFiles.folder })
      .from(indexFiles)
      .where(eq(indexFiles.si, loaded.si))
      .orderBy(asc(indexFiles.file));
    expect(files.map((f) => [f.path, pathOf.get(f.folder)])).toEqual([
      ["top", ""],
      ["a/b/c", "a/b"],
      ["tab\there/x", "tab\there"],
      ["ünï/é", "ünï"],
    ]);
    const paths = await db
      .select({ path: indexFilePaths.path })
      .from(indexFilePaths)
      .where(eq(indexFilePaths.si, loaded.si))
      .orderBy(asc(indexFilePaths.path));
    expect(paths.map((p) => p.path)).toEqual(["old", "older"]);
    await deleteIndexes(db, [loaded.si]);
  });

  test("a whole export of many commits goes in once each, over several connections", async () => {
    await fresh();
    const many = Array.from({ length: 60_000 }, (_, i) => ({
      n: i + 1,
      at: 86_400 + i,
      signature: 0,
      files: [0, 1],
      added: [1, 2],
    }));
    const loaded = await loadExport(pool, repo, writeExport({}, many));
    expect(loaded.total).toBe(many.length);
    const [sums] = await db
      .select({
        commits: sql<number>`count(*)::int`,
        added: sql<number>`sum(${indexCommitLines.added})::int`,
      })
      .from(indexCommits)
      .innerJoin(
        indexCommitLines,
        and(eq(indexCommitLines.si, indexCommits.si), eq(indexCommitLines.sha, indexCommits.sha)),
      )
      .where(eq(indexCommits.si, loaded.si));
    expect(sums).toEqual({ commits: many.length, added: 3 * many.length });
    await deleteIndexes(db, [loaded.si]);
  });

  test("people who changed are written again, those who are gone are dropped, and the rest are left", async () => {
    await fresh();
    const first = await loadExport(
      pool,
      repo,
      writeExport({}, [{ n: 1, at: 86_400, signature: 0, files: [0], added: [1] }]),
    );
    await makeLive(db, repo, first.si);
    const people = () =>
      db
        .select({
          signature: indexPeople.signature,
          name: indexPeople.name,
          login: indexPeople.login,
          written: sql<string>`xmin::text`,
        })
        .from(indexPeople)
        .where(eq(indexPeople.si, first.si))
        .orderBy(asc(indexPeople.signature));
    const before = await people();
    await loadExport(
      pool,
      repo,
      writeExport({ full: false, total: 1 }, [], {
        people: [
          [0, "Ada", 0, "Ada", 1, "ada", "f"],
          [2, "Cy", 1, "Cy", "\\N", "cy", "f"],
        ],
      }),
    );
    const after = await people();
    expect(after.map((p) => [p.signature, p.name, p.login])).toEqual([
      [0, "Ada", "ada"],
      [2, "Cy", "cy"],
    ]);
    expect(after[0]?.written).toBe(before[0]?.written);
    await loadExport(
      pool,
      repo,
      writeExport({ full: false, total: 1 }, [], {
        people: [[0, "Ada", 0, "Ada", 1, "ada-l", "f"]],
      }),
    );
    expect((await people()).map((p) => [p.signature, p.login])).toEqual([[0, "ada-l"]]);
  });

  test("a load is announced to whoever listens", async () => {
    await fresh();
    const heard: number[] = [];
    const stop = listenForLoads(url, (si) => heard.push(si));
    await new Promise((done) => setTimeout(done, 1000));
    const loaded = await loadExport(
      pool,
      repo,
      writeExport({}, [
        { n: 1, at: 86_400, signature: 0, files: [0, 1], added: [3, 4] },
        { n: 2, at: 2 * 86_400, signature: 1, files: [0], added: null },
      ]),
    );
    for (let i = 0; i < 50 && !heard.includes(loaded.si); i++)
      await new Promise((done) => setTimeout(done, 100));
    await stop();
    expect(heard).toContain(loaded.si);
    await db.delete(repositories).where(eq(repositories.id, repo));
  });
});
