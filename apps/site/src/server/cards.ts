import "@tanstack/react-start/server-only";
import { Resvg } from "@resvg/resvg-js";
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import {
  type AchievementCardData,
  type Activity,
  type ArchetypeCardData,
  type CardImages,
  type CardKind,
  type Facts,
  type HallOfFameData,
  type People,
  type Profile,
  type ProfileCardData,
  type RepoActivityData,
  type Responses,
  key,
  repositoriesIn,
  type StandingCardData,
  type VersusCardData,
  type Vitals,
} from "@commitscape/data";
import { now, repoId, schema } from "@commitscape/server";
import {
  ACTIVITY_FACES,
  badgeOf,
  badgeSvg,
  CARD_DESIGN,
  CARDS,
  FACES_SHOWN,
  HALL_SHOWN,
  DEFAULT_STYLE,
  isBadge,
  isOffered,
  notBuilt,
  placesFor,
  styleKey,
  topLine,
  type CardSpec,
  type CardStyle,
  type BadgeKind,
  type CardTheme,
} from "@commitscape/ui";
import { renderCard, renderPending } from "@commitscape/ui/cards/render";
import { gatheredAnswer, gatheredRow } from "./gathered";
import { SiteError } from "./http";
import { survivingTotal } from "./engine";
import { hiddenAmong, isHidden } from "./people";
import { rowsOf } from "./pulls";
import { Sized } from "./sized";
import { NotRead, STORED_ONLY, stillOpen } from "./profiles";
import { reportEntry, rowOf, type Deps } from "./repos";
import { standingsOf } from "./standings";
import { traitsOf } from "./traits";
import { versusOf } from "./versus";

const { closings, profiles, pullRequests, repositories, storedIndexes } = schema;

export const CARD_FOR = 6 * 3600;
const PENDING_FOR = 60;
const UNOFFERED_BYTES = 32 * 1024 ** 2;

export type CardDeps = Deps & { site: string; avatar?: (login: string) => Promise<string | null> };
export type Subject = {
  login?: string;
  owner?: string;
  repo?: string;
  versus?: string;
  achievement?: string;
};
export type Format = "svg" | "png";
export type Served = { body: Uint8Array; type: string; maxAge: number; ms: number | null };

const anonymous = { ...STORED_ONLY, address: "cards", sameOrigin: true, session: async () => null };

const faces = new Map<string, Promise<string | null>>();

/** A GitHub avatar as a data URL, kept in memory; avatars come from GitHub's image host, never its API. */
export function avatarOf(login: string): Promise<string | null> {
  const key = login.toLowerCase();
  let found = faces.get(key);
  if (!found) {
    found = fetch(`https://github.com/${encodeURIComponent(login)}.png?size=96`)
      .then(async (r) =>
        r.ok
          ? `data:${r.headers.get("content-type") ?? "image/png"};base64,${Buffer.from(await r.arrayBuffer()).toString("base64")}`
          : null,
      )
      .catch(() => null);
    faces.set(key, found);
    if (faces.size > 2000) faces.delete(faces.keys().next().value as string);
  }
  return found;
}

async function images(deps: CardDeps, logins: (string | null)[]): Promise<CardImages> {
  const out: CardImages = {};
  await Promise.all(
    [...new Set(logins.filter((l): l is string => !!l))].map(async (l) => {
      const face = await (deps.avatar ?? avatarOf)(l);
      if (face) out[l.toLowerCase()] = face;
    }),
  );
  return out;
}

/** A person's Card numbers from their stored public Profile and the engine's counts, never from GitHub; null until a Profile is stored, when `read` (given only for someone signed in) reads one in the background. */
export async function profileCardData(
  deps: CardDeps,
  login: string,
  read?: () => Promise<unknown>,
): Promise<ProfileCardData | null> {
  if (await isHidden(deps, login))
    throw new SiteError(404, "This person has chosen to stay out, so they have no Cards.");
  const [row] = await deps.db
    .select({ data: profiles.data })
    .from(profiles)
    .where(and(eq(profiles.login, login.toLowerCase()), eq(profiles.scope, "public")));
  if (!row?.data) {
    if (read) void read().catch(() => null);
    return null;
  }
  const p = await stillOpen(deps.db, JSON.parse(row.data) as Profile);
  const engine = await survivingTotal(deps.db, login);
  const open = p.repositories.filter((r) => !r.private && (r.commits > 0 || r.prsMerged > 0));
  const committed = new Set([
    ...open.filter((r) => r.commits > 0).flatMap((r) => repoId(r.owner, r.name) ?? []),
    ...(engine?.ids ?? []),
  ]);
  return {
    identity: { login: p.identity.login, name: p.identity.name },
    totals: p.totals,
    repositories: [...open]
      .sort((a, b) => b.commits - a.commits || b.prsMerged - a.prsMerged)
      .slice(0, 5),
    spread: { commits: spreadOf(open, "commits"), prsMerged: spreadOf(open, "prsMerged") },
    years: p.years,
    calendar: {
      firstDay: p.calendar.firstDay + Math.max(0, p.calendar.days.length - 380),
      days: p.calendar.days.slice(-380),
    },
    engine: engine
      ? {
          surviving: engine.surviving,
          added: engine.added,
          repositories: engine.repositories,
          of: committed.size,
        }
      : null,
    at: p.fetchedAt,
  };
}

function spreadOf(repos: Profile["repositories"], by: "commits" | "prsMerged") {
  const some = repos.filter((r) => r[by] > 0);
  return { repositories: some.length, total: some.reduce((n, r) => n + r[by], 0) };
}

/** A person's place in one public repository, for its Card. */
export async function standingCardData(
  deps: CardDeps,
  login: string,
  owner: string,
  repo: string,
): Promise<StandingCardData> {
  if (await isHidden(deps, login))
    throw new SiteError(404, "This person has chosen to stay out, so they have no Cards.");
  const s = await standingsOf(deps, anonymous, owner, repo);
  const row = s.people.find((r) => r.login?.toLowerCase() === login.toLowerCase());
  if (!row) throw new SiteError(404, "No Standing of that person in that repository.");
  const places = placesFor(s, row.key);
  return {
    identity: { login: row.login ?? login, name: row.name },
    repo: { owner: s.repo.owner, name: s.repo.name },
    places,
    people: s.people.length,
    top: topLine(s, places),
    numbers: {
      surviving: row.surviving,
      prsMerged: row.prsMerged,
      reviews: row.reviews,
      commits: row.commits,
    },
  };
}

/** A public repository's people, for its hall of fame, with what GitHub says of the repository itself. */
export async function hallOfFameData(
  deps: CardDeps,
  owner: string,
  repo: string,
): Promise<HallOfFameData> {
  const s = await standingsOf(deps, anonymous, owner, repo);
  const id = repoId(s.repo.owner, s.repo.name);
  const [row] = id
    ? await deps.db
        .select({
          facts: repositories.facts,
          language: repositories.language,
          indexId: repositories.indexId,
          codeLines: repositories.codeLines,
          maintainers: repositories.maintainers,
          busFactor: repositories.busFactor,
          commits30d: repositories.commits30d,
        })
        .from(repositories)
        .where(eq(repositories.id, id))
    : [];
  const facts = factsOf(row?.facts ?? null);
  const top = s.people.slice(0, FACES_SHOWN);
  const [indexed] =
    id && row?.indexId
      ? await deps.db
          .select({ snapshot: storedIndexes.snapshot })
          .from(storedIndexes)
          .where(eq(storedIndexes.id, row.indexId))
      : [];
  const counted = indexed?.snapshot
    ? { n: indexed.snapshot.commits - indexed.snapshot.merges }
    : null;
  return {
    repo: {
      owner: s.repo.owner,
      name: s.repo.name,
      stars: facts?.stars ?? s.repo.stars,
      forks: facts?.forks ?? null,
      description: facts?.description ?? null,
      language: facts?.languages[0]?.name ?? row?.language ?? null,
    },
    people: top.map((r) => ({
      login: r.login,
      name: r.login && top.filter((o) => o.name === r.name).length > 1 ? `@${r.login}` : r.name,
      surviving: r.surviving,
      prsMerged: r.prsMerged,
      commits: r.commits,
    })),
    total: s.people.length,
    stats: row
      ? {
          commits: counted && counted.n > 0 ? counted.n : null,
          codeLines: row.codeLines,
          maintainers: row.maintainers,
          busFactor: row.busFactor,
          commits30d: row.commits30d,
        }
      : null,
  };
}

