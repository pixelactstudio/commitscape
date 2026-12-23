import "@tanstack/react-start/server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  isLogin,
  PERSON_DAYS,
  type PersonDays,
  type PersonDaysRead,
  type PersonRepositoryDays,
} from "@commitscape/data";
import { now, schema, type Db } from "@commitscape/server";
import { graphql, type GraphQL } from "./graphql";
import { SiteError } from "./http";
import { choicesOf } from "./people";
import { shownBy } from "./private-work";
import { isMember, type ProfileDeps, type ProfileViewer } from "./profiles";
import { rowsOf } from "./pulls";
import { repositoryDays } from "./repository-days";

const {
  indexCommits,
  indexPeople,
  personDays,
  pullRequests,
  pullReviews,
  repoPeople,
  repositories,
} = schema;

const DAY = 86_400;
export const DAYS_FOR = DAY;
const DRAWN = 30;
const PLACED = 60;
const RANGES = 4;

type Contributions<N> = {
  repository: { nameWithOwner: string; isPrivate: boolean };
  contributions: { pageInfo: { hasNextPage: boolean }; nodes: (N | null)[] };
};
type Once = { occurredAt: string };
type Collection = {
  commitContributionsByRepository?: Contributions<Once & { commitCount: number }>[];
  pullRequestContributionsByRepository?: Contributions<Once>[];
  pullRequestReviewContributionsByRepository?: Contributions<Once>[];
};
type Answer = { user: { days: Collection } | null };

const LISTED = (extra: string) =>
  `(maxRepositories: 100) { repository { nameWithOwner isPrivate } contributions(first: 100) { pageInfo { hasNextPage } nodes { occurredAt ${extra} } } }`;

export const DAYS_QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) { days: contributionsCollection(from: $from, to: $to) {
    commitContributionsByRepository${LISTED("commitCount")}
    pullRequestContributionsByRepository${LISTED("")}
    pullRequestReviewContributionsByRepository${LISTED("")}
  } }
}`;

const COUNTED = "(maxRepositories: 100) { repository { isPrivate } contributions { totalCount } }";

const BEFORE_QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) { days: contributionsCollection(from: $from, to: $to) {
    totalCommitContributions totalPullRequestContributions totalPullRequestReviewContributions
    commitContributionsByRepository${COUNTED}
    pullRequestContributionsByRepository${COUNTED}
    pullRequestReviewContributionsByRepository${COUNTED}
  } }
}`;

type Counted = { repository: { isPrivate: boolean }; contributions: { totalCount: number } }[];

type Before = {
  user: {
    days: {
      commitContributionsByRepository?: Counted;
      pullRequestContributionsByRepository?: Counted;
      pullRequestReviewContributionsByRepository?: Counted;
      totalCommitContributions: number;
      totalPullRequestContributions: number;
      totalPullRequestReviewContributions: number;
    };
  } | null;
};

const iso = (day: number, end = false) =>
  new Date(day * DAY * 1000 + (end ? DAY * 1000 - 1000 : 0)).toISOString();
const dayOf = (at: string) => Math.floor(Date.parse(`${at.slice(0, 10)}T00:00:00Z`) / 1000 / DAY);
const zeros = () => new Array<number>(PERSON_DAYS).fill(0);
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

type Mutable = PersonDaysRead["repositories"][number];

