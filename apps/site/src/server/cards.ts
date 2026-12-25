import "@tanstack/react-start/server-only";
import { Resvg } from "@resvg/resvg-js";
import { and, eq, gt, gte, inArray, like, or } from "drizzle-orm";
import {
  key,
  repositoriesIn,
  type CardData,
  type CardImages,
  type Vitals,
} from "@commitscape/data";
import { now, repoId, schema } from "@commitscape/server";
import {
  badgeOf,
  badgeSvg,
  CARD_DESIGN,
  CARDS,
  DEFAULT_OPTIONS,
  isBadge,
  notBuilt,
  optionsKey,
  shapeOf,
  type BadgeKind,
  type CardOptions,
  type CardTheme,
  type DrawnKind,
} from "@commitscape/ui";
import { renderCard, renderWords, type DrawContext } from "@commitscape/ui/cards/render";
import * as read from "./card-data";
import { SiteError } from "./http";
import { isHidden } from "./people";
import { reportEntry, type Deps } from "./repos";

const { closings, people, personDays, profiles, repositories } = schema;

export const CARD_FOR = 6 * 3600;
const PENDING_FOR = 60;

export type CardDeps = Deps & { site: string; avatar?: (login: string) => Promise<string | null> };
export type Subject = {
  login?: string;
  owner?: string;
  repo?: string;
  versus?: string;
  milestone?: string | null;
  tag?: string | null;
};
export type Format = "svg" | "png";
export type Served = { body: Uint8Array; type: string; maxAge: number; ms: number | null };

const faces = new Map<string, Promise<string | null>>();

