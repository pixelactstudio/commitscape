import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { copyRows, rangesOf, type Rewrite } from "./copy-rows";
import type { Db } from "./db/client";
import * as schema from "./db/schema";
import { repositories, storedIndexes, type IndexSnapshot } from "./db/schema";
import { fillIndexDays } from "./index-days";
import { now } from "./time";

export const EXPORT_FORMAT = 5;

export type ExportManifest = {
  format: number;
  lineage: string;
  kept: boolean;
  full: boolean;
  lines: boolean;
  lines_counted: number;
  lines_mainline: boolean;
  lines_left: number | null;
  head: string | null;
  frontier: string[];
  commits: number;
  total: number;
  anchor: number;
  max_changeset_size: number;
  coupling_support: number;
  ownership_min_commits: number;
  mark: string;
  changes_only: boolean;
};

export const LOADED = "stored_index_loaded";

export type LiveIndex = {
  id: number;
  lineage: string;
  kept: boolean;
  frontier: string[];
  lines: boolean;
  linesLeft: number | null;
  head: string | null;
  pack: string | null;
  mark: string | null;
  buildFormat: number | null;
  commits: number;
};

export type Loaded = {
  si: number;
  full: boolean;
  commits: number;
  total: number;
  mainline: number;
  lines: number;
  seconds: number;
};

const COMMIT_ROW =
  'index_commits (si, sha, at, "offset", author_delta, signature, kind, flags, arrival, subject, files, changes, scope)';
const LINES_ROW = "index_commit_lines (si, sha, added, removed)";

const COMMITS_AT_ONCE = 3;
const COMMITS_LEAST = 4 << 20;

const STAGED = {
  commits: `sha bytea, at bigint, "offset" smallint, author_delta integer, signature integer, kind smallint, flags smallint, arrival bigint, subject text, files integer[], changes smallint[], added integer, removed integer, scope text`,
  mainline: "sha bytea, flags smallint, arrival bigint",
  lines: "sha bytea, added integer, removed integer",
  files:
    "file integer, path text, folder text, born bigint, last bigint, alive boolean, role smallint, language text, guessed_generated boolean, lockfile boolean",
  file_paths: "file integer, path text",
  folders: "path text, parent text, depth smallint",
} as const;

const REPLACED: { name: string; key: string; cells: [name: string, type: string][] }[] = [
  {
    name: "persons",
    key: "person",
    cells: [
      ["person", "integer"],
      ["traits", "smallint"],
      ["identities", "integer"],
      ["commits", "integer"],
    ],
  },
  {
    name: "people",
    key: "signature",
    cells: [
      ["signature", "integer"],
      ["name", "text"],
      ["person", "integer"],
      ["person_name", "text"],
      ["colour", "smallint"],
      ["login", "text"],
      ["bot", "boolean"],
    ],
  },
  {
    name: "head_files",
    key: "file",
    cells: [
      ["file", "integer"],
      ["blob", "bytea"],
      ["bytes", "bigint"],
      ["lines", "integer"],
      ["class", "text"],
      ["indent_levels", "integer"],
      ["indent_mean", "real"],
      ["indent_stddev", "real"],
    ],
  },
];

/** Reads the manifest `commitscape build` wrote beside its files. */
export async function readManifest(dir: string): Promise<ExportManifest> {
  const manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")) as ExportManifest;
  if (manifest.format !== EXPORT_FORMAT)
    throw new Error(`export format ${manifest.format}, expected ${EXPORT_FORMAT}`);
  return manifest;
}

async function readSnapshot(dir: string): Promise<IndexSnapshot | null> {
  const path = join(dir, "snapshot.json");
  return existsSync(path) ? (JSON.parse(await readFile(path, "utf8")) as IndexSnapshot) : null;
}

/** The repository's live Stored Index, or null when it has none. */
export async function liveIndex(db: Db, repoId: string): Promise<LiveIndex | null> {
  const [row] = await db
    .select({
      id: storedIndexes.id,
      lineage: storedIndexes.lineage,
      kept: storedIndexes.kept,
      frontier: storedIndexes.frontier,
      lines: storedIndexes.lines,
      linesLeft: storedIndexes.linesLeft,
      head: storedIndexes.head,
      pack: storedIndexes.pack,
      mark: storedIndexes.mark,
      buildFormat: storedIndexes.buildFormat,
      commits: storedIndexes.commits,
    })
    .from(repositories)
    .innerJoin(storedIndexes, eq(storedIndexes.id, repositories.indexId))
    .where(eq(repositories.id, repoId));
  return row ?? null;
}

