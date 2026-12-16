import { eq, sql } from "drizzle-orm";
import { labelsOf, now, schema, type Db } from "@commitscape/server";
import { GitHubError, graphql, type GitHubApi } from "./github";
import { loginOf } from "./pulls";

const { issues, repositories } = schema;

const PAGE = 100;
export const RESERVE = 1000;

export type IssueNode = {
  number: number;
  title: string;
  state: string;
  stateReason?: string | null;
  createdAt: string;
  closedAt: string | null;
  updatedAt: string;
  author: { __typename?: string; login: string } | null;
  labels?: { nodes: { name: string; color: string }[] } | null;
  comments?: { totalCount: number } | null;
};
type Page = {
  rateLimit?: { remaining: number } | null;
  repository: {
    issues: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: IssueNode[] };
  } | null;
};

const QUERY = `query($owner: String!, $name: String!, $after: String, $first: Int!) {
  rateLimit { remaining }
  repository(owner: $owner, name: $name) {
    issues(first: $first, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number title state stateReason createdAt closedAt updatedAt
        author { __typename login }
        labels(first: 20) { nodes { name color } }
        comments { totalCount }
      }
    }
  }
}`;

const seconds = (iso: string) => Math.floor(Date.parse(iso) / 1000);

/** An issue as its row keeps it, from one GraphQL node. */
export function issueRow(repoId: string, n: IssueNode): typeof issues.$inferInsert {
  return {
    repoId,
    number: n.number,
    author: loginOf(n.author),
    state: n.state === "OPEN" ? "open" : "closed",
    reason: n.stateReason ? n.stateReason.toLowerCase() : null,
    title: n.title.slice(0, 300),
    labels: labelsOf(n.labels?.nodes),
    createdAt: seconds(n.createdAt),
    closedAt: n.closedAt ? seconds(n.closedAt) : null,
    updatedAt: seconds(n.updatedAt),
    comments: n.comments?.totalCount ?? null,
  };
}

const UPDATED = Object.fromEntries(
  (
    [
      ["author", "author"],
      ["state", "state"],
      ["reason", "reason"],
      ["title", "title"],
      ["labels", "labels"],
      ["closedAt", "closed_at"],
      ["updatedAt", "updated_at"],
      ["comments", "comments"],
    ] as const
  ).map(([key, column]) => [key, sql.raw(`excluded.${column}`)]),
);

export type IssuesOutcome = {
  pages: number;
  issues: number;
  done: boolean;
  spent: boolean;
  seconds: number;
};

/** Reads a repository's issues into Postgres, a hundred a request, newest update first: the first read pages through them all and can stop at its time limit, or when the token has less than `RESERVE` of its hourly allowance left, and go on later; later reads stop at the last issue read. */
export async function readIssues(
  db: Db,
  gh: GitHubApi,
  repoId: string,
  owner: string,
  name: string,
  deadline: number,
): Promise<IssuesOutcome> {
  const started = Date.now();
  const [row] = await db
    .select({
      at: repositories.issuesAt,
      cursor: repositories.issuesCursor,
      mark: repositories.issuesMark,
    })
    .from(repositories)
    .where(eq(repositories.id, repoId));
  const since = row?.at ?? null;
  const whole = since === null;
  let after: string | null = whole ? (row?.cursor ?? null) : null;
  let mark: string | null = whole && after ? (row?.mark ?? null) : null;
  let newest: string | null = null;
  let pages = 0;
  let read = 0;
  const outcome = (done: boolean, spent = false): IssuesOutcome => ({
    pages,
    issues: read,
    done,
    spent,
    seconds: (Date.now() - started) / 1000,
  });
  for (;;) {
    if (Date.now() > deadline) return outcome(false);
    const resumed = pages === 0 && after !== null;
    const data: Page | "restart" = await graphql<Page>(gh, QUERY, {
      owner,
      name,
      after,
      first: PAGE,
    }).catch((e: unknown) => {
      if (resumed && e instanceof GitHubError && e.status === 422) return "restart";
      throw e;
    });
    if (data === "restart") {
      after = null;
      mark = null;
      continue;
    }
    const list = data.repository?.issues;
    if (!list) break;
    pages++;
    const fresh = list.nodes.filter((n) => !since || n.updatedAt > since);
    newest ??= list.nodes[0]?.updatedAt ?? null;
    if (whole) mark ??= newest;
    const more = fresh.length === list.nodes.length && list.pageInfo.hasNextPage;
    const next = more ? list.pageInfo.endCursor : null;
    await db.transaction(async (tx) => {
      if (fresh.length > 0)
        await tx
          .insert(issues)
          .values(fresh.map((n) => issueRow(repoId, n)))
          .onConflictDoUpdate({ target: [issues.repoId, issues.number], set: UPDATED });
      if (whole && more)
        await tx
          .update(repositories)
          .set({ issuesCursor: next, issuesMark: mark })
          .where(eq(repositories.id, repoId));
    });
    read += fresh.length;
    if (!more) break;
    after = next;
    if ((data.rateLimit?.remaining ?? Infinity) < RESERVE) return outcome(false, true);
  }
  await db
    .update(repositories)
    .set({
      issuesAt: whole ? (mark ?? newest) : (newest ?? since),
      issuesReadAt: now(),
      issuesCursor: null,
      issuesMark: null,
    })
    .where(eq(repositories.id, repoId));
  return outcome(true);
}
