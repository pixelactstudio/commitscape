import "@tanstack/react-start/server-only";
import { and, eq, sql } from "drizzle-orm";
import { PERSON_DAYS, type PersonDays, type PersonDaysRead } from "@commitscape/data";
import { closedAmong, schema, type Db } from "@commitscape/server";
import { graphql, unanswered, type GraphQL } from "./graphql";
import { heldRows } from "./held-rows";
import { SiteError } from "./http";

const { personDays } = schema;

const DAY = 86_400;
const RANGES = 4;
const MOST_LISTED = 100;
const SPLITS = 2;
const MOST_KEPT = 24_000_000;

const BY_REPOSITORY = ["commit", "pullRequest", "pullRequestReview", "issue"] as const;
export const [COMMITS, PULLS, REVIEWS, ISSUES, MADE] = [0, 1, 2, 3, 4] as const;

type Repository = { nameWithOwner: string; isPrivate: boolean };
type Once = { occurredAt: string; commitCount?: number };
type Page<N> = { pageInfo: { hasNextPage: boolean }; nodes: (N | null)[] };
type Answer = {
  user: {
    days:
      | (Partial<
          Record<
            `${(typeof BY_REPOSITORY)[number]}ContributionsByRepository`,
            { repository: Repository; contributions: Page<Once> }[]
          >
        > & { repositoryContributions?: Page<Once & { repository: Repository }> })
      | null;
  } | null;
};

export const DAYS_QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) { days: contributionsCollection(from: $from, to: $to) {
    ${BY_REPOSITORY.map(
      (kind) =>
        `${kind}ContributionsByRepository(maxRepositories: ${MOST_LISTED}) { repository { nameWithOwner isPrivate } contributions(first: 100) { pageInfo { hasNextPage } nodes { occurredAt ${kind === "commit" ? "commitCount" : ""} } } }`,
    ).join("\n    ")}
    repositoryContributions(first: 100) { pageInfo { hasNextPage } nodes { occurredAt repository { nameWithOwner isPrivate } } }
  } }
}`;

export const COUNTED =
  "(maxRepositories: 100) { repository { isPrivate } contributions { totalCount } }";

const BEFORE_QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) { days: contributionsCollection(from: $from, to: $to) {
    totalCommitContributions totalPullRequestContributions totalPullRequestReviewContributions totalIssueContributions totalRepositoryContributions
    commitContributionsByRepository${COUNTED}
    pullRequestContributionsByRepository${COUNTED}
    pullRequestReviewContributionsByRepository${COUNTED}
    issueContributionsByRepository${COUNTED}
    repositoryContributions(first: 100) { nodes { repository { isPrivate } } }
  } }
}`;

export type Counted = {
  repository: { isPrivate: boolean };
  contributions: { totalCount: number };
}[];

/** How many of some contributions were in public repositories: GitHub's total less those it lists in private ones. */
export const inPublic = (total: number, by: Counted | undefined): number =>
  (by ?? []).reduce((n, c) => (c.repository.isPrivate ? n - c.contributions.totalCount : n), total);

type Before = {
  user: {
    days: {
      totalCommitContributions: number;
      totalPullRequestContributions: number;
      totalPullRequestReviewContributions: number;
      totalIssueContributions?: number;
      totalRepositoryContributions?: number;
      commitContributionsByRepository?: Counted;
      pullRequestContributionsByRepository?: Counted;
      pullRequestReviewContributionsByRepository?: Counted;
      issueContributionsByRepository?: Counted;
      repositoryContributions?: { nodes: ({ repository: { isPrivate: boolean } } | null)[] };
    } | null;
  } | null;
};

/** One thing GitHub counts as a contribution, or a day's commits in one repository. `kind` is one of COMMITS, PULLS, REVIEWS, ISSUES and MADE (a repository created). */
export type Contribution = {
  repository: string;
  private: boolean;
  kind: number;
  day: number;
  n: number;
};

const iso = (day: number, end = false) =>
  new Date(day * DAY * 1000 + (end ? DAY * 1000 - 1000 : 0)).toISOString();

/** The day number of a date GitHub gives. */
export const dayOf = (at: string): number =>
  Math.floor(Date.parse(`${at.slice(0, 10)}T00:00:00Z`) / 1000 / DAY);