/** Whether the next export may hold only what is new: the live Stored Index came from a cache that was kept. Lines counted since are filled in on it. */
export function appendable(live: LiveIndex | null): live is LiveIndex {
  return live !== null && live.kept && live.frontier.length > 0;
}

/** Loads what `commitscape build` wrote into Postgres. A whole export becomes a new Stored Index, its rows copied over several connections at once and committed as they come: nothing reads them until `makeLive` publishes it, and a load that fails deletes them. What is new is appended to the live one in one transaction, with its Mainline brought up to date and the Lines Changed counted since filled in, those sent again replacing what was there. Its lines show once the Mainline's are all counted; how many commits still wait is kept beside. */
export async function loadExport(pool: pg.Pool, repoId: string, dir: string): Promise<Loaded> {
  const started = Date.now();
  const manifest = await readManifest(dir);
  const pooled = drizzle(pool, { schema }) as unknown as Db;
  const fresh = manifest.full ? await begun(pooled, repoId, manifest) : null;
  try {
    const whole = fresh === null ? null : await loadWhole(pool, fresh, dir, manifest);
    const done = await alone(pool, async (client) => {
      const db = drizzle(client, { schema }) as unknown as Db;
      const live = whole ? null : await appended(db, repoId, manifest);
      const si = live?.id ?? (fresh as number);
      const rows = live ? await loadNew(client, db, live, dir) : (whole as Rows);
      await fillIndexDays(db, si, manifest.full);
      const [kept] = await db
        .update(storedIndexes)
        .set({
          lineage: manifest.lineage,
          kept: manifest.kept,
          head: manifest.head,
          frontier: manifest.frontier,
          lines: manifest.lines_mainline,
          linesLeft: manifest.lines_left,
          commits: rows.total,
          state: manifest.full ? "ready" : "live",
          loadedAt: sql`greatest(${now()}, coalesce(${storedIndexes.loadedAt}, 0) + 1)`,
          anchor: manifest.anchor,
          options: {
            max_changeset_size: manifest.max_changeset_size,
            coupling_support: manifest.coupling_support,
            ownership_min_commits: manifest.ownership_min_commits,
          },
          snapshot: await readSnapshot(dir),
          mark: manifest.mark,
        })
        .where(eq(storedIndexes.id, si))
        .returning({ id: storedIndexes.id });
      if (!kept) throw new Error(GONE);
      await client.query("SELECT pg_notify($1, $2)", [LOADED, String(si)]);
      return { si, ...rows };
    });
    if (manifest.full)
      void pool.query("ANALYZE index_commits, index_folders").catch(() => undefined);
    return {
      ...done,
      full: manifest.full,
      commits: manifest.commits,
      seconds: (Date.now() - started) / 1000,
    };
  } catch (e) {
    if (fresh !== null) await deleteIndexes(pooled, [fresh]).catch(() => undefined);
    throw e;
  }
}

type Rows = { total: number; mainline: number; lines: number };

const GONE = "the Stored Index was deleted while it was loaded";

async function alone<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const done = await work(client);
    await client.query("COMMIT");
    return done;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}

function commitOf(line: string) {
  const scope = line.lastIndexOf("\t");
  const removed = line.lastIndexOf("\t", scope - 1);
  const added = line.lastIndexOf("\t", removed - 1);
  return {
    sha: line.slice(0, line.indexOf("\t")),
    facts: line.slice(0, added),
    added: line.slice(added + 1, removed),
    removed: line.slice(removed + 1, scope),
    scope: line.slice(scope + 1),
  };
}

function totalOf(cell: string): number | null {
  if (cell === "{}") return 0;
  let total: number | null = null;
  for (const n of cell.slice(1, -1).split(",")) if (n !== "NULL") total = (total ?? 0) + Number(n);
  return total;
}

/** The lines a commit changed, added up over its files, as two cells of a row: null when it says nothing of them, and none when it says no file's are counted. */
export function linesOf(added: string, removed: string): [number, number] | "none" | null {
  if (added === "\\N") return null;
  const total = totalOf(added);
  return total === null ? "none" : [total, removed === "\\N" ? 0 : (totalOf(removed) ?? 0)];
}

function linesRow(si: number, sha: string, added: string, removed: string): string | null {
  const total = linesOf(added, removed);
  return Array.isArray(total) ? `${si}\t${sha}\t${total.join("\t")}` : null;
}

async function folderIds(dir: string): Promise<Map<string, number>> {
  const path = join(dir, "folders.tsv");
  const text = existsSync(path) ? await readFile(path, "latin1") : "";
  const lines = text.split("\n").filter(Boolean);
  return new Map(lines.map((line, id) => [line.slice(0, line.indexOf("\t")), id]));
}

function once(rewrite: Rewrite): Rewrite {
  const seen = new Set<string>();
  return (line) => {
    if (seen.has(line)) return null;
    seen.add(line);
    return rewrite(line);
  };
}

async function loadWhole(
  pool: pg.Pool,
  si: number,
  dir: string,
  manifest: ExportManifest,
): Promise<Rows> {
  const holding = <T>(work: (client: pg.PoolClient) => Promise<T>) =>
    alone(pool, async (client) => {
      await client.query("SET LOCAL synchronous_commit = off");
      const held = await client.query("SELECT 1 FROM stored_indexes WHERE id = $1 FOR KEY SHARE", [
        si,
      ]);
      if (held.rowCount !== 1) throw new Error(GONE);
      return work(client);
    });
  const path = join(dir, "commits.tsv");
  const folders = await folderIds(dir);
  const ranges = await rangesOf(path, COMMITS_AT_ONCE, COMMITS_LEAST);
  const commits = ranges.map((range) =>
    holding((client) =>
      copyRows(
        client,
        COMMIT_ROW,
        path,
        (line) => {
          const c = commitOf(line);
          return `${si}\t${c.facts}\t${c.scope}`;
        },
        range,
      ),
    ),
  );
  const lines = (manifest.lines_left === null ? [] : ranges).map((range) =>
    holding((client) =>
      copyRows(
        client,
        LINES_ROW,
        path,
        (line) => {
          const c = commitOf(line);
          return linesRow(si, c.sha, c.added, c.removed);
        },
        range,
      ),
    ),
  );
  const tables: Record<string, [columns: string, rewrite: Rewrite]> = {
    folders: [
      "id, path, parent, depth",
      (line) => {
        const [path = "", parent = "", depth] = line.split("\t");
        return [si, folders.get(path), path, folders.get(parent) ?? "\\N", depth].join("\t");
      },
    ],
    files: [
      "file, path, folder, born, last, alive, role, language, guessed_generated, lockfile",
      (line) => {
        const [file, path, folder = "", ...facts] = line.split("\t");
        const id = folders.get(folder);
        return id === undefined ? null : [si, file, path, id, ...facts].join("\t");
      },
    ],
    file_paths: ["file, path", once((line) => `${si}\t${line}`)],
  };
  for (const { name, cells } of REPLACED)
    tables[name] = [cells.map(([cell]) => cell).join(", "), (line) => `${si}\t${line}`];
  const beside = [["folders", "persons", "people"], ["files"], ["file_paths", "head_files"]].map(
    (names) =>
      holding(async (client) => {
        for (const name of names) {
          const file = join(dir, `${name}.tsv`);
          const table = tables[name];
          if (table && existsSync(file))
            await copyRows(client, `index_${name} (si, ${table[0]})`, file, table[1]);
        }
      }),
  );
  const all = await Promise.allSettled([...commits, ...lines, ...beside]);
  const failed = all.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  const counts = await Promise.all(commits);
  return { total: counts.reduce((sum, n) => sum + n, 0), mainline: 0, lines: 0 };
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Makes a loaded Stored Index the repository's live one, inside the transaction that publishes its pack, by pointing the repository at it. Returns the repository's other Stored Indexes and the packs they had, for `deleteIndexes` and `dropIndexes` once the transaction has committed: their rows take long to delete, and nothing reads them any more. */
export async function makeLive(
  tx: Db | Tx,
  repoId: string,
  si: number,
): Promise<{ id: number; pack: string | null }[]> {
  await tx.update(storedIndexes).set({ state: "live" }).where(eq(storedIndexes.id, si));
  await tx.update(repositories).set({ indexId: si }).where(eq(repositories.id, repoId));
  return tx
    .select({ id: storedIndexes.id, pack: storedIndexes.pack })
    .from(storedIndexes)
    .where(and(eq(storedIndexes.repoId, repoId), ne(storedIndexes.id, si)));
}

const unread = sql`not exists (select 1 from ${repositories} where ${repositories.indexId} = ${storedIndexes.id})`;

/** Deletes Stored Indexes and their rows, except any a repository reads. */
export async function deleteIndexes(db: Db, ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  await db.delete(storedIndexes).where(and(inArray(storedIndexes.id, ids), unread));
}

/** The Stored Indexes no repository reads. While no Build runs, as when the Builder starts, these are what Builds that died left behind. */
export async function looseIndexes(db: Db): Promise<{ id: number; pack: string | null }[]> {
  return db
    .select({ id: storedIndexes.id, pack: storedIndexes.pack })
    .from(storedIndexes)
    .where(unread);
}

async function appended(db: Db, repoId: string, manifest: ExportManifest): Promise<LiveIndex> {
  const live = await liveIndex(db, repoId);
  if (!live || live.lineage !== manifest.lineage)
    throw new Error("an export of what is new needs the live Stored Index it was made after");
  return live;
}

async function begun(db: Db, repoId: string, manifest: ExportManifest): Promise<number> {
  const [row] = await db
    .insert(storedIndexes)
    .values({
      repoId,
      lineage: manifest.lineage,
      kept: manifest.kept,
      state: "loading",
      lines: manifest.lines_mainline,
      builtAt: now(),
    })
    .returning({ id: storedIndexes.id });
  if (!row) throw new Error("no Stored Index was made");
  return row.id;
}

function rowCount(result: unknown): number {
  const r = result as { rowCount?: number | null };
  return r.rowCount ?? 0;
}

async function stage(
  client: pg.ClientBase,
  dir: string,
  name: string,
  columns: string,
  rewrite?: Rewrite,
): Promise<void> {
  await client.query(`CREATE TEMP TABLE s_${name} (${columns}) ON COMMIT DROP`);
  const path = join(dir, `${name}.tsv`);
  if (existsSync(path)) await copyRows(client, `s_${name}`, path, rewrite);
  await client.query(`ANALYZE s_${name}`);
}

async function loadNew(client: pg.ClientBase, db: Db, live: LiveIndex, dir: string): Promise<Rows> {
  const si = live.id;
  await stage(client, dir, "commits", STAGED.commits, (line) => {
    const c = commitOf(line);
    const total = linesOf(c.added, c.removed);
    return `${c.facts}\t${Array.isArray(total) ? total.join("\t") : "\\N\t\\N"}\t${c.scope}`;
  });
  await stage(client, dir, "mainline", STAGED.mainline);
  const fresh = rowCount(
    await db.execute(sql`
      INSERT INTO index_commits (si, sha, at, "offset", author_delta, signature, kind, flags, arrival, subject, scope, files, changes)
      SELECT ${si}, sha, at, "offset", author_delta, signature, kind, flags, arrival, subject, scope, files, changes FROM s_commits
      ON CONFLICT (si, sha) DO NOTHING`),
  );
  const mainline = rowCount(
    await db.execute(sql`
      UPDATE index_commits c SET flags = m.flags, arrival = m.arrival FROM s_mainline m
      WHERE c.si = ${si} AND c.sha = m.sha AND (c.flags <> m.flags OR c.arrival IS DISTINCT FROM m.arrival)`),
  );
  const lines = await fillLines(client, db, si, dir);
  await db.execute(sql`
    INSERT INTO index_commit_lines (si, sha, added, removed)
    SELECT ${si}, sha, added, removed FROM s_commits WHERE added IS NOT NULL
    ON CONFLICT (si, sha) DO UPDATE SET added = excluded.added, removed = excluded.removed`);
  await mergeFiles(client, db, si, dir);
  for (const { name, key, cells } of REPLACED) {
    await stage(client, dir, name, cells.map((cell) => cell.join(" ")).join(", "));
    const [rows, staged, by] = [sql.raw(`index_${name}`), sql.raw(`s_${name}`), sql.raw(key)];
    const columns = (of: string) => sql.raw(cells.map(([cell]) => `${of}.${cell}`).join(", "));
    await db.execute(sql`
      DELETE FROM ${rows} t WHERE t.si = ${si} AND NOT EXISTS (
        SELECT 1 FROM ${staged} s WHERE s.${by} = t.${by} AND (${columns("s")}) IS NOT DISTINCT FROM (${columns("t")}))`);
    await db.execute(sql`
      INSERT INTO ${rows} (si, ${sql.raw(cells.map(([cell]) => cell).join(", "))})
      SELECT ${si}, ${columns("s")} FROM ${staged} s
      WHERE NOT EXISTS (SELECT 1 FROM ${rows} t WHERE t.si = ${si} AND t.${by} = s.${by})`);
  }
  return { total: live.commits + fresh, mainline, lines };
}

async function fillLines(client: pg.ClientBase, db: Db, si: number, dir: string): Promise<number> {
  const path = join(dir, "lines.tsv");
  if (!existsSync(path)) return 0;
  const cellsOf = (line: string) =>
    line.split("\t") as [sha: string, added: string, removed: string];
  const had = await client.query("SELECT 1 FROM index_commit_lines WHERE si = $1 LIMIT 1", [si]);
  if (had.rowCount === 0)
    return copyRows(client, LINES_ROW, path, (line) => linesRow(si, ...cellsOf(line)));
  await stage(client, dir, "lines", STAGED.lines, (line) => {
    const [sha, added, removed] = cellsOf(line);
    const total = linesOf(added, removed);
    if (total === null) return null;
    return `${sha}\t${total === "none" ? "\\N\t\\N" : total.join("\t")}`;
  });
  const given = await db.execute(sql`
    INSERT INTO index_commit_lines (si, sha, added, removed)
    SELECT ${si}, s.sha, s.added, s.removed
    FROM s_lines s LEFT JOIN index_commit_lines l ON l.si = ${si} AND l.sha = s.sha
    WHERE s.added IS NOT NULL AND (l.sha IS NULL OR l.added <> s.added OR l.removed <> s.removed)
    ON CONFLICT (si, sha) DO UPDATE SET added = excluded.added, removed = excluded.removed`);
  const taken = await db.execute(sql`
    DELETE FROM index_commit_lines l USING s_lines s
    WHERE l.si = ${si} AND l.sha = s.sha AND s.added IS NULL`);
  return rowCount(given) + rowCount(taken);
}

async function mergeFiles(client: pg.ClientBase, db: Db, si: number, dir: string): Promise<void> {
  for (const name of ["folders", "files", "file_paths"] as const)
    await stage(client, dir, name, STAGED[name]);
  await db.execute(sql`
    WITH existing AS (SELECT id, path FROM index_folders WHERE si = ${si}),
    fresh AS (
      SELECT s.path, s.parent, s.depth, (SELECT coalesce(max(id), -1) FROM existing) + row_number() OVER (ORDER BY s.path) AS id
      FROM s_folders s WHERE NOT EXISTS (SELECT 1 FROM existing e WHERE e.path = s.path)
    ),
    ids AS (SELECT id, path FROM existing UNION ALL SELECT id, path FROM fresh)
    INSERT INTO index_folders (si, id, path, parent, depth)
    SELECT ${si}, f.id, f.path, p.id, f.depth FROM fresh f LEFT JOIN ids p ON p.path = f.parent`);
  await client.query("ANALYZE index_folders");
  await db.execute(sql`
    INSERT INTO index_files (si, file, path, folder, born, last, alive, role, language, guessed_generated, lockfile)
    SELECT ${si}, s.file, s.path, f.id, s.born, s.last, s.alive, s.role, s.language, s.guessed_generated, s.lockfile
    FROM s_files s JOIN index_folders f ON f.si = ${si} AND f.path = s.folder
    ON CONFLICT (si, file) DO UPDATE SET path = excluded.path, folder = excluded.folder, born = excluded.born, last = excluded.last, alive = excluded.alive,
      role = excluded.role, language = excluded.language, guessed_generated = excluded.guessed_generated, lockfile = excluded.lockfile
    WHERE (index_files.path, index_files.folder, index_files.born, index_files.last, index_files.alive, index_files.role, index_files.language, index_files.guessed_generated, index_files.lockfile)
      IS DISTINCT FROM (excluded.path, excluded.folder, excluded.born, excluded.last, excluded.alive, excluded.role, excluded.language, excluded.guessed_generated, excluded.lockfile)`);
  await db.execute(
    sql`INSERT INTO index_file_paths (si, file, path) SELECT ${si}, file, path FROM s_file_paths ON CONFLICT DO NOTHING`,
  );
}

/** Calls `loaded` with the id of each Stored Index a Build loads or publishes, as Postgres announces it, on one connection kept open and opened again when lost; the returned function stops listening. */
export function listenForLoads(url: string, loaded: (si: number) => void): () => Promise<void> {
  let client: pg.Client | null = null;
  let stopped = false;
  let wait = 1000;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const later = () => {
    if (stopped || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void open();
    }, wait);
    timer.unref?.();
    wait = Math.min(wait * 2, 60_000);
  };
  const open = async () => {
    const c = new pg.Client({ connectionString: url });
    c.on("notification", (m) => {
      const si = Number(m.payload);
      if (m.channel === LOADED && Number.isInteger(si)) loaded(si);
    });
    c.on("error", () => undefined);
    c.on("end", () => {
      if (client === c) client = null;
      later();
    });
    try {
      await c.connect();
      await c.query(`LISTEN ${LOADED}`);
      if (stopped) await c.end();
      else {
        client = c;
        wait = 1000;
      }
    } catch {
      await c.end().catch(() => undefined);
      later();
    }
  };
  void open();
  return async () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    await client?.end().catch(() => undefined);
  };
}
