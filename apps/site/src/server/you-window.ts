import "@tanstack/react-start/server-only";
import type { Profile } from "@commitscape/data";
import { graphql, type GraphQL } from "./graphql";
import { reasonOf, SiteError } from "./http";
import { COUNTED, inPublic, type Counted } from "./person-days";

export type YouSpan = "30d" | "90d" | "1y" | "all";

export type YouWindowFigures = {
  span: YouSpan;
  from: number | null;
  to: number;
  contributions: number;
  before: number | null;
  activeDays: number;
  days: number;
  commits: number | null;
  prsMerged: number | null;
  reviews: number | null;
  issues: number | null;
  read: "github" | "profile";
  failed: "token_lost" | "github" | null;
};

const DAY = 86_400;
const SPAN_DAYS: Record<Exclude<YouSpan, "all">, number> = { "30d": 30, "90d": 90, "1y": 365 };

type Collection = {
  totalCommitContributions?: number;
  totalPullRequestReviewContributions?: number;
  totalIssueContributions?: number;
  restrictedContributionsCount?: number;
  commitContributionsByRepository?: Counted;
  pullRequestReviewContributionsByRepository?: Counted;
  issueContributionsByRepository?: Counted;
};

export type WindowAnswer = {
  user?: { w?: Collection | null } | null;
  merged?: { issueCount?: number } | null;
};

export const WINDOW_QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!, $q: String!) {
  user(login: $login) { w: contributionsCollection(from: $from, to: $to) { totalCommitContributions totalPullRequestReviewContributions totalIssueContributions restrictedContributionsCount
    commitContributionsByRepository${COUNTED} pullRequestReviewContributionsByRepository${COUNTED} issueContributionsByRepository${COUNTED} } }
  merged: search(query: $q, type: ISSUE, first: 1) { issueCount }
}`;

/** The days of a Profile's calendar a span covers, ending today, and the same number of days before them. */
export function calendarSlice(
  profile: Pick<Profile, "calendar" | "fetchedAt">,
  span: YouSpan,
): { days: number[]; before: number[] | null; firstDay: number } {
  const { firstDay, days } = profile.calendar;
  if (span === "all") return { days, before: null, firstDay };
  const n = SPAN_DAYS[span];
  const end = days.length;
  const start = Math.max(0, end - n);
  return {
    days: days.slice(start),
    before: start > 0 ? days.slice(Math.max(0, start - n), start) : null,
    firstDay: firstDay + start,
  };
}

/** A person's figures in a span: contributions and active days from their calendar, and, for a span shorter than all time, commits, merged pull requests and reviews asked of GitHub for exactly those days; without a token, or when GitHub fails, those are null and `failed` says why. A public Profile has its public work counted only, whoever's token asks. */
export async function youWindowOf(
  profile: Profile,
  span: YouSpan,
  gh: GraphQL | null,
): Promise<YouWindowFigures> {
  const slice = calendarSlice(profile, span);
  const sum = (d: number[]) => d.reduce((a, b) => a + b, 0);
  const to = profile.fetchedAt;
  const base = {
    span,
    to,
    contributions: sum(slice.days),
    before: slice.before && slice.before.length > 0 ? sum(slice.before) : null,
    activeDays: slice.days.filter((n) => n > 0).length,
    days: slice.days.length,
  };
  const t = profile.totals;
  if (span === "all")
    return {
      ...base,
      from: profile.calendar.firstDay * DAY,
      commits: t.commits,
      prsMerged: t.prsMerged,
      reviews: t.reviews,
      issues: t.issues,
      read: "profile",
      failed: null,
    };
  const from = to - SPAN_DAYS[span] * DAY;
  const fromIso = new Date(from * 1000).toISOString();
  const toIso = new Date(to * 1000).toISOString();
  const open = profile.scope === "public";
  const counted = (total = 0, by: Counted | undefined) => (open ? inPublic(total, by) : total);
  let failed: YouWindowFigures["failed"] = gh ? null : "token_lost";
  const answer = gh
    ? await graphql<WindowAnswer>(gh, WINDOW_QUERY, {
        login: profile.identity.login,
        from: fromIso,
        to: toIso,
        q: `is:pr is:merged ${open ? "is:public " : ""}author:${profile.identity.login} merged:${fromIso.slice(0, 10)}..${toIso.slice(0, 10)}`,
      }).catch((e: unknown) => {
        failed = e instanceof SiteError && reasonOf(e) === "token_lost" ? "token_lost" : "github";
        return null;
      })
    : null;
  const w = answer?.user?.w;
  return {
    ...base,
    from,
    commits: w ? counted(w.totalCommitContributions, w.commitContributionsByRepository) : null,
    prsMerged: answer?.merged?.issueCount ?? null,
    reviews: w
      ? counted(w.totalPullRequestReviewContributions, w.pullRequestReviewContributionsByRepository)
      : null,
    issues: w ? counted(w.totalIssueContributions, w.issueContributionsByRepository) : null,
    read: "github",
    failed,
  };
}