const VITALS = key("/api/vitals", {});
const YEAR_ACTIVITY = key("/api/activity", { window: "1y" });
const YEAR_PEOPLE = key("/api/people", { window: "1y" });
const RESPONSES = "/api/responses?";
const DAY = 86_400;

function publicEntry(deps: CardDeps, owner: string, repo: string, k: string): Promise<unknown> {
  return reportEntry(deps, anonymous, owner, repo, k, false).catch((e: unknown) => {
    if (e instanceof SiteError && e.status === 404) return null;
    throw e;
  });
}

/** A repository's badge from its Vitals, as the Report answers them; null while it has no Report anyone signed out may read. */
export async function badgeData(deps: CardDeps, kind: BadgeKind, owner: string, repo: string) {
  const vitals = (await publicEntry(deps, owner, repo, VITALS)) as
    | Vitals
    | { gathering: true }
    | null;
  return vitals && "status" in vitals ? badgeOf(kind, vitals, now()) : null;
}

const monthOf = (at: number) => {
  const d = new Date(at * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
};

/** A public repository's last year for its activity Card: the year's Activity answer cut into calendar months, so they add up to its commits; merged pull requests a month once they were read; issues answered once they were gathered; its busiest people and the year's Bus Factor. Null while it has no Report anyone signed out may read. */
export async function repoActivityData(
  deps: CardDeps,
  owner: string,
  repo: string,
): Promise<RepoActivityData | null> {
  const [activity, people] = (await Promise.all([
    publicEntry(deps, owner, repo, YEAR_ACTIVITY),
    publicEntry(deps, owner, repo, YEAR_PEOPLE),
  ])) as [Activity | null, People | null];
  const id = repoId(owner, repo);
  const row = id ? await rowOf(deps.db, id) : undefined;
  if (!activity || !Array.isArray(activity.days) || !row) return null;
  const months = new Map<number, RepoActivityData["months"][number]>();
  activity.days.forEach((day, i) => {
    const start = monthOf((activity.first_day + i) * DAY);
    const month = months.get(start) ?? { start, commits: 0, merged: null };
    month.commits += day.reduce((s, n) => s + n, 0);
    months.set(start, month);
  });
  if (row.pullsReadAt !== null) {
    const from = activity.first_day * DAY;
    const to = (activity.first_day + activity.days.length) * DAY - 1;
    const merged = rowsOf<{ m: number | string; n: number | string }>(
      await deps.db.execute(
        sql`select extract(epoch from date_trunc('month', to_timestamp(${pullRequests.mergedAt}) at time zone 'UTC'))::bigint as m, count(*)::int as n from ${pullRequests} where ${pullRequests.repoId} = ${row.id} and ${pullRequests.mergedAt} between ${from} and ${to} group by 1`,
      ),
    );
    for (const m of months.values()) m.merged = 0;
    for (const r of merged) {
      const m = months.get(Number(r.m));
      if (m) m.merged = Number(r.n);
    }
  }
  const gathered = await gatheredRow(deps, row.id);
  const responses = gathered
    ? ((await gatheredAnswer(deps, gathered, RESPONSES)) as Responses | undefined)
    : undefined;
  const busy = [...(people?.people ?? [])].sort((a, b) => b.commits - a.commits);
  const hidden = await hiddenAmong(
    deps,
    busy.flatMap((p) => (p.person.login ? [p.person.login] : [])),
  );
  const list = [...months.values()];
  const set = people?.bus_factor;
  return {
    repo: { owner: row.owner, name: row.name, stars: row.stars ?? 0 },
    months: list,
    commits: list.reduce((s, m) => s + m.commits, 0),
    merged: row.pullsReadAt === null ? null : list.reduce((s, m) => s + (m.merged ?? 0), 0),
    issues:
      responses?.issues && responses.issues.asked > 0
        ? { answered: responses.issues.answered, asked: responses.issues.asked }
        : null,
    people: busy
      .filter((p) => !p.person.login || !hidden.has(p.person.login.toLowerCase()))
      .slice(0, ACTIVITY_FACES)
      .map((p) => ({ login: p.person.login, name: p.person.name, commits: p.commits })),
    busFactor: set && set.commits > 0 ? set.people.length : null,
  };
}

function factsOf(text: string | null): Facts | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as Facts;
  } catch {
    return null;
  }
}

function keyOf(
  kind: CardKind,
  subject: Subject,
  theme: CardTheme,
  format: Format,
  style: CardStyle = DEFAULT_STYLE,
): string {
  const look = styleKey(style);
  return look
    ? baseKey(kind, subject, theme, format).replace(/\.(svg|png)$/, `-s-${look}.$1`)
    : baseKey(kind, subject, theme, format);
}

function baseKey(kind: CardKind, subject: Subject, theme: CardTheme, format: Format): string {
  if (subject.versus)
    return `cards/vs/${subject.login?.toLowerCase()}/${subject.versus.toLowerCase()}/${kind}-${theme}-d${CARD_DESIGN}.${format}`;
  const repo = `gh/${subject.owner?.toLowerCase()}/${subject.repo?.toLowerCase()}`;
  const who = subject.login
    ? subject.owner
      ? `${repo}/u/${subject.login.toLowerCase()}`
      : `u/${subject.login.toLowerCase()}`
    : repo;
  return `cards/${who}/${kind}${subject.achievement ? `-${subject.achievement}` : ""}-${theme}-d${CARD_DESIGN}.${format}`;
}

async function draw(
  deps: CardDeps,
  kind: CardKind,
  subject: Subject,
  theme: CardTheme,
  style: CardStyle,
): Promise<Drawn | null> {
  if (isBadge(kind)) {
    const started = performance.now();
    const badge = await badgeData(deps, kind, subject.owner ?? "", subject.repo ?? "");
    return badge
      ? { svg: badgeSvg(badge, theme), png: new Uint8Array(), ms: performance.now() - started }
      : null;
  }
  let data:
    | ProfileCardData
    | StandingCardData
    | HallOfFameData
    | VersusCardData
    | ArchetypeCardData
    | AchievementCardData
    | RepoActivityData
    | null;
  let logins: (string | null)[];
  if (kind === "archetype" || kind === "achievement") {
    const login = subject.login ?? "";
    const card = await profileCardData(deps, login);
    if (!card) return null;
    const traits = await traitsOf(deps, anonymous, login);
    const identity = card.identity;
    if (kind === "archetype")
      data = {
        identity,
        archetype: traits.archetypes[0] ?? null,
        also: traits.archetypes.slice(1).map((a) => a.title),
      };
    else {
      const achievement = traits.achievements.find((a) => a.id === subject.achievement && a.earned);
      if (!achievement) throw new SiteError(404, "No such Achievement reached.");
      data = { identity, achievement };
    }
    logins = [identity.login];
  } else if (kind === "versus") {
    const v = await versusOf(deps, subject.login ?? "", subject.versus ?? "").catch(
      (e: unknown) => {
        if (e instanceof NotRead) return null;
        throw e;
      },
    );
    if (!v) return null;
    data = { a: { identity: v.a.identity }, b: { identity: v.b.identity }, rows: v.rows };
    logins = [v.a.identity.login, v.b.identity.login];
  } else if (
    kind === "hall-of-fame" ||
    kind === "repo-compact" ||
    kind === "repo-stats" ||
    kind === "repo-faces"
  ) {
    const d = await hallOfFameData(deps, subject.owner ?? "", subject.repo ?? "");
    data = d;
    logins = [
      d.repo.owner,
      ...(kind === "repo-stats"
        ? []
        : d.people.slice(0, kind === "repo-faces" ? FACES_SHOWN : HALL_SHOWN).map((p) => p.login)),
    ];
  } else if (kind === "repo-activity") {
    const d = await repoActivityData(deps, subject.owner ?? "", subject.repo ?? "");
    if (!d) return null;
    data = d;
    logins = [d.repo.owner, ...d.people.map((p) => p.login)];
  } else if (kind === "standing") {
    data = await standingCardData(
      deps,
      subject.login ?? "",
      subject.owner ?? "",
      subject.repo ?? "",
    );
    logins = [data.identity.login];
  } else {
    data = await profileCardData(deps, subject.login ?? "");
    logins = data ? [data.identity.login] : [];
  }
  if (!data) return null;
  const spec = CARDS[kind] as CardSpec<typeof data>;
  const faces = await images(deps, logins);
  const started = performance.now();
  const out = await renderCard(spec, data, theme, { images: faces, site: deps.site, style });
  const png = new Resvg(out.still, { fitTo: { mode: "zoom", value: 2 } }).render().asPng();
  return { svg: out.animated, png, ms: performance.now() - started };
}

