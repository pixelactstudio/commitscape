import "@tanstack/react-start/server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  holds,
  isHearing,
  Ledger,
  schema,
  sealed,
  takesIn,
  within,
  type Db,
} from "@commitscape/server";
import { giveWay } from "./busy";
import { Sized } from "./sized";

const { indexFiles, indexFolders } = schema;

const LISTS_BYTES = 48 * 1024 ** 2;
const ENTRY_BYTES = 120;

export type Named = { path: string; low: string; base: string };

export type FileList = { folders: Named[]; files: Named[]; bytes: number; made: Ledger };

const lists = new Sized<FileList>(LISTS_BYTES, (l) => l.bytes);
const wanted = new Map<number, Db>();
let reading: Promise<void> | null = null;

const named = (path: string, lower: string): Named => {
  const low = lower === path ? path : lower;
  return { path, low, base: low.slice(low.lastIndexOf("/") + 1) };
};

const lowered = (column: AnyPgColumn) => sql<string>`lower(${column})`;

async function read(db: Db, si: number): Promise<FileList> {
  const made = new Ledger();
  const [files, folders] = await within(made, () =>
    Promise.all([
      db
        .select({ path: indexFiles.path, low: lowered(indexFiles.path), folder: indexFiles.folder })
        .from(indexFiles)
        .where(and(eq(indexFiles.si, si), eq(indexFiles.alive, true)))
        .orderBy(sql`length(${indexFiles.path})`, asc(indexFiles.path)),
      db
        .select({ id: indexFolders.id, path: indexFolders.path, low: lowered(indexFolders.path) })
        .from(indexFolders)
        .where(and(eq(indexFolders.si, si), ne(indexFolders.path, "")))
        .orderBy(sql`length(${indexFolders.path})`, asc(indexFolders.path)),
    ]),
  );
  const held = new Set(files.map((f) => f.folder));
  const list = {
    folders: folders.filter((d) => held.has(d.id)).map((d) => named(d.path, d.low)),
    files: files.map((f) => named(f.path, f.low)),
  };
  const bytes = [...list.folders, ...list.files].reduce(
    (n, e) => n + 2 * e.path.length + ENTRY_BYTES,
    0,
  );
  return { ...list, bytes, made: sealed(made) };
}

async function readWanted(): Promise<void> {
  for (const [si, db] of wanted) {
    await giveWay(() => false);
    try {
      lists.set(String(si), await read(db, si));
    } catch (e) {
      console.warn(`files of Stored Index ${si} not read ahead`, e);
    }
    wanted.delete(si);
  }
  reading = null;
}

/** The living files and folders of a Stored Index, each in the order a search ranks them among equals, when they are in memory and as they were; else null, and they are read in the background, one Stored Index at a time. */
export function fileList(db: Db, si: number): FileList | null {
  if (!isHearing()) return null;
  const had = lists.get(String(si));
  if (had && holds(had.made)) {
    takesIn(had.made);
    return had;
  }
  wanted.set(si, db);
  reading ??= readWanted();
  return null;
}

/** Waits for every list still being read. */
export const fileListsRead = (): Promise<void> => reading ?? Promise.resolve();
