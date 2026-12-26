import "@tanstack/react-start/server-only";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  Identity,
  Partner,
  Profile,
  ProfileLookup,
  ProfileMonth,
  ProfilePr,
  ProfileRepo,
  ProfileYear,
} from "@commitscape/data";
import { isLogin, PERSON_DAYS, repositoriesIn, withoutRepositories } from "@commitscape/data";
import {
  aside,
  closedAmong,
  GITHUB_LIVE_FOR,
  holdsUntil,
  notAgain,
  noteSeenClosed,
  now,
  type Db,
} from "@commitscape/server";
import { graphql, unanswered, type GraphQL } from "./graphql";
import {
  keepIdentity,
  keepProfile,
  keptIdentity,
  keptProfile,
  rawOf,
  withOutcomes,
  type KeptProfile,
} from "./kept-profiles";
import { TOKEN_LOST } from "#/lib/token-lost";
import { SiteError } from "./http";
import {
  byDay,
  COMMITS,
  countsAll,
  dayOf,
  keepDays,
  keptDays,
  listContributions,
  readYear,
  REVIEWS,
  yearTotals,
  type ByDay,
} from "./listed-days";
import { choicesOf, type Choices } from "./people";
import { withPrivateWork, type Sees } from "./private-work";
import { REPO, searchPrs, type FoundPull, type FoundRepo } from "./pull-search";

export const PROFILE_FOR = 24 * 3600;
const REVIEWED_PAGES = [100, 30] as const;
const FAILED_FOR = 5 * 60;
const REFUSED_FOR = 10;
const MISSING_FOR = 15 * 60;
const DAY = 86_400;

export type ProfileDeps = {
  db: Db;
  github: { api: string; token?: string; fetcher?: typeof fetch };
};
export type ProfileViewer = {
  login: () => Promise<string | null>;
  token: () => Promise<string | null>;
  member?: () => Promise<boolean>;
  plain?: boolean;
  sees?: Sees;
};

export const NOT_READ = "commitscape has not read this person yet.";

export class NotRead extends SiteError {
  constructor() {
    super(404, NOT_READ);
    this.name = "NotRead";
  }
}

export const STORED_ONLY: ProfileViewer = { login: async () => null, token: async () => null };

/** Whether a signed-in person is behind a request: only their reads reach GitHub, everyone else gets what is stored. */
export async function isMember(viewer: ProfileViewer): Promise<boolean> {
  if (await viewer.token().catch(() => null)) return true;
  return (await viewer.member?.().catch(() => false)) ?? false;
}

type Owner = {
  __typename: "User" | "Organization";
  login: string;
  databaseId: number;
  name: string | null;
  avatarUrl: string;
  bio?: string | null;
  description?: string | null;
  company?: string | null;
  location?: string | null;
  websiteUrl?: string | null;
  twitterUsername?: string | null;
  createdAt: string;
  followers?: { totalCount: number };
  contributionsCollection?: { contributionYears: number[] };
  merged?: { totalCount: number };
  open?: { totalCount: number };
  closed?: { totalCount: number };
};

type Repo = FoundRepo;
type Who = { __typename?: string; login: string; avatarUrl: string } | null;
type YearRaw = {
  totalCommitContributions: number;
  totalPullRequestContributions: number;
  totalPullRequestReviewContributions: number;
  totalIssueContributions: number;
  restrictedContributionsCount: number;
  contributionCalendar: {
    weeks: { contributionDays: { date: string; contributionCount: number }[] }[];
  };
  commitContributionsByRepository: {
    repository: Repo;
    contributions: { totalCount: number };
    latest: { nodes: { occurredAt: string }[] };
    earliest: { nodes: { occurredAt: string }[] };
  }[];
  pullRequestReviewContributionsByRepository: {
    repository: Repo;
    contributions: { totalCount: number; nodes: { pullRequest: { author: Who } }[] };
  }[];
  pullRequestContributionsByRepository?: {
    repository: Repo;
    contributions: { totalCount: number };
  }[];
  issueContributionsByRepository?: { repository: { isPrivate: boolean } }[];
  repositoryContributions?: { nodes: ({ repository: { isPrivate: boolean } } | null)[] };
};
type MonthRaw = {
  totalCommitContributions: number;
  totalPullRequestContributions: number;
  totalPullRequestReviewContributions: number;
  totalIssueContributions: number;
  restrictedContributionsCount: number;
};
type PrRaw = FoundPull;

const OWNER = `
  repositoryOwner(login: $login) {
    __typename login avatarUrl
    ... on User {
      databaseId name bio company location websiteUrl twitterUsername createdAt
      followers { totalCount }
      contributionsCollection { contributionYears }
      merged: pullRequests(states: MERGED) { totalCount }
      open: pullRequests(states: OPEN) { totalCount }
      closed: pullRequests(states: CLOSED) { totalCount }
    }
    ... on Organization { databaseId name description location websiteUrl twitterUsername createdAt }
  }`;

type YearPart = { year: number; from: string; to: string };

const yearsOf = (owner: Owner): number[] =>
  [...(owner.contributionsCollection?.contributionYears ?? [])].sort((a, b) => b - a);

function yearFields({ year, from, to }: YearPart): string {
  const range = `from: "${year}-${from}T00:00:00Z", to: "${year}-${to}T23:59:59Z"`;
  return `y${year}: contributionsCollection(${range}) {
    totalCommitContributions totalPullRequestContributions totalPullRequestReviewContributions totalIssueContributions restrictedContributionsCount
    contributionCalendar { weeks { contributionDays { date contributionCount } } }
    commitContributionsByRepository(maxRepositories: 100) {
      repository { ${REPO} }
      contributions { totalCount }
      latest: contributions(first: 1, orderBy: { field: OCCURRED_AT, direction: DESC }) { nodes { occurredAt } }
      earliest: contributions(first: 1, orderBy: { field: OCCURRED_AT, direction: ASC }) { nodes { occurredAt } }
    }
    pullRequestReviewContributionsByRepository(maxRepositories: 100) {
      repository { ${REPO} }
      contributions(first: 50) { totalCount nodes { pullRequest { author { __typename login avatarUrl } } } }
    }
    pullRequestContributionsByRepository(maxRepositories: 100) { repository { ${REPO} } contributions { totalCount } }
    issueContributionsByRepository(maxRepositories: 100) { repository { isPrivate } }
    repositoryContributions(first: 100) { nodes { repository { isPrivate } } }
  }`;
}

