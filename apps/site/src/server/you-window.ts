import "@tanstack/react-start/server-only";
import type { Profile } from "@commitscape/data";
import { notAgain, type Db } from "@commitscape/server";
import { graphql, type GraphQL } from "./graphql";
import { reasonOf, SiteError } from "./http";
import { keptAnswer } from "./kept-answers";
import { COUNTED, inPublic, sumSince, type Counted } from "./listed-days";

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
  prsOpened: number | null;
  prsMerged: number | null;
  reviews: number | null;
  issues: number | null;
  read: "github" | "profile";
  failed: "token_lost" | "github" | null;
  reading?: boolean;
};

const DAY = 86_400;
const KEPT_FOR = 24 * 3600;
const OWN_KEPT = 1000;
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
  opened?: { issueCount?: number } | null;
  merged?: { issueCount?: number } | null;
};

export const WINDOW_QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!, $q: String!, $opened: String!) {
  user(login: $login) { w: contributionsCollection(from: $from, to: $to) { totalCommitContributions totalPullRequestReviewContributions totalIssueContributions restrictedContributionsCount
    commitContributionsByRepository${COUNTED} pullRequestReviewContributionsByRepository${COUNTED} issueContributionsByRepository${COUNTED} } }
  opened: search(query: $opened, type: ISSUE, first: 1) { issueCount }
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

/** What a public Profile already holds of the days from `firstDay` on: commits and reviews when they were listed by day, pull requests opened and merged when they were read, or counted for exactly those days. */
function heldIn(
  { year, prs, read }: Profile,
  firstDay: number,
): Pick<YouWindowFigures, "commits" | "reviews" | "prsOpened" | "prsMerged"> {
  const within = (at: string | null) =>
    at !== null && Math.floor(Date.parse(at) / 1000 / DAY) >= firstDay;
  const counted = year?.firstDay === firstDay ? year.pulls : undefined;
  return {
    commits: year ? sumSince(year.commits, year.firstDay, firstDay) : null,
    reviews: year ? sumSince(year.reviews, year.firstDay, firstDay) : null,
    prsOpened: read.complete
      ? prs.filter((p) => within(p.createdAt)).length
      : (counted?.opened ?? null),
    prsMerged: read.complete
      ? prs.filter((p) => within(p.mergedAt)).length
      : (counted?.merged ?? null),
  };
}

/** A person's figures in a span: contributions and active days from their calendar, and, for a span shorter than all time, commits, reviews and pull requests opened and merged: from a public Profile where it holds them, else asked of GitHub for exactly those days; without a token, or when GitHub fails, those are null and `failed` says why. A public Profile has its public work counted only, whoever's token asks. */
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
      prsOpened: t.prsOpened,
      prsMerged: t.prsMerged,
      reviews: t.reviews,
      issues: t.issues,
      read: "profile",
      failed: null,
    };
  const from = slice.firstDay * DAY;
  const fromIso = new Date(from * 1000).toISOString();
  const toIso = new Date(to * 1000).toISOString();
  const open = profile.scope === "public";
  const held = open ? heldIn(profile, slice.firstDay) : null;
  if (held && Object.values(held).every((n) => n !== null))
    return { ...base, from, ...held, issues: null, read: "profile", failed: null };
  const counted = (total = 0, by: Counted | undefined) => (open ? inPublic(total, by) : total);
  let failed: YouWindowFigures["failed"] = gh ? null : "token_lost";
  const answer = gh
    ? await graphql<WindowAnswer>(gh, WINDOW_QUERY, {
        login: profile.identity.login,
        from: fromIso,
        to: toIso,
        q: `is:pr is:merged ${open ? "is:public " : ""}author:${profile.identity.login} merged:${fromIso.slice(0, 10)}..${toIso.slice(0, 10)}`,
        opened: `is:pr ${open ? "is:public " : ""}author:${profile.identity.login} created:${fromIso.slice(0, 10)}..${toIso.slice(0, 10)}`,
      }).catch((e: unknown) => {
        failed = e instanceof SiteError && reasonOf(e) === "token_lost" ? "token_lost" : "github";
        return null;
      })
    : null;
  const w = answer?.user?.w;
  return {
    ...base,
    from,
    commits:
      held?.commits ??
      (w ? counted(w.totalCommitContributions, w.commitContributionsByRepository) : null),
    prsOpened: held?.prsOpened ?? answer?.opened?.issueCount ?? null,
    prsMerged: held?.prsMerged ?? answer?.merged?.issueCount ?? null,
    reviews:
      held?.reviews ??
      (w
        ? counted(
            w.totalPullRequestReviewContributions,
            w.pullRequestReviewContributionsByRepository,
          )
        : null),
    issues: w ? counted(w.totalIssueContributions, w.issueContributionsByRepository) : null,
    read: "github",
    failed,
  };
}

const own = new Map<string, YouWindowFigures>();

/** `youWindowOf`, asked of GitHub once for one read of a Profile: figures of public work are kept for everybody, the person's own in this process alone. While the pull requests of a public Profile are still being read it does not ask, and says what is known. */
export async function youWindowNow(
  db: Db,
  profile: Profile,
  span: YouSpan,
  gh: GraphQL | null,
): Promise<YouWindowFigures> {
  if (profile.scope === "public" && profile.read.reading && !profile.read.complete) {
    notAgain();
    return { ...(await youWindowOf(profile, span, null)), failed: null, reading: true };
  }
  const known = profile.scope === "public" ? await youWindowOf(profile, span, null) : null;
  if (known?.read === "profile" || !gh) return known ?? youWindowOf(profile, span, null);
  const { firstDay } = calendarSlice(profile, span);
  const login = profile.identity.login.toLowerCase();
  const question = ["you-window", login, span, String(profile.fetchedAt), String(firstDay)];
  if (profile.scope === "public") {
    const ask = async () => {
      const figures = await youWindowOf(profile, span, gh);
      if (figures.failed) throw new Unread(figures);
      return figures;
    };
    return keptAnswer(db, question, KEPT_FOR, ask).then(
      ({ value }) => value,
      (e: unknown) => {
        if (e instanceof Unread) {
          notAgain();
          return e.figures;
        }
        throw e;
      },
    );
  }
  const key = question.join("\n");
  const before = own.get(key);
  if (before) return before;
  const figures = await youWindowOf(profile, span, gh);
  if (figures.failed) notAgain();
  else own.set(key, figures);
  if (own.size > OWN_KEPT) own.delete(own.keys().next().value as string);
  return figures;
}

class Unread extends Error {
  readonly figures: YouWindowFigures;
  constructor(figures: YouWindowFigures) {
    super("GitHub did not answer.");
    this.figures = figures;
  }
}
