import "@tanstack/react-start/server-only";
import { and, eq } from "drizzle-orm";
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
  closedAmong,
  GITHUB_LIVE_FOR,
  holdsUntil,
  noteSeenClosed,
  now,
  schema,
  type Db,
} from "@commitscape/server";
import { graphql, unanswered, type GraphQL } from "./graphql";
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

const { profiles } = schema;

export const PROFILE_FOR = 24 * 3600;
export const PRS_READ = 3000;
const PAGES_A_RANGE = 10;
const YEARS_A_REQUEST = 2;
const SPLITS = 2;
const PR_PAGES = [100, 25] as const;
const REVIEWED_PAGES = [100, 30] as const;
const FAILED_FOR = 5 * 60;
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

type Repo = {
  nameWithOwner: string;
  isPrivate: boolean;
  stargazerCount: number;
  primaryLanguage: { name: string; color: string | null } | null;
};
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
type PrRaw = {
  number: number;
  title: string;
  state: "OPEN" | "MERGED" | "CLOSED";
  createdAt: string;
  mergedAt: string | null;
  additions: number;
  deletions: number;
  repository: Repo;
  baseRefName?: string;
  headRefName?: string;
  headRepository?: { nameWithOwner: string } | null;
  reviews?: { nodes: { author: Who }[] };
};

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

const REPO = "nameWithOwner isPrivate stargazerCount primaryLanguage { name color }";

type YearPart = { year: number; from: string; to: string };

const wholeYear = (year: number): YearPart => ({ year, from: "01-01", to: "12-31" });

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

const prsQuery = (first: number) => `query($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: ${first}, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number title state createdAt mergedAt additions deletions baseRefName headRefName
        headRepository { nameWithOwner }
        repository { ${REPO} }
      }
    }
  }
}`;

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

function withOutcomes(
  month: (key: string) => ProfileMonth,
  prs: Pick<PrRaw, "state" | "createdAt">[],
) {
  for (const pr of prs) {
    const m = month(pr.createdAt.slice(0, 7));
    m.prs ??= { merged: 0, open: 0, closed: 0 };
    m.prs[pr.state === "MERGED" ? "merged" : pr.state === "OPEN" ? "open" : "closed"]++;
  }
}

/** A stored Profile brought up to what the Site now draws: without the commit clock older copies kept, and with the pull requests opened each month, by how they ended, worked out from its pull requests when it was saved before those were counted. */
export function upgraded(stored: Profile): Profile {
  const p: Profile = { ...stored, read: { ...stored.read } };
  Reflect.deleteProperty(p, "clock");
  Reflect.deleteProperty(p.read, "clockAt");
  if (!p.read.complete || p.prs.length === 0 || p.months.some((m) => m.prs)) return p;
  const months = new Map(p.months.map((m) => [m.month, { ...m }]));
  const month = (key: string) => {
    let m = months.get(key);
    if (!m) {
      m = { month: key, contributions: 0, prsMerged: 0 };
      months.set(key, m);
    }
    return m;
  };
  withOutcomes(month, p.prs);
  return { ...p, months: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1)) };
}

/** A person's contributions by day where GitHub listed them by repository: the public ones and, apart, those a token can see in private repositories, which GitHub counts in the same totals. In the days of `spans` a calendar holds the public ones alone; `year` is the first day of the last 365, when they were listed. */
export type ListedDays = {
  spans: [from: number, to: number][];
  year: number | null;
  open: ByDay;
  unshown: ByDay;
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
      prsOpened:
        (owner.merged?.totalCount ?? 0) +
        (owner.open?.totalCount ?? 0) +
        (owner.closed?.totalCount ?? 0),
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
      : { year: { firstDay: first, commits: eachDay(COMMITS), reviews: eachDay(REVIEWS) } }),
    repositories: [...repos.values()].sort(
      (a, b) => b.prsMerged * 3 + b.commits + b.reviews - (a.prsMerged * 3 + a.commits + a.reviews),
    ),
    partners: [...partners.values()]
      .sort((a, b) => b.reviewedTheirs + b.reviewedYours - (a.reviewedTheirs + a.reviewedYours))
      .slice(0, 12),
    prs: keptPrs,
    read: {
      prs: read.length,
      prsTotal:
        (owner.merged?.totalCount ?? 0) +
        (owner.open?.totalCount ?? 0) +
        (owner.closed?.totalCount ?? 0),
      requests,
      complete: prs !== null,
      reviewed: reviewers.length,
      ...(prs !== null && since !== undefined ? { since } : {}),
      ...(prs !== null ? { branches: true } : {}),
      ...(missing.length > 0 ? { missing } : {}),
    },
  };
}

