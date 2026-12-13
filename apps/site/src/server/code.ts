import "@tanstack/react-start/server-only";
import { and, eq, inArray } from "drizzle-orm";
import {
  rawBase,
  type BlameRange,
  type CodeBlame,
  type CodeLog,
  type CodePull,
  type CodeStory,
  type PullState,
} from "@commitscape/data";
import { schema } from "@commitscape/server";
import { withPack } from "./answers";
import { gitOf, NO_GIT } from "./git";
import { graphql, type GraphQL } from "./graphql";
import { SiteError } from "./http";
import type { Deps, Viewer } from "./repos";

const { pullRequests, storedIndexes } = schema;

const checked = (path: string) => {
  if (path.length > 1000 || path.includes("\0")) throw new SiteError(400, "That is not a path.");
  return path === "/" ? "" : path;
};

/** The story of a file or folder at HEAD for the Code window's header, from the engine service, with where its text can be read and the other paths a file had. */
export async function codeStory(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  asked: string,
): Promise<CodeStory> {
  const path = checked(asked);
  const { row, git } = await gitOf(deps, viewer, owner, name);
  const [made, [index]] = await Promise.all([
    withPack(deps.db, row.indexId, (pack) => deps.engine.story(pack, path), row.reportAt),
    deps.db
      .select({ head: storedIndexes.head })
      .from(storedIndexes)
      .where(eq(storedIndexes.id, row.indexId ?? 0)),
  ]);
  if (!made) throw new SiteError(404, NO_GIT);
  const head = index?.head ?? git.head;
  return { ...made.value, head, raw: row.isPrivate ? null : rawBase(row.owner, row.name, head) };
}

const STATES: Record<string, PullState> = { OPEN: "open", MERGED: "merged", CLOSED: "closed" };

/** One page of every commit that touched a file or folder at HEAD, newest first, merges left out: its lines there, its kind, and the pull request its subject names. */
export async function codeLog(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  asked: string,
  page: number,
): Promise<CodeLog> {
  const path = checked(asked);
  if (!Number.isInteger(page) || page < 1 || page > 100_000)
    throw new SiteError(400, "That is not a page.");
  const { row } = await gitOf(deps, viewer, owner, name);
  const made = await withPack(
    deps.db,
    row.indexId,
    (pack) => deps.engine.codeLog(pack, path, page),
    row.reportAt,
  );
  if (!made) throw new SiteError(404, NO_GIT);
  const log = made.value;
  const wantedPulls = [...new Set(log.commits.flatMap((c) => (c.pull ? [c.pull.number] : [])))];
  const pulls = new Map<number, CodePull>();
  if (wantedPulls.length > 0) {
    const rows = await deps.db
      .select({ number: pullRequests.number, title: pullRequests.title, state: pullRequests.state })
      .from(pullRequests)
      .where(and(eq(pullRequests.repoId, row.id), inArray(pullRequests.number, wantedPulls)));
    for (const r of rows)
      pulls.set(r.number, { number: r.number, title: r.title, state: STATES[r.state] ?? null });
  }
  return {
    ...log,
    commits: log.commits.map((c) =>
      c.pull ? { ...c, pull: pulls.get(c.pull.number) ?? c.pull } : c,
    ),
  };
}

const BLAME = `query Blame($owner: String!, $name: String!, $oid: GitObjectID!, $path: String!) { repository(owner: $owner, name: $name) { object(oid: $oid) { ... on Commit { blame(path: $path) { ranges { startingLine endingLine commit { oid committedDate messageHeadline author { name user { login } } } } } } } } }`;

type BlameAnswer = {
  repository: {
    object: {
      blame?: {
        ranges: {
          startingLine: number;
          endingLine: number;
          commit: {
            oid: string;
            committedDate: string;
            messageHeadline: string;
            author: { name: string | null; user: { login: string } | null } | null;
          };
        }[];
      };
    } | null;
  } | null;
};

const BLAME_TTL = 30 * 86_400;

/** Who last changed each line of a file at the HEAD of its last Build, as GitHub's blame tells it: runs of lines, each with its commit, who made it and when. Read with the viewer's own token, else the Site's for a public repository, and kept, as a commit's blame never changes. */
export async function codeBlame(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  asked: string,
): Promise<CodeBlame> {
  const path = checked(asked);
  if (path === "" || path.endsWith("/")) throw new SiteError(400, "Only a file has a blame.");
  const { row, git } = await gitOf(deps, viewer, owner, name);
  const [index] = await deps.db
    .select({ head: storedIndexes.head })
    .from(storedIndexes)
    .where(eq(storedIndexes.id, row.indexId ?? 0));
  const head = index?.head ?? git.head;
  const own = await viewer.token().catch(() => null);
  const gh: GraphQL = {
    api: deps.github.api,
    token: own ?? (row.isPrivate ? null : (deps.github.token ?? null)),
    fetcher: deps.github.fetcher,
    cache: own || row.isPrivate ? undefined : { db: deps.db, scope: "public" },
  };
  const answer = await graphql<BlameAnswer>(
    gh,
    BLAME,
    { owner: row.owner, name: row.name, oid: head, path },
    BLAME_TTL,
  );
  const blame = answer.repository?.object?.blame;
  if (!blame) throw new SiteError(404, "GitHub has no blame for this file at this commit.");
  const ranges: BlameRange[] = blame.ranges.map((r) => ({
    from: r.startingLine,
    to: r.endingLine,
    sha: r.commit.oid,
    at: Math.floor(Date.parse(r.commit.committedDate) / 1000),
    subject: r.commit.messageHeadline,
    person: {
      name: r.commit.author?.name ?? r.commit.author?.user?.login ?? "Someone",
      login: r.commit.author?.user?.login ?? null,
    },
  }));
  return { path, head, ranges };
}
