import "@tanstack/react-start/server-only";
import {
  achievementsOf,
  archetypesOf,
  betweenOf,
  isLogin,
  sharedRepositories,
  versusRows,
  VERSUS_SPANS,
  windowTotals,
  type Profile,
  type VersusFull,
  type VersusMerged,
  type VersusPerson,
  type VersusRow,
  type VersusSide,
  type VersusSpan,
} from "@commitscape/data";
import { survivingTotal } from "./engine";
import { graphql } from "./graphql";
import { SiteError } from "./http";
import { choicesOf } from "./people";
import { COUNTED, inPublic, type Counted } from "./person-days";
import { readProfile, STORED_ONLY, type ProfileDeps, type ProfileViewer } from "./profiles";

const VERSUS_PRS_FOR = 3 * 365 * 86_400;

const COLLECTED = `totalCommitContributions totalPullRequestReviewContributions
      commitContributionsByRepository${COUNTED} pullRequestReviewContributionsByRepository${COUNTED}`;

const COUNTS = `query($login: String!, $to: DateTime!, $month: DateTime!, $quarter: DateTime!, $year: DateTime!) {
  user(login: $login) {
    month: contributionsCollection(from: $month, to: $to) { ${COLLECTED} }
    quarter: contributionsCollection(from: $quarter, to: $to) { ${COLLECTED} }
    year: contributionsCollection(from: $year, to: $to) { ${COLLECTED} }
  }
}`;

type Collection = {
  totalCommitContributions: number;
  totalPullRequestReviewContributions: number;
  commitContributionsByRepository?: Counted;
  pullRequestReviewContributionsByRepository?: Counted;
};

/** A person's commits and reviews in public repositories in each Window, asked of GitHub for exactly those days; null without a token or when GitHub does not answer. */
async function countsOf(
  deps: ProfileDeps,
  token: string | null,
  login: string,
): Promise<VersusPerson["counted"] | null> {
  if (!token) return null;
  const to = Math.floor(Date.now() / 1000);
  const from = (span: VersusSpan) =>
    new Date((to - VERSUS_SPANS[span] * 86_400) * 1000).toISOString();
  const answer = await graphql<{
    user: Partial<Record<"month" | "quarter" | "year", Collection>> | null;
  }>({ api: deps.github.api, token, fetcher: deps.github.fetcher }, COUNTS, {
    login,
    to: new Date(to * 1000).toISOString(),
    month: from("30d"),
    quarter: from("90d"),
    year: from("1y"),
  }).catch(() => null);
  const count = (c: Collection | undefined) =>
    c && {
      commits: inPublic(c.totalCommitContributions, c.commitContributionsByRepository),
      reviews: inPublic(
        c.totalPullRequestReviewContributions,
        c.pullRequestReviewContributionsByRepository,
      ),
    };
  const month = count(answer?.user?.month);
  const quarter = count(answer?.user?.quarter);
  const year = count(answer?.user?.year);
  return month && quarter && year ? { "30d": month, "90d": quarter, "1y": year } : null;
}

async function read(deps: ProfileDeps, login: string, reader: ProfileViewer, full = true) {
  if (!isLogin(login)) throw new SiteError(404, "That is not a GitHub username.");
  const chosen = await choicesOf(deps, login);
  if (chosen.hidden || !chosen.versus)
    throw new SiteError(404, `@${login} has chosen to stay out of comparisons.`);
  const since = Math.floor(Date.now() / 86_400_000) * 86_400 - VERSUS_PRS_FOR;
  const p = await readProfile(deps, reader, login, full, full ? since : undefined);
  const engine = await survivingTotal(deps.db, login);
  return { p, engine };
}

function side(p: Profile, surviving: number | null): VersusSide {
  return {
    identity: { login: p.identity.login, name: p.identity.name },
    totals: p.totals,
    surviving,
  };
}

/** One side of a comparison from what is stored: a person's public Profile and their counted Surviving Lines; a hidden person is refused. */
export async function sideOf(deps: ProfileDeps, login: string): Promise<VersusSide> {
  const { p, engine } = await read(deps, login, STORED_ONLY);
  return side(p, engine?.surviving ?? null);
}