const KINDS =
  "totalCommitContributions totalPullRequestContributions totalPullRequestReviewContributions totalIssueContributions restrictedContributionsCount";

function monthFields(year: number, months: readonly number[]): string {
  return months
    .map((m) => {
      const from = new Date(Date.UTC(year, m, 1)).toISOString();
      const to = new Date(Date.UTC(year, m + 1, 1) - 1000).toISOString();
      return `m${year}_${String(m + 1).padStart(2, "0")}: contributionsCollection(from: "${from}", to: "${to}") { ${KINDS} }`;
    })
    .join("\n");
}

const reviewersQuery = (first: number) => `query($login: String!) {
  user(login: $login) {
    pullRequests(first: ${first}, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes { repository { isPrivate } reviews(first: 6) { nodes { author { __typename login avatarUrl } } } }
    }
  }
}`;

function identityOf(o: Owner): Identity {
  return {
    login: o.login,
    githubId: o.databaseId,
    name: o.name || null,
    avatar: o.avatarUrl,
    bio: o.bio ?? o.description ?? null,
    company: o.company ?? null,
    location: o.location ?? null,
    website: o.websiteUrl || null,
    twitter: o.twitterUsername ?? null,
    followers: o.followers?.totalCount ?? 0,
    createdAt: o.createdAt,
    kind: o.__typename === "Organization" ? "organization" : "user",
  };
}

const isBot = (w: Who) => !w || w.__typename === "Bot" || w.login.endsWith("[bot]");
const isoDay = (d: number) => new Date(d * DAY * 1000).toISOString().slice(0, 10);

/** A person's contributions by day where GitHub listed them by repository: the public ones and, apart, those a token can see in private repositories, which GitHub counts in the same totals. In the days of `spans` a calendar holds the public ones alone; `year` is the first day of the last 365, when they were listed. */
export type ListedDays = {
  spans: [from: number, to: number][];
  year: number | null;
  open: ByDay;
  unshown: ByDay;
  pulls?: { opened: number; merged: number };
};

/** The pull requests that only carry a branch already merged into another, such as dev into main: their lines are those of the pull requests before them, so counting them counts the lines twice. */
export function promotionsAmong(prs: readonly PrRaw[]): Set<PrRaw> {
  const bases = new Set(
    prs.flatMap((pr) =>
      pr.baseRefName ? [`${pr.repository.nameWithOwner.toLowerCase()}\u0000${pr.baseRefName}`] : [],
    ),
  );
  return new Set(
    prs.filter(
      (pr) =>
        pr.state === "MERGED" &&
        pr.headRefName !== undefined &&
        pr.headRefName !== pr.baseRefName &&
        pr.headRepository?.nameWithOwner.toLowerCase() ===
          pr.repository.nameWithOwner.toLowerCase() &&
        bases.has(`${pr.repository.nameWithOwner.toLowerCase()}\u0000${pr.headRefName}`),
    ),
  );
}

const totalOf = (counts: readonly number[] | undefined) =>
  (counts ?? []).reduce((a, b) => a + b, 0);

/** What a calendar adds up to: its days with a contribution, its longest run of them, the run it ends on, today not needed for it, and all its contributions. */
export function calendarTotals(
  days: readonly number[],
): Pick<Profile["totals"], "activeDays" | "longestStreak" | "currentStreak" | "contributions"> {
  let longest = 0;
  let run = 0;
  for (const n of days) {
    run = n > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  let current = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if ((days[i] ?? 0) > 0) current++;
    else if (i === days.length - 1) continue;
    else break;
  }
  return {
    activeDays: days.filter((n) => n > 0).length,
    longestStreak: longest,
    currentStreak: current,
    contributions: totalOf(days),
  };
}

