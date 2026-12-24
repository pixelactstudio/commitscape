import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  type QueryClient,
} from "@tanstack/react-query";
import type {
  PullAsk,
  PullBoard,
  PullFiles,
  PullList,
  PullStatsAsk,
} from "@commitscape/data";
import { gitKey, type GitSource } from "../git/source";
import { boardAbout, firstBoard, pairsOf, waitsInShort } from "./briefs";

export const READING_EVERY = 15_000;

export const listQuery = (git: GitSource, ask: PullAsk) =>
  queryOptions({
    queryKey: gitKey(git, "pulls", JSON.stringify(ask)),
    queryFn: () => git.pulls(ask),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: 1,
  });

export const listPagesQuery = (git: GitSource, ask: PullAsk, first?: PullList) =>
  infiniteQueryOptions({
    queryKey: gitKey(git, "pulls-pages", JSON.stringify({ ...ask, page: undefined })),
    queryFn: ({ pageParam }) => git.pulls({ ...ask, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.pages ? last.page + 1 : undefined),
    initialData: first ? { pages: [first], pageParams: [1] } : undefined,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: 1,
  });

const whileReading = (query: { state: { data: unknown } }): number | false => {
  const board = query.state.data as Pick<PullBoard, "reading"> | undefined;
  return board?.reading?.going ? READING_EVERY : false;
};

export const boardQuery = (git: GitSource) =>
  queryOptions({
    queryKey: gitKey(git, "pull-board"),
    queryFn: () => git.pullBoard(),
    staleTime: 60_000,
    refetchInterval: whileReading,
    retry: 1,
  });

async function wholeBoard(client: QueryClient, git: GitSource): Promise<PullBoard> {
  if (typeof window === "undefined") return git.pullBoard();
  const { queryKey, queryFn } = boardQuery(git);
  const going = client.getQueryData(queryKey)?.reading?.going;
  return client.fetchQuery({ queryKey, queryFn, staleTime: going ? 0 : 60_000 });
}

/** The board's counts and, of its rows, only those of the pull requests named. */
export const boardAboutQuery = (git: GitSource, ...numbers: number[]) =>
  queryOptions({
    queryKey: gitKey(git, "pull-board", "about", numbers.join(",")),
    queryFn: async ({ client }) => boardAbout(await wholeBoard(client, git), numbers),
    staleTime: 60_000,
    refetchInterval: whileReading,
    retry: 1,
  });

/** The board as its page is first drawn, for the server to send in place of the whole one. */
export const firstBoardQuery = (git: GitSource) =>
  queryOptions({
    queryKey: gitKey(git, "pull-board", "first"),
    queryFn: async ({ client }) => firstBoard(await wholeBoard(client, git)),
    staleTime: Infinity,
    retry: 1,
  });

export const waitsQuery = (git: GitSource, ask: PullStatsAsk) =>
  queryOptions({
    queryKey: gitKey(git, "pull-waits", JSON.stringify(ask)),
    queryFn: () => git.pullWaits(ask),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
    retry: 1,
  });

/** The medians of `waitsQuery`, without every wait they were counted from. */
export const usualWaitsQuery = (git: Pick<GitSource, "id" | "pullWaits">, ask: PullStatsAsk) =>
  queryOptions({
    queryKey: gitKey(git, "pull-waits", JSON.stringify(ask), "short"),
    queryFn: async () => waitsInShort(await git.pullWaits(ask)),
    staleTime: 5 * 60_000,
    placeholderData: keepPreviousData,
    retry: 1,
  });

export const statsQuery = (git: GitSource, ask: PullStatsAsk) =>
  queryOptions({
    queryKey: gitKey(git, "pull-stats", JSON.stringify(ask)),
    queryFn: () => git.pullStats(ask),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: 1,
  });

/** Who read the pull requests of one author. */
export const pairsQuery = (git: GitSource, ask: PullStatsAsk, author: string) =>
  queryOptions({
    queryKey: gitKey(git, "pull-review-pairs", JSON.stringify(ask), author.toLowerCase()),
    queryFn: async () => pairsOf(await git.reviewPairs(ask), author),
    staleTime: 5 * 60_000,
    retry: 1,
  });

export const labelsQuery = (git: GitSource) =>
  queryOptions({
    queryKey: gitKey(git, "pull-labels"),
    queryFn: () => git.pullLabels(),
    staleTime: 10 * 60_000,
    retry: 1,
  });

export const authorsQuery = (git: GitSource) =>
  queryOptions({
    queryKey: gitKey(git, "pull-authors", ""),
    queryFn: () => git.pullAuthors(""),
    staleTime: 10 * 60_000,
    retry: 1,
  });

export const headerQuery = (git: GitSource, number: number) =>
  queryOptions({
    queryKey: gitKey(git, "pull", number),
    queryFn: () => git.pull(number),
    staleTime: 60_000,
    retry: false,
  });

export const keptQuery = (git: GitSource, number: number, enabled: boolean) =>
  queryOptions({
    queryKey: gitKey(git, "pull-git", number),
    queryFn: () => git.pullGit(number),
    staleTime: Infinity,
    enabled,
    retry: 1,
  });

export const insightQuery = (git: GitSource, number: number) =>
  queryOptions({
    queryKey: gitKey(git, "pull-insight", number),
    queryFn: () => git.pullInsight(number),
    staleTime: 5 * 60_000,
    retry: 1,
  });

export const liveQuery = (git: GitSource, number: number) =>
  queryOptions({
    queryKey: gitKey(git, "pull-live", number),
    queryFn: () => git.pullLive(number),
    staleTime: 60_000,
    retry: false,
  });

export const changesQuery = (git: GitSource, number: number) =>
  infiniteQueryOptions({
    queryKey: gitKey(git, "pull-changes", number),
    queryFn: ({ pageParam }): Promise<PullFiles> =>
      git.pullChanges
        ? git.pullChanges(number, pageParam)
        : Promise.reject(new Error("This source does not read the changes.")),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.more ? last.page + 1 : undefined),
    staleTime: 60_000,
    retry: false,
  });
