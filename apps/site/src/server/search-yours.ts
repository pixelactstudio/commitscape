import "@tanstack/react-start/server-only";
import { inArray, sql, type SQL } from "drizzle-orm";
import {
  isGathering,
  key,
  type Dependencies,
  type SearchGroup,
  type SearchKind,
  type SearchRow,
  type Searched,
} from "@commitscape/data";
import { schema, shaRange, type Db } from "@commitscape/server";
import type { DashboardRepo } from "./dashboard";
import { fileList, type FileList, type Named } from "./file-lists";
import { unlistedAmong } from "./people";
import { rowsOf } from "./pulls";

const {
  githubReleases,
  indexCommits,
  indexFiles,
  indexFolders,
  indexPeople,
  pullRequests,
  repoBranches,
  repoPeople,
  repositories,
  repoTags,
} = schema;

export const SEARCHED_REPOS = 60;
const GROUP_ROWS = 5;
const KIND_ROWS = 25;
const NAMES_COMPARED = 4000;
const KIND_MS = 1500;
const SEARCH_MS = 3000;
const DEPS = key("/api/deps", {});
const LISTS_SEARCHED = 8;

export const NAME_KINDS: readonly SearchKind[] = [
  "repository",
  "pull",
  "person",
  "branch",
  "release",
];

export const CONTENT_KINDS: readonly SearchKind[] = ["file", "commit", "package"];

export type SearchAsk = { q: string; kind?: SearchKind; repo?: string };

export type SearchRepo = Pick<
  DashboardRepo,
  | "id"
  | "owner"
  | "name"
  | "private"
  | "description"
  | "language"
  | "stars"
  | "builtAt"
  | "viewedAt"
  | "pinned"
  | "left"
  | "gone"
>;

type Where = {
  ids: string[];
  words: string[];
  limit: number;
  all: ReadonlyMap<string, SearchRepo>;
};

const escaped = (word: string) => word.replace(/[\\%_]/g, (c) => `\\${c}`);
const holds = (column: string, words: readonly string[]): SQL =>
  sql.join(
    words.map((w) => sql`${sql.raw(column)} ilike ${`%${escaped(w)}%`}`),
    sql` and `,
  );
const starts = (column: string, words: readonly string[]): SQL =>
  sql`(${sql.raw(column)} ilike ${`${escaped(words[0] ?? "")}%`})`;
const list = (ids: readonly string[]) => sql`${sql.param([...ids])}::text[]`;