/** Turns GitHub's answers about a person into their Profile: all of it for the person themselves, else public work only, without what `listed` holds of private repositories, on the days it lists and in every total. */
export function assemble(
  owner: Owner,
  years: Record<string, YearRaw>,
  prs: PrRaw[] | null,
  reviewers: Who[][],
  scope: Profile["scope"],
  at: number,
  requests: number,
  since?: number,
  kinds?: Record<string, MonthRaw>,
  listed?: ListedDays,
  missing: number[] = [],
): Profile {
  const identity = identityOf(owner);
  const me = identity.login.toLowerCase();
  const shown = (r: Repo) => scope === "self" || !r.isPrivate;
  const open = scope === "self" ? undefined : listed;
  const less = Object.entries(open?.unshown ?? {}).map(
    ([day, counts]) => [Number(day), counts] as const,
  );
  const lessIn = (start: string) => {
    const out = [0, 0, 0, 0];
    for (const [day, counts] of less)
      if (isoDay(day).startsWith(start)) out.forEach((n, i) => (out[i] = n + (counts[i] ?? 0)));
    const [commits = 0, pulls = 0, reviews = 0, issues = 0] = out;
    return { commits, pulls, reviews, issues };
  };
  const repos = new Map<string, ProfileRepo>();
  const repo = (r: Repo): ProfileRepo => {
    const key = r.nameWithOwner.toLowerCase();
    let found = repos.get(key);
    if (!found) {
      const [o = "", n = ""] = r.nameWithOwner.split("/");
      found = {
        owner: o,
        name: n,
        private: r.isPrivate,
        stars: r.stargazerCount,
        language: r.primaryLanguage?.name ?? null,
        colour: r.primaryLanguage?.color ?? null,
        commits: 0,
        prsOpened: 0,
        prsMerged: 0,
        reviews: 0,
        linesAdded: 0,
        linesRemoved: 0,
        first: null,
        last: null,
      };
      repos.set(key, found);
    }
    return found;
  };
  const touch = (r: ProfileRepo, iso: string | null | undefined) => {
    if (!iso) return;
    if (!r.first || iso < r.first) r.first = iso;
    if (!r.last || iso > r.last) r.last = iso;
  };
  const partners = new Map<string, Partner>();
  const partner = (w: Who) => {
    if (!w || isBot(w) || w.login.toLowerCase() === me) return null;
    const key = w.login.toLowerCase();
    let p = partners.get(key);
    if (!p) {
      p = { login: w.login, avatar: w.avatarUrl, reviewedTheirs: 0, reviewedYours: 0 };
      partners.set(key, p);
    }
    return p;
  };

  const yearList: ProfileYear[] = [];
  const daily = new Map<number, number>();
  for (const [k, y] of Object.entries(years)) {
    const year = Number(k.slice(1));
    const languages = new Map<string, { name: string; colour: string | null; commits: number }>();
    const top = new Map<string, { repo: string; commits: number; private: boolean }>();
    for (const c of y.commitContributionsByRepository) {
      if (!shown(c.repository)) continue;
      const lang = c.repository.primaryLanguage;
      if (lang) {
        const l = languages.get(lang.name) ?? { name: lang.name, colour: lang.color, commits: 0 };
        l.commits += c.contributions.totalCount;
        languages.set(lang.name, l);
      }
      const name = c.repository.nameWithOwner;
      const most = top.get(name) ?? { repo: name, commits: 0, private: c.repository.isPrivate };
      most.commits += c.contributions.totalCount;
      top.set(name, most);
      const r = repo(c.repository);
      r.commits += c.contributions.totalCount;
      touch(r, c.latest.nodes[0]?.occurredAt);
      touch(r, c.earliest.nodes[0]?.occurredAt);
    }
    if (!prs)
      for (const c of y.pullRequestContributionsByRepository ?? []) {
        if (!shown(c.repository)) continue;
        repo(c.repository).prsOpened += c.contributions.totalCount;
      }
    for (const c of y.pullRequestReviewContributionsByRepository) {
      if (!shown(c.repository)) continue;
      for (const n of c.contributions.nodes) {
        const p = partner(n.pullRequest.author);
        if (p) p.reviewedTheirs++;
      }
      repo(c.repository).reviews += c.contributions.totalCount;
    }
    for (const w of y.contributionCalendar.weeks)
      for (const d of w.contributionDays) daily.set(dayOf(d.date), d.contributionCount);
    const not = lessIn(String(year));
    yearList.push({
      year,
      commits: Math.max(0, y.totalCommitContributions - not.commits),
      prs: Math.max(0, y.totalPullRequestContributions - not.pulls),
      reviews: Math.max(0, y.totalPullRequestReviewContributions - not.reviews),
      issues: Math.max(0, y.totalIssueContributions - not.issues),
      hidden: scope === "self" ? y.restrictedContributionsCount : 0,
      languages: [...languages.values()].sort((a, b) => b.commits - a.commits).slice(0, 8),
      top: [...top.values()].sort((a, b) => b.commits - a.commits).slice(0, 5),
    });
  }
  yearList.sort((a, b) => a.year - b.year);
  for (const [from, to] of open?.spans ?? [])
    for (let day = from; day <= to; day++) {
      const n = totalOf(open?.open[day]);
      if (n > 0 || daily.has(day)) daily.set(day, n);
    }

  const keptPrs: ProfilePr[] = [];
  const merges: number[] = [];
  let linesAdded = 0;
  let linesRemoved = 0;
  for (const list of reviewers)
    for (const w of list) {
      const p = partner(w);
      if (p) p.reviewedYours++;
    }
  const read = prs?.filter((pr) => shown(pr.repository)) ?? [];
  const promotion = promotionsAmong(read);
  for (const pr of read) {
    const counted = !promotion.has(pr);
    if (pr.state === "MERGED" && pr.mergedAt) {
      merges.push((Date.parse(pr.mergedAt) - Date.parse(pr.createdAt)) / 3_600_000);
      if (counted) {
        linesAdded += pr.additions;
        linesRemoved += pr.deletions;
      }
    }
    const r = repo(pr.repository);
    r.prsOpened++;
    touch(r, pr.createdAt);
    if (pr.state === "MERGED") {
      r.prsMerged++;
      if (counted) {
        r.linesAdded += pr.additions;
        r.linesRemoved += pr.deletions;
      }
    }
    keptPrs.push({
      repo: pr.repository.nameWithOwner,
      number: pr.number,
      title: pr.title,
      state: pr.state,
      createdAt: pr.createdAt,
      mergedAt: pr.mergedAt,
      additions: pr.additions,
      deletions: pr.deletions,
      ...(counted ? {} : { promotion: true }),
      private: pr.repository.isPrivate,
      stars: pr.repository.stargazerCount,
    });
  }
  merges.sort((a, b) => a - b);

  const today = Math.floor(at / DAY);
  const days = [...daily.keys()];
  const firstDay = days.length > 0 ? Math.min(...days) : today;
  const calendar = Array.from(
    { length: Math.max(0, today - firstDay + 1) },
    (_, i) => daily.get(firstDay + i) ?? 0,
  );
  const months = new Map<string, ProfileMonth>();
  const month = (key: string) => {
    let m = months.get(key);
    if (!m) {
      m = { month: key, contributions: 0, prsMerged: 0 };
      months.set(key, m);
    }
    return m;
  };
  calendar.forEach((n, i) => {
    if (n > 0)
      month(new Date((firstDay + i) * DAY * 1000).toISOString().slice(0, 7)).contributions += n;
  });
  for (const pr of read) if (pr.mergedAt) month(pr.mergedAt.slice(0, 7)).prsMerged++;
  withOutcomes(month, read);
  for (const [k, c] of Object.entries(kinds ?? {})) {
    const key = `${k.slice(1, 5)}-${k.slice(6, 8)}`;
    const not = lessIn(key);
    const counts = {
      commits: Math.max(0, c.totalCommitContributions - not.commits),
      prs: Math.max(0, c.totalPullRequestContributions - not.pulls),
      reviews: Math.max(0, c.totalPullRequestReviewContributions - not.reviews),
      issues: Math.max(0, c.totalIssueContributions - not.issues),
      hidden: scope === "self" ? c.restrictedContributionsCount : 0,
    };
    if (Object.values(counts).some((n) => n > 0)) month(key).kinds = counts;
  }

  const sum = (f: (y: ProfileYear) => number) => yearList.reduce((n, y) => n + f(y), 0);
  const first = open?.year ?? null;
  const eachDay = (kind: number) =>
    Array.from({ length: PERSON_DAYS }, (_, i) => open?.open[(first ?? 0) + i]?.[kind] ?? 0);
  return {
    identity,
    fetchedAt: at,
    scope,
    totals: {
      prsOpened: pullsOf(owner),
      prsMerged: owner.merged?.totalCount ?? 0,
      prsClosed: owner.closed?.totalCount ?? 0,
      prsOpen: owner.open?.totalCount ?? 0,
      reviews: sum((y) => y.reviews),
      commits: sum((y) => y.commits),
      issues: sum((y) => y.issues),
      hidden: sum((y) => y.hidden),
      linesAdded: prs ? linesAdded : null,
      linesRemoved: prs ? linesRemoved : null,
      hoursToMerge:
        merges.length > 0
          ? (merges[Math.floor((merges.length - 1) / 2)]! +
              merges[Math.ceil((merges.length - 1) / 2)]!) /
            2
          : null,
      ...calendarTotals(calendar),
    },
    years: yearList,
    months: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1)),
    calendar: { firstDay, days: calendar },
    ...(first === null
      ? {}
      : {
          year: {
            firstDay: first,
            commits: eachDay(COMMITS),
            reviews: eachDay(REVIEWS),
            ...(open?.pulls ? { pulls: open.pulls } : {}),
          },
        }),
    repositories: [...repos.values()].sort(
      (a, b) => b.prsMerged * 3 + b.commits + b.reviews - (a.prsMerged * 3 + a.commits + a.reviews),
    ),
    partners: [...partners.values()]
      .sort((a, b) => b.reviewedTheirs + b.reviewedYours - (a.reviewedTheirs + a.reviewedYours))
      .slice(0, 12),
    prs: keptPrs,
    read: {
      prs: read.length,
      prsTotal: pullsOf(owner),
      requests,
      complete: prs !== null,
      reviewed: reviewers.length,
      ...(prs !== null && since !== undefined ? { since } : {}),
      ...(prs !== null ? { branches: true } : {}),
      ...(missing.length > 0 ? { missing } : {}),
    },
  };
}

