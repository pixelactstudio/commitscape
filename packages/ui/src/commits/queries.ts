import type { QueryClient } from "@tanstack/react-query";
import {
  pullOf,
  releasePage,
  TOP_MAX,
  type CommitPage,
  type DataSource,
  type Meta,
} from "@commitscape/data";
import { reasonOf } from "../arriving/failureWords";
import { botCommits, historyDays, releaseTags, WHOLE } from "../briefs";
import { briefQuery, dataQuery, type Answer } from "../data";
import { gitKeyOf, type GitSource } from "../git/source";
import type { Route } from "../route";
import { commitQueryOf, LIST_MORE, windowQueryOf } from "./model";

export type CommitGit = Pick<GitSource, "id" | "commit" | "patch" | "pull">;

const answered = <T>(ask: () => Promise<T>) => ({
  queryFn: (): Promise<Answer<T>> =>
    ask().then(
      (data) => ({ data, error: null }),
      (e: unknown) => ({ data: null, error: reasonOf(e) }),
    ),
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  retry: false,
});

/** The Commit List a page at a time, or the commits one release brought. */
export function commitListOptions(source: DataSource, route: Route) {
  const release = route.tag ? { tag: route.tag, base: route.base } : null;
  const query = commitQueryOf(route);
  return {
    queryKey: ["commits", source.id, release ?? query] as const,
    queryFn: ({ pageParam }: { pageParam: string | undefined }) =>
      release
        ? releasePage(source, release, pageParam)
        : source.commits(pageParam ? { ...query, limit: LIST_MORE } : query, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: CommitPage) => last.next ?? undefined,
    staleTime: Infinity,
    retry: false,
  };
}

/** How many commits one Window holds; nothing for all of history. */
export function windowCountOptions(source: DataSource, window: string, meta: Meta) {
  const query = windowQueryOf(window, meta);
  return {
    queryKey: ["commits", source.id, query] as const,
    queryFn: () => source.commits(query ?? { limit: 1 }),
    enabled: query !== null,
    staleTime: Infinity,
    retry: false,
  };
}

/** The one commit a hash or its start names, as the list has it: what every Report can say of it. */
export function commitRowOptions(source: DataSource, sha: string) {
  const query = { q: sha.toLowerCase(), limit: 1 };
  return {
    queryKey: ["commits", source.id, query] as const,
    queryFn: () => source.commits(query),
    staleTime: Infinity,
    retry: false,
  };
}

export const commitDetailOptions = (git: CommitGit | null, sha: string) => ({
  queryKey: gitKeyOf(git?.id ?? "", "commit", sha),
  ...answered(() => git!.commit(sha)),
});

export const commitPatchOptions = (git: CommitGit | null, sha: string) => ({
  queryKey: gitKeyOf(git?.id ?? "", "commit-patch", sha),
  ...answered(() => git!.patch!(sha)),
});

/** The changed lines of a commit's files past the first page of them. */
export const commitRestOptions = (git: CommitGit | null, sha: string) => ({
  queryKey: gitKeyOf(git?.id ?? "", "commit-patch-rest", sha),
  ...answered(() => git!.patch!(sha, true)),
});

export const commitPullOptions = (git: CommitGit | null, number: number) => ({
  queryKey: gitKeyOf(git?.id ?? "", "commit-pull", number),
  ...answered(() => git!.pull(number)),
});

export const releasesAsked = { top: TOP_MAX };

async function warmCommit(
  client: QueryClient,
  source: DataSource,
  git: CommitGit | null,
  sha: string,
  whole: boolean,
): Promise<void> {
  const [list, detail] = await Promise.all([
    client.ensureQueryData(commitRowOptions(source, sha)).catch(() => null),
    git ? client.ensureQueryData(commitDetailOptions(git, sha)) : null,
  ]);
  const full = detail?.data?.sha ?? list?.rows[0]?.sha;
  if (!full) return;
  const subject = detail?.data?.subject ?? list?.rows[0]?.subject;
  const pull = detail?.data?.pull?.number ?? (subject ? pullOf(subject) : null);
  const lines = async () => {
    if (!git?.patch) return;
    const first = await client.fetchQuery(commitPatchOptions(git, full));
    if (whole && first.data?.more) await client.prefetchQuery(commitRestOptions(git, full));
  };
  await Promise.all([
    client.prefetchQuery(dataQuery(source, "/api/commit/facts", { sha: full })),
    lines(),
    git && pull !== null ? client.prefetchQuery(commitPullOptions(git, pull)) : null,
  ]);
}

/** Asks ahead for what the Commits screen or one commit's page draws first, so the server draws it. */
export async function warmCommits(
  client: QueryClient,
  source: DataSource,
  route: Route,
  git: CommitGit | null,
): Promise<void> {
  const releases = client
    .ensureQueryData(briefQuery(source, releaseTags, releasesAsked))
    .catch(() => null);
  if (route.sha) {
    await Promise.all([releases, warmCommit(client, source, git, route.sha, true)]);
    return;
  }
  const [list] = await Promise.all([
    client.fetchInfiniteQuery(commitListOptions(source, route)).catch(() => null),
    releases,
    client.prefetchQuery(dataQuery(source, "/api/outline", {})),
    client.prefetchQuery(briefQuery(source, historyDays, WHOLE)),
    client.prefetchQuery(briefQuery(source, botCommits, { window: "all" })),
    client.prefetchQuery(windowCountOptions(source, "1y", source.meta)),
  ]);
  const picked = route.peek === "none" ? null : (route.peek ?? list?.pages[0]?.rows[0]?.sha);
  if (picked) await warmCommit(client, source, git, picked, false);
}