/** Reads a year of a person's days from GitHub, repository by repository: commits and pull requests opened, and reviews; a range GitHub cannot list in one go is halved and both halves asked. */
export async function readDays(
  gh: GraphQL,
  login: string,
  firstDay: number,
  scope: PersonDays["scope"],
): Promise<PersonDaysRead> {
  const repos = new Map<string, Mutable>();
  const at = (r: Contributions<Once>["repository"]): Mutable => {
    const id = r.nameWithOwner.toLowerCase();
    const [owner = "", name = ""] = r.nameWithOwner.split("/");
    const seen = repos.get(id) ?? {
      owner,
      name,
      private: r.isPrivate,
      made: zeros(),
      reviewed: zeros(),
      opened: [],
    };
    repos.set(id, seen);
    return seen;
  };
  const add = (list: number[], when: string, n: number) => {
    const i = dayOf(when) - firstDay;
    if (i >= 0 && i < PERSON_DAYS) list[i] = (list[i] ?? 0) + n;
  };
  const range = async (from: number, to: number): Promise<void> => {
    const answer = await graphql<Answer>(gh, DAYS_QUERY, {
      login,
      from: iso(from),
      to: iso(to, true),
    });
    if (!answer.user) throw new SiteError(404, "GitHub has no person by that name.");
    const { days } = answer.user;
    const commits = days.commitContributionsByRepository ?? [];
    const pulls = days.pullRequestContributionsByRepository ?? [];
    const reviews = days.pullRequestReviewContributionsByRepository ?? [];
    const cut = [...commits, ...pulls, ...reviews].some(
      (c) => c.contributions.pageInfo.hasNextPage,
    );
    if (cut && to > from) {
      const middle = Math.floor((from + to) / 2);
      await Promise.all([range(from, middle), range(middle + 1, to)]);
      return;
    }
    const shown = <N>(list: Contributions<N>[]) =>
      list.filter((c) => scope === "self" || !c.repository.isPrivate);
    for (const c of shown(commits))
      for (const n of c.contributions.nodes)
        if (n) add(at(c.repository).made, n.occurredAt, n.commitCount);
    for (const c of shown(pulls))
      for (const n of c.contributions.nodes)
        if (n) {
          const repo = at(c.repository);
          add(repo.made, n.occurredAt, 1);
          if (dayOf(n.occurredAt) >= firstDay) repo.opened?.push(dayOf(n.occurredAt));
        }
    for (const c of shown(reviews))
      for (const n of c.contributions.nodes) if (n) add(at(c.repository).reviewed, n.occurredAt, 1);
  };
  const last = firstDay + PERSON_DAYS - 1;
  const step = Math.ceil(PERSON_DAYS / RANGES);
  const [before] = await Promise.all([
    graphql<Before>(gh, BEFORE_QUERY, {
      login,
      from: iso(firstDay - PERSON_DAYS),
      to: iso(firstDay - 1, true),
    }).catch(() => null),
    ...Array.from({ length: RANGES }, (_, i) =>
      range(firstDay + i * step, Math.min(last, firstDay + (i + 1) * step - 1)),
    ),
  ]);
  const b = before?.user?.days;
  const open = (total: number, by: Counted | undefined) =>
    scope === "self"
      ? total
      : (by ?? []).reduce(
          (n, c) => (c.repository.isPrivate ? n - c.contributions.totalCount : n),
          total,
        );
  return {
    firstDay,
    before: b
      ? {
          made:
            open(b.totalCommitContributions, b.commitContributionsByRepository) +
            open(b.totalPullRequestContributions, b.pullRequestContributionsByRepository),
          reviewed: open(
            b.totalPullRequestReviewContributions,
            b.pullRequestReviewContributionsByRepository,
          ),
        }
      : null,
    repositories: [...repos.values()],
  };
}

/** A year of a person's days in repositories the Site has read: commits on the default branch, pull requests opened, and reviews begun. */
export async function storedDays(
  db: Db,
  login: string,
  repos: readonly { id: string; owner: string; name: string; private: boolean }[],
  firstDay: number,
): Promise<PersonDaysRead["repositories"]> {
  if (repos.length === 0) return [];
  const ids = repos.map((r) => r.id);
  const list = sql`${sql.param(ids)}::text[]`;
  const who = login.toLowerCase();
  const until = (firstDay + PERSON_DAYS) * DAY;
  const [commits, pulls, reviews] = await Promise.all([
    repositoryDays(db, ids, login, firstDay, PERSON_DAYS),
    db.execute(sql`
      select repo_id as id, (created_at / ${DAY})::int as day, count(*)::int as n from ${pullRequests}
      where repo_id = any(${list}) and author = ${who} and created_at >= ${firstDay * DAY} and created_at < ${until}
      group by 1, 2`),
    db.execute(sql`
      select repo_id as id, (first_at / ${DAY})::int as day, count(*)::int as n from ${pullReviews}
      where repo_id = any(${list}) and reviewer = ${who} and first_at >= ${firstDay * DAY} and first_at < ${until}
      group by 1, 2`),
  ]);
  const by = new Map(
    repos.map((r) => [
      r.id,
      {
        owner: r.owner,
        name: r.name,
        private: r.private,
        made: [...(commits.get(r.id)?.yours ?? zeros())],
        reviewed: zeros(),
        opened: [] as number[],
      },
    ]),
  );
  const put = (result: unknown, to: "made" | "reviewed") => {
    for (const r of rowsOf<{ id: string; day: number; n: number }>(result)) {
      const days = by.get(r.id)?.[to];
      const i = r.day - firstDay;
      if (days && i >= 0 && i < PERSON_DAYS) days[i] = (days[i] ?? 0) + r.n;
    }
  };
  put(pulls, "made");
  for (const r of rowsOf<{ id: string; day: number; n: number }>(pulls))
    by.get(r.id)?.opened.push(...new Array<number>(r.n).fill(r.day));
  put(reviews, "reviewed");
  return [...by.values()].filter((r) => sum(r.made) + sum(r.reviewed) > 0);
}

