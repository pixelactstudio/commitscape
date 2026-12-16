import { queryOptions } from "@tanstack/react-query";
import type { Lookup } from "@commitscape/data";
import { getMe, getMySettings, getMyTokens } from "#/functions/account";
import { getAllowance, getDashboard, getNeeds } from "#/functions/dashboard";
import { getGitStatus } from "#/functions/git";
import { getPullConversation } from "#/functions/pulls";
import { getBuildProgress, getLookup, getReportHead } from "#/functions/repos";
import { getMyChoices, getStandings } from "#/functions/standings";
import { getCardGallery } from "#/functions/cards";
import { getSharedWork, getWork } from "#/functions/work";
import { getVersus, getVersusFull } from "#/functions/versus";
import { getCompare } from "#/functions/compare";
import { getMyOrgs, getOrg } from "#/functions/org";
import { getReported } from "#/functions/reported";
import {
  getDayCommits,
  getEngine,
  getFullProfile,
  getProfile,
  getProfileLookup,
  getTraits,
  getYouWindow,
} from "#/functions/profiles";

const KEPT = 30 * 60_000;

const running = (l: Lookup | undefined) =>
  !!l?.build && (l.build.state === "queued" || l.build.state === "running");

export const lookupQuery = (owner: string, repo: string) =>
  queryOptions({
    queryKey: ["lookup", owner.toLowerCase(), repo.toLowerCase()],
    queryFn: () => getLookup({ data: { owner, repo } }),
    staleTime: 30_000,
    refetchInterval: (q) => (running(q.state.data) ? 2000 : false),
  });

export const buildProgressQuery = (owner: string, repo: string, build: string) =>
  queryOptions({
    queryKey: ["build-progress", owner.toLowerCase(), repo.toLowerCase(), build],
    queryFn: () => getBuildProgress({ data: { owner, repo } }),
    staleTime: 0,
    refetchInterval: (q) =>
      !q.state.data || q.state.data.state === "queued" || q.state.data.state === "running"
        ? 2000
        : false,
  });

export const reportHeadQuery = (owner: string, repo: string, at: number) =>
  queryOptions({
    queryKey: ["report-head", owner.toLowerCase(), repo.toLowerCase(), at],
    queryFn: () => getReportHead({ data: { owner, repo } }),
    staleTime: Infinity,
  });

export const gitStatusQuery = (owner: string, repo: string, at: number) =>
  queryOptions({
    queryKey: ["git-status", owner.toLowerCase(), repo.toLowerCase(), at],
    queryFn: () => getGitStatus({ data: { owner, repo } }),
    staleTime: 5 * 60_000,
  });

export const pullConversationQuery = (owner: string, repo: string, number: number) =>
  queryOptions({
    queryKey: ["pull-conversation", owner.toLowerCase(), repo.toLowerCase(), number],
    queryFn: () => getPullConversation({ data: { owner, repo, number } }),
    staleTime: 5 * 60_000,
  });

export const meQuery = () =>
  queryOptions({ queryKey: ["me"], queryFn: () => getMe(), staleTime: 60_000 });

export { running };