/** Words of a search, eight at most, without the mark that names a kind. */
export function wordsOf(q: string): string[] {
  return q
    .trim()
    .replace(/^[#@/]/, "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 8);
}

const named = (all: Where["all"], id: string) => {
  const r = all.get(id);
  return { repo: r ? `${r.owner}/${r.name}` : id, private: r?.private ?? false };
};

function repositoryRows({ all, ids, words, limit }: Where): SearchRow[] {
  const inScope = new Set(ids);
  return [...all.values()]
    .filter((r) => inScope.has(r.id) && words.every((w) => r.id.includes(w)))
    .sort(
      (a, b) =>
        Number(b.name.toLowerCase().startsWith(words[0] ?? "")) -
          Number(a.name.toLowerCase().startsWith(words[0] ?? "")) ||
        (b.viewedAt ?? 0) - (a.viewedAt ?? 0) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, limit)
    .map((r) => ({
      ...named(all, r.id),
      kind: "repository",
      description: r.description,
      language: r.language,
      stars: r.stars,
      ready: r.builtAt !== null,
    }));
}

async function pullRows(db: Db, { ids, words, limit, all }: Where): Promise<SearchRow[]> {
  const number = words.length === 1 && /^\d{1,9}$/.test(words[0] ?? "") ? Number(words[0]) : null;
  const rows = rowsOf<{
    id: string;
    number: number;
    title: string;
    state: string;
    author: string | null;
    at: number | string;
  }>(
    await db.execute(sql`
      select repo_id as id, number, title, state, author, coalesce(merged_at, closed_at, created_at) as at
      from ${pullRequests}
      where repo_id = any(${list(ids)}) and (${holds("title", words)}${number === null ? sql`` : sql` or number = ${number}`})
      order by ${number === null ? sql`` : sql`(number = ${number}) desc, `}(state = 'OPEN') desc, updated_at desc, repo_id, number
      limit ${limit}`),
  );
  return rows.map((p) => ({
    ...named(all, p.id),
    kind: "pull",
    number: p.number,
    title: p.title,
    state: p.state === "OPEN" ? "open" : p.state === "MERGED" ? "merged" : "closed",
    author: p.author,
    at: Number(p.at),
  }));
}

async function personRows(db: Db, { ids, words, limit, all }: Where): Promise<SearchRow[]> {
  const rows = rowsOf<{
    id: string;
    login: string | null;
    name: string;
    person: number;
    commits: number;
    repos: number;
  }>(
    await db.execute(sql`
      select (array_agg(rp.repo_id order by rp.commits desc))[1] as id, max(rp.login) as login,
        (array_agg(rp.name order by rp.commits desc))[1] as name,
        (array_agg(rp.person_id order by rp.commits desc))[1] as person,
        sum(rp.commits)::int as commits, count(distinct rp.repo_id)::int as repos
      from ${repoPeople} rp join ${repositories} r on r.id = rp.repo_id and r.report_key = rp.report_key
      where rp.repo_id = any(${list(ids)}) and (${holds("coalesce(rp.login, '') || ' ' || rp.name", words)})
      group by coalesce(lower(rp.login), rp.name)
      order by bool_or(${starts("rp.login", words)}) desc nulls last, bool_or(${starts("rp.name", words)}) desc, sum(rp.commits) desc
      limit ${limit}`),
  );
  const out = await unlistedAmong(
    { db },
    rows.flatMap((r) => (r.login ? [r.login] : [])),
  );
  return rows
    .filter((r) => !r.login || !out.has(r.login.toLowerCase()))
    .map((r) => ({
      ...named(all, r.id),
      kind: "person",
      login: r.login,
      name: r.name,
      personId: r.person,
      commits: r.commits,
      repositories: r.repos,
    }));
}

async function branchRows(db: Db, { ids, words, limit, all }: Where): Promise<SearchRow[]> {
  const rows = rowsOf<{
    id: string;
    name: string;
    login: string | null;
    author: string;
    at: number | string;
  }>(
    await db.execute(sql`
      select repo_id as id, name, login, author, at from ${repoBranches}
      where repo_id = any(${list(ids)}) and (${holds("name", words)})
      order by ${starts("name", words)} desc, at desc limit ${limit}`),
  );
  return rows.map((b) => ({
    ...named(all, b.id),
    kind: "branch",
    name: b.name,
    login: b.login,
    author: b.author,
    at: Number(b.at),
  }));
}

async function releaseRows(db: Db, { ids, words, limit, all }: Where): Promise<SearchRow[]> {
  const rows = rowsOf<{
    id: string;
    tag: string;
    name: string | null;
    at: number | string | null;
  }>(
    await db.execute(sql`
      select coalesce(g.repo_id, t.repo_id) as id, coalesce(g.tag, t.name) as tag, g.name, coalesce(g.published_at, t.at) as at
      from (select * from ${githubReleases} where repo_id = any(${list(ids)})) g
      full join (select * from ${repoTags} where repo_id = any(${list(ids)})) t on t.repo_id = g.repo_id and t.name = g.tag
      where ${holds("coalesce(g.tag, t.name) || ' ' || coalesce(g.name, '')", words)}
      order by at desc nulls last, tag limit ${limit}`),
  );
  return rows.map((r) => ({
    ...named(all, r.id),
    kind: "release",
    tag: r.tag,
    name: r.name,
    at: r.at === null ? null : Number(r.at),
  }));
}

type FileHit = { id: string; path: string; folder: boolean };

const isAscii = (word: string) => Buffer.byteLength(word) === word.length;

const inPath = (column: string, match: (column: string) => SQL, ascii: boolean): SQL =>
  ascii
    ? sql`case when octet_length(${sql.raw(column)}) = length(${sql.raw(column)}) then ${match(`${column} collate "C"`)} else ${match(column)} end`
    : match(column);

async function filesByQuery(db: Db, { ids, words, limit }: Where): Promise<FileHit[]> {
  const ascii = words.every(isAscii);
  const found = (column: string) => inPath(column, (c) => holds(c, words), ascii);
  const base = `split_part(path, '/', -1)`;
  return rowsOf<FileHit>(
    await db.execute(sql`
      select id, path, folder from (
        select r.id, f.path, false as folder, f.last
        from ${repositories} r join ${indexFiles} f on f.si = r.index_id and f.alive
        where r.id = any(${list(ids)}) and (${found("f.path")})
        union all
        select r.id, d.path, true, null from ${repositories} r join ${indexFolders} d on d.si = r.index_id and d.path <> ''
        where r.id = any(${list(ids)}) and (${found("d.path")})
          and exists (select 1 from ${indexFiles} f where f.si = d.si and f.folder = d.id and f.alive)
      ) x
      order by (${inPath(base, (c) => starts(c, words), ascii)}) desc,
        (${inPath(base, (c) => holds(c, words.slice(-1)), ascii)}) desc, folder desc, length(path), path, id
      limit ${limit}`),
  );
}

type Ranked = Named & { rank: number };

function best(from: FileList, words: readonly string[], limit: number): Ranked[] {
  const [first = ""] = words;
  const last = words.at(-1) ?? "";
  const ranks: Ranked[][] = Array.from({ length: 8 }, () => []);
  for (const [folder, entries] of [from.folders, from.files].entries()) {
    for (const entry of entries) {
      if (!words.every((w) => entry.low.includes(w))) continue;
      const rank =
        (entry.base.startsWith(first) ? 0 : 4) + (entry.base.includes(last) ? 0 : 2) + folder;
      const same = ranks[rank];
      if (same && same.length < limit) same.push({ ...entry, rank });
      if (folder === 1 && (ranks[0]?.length ?? 0) + (ranks[1]?.length ?? 0) >= limit) break;
    }
  }
  return ranks.flat().slice(0, limit);
}

/** The files `filesByQuery` finds, from the lists kept in memory; null when one is not there, or a word is not of ASCII letters, which only the database folds as it does the paths. */
async function filesByList(
  db: Db,
  { ids, words, limit }: Where,
  lists: Db,
): Promise<FileHit[] | null> {
  if (ids.length > LISTS_SEARCHED || !words.every(isAscii)) return null;
  const rows = await db
    .select({ id: repositories.id, si: repositories.indexId })
    .from(repositories)
    .where(inArray(repositories.id, ids));
  const read = rows.flatMap((r) =>
    r.si === null ? [] : [{ id: r.id, held: fileList(lists, r.si) }],
  );
  if (read.some((r) => r.held === null)) return null;
  const hits = read.flatMap(({ id, held }) =>
    held ? best(held, words, limit).map((hit) => ({ id, ...hit })) : [],
  );
  const shown = (hit: (typeof hits)[number]) => ({
    id: hit.id,
    path: hit.path,
    folder: hit.rank % 2 === 0,
  });
  if (new Set(hits.map((h) => h.id)).size < 2) return hits.map(shown);
  const ordered = rowsOf<{ n: number }>(
    await db.execute(sql`
      select n::int as n from unnest(${sql.param(hits.map((h) => h.id))}::text[], ${sql.param(hits.map((h) => h.path))}::text[], ${sql.param(hits.map((h) => h.rank))}::int[])
        with ordinality as c(id, path, rank, n)
      order by rank, length(path), path, id limit ${limit}`),
  );
  return ordered.flatMap(({ n }) => {
    const hit = hits[n - 1];
    return hit ? [shown(hit)] : [];
  });
}

async function fileRows(db: Db, where: Where, lists: Db): Promise<SearchRow[]> {
  const rows = (await filesByList(db, where, lists)) ?? (await filesByQuery(db, where));
  return rows.map((f) => ({
    ...named(where.all, f.id),
    kind: "file",
    path: f.path,
    folder: f.folder,
  }));
}

/** The commits a search finds, read from each repository's newest back so that a common word stops at the first few; a rare one reads them all, within the search's time. */
export function commitsFound({ ids, words, limit }: Pick<Where, "ids" | "words" | "limit">): SQL {
  const sha = words.length === 1 && /^[0-9a-f]{7,40}$/.test(words[0] ?? "") ? words[0] : null;
  const [low, high] = shaRange(sha ?? "");
  return sql`
      select r.id, encode(c.sha, 'hex') as sha, c.subject, coalesce(p.person_name, p.name) as author, c.at
      from ${repositories} r
      cross join lateral (
        select x.si, x.sha, x.subject, x.signature, x.at from ${indexCommits} x
        where x.si = r.index_id and (x.flags & 1) = 0
          and ${sha ? sql`x.sha between decode(${low}, 'hex') and decode(${high}, 'hex')` : sql`(${holds("x.subject", words)})`}
        order by x.at desc limit ${limit}
      ) c
      left join ${indexPeople} p on p.si = c.si and p.signature = c.signature
      where r.id = any(${list(ids)})
      order by c.at desc limit ${limit}`;
}

async function commitRows(db: Db, where: Where): Promise<SearchRow[]> {
  const rows = rowsOf<{
    id: string;
    sha: string;
    subject: string;
    author: string | null;
    at: number | string;
  }>(await db.execute(commitsFound(where)));
  return rows.map((c) => ({
    ...named(where.all, c.id),
    kind: "commit",
    sha: c.sha,
    subject: c.subject,
    author: c.author ?? "",
    at: Number(c.at),
  }));
}

export type AskDeps = (id: string, key: string) => Promise<unknown>;

async function packageRows(ask: AskDeps, { ids, words, limit, all }: Where): Promise<SearchRow[]> {
  if (ids.length !== 1) return [];
  const id = ids[0] ?? "";
  const answer = await ask(id, DEPS).catch(() => null);
  if (!answer || isGathering(answer)) return [];
  return ((answer as Dependencies).packages ?? [])
    .filter((p) => words.every((w) => p.name.toLowerCase().includes(w)))
    .sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((p) => ({
      ...named(all, id),
      kind: "package",
      name: p.name,
      ecosystem: p.ecosystem,
      version: p.resolved ?? p.wanted,
    }));
}

/** How many letters must be added, dropped, changed or swapped with the next one to make one word of another, up to `most`; more than that is `most + 1`. */
export function apart(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let older: number[] = [];
  let old = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min((old[j] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (old[j - 1] ?? 0) + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        best = Math.min(best, (older[j - 2] ?? 0) + 1);
      row.push(best);
    }
    if (Math.min(...row) > most) return most + 1;
    older = old;
    old = row;
  }
  return Math.min(old[b.length] ?? 0, most + 1);
}

/** The name nearest to what was typed among some, when a letter or two apart; null when none is that near. */
export function closest(q: string, names: readonly string[]): string | null {
  const typed = q.toLowerCase();
  if (typed.length < 3) return null;
  const most = typed.length < 6 ? 1 : 2;
  let best: { name: string; by: number } | null = null;
  for (const name of names) {
    const by = apart(typed, name.toLowerCase(), most);
    if (by > 0 && by <= most && by < (best?.by ?? most + 1)) best = { name, by };
  }
  return best?.name ?? null;
}

async function nearest(db: Db, { ids, all }: Where, q: string): Promise<string | null> {
  const people = rowsOf<{ login: string }>(
    await db.execute(sql`
      select login from ${repoPeople} where repo_id = any(${list(ids)}) and login is not null
      group by login order by sum(commits) desc limit ${NAMES_COMPARED}`),
  );
  const out = await unlistedAmong(
    { db },
    people.map((p) => p.login),
  );
  return closest(q, [
    ...ids.flatMap((id) => (all.has(id) ? [all.get(id)?.name ?? ""] : [])),
    ...people.flatMap((p) => (out.has(p.login.toLowerCase()) ? [] : [p.login])),
  ]);
}

const STOPPED = "57014";

/** Whether the database stopped a query for taking longer than it was given. */
export const stopped = (e: unknown): boolean =>
  e instanceof Error && ((e as { code?: unknown }).code === STOPPED || stopped(e.cause));

type Asking = <T>(query: (db: Db) => Promise<T>) => Promise<T | "late">;

/** Runs a search's queries one after another on one connection, each for so long at most and all of them within the search's time; one that is stopped, or whose turn comes after that time or after the asker left, is late. */
function withinTime<T>(
  db: Db,
  time: SearchTime,
  search: (asking: Asking) => Promise<T>,
): Promise<T> {
  const ends = performance.now() + time.search;
  return db.transaction((tx) =>
    search(async (query) => {
      const left = Math.floor(Math.min(time.kind, ends - performance.now()));
      if (left < 1 || time.signal?.aborted) return "late";
      try {
        return await tx.transaction(async (one) => {
          await one.execute(sql`select set_config('statement_timeout', ${String(left)}, true)`);
          return query(one);
        });
      } catch (e) {
        if (stopped(e)) return "late";
        throw e;
      }
    }),
  );
}

export type SearchTime = { kind: number; search: number; signal?: AbortSignal };

/** Searches the repositories a person can open, all of them at once or one: names first (`names`), or files, commits and packages. With nothing typed it gives the repositories they opened last. What it may search is only what `repos` lists, so nothing they cannot open is ever found or counted. It takes one connection and a few seconds at most: the kinds it could not finish are named in `late`, never passed off as nothing found. */
export async function searchYours(
  db: Db,
  repos: readonly SearchRepo[],
  ask: SearchAsk,
  kinds: readonly SearchKind[],
  read: AskDeps,
  time: Partial<SearchTime> = {},
): Promise<Searched> {
  const all = new Map(repos.filter((r) => !r.gone).map((r) => [r.id, r]));
  const words = wordsOf(ask.q);
  const one = ask.repo?.toLowerCase();
  const nearby = [...all.values()].sort(
    (a, b) =>
      Number(a.left) - Number(b.left) ||
      Number(b.pinned) - Number(a.pinned) ||
      (b.viewedAt ?? 0) - (a.viewedAt ?? 0),
  );
  const ids = one ? (all.has(one) ? [one] : []) : nearby.map((r) => r.id).slice(0, SEARCHED_REPOS);
  const none: Searched = { q: ask.q, repositories: ids.length, groups: [], late: [], close: null };
  if (words.length === 0) {
    const last = nearby
      .filter((r) => r.viewedAt !== null)
      .sort((a, b) => (b.viewedAt ?? 0) - (a.viewedAt ?? 0));
    const rows = repositoryRows({
      ids: last.slice(0, GROUP_ROWS).map((r) => r.id),
      words,
      limit: GROUP_ROWS,
      all,
    });
    return {
      ...none,
      groups:
        rows.length > 0 && kinds.includes("repository")
          ? [{ kind: "repository", rows, more: last.length > GROUP_ROWS }]
          : [],
    };
  }
  if (ids.length === 0) return none;
  const wanted = ask.kind ? kinds.filter((k) => k === ask.kind) : kinds;
  const shown = ask.kind ? KIND_ROWS : GROUP_ROWS;
  const where: Where = { ids, words, limit: shown + 1, all };
  const kept: Partial<Record<SearchKind, () => Promise<SearchRow[]> | SearchRow[]>> = {
    repository: () => repositoryRows(one ? where : { ...where, ids: nearby.map((r) => r.id) }),
    package: () => (one ? packageRows(read, where) : []),
  };
  const asked: Partial<Record<SearchKind, (db: Db, where: Where) => Promise<SearchRow[]>>> = {
    pull: pullRows,
    person: personRows,
    branch: branchRows,
    release: releaseRows,
    file: (one, asked) => fileRows(one, asked, db),
    commit: commitRows,
  };
  const found = new Map<SearchKind, SearchRow[]>();
  for (const kind of wanted) {
    const rows = kept[kind];
    if (rows) found.set(kind, await rows());
  }
  const late: SearchKind[] = [];
  let close: string | null = null;
  const any = () => [...found.values()].some((rows) => rows.length > 0);
  if (wanted.some((k) => asked[k]) || !any())
    await withinTime(db, { kind: KIND_MS, search: SEARCH_MS, ...time }, async (asking) => {
      for (const kind of wanted) {
        const rows = asked[kind];
        if (!rows) continue;
        const answer = await asking((one) => rows(one, where));
        if (answer === "late") late.push(kind);
        else found.set(kind, answer);
      }
      if (any() || late.length > 0 || !kinds.includes("repository")) return;
      const near = await asking((one) => nearest(one, where, words.join(" ")));
      close = near === "late" ? null : near;
    });
  const groups = wanted.flatMap((kind): SearchGroup[] => {
    const rows = found.get(kind) ?? [];
    return rows.length > 0 ? [{ kind, rows: rows.slice(0, shown), more: rows.length > shown }] : [];
  });
  return { ...none, groups, late, close };
}