/** A GitHub avatar as a data URL, kept in memory; avatars come from GitHub's image host, never its API. */
export function avatarOf(login: string): Promise<string | null> {
  const key = login.toLowerCase();
  let found = faces.get(key);
  if (!found) {
    found = fetch(`https://github.com/${encodeURIComponent(login)}.png?size=112`)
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

type Sources = {
  [K in DrawnKind]: (deps: CardDeps, s: Subject) => Promise<CardData[K] | null>;
};

const person = (deps: CardDeps, s: Subject) =>
  read.personCardData(deps, s.login ?? "", s.milestone ?? null);

const of =
  <T>(data: (deps: CardDeps, owner: string, repo: string) => Promise<T>) =>
  (deps: CardDeps, s: Subject) =>
    data(deps, s.owner ?? "", s.repo ?? "");

const SOURCES: Sources = {
  years: person,
  year: person,
  days: person,
  numbers: person,
  where: person,
  languages: person,
  still: person,
  works: person,
  milestone: person,
  strip: person,
  preview: person,
  place: (deps, s) => read.placeCardData(deps, s.login ?? "", s.owner ?? "", s.repo ?? ""),
  versus: (deps, s) => read.versusCardData(deps, s.login ?? "", s.versus ?? ""),
  repository: of(read.repositoryCardData),
  people: of(read.peopleCardData),
  land: of(read.landCardData),
  age: of(read.ageCardData),
  release: (deps, s) => read.releaseCardData(deps, s.owner ?? "", s.repo ?? "", s.tag ?? null),
  "repo-numbers": of(read.repoNumbersCardData),
  "repo-strip": of(read.repoStripCardData),
  organisation: (deps, s) => read.organisationCardData(deps, s.owner ?? ""),
};

function photosOf(data: CardData[DrawnKind], photo: boolean): (string | null)[] {
  if ("faces" in data) return data.faces;
  if (!photo) return [];
  if ("person" in data) return [data.person.login];
  if ("a" in data) return [data.a.login, data.b.login];
  if ("people" in data && Array.isArray(data.people)) return data.people.map((p) => p.login);
  return [];
}

function waiting(kind: DrawnKind, s: Subject): [title: string, line: string] {
  if (s.versus)
    return [
      `@${s.login} and @${s.versus}`,
      "commitscape has not read both of them yet. The Card fills in once somebody signed in has opened their Profiles.",
    ];
  if (s.repo)
    return [
      `${s.owner}/${s.repo}`,
      kind === "release"
        ? "No release to draw yet."
        : "Still being counted. The Card fills in by itself.",
    ];
  return [
    `@${s.login}`,
    "commitscape has not read this person yet. The Card fills in once somebody signed in opens their Profile.",
  ];
}

const VITALS = key("/api/vitals", {});

/** A repository's badge from its Vitals, as the Report answers them; null while it has no Report anyone signed out may read. */
export async function badgeData(deps: CardDeps, kind: BadgeKind, owner: string, repo: string) {
  const vitals = (await reportEntry(deps, read.anonymous, owner, repo, VITALS, false).catch(
    (e: unknown) => {
      if (e instanceof SiteError && e.status === 404) return null;
      throw e;
    },
  )) as Vitals | { gathering: true } | null;
  return vitals && "status" in vitals ? badgeOf(kind, vitals, now()) : null;
}

type Kind = DrawnKind | BadgeKind;

function keyOf(
  kind: Kind,
  s: Subject,
  theme: CardTheme,
  format: Format,
  options: CardOptions,
): string {
  const repo = `gh/${s.owner?.toLowerCase()}/${s.repo?.toLowerCase()}`;
  const who = s.versus
    ? `vs/${s.login?.toLowerCase()}/${s.versus.toLowerCase()}`
    : s.repo
      ? s.login
        ? `${repo}/u/${s.login.toLowerCase()}`
        : repo
      : s.owner
        ? `org/${s.owner.toLowerCase()}`
        : `u/${s.login?.toLowerCase()}`;
  const tag = s.tag ? encodeURIComponent(s.tag) : null;
  const name = [kind, s.milestone, tag, theme, optionsKey(options), `d${CARD_DESIGN}`]
    .filter(Boolean)
    .join("-");
  return `cards/${who}/${name}.${format}`;
}

type Drawn = { svg: string; png: Uint8Array; ms: number };

const pngOf = (svg: string) =>
  new Resvg(svg, { fitTo: { mode: "zoom", value: 2 }, font: { loadSystemFonts: false } })
    .render()
    .asPng();

/** Draws one of a repository's Cards, the one a link to it shows when none is named, from what is published now, and keeps it in place of any kept copy. */
export async function drawAhead(
  deps: CardDeps,
  owner: string,
  repo: string,
  kind: DrawnKind = "repository",
): Promise<void> {
  await store(deps, kind, { owner, repo }, "light", DEFAULT_OPTIONS);
}

/** Loads the fonts and the code that draw a Card and its PNG, so the first Card asked for does not pay for it. */
export async function warmDrawing(): Promise<void> {
  const { still } = await renderWords("commitscape", "ready", "repository", {
    theme: "light",
    options: DEFAULT_OPTIONS,
    images: {},
    site: "",
  });
  pngOf(still);
}

async function draw(
  deps: CardDeps,
  kind: Kind,
  s: Subject,
  theme: CardTheme,
  options: CardOptions,
): Promise<Drawn | null> {
  if (isBadge(kind)) {
    const started = performance.now();
    const badge = await badgeData(deps, kind, s.owner ?? "", s.repo ?? "");
    return badge
      ? { svg: badgeSvg(badge, theme), png: new Uint8Array(), ms: performance.now() - started }
      : null;
  }
  const data = await SOURCES[kind](deps, s);
  if (!data) return null;
  const ctx: DrawContext = {
    theme,
    options,
    site: deps.site,
    images: await images(deps, photosOf(data, options.photo)),
  };
  const started = performance.now();
  const out = await renderCard(kind, data as never, ctx);
  return { svg: out.svg, png: pngOf(out.still), ms: performance.now() - started };
}

const refreshing = new Set<string>();

async function isPrivateRepo(deps: CardDeps, owner: string, repo: string): Promise<boolean> {
  const id = repoId(owner, repo);
  if (!id) return false;
  const [row] = await deps.db
    .select({ isPrivate: repositories.isPrivate })
    .from(repositories)
    .where(eq(repositories.id, id));
  return row?.isPrivate === true;
}

async function store(
  deps: CardDeps,
  kind: Kind,
  s: Subject,
  theme: CardTheme,
  options: CardOptions,
) {
  const at = String(now());
  const drawn = await draw(deps, kind, s, theme, options);
  if (!drawn) return drawn;
  const svg = keyOf(kind, s, theme, "svg", options);
  await Promise.all([
    deps.storage.put(svg, drawn.svg, { type: "image/svg+xml" }),
    ...(drawn.png.byteLength > 0
      ? [
          deps.storage.put(keyOf(kind, s, theme, "png", options), drawn.png, {
            type: "image/png",
          }),
        ]
      : []),
    deps.storage.put(`${svg}.at`, at, { type: "text/plain" }),
  ]);
  return drawn;
}

async function optedOutSince(deps: CardDeps, drawnAt: number): Promise<boolean> {
  const [any] = await deps.db
    .select({ login: people.login })
    .from(people)
    .where(
      and(gte(people.updatedAt, drawnAt), or(eq(people.hidden, true), eq(people.listed, false))),
    )
    .limit(1);
  return !!any;
}

async function closedSince(deps: CardDeps, s: Subject, drawnAt: number): Promise<boolean> {
  if (s.repo && !s.login && (await optedOutSince(deps, drawnAt))) return true;
  const later = gt(closings.at, drawnAt);
  const [any] = await deps.db.select({ key: closings.key }).from(closings).where(later).limit(1);
  if (!any) return false;
  const logins = [s.login, s.versus].flatMap((l) => (l ? [l.toLowerCase()] : []));
  const [read, days] = await Promise.all([
    deps.db
      .select({ data: profiles.data, at: profiles.fetchedAt })
      .from(profiles)
      .where(and(inArray(profiles.login, logins), eq(profiles.scope, "public"))),
    deps.db
      .select({ data: personDays.data, at: personDays.fetchedAt })
      .from(personDays)
      .where(and(inArray(personDays.login, logins), eq(personDays.scope, "public"))),
  ]);
  if ([...read, ...days].some((r) => (r.at ?? 0) > drawnAt)) return true;
  const names = [
    ...read.flatMap((r) => (r.data ? repositoriesIn(JSON.parse(r.data)) : [])),
    ...days.flatMap((r) => repositoriesIn(r.data)),
  ];
  const [closed] = await deps.db
    .select({ key: closings.key })
    .from(closings)
    .where(
      and(
        later,
        or(
          inArray(
            closings.key,
            names.map((n) => `name:${n}`),
          ),
          s.owner && !s.repo ? like(closings.key, `name:${s.owner.toLowerCase()}/%`) : undefined,
        ),
      ),
    )
    .limit(1);
  return !!closed;
}

/** A Card as an image: the stored copy while it is under six hours old, no repository it may name closed since and, for a repository's, nobody chose to stay out of lists since, a stale one while a new one is drawn in the background, and a Card that says it is still being read while there is nothing to draw. */
export async function cardImage(
  deps: CardDeps,
  kind: Kind,
  subject: Subject,
  theme: CardTheme,
  format: Format,
  asked: CardOptions = DEFAULT_OPTIONS,
): Promise<Served> {
  for (const who of [subject.login, subject.versus])
    if (who && (await isHidden(deps, who))) throw new SiteError(404, read.HIDDEN);
  if (isBadge(kind) && format !== "svg") throw new SiteError(404, "Badges are SVG only.");
  if (subject.owner && subject.repo && (await isPrivateRepo(deps, subject.owner, subject.repo)))
    throw new SiteError(404, read.NO_CARDS);
  const options = isBadge(kind)
    ? DEFAULT_OPTIONS
    : {
        ...asked,
        shape: shapeOf(kind) === "card" ? asked.shape : "card",
        narrow: asked.narrow && asked.shape === "card" && CARDS[kind].narrow,
      };
  const type = format === "svg" ? "image/svg+xml" : "image/png";
  const at = `${keyOf(kind, subject, theme, "svg", options)}.at`;
  const stored = keyOf(kind, subject, theme, format, options);
  const [kept, written] = await Promise.all([deps.storage.get(stored), deps.storage.get(at)]);
  const drawnAt = Number(new TextDecoder().decode(written?.body ?? new Uint8Array())) || 0;
  if (kept && !(await closedSince(deps, subject, drawnAt))) {
    const age = now() - drawnAt;
    if (age > CARD_FOR && !refreshing.has(stored)) {
      refreshing.add(stored);
      void store(deps, kind, subject, theme, options)
        .catch((e: unknown) =>
          e instanceof SiteError && e.status === 404
            ? deps.storage.delete([
                keyOf(kind, subject, theme, "svg", options),
                keyOf(kind, subject, theme, "png", options),
                at,
              ])
            : null,
        )
        .finally(() => refreshing.delete(stored));
    }
    return { body: kept.body, type, maxAge: CARD_FOR, ms: null };
  }
  const drawn = await store(deps, kind, subject, theme, options);
  if (drawn)
    return {
      body: format === "svg" ? new TextEncoder().encode(drawn.svg) : drawn.png,
      type,
      maxAge: CARD_FOR,
      ms: drawn.ms,
    };
  if (isBadge(kind))
    return {
      body: new TextEncoder().encode(badgeSvg(notBuilt(kind), theme)),
      type,
      maxAge: PENDING_FOR,
      ms: null,
    };
  const [title, line] = waiting(kind, subject);
  const { svg } = await renderWords(title, line, kind, {
    theme,
    options,
    images: {},
    site: deps.site,
  });
  return {
    body: format === "svg" ? new TextEncoder().encode(svg) : pngOf(svg),
    type,
    maxAge: PENDING_FOR,
    ms: null,
  };
}
