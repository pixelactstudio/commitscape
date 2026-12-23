import "@tanstack/react-start/server-only";
import { and, eq } from "drizzle-orm";
import type { CheckRun, PullLive } from "@commitscape/data";
import {
  ASKED_FIELDS,
  askedOf,
  cachedGet,
  CHECK_CONTEXTS,
  checkCountsOf,
  now,
  schema,
  type AskedOf,
  type CheckContexts,
} from "@commitscape/server";
import { apiOf, GITHUB_TTL } from "./github";
import { graphql } from "./graphql";
import { SiteError } from "./http";
import { readable, type Deps, type Viewer } from "./repos";

const { pullRequests } = schema;

type Context = {
  __typename?: string;
  name?: string;
  status?: string;
  conclusion?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  detailsUrl?: string | null;
  context?: string;
  state?: string;
  createdAt?: string | null;
  targetUrl?: string | null;
};

type Answer = {
  repository: {
    pullRequest:
      | (AskedOf & {
          mergeable?: string | null;
          closingIssuesReferences?: {
            nodes?:
              | ({
                  number: number;
                  title: string;
                  createdAt: string;
                  participants?: { totalCount: number } | null;
                } | null)[]
              | null;
          } | null;
          head?: {
            nodes?:
              | ({
                  commit: {
                    statusCheckRollup?: {
                      list?: { nodes?: (Context | null)[] | null } | null;
                      contexts?: CheckContexts;
                    } | null;
                  };
                } | null)[]
              | null;
          } | null;
        })
      | null;
  } | null;
};

const QUERY = `query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { pullRequest(number: $number) {
    mergeable
    ${ASKED_FIELDS}
    closingIssuesReferences(first: 5) { nodes { number title createdAt participants { totalCount } } }
    head: commits(last: 1) { nodes { commit { statusCheckRollup {
      ${CHECK_CONTEXTS}
      list: contexts(first: 100) { nodes {
        __typename
        ... on CheckRun { name status conclusion startedAt completedAt detailsUrl }
        ... on StatusContext { context state createdAt targetUrl }
      } }
    } } } }
  } }
}`;

const seconds = (iso: string | null | undefined): number | null => {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(at) ? Math.floor(at / 1000) : null;
};

const PASSED = new Set(["SUCCESS", "COMPLETED"]);
const SKIPPED = new Set(["SKIPPED", "NEUTRAL", "STALE"]);
const RUNNING = new Set(["PENDING", "EXPECTED"]);

const stateOf = (state: string): CheckRun["state"] =>
  PASSED.has(state)
    ? "passed"
    : SKIPPED.has(state)
      ? "skipped"
      : RUNNING.has(state)
        ? "running"
        : "failed";

function runOf(c: Context): CheckRun {
  if (c.__typename === "StatusContext")
    return {
      name: c.context ?? "",
      state: stateOf(c.state ?? "PENDING"),
      startedAt: seconds(c.createdAt),
      finishedAt: null,
      url: c.targetUrl ?? null,
    };
  return {
    name: c.name ?? "",
    state: c.status === "COMPLETED" ? stateOf(c.conclusion ?? "NEUTRAL") : "running",
    startedAt: seconds(c.startedAt),
    finishedAt: seconds(c.completedAt),
    url: c.detailsUrl ?? null,
  };
}

/** What only GitHub knows of a pull request right now, asked with the signed-in person's own token: its checks one by one, who is asked for a review, whether it merges cleanly, how many commits its base is ahead, and the issues it closes. Nothing is read for someone who is not signed in. */
export async function pullLive(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  number: number,
): Promise<PullLive> {
  const row = await readable(deps, viewer, owner, name);
  const [pull] = await deps.db
    .select({ base: pullRequests.baseRef, head: pullRequests.headSha, state: pullRequests.state })
    .from(pullRequests)
    .where(and(eq(pullRequests.repoId, row.id), eq(pullRequests.number, number)));
  if (!pull) throw new SiteError(404, "No such pull request.");
  const none: PullLive = {
    read: false,
    at: now(),
    mergeable: "unknown",
    behind: null,
    asked: [],
    runs: [],
    counts: null,
    issues: [],
  };
  const s = await viewer.session();
  const token = s ? await viewer.token() : null;
  if (!s || !token) return none;
  const [answer, compared] = await Promise.all([
    graphql<Answer>({ api: deps.github.api, token, fetcher: deps.github.fetcher }, QUERY, {
      owner: row.owner,
      name: row.name,
      number,
    }),
    pull.state === "OPEN" && pull.base && pull.head
      ? cachedGet<{ behind_by?: number }>(deps.db, {
          url: `${apiOf(deps.github)}/repos/${row.owner}/${row.name}/compare/${encodeURIComponent(pull.base)}...${pull.head}?per_page=1&page=2`,
          token,
          scope: `user:${s.userId}`,
          ttl: GITHUB_TTL.pull,
          fetcher: deps.github.fetcher,
        }).catch(() => null)
      : null,
  ]);
  const p = answer.repository?.pullRequest;
  if (!p) return none;
  const rollup = p.head?.nodes?.[0]?.commit.statusCheckRollup;
  return {
    ...none,
    read: true,
    mergeable:
      p.mergeable === "MERGEABLE" ? "yes" : p.mergeable === "CONFLICTING" ? "conflicts" : "unknown",
    behind:
      compared?.status === 200 && typeof compared.body?.behind_by === "number"
        ? compared.body.behind_by
        : null,
    asked: askedOf(p),
    runs: (rollup?.list?.nodes ?? []).flatMap((c) => (c ? [runOf(c)] : [])),
    counts: checkCountsOf(rollup?.contexts),
    issues: (p.closingIssuesReferences?.nodes ?? []).flatMap((i) =>
      i
        ? [
            {
              number: i.number,
              title: i.title,
              openedAt: seconds(i.createdAt) ?? 0,
              people: i.participants?.totalCount ?? 0,
            },
          ]
        : [],
    ),
  };
}