const zeros = () => new Array<number>(PERSON_DAYS).fill(0);
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** Everything a person contributed between two days, both included, each with its day and whether its repository is private. A range GitHub cannot list in one go is halved and both halves asked, and so is one it does not answer for, twice at most. */
export async function listContributions(
  gh: GraphQL,
  login: string,
  from: number,
  to: number,
  splits = SPLITS,
): Promise<Contribution[]> {
  const halves = async (left: number) => {
    const middle = Math.floor((from + to) / 2);
    const both = await Promise.all([
      listContributions(gh, login, from, middle, left),
      listContributions(gh, login, middle + 1, to, left),
    ]);
    return both.flat();
  };
  const smaller = to > from && splits > 0;
  const answer = await graphql<Answer>(gh, DAYS_QUERY, {
    login,
    from: iso(from),
    to: iso(to, true),
  }).catch((e: unknown) => {
    if (smaller && unanswered(e)) return null;
    throw e;
  });
  if (answer === null) return halves(splits - 1);
  if (!answer.user) throw new SiteError(404, "GitHub has no person by that name.");
  const { days } = answer.user;
  if (!days) {
    if (smaller) return halves(splits - 1);
    throw new SiteError(502, "GitHub sent only a part of what was asked.");
  }
  const lists = BY_REPOSITORY.map((kind) => days[`${kind}ContributionsByRepository`] ?? []);
  const created = days.repositoryContributions;
  const cut =
    !!created?.pageInfo.hasNextPage ||
    lists.some(
      (list) =>
        list.length >= MOST_LISTED || list.some((r) => r.contributions.pageInfo.hasNextPage),
    );
  if (cut && to > from) return halves(splits);
  const one = (repository: Repository, kind: number, node: Once): Contribution => ({
    repository: repository.nameWithOwner,
    private: repository.isPrivate,
    kind,
    day: dayOf(node.occurredAt),
    n: node.commitCount ?? 1,
  });
  return [
    ...lists.flatMap((list, kind) =>
      list.flatMap((r) =>
        r.contributions.nodes.flatMap((node) => (node ? [one(r.repository, kind, node)] : [])),
      ),
    ),
    ...(created?.nodes ?? []).flatMap((node) => (node ? [one(node.repository, MADE, node)] : [])),
  ];
}

/** Counts by day, as [commits, pull requests, reviews, issues, repositories created]. */
export type ByDay = Record<string, number[]>;

export function byDay(listed: readonly Contribution[]): ByDay {
  const out: ByDay = {};
  for (const c of listed) {
    const day = (out[c.day] ??= [0, 0, 0, 0, 0]);
    day[c.kind] = (day[c.kind] ?? 0) + c.n;
  }
  return out;
}

async function beforeOf(
  gh: GraphQL,
  login: string,
  firstDay: number,
  scope: PersonDays["scope"],
): Promise<PersonDaysRead["before"]> {
  const answer = await graphql<Before>(gh, BEFORE_QUERY, {
    login,
    from: iso(firstDay - PERSON_DAYS),
    to: iso(firstDay - 1, true),
  }).catch(() => null);
  const b = answer?.user?.days;
  if (!b) return null;
  const open = (total: number | undefined, by: Counted | undefined) =>
    scope === "self" ? (total ?? 0) : inPublic(total ?? 0, by);
  const hiddenMade =
    scope === "self"
      ? 0
      : (b.repositoryContributions?.nodes ?? []).filter((n) => n?.repository.isPrivate).length;
  return {
    made:
      open(b.totalCommitContributions, b.commitContributionsByRepository) +
      open(b.totalPullRequestContributions, b.pullRequestContributionsByRepository) +
      open(b.totalIssueContributions, b.issueContributionsByRepository) +
      (b.totalRepositoryContributions ?? 0) -
      hiddenMade,
    reviewed: open(
      b.totalPullRequestReviewContributions,
      b.pullRequestReviewContributionsByRepository,
    ),
  };
}

type Year = { read: PersonDaysRead; listed: Contribution[] };

const reading = new Map<string, Promise<Year>>();

/** Whether a year of a person's days is being read, whoever asked for it. */
export const readingYear = (login: string, scope: PersonDays["scope"]): boolean =>
  [...reading.keys()].some((key) => key.startsWith(`${scope}:${login.toLowerCase()}:`));

/** Reads a year of a person's days from GitHub: every contribution as GitHub lists it, and the same by repository, without the private ones unless they are the reader's own. Asked twice at once with one token, it is read once. */
export function readYear(
  gh: GraphQL,
  login: string,
  firstDay: number,
  scope: PersonDays["scope"],
): Promise<Year> {
  const key = `${scope}:${login.toLowerCase()}:${firstDay}:${gh.token}`;
  const running = reading.get(key);
  if (running) return running;
  const started = readOnce(gh, login, firstDay, scope).finally(() => reading.delete(key));
  reading.set(key, started);
  return started;
}

async function readOnce(
  gh: GraphQL,
  login: string,
  firstDay: number,
  scope: PersonDays["scope"],
): Promise<Year> {
  const step = Math.ceil(PERSON_DAYS / RANGES);
  const last = firstDay + PERSON_DAYS - 1;
  const [before, ...parts] = await Promise.all([
    beforeOf(gh, login, firstDay, scope),
    ...Array.from({ length: RANGES }, (_, i) =>
      listContributions(
        gh,
        login,
        firstDay + i * step,
        Math.min(last, firstDay + (i + 1) * step - 1),
      ),
    ),
  ]);
  const listed = parts.flat();
  const repos = new Map<string, PersonDaysRead["repositories"][number]>();
  for (const c of listed) {
    if (c.private && scope !== "self") continue;
    const at = c.day - firstDay;
    if (at < 0 || at >= PERSON_DAYS) continue;
    const id = c.repository.toLowerCase();
    let repo = repos.get(id);
    if (!repo) {
      const [owner = "", name = ""] = c.repository.split("/");
      repo = {
        owner,
        name,
        private: c.private,
        made: zeros(),
        reviewed: zeros(),
        commits: zeros(),
        opened: zeros(),
      };
      repos.set(id, repo);
    }
    const add = (list: number[] | undefined) => {
      if (list) list[at] = (list[at] ?? 0) + c.n;
    };
    add(c.kind === REVIEWS ? repo.reviewed : repo.made);
    if (c.kind === COMMITS) add(repo.commits);
    if (c.kind === PULLS) add(repo.opened);
  }
  return { read: { firstDay, before, repositories: [...repos.values()] }, listed };
}