const refreshing = new Set<string>();

type Drawn = { svg: string; png: Uint8Array; ms: number };

const unoffered = new Sized<Drawn & { at: number }>(
  UNOFFERED_BYTES,
  (d) => d.svg.length * 2 + d.png.byteLength,
);

async function isPrivateRepo(deps: CardDeps, owner: string, repo: string): Promise<boolean> {
  const id = repoId(owner, repo);
  if (!id) return false;
  const [row] = await deps.db
    .select({ isPrivate: repositories.isPrivate })
    .from(repositories)
    .where(eq(repositories.id, id));
  return row?.isPrivate === true;
}

async function forget(
  deps: CardDeps,
  kind: CardKind,
  subject: Subject,
  theme: CardTheme,
  style: CardStyle,
): Promise<void> {
  const svg = keyOf(kind, subject, theme, "svg", style);
  await deps.storage.delete([svg, keyOf(kind, subject, theme, "png", style), `${svg}.at`]);
}

async function store(
  deps: CardDeps,
  kind: CardKind,
  subject: Subject,
  theme: CardTheme,
  style: CardStyle,
) {
  const at = String(now());
  const drawn = await draw(deps, kind, subject, theme, style);
  if (!drawn || !isOffered(style)) return drawn;
  await Promise.all([
    deps.storage.put(keyOf(kind, subject, theme, "svg", style), drawn.svg, {
      type: "image/svg+xml",
    }),
    ...(drawn.png.byteLength > 0
      ? [
          deps.storage.put(keyOf(kind, subject, theme, "png", style), drawn.png, {
            type: "image/png",
          }),
        ]
      : []),
    deps.storage.put(`${keyOf(kind, subject, theme, "svg", style)}.at`, at, { type: "text/plain" }),
  ]);
  return drawn;
}

async function closedSince(deps: CardDeps, subject: Subject, drawnAt: number): Promise<boolean> {
  const logins = [subject.login, subject.versus].flatMap((l) => (l ? [l.toLowerCase()] : []));
  if (logins.length === 0) return false;
  const [any] = await deps.db
    .select({ key: closings.key })
    .from(closings)
    .where(gt(closings.at, drawnAt))
    .limit(1);
  if (!any) return false;
  const read = await deps.db
    .select({ data: profiles.data, fetchedAt: profiles.fetchedAt })
    .from(profiles)
    .where(and(inArray(profiles.login, logins), eq(profiles.scope, "public")));
  if (read.some((r) => (r.fetchedAt ?? 0) > drawnAt)) return true;
  const names = read.flatMap((r) => (r.data ? repositoriesIn(JSON.parse(r.data)) : []));
  if (names.length === 0) return false;
  const [closed] = await deps.db
    .select({ key: closings.key })
    .from(closings)
    .where(
      and(
        gt(closings.at, drawnAt),
        inArray(
          closings.key,
          names.map((n) => `name:${n}`),
        ),
      ),
    )
    .limit(1);
  return !!closed;
}

