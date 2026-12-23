import { infiniteQueryOptions, keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { PullAsk, PullFiles, PullList, PullStatsAsk } from "@commitscape/data";
import { gitKey, type GitSource } from "../git/source";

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
    ...(first ? { initialData: { pages: [first], pageParams: [1] } } : {}),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: 1,
  });

export const boardQuery = (git: GitSource) =>
  queryOptions({
    queryKey: gitKey(git, "pull-board"),
    queryFn: () => git.pullBoard(),
    staleTime: 60_000,
    refetchInterval: (query) => (query.state.data?.reading?.going ? READING_EVERY : false),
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

export const statsQuery = (git: GitSource, ask: PullStatsAsk) =>
  queryOptions({
    queryKey: gitKey(git, "pull-stats", JSON.stringify(ask)),
    queryFn: () => git.pullStats(ask),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    retry: 1,
  });

export const pairsQuery = (git: GitSource, ask: PullStatsAsk) =>
  queryOptions({
    queryKey: gitKey(git, "pull-review-pairs", JSON.stringify(ask)),
    queryFn: () => git.reviewPairs(ask),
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