type KeptDays = { data: PersonDaysRead; fetchedAt: number };

const sizeOf = (data: PersonDaysRead) => data.repositories.length * PERSON_DAYS * 8;

const held = heldRows<KeptDays>(MOST_KEPT);
const VERSION = sql<string>`${personDays}.xmin::text`;

/** The stored year of a person's days, given again until the row changes, so nobody may change it. */
export async function keptDays(
  db: Db,
  login: string,
  scope: PersonDays["scope"],
): Promise<KeptDays | null> {
  const theirs = and(eq(personDays.login, login.toLowerCase()), eq(personDays.scope, scope));
  const [row] = await db.select({ version: VERSION }).from(personDays).where(theirs);
  if (!row) return null;
  const key = `${login.toLowerCase()}:${scope}`;
  const before = held.get(db, key, row.version);
  if (before) return before;
  const [read] = await db
    .select({ data: personDays.data, fetchedAt: personDays.fetchedAt })
    .from(personDays)
    .where(theirs);
  if (read) held.set(db, key, row.version, sizeOf(read.data), read);
  return read ?? null;
}

/** Stores a year of a person's days as read at a moment. */
export async function keepDays(
  db: Db,
  login: string,
  scope: PersonDays["scope"],
  data: PersonDaysRead,
  fetchedAt: number,
): Promise<void> {
  const [row] = await db
    .insert(personDays)
    .values({ login: login.toLowerCase(), scope, data, fetchedAt })
    .onConflictDoUpdate({
      target: [personDays.login, personDays.scope],
      set: { data, fetchedAt },
    })
    .returning({ version: VERSION });
  if (row)
    held.set(db, `${login.toLowerCase()}:${scope}`, row.version, sizeOf(data), { data, fetchedAt });
}

/** Whether a stored year holds commits apart, and issues and repositories created among what was made: one stored before they were counted does not. */
export const countsAll = (read: PersonDaysRead): boolean =>
  read.repositories.every((r) => r.commits !== undefined);

/** The repositories of a stored year that did not close since it was read. */
export async function stillPublic(
  db: Db,
  repos: PersonDaysRead["repositories"],
  since: number,
): Promise<PersonDaysRead["repositories"]> {
  const id = (r: { owner: string; name: string }) => `${r.owner}/${r.name}`.toLowerCase();
  const closed = await closedAmong(
    db,
    repos.map((r) => ({ name: id(r), githubId: null })),
    since,
  );
  return repos.filter((r) => !closed.has(id(r)));
}

/** Moves a year read some days ago to end today, its first days dropped and the new ones empty. */
export function movedTo(read: PersonDaysRead, firstDay: number): PersonDaysRead {
  const by = firstDay - read.firstDay;
  if (by <= 0) return read;
  const move = (list: number[]) => [
    ...list.slice(by),
    ...new Array<number>(Math.min(by, list.length)).fill(0),
  ];
  return {
    ...read,
    firstDay,
    repositories: read.repositories
      .map((r) => ({
        ...r,
        made: move(r.made),
        reviewed: move(r.reviewed),
        ...(r.commits ? { commits: move(r.commits) } : {}),
        ...(r.opened ? { opened: move(r.opened) } : {}),
      }))
      .filter((r) => sum(r.made) + sum(r.reviewed) > 0),
  };
}

/** What a list of days that starts on `firstDay` adds up to from another day on. */
export const sumSince = (list: readonly number[], firstDay: number, from: number): number =>
  list.reduce((n, count, i) => (firstDay + i >= from ? n + count : n), 0);

/** What a stored year adds up to on each of its days, over every repository. */
export function yearTotals(repositories: PersonDaysRead["repositories"]): {
  all: number[];
  commits: number[];
  reviews: number[];
} {
  const all = zeros();
  const commits = zeros();
  const reviews = zeros();
  for (const r of repositories)
    for (let i = 0; i < PERSON_DAYS; i++) {
      const reviewed = r.reviewed[i] ?? 0;
      all[i] = (all[i] ?? 0) + (r.made[i] ?? 0) + reviewed;
      commits[i] = (commits[i] ?? 0) + (r.commits?.[i] ?? 0);
      reviews[i] = (reviews[i] ?? 0) + reviewed;
    }
  return { all, commits, reviews };
}
