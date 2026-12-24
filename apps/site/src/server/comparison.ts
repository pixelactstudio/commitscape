import "@tanstack/react-start/server-only";
import { eq, sql } from "drizzle-orm";
import {
  isGathering,
  key,
  type Ages,
  type Comparison,
  type ComparisonSide,
  type Lookup,
  type Outline,
  type People,
  type ReleaseTide,
  type Signals,
  type Vitals,
} from "@commitscape/data";
import { now, schema, type Db } from "@commitscape/server";
import { comparedNames } from "#/lib/compare";
import { SiteError } from "./http";
import { middle, spread } from "./pull-waits";
import { rowsOf } from "./pulls";
import { releaseArrivals } from "./release-arrivals";
import { repositoryDays } from "./repository-days";
import { lookup, reportEntry, type Deps, type Viewer } from "./repos";

const { indexCommits, pullRequests, pullReviews, repositories } = schema;

const DAY = 86_400;
const YEAR = 365;
const WEEKS = 156;
const PEOPLE_SHOWN = 120;
const OLD_YEARS = 3;

const VITALS = key("/api/vitals", {});
const PEOPLE = key("/api/people", { window: "1y" });
const AGES = key("/api/ages", {});
const SIGNALS = key("/api/signals", {});
const OUTLINE = key("/api/outline", {});

const usable = <T>(answer: unknown): T | null =>
  answer && typeof answer === "object" && !isGathering(answer) ? (answer as T) : null;

/** How many commits waited for a release at the end of each of the last 365 days, and each release with how many it let go; null for a repository with no release to count from. */
export async function releaseTide(db: Db, si: number, at: number): Promise<ReleaseTide | null> {
  const firstDay = Math.floor(at / DAY) - YEAR + 1;
  const tags = await releaseArrivals(db, si);
  if (tags.length === 0) return null;
  const start = tags.filter((t) => t.at < firstDay * DAY).at(-1)?.at ?? 0;
  const landed = rowsOf<{ at: number | string; n: number }>(
    await db.execute(sql`
      select arrival as at, count(*)::int as n from ${indexCommits}
      where si = ${si} and arrival > ${start} and arrival <= ${at} and (flags & 1) = 0
      group by arrival order by arrival`),
  ).map((r) => ({ at: Number(r.at), n: r.n }));
  const cuts = tags.filter((t) => t.at >= firstDay * DAY && t.at <= at);
  const releases: ReleaseTide["releases"] = [];
  const waiting: number[] = [];
  let held = 0;
  let next = 0;
  let cut = 0;
  const land = (until: number) => {
    for (; next < landed.length && (landed[next]?.at ?? 0) <= until; next++)
      held += landed[next]?.n ?? 0;
  };
  for (let day = 0; day < YEAR; day++) {
    const end = (firstDay + day + 1) * DAY - 1;
    for (; cut < cuts.length && (cuts[cut]?.at ?? 0) <= end; cut++) {
      const tag = cuts[cut];
      if (!tag) continue;
      land(tag.at);
      releases.push({ name: tag.tag, at: tag.at, waited: held });
      held = 0;
    }
    land(end);
    waiting.push(held);
  }
  return { firstDay, waiting, releases };
}

async function reviewsOf(db: Db, repoId: string, at: number) {
  const since = at - YEAR * DAY;
  const [waits, merged] = await Promise.all([
    db.execute(sql`
      select greatest(min(v.first_at) - p.created_at, 0) as wait
      from ${pullRequests} p join ${pullReviews} v on v.repo_id = p.repo_id and v.number = p.number
      where p.repo_id = ${repoId} and p.created_at between ${since} and ${at}
      group by p.number, p.created_at`),
    db.execute(sql`
      select count(*)::int as n from ${pullRequests}
      where repo_id = ${repoId} and state = 'MERGED' and merged_at between ${since} and ${at}`),
  ]);
  return {
    waits: rowsOf<{ wait: number | string }>(waits)
      .map((r) => Number(r.wait))
      .sort((a, b) => a - b),
    merged: rowsOf<{ n: number }>(merged)[0]?.n ?? 0,
  };
}

const EMPTY: Omit<ComparisonSide, "asked" | "lookup" | "oldBefore"> = {
  words: { status: null, lastCommit: null, language: null, licence: null, description: null },
  yours: null,
  numbers: {
    maintainers: null,
    busFactor: null,
    people: null,
    lines: null,
    stars: null,
    commits: null,
    merged: null,
    firstReview: null,
    releases: null,
    withoutActiveOwner: null,
    oldCode: null,
    scorecard: null,
  },
  weeks: null,
  people: [],
  peopleTotal: 0,
  age: [],
  reviews: null,
  tide: null,
};

async function sideOf(
  deps: Deps,
  viewer: Viewer,
  me: string | null,
  owner: string,
  name: string,
  at: number,
): Promise<ComparisonSide> {
  const asked = `${owner}/${name}`;
  const oldBefore = new Date(at * 1000).getUTCFullYear() - OLD_YEARS;
  const known: Lookup = await lookup(deps, viewer, owner, name);
  const facts = known.facts;
  const bytes = (facts?.languages ?? []).reduce((n, l) => n + l.bytes, 0);
  const top = [...(facts?.languages ?? [])].sort((a, b) => b.bytes - a.bytes)[0];
  const words = {
    ...EMPTY.words,
    language: top && bytes > 0 ? { name: top.name, share: top.bytes / bytes } : null,
    licence: facts?.license ?? null,
    description: facts?.description ?? null,
  };
  const bare: ComparisonSide = {
    ...EMPTY,
    asked,
    lookup: known,
    oldBefore,
    words,
    numbers: { ...EMPTY.numbers, stars: facts?.stars ?? null },
  };
  if (!known.report) return bare;
  const read = (k: string) =>
    reportEntry(deps, viewer, known.owner, known.name, k, false).catch(() => null);
  const [row] = await deps.db
    .select({ si: repositories.indexId, pullsReadAt: repositories.pullsReadAt })
    .from(repositories)
    .where(eq(repositories.id, known.id));
  const si = row?.si ?? null;
  const firstDay = Math.floor(at / DAY) - WEEKS * 7 + 1;
  const [vitals, people, ages, signals, days, pulls, tide, outline] = await Promise.all([
    read(VITALS).then((v) => usable<Vitals>(v)),
    read(PEOPLE).then((v) => usable<People>(v)),
    read(AGES).then((v) => usable<Ages>(v)),
    read(SIGNALS).then((v) => usable<Signals>(v)),
    si === null ? null : repositoryDays(deps.db, [known.id], me, firstDay, WEEKS * 7),
    row?.pullsReadAt ? reviewsOf(deps.db, known.id, at) : null,
    si === null ? null : releaseTide(deps.db, si, at),
    words.language ? null : read(OUTLINE).then((v) => usable<Outline>(v)),
  ]);
  const own = days?.get(known.id);
  const held = new Set((people?.bus_factor?.people ?? []).map((p) => p.person.id));
  const authors = (people?.people ?? []).filter((p) => p.commits > (p.co_authored ?? 0));
  const age = (ages?.by === "lines" ? ages.years : [])
    .map((year, i) => ({ year, lines: ages?.lines[i] ?? 0 }))
    .sort((a, b) => a.year - b.year);
  const aged = age.reduce((n, a) => n + a.lines, 0);
  const old = age.reduce((n, a) => n + (a.year < oldBefore ? a.lines : 0), 0);
  const waits = pulls?.waits ?? [];
  const knowledge = vitals?.knowledge;
  return {
    ...bare,
    words: {
      ...words,
      language: words.language ?? outline?.language ?? null,
      status: vitals?.status ?? null,
      lastCommit: vitals?.last_commit ?? null,
    },
    yours: own && me ? own.yours.slice(-YEAR).reduce((a, b) => a + b, 0) : null,
    numbers: {
      maintainers: vitals?.maintainers.length ?? null,
      busFactor: vitals?.bus_factor ?? null,
      people: people?.basis?.people ?? null,
      lines: vitals?.code_lines ?? null,
      stars: facts?.stars ?? null,
      commits: people?.basis?.commits ?? null,
      merged: pulls?.merged ?? null,
      firstReview: middle(waits),
      releases: vitals?.releases?.in_year ?? null,
      withoutActiveOwner: knowledge && knowledge.lines > 0 ? 1 - knowledge.active_share : null,
      oldCode: aged > 0 ? old / aged : null,
      scorecard: signals?.scorecard?.score ?? null,
    },
    weeks: own
      ? {
          from: firstDay * DAY,
          commits: Array.from({ length: WEEKS }, (_, w) =>
            own.days.slice(w * 7, w * 7 + 7).reduce((a, b) => a + b, 0),
          ),
        }
      : null,
    people: authors.slice(0, PEOPLE_SHOWN).map((p) => ({
      name: p.person.name,
      login: p.person.login,
      commits: p.commits,
      held: held.has(p.person.id),
      you: me !== null && p.person.login?.toLowerCase() === me,
    })),
    peopleTotal: people?.basis?.people ?? 0,
    age,
    reviews: pulls
      ? {
          waits: spread(waits),
          pulls: waits.length,
          withinDay: waits.length > 0 ? waits.filter((w) => w <= DAY).length / waits.length : null,
        }
      : null,
    tide,
  };
}

/** Two to four repositories in one answer: the numbers, words and drawings Compare sets side by side, each over the last twelve months unless its name says otherwise; one without a Report has GitHub's facts only, and a private one the viewer cannot open reads as not found. */
export async function comparisonOf(
  deps: Deps,
  viewer: Viewer & { login: () => Promise<string | null> },
  names: string[],
  at: number = now(),
): Promise<Comparison> {
  const asked = comparedNames(names);
  if (!asked) throw new SiteError(400, "Compare two to four repositories, each named owner/name.");
  const me = (await viewer.login().catch(() => null))?.toLowerCase() ?? null;
  return {
    at,
    sides: await Promise.all(asked.map((n) => sideOf(deps, viewer, me, n.owner, n.name, at))),
  };
}