/** A Card as an image in a style: the stored copy while it is under six hours old and no repository its person worked in closed since, a stale one while a new one is drawn in the background, and a plain "reading" card while nothing is stored yet; colours outside the offered swatches are never stored, only kept in memory for as long. */
export async function cardImage(
  deps: CardDeps,
  kind: CardKind,
  subject: Subject,
  theme: CardTheme,
  format: Format,
  style: CardStyle = DEFAULT_STYLE,
): Promise<Served> {
  for (const who of [subject.login, subject.versus])
    if (who && (await isHidden(deps, who)))
      throw new SiteError(404, "This person has chosen to stay out, so they have no Cards.");
  if (isBadge(kind) && format !== "svg") throw new SiteError(404, "Badges are SVG only.");
  const type = format === "svg" ? "image/svg+xml" : "image/png";
  const key = keyOf(kind, subject, theme, format, style);
  if (subject.owner && subject.repo && (await isPrivateRepo(deps, subject.owner, subject.repo)))
    throw new SiteError(404, "This repository has no Cards.");
  const [kept, at] = isOffered(style)
    ? await Promise.all([
        deps.storage.get(key),
        deps.storage.get(`${keyOf(kind, subject, theme, "svg", style)}.at`),
      ])
    : [null, null];
  const memo = isOffered(style) ? null : keyOf(kind, subject, theme, "svg", style);
  const held = memo ? unoffered.get(memo) : undefined;
  const drawnAt = held ? held.at : Number(new TextDecoder().decode(at?.body ?? new Uint8Array()));
  const open = (!held && !kept) || !(await closedSince(deps, subject, drawnAt || 0));
  if (held && open && now() - held.at <= CARD_FOR)
    return {
      body: format === "svg" ? new TextEncoder().encode(held.svg) : held.png,
      type,
      maxAge: CARD_FOR,
      ms: null,
    };
  if (kept && open) {
    const age = now() - (drawnAt || 0);
    if (age > CARD_FOR && !refreshing.has(key)) {
      refreshing.add(key);
      void store(deps, kind, subject, theme, style)
        .catch((e: unknown) =>
          e instanceof SiteError && e.status === 404
            ? forget(deps, kind, subject, theme, style)
            : null,
        )
        .finally(() => refreshing.delete(key));
    }
    return { body: kept.body, type, maxAge: CARD_FOR, ms: null };
  }
  const drawn = await store(deps, kind, subject, theme, style);
  if (!drawn && isBadge(kind))
    return {
      body: new TextEncoder().encode(badgeSvg(notBuilt(kind), theme)),
      type,
      maxAge: PENDING_FOR,
      ms: null,
    };
  if (!drawn) {
    const svg = await renderPending(
      subject.login ?? "",
      theme,
      deps.site,
      kind === "preview" ? { width: 1200, height: 630 } : { width: 600, height: 236 },
    );
    const body =
      format === "svg"
        ? new TextEncoder().encode(svg)
        : new Resvg(svg, { fitTo: { mode: "zoom", value: 2 } }).render().asPng();
    return { body, type, maxAge: PENDING_FOR, ms: null };
  }
  if (memo) unoffered.set(memo, { ...drawn, at: now() });
  return {
    body: format === "svg" ? new TextEncoder().encode(drawn.svg) : drawn.png,
    type,
    maxAge: CARD_FOR,
    ms: drawn.ms,
  };
}
