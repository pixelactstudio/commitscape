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
import { SiteError } from "./http";
import { sumSince } from "./listed-days";
import { choicesOf } from "./people";
import {
  profileNow,
  readProfile,
  STORED_ONLY,
  type ProfileDeps,
  type ProfileViewer,
} from "./profiles";

const VERSUS_PRS_FOR = 3 * 365 * 86_400;

/** A person's commits and reviews in public repositories in each Window, from the days GitHub listed; undefined when it listed none. */
function countedOf({ year }: Profile, at: number): VersusPerson["counted"] {
  if (!year) return undefined;
  const today = Math.floor(at / 86_400);
  const count = (span: VersusSpan) => {
    const from = today - VERSUS_SPANS[span] + 1;
    return {
      commits: sumSince(year.commits, year.firstDay, from),
      reviews: sumSince(year.reviews, year.firstDay, from),
    };
  };
  return { "30d": count("30d"), "90d": count("90d"), "1y": count("1y") };
}

type Behind = { again?: boolean; soon?: number };

async function read(deps: ProfileDeps, login: string, reader: ProfileViewer, behind?: Behind) {
  if (!isLogin(login)) throw new SiteError(404, "That is not a GitHub username.");
  const chosen = await choicesOf(deps, login);
  if (chosen.hidden || !chosen.versus)
    throw new SiteError(404, `@${login} has chosen to stay out of comparisons.`);
  const since = Math.floor(Date.now() / 86_400_000) * 86_400 - VERSUS_PRS_FOR;
  const p = behind
    ? await profileNow(deps, reader, login, { full: true, since, wait: false, ...behind })
    : await readProfile(deps, reader, login, true, since);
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
  const counted = countedOf(p, at);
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
    read: {
      prs: p.read.prs,
      prsTotal: p.read.prsTotal,
      complete: p.read.complete,
      ...(p.read.missing ? { missing: p.read.missing } : {}),
      ...(p.read.reading ? { reading: true } : {}),
      ...(p.read.waiting ? { waiting: true } : {}),
      ...(p.read.failed ? { failed: true } : {}),
    },
    ...(counted ? { counted } : {}),
    merged: mergedOf(p, firstDay + from),
    windows: {
      "30d": windowTotals(p, VERSUS_SPANS["30d"], at),
      "90d": windowTotals(p, VERSUS_SPANS["90d"], at),
      "1y": windowTotals(p, VERSUS_SPANS["1y"], at),
    },
  };
}

/** Two people side by side in full: each view's winner, then their years, languages, traits and the repositories they share; read from GitHub by `reader` when not stored, with their pull requests of the last three years. With `behind` it answers with what is stored, each person saying whether more is being read, after waiting `soon` milliseconds for a read that ends by then; `again` asks GitHub once more after it failed. */
export async function versusFullOf(
  deps: ProfileDeps,
  a: string,
  b: string,
  reader: ProfileViewer = STORED_ONLY,
  behind?: Behind,
): Promise<VersusFull> {
  if (a.toLowerCase() === b.toLowerCase())
    throw new SiteError(400, "A Versus needs two different people.");
  const [x, y] = await Promise.all([read(deps, a, reader, behind), read(deps, b, reader, behind)]);
  const [sa, sb] = [side(x.p, x.engine?.surviving ?? null), side(y.p, y.engine?.surviving ?? null)];
  return {
    a: sa,
    b: sb,
    rows: versusRows(sa, sb),
    people: { a: personOf(x.p, x.engine), b: personOf(y.p, y.engine) },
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