/** Where a person stands in each repository the Site has read, by their commits on the default branch since a moment. */
export async function placesIn(
  db: Db,
  ids: readonly string[],
  login: string,
  since: number,
): Promise<Map<string, { place: number; of: number }>> {
  if (ids.length === 0) return new Map();
  const rows = rowsOf<{ id: string; place: number; of: number }>(
    await db.execute(sql`
      with n as (
        select r.id, p.person, count(*) as n, bool_or(lower(rp.login) = ${login.toLowerCase()}) as theirs
        from ${repositories} r
        join ${indexCommits} c on c.si = r.index_id and c.at >= ${since} and (c.flags & 1) = 0
          and ((c.flags & 8) = 8 or not exists (select 1 from ${indexCommits} m where m.si = c.si and (m.flags & 8) = 8))
        join ${indexPeople} p on p.si = c.si and p.signature = c.signature and p.person is not null and not p.bot
        left join ${repoPeople} rp on rp.repo_id = r.id and rp.report_key = r.report_key and rp.person_id = p.person
        where r.id = any(${sql.param([...ids])}::text[]) group by r.id, p.person
      ), placed as (
        select id, theirs, (rank() over (partition by id order by n desc))::int as place, (count(*) over (partition by id))::int as "of" from n
      )
      select id, min(place)::int as place, min("of")::int as "of" from placed where theirs group by id`),
  );
  return new Map(rows.map((r) => [r.id, { place: r.place, of: r.of }]));
}

async function keptDays(db: Db, login: string, scope: PersonDays["scope"]) {
  const [row] = await db
    .select()
    .from(personDays)
    .where(and(eq(personDays.login, login.toLowerCase()), eq(personDays.scope, scope)));
  return row ?? null;
}

async function workedIn(db: Db, login: string, isPrivate: boolean) {
  return db
    .selectDistinct({
      id: repositories.id,
      owner: repositories.owner,
      name: repositories.name,
      private: repositories.isPrivate,
    })
    .from(repositories)
    .innerJoin(repoPeople, eq(repoPeople.repoId, repositories.id))
    .where(
      and(
        eq(repositories.isPrivate, isPrivate),
        eq(repoPeople.reportKey, repositories.reportKey),
        sql`lower(${repoPeople.login}) = ${login.toLowerCase()}`,
      ),
    );
}

async function stillPublic(
  db: Db,
  repos: PersonDaysRead["repositories"],
): Promise<PersonDaysRead["repositories"]> {
  const id = (r: { owner: string; name: string }) => `${r.owner}/${r.name}`.toLowerCase();
  if (repos.length === 0) return repos;
  const closed = await db
    .select({ id: repositories.id })
    .from(repositories)
    .where(and(inArray(repositories.id, repos.map(id)), eq(repositories.isPrivate, true)));
  const gone = new Set(closed.map((r) => r.id));
  return repos.filter((r) => !gone.has(id(r)));
}

const inflight = new Map<string, Promise<PersonDaysRead>>();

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
        ...(r.opened ? { opened: r.opened.filter((day) => day >= firstDay) } : {}),
      }))
      .filter((r) => sum(r.made) + sum(r.reviewed) > 0),
  };
}