const pullsOf = (owner: Owner): number =>
  (owner.merged?.totalCount ?? 0) + (owner.open?.totalCount ?? 0) + (owner.closed?.totalCount ?? 0);

async function fetchOwner(gh: GraphQL, login: string): Promise<Owner | null> {
  const data = await graphql<{ repositoryOwner: Owner | null }>(
    gh,
    `query($login: String!) { ${OWNER} }`,
    { login },
  );
  return data.repositoryOwner;
}

type PullCounts = Record<"merged" | "open" | "closed", { issueCount: number }> &
  Partial<Record<"openedLately" | "mergedLately", { issueCount: number }>>;

const PUBLIC_PULLS = `query($merged: String!, $open: String!, $closed: String!, $openedLately: String!, $mergedLately: String!) {
  ${["merged", "open", "closed", "openedLately", "mergedLately"].map((which) => `${which}: search(query: $${which}, type: ISSUE) { issueCount }`).join("\n  ")}
}`;

async function countPublicPulls(
  gh: GraphQL,
  owner: Owner,
  at: number,
): Promise<{ owner: Owner; pulls?: ListedDays["pulls"] }> {
  const of = `author:${owner.login} is:pr is:public`;
  const today = Math.floor(at / DAY);
  const lately = `${isoDay(today - PERSON_DAYS + 1)}..${isoDay(today)}`;
  const found = await graphql<PullCounts>(gh, PUBLIC_PULLS, {
    merged: `${of} is:merged`,
    open: `${of} is:open`,
    closed: `${of} is:closed is:unmerged`,
    openedLately: `${of} created:${lately}`,
    mergedLately: `${of} is:merged merged:${lately}`,
  });
  return {
    owner: {
      ...owner,
      merged: { totalCount: found.merged.issueCount },
      open: { totalCount: found.open.issueCount },
      closed: { totalCount: found.closed.issueCount },
    },
    ...(found.openedLately && found.mergedLately
      ? {
          pulls: {
            opened: found.openedLately.issueCount,
            merged: found.mergedLately.issueCount,
          },
        }
      : {}),
  };
}

const holdsPrivate = (y: YearRaw): boolean =>
  [
    ...y.commitContributionsByRepository,
    ...y.pullRequestReviewContributionsByRepository,
    ...(y.pullRequestContributionsByRepository ?? []),
    ...(y.issueContributionsByRepository ?? []),
    ...(y.repositoryContributions?.nodes ?? []),
  ].some((c) => c?.repository.isPrivate);

async function fetchListed(
  db: Db,
  gh: GraphQL,
  login: string,
  read: Promise<Record<string, YearRaw>>,
  at: number,
): Promise<{ listed: ListedDays; missing: number[] }> {
  const firstDay = Math.floor(at / DAY) - PERSON_DAYS + 1;
  const newest = readYear(gh, login, firstDay, "public").then(
    async (year) => {
      await keepDays(db, login, "public", year.read, at);
      return { year, error: null };
    },
    (error: unknown) => ({ year: null, error }),
  );
  newest.catch(() => undefined);
  const mixed = Object.entries(await read).flatMap(([key, y]) =>
    y.restrictedContributionsCount > 0 || holdsPrivate(y) ? [Number(key.slice(1))] : [],
  );
  const older = await Promise.all(
    mixed.map(async (y) => {
      const span: [number, number] = [
        dayOf(`${y}-01-01`),
        Math.min(dayOf(`${y}-12-31`), firstDay - 1),
      ];
      const found =
        span[1] < span[0]
          ? []
          : await listContributions(gh, login, ...span).catch((e: unknown) => {
              if (unanswered(e)) return null;
              throw e;
            });
      return { y, span, found };
    }),
  );
  const { year, error } = await newest;
  if (!year && (!unanswered(error) || mixed.some((y) => dayOf(`${y}-12-31`) >= firstDay)))
    throw error;
  const all = [...(year?.listed ?? []), ...older.flatMap((o) => o.found ?? [])];
  return {
    listed: {
      spans: [
        ...older.flatMap((o) => (o.found && o.span[0] <= o.span[1] ? [o.span] : [])),
        ...(year ? [[firstDay, firstDay + PERSON_DAYS - 1] as [number, number]] : []),
      ],
      year: year ? firstDay : null,
      open: byDay(all.filter((c) => !c.private)),
      unshown: byDay(all.filter((c) => c.private)),
    },
    missing: older.flatMap((o) => (o.found ? [] : [o.y])),
  };
}