function mergedOf(p: Profile, since: number): VersusMerged[] | null {
  if (!p.read.complete && p.prs.length === 0) return null;
  return p.prs.flatMap((r) => {
    if (r.state !== "MERGED" || !r.mergedAt) return [];
    const merged = Date.parse(r.mergedAt);
    const day = Math.floor(merged / 86_400_000);
    if (day < since) return [];
    return [
      {
        day,
        added: r.promotion ? 0 : r.additions,
        hours: (merged - Date.parse(r.createdAt)) / 3_600_000,
      },
    ];
  });
}

/** What the full comparison shows of one person: their last year a day at a time, their years, languages, merged pull requests, Archetypes and Achievements. */
export function personOf(
  p: Profile,
  engine: Awaited<ReturnType<typeof survivingTotal>>,
  at = Math.floor(Date.now() / 1000),
): VersusPerson {
  const { firstDay, days } = p.calendar;
  const from = Math.max(0, days.length - 364 - (((firstDay + days.length - 1 + 3) % 7) + 1));
  const languages = new Map<string, { name: string; colour: string | null; commits: number }>();
  for (const y of p.years)
    for (const l of y.languages)
      languages.set(l.name, {
        name: l.name,
        colour: l.colour,
        commits: (languages.get(l.name)?.commits ?? 0) + l.commits,
      });
  const input = {
    totals: p.totals,
    years: p.years,
    prs: p.prs,
    calendar: p.calendar,
    complete: p.read.complete,
    engine: engine ? { surviving: engine.surviving, oldest: engine.oldest } : null,
    now: at,
  };
  return {
    identity: p.identity,
    totals: p.totals,
    surviving: engine?.surviving ?? null,
    lastYear: { firstDay: firstDay + from, days: days.slice(from) },
    years: p.years.map((y) => ({
      year: y.year,
      contributions: y.commits + y.prs + y.reviews + y.issues + y.hidden,
      commits: y.commits,
      prs: y.prs,
      reviews: y.reviews,
      issues: y.issues,
    })),
    languages: [...languages.values()].sort((x, y) => y.commits - x.commits),
    archetypes: archetypesOf(input),
    achievements: achievementsOf(input),
    repositories: p.repositories.filter((r) => !r.private).length,
    read: { prs: p.read.prs, prsTotal: p.read.prsTotal, complete: p.read.complete },
    merged: mergedOf(p, firstDay + from),
    windows: {
      "30d": windowTotals(p, VERSUS_SPANS["30d"], at),
      "90d": windowTotals(p, VERSUS_SPANS["90d"], at),
      "1y": windowTotals(p, VERSUS_SPANS["1y"], at),
    },
  };
}

/** Two people side by side in full: each view's winner, then their years, languages, traits and the repositories they share; read from GitHub by `reader` when not stored, with their pull requests of the last three years unless `full` is false, when what needs those waits for a second read. */
export async function versusFullOf(
  deps: ProfileDeps,
  a: string,
  b: string,
  reader: ProfileViewer = STORED_ONLY,
  full = true,
): Promise<VersusFull> {
  if (a.toLowerCase() === b.toLowerCase())
    throw new SiteError(400, "A Versus needs two different people.");
  const [x, y] = await Promise.all([read(deps, a, reader, full), read(deps, b, reader, full)]);
  const token = full ? await reader.token().catch(() => null) : null;
  const [ca, cb] = await Promise.all([countsOf(deps, token, a), countsOf(deps, token, b)]);
  const counted = (p: VersusPerson, c: VersusPerson["counted"] | null): VersusPerson =>
    c ? { ...p, counted: c } : p;
  const [sa, sb] = [side(x.p, x.engine?.surviving ?? null), side(y.p, y.engine?.surviving ?? null)];
  return {
    a: sa,
    b: sb,
    rows: versusRows(sa, sb),
    people: { a: counted(personOf(x.p, x.engine), ca), b: counted(personOf(y.p, y.engine), cb) },
    shared: sharedRepositories(x.p.repositories, y.p.repositories),
    between: betweenOf(x.p, y.p),
  };
}

export type Versus = { a: VersusSide; b: VersusSide; rows: VersusRow[] };

/** Two people side by side from what is stored, with a winner for each view and none overall. */
export async function versusOf(deps: ProfileDeps, a: string, b: string): Promise<Versus> {
  if (a.toLowerCase() === b.toLowerCase())
    throw new SiteError(400, "A Versus needs two different people.");
  const [x, y] = await Promise.all([sideOf(deps, a), sideOf(deps, b)]);
  return { a: x, b: y, rows: versusRows(x, y) };
}
