import { and, count, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import {
  afterCommit,
  afterOf,
  isShaPrefix,
  pageLimit,
  seqOf,
  UNKNOWN_PERSON,
  wordsOf,
  type CommitChange,
  type CommitFile,
  type CommitPage,
  type CommitQuery,
  type CommitRow,
  type PersonRef,
} from "@commitscape/data";
import type { Db } from "./db/client";
import {
  indexCommitLines,
  indexCommits,
  indexFilePaths,
  indexFiles,
  indexPeople,
  storedIndexes,
} from "./db/schema";

export const COMMIT_KINDS = [
  "features",
  "fixes",
  "docs",
  "refactors",
  "tests",
  "performance",
  "style",
  "build and CI",
  "chores",
  "reverts",
  "other",
];

export type IndexCommitAsk = Omit<CommitQuery, "under"> & {
  si: number;
  link: string | null;
  cursor?: string | null;
  shas?: string[];
};

const shaStarts = (prefix: string): SQL => {
  const [low, high] = shaRange(prefix);
  return sql`${indexCommits.sha} between decode(${low}, 'hex') and decode(${high}, 'hex')`;
};

const escaped = (word: string) => word.replace(/[\\%_]/g, (c) => `\\${c}`);

type Who = { signature: number; person: number | null; ref: PersonRef };

async function peopleOf(
  db: Db,
  si: number,
  signatures?: number[],
  person?: number,
): Promise<Who[]> {
  if (signatures?.length === 0) return [];
  const rows = await db
    .select({
      signature: indexPeople.signature,
      person: indexPeople.person,
      name: indexPeople.personName,
      colour: indexPeople.colour,
      login: indexPeople.login,
    })
    .from(indexPeople)
    .where(
      and(
        eq(indexPeople.si, si),
        signatures ? inArray(indexPeople.signature, signatures) : undefined,
        person === undefined
          ? undefined
          : person === UNKNOWN_PERSON
            ? isNull(indexPeople.person)
            : eq(indexPeople.person, person),
      ),
    );
  return rows.map((r) => ({
    signature: r.signature,
    person: r.person,
    ref:
      r.person === null
        ? { id: UNKNOWN_PERSON, name: "someone unknown", colour: null, login: null }
        : { id: r.person, name: r.name ?? "", colour: r.colour, login: r.login },
  }));
}

const onMainline = (si: number): SQL =>
  sql`((${indexCommits.flags} & 8) = 8 or not exists (select 1 from ${indexCommits} m where m.si = ${si} and (m.flags & 8) = 8))`;

function conditions(
  ask: Omit<IndexCommitAsk, "link">,
  who: Who[],
  offset: number | null | undefined,
): SQL[] {
  const signaturesOf = (match: (w: Who) => boolean) => who.filter(match).map((w) => w.signature);
  const inSignatures = (list: number[]) =>
    list.length === 0
      ? sql`false`
      : sql`${indexCommits.signature} = ANY (${sql.param(list)}::int[])`;
  const time = sql`(${indexCommits.at} + ${indexCommits.authorDelta})`;
  const where: SQL[] = [eq(indexCommits.si, ask.si)];
  if (ask.person !== undefined)
    where.push(
      inSignatures(
        signaturesOf((w) =>
          ask.person === UNKNOWN_PERSON ? w.person === null : w.person === ask.person,
        ),
      ),
    );
  if (ask.kind !== undefined) where.push(eq(indexCommits.kind, ask.kind));
  if (ask.scope !== undefined) where.push(eq(indexCommits.scope, ask.scope.toLowerCase()));
  if (ask.from !== undefined) where.push(sql`${time} >= ${ask.from}`);
  if (ask.to !== undefined) where.push(sql`${time} <= ${ask.to}`);
  if (ask.merges === 0) where.push(sql`(${indexCommits.flags} & 1) = 0`);
  if (ask.mainline !== undefined) where.push(sql`(${onMainline(ask.si)}) = ${ask.mainline === 1}`);
  if (ask.shas)
    where.push(
      ask.shas.length === 0
        ? sql`false`
        : sql`${indexCommits.sha} = ANY (SELECT decode(x, 'hex') FROM unnest(${sql.param(ask.shas.filter((s) => /^[0-9a-f]+$/.test(s) && s.length % 2 === 0))}::text[]) AS x)`,
    );
  const local = sql`(${time} + ${indexCommits.offset} * 60)`;
  const landed = sql`floor((${indexCommits.at} + ${offset ?? indexCommits.offset} * 60) / 86400)`;
  if (ask.since !== undefined) where.push(sql`${landed} >= ${ask.since}`);
  if (ask.until !== undefined) where.push(sql`${landed} <= ${ask.until}`);
  if (ask.weekday !== undefined)
    where.push(sql`mod(floor(${local} / 86400)::bigint + 3, 7) = ${ask.weekday}`);
  if (ask.hour !== undefined) where.push(sql`floor(mod(${local}, 86400) / 3600) = ${ask.hour}`);
  for (const word of wordsOf(ask.q).slice(0, 12)) {
    const text = ilike(indexCommits.subject, `%${escaped(word)}%`);
    const subject = isShaPrefix(word) ? (or(text, shaStarts(word)) as SQL) : text;
    const matched = signaturesOf((w) =>
      `${w.ref.name} ${w.ref.login ?? ""}`.toLowerCase().includes(word),
    );
    where.push(matched.length === 0 ? subject : (or(subject, inSignatures(matched)) as SQL));
  }
  return where;
}

/** One page of a Stored Index's commits, newest first, each marked as on the default branch or not: every word in the subject or in the name or login of who made it, narrowed by person, kind, scope, time, the default branch and the commits named. */
export async function indexCommitPage(db: Db, ask: IndexCommitAsk): Promise<CommitPage | null> {
  const [index] = await db
    .select({
      commits: storedIndexes.commits,
      lines: storedIndexes.lines,
      snapshot: storedIndexes.snapshot,
    })
    .from(storedIndexes)
    .where(eq(storedIndexes.id, ask.si));
  if (!index) return null;
  const byWords = wordsOf(ask.q).length > 0;
  const byName = ask.person !== undefined || byWords;
  const named = byName
    ? await peopleOf(db, ask.si, undefined, byWords ? undefined : ask.person)
    : [];
  const where = conditions(ask, named, index.snapshot?.offset);
  const time = sql`(${indexCommits.at} + ${indexCommits.authorDelta})`;
  const filtered = where.length > 1;
  const after = afterOf(ask.cursor);
  const skip = after ? 0 : (seqOf(ask.cursor) ?? 0);
  const first = !ask.cursor || (!after && skip === 0);
  const limit = pageLimit(ask.limit);
  const page = after
    ? [
        ...where,
        sql`(${indexCommits.at}, ${indexCommits.sha}) < (${after.at}::bigint, decode(${after.sha}, 'hex'))`,
      ]
    : where;
  const [rows, total] = await Promise.all([
    db
      .select({
        sha: sql<string>`encode(${indexCommits.sha}, 'hex')`,
        stored: sql<number>`${indexCommits.at}`.mapWith(Number),
        at: sql<number>`${time}::bigint`.mapWith(Number),
        offset: indexCommits.offset,
        signature: indexCommits.signature,
        subject: indexCommits.subject,
        kind: indexCommits.kind,
        scope: indexCommits.scope,
        flags: indexCommits.flags,
        mainline: sql<boolean>`${onMainline(ask.si)}`,
        files: sql<number>`cardinality(${indexCommits.files})`.mapWith(Number),
        added: indexCommitLines.added,
        removed: indexCommitLines.removed,
      })
      .from(indexCommits)
      .leftJoin(
        indexCommitLines,
        and(eq(indexCommitLines.si, indexCommits.si), eq(indexCommitLines.sha, indexCommits.sha)),
      )
      .where(and(...page))
      .orderBy(desc(indexCommits.at), desc(indexCommits.sha))
      .offset(skip)
      .limit(limit + 1),
    !first
      ? null
      : filtered
        ? db
            .select({ n: count() })
            .from(indexCommits)
            .where(and(...where))
            .then((r) => r[0]?.n ?? 0)
        : index.commits,
  ]);
  const who = byName
    ? named
    : await peopleOf(db, ask.si, [...new Set(rows.map((r) => r.signature))]);
  const bySignature = new Map(who.map((w) => [w.signature, w]));
  const unknown: PersonRef = {
    id: UNKNOWN_PERSON,
    name: "someone unknown",
    colour: null,
    login: null,
  };
  const people: Record<string, PersonRef> = {};
  const shown = rows.slice(0, limit);
  const nextAfter = (list: typeof shown) => {
    const last = list.at(-1);
    return last ? afterCommit(last.stored, last.sha) : null;
  };
  const out = shown.map((r): CommitRow => {
    const p = bySignature.get(r.signature)?.ref ?? unknown;
    people[p.id] = p;
    return {
      sha: r.sha,
      at: r.at,
      landed: r.stored,
      offset: r.offset,
      personId: p.id,
      subject: r.subject,
      kind: r.kind,
      merge: (r.flags & 1) !== 0,
      mainline: r.mainline,
      files: r.files,
      added: index.lines ? r.added : null,
      removed: index.lines ? r.removed : null,
      scope: r.scope,
    };
  });
  return {
    link: ask.link,
    lines: index.lines,
    kinds: COMMIT_KINDS,
    all: index.commits,
    people,
    rows: out,
    next: rows.length > limit ? nextAfter(shown) : null,
    total,
  };
}

const ROLE_NUMBERS = ["code", "dependencies", "test", "docs", "ci"];

const CHANGES: CommitChange[] = ["added", "modified", "deleted", "renamed"];

export const COMMIT_FILES_SHOWN = 300;

export type IndexCommit = {
  sha: string;
  at: number;
  offset: number;
  person: PersonRef | null;
  subject: string;
  kind: string;
  scope: string | null;
  merge: boolean;
  mainline: boolean;
  added: number | null;
  removed: number | null;
  files: CommitFile[];
  filesTotal: number;
};

/** The range of stored shas a hex prefix covers, as the bounds to compare them with. */
export function shaRange(prefix: string): [string, string] {
  const p = prefix.toLowerCase();
  return [p.padEnd(Math.max(40, p.length + (p.length % 2)), "0"), p.padEnd(64, "f")];
}

/** One commit of a Stored Index by its sha or the start of one (7 to 64 hex characters): who made it, its files (the first 300) with their Role, how each changed and the other paths each lived at, its lines. "ambiguous" when the start names more than one, null when none. */
export async function indexCommit(
  db: Db,
  si: number,
  prefix: string,
): Promise<IndexCommit | "ambiguous" | null> {
  if (!isShaPrefix(prefix)) return null;
  const time = sql`(${indexCommits.at} + ${indexCommits.authorDelta})`;
  const rows = await db
    .select({
      sha: sql<string>`encode(${indexCommits.sha}, 'hex')`,
      at: sql<number>`${time}::bigint`.mapWith(Number),
      offset: indexCommits.offset,
      signature: indexCommits.signature,
      subject: indexCommits.subject,
      kind: indexCommits.kind,
      scope: indexCommits.scope,
      flags: indexCommits.flags,
      mainline: sql<boolean>`${onMainline(si)}`,
      files: indexCommits.files,
      changes: indexCommits.changes,
      added: indexCommitLines.added,
      removed: indexCommitLines.removed,
      lines: storedIndexes.lines,
    })
    .from(indexCommits)
    .innerJoin(storedIndexes, eq(storedIndexes.id, indexCommits.si))
    .leftJoin(
      indexCommitLines,
      and(eq(indexCommitLines.si, indexCommits.si), eq(indexCommitLines.sha, indexCommits.sha)),
    )
    .where(and(eq(indexCommits.si, si), shaStarts(prefix)))
    .limit(2);
  const found = rows.filter((r) => r.sha.startsWith(prefix.toLowerCase()));
  if (found.length > 1) return "ambiguous";
  const c = found[0];
  if (!c) return null;
  const ids = c.files.slice(0, COMMIT_FILES_SHOWN);
  const [people, files, lived] = await Promise.all([
    db
      .select({
        person: indexPeople.person,
        name: indexPeople.personName,
        colour: indexPeople.colour,
        login: indexPeople.login,
      })
      .from(indexPeople)
      .where(and(eq(indexPeople.si, si), eq(indexPeople.signature, c.signature))),
    ids.length === 0
      ? Promise.resolve([])
      : db
          .select({ file: indexFiles.file, path: indexFiles.path, role: indexFiles.role })
          .from(indexFiles)
          .where(and(eq(indexFiles.si, si), inArray(indexFiles.file, ids))),
    ids.length === 0
      ? Promise.resolve([])
      : db
          .select({ file: indexFilePaths.file, path: indexFilePaths.path })
          .from(indexFilePaths)
          .where(and(eq(indexFilePaths.si, si), inArray(indexFilePaths.file, ids))),
  ]);
  const who = people[0];
  const byId = new Map(files.map((f) => [f.file, f]));
  return {
    sha: c.sha,
    at: c.at,
    offset: c.offset,
    person:
      who && who.person !== null
        ? { id: who.person, name: who.name ?? "", colour: who.colour, login: who.login }
        : null,
    subject: c.subject,
    kind: COMMIT_KINDS[c.kind] ?? "other",
    scope: c.scope,
    merge: (c.flags & 1) !== 0,
    mainline: c.mainline,
    added: c.lines ? c.added : null,
    removed: c.lines ? c.removed : null,
    files: ids.flatMap((id, i) => {
      const f = byId.get(id);
      if (!f) return [];
      const was = lived.filter((l) => l.file === id && l.path !== f.path).map((l) => l.path);
      return [
        {
          path: f.path,
          role: ROLE_NUMBERS[f.role] ?? "code",
          change: CHANGES[c.changes[i] ?? 1] ?? "modified",
          ...(was.length ? { was } : {}),
        },
      ];
    }),
    filesTotal: c.files.length,
  };
}