type Raw = {
  owner: Owner;
  at?: number;
  years: Record<string, YearRaw>;
  missing?: number[];
  reviewers?: Who[][];
  months?: Record<string, MonthRaw>;
  listed?: ListedDays;
};

/** A year as GitHub gave it without the private repositories in it, which a public copy counts nothing of and keeps no name of. */
function withoutPrivate(y: YearRaw): YearRaw {
  const open = <T extends { repository: { isPrivate: boolean } }>(list: T[] | undefined): T[] =>
    (list ?? []).filter((c) => !c.repository.isPrivate);
  return {
    ...y,
    commitContributionsByRepository: open(y.commitContributionsByRepository),
    pullRequestReviewContributionsByRepository: open(y.pullRequestReviewContributionsByRepository),
    pullRequestContributionsByRepository: open(y.pullRequestContributionsByRepository),
    issueContributionsByRepository: open(y.issueContributionsByRepository),
    repositoryContributions: {
      nodes: (y.repositoryContributions?.nodes ?? []).filter((n) => !n?.repository.isPrivate),
    },
  };
}

function joinedYear(a: YearRaw, b: YearRaw): YearRaw {
  return {
    totalCommitContributions: a.totalCommitContributions + b.totalCommitContributions,
    totalPullRequestContributions:
      a.totalPullRequestContributions + b.totalPullRequestContributions,
    totalPullRequestReviewContributions:
      a.totalPullRequestReviewContributions + b.totalPullRequestReviewContributions,
    totalIssueContributions: a.totalIssueContributions + b.totalIssueContributions,
    restrictedContributionsCount: a.restrictedContributionsCount + b.restrictedContributionsCount,
    contributionCalendar: {
      weeks: [...a.contributionCalendar.weeks, ...b.contributionCalendar.weeks],
    },
    commitContributionsByRepository: [
      ...a.commitContributionsByRepository,
      ...b.commitContributionsByRepository,
    ],
    pullRequestReviewContributionsByRepository: [
      ...a.pullRequestReviewContributionsByRepository,
      ...b.pullRequestReviewContributionsByRepository,
    ],
    pullRequestContributionsByRepository: [
      ...(a.pullRequestContributionsByRepository ?? []),
      ...(b.pullRequestContributionsByRepository ?? []),
    ],
    issueContributionsByRepository: [
      ...(a.issueContributionsByRepository ?? []),
      ...(b.issueContributionsByRepository ?? []),
    ],
    repositoryContributions: {
      nodes: [
        ...(a.repositoryContributions?.nodes ?? []),
        ...(b.repositoryContributions?.nodes ?? []),
      ],
    },
  };
}

async function fetchYears(
  gh: GraphQL,
  owner: Owner,
): Promise<{ years: Record<string, YearRaw>; missing: number[] }> {
  const wanted = yearsOf(owner);
  const ask = (part: YearPart): Promise<YearRaw | null> =>
    graphql<{ user: Partial<Record<string, YearRaw | null>> | null }>(
      gh,
      `query($login: String!) { user(login: $login) { ${yearFields(part)} } }`,
      { login: owner.login },
    ).then(
      (a) => a.user?.[`y${part.year}`] ?? null,
      (e: unknown) => {
        if (unanswered(e)) return null;
        throw e;
      },
    );
  const answers = await Promise.all(
    wanted.map(async (year) => {
      const whole = await ask({ year, from: "01-01", to: "12-31" });
      if (whole) return whole;
      const [first, second] = await Promise.all([
        ask({ year, from: "01-01", to: "06-30" }),
        ask({ year, from: "07-01", to: "12-31" }),
      ]);
      return first && second ? joinedYear(first, second) : null;
    }),
  );
  if (wanted.length > 0 && !answers[0])
    throw new SiteError(502, "GitHub did not answer for this year. Try again in a few minutes.");
  return {
    years: Object.fromEntries(
      wanted.flatMap((year, i) => (answers[i] ? [[`y${year}`, answers[i]]] : [])),
    ),
    missing: wanted.filter((_, i) => !answers[i]),
  };
}

async function fetchMonths(gh: GraphQL, owner: Owner): Promise<Record<string, MonthRaw>> {
  const until = now();
  const ask = async (year: number, months: number[]): Promise<Record<string, MonthRaw>> => {
    if (months.length === 0) return {};
    const answer = await graphql<{ user: Record<string, MonthRaw> | null }>(
      gh,
      `query($login: String!) { user(login: $login) { ${monthFields(year, months)} } }`,
      { login: owner.login },
    ).catch((e: unknown) => (unanswered(e) && months.length > 3 ? null : { user: null }));
    if (answer) return answer.user ?? {};
    const middle = Math.ceil(months.length / 2);
    const both = await Promise.all([
      ask(year, months.slice(0, middle)),
      ask(year, months.slice(middle)),
    ]);
    return { ...both[0], ...both[1] };
  };
  const answers = await Promise.all(
    yearsOf(owner).map((year) =>
      ask(
        year,
        Array.from({ length: 12 }, (_, m) => m).filter((m) => Date.UTC(year, m, 1) / 1000 <= until),
      ),
    ),
  );
  return Object.assign({}, ...answers) as Record<string, MonthRaw>;
}

