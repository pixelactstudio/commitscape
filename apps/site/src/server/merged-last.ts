import "@tanstack/react-start/server-only";
import { and, inArray, isNotNull } from "drizzle-orm";
import { isLogin } from "@commitscape/data";
import { closedAmong, repoId, schema, sha256 } from "@commitscape/server";
import { TOKEN_LOST } from "#/lib/token-lost";
import { GITHUB_TTL } from "./github";
import { graphql, type GraphQL } from "./graphql";
import { SiteError } from "./http";
import { keptAnswer } from "./kept-answers";
import { isHidden } from "./people";
import type { ProfileDeps, ProfileViewer } from "./profiles";

const { repositories } = schema;

const ASKED = 20;
export const SHOWN = 5;

export type MergedPull = {
  repo: string;
  number: number;
  title: string;
  at: string;
  url: string;
  ours: boolean;
};

export type MergedLast = { items: MergedPull[]; total: number; reading?: boolean };

type Node = {
  number: number;
  title: string;
  url: string;
  mergedAt: string;
  repository: { nameWithOwner: string; isPrivate: boolean };
};

const QUERY = `query($q: String!) { search(query: $q, type: ISSUE, first: ${ASKED}) { issueCount nodes { ... on PullRequest { number title url mergedAt repository { nameWithOwner isPrivate } } } } }`;

/** The pull requests of a person merged last, in public repositories only, from one request to GitHub however busy they are; each says whether the Site holds a Report of its repository, so the page can open it here. Someone signed in reads with their own token, which is kept for them alone, and is asked to sign in again when it is gone; everybody else gets the answer kept for all. What was kept comes at once, less the repositories closed since; when it is over an hour old it is read again behind it, and `reading` says so. */
export async function mergedLastOf(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
): Promise<MergedLast> {
  if (!isLogin(login)) throw new SiteError(404, "That is not a GitHub username.");
  if (await isHidden(deps, login))
    throw new SiteError(404, "This person has chosen to stay out, so their work is hidden.");
  const own = await viewer.token().catch(() => null);
  const member = (await viewer.member?.().catch(() => false)) ?? false;
  if (member && !own) throw new SiteError(401, TOKEN_LOST, { reason: "token_lost" });
  const gh: GraphQL = {
    api: deps.github.api,
    token: own ?? deps.github.token ?? null,
    fetcher: deps.github.fetcher,
  };
  const reader = own ? `for:${(await viewer.login().catch(() => null)) ?? sha256(own)}` : "all";
  const { value, at, old, made } = await keptAnswer(
    deps.db,
    ["merged-last", reader.toLowerCase(), login.toLowerCase()],
    GITHUB_TTL.graphql,
    async () => {
      const { search } = await graphql<{
        search: { issueCount: number; nodes: (Node | Record<string, never>)[] };
      }>(gh, QUERY, { q: `author:${login} is:pr is:merged is:public sort:updated-desc` });
      const open = search.nodes
        .filter((n): n is Node => "number" in n && !n.repository.isPrivate)
        .sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));
      return { total: search.issueCount, open };
    },
  );
  const { total, open } = value;
  const closed =
    own && made
      ? new Set<string>()
      : await closedAmong(
          deps.db,
          [...new Set(open.map((n) => n.repository.nameWithOwner))].map((name) => ({
            name,
            githubId: null,
          })),
          at,
        );
  const found = open
    .filter((n) => !closed.has(n.repository.nameWithOwner.toLowerCase()))
    .slice(0, SHOWN);
  const ids = found.flatMap((n) => idOf(n.repository.nameWithOwner) ?? []);
  const held = new Set(
    ids.length === 0
      ? []
      : (
          await deps.db
            .select({ id: repositories.id })
            .from(repositories)
            .where(and(inArray(repositories.id, ids), isNotNull(repositories.reportAt)))
        ).map((r) => r.id),
  );
  return {
    total,
    ...(old ? { reading: true } : {}),
    items: found.map((n) => ({
      repo: n.repository.nameWithOwner,
      number: n.number,
      title: n.title,
      at: n.mergedAt,
      url: n.url,
      ours: held.has(idOf(n.repository.nameWithOwner) ?? ""),
    })),
  };
}

const idOf = (nameWithOwner: string): string | null => {
  const [owner = "", name = ""] = nameWithOwner.split("/");
  return repoId(owner, name);
};