/** A year of a person's days in each repository, made and reviewed, the busiest repository first, with their place among everyone there: from GitHub with the viewer's own token when the stored copy is a day old, else from what is stored. Their private work is in it only for themselves; for everyone else it is counted or named the way they chose, and named only to those who could open it. */
export async function personDaysOf(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  at: number = now(),
): Promise<PersonDays> {
  if (!isLogin(login)) throw new SiteError(404, "That is not a GitHub username.");
  const { db } = deps;
  const me = await viewer.login().catch(() => null);
  const scope: PersonDays["scope"] = me?.toLowerCase() === login.toLowerCase() ? "self" : "public";
  const chosen = await choicesOf(deps, login);
  if (chosen.hidden && scope !== "self")
    throw new SiteError(404, "This person has chosen to stay out, so their Profile is hidden.");
  const firstDay = Math.floor(at / DAY) - PERSON_DAYS + 1;
  const kept = await keptDays(db, login, scope);
  let read = kept ? movedTo(kept.data, firstDay) : null;
  let readAt = kept?.fetchedAt ?? at;
  let source: PersonDays["source"] = "github";
  if ((!kept || kept.fetchedAt < at - DAYS_FOR) && (await isMember(viewer))) {
    const token = await viewer.token().catch(() => null);
    const key = `${scope}:${login.toLowerCase()}`;
    const asking =
      inflight.get(key) ??
      readDays(
        { api: deps.github.api, token, fetcher: deps.github.fetcher },
        login,
        firstDay,
        scope,
      ).finally(() => inflight.delete(key));
    inflight.set(key, asking);
    const fresh = await asking.catch((e: unknown) => {
      if (e instanceof SiteError && e.status === 404) throw e;
      return null;
    });
    if (fresh) {
      await db
        .insert(personDays)
        .values({ login: login.toLowerCase(), scope, data: fresh, fetchedAt: at })
        .onConflictDoUpdate({
          target: [personDays.login, personDays.scope],
          set: { data: fresh, fetchedAt: at },
        });
      read = fresh;
      readAt = at;
    }
  }
  if (!read) {
    const repositories = await storedDays(db, login, await workedIn(db, login, false), firstDay);
    read = { firstDay, before: null, repositories };
    readAt = at;
    source = "stored";
  }
  const sees = async (r: { owner: string; name: string }) =>
    (await viewer.sees?.(r.owner, r.name).catch(() => false)) ?? false;
  const unnamed = { repositories: 0, made: 0, reviewed: 0 };
  let listed = scope === "self" ? read.repositories : await stillPublic(db, read.repositories);
  if (scope === "self") {
    const known = new Set(listed.map((r) => `${r.owner}/${r.name}`.toLowerCase()));
    const others = (await workedIn(db, login, true)).filter((r) => !known.has(r.id));
    const open = await Promise.all(others.map(sees));
    listed = [
      ...listed,
      ...(await storedDays(
        db,
        login,
        others.filter((_, i) => open[i]),
        firstDay,
      )),
    ];
  } else {
    const showOf = await shownBy(db, login);
    const own = await keptDays(db, login, "self");
    const work = (own ? movedTo(own.data, firstDay).repositories : []).filter(
      (r) => r.private && showOf(`${r.owner}/${r.name}`) !== "hidden",
    );
    const open = await Promise.all(
      work.map(async (r) => showOf(`${r.owner}/${r.name}`) === "named" && (await sees(r))),
    );
    listed = [...listed, ...work.filter((_, i) => open[i])];
    for (const r of work.filter((_, i) => !open[i])) {
      unnamed.repositories++;
      unnamed.made += sum(r.made);
      unnamed.reviewed += sum(r.reviewed);
    }
  }
  const ranked = listed
    .map((r) => ({ ...r, total: sum(r.made) + sum(r.reviewed) }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  const ids = ranked.slice(0, PLACED).map((r) => `${r.owner}/${r.name}`.toLowerCase());
  const places =
    chosen.listed || scope === "self"
      ? await placesIn(db, ids, login, at - PERSON_DAYS * DAY)
      : new Map<string, { place: number; of: number }>();
  const rest = ranked.slice(DRAWN);
  const daily = (of: "made" | "reviewed") => {
    const out = zeros();
    for (const r of ranked) r[of].forEach((n, i) => (out[i] = (out[i] ?? 0) + n));
    return out;
  };
  return {
    login: login.toLowerCase(),
    scope,
    firstDay,
    made: daily("made"),
    reviewed: daily("reviewed"),
    before: read.before,
    repositories: ranked.slice(0, DRAWN).map(({ opened, ...r }): PersonRepositoryDays => ({
      ...r,
      pulls: opened?.length ?? null,
      place: places.get(`${r.owner}/${r.name}`.toLowerCase()) ?? null,
    })),
    others: {
      repositories: rest.length,
      made: rest.reduce((n, r) => n + sum(r.made), 0),
      reviewed: rest.reduce((n, r) => n + sum(r.reviewed), 0),
    },
    unnamed,
    source,
    readAt,
  };
}