async function fetchPrs(
  gh: GraphQL,
  owner: Owner,
  scope: Profile["scope"],
  since?: number,
): Promise<PrRaw[]> {
  const from = since === undefined ? 0 : new Date(since * 1000).getUTCFullYear();
  const prs = await searchPrs(
    gh,
    owner.login,
    yearsOf(owner).filter((year) => year >= from),
    since,
    scope === "public",
    pullsOf(owner),
  );
  return prs.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

async function fetchReviewers(
  gh: GraphQL,
  login: string,
  scope: Profile["scope"],
): Promise<Who[][]> {
  type Recent = {
    user: {
      pullRequests: {
        nodes: { repository: { isPrivate: boolean }; reviews: { nodes: { author: Who }[] } }[];
      };
    } | null;
  };
  for (const first of REVIEWED_PAGES) {
    const recent = await graphql<Recent>(gh, reviewersQuery(first), { login }).catch(
      (e: unknown) => {
        if (unanswered(e)) return null;
        throw e;
      },
    );
    if (recent)
      return (recent.user?.pullRequests.nodes ?? [])
        .filter((n) => scope === "self" || !n.repository.isPrivate)
        .map((n) => n.reviews.nodes.map((r) => r.author));
  }
  return [];
}

function nameOf(login: string): string {
  if (!isLogin(login)) throw new SiteError(404, "That is not a GitHub username.");
  return login;
}

async function scopeOf(viewer: ProfileViewer, login: string): Promise<Profile["scope"]> {
  const mine = await viewer.login().catch(() => null);
  return mine && mine.toLowerCase() === login.toLowerCase() ? "self" : "public";
}

function gh(deps: ProfileDeps, token: string | null, count: { requests: number }): GraphQL {
  if (!token) throw new SiteError(401, TOKEN_LOST, { reason: "token_lost" });
  return { api: deps.github.api, token, fetcher: deps.github.fetcher, count };
}

const shownTo = (identity: Identity, chosen: Choices, self: boolean): Identity =>
  self || chosen.showLocation ? identity : { ...identity, location: null };

/** Who a GitHub login is, at once from the stored copy, which is read again behind it when it is over a day old, else from GitHub for someone signed in, with their own token only; a hidden person is only "hidden", except to themselves. */
export async function lookupProfile(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
): Promise<ProfileLookup & { requests: number }> {
  if (!isLogin(login)) return { status: "not_found", login, requests: 0 };
  const self = (await scopeOf(viewer, login)) === "self";
  const chosen = await choicesOf(deps, login);
  if (chosen.hidden && !self) return { status: "hidden", login, requests: 0 };
  const kept = await keptIdentity(deps.db, login);
  const said = (
    identity: Identity,
    fetchedAt: number | null,
    requests: number,
  ): ProfileLookup & { requests: number } =>
    identity.kind === "organization"
      ? { status: "organization", login: identity.login, identity, requests }
      : {
          status: "ok",
          identity: shownTo(identity, chosen, self),
          hidden: chosen.hidden,
          self,
          fetchedAt,
          requests,
        };
  const member = await isMember(viewer);
  const count = { requests: 0 };
  const ask = async (): Promise<Identity | null> => {
    const token = await viewer.token().catch(() => null);
    const owner = await fetchOwner(gh(deps, token, count), login);
    if (!owner) return null;
    stashOwner(login, self ? "self" : "public", owner);
    const identity = identityOf(owner);
    await keepIdentity(deps.db, identity, now());
    return identity;
  };
  if (kept) {
    if (member && kept.identityAt <= now() - PROFILE_FOR)
      void once(`${login.toLowerCase()}:owner`, ask).catch(() => null);
    return said(kept.identity, kept.fetchedAt, 0);
  }
  if (!member) throw new NotRead();
  const identity = await ask();
  return identity
    ? said(identity, null, count.requests)
    : { status: "not_found", login, requests: count.requests };
}

const owners = new Map<string, { at: number; owner: Owner }>();

const ownerKey = (login: string, scope: Profile["scope"]) => `${login.toLowerCase()}:${scope}`;

function stashOwner(login: string, scope: Profile["scope"], owner: Owner) {
  owners.set(ownerKey(login, scope), { at: Date.now(), owner });
  if (owners.size > 200) owners.delete(owners.keys().next().value as string);
}

function takeOwner(login: string, scope: Profile["scope"]): Owner | undefined {
  const kept = owners.get(ownerKey(login, scope));
  owners.delete(ownerKey(login, scope));
  return kept && Date.now() - kept.at < 120_000 ? kept.owner : undefined;
}

const inflight = new Map<string, Promise<unknown>>();
const asking = new Map<string, Promise<Owner>>();

function once<T>(key: string, run: () => Promise<T>): Promise<T> {
  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const started = run().finally(() => inflight.delete(key));
  inflight.set(key, started);
  return started;
}

async function save(db: Db, scope: Profile["scope"], profile: Profile, raw: Raw) {
  await noteSeenClosed(
    db,
    profile.repositories.filter((r) => r.private).map((r) => ({ name: `${r.owner}/${r.name}` })),
  );
  await keepProfile(db, scope, profile, raw, now());
}

const named = new WeakMap<Profile, string[]>();

/** A Profile as it was stored, without the repositories the Site knows closed since: they are in none of its lists, and its totals, which name nothing, stay. */
export async function stillOpen(db: Db, p: Profile): Promise<Profile> {
  const { identity, ...said } = p;
  const names = named.get(p) ?? repositoriesIn(said);
  named.set(p, names);
  const closed = await closedAmong(
    db,
    names.map((name) => ({ name, githubId: null })),
    p.fetchedAt,
  );
  if (closed.size === 0) return p;
  const open = withoutRepositories(said, closed);
  return { ...(open ?? { ...said, years: [], repositories: [], prs: [] }), identity };
}

/** A public Profile as it is shown now: without the repositories closed since, its last 365 days those of the newest read of the person's days, so that every page counts the same, and a calendar that ended yesterday carried on to today. */
export async function asShown(db: Db, stored: Profile, at: number = now()): Promise<Profile> {
  const p = await stillOpen(db, stored);
  const row = await keptDays(db, p.identity.login, "public");
  const newer = row && row.fetchedAt > p.fetchedAt && countsAll(row.data) ? row.data : null;
  let last = p.calendar.firstDay + p.calendar.days.length - 1;
  const today = Math.floor(at / DAY);
  if (!newer && (today <= last || today - last > 2)) return p;
  const daily = new Map(p.calendar.days.map((n, i) => [p.calendar.firstDay + i, n]));
  const year = newer && yearTotals(newer.repositories);
  if (newer && year) {
    year.all.forEach((n, i) => {
      if (n > 0 || daily.has(newer.firstDay + i)) daily.set(newer.firstDay + i, n);
    });
    last = Math.max(last, newer.firstDay + PERSON_DAYS - 1);
  }
  const carried = daily.size > 0 && today - last > 0 && today - last <= 2;
  if (carried) last = today;
  if (!carried && !newer) return p;
  const firstDay = Math.min(last, ...daily.keys());
  const days = Array.from({ length: last - firstDay + 1 }, (_, i) => daily.get(firstDay + i) ?? 0);
  return {
    ...p,
    totals: { ...p.totals, ...calendarTotals(days) },
    calendar: { firstDay, days },
    ...(newer && year
      ? {
          year: {
            firstDay: newer.firstDay,
            commits: year.commits,
            reviews: year.reviews,
            ...(p.year?.pulls && p.year.firstDay === newer.firstDay ? { pulls: p.year.pulls } : {}),
          },
        }
      : {}),
  };
}

const NOBODY = "GitHub has no person by that name.";
const HIDDEN = "This person has chosen to stay out of comparisons, so their Profile is hidden.";

async function toViewer(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  read: Profile,
): Promise<Profile> {
  if (read.scope === "self") return read;
  const chosen = await choicesOf(deps, login);
  if (chosen.hidden) throw new SiteError(404, HIDDEN);
  const p = await asShown(deps.db, read);
  const open = { ...p, identity: shownTo(p.identity, chosen, false) };
  return viewer.plain ? open : withPrivateWork(deps.db, open, viewer.sees);
}

/** A person's Profile, their own private work only when they are the viewer and what private work they chose to show otherwise, from a copy at most a day old, else read from GitHub with the viewer's own token; `full` waits for their pull requests too, only those opened from `since` (seconds) when given. Nobody signed in gets only the stored copy, and a `plain` viewer nothing of the private work. The numbers for anyone but the person count public work only, whoever's token read them. */
export async function readProfile(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  wanted = false,
  since?: number,
): Promise<Profile> {
  return toViewer(deps, viewer, login, await readOne(deps, viewer, login, wanted, since));
}

type Failure = { at: number; error: unknown; token: string | null };

const failures = new Map<string, Failure>();
const behind = new Map<string, Promise<void>>();

function failureOf(key: string, token: string | null): Failure | null {
  const found = failures.get(key);
  if (!found) return null;
  const theirs = found.error instanceof SiteError && [401, 503].includes(found.error.status);
  return theirs && found.token !== token ? null : found;
}

async function identityNow(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
): Promise<Identity> {
  const found = await lookupProfile(deps, viewer, login);
  if (found.status === "hidden") throw new SiteError(404, HIDDEN);
  if (found.status !== "ok") throw new SiteError(404, NOBODY);
  return found.identity;
}

/** A Profile of which only the person is known: everything else of it is being read. */
function comingOf(identity: Identity, scope: Profile["scope"]): Profile {
  return {
    identity,
    fetchedAt: 0,
    scope,
    totals: {
      prsOpened: 0,
      prsMerged: 0,
      prsClosed: 0,
      prsOpen: 0,
      reviews: 0,
      commits: 0,
      issues: 0,
      hidden: 0,
      linesAdded: null,
      linesRemoved: null,
      hoursToMerge: null,
      ...calendarTotals([]),
    },
    years: [],
    months: [],
    calendar: { firstDay: Math.floor(now() / DAY), days: [] },
    repositories: [],
    partners: [],
    prs: [],
    read: { prs: 0, prsTotal: 0, requests: 0, complete: false, reading: true, waiting: true },
  };
}

/** A person's Profile at once when any of it is stored, whatever its age, while what is missing or old is read behind it: `read.reading` says so, and `read.failed` that GitHub did not answer in the last minutes, when it is not asked until then unless `again`. With nothing stored it waits for GitHub, and so does a `full` one for the pull requests when none are stored; with `wait` false it waits for neither, or `soon` milliseconds for a read that ends by then, and one of which nothing is stored yet has only the person and `read.waiting`. */
export async function profileNow(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  {
    full = false,
    since,
    wait = true,
    again = false,
    soon = 0,
  }: { full?: boolean; since?: number; wait?: boolean; again?: boolean; soon?: number } = {},
): Promise<Profile> {
  nameOf(login);
  const read = () => readProfile(deps, viewer, login, full, since);
  if (!(await isMember(viewer))) return read();
  const scope = await scopeOf(viewer, login);
  const token = await viewer.token().catch(() => null);
  const key = `${login.toLowerCase()}:${scope}`;
  if (again) failures.delete(key);
  const have = await keptOf(deps.db, login, scope);
  const { profile } = have;
  if (profile && enough(have, full, since)) return toViewer(deps, viewer, login, profile);
  if (wait && (!profile || (full && !keeps(profile, since)))) return read();
  const failure = failureOf(key, token);
  const failed = !!failure && failure.at > now() - (profile ? FAILED_FOR : REFUSED_FOR);
  if (!profile && failed) throw failure.error;
  const shown = profile
    ? await toViewer(deps, viewer, login, profile)
    : comingOf(await identityNow(deps, viewer, login), scope);
  const job = `${key}:${full}:${since ?? ""}`;
  if (failed) holdsUntil(Date.now() + GITHUB_LIVE_FOR);
  else {
    const reading =
      behind.get(job) ??
      aside(() => readOne(deps, viewer, login, full, since, true))
        .then(
          async () =>
            enough(await keptOf(deps.db, login, scope), full, since)
              ? null
              : new SiteError(502, "GitHub did not answer for all of it."),
          (e: unknown) => e ?? new Error("GitHub could not be read."),
        )
        .catch((e: unknown) => e)
        .then((error) => {
          behind.delete(job);
          if (error === null) failures.delete(key);
          else failures.set(key, { at: now(), error, token });
          if (failures.size > 1000) failures.delete(failures.keys().next().value as string);
        });
    behind.set(job, reading);
    if (soon > 0 && (await Promise.race([reading.then(() => true), sleep(soon, false)])))
      return profileNow(deps, viewer, login, { full, since, wait });
    notAgain();
  }
  return {
    ...shown,
    read: { ...shown.read, ...(failed ? { failed: true } : { reading: true }) },
  };
}

type Kept = { profile: Profile | null; months: boolean; fresh: boolean };

async function keptOf(db: Db, login: string, scope: Profile["scope"]): Promise<Kept> {
  const kept: KeptProfile | null = await keptProfile(db, login, scope);
  const profile = kept?.profile ?? null;
  const age = now() - (kept?.fetchedAt ?? 0);
  return {
    profile,
    months: kept?.months ?? false,
    fresh:
      !!profile &&
      age < (profile.read.missing ? MISSING_FOR : PROFILE_FOR) &&
      (scope === "self" || kept?.listed === true) &&
      (!profile.read.complete || profile.read.branches === true),
  };
}

const enough = (have: Kept, full: boolean, since?: number): boolean =>
  have.fresh &&
  !!have.profile &&
  (have.months || (!full && !have.profile.read.complete)) &&
  (!full || holds(have.profile, since));

/** Whether a Profile holds the pull requests a read asks for, counted as they are now: all of them, or those from `since` on. */
export function holds(p: Profile, since?: number): boolean {
  return p.read.branches === true && keeps(p, since);
}

/** Whether a Profile holds the pull requests a read asks for, however they were counted when it was read. */
export function keeps(p: Profile, since?: number): boolean {
  return p.read.complete && (p.read.since === undefined || (since ?? 0) >= p.read.since);
}

function readFrom(read: Profile["read"] | undefined, full: boolean, since?: number) {
  if (!read?.complete) return since;
  if (!full) return read.since;
  return read.since === undefined || since === undefined ? undefined : Math.min(read.since, since);
}

async function readOne(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  wanted: boolean,
  since?: number,
  patient = false,
): Promise<Profile> {
  nameOf(login);
  const member = await isMember(viewer);
  const scope = await scopeOf(viewer, login);
  const chosen = await choicesOf(deps, login);
  if (chosen.hidden && scope !== "self") throw new SiteError(404, HIDDEN);
  const have = await keptOf(deps.db, login, scope);
  const kept = have.profile;
  if (kept && (!member || enough(have, wanted, since))) return kept;
  if (!member) throw new NotRead();
  const whole = wanted || !!kept?.read.complete;
  const from = readFrom(kept?.read, wanted, since);
  const key = `${login.toLowerCase()}:${scope}`;
  const count = { requests: 0 };
  const client = async (later = false): Promise<GraphQL> => ({
    ...gh(deps, await viewer.token().catch(() => null), count),
    later,
    patient,
  });
  const made = (raw: Raw, prs: PrRaw[] | null) =>
    assemble(
      raw.owner,
      raw.years,
      prs,
      raw.reviewers ?? [],
      scope,
      raw.at ?? now(),
      count.requests,
      prs ? from : undefined,
      raw.months,
      raw.listed,
      raw.missing,
    );
  const whoIs = async (): Promise<Owner> => {
    const found = takeOwner(login, scope) ?? (await fetchOwner(await client(), login));
    if (!found || found.__typename !== "User") throw new SiteError(404, NOBODY);
    return found;
  };
  const readFirst = async (who: Promise<Owner>): Promise<Raw> => {
    const [c, found] = await Promise.all([client(), who]);
    const at = now();
    const years = fetchYears(c, found);
    const [counted, read, reviewers, open] = await Promise.all([
      scope === "public" ? countPublicPulls(c, found, at) : { owner: found, pulls: undefined },
      years,
      fetchReviewers(c, found.login, scope).catch(() => undefined),
      scope === "public"
        ? fetchListed(
            deps.db,
            c,
            found.login,
            years.then((y) => y.years),
            at,
          )
        : null,
    ]);
    const missing = [...read.missing, ...(open?.missing ?? [])];
    const raw: Raw = {
      owner: counted.owner,
      at,
      years: Object.fromEntries(
        Object.entries(read.years)
          .filter(([k]) => !missing.includes(Number(k.slice(1))))
          .map(([k, y]) => [k, scope === "public" ? withoutPrivate(y) : y]),
      ),
      missing,
      reviewers,
      listed: open ? { ...open.listed, pulls: counted.pulls } : undefined,
    };
    if (!kept?.read.complete) await save(deps.db, scope, made(raw, null), raw);
    return raw;
  };
  const readRest = async (early: Promise<Raw>): Promise<Profile> => {
    const later = await client(true);
    const who = await (asking.get(key) ?? early.then((raw) => raw.owner));
    const [raw, months, prs] = await Promise.all([
      early,
      early.then((r) => r.months ?? fetchMonths(later, who)),
      fetchPrs(later, who, scope, from).catch((e: unknown) => {
        if (e instanceof SiteError && e.status < 500) throw e;
        return null;
      }),
    ]);
    if (!prs && kept?.read.complete && (!wanted || keeps(kept, since))) return kept;
    const reviewers =
      raw.reviewers ?? (prs ? await fetchReviewers(later, who.login, scope) : undefined);
    const all: Raw = { ...raw, months, reviewers };
    const profile = made(all, prs);
    if (prs || !kept?.read.complete) await save(deps.db, scope, profile, all);
    return profile;
  };
  try {
    const stored = have.fresh ? await rawOf<Raw>(deps.db, login, scope) : null;
    const early = stored
      ? Promise.resolve(stored)
      : once(`${key}:years`, () => {
          const who = whoIs();
          asking.set(key, who);
          return readFirst(who).finally(() => asking.delete(key));
        });
    if (!whole) return made(await early, null);
    early.catch(() => undefined);
    return await once(`${key}:prs:${from ?? "all"}`, () => readRest(early));
  } catch (e) {
    if (kept && (!wanted || keeps(kept, since))) return kept;
    throw e;
  }
}