async function fetchOwner(gh: GraphQL, login: string): Promise<Owner | null> {
  const data = await graphql<{ repositoryOwner: Owner | null }>(
    gh,
    `query($login: String!) { ${OWNER} }`,
    { login },
  );
  return data.repositoryOwner;
}

const PUBLIC_PULLS = `query($merged: String!, $open: String!, $closed: String!) {
  ${["merged", "open", "closed"].map((state) => `${state}: search(query: $${state}, type: ISSUE) { issueCount }`).join("\n  ")}
}`;

async function withPublicPulls(gh: GraphQL, owner: Owner): Promise<Owner> {
  const of = `author:${owner.login} is:pr is:public`;
  const found = await graphql<Record<"merged" | "open" | "closed", { issueCount: number }>>(
    gh,
    PUBLIC_PULLS,
    { merged: `${of} is:merged`, open: `${of} is:open`, closed: `${of} is:closed is:unmerged` },
  );
  return {
    ...owner,
    merged: { totalCount: found.merged.issueCount },
    open: { totalCount: found.open.issueCount },
    closed: { totalCount: found.closed.issueCount },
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
  years: Record<string, YearRaw>,
  at: number,
): Promise<{ listed: ListedDays; missing: number[] }> {
  const firstDay = Math.floor(at / DAY) - PERSON_DAYS + 1;
  const mixed = Object.entries(years).flatMap(([key, y]) =>
    y.restrictedContributionsCount > 0 || holdsPrivate(y) ? [Number(key.slice(1))] : [],
  );
  const [year, ...older] = await Promise.all([
    readYear(gh, login, firstDay, "public").catch((e: unknown) => {
      if (unanswered(e) && !mixed.some((y) => dayOf(`${y}-12-31`) >= firstDay)) return null;
      throw e;
    }),
    ...mixed.map(async (y) => {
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
  ]);
  if (year) await keepDays(db, login, "public", year.read, at);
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

const MIXED = /"isPrivate":true|"restrictedContributionsCount":[1-9]/;

/** Whether a stored public copy holds public work only: one read before private work was left out of its days and its numbers does not, unless GitHub gave none to leave out. */
export function publicOnly(row: { data: string | null; raw: string | null }): boolean {
  return (
    (!MIXED.test(row.raw ?? "") && !row.data?.includes('"private":true')) ||
    (JSON.parse(row.raw ?? "{}") as Raw).listed !== undefined
  );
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

async function fetchYears(gh: GraphQL, owner: Owner): Promise<Raw> {
  const years = [...(owner.contributionsCollection?.contributionYears ?? [])].sort((a, b) => b - a);
  const batches: number[][] = [];
  for (let i = 0; i < years.length; i += YEARS_A_REQUEST)
    batches.push(years.slice(i, i + YEARS_A_REQUEST));
  type Answered = Partial<Record<string, YearRaw | null>>;
  const ask = (parts: YearPart[]): Promise<Answered> =>
    graphql<{ user: Answered | null }>(
      gh,
      `query($login: String!) { user(login: $login) { ${parts.map(yearFields).join("\n")} } }`,
      { login: owner.login },
    ).then(
      (a): Answered => a.user ?? {},
      (e: unknown): Answered => {
        if (unanswered(e)) return {};
        throw e;
      },
    );
  const found: Record<string, YearRaw> = {};
  const missing: number[] = [];
  const half = async (year: number, from: string, to: string) =>
    (await ask([{ year, from, to }]))[`y${year}`] ?? null;
  const one = async (year: number, alone: boolean) => {
    const whole = alone ? null : (await ask([wholeYear(year)]))[`y${year}`];
    if (whole) {
      found[`y${year}`] = whole;
      return;
    }
    const [first, second] = await Promise.all([
      half(year, "01-01", "06-30"),
      half(year, "07-01", "12-31"),
    ]);
    if (first && second) found[`y${year}`] = joinedYear(first, second);
    else missing.push(year);
  };
  await Promise.all(
    batches.map(async (batch) => {
      const answer = await ask(batch.map(wholeYear));
      const left = batch.filter((year) => {
        const y = answer[`y${year}`];
        if (y) found[`y${year}`] = y;
        return !y;
      });
      await Promise.all(left.map((year) => one(year, batch.length === 1)));
    }),
  );
  const newest = years[0];
  if (newest !== undefined && missing.includes(newest))
    throw new SiteError(502, "GitHub did not answer for this year. Try again in a few minutes.");
  return { owner, years: found, missing };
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
    (owner.contributionsCollection?.contributionYears ?? []).map((year) =>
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
  raw: Raw,
  scope: Profile["scope"],
  since?: number,
): Promise<{ prs: PrRaw[]; reviewers: Who[][] }> {
  const from = since === undefined ? null : new Date(since * 1000).getUTCFullYear();
  const read = Object.keys(raw.years).map((k) => Number(k.slice(1)));
  const years = [...read, ...(raw.missing ?? [])].filter((y) => from === null || y >= from);
  const [prs, reviewers] = await Promise.all([
    searchPrs(gh, raw.owner.login, years, since, scope === "public"),
    raw.reviewers ?? fetchReviewers(gh, raw.owner.login, scope),
  ]);
  return { prs: prs.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)), reviewers };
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

type Search = {
  search: {
    issueCount: number;
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: (PrRaw | Record<string, never>)[];
  };
};

/** A person's pull requests by searching date ranges, newest year first, from `since` (seconds) when given: a range holding more than 100 is split in two and both halves asked at once, up to PRS_READ; only those in public repositories with `open`. A range GitHub does not answer for is split too, twice at most, and then asked for in smaller pages. */
export async function searchPrs(
  gh: GraphQL,
  login: string,
  years: number[],
  since?: number,
  open = false,
): Promise<PrRaw[]> {
  const found: PrRaw[] = [];
  const ask = (from: number, to: number, after: string | null, first: number) =>
    graphql<Search>(gh, prsQuery(first), {
      q: `author:${login} is:pr ${open ? "is:public " : ""}created:${isoDay(from)}..${isoDay(to)}`,
      after,
    });
  const pages = async (from: number, to: number, first: number): Promise<PrRaw[] | "too many"> => {
    const here: PrRaw[] = [];
    let page = await ask(from, to, null, first);
    if (page.search.issueCount > 100 && to > from) return "too many";
    for (let n = 0; n < PAGES_A_RANGE; n++) {
      here.push(...page.search.nodes.filter((x): x is PrRaw => "number" in x));
      if (!page.search.pageInfo.hasNextPage) break;
      page = await ask(from, to, page.search.pageInfo.endCursor, first);
    }
    return here;
  };
  const range = async (from: number, to: number, splits = SPLITS): Promise<void> => {
    if (found.length >= PRS_READ) return;
    const smaller = to > from && splits > 0;
    let read: PrRaw[] | "too many" | null = null;
    for (const first of smaller ? PR_PAGES.slice(0, 1) : PR_PAGES) {
      read = await pages(from, to, first).catch((e: unknown) => {
        if (unanswered(e)) return null;
        throw e;
      });
      if (read !== null) break;
    }
    if (read === null && !smaller)
      throw new SiteError(502, "GitHub did not answer for every pull request.");
    if (read === null || read === "too many") {
      const left = read === null ? splits - 1 : splits;
      const mid = Math.floor((from + to) / 2);
      await Promise.all([range(mid + 1, to, left), range(from, mid, left)]);
      return;
    }
    found.push(...read);
  };
  const days = (y: number) =>
    [
      Math.max(Date.UTC(y, 0, 1) / 1000 / DAY, Math.floor((since ?? 0) / DAY)),
      Date.UTC(y, 11, 31) / 1000 / DAY,
    ] as const;
  await Promise.all([...years].sort((a, b) => b - a).map((y) => range(...days(y))));
  return found;
}

async function stored(db: Db, login: string, scope: Profile["scope"]) {
  const [row] = await db
    .select()
    .from(profiles)
    .where(and(eq(profiles.login, login.toLowerCase()), eq(profiles.scope, scope)));
  return row;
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
  const kept = await stored(deps.db, login, "public");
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
    const fields = {
      githubId: identity.githubId,
      identity: JSON.stringify(identity),
      identityAt: now(),
    };
    await deps.db
      .insert(profiles)
      .values({ login: identity.login.toLowerCase(), scope: "public", ...fields })
      .onConflictDoUpdate({ target: [profiles.login, profiles.scope], set: fields });
    return identity;
  };
  if (kept) {
    if (member && kept.identityAt <= now() - PROFILE_FOR)
      void once(`${login.toLowerCase()}:owner`, ask).catch(() => null);
    return said(JSON.parse(kept.identity) as Identity, kept.fetchedAt ?? null, 0);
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
  const fields = {
    githubId: profile.identity.githubId,
    identity: JSON.stringify(profile.identity),
    identityAt: now(),
    data: JSON.stringify(profile),
    raw: JSON.stringify(raw),
    fetchedAt: profile.fetchedAt,
  };
  await db
    .insert(profiles)
    .values({ login: profile.identity.login.toLowerCase(), scope, ...fields })
    .onConflictDoUpdate({ target: [profiles.login, profiles.scope], set: fields });
}

/** A Profile as it was stored, without the repositories the Site knows closed since: they are in none of its lists, and its totals, which name nothing, stay. */
export async function stillOpen(db: Db, p: Profile): Promise<Profile> {
  const { identity, ...said } = p;
  const names = repositoriesIn(said).map((name) => ({ name, githubId: null }));
  const closed = await closedAmong(db, names, p.fetchedAt);
  if (closed.size === 0) return p;
  const open = withoutRepositories(said, closed);
  return { ...(open ?? { ...said, years: [], repositories: [], prs: [] }), identity };
}

/** A public Profile as it is shown now: without the repositories closed since, its last 365 days those of the newest read of the person's days, so that every page counts the same, and a calendar that ended yesterday carried on to today. */
export async function asShown(db: Db, stored: Profile, at: number = now()): Promise<Profile> {
  const p = await stillOpen(db, stored);
  const row = await keptDays(db, p.identity.login, "public");
  const newer = row && row.fetchedAt > p.fetchedAt && countsAll(row.data) ? row.data : null;
  const daily = new Map(p.calendar.days.map((n, i) => [p.calendar.firstDay + i, n]));
  let last = p.calendar.firstDay + p.calendar.days.length - 1;
  const today = Math.floor(at / DAY);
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
      ? { year: { firstDay: newer.firstDay, commits: year.commits, reviews: year.reviews } }
      : {}),
  };
}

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

const failures = new Map<string, number>();

/** A person's Profile at once when any of it is stored, whatever its age, while what is missing or old is read behind it: `read.reading` says so, and `read.failed` that GitHub did not answer in the last minutes, when it is not asked until then unless `again`. With nothing stored it waits for GitHub. A `full` one waits for the pull requests when none are stored, unless `wait` is false. */
export async function profileNow(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  {
    full = false,
    since,
    wait = true,
    again = false,
  }: { full?: boolean; since?: number; wait?: boolean; again?: boolean } = {},
): Promise<Profile> {
  nameOf(login);
  const read = () => readProfile(deps, viewer, login, full, since);
  if (!(await isMember(viewer))) return read();
  const scope = await scopeOf(viewer, login);
  const key = `${login.toLowerCase()}:${scope}`;
  if (again) failures.delete(key);
  let have = await keptOf(deps.db, login, scope);
  if (!have.profile) {
    const first = await readProfile(deps, viewer, login, full && wait, since);
    if (wait || !full) return first;
    have = await keptOf(deps.db, login, scope);
    if (!have.profile) return first;
  }
  const { profile } = have;
  if (enough(have, full, since) || (wait && full && !keeps(profile, since))) return read();
  const failed = (failures.get(key) ?? 0) > now() - FAILED_FOR;
  holdsUntil(Date.now() + GITHUB_LIVE_FOR);
  if (!failed)
    void readOne(deps, viewer, login, full, since)
      .then(async () => enough(await keptOf(deps.db, login, scope), full, since))
      .catch(() => false)
      .then((done) => {
        if (done) failures.delete(key);
        else failures.set(key, now());
        if (failures.size > 1000) failures.delete(failures.keys().next().value as string);
      });
  const shown = await toViewer(deps, viewer, login, profile);
  return {
    ...shown,
    read: { ...shown.read, requests: 0, ...(failed ? { failed: true } : { reading: true }) },
  };
}

type Kept = { raw: Raw | null; profile: Profile | null; fresh: boolean };

async function keptOf(db: Db, login: string, scope: Profile["scope"]): Promise<Kept> {
  const row = await stored(db, login, scope);
  const raw = row?.raw ? (JSON.parse(row.raw) as Raw) : null;
  const profile =
    row?.data && (scope === "self" || publicOnly(row))
      ? upgraded(JSON.parse(row.data) as Profile)
      : null;
  const age = now() - (row?.fetchedAt ?? 0);
  return {
    raw,
    profile,
    fresh:
      !!profile &&
      age < (profile.read.missing ? MISSING_FOR : PROFILE_FOR) &&
      raw?.months !== undefined &&
      (scope === "self" || raw.listed !== undefined) &&
      (!profile.read.complete || profile.read.branches === true),
  };
}

const enough = (have: Kept, full: boolean, since?: number): boolean =>
  have.fresh && !!have.profile && (!full || holds(have.profile, since));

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
): Promise<Profile> {
  nameOf(login);
  const member = await isMember(viewer);
  const scope = await scopeOf(viewer, login);
  const chosen = await choicesOf(deps, login);
  if (chosen.hidden && scope !== "self") throw new SiteError(404, HIDDEN);
  const have = await keptOf(deps.db, login, scope);
  const kept = have.profile;
  if (kept && (!member || enough(have, wanted, since)))
    return { ...kept, read: { ...kept.read, requests: 0 } };
  if (!member) throw new NotRead();
  const whole = wanted || !!kept?.read.complete;
  const from = readFrom(kept?.read, wanted, since);
  const key = `${login.toLowerCase()}:${scope}`;
  const count = { requests: 0 };
  const client = async () => gh(deps, await viewer.token().catch(() => null), count);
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
  try {
    const raw =
      have.fresh && have.raw
        ? have.raw
        : await once(`${key}:years`, async () => {
            const c = await client();
            const found = takeOwner(login, scope) ?? (await fetchOwner(c, login));
            if (!found || found.__typename !== "User")
              throw new SiteError(404, "GitHub has no person by that name.");
            const at = now();
            const [owner, r, reviewers, months] = await Promise.all([
              scope === "public" ? withPublicPulls(c, found) : found,
              fetchYears(c, found),
              fetchReviewers(c, found.login, scope).catch(() => undefined),
              fetchMonths(c, found),
            ]);
            const open =
              scope === "public" ? await fetchListed(deps.db, c, owner.login, r.years, at) : null;
            const missing = [...(r.missing ?? []), ...(open?.missing ?? [])];
            const read: Raw = {
              owner,
              at,
              years: Object.fromEntries(
                Object.entries(r.years).filter(([k]) => !missing.includes(Number(k.slice(1)))),
              ),
              missing,
              reviewers,
              months,
              listed: open?.listed,
            };
            if (!kept?.read.complete) await save(deps.db, scope, made(read, null), read);
            return read;
          });
    if (!whole) return made(raw, null);
    return await once(`${key}:prs:${from ?? "all"}`, async () => {
      const read = await fetchPrs(await client(), raw, scope, from).catch((e: unknown) => {
        if (e instanceof SiteError && e.status < 500) throw e;
        return null;
      });
      if (!read)
        return kept?.read.complete && (!wanted || keeps(kept, since)) ? kept : made(raw, null);
      const all = { ...raw, reviewers: read.reviewers };
      const profile = made(all, read.prs);
      await save(deps.db, scope, profile, all);
      return profile;
    });
  } catch (e) {
    if (kept && (!wanted || keeps(kept, since))) return kept;
    throw e;
  }
}
