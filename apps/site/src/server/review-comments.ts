import "@tanstack/react-start/server-only";
import { sql, type SQL } from "drizzle-orm";
import type { FileReviewers, ReviewedFiles } from "@commitscape/data";
import { now, schema, scoped } from "@commitscape/server";
import { keptOf } from "./shelf";
import { rowsOf } from "./pulls";
import { readable, type Deps, type Viewer } from "./repos";

const { pullRequests, reviewComments } = schema;

export const REVIEWS_YEAR = 365 * 86_400;
const REVIEWERS_SHOWN = 10;
const FILES_SHOWN = 12;

const escaped = (word: string) => word.replace(/[\\%_]/g, (c) => `\\${c}`);

const theirs = (repoId: string, since: number, extra: SQL) => sql`
  from ${reviewComments} c left join ${pullRequests} p on p.repo_id = c.repo_id and p.number = c.number
  where c.repo_id = ${repoId} and c.created_at >= ${since} and c.author is not null
    and right(c.author, 5) <> '[bot]' and (p.author is null or p.author <> c.author) and ${extra}`;

type Counted = {
  key: string;
  comments: number | string;
  pulls: number | string;
  last_at: number | string;
};

const counted = (r: Counted) => ({
  comments: Number(r.comments),
  pulls: Number(r.pulls),
  lastAt: Number(r.last_at),
});

/** The people who left review comments on a file, or on any file under a folder ending in "/", over the last year: the most first, a pull request's author on their own left out, bots too. */
export async function fileReviewers(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  path: string,
  at: number = now(),
): Promise<FileReviewers> {
  const row = await readable(deps, viewer, owner, name);
  const read = row.reviewCommentsReadAt !== null;
  return keptOf("file reviewers", row.id, [path, read], async () => {
    const own = scoped(deps.db, [row.id]);
    const since = at - REVIEWS_YEAR;
    const where = path.endsWith("/")
      ? sql`c.path like ${`${escaped(path)}%`}`
      : sql`c.path = ${path}`;
    const rows = rowsOf<Counted>(
      await own.execute(sql`
      select c.author as key, count(*)::int as comments, count(distinct c.number)::int as pulls, max(c.created_at) as last_at
      ${theirs(row.id, since, where)}
      group by 1 order by 2 desc, 1 limit ${REVIEWERS_SHOWN}`),
    );
    return {
      path,
      since,
      read,
      reviewers: rows.map((r) => ({ login: r.key, ...counted(r) })),
    };
  });
}

/** The files a GitHub login left review comments on over the last year, on other people's pull requests, the most first. */
export async function reviewedFiles(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  login: string,
  at: number = now(),
): Promise<ReviewedFiles> {
  const row = await readable(deps, viewer, owner, name);
  const read = row.reviewCommentsReadAt !== null;
  return keptOf("reviewed files", row.id, [login, read], async () => {
    const own = scoped(deps.db, [row.id]);
    const since = at - REVIEWS_YEAR;
    const who = login.trim().replace(/^@/, "").toLowerCase();
    const rows = rowsOf<Counted>(
      await own.execute(sql`
      select c.path as key, count(*)::int as comments, count(distinct c.number)::int as pulls, max(c.created_at) as last_at
      ${theirs(row.id, since, sql`c.author = ${who}`)}
      group by 1 order by 2 desc, 1 limit ${FILES_SHOWN}`),
    );
    return {
      login: who,
      since,
      read,
      files: rows.map((r) => ({ path: r.key, ...counted(r) })),
    };
  });
}