export const profileLookupQuery = (login: string) =>
  queryOptions({
    queryKey: ["profile-lookup", login.toLowerCase()],
    queryFn: () => getProfileLookup({ data: { login } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

export const profileQuery = (login: string) =>
  queryOptions({
    queryKey: ["profile", login.toLowerCase()],
    queryFn: () => getProfile({ data: { login } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

export const fullProfileQuery = (login: string) =>
  queryOptions({
    queryKey: ["profile-full", login.toLowerCase()],
    queryFn: () => getFullProfile({ data: { login } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

export const engineQuery = (login: string) =>
  queryOptions({
    queryKey: ["engine", login.toLowerCase()],
    queryFn: () => getEngine({ data: { login } }),
    staleTime: 60_000,
    gcTime: KEPT,
  });

export const liveEngineQuery = (login: string) =>
  queryOptions({
    queryKey: ["engine-live", login.toLowerCase()],
    queryFn: () => getEngine({ data: { login } }),
    refetchInterval: (q) =>
      !q.state.data ||
      q.state.data.counting > 0 ||
      q.state.data.unread?.some((r) => r.state === "reading")
        ? 3000
        : false,
  });

export const standingsQuery = (owner: string, repo: string, focus?: string, limit?: number) =>
  queryOptions({
    queryKey: [
      "standings",
      owner.toLowerCase(),
      repo.toLowerCase(),
      focus?.toLowerCase() ?? "",
      limit ?? "all",
    ],
    queryFn: () => getStandings({ data: { owner, repo, focus, limit } }),
    staleTime: 60_000,
    gcTime: KEPT,
    refetchOnWindowFocus: false,
  });

export const choicesQuery = () =>
  queryOptions({ queryKey: ["choices"], queryFn: () => getMyChoices(), staleTime: 60_000 });

export const tokensQuery = () =>
  queryOptions({ queryKey: ["api-tokens"], queryFn: () => getMyTokens(), staleTime: 60_000 });

export const cardGalleryQuery = (login: string) =>
  queryOptions({
    queryKey: ["card-gallery", login.toLowerCase()],
    queryFn: () => getCardGallery({ data: { login } }),
    staleTime: 60_000,
  });

export const workQuery = (login: string, from: string, to: string, filter: string | null) =>
  queryOptions({
    queryKey: ["work", login.toLowerCase(), from, to, filter ?? ""],
    queryFn: () => getWork({ data: { login, from, to, filter } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

export const sharedWorkQuery = (id: string) =>
  queryOptions({
    queryKey: ["shared-work", id],
    queryFn: () => getSharedWork({ data: { id } }),
    staleTime: Infinity,
  });

export const versusQuery = (a: string, b: string) =>
  queryOptions({
    queryKey: ["versus", a.toLowerCase(), b.toLowerCase()],
    queryFn: ({ signal }) =>
      getVersus({ data: { a, b }, signal: AbortSignal.any([signal, AbortSignal.timeout(45_000)]) }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
    retry: false,
  });

export const versusFullQuery = (a: string, b: string) =>
  queryOptions({
    queryKey: ["versus", a.toLowerCase(), b.toLowerCase(), "full"],
    queryFn: () => getVersusFull({ data: { a, b } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

export const traitsQuery = (login: string) =>
  queryOptions({
    queryKey: ["traits", login.toLowerCase()],
    queryFn: () => getTraits({ data: { login } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

export const dayCommitsQuery = (login: string, day: number) =>
  queryOptions({
    queryKey: ["day-commits", login.toLowerCase(), day],
    queryFn: () => getDayCommits({ data: { login, day } }),
    staleTime: 5 * 60_000,
  });

export const dashboardQuery = () =>
  queryOptions({
    queryKey: ["dashboard"],
    queryFn: () => getDashboard(),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

export const allowanceQuery = () =>
  queryOptions({
    queryKey: ["allowance"],
    queryFn: () => getAllowance(),
    staleTime: 10_000,
    refetchInterval: 20_000,
  });

export const compareQuery = (repos: string[]) =>
  queryOptions({
    queryKey: ["compare", ...repos.map((r) => r.toLowerCase())],
    queryFn: () => getCompare({ data: { repos } }),
    staleTime: 30_000,
    refetchInterval: (q) => (q.state.data?.some((l) => running(l)) ? 2000 : false),
  });

export const reportedQuery = (repos: readonly string[]) =>
  queryOptions({
    queryKey: ["reported", ...repos.map((r) => r.toLowerCase())],
    queryFn: () => getReported({ data: { repos: [...repos] } }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

export const orgQuery = (owner: string) =>
  queryOptions({
    queryKey: ["org", owner.toLowerCase()],
    queryFn: () => getOrg({ data: { owner } }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

export const myOrgsQuery = () =>
  queryOptions({ queryKey: ["my-orgs"], queryFn: () => getMyOrgs(), staleTime: 10 * 60_000 });

export const mySettingsQuery = () =>
  queryOptions({
    queryKey: ["my-settings"],
    queryFn: () => getMySettings(),
    staleTime: 5 * 60_000,
  });

export const needsQuery = () =>
  queryOptions({ queryKey: ["needs"], queryFn: () => getNeeds(), staleTime: 60_000 });

export const youWindowQuery = (login: string, span: "30d" | "90d" | "1y" | "all") =>
  queryOptions({
    queryKey: ["you-window", login.toLowerCase(), span],
    queryFn: () => getYouWindow({ data: { login, span } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });
