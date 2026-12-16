import { and, eq, lt, sql } from "drizzle-orm";
import { now, schema, type Db } from "@commitscape/server";
import { rest, type GitHubApi } from "./github";
import { RESERVE } from "./issues";
import { loginOf } from "./pulls";

const { repositories, reviewComments } = schema;

const PAGE = 100;
export const COMMENT_PAGES = 30;
export const KEPT_SECONDS = 365 * 86_400;

export type CommentNode = {
  id: number;
  path: string | null;
  created_at: string;
  updated_at: string;
  pull_request_url?: string | null;
  user: { login: string; type?: string } | null;
};

export type CommentsOutcome = {
  pages: number;
  comments: number;
  done: boolean;
  spent: boolean;
};

/** A review comment as its row keeps it: the file, who wrote it, when, and the pull request's number; null for one on no file. */
export function commentRow(
  repoId: string,
  c: CommentNode,
): typeof reviewComments.$inferInsert | null {
  if (!c.path) return null;
  const number = Number(/\/pulls\/(\d+)$/.exec(c.pull_request_url ?? "")?.[1] ?? Number.NaN);
  return {
    repoId,
    id: c.id,
    number: Number.isInteger(number) ? number : null,
    path: c.path.slice(0, 1000),
    author: loginOf(
      c.user ? { login: c.user.login, __typename: c.user.type === "Bot" ? "Bot" : "User" } : null,
    ),
    createdAt: Math.floor(Date.parse(c.created_at) / 1000),
  };
}

/** Reads a repository's review comments of the last year into Postgres, oldest change first, a hundred a request and at most `COMMENT_PAGES` requests a run; each page moves the mark it goes on from, so a run cut short by the cap or by the token's allowance running under `RESERVE` goes on later. Comments older than a year are dropped. */
export async function readReviewComments(
  db: Db,
  gh: GitHubApi,
  repoId: string,
  owner: string,
  name: string,
  deadline: number,
  at: number = now(),
): Promise<CommentsOutcome> {
  const [row] = await db
    .select({ mark: repositories.reviewCommentsAt })
    .from(repositories)
    .where(eq(repositories.id, repoId));
  const floor = new Date((at - KEPT_SECONDS) * 1000).toISOString();
  const since = row?.mark && row.mark > floor ? row.mark : floor;
  let pages = 0;
  let comments = 0;
  const outcome = (done: boolean, spent = false): CommentsOutcome => ({
    pages,
    comments,
    done,
    spent,
  });
  await db
    .delete(reviewComments)
    .where(and(eq(reviewComments.repoId, repoId), lt(reviewComments.createdAt, at - KEPT_SECONDS)));
  for (let page = 1; page <= COMMENT_PAGES; page++) {
    if (Date.now() > deadline) return outcome(false);
    const got = await rest<CommentNode[]>(
      gh,
      `/repos/${owner}/${name}/pulls/comments?sort=updated&direction=asc&since=${encodeURIComponent(since)}&per_page=${PAGE}&page=${page}`,
    );
    const list = Array.isArray(got.body) ? got.body : [];
    pages++;
    const rows = list.flatMap((c) => {
      const r = commentRow(repoId, c);
      return r && r.createdAt >= at - KEPT_SECONDS ? [r] : [];
    });
    const mark = list.at(-1)?.updated_at ?? null;
    await db.transaction(async (tx) => {
      if (rows.length > 0)
        await tx
          .insert(reviewComments)
          .values(rows)
          .onConflictDoUpdate({
            target: [reviewComments.repoId, reviewComments.id],
            set: {
              path: sql.raw("excluded.path"),
              author: sql.raw("excluded.author"),
              number: sql.raw("excluded.number"),
            },
          });
      await tx
        .update(repositories)
        .set({ reviewCommentsReadAt: at, ...(mark ? { reviewCommentsAt: mark } : {}) })
        .where(eq(repositories.id, repoId));
    });
    comments += rows.length;
    if (list.length < PAGE) return outcome(true);
    if (got.remaining !== null && got.remaining < RESERVE) return outcome(false, true);
  }
  return outcome(false);
}
