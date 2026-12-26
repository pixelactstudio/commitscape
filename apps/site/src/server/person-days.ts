import "@tanstack/react-start/server-only";
import { and, eq, sql } from "drizzle-orm";
import {
  isLogin,
  PERSON_DAYS,
  type PersonDays,
  type PersonDaysRead,
  type PersonRepositoryDays,
} from "@commitscape/data";
import { aside, holdsUntil, notAgain, now, schema, type Db } from "@commitscape/server";
import { SiteError } from "./http";
import { keptProfile } from "./kept-profiles";
import {
  countsAll,
  keepDays,
  keptDays,
  movedTo,
  readingYear,
  readYear,
  stillPublic,
} from "./listed-days";
import { choicesOf } from "./people";
import { shownBy } from "./private-work";
import { isMember, type ProfileDeps, type ProfileViewer } from "./profiles";
import { rowsOf } from "./pulls";
import { madeIn, repositoryDays } from "./repository-days";

const { indexPeople, pullRequests, pullReviews, repoPeople, repositories } = schema;

const DAY = 86_400;
export const DAYS_FOR = DAY;
const DRAWN = 30;
const PLACED = 60;
const FAILED_FOR = 5 * 60_000;

const zeros = () => new Array<number>(PERSON_DAYS).fill(0);
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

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
        commits: [...(commits.get(r.id)?.yours ?? zeros())],
        opened: zeros(),
      },
    ]),
  );
  const put = (result: unknown, to: "made" | "reviewed" | "opened") => {
    for (const r of rowsOf<{ id: string; day: number; n: number }>(result)) {
      const days = by.get(r.id)?.[to];
      const i = r.day - firstDay;
      if (days && i >= 0 && i < PERSON_DAYS) days[i] = (days[i] ?? 0) + r.n;
    }
  };
  put(pulls, "made");
  put(pulls, "opened");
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
      with ${madeIn(ids, sql`c.at >= ${since}`, sql`0`)}, n as (
        select r.id, p.person, sum(made.n) as n, bool_or(lower(rp.login) = ${login.toLowerCase()}) as theirs
        from made join ${repositories} r on r.index_id = made.si and r.id = any(${sql.param([...ids])}::text[])
        join ${indexPeople} p on p.si = made.si and p.signature = made.signature and p.person is not null and not p.bot
        left join ${repoPeople} rp on rp.repo_id = r.id and rp.report_key = r.report_key and rp.person_id = p.person
        group by r.id, p.person
      ), placed as (
        select id, theirs, (rank() over (partition by id order by n desc))::int as place, (count(*) over (partition by id))::int as "of" from n
      )
      select id, min(place)::int as place, min("of")::int as "of" from placed where theirs group by id`),
  );
  return new Map(rows.map((r) => [r.id, { place: r.place, of: r.of }]));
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

const worked = (repositories: PersonDaysRead["repositories"]): number =>
  repositories.reduce((n, r) => n + sum(r.made) + sum(r.reviewed), 0);

/** How many contributions of a stored year GitHub counts for a person without saying where: their own calendar's total less every one it listed for them, and never more than it says it held back in those years. */
async function unsaid(db: Db, login: string, read: PersonDaysRead): Promise<number> {
  if (!countsAll(read)) return 0;
  const own = (await keptProfile(db, login, "self"))?.profile;
  if (!own) return 0;
  const { calendar, years } = own;
  const at = Math.max(0, read.firstDay - calendar.firstDay);
  const from = new Date(read.firstDay * DAY * 1000).getUTCFullYear();
  const held = sum(years.filter((y) => y.year >= from).map((y) => y.hidden));
  return Math.max(0, Math.min(held, sum(calendar.days.slice(at)) - worked(read.repositories)));
}

const failed = new Map<string, number>();
const behind = new Set<string>();

/** Reads a year of a person's days behind a page, once whoever looks, and not again for some minutes after GitHub did not answer; says whether it is being read. */
function readBehind(key: string, reading: boolean, read: () => Promise<unknown>): boolean {
  const refused = failed.get(key) ?? 0;
  if (!reading && !behind.has(key) && refused > Date.now() - FAILED_FOR) {
    holdsUntil(refused + FAILED_FOR);
    return false;
  }
  notAgain();
  if (reading || behind.has(key)) return true;
  behind.add(key);
  void aside(read)
    .then(
      () => void failed.delete(key),
      () => {
        failed.set(key, Date.now());
        if (failed.size > 1000) failed.delete(failed.keys().next().value as string);
      },
    )
    .finally(() => behind.delete(key));
  return true;
}

const comingDays = (
  login: string,
  scope: PersonDays["scope"],
  firstDay: number,
  readAt: number,
): PersonDays => ({
  login: login.toLowerCase(),
  scope,
  firstDay,
  made: [],
  reviewed: [],
  before: null,
  repositories: [],
  others: { repositories: 0, made: 0, reviewed: 0 },
  unnamed: { repositories: 0, made: 0, reviewed: 0 },
  source: "stored",
  readAt,
  reading: true,
});

/** A year of a person's days in each repository, made and reviewed, the busiest repository first, with their place among everyone there: from GitHub with the viewer's own token when the stored copy is a day old, else from what is stored. Their private work is in it only for themselves; for everyone else it is counted or named the way they chose, and named only to those who could open it. With `wait` false what is stored comes at once, whatever its age, and `reading` says that a newer copy, or the first, is being read behind it. */
export async function personDaysOf(
  deps: ProfileDeps,
  viewer: ProfileViewer,
  login: string,
  at: number = now(),
  wait = true,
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
  const isOld = (k: typeof kept) => !k || k.fetchedAt < at - DAYS_FOR || !countsAll(k.data);
  let reading = false;
  if (isOld(kept) && (await isMember(viewer))) {
    const token = await viewer.token().catch(() => null);
    const ask = async () => {
      const newer = await keptDays(db, login, scope);
      if (newer && !isOld(newer)) return movedTo(newer.data, firstDay);
      const { api, fetcher } = deps.github;
      const gh = { api, token, fetcher, patient: !wait };
      const fresh = await readYear(gh, login, firstDay, scope);
      await keepDays(db, login, scope, fresh.read, at);
      return fresh.read;
    };
    if (wait) {
      const fresh = await ask().catch((e: unknown) => {
        if (e instanceof SiteError && e.status === 404) throw e;
        notAgain();
        return null;
      });
      if (fresh) {
        read = fresh;
        readAt = at;
      }
    } else
      reading = readBehind(
        `${scope}:${login.toLowerCase()}:${token}`,
        readingYear(login, scope),
        ask,
      );
    if (reading && !read) return comingDays(login, scope, firstDay, at);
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
  let inPrivate: number | undefined;
  let listed =
    scope === "self" ? read.repositories : await stillPublic(db, read.repositories, readAt);
  if (scope === "self") {
    const known = new Set(listed.map((r) => `${r.owner}/${r.name}`.toLowerCase()));
    const others = (await workedIn(db, login, true)).filter((r) => !known.has(r.id));
    const open = await Promise.all(others.map(sees));
    const stored = await storedDays(
      db,
      login,
      others.filter((_, i) => open[i]),
      firstDay,
    );
    const rest = source === "github" ? await unsaid(db, login, read) : 0;
    inPrivate = worked(listed.filter((r) => r.private)) + Math.max(rest, worked(stored));
    listed = [...listed, ...stored];
  } else {
    const own = await keptDays(db, login, "self");
    const theirs = own ? movedTo(own.data, firstDay) : null;
    const showOf = theirs ? await shownBy(db, login) : () => "hidden" as const;
    if (theirs && chosen.privateShow !== "hidden") unnamed.made += await unsaid(db, login, theirs);
    const work = (theirs?.repositories ?? []).filter(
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
    repositories: ranked.slice(0, DRAWN).map((r): PersonRepositoryDays => ({
      ...r,
      place: places.get(`${r.owner}/${r.name}`.toLowerCase()) ?? null,
    })),
    others: {
      repositories: rest.length,
      made: rest.reduce((n, r) => n + sum(r.made), 0),
      reviewed: rest.reduce((n, r) => n + sum(r.reviewed), 0),
    },
    unnamed,
    ...(inPrivate === undefined ? {} : { inPrivate }),
    source,
    readAt,
    ...(reading ? { reading: true } : {}),
  };
}
