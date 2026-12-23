import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import type { Lookup, PullStatsAsk, SearchKind } from "@commitscape/data";
import { getMe, getMySettings, getMyTokens } from "#/functions/account";
import {
  getAllowance,
  getDashboard,
  getLately,
  getMonday,
  getMyRepositories,
  getNeeds,
} from "#/functions/dashboard";
import { getGitStatus } from "#/functions/git";
import {
  getPullBoard,
  getPullConversation,
  getPullLive,
  getPullWaits,
  getReviewPairs,
  getReviewTrend,
} from "#/functions/pulls";
import { searchContents, searchNames } from "#/functions/search";
import { getBuildProgress, getLookup, getReportHead } from "#/functions/repos";
import { getMyChoices, getStandings } from "#/functions/standings";
import { getCardGallery } from "#/functions/cards";
import { getSharedWork, getSharedWorkMore, getWork, getWorkMore } from "#/functions/work";
import { getVersus, getVersusFull } from "#/functions/versus";
import { getCompare, getComparison } from "#/functions/compare";
import { getMyOrgs, getOrg, getProjects, getProjectUse } from "#/functions/org";
import { getReported } from "#/functions/reported";
import {
  getDayCommits,
  getEngine,
  getFullProfile,
  getPersonDays,
  getProfile,
  getProfileLookup,
  getTogether,
  getTraits,
  getYouWindow,
} from "#/functions/profiles";

const KEPT = 30 * 60_000;

const seenAs = (asOthers: boolean) => (asOthers ? ["public"] : []);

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

export const profileQuery = (login: string, asOthers = false) =>
  queryOptions({
    queryKey: ["profile", login.toLowerCase(), ...seenAs(asOthers)],
    queryFn: () => getProfile({ data: { login, public: asOthers } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

export const fullProfileQuery = (login: string, asOthers = false) =>
  queryOptions({
    queryKey: ["profile-full", login.toLowerCase(), ...seenAs(asOthers)],
    queryFn: () => getFullProfile({ data: { login, public: asOthers } }),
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

export const sharedWorkMoreQuery = (id: string) =>
  queryOptions({
    queryKey: ["shared-work-more", id],
    queryFn: () => getSharedWorkMore({ data: { id } }).catch(() => null),
    staleTime: 5 * 60_000,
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

export const traitsQuery = (login: string, asOthers = false) =>
  queryOptions({
    queryKey: ["traits", login.toLowerCase(), ...seenAs(asOthers)],
    queryFn: () => getTraits({ data: { login, public: asOthers } }),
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

export const youWindowQuery = (
  login: string,
  span: "30d" | "90d" | "1y" | "all",
  asOthers = false,
) =>
  queryOptions({
    queryKey: ["you-window", login.toLowerCase(), span, ...seenAs(asOthers)],
    queryFn: () => getYouWindow({ data: { login, span, public: asOthers } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

const named = (owner: string, repo: string) => [owner.toLowerCase(), repo.toLowerCase()] as const;
const spanned = (ask: PullStatsAsk) => [ask.window ?? "", ask.from ?? "", ask.to ?? ""] as const;

export const latelyQuery = () =>
  queryOptions({ queryKey: ["lately"], queryFn: () => getLately(), staleTime: 60_000 });

export const myRepositoriesQuery = () =>
  queryOptions({
    queryKey: ["my-repositories"],
    queryFn: () => getMyRepositories(),
    staleTime: 60_000,
    refetchInterval: (q) =>
      q.state.data?.repositories.some((r) => r.state === "reading" || r.state === "queued")
        ? 5000
        : false,
  });

export const mondayQuery = () =>
  queryOptions({ queryKey: ["monday"], queryFn: () => getMonday(), staleTime: 5 * 60_000 });

export const pullBoardQuery = (owner: string, repo: string) =>
  queryOptions({
    queryKey: ["pull-board", ...named(owner, repo)],
    queryFn: () => getPullBoard({ data: { owner, repo } }),
    staleTime: 60_000,
  });

export const pullWaitsQuery = (owner: string, repo: string, ask: PullStatsAsk = {}) =>
  queryOptions({
    queryKey: ["pull-waits", ...named(owner, repo), ...spanned(ask)],
    queryFn: () => getPullWaits({ data: { owner, repo, ...ask } }),
    staleTime: 5 * 60_000,
  });

export const pullLiveQuery = (owner: string, repo: string, number: number) =>
  queryOptions({
    queryKey: ["pull-live", ...named(owner, repo), number],
    queryFn: () => getPullLive({ data: { owner, repo, number } }),
    staleTime: 60_000,
    refetchInterval: (q) => ((q.state.data?.counts?.running ?? 0) > 0 ? 30_000 : false),
  });

export const reviewPairsQuery = (owner: string, repo: string, ask: PullStatsAsk = {}) =>
  queryOptions({
    queryKey: ["review-pairs", ...named(owner, repo), ...spanned(ask)],
    queryFn: () => getReviewPairs({ data: { owner, repo, ...ask } }),
    staleTime: 5 * 60_000,
  });

export const reviewTrendQuery = (owner: string, repo: string) =>
  queryOptions({
    queryKey: ["review-trend", ...named(owner, repo)],
    queryFn: () => getReviewTrend({ data: { owner, repo } }),
    staleTime: 30 * 60_000,
  });

export const personDaysQuery = (login: string, asPublic = false) =>
  queryOptions({
    queryKey: ["person-days", login.toLowerCase(), asPublic],
    queryFn: () => getPersonDays({ data: { login, public: asPublic } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

export const togetherQuery = (a: string, b: string) =>
  queryOptions({
    queryKey: ["together", a.toLowerCase(), b.toLowerCase()],
    queryFn: () => getTogether({ data: { a, b } }),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

export const comparisonQuery = (repos: string[]) =>
  queryOptions({
    queryKey: ["comparison", ...repos.map((r) => r.toLowerCase())],
    queryFn: () => getComparison({ data: { repos } }),
    staleTime: 5 * 60_000,
    refetchInterval: (q) => (q.state.data?.sides.some((s) => running(s.lookup)) ? 5000 : false),
  });

export const projectsQuery = (owner: string) =>
  queryOptions({
    queryKey: ["projects", owner.toLowerCase()],
    queryFn: () => getProjects({ data: { owner } }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

export const projectUseQuery = (owner: string) =>
  queryOptions({
    queryKey: ["project-use", owner.toLowerCase()],
    queryFn: () => getProjectUse({ data: { owner } }),
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });

export const workMoreQuery = (login: string, from: string, to: string, filter: string | null) =>
  queryOptions({
    queryKey: ["work-more", login.toLowerCase(), from, to, filter ?? ""],
    queryFn: () => getWorkMore({ data: { login, from, to, filter } }).catch(() => null),
    staleTime: 5 * 60_000,
    gcTime: KEPT,
  });

export type SearchFor = { q: string; kind?: SearchKind; repo?: string };

const searchKey = (ask: SearchFor) =>
  [ask.q.trim().toLowerCase(), ask.kind ?? "", ask.repo?.toLowerCase() ?? ""] as const;

export const searchNamesQuery = (ask: SearchFor) =>
  queryOptions({
    queryKey: ["search-names", ...searchKey(ask)],
    queryFn: ({ signal }) => searchNames({ data: ask, signal }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

export const searchContentsQuery = (ask: SearchFor) =>
  queryOptions({
    queryKey: ["search-contents", ...searchKey(ask)],
    queryFn: ({ signal }) => searchContents({ data: ask, signal }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });
