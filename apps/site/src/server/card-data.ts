import "@tanstack/react-start/server-only";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import {
  agePeriods,
  achievementsOf,
  archetypesOf,
  isFix,
  key,
  PERSON_DAYS,
  type Achievement,
  type AgeCardData,
  type Ages,
  type CardMilestone,
  type CardWork,
  type Facts,
  type LandCardData,
  type Land,
  type Landscape,
  type OrganisationCardData,
  type Outline,
  type People,
  type PeopleCardData,
  type PersonCardData,
  type PlaceCardData,
  type Profile,
  type ReleaseCardData,
  type ReleaseReport,
  type Releases,
  type RepoCardData,
  type RepoNumbersCardData,
  type RepoStripCardData,
  type RepositoryCardData,
  type TraitInput,
  type VersusCardData,
} from "@commitscape/data";
import { repoId, schema } from "@commitscape/server";
import { engineOf, survivingTotal } from "./engine";
import { SiteError } from "./http";
import { isHidden, unlistedAmong } from "./people";
import { personDaysOf } from "./person-days";
import { NotRead, publicOnly, STORED_ONLY, stillOpen } from "./profiles";
import { reportEntry, type Deps } from "./repos";
import { standingsOf } from "./standings";
import { versusOf } from "./versus";

const { profiles, repositories } = schema;

export const HIDDEN = "This person has chosen to stay out, so they have no Cards.";

export const anonymous = {
  ...STORED_ONLY,
  address: "cards",
  sameOrigin: true,
  session: async () => null,
};

async function refuseHidden(deps: Deps, login: string): Promise<void> {
  if (await isHidden(deps, login)) throw new SiteError(404, HIDDEN);
}

export async function storedProfile(deps: Deps, login: string): Promise<Profile | null> {
  const [row] = await deps.db
    .select({ data: profiles.data, raw: profiles.raw })
    .from(profiles)
    .where(and(eq(profiles.login, login.toLowerCase()), eq(profiles.scope, "public")));
  return row?.data && publicOnly(row) ? stillOpen(deps.db, JSON.parse(row.data) as Profile) : null;
}

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

function workOf(input: TraitInput): CardWork | null {
  const first = archetypesOf(input)[0];
  if (!first) return null;
  const t = input.totals;
  const merged = input.prs.filter((p) => p.state === "MERGED" && p.repo !== "");
  const fixes = merged.filter((p) => isFix(p.title)).length;
  const spoken = new Map<string, number>();
  for (const l of input.years.flatMap((y) => y.languages))
    spoken.set(l.name, (spoken.get(l.name) ?? 0) + l.commits);
  const all = sum([...spoken.values()]);
  const of = (why: string, marks: CardWork["marks"]): CardWork => ({
    title: first.title,
    why,
    marks,
  });
  switch (first.id) {
    case "reviewer":
      return of("more reviews than opened", [
        { value: t.reviews, label: "reviews" },
        { value: t.prsOpened, label: "opened" },
      ]);
    case "janitor":
      return of("more lines removed than added", [
        { value: t.linesRemoved ?? 0, label: "removed" },
        { value: t.linesAdded ?? 0, label: "added" },
      ]);
    case "firefighter":
      return of("half of what they merged are fixes", [
        { value: fixes, label: "fixes" },
        { value: merged.length - fixes, label: "others" },
      ]);
    case "polyglot":
      return of("five languages or more", [
        { value: [...spoken.values()].filter((n) => n * 20 >= all).length, label: "languages" },
      ]);
    case "marathoner":
      return of("a long run of days in a row", [{ value: t.longestStreak, label: "days" }]);
    case "builder":
      return of("adds twice what they remove", [
        { value: t.linesAdded ?? 0, label: "added" },
        { value: t.linesRemoved ?? 0, label: "removed" },
      ]);
  }
}

const COUNTS: Partial<Record<Achievement["id"], [number, string]>> = {
  "prs-100": [100, "pull requests merged"],
  "prs-1000": [1_000, "pull requests merged"],
  "reviews-100": [100, "reviews"],
  "reviews-1000": [1_000, "reviews"],
  demolition: [10_000, "lines removed at once"],
  "streak-30": [30, "days in a row"],
  "streak-100": [100, "days in a row"],
  "surviving-10k": [10_000, "lines still running"],
};

const FIRST_OFFERED: Achievement["id"][] = [
  "reviews-1000",
  "prs-1000",
  "streak-100",
  "surviving-10k",
  "reviews-100",
  "prs-100",
  "streak-30",
  "demolition",
  "star-10k",
  "survivor-5y",
];

function milestoneOf(all: Achievement[], asked: string | null): CardMilestone | null {
  const earned = all.filter((a) => a.earned);
  const found = asked
    ? earned.find((a) => a.id === asked)
    : (earned.filter((a) => a.at).sort((a, b) => (a.at! < b.at! ? 1 : -1))[0] ??
      FIRST_OFFERED.flatMap((id) => earned.find((a) => a.id === id) ?? [])[0]);
  if (asked && !found) throw new SiteError(404, "No such Achievement reached.");
  if (!found) return null;
  const count = COUNTS[found.id];
  return {
    id: found.id,
    title: found.title,
    at: found.at,
    count: count?.[0] ?? null,
    unit: count?.[1] ?? null,
  };
}

/** A person's Cards from what is stored: their public Profile, their days and their counted lines, never from GitHub; null until a Profile is stored. */
export async function personCardData(
  deps: Deps,
  login: string,
  milestone: string | null = null,
  at: number = Math.floor(Date.now() / 1000),
): Promise<PersonCardData | null> {
  await refuseHidden(deps, login);
  const p = await storedProfile(deps, login);
  if (!p) return null;
  const end = p.calendar.firstDay + p.calendar.days.length - 1;
  const [days, engine, kept] = await Promise.all([
    personDaysOf({ db: deps.db, github: deps.github }, STORED_ONLY, login, at),
    engineOf(deps, anonymous, login),
    survivingTotal(deps.db, login),
  ]);
  const shift = end - (PERSON_DAYS - 2) - days.firstDay;
  const aligned = (list: readonly number[]) =>
    Array.from({ length: PERSON_DAYS - 1 }, (_, i) => list[i + shift] ?? 0);
  const worked = days.repositories
    .map((r) => ({ name: r.name, made: aligned(r.made), reviewed: aligned(r.reviewed) }))
    .filter((r) => sum(r.made) + sum(r.reviewed) > 0);
  const years = p.years.filter((y) => y.languages.length > 0).sort((a, b) => a.year - b.year);
  const names = [...new Set(years.flatMap((y) => y.languages.map((l) => l.name)))];
  const input: TraitInput = {
    totals: p.totals,
    years: p.years,
    prs: p.prs,
    calendar: p.calendar,
    complete: p.read.complete,
    engine: kept ? { surviving: kept.surviving, oldest: kept.oldest } : null,
    now: at,
  };
  return {
    person: { login: p.identity.login, name: p.identity.name ?? p.identity.login },
    end,
    days: p.calendar.days,
    totals: {
      contributions: p.totals.contributions,
      prsMerged: p.totals.prsMerged,
      reviews: p.totals.reviews,
    },
    repositories: worked,
    repositoryCount: worked.length + days.others.repositories,
    languages: {
      years: years.map((y) => y.year),
      list: names.map((name) => ({
        name,
        values: years.map((y) => y.languages.find((l) => l.name === name)?.commits ?? 0),
      })),
    },
    surviving:
      engine.surviving === null
        ? null
        : { lines: engine.surviving, added: engine.added, years: engine.years },
    work: workOf(input),
    milestone: milestoneOf(achievementsOf(input), milestone),
  };
}

type Gathering = { gathering: true };

async function entry<T>(
  deps: Deps,
  owner: string,
  repo: string,
  path: string,
  params: Record<string, string> = {},
): Promise<T | null> {
  const value = await reportEntry(deps, anonymous, owner, repo, key(path, params), false).catch(
    (e: unknown) => {
      if (e instanceof SiteError && e.status === 404) return null;
      throw e;
    },
  );
  return value && !(value as Gathering).gathering ? (value as T) : null;
}

type Head = {
  data: RepoCardData;
  facts: Facts | null;
  language: string | null;
  stars: number | null;
  outline: Outline | null;
};

function factsOf(text: string | null): Facts | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as Facts;
  } catch {
    return null;
  }
}

async function headOf(deps: Deps, owner: string, repo: string): Promise<Head> {
  const id = repoId(owner, repo);
  const [row] = id ? await deps.db.select().from(repositories).where(eq(repositories.id, id)) : [];
  if (row?.isPrivate) throw new SiteError(404, "This repository has no Cards.");
  if (!row?.reportKey) throw new SiteError(404, "commitscape has no Report of this repository.");
  const outline = await entry<Outline>(deps, row.owner, row.name, "/api/outline");
  const facts = factsOf(row.facts);
  return {
    data: { owner: row.owner, name: row.name, weeks: outline?.weeks ?? null },
    facts,
    language: facts?.languages[0]?.name ?? row.language,
    stars: facts?.stars ?? row.stars,
    outline,
  };
}

/** A person's place among everyone who committed in a repository in 12 months. */
export async function placeCardData(
  deps: Deps,
  login: string,
  owner: string,
  repo: string,
): Promise<PlaceCardData | null> {
  await refuseHidden(deps, login);
  const standings = await standingsOf(deps, anonymous, owner, repo);
  const row = standings.people.find((r) => r.login?.toLowerCase() === login.toLowerCase());
  if (!row) throw new SiteError(404, "No Standing of that person in that repository.");
  const year = await entry<People>(deps, standings.repo.owner, standings.repo.name, "/api/people", {
    window: "1y",
  });
  if (!year) return null;
  const order = [...year.people].sort((a, b) => b.commits - a.commits);
  const at = order.findIndex((q) => q.person.login?.toLowerCase() === login.toLowerCase());
  return {
    person: { login: row.login ?? login, name: row.name },
    repo: { owner: standings.repo.owner, name: standings.repo.name },
    commits: order.map((q) => q.commits),
    at: at < 0 ? null : at,
  };
}

/** Two people side by side over the last 12 months; null until both Profiles are stored. */
export async function versusCardData(
  deps: Deps,
  a: string,
  b: string,
): Promise<VersusCardData | null> {
  await refuseHidden(deps, a);
  await refuseHidden(deps, b);
  const versus = await versusOf({ db: deps.db, github: deps.github }, a, b).catch((e: unknown) => {
    if (e instanceof NotRead) return null;
    throw e;
  });
  if (!versus) return null;
  const side = async (login: string, name: string | null) => {
    const p = await storedProfile(deps, login);
    const days = p?.calendar.days.slice(-365) ?? [];
    return { login, name: name ?? login, days, contributions: sum(days) };
  };
  return {
    a: await side(versus.a.identity.login, versus.a.identity.name),
    b: await side(versus.b.identity.login, versus.b.identity.name),
  };
}

async function listed<T extends { person: { login: string | null } }>(
  deps: Deps,
  people: readonly T[],
): Promise<T[]> {
  const out = await unlistedAmong(
    deps,
    people.flatMap((p) => (p.person.login ? [p.person.login] : [])),
  );
  return people.filter((p) => !p.person.login || !out.has(p.person.login.toLowerCase()));
}

export async function repositoryCardData(
  deps: Deps,
  owner: string,
  repo: string,
): Promise<RepositoryCardData | null> {
  const head = await headOf(deps, owner, repo);
  const year = await entry<Landscape>(deps, head.data.owner, head.data.name, "/api/landscape", {
    window: "1y",
  });
  if (!year) return null;
  return {
    repo: head.data,
    until: year.to,
    commits: year.now.commits,
    people: year.now.people,
    folders: year.hills.rows.map((r) => ({ name: r.path, counts: r.counts })),
  };
}

export async function peopleCardData(
  deps: Deps,
  owner: string,
  repo: string,
): Promise<PeopleCardData | null> {
  const head = await headOf(deps, owner, repo);
  const year = await entry<People>(deps, head.data.owner, head.data.name, "/api/people", {
    window: "1y",
  });
  if (!year) return null;
  const order = [...year.people].sort((a, b) => b.commits - a.commits);
  return {
    repo: head.data,
    total: year.basis?.people ?? order.length,
    people: (await listed(deps, order)).slice(0, 7).map((p) => ({
      login: p.person.login,
      name: p.person.name,
      commits: p.commits,
    })),
  };
}

export async function landCardData(
  deps: Deps,
  owner: string,
  repo: string,
): Promise<LandCardData | null> {
  const head = await headOf(deps, owner, repo);
  const land = await entry<Land>(deps, head.data.owner, head.data.name, "/api/land", {
    window: "1y",
  });
  if (!land) return null;
  const folder = (path: string) => (path.includes("/") ? path.slice(0, path.indexOf("/")) : "/");
  return {
    repo: head.data,
    files: land.land.map((f) => ({ path: f.path, lines: f.lines, commits: f.commits })),
    rest: land.rest.map((r) => ({
      folder: r.folder,
      files: r.files,
      lines: r.lines,
      commits: r.commits,
    })),
    lines: land.lines,
    folders: new Set([
      ...land.land.map((f) => folder(f.path)),
      ...land.rest.map((r) => r.folder.replace(/\/$/, "") || "/"),
    ]).size,
  };
}

export async function ageCardData(
  deps: Deps,
  owner: string,
  repo: string,
): Promise<AgeCardData | null> {
  const head = await headOf(deps, owner, repo);
  const ages = await entry<Ages>(deps, head.data.owner, head.data.name, "/api/ages");
  if (!ages) return null;
  const now = new Date(ages.at * 1000).getUTCFullYear();
  const older = (year: number) => sum(ages.lines.filter((_, i) => ages.years[i]! < year));
  const year = older(now - 3) > 0 ? now - 3 : now;
  const periods = agePeriods(ages);
  return {
    repo: head.data,
    by: ages.by,
    years: ages.years,
    counts: ages.lines,
    total: ages.total,
    before: { year, count: older(year) },
    ...(periods.step === "year"
      ? {}
      : {
          periods: {
            step: periods.step,
            labels: periods.labels,
            counts: periods.lines(ages),
            at: ages.at,
            middle: ages.median_days ?? null,
          },
        }),
  };
}

/** A release of a repository: the tag asked, else its newest stable one. */
export async function releaseCardData(
  deps: Deps,
  owner: string,
  repo: string,
  asked: string | null,
): Promise<ReleaseCardData | null> {
  const head = await headOf(deps, owner, repo);
  let tag = asked;
  if (!tag) {
    const releases = await entry<Releases>(deps, head.data.owner, head.data.name, "/api/releases");
    const order = releases?.tags ?? [];
    tag = (order.find((t) => t.version && !t.pre && t.mainline) ?? order[0])?.name ?? null;
  }
  if (!tag) return null;
  const report = await entry<ReleaseReport>(deps, head.data.owner, head.data.name, "/api/release", {
    tag,
  });
  if (!report) {
    if (asked) throw new SiteError(404, "No such release.");
    return null;
  }
  return {
    repo: head.data,
    tag: report.tag,
    at: report.tag_time,
    commits: report.commits,
    people: report.lists["people"]?.total ?? report.people.length,
    days: report.days_since_base,
    build: report.build_up.map((d) => ({
      day: Math.floor(d.day / 86_400),
      kinds: d.kinds.map((k) => ({ kind: k.kind, count: k.commits })),
    })),
  };
}

export async function repoNumbersCardData(
  deps: Deps,
  owner: string,
  repo: string,
): Promise<RepoNumbersCardData | null> {
  const head = await headOf(deps, owner, repo);
  const outline = head.outline;
  if (!outline) return null;
  return {
    repo: head.data,
    since: outline.first_commit,
    stars: head.stars,
    lines: outline.code_lines,
    people: outline.people,
    releases: outline.releases.events,
  };
}

export async function repoStripCardData(
  deps: Deps,
  owner: string,
  repo: string,
): Promise<RepoStripCardData | null> {
  const head = await headOf(deps, owner, repo);
  const year = await entry<People>(deps, head.data.owner, head.data.name, "/api/people", {
    window: "1y",
  });
  const order = [...(year?.people ?? [])].sort((a, b) => b.commits - a.commits);
  return {
    repo: head.data,
    language: head.language,
    licence: head.facts?.license ?? null,
    stars: head.stars,
    faces: (await listed(deps, order)).slice(0, 5).map((p) => p.person.login),
  };
}

const MOST_PROJECTS = 40;

/** An organisation's public repositories that are read here, the largest first. */
export async function organisationCardData(
  deps: Deps,
  owner: string,
): Promise<OrganisationCardData> {
  const rows = await deps.db
    .select({
      owner: repositories.owner,
      name: repositories.name,
      lines: repositories.codeLines,
      changes: repositories.commits30d,
      keepers: repositories.maintainers,
    })
    .from(repositories)
    .where(
      and(
        sql`lower(${repositories.owner}) = ${owner.toLowerCase()}`,
        eq(repositories.isPrivate, false),
        eq(repositories.status, "ok"),
        isNotNull(repositories.codeLines),
      ),
    )
    .orderBy(desc(repositories.codeLines));
  return {
    owner: rows[0]?.owner ?? owner,
    lines: sum(rows.map((r) => r.lines ?? 0)),
    projects: rows.slice(0, MOST_PROJECTS).map((r) => ({
      name: r.name,
      lines: r.lines ?? 0,
      changes: r.changes ?? 0,
      keepers: r.keepers ?? 0,
    })),
  };
}
