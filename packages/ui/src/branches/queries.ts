import { queryOptions } from "@tanstack/react-query";
import { gitKey, type GitSource } from "../git/source";

/** The branches as the last Build stored them. Its `meta` says where a browser can read them again. */
export const branchesQuery = (git: Pick<GitSource, "id" | "branches" | "fileAt">) =>
  queryOptions({
    queryKey: gitKey(git, "branches"),
    queryFn: () => git.branches(),
    ...(git.fileAt ? { meta: { href: git.fileAt("branches.json"), bare: true } } : {}),
    staleTime: Infinity,
    retry: 1,
  });

/** How many open pull requests come from forks, whose branches are not in the repository. */
export const forkPullsQuery = (git: Pick<GitSource, "id" | "forkPulls">) =>
  queryOptions({
    queryKey: gitKey(git, "fork-pulls"),
    queryFn: () => git.forkPulls?.() ?? Promise.resolve(0),
    enabled: !!git.forkPulls,
    staleTime: 60_000,
    retry: false,
  });
