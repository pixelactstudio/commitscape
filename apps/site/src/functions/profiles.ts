import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { sentDays, sentProfile, type Profile } from "@commitscape/data";
import { siteAnalytics } from "#/server/context";
import { mergedLastOf } from "#/server/merged-last";
import { lookupProfile, profileNow, type ProfileViewer } from "#/server/profiles";
import { personDaysOf } from "#/server/person-days";
import { engineOf } from "#/server/engine";
import { togetherOf } from "#/server/together";
import { survivalOf } from "#/server/survival";
import { traitsOf } from "#/server/traits";
import { youWindowNow } from "#/server/you-window";
import { deps, profileDeps, profileViewer } from "#/server/viewer";

const person = z.object({ login: z.string().min(1).max(39) });
const seen = person.extend({ public: z.boolean().optional() });

type Reader = ReturnType<typeof profileViewer>;

const readers = new WeakMap<Request, Reader>();

function readerOf(request: Request): Reader {
  const reader = readers.get(request) ?? profileViewer(request);
  readers.set(request, reader);
  return reader;
}

const nobody = async () => null;

const viewerFor = (asOthers: boolean | undefined): Reader => {
  const reader = readerOf(getRequest());
  return asOthers ? { ...reader, login: nobody } : reader;
};

async function served(viewer: Reader, login: string, profile: Profile) {
  const request = getRequest();
  if (profile.scope === "self")
    void profileNow(profileDeps(), { ...viewer, login: nobody }, login, { wait: false }).catch(
      () => null,
    );
  const s = await viewer.session();
  siteAnalytics().capture(
    "profile served",
    { userId: s?.userId ?? null, headers: request.headers },
    { cold: profile.read.waiting === true, own: profile.scope === "self" },
    login.toLowerCase(),
  );
  return sentProfile(profile);
}

/** Reads what else a page about somebody new will ask for, so that it is there when it does. */
async function readAhead(viewer: ProfileViewer, login: string) {
  const own = (await viewer.login().catch(() => null))?.toLowerCase() === login.toLowerCase();
  await Promise.allSettled([
    own
      ? personDaysOf(profileDeps(), viewer, login, undefined, false)
      : mergedLastOf(profileDeps(), viewer, login),
  ]);
}

/** Who a GitHub login is, at once. */
export const getProfileLookup = createServerFn({ method: "GET" })
  .validator(person)
  .handler(({ data }) => lookupProfile(profileDeps(), viewerFor(false), data.login));

/** A person's Profile from GitHub's yearly totals, at once from the stored copy, a newer one read behind it; with none stored it says so and reads it. The person's own visit reads the copy others see too, so that it is there when they look at it; each one served is counted once in ten minutes per person, cold (nothing was stored) or warm (the stored copy). */
export const getProfile = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(async ({ data }) => {
    const viewer = viewerFor(data.public);
    const profile = await profileNow(profileDeps(), viewer, data.login, { wait: false });
    return served(viewer, data.login, profile);
  });

/** `getProfile` with their pull requests read too: as far as it is read, at once. */
export const getFullProfile = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(async ({ data }) => {
    const viewer = viewerFor(data.public);
    const profile = await profileNow(profileDeps(), viewer, data.login, {
      full: true,
      wait: false,
    });
    if (profile.read.waiting) void readAhead(viewer, data.login);
    return served(viewer, data.login, profile);
  });

/** What the engine knows of a person in the repositories the Site has built, and which of the repositories they committed to wait to be read. */
export const getEngine = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(async ({ data }) => {
    const viewer = viewerFor(data.public);
    const profile = await profileNow(profileDeps(), viewer, data.login, { wait: false }).catch(
      () => null,
    );
    return profile && !profile.read.waiting
      ? survivalOf(deps(), viewer, data.login, profile.repositories)
      : engineOf(deps(), viewer, data.login);
  });

/** A person's Archetypes and Achievements, from what is read of them. */
export const getTraits = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(({ data }) => traitsOf(profileDeps(), viewerFor(data.public), data.login, false));

/** A person's figures in a Window of 30 days, 90 days, 12 months or all time. */
export const getYouWindow = createServerFn({ method: "GET" })
  .validator(seen.extend({ span: z.enum(["30d", "90d", "1y", "all"]) }))
  .handler(async ({ data }) => {
    const viewer = viewerFor(data.public);
    const { db, github } = profileDeps();
    const profile = await profileNow({ db, github }, viewer, data.login, { wait: false });
    const token = await viewer.token().catch(() => null);
    return youWindowNow(
      db,
      profile,
      data.span,
      token ? { api: github.api, token, fetcher: github.fetcher } : null,
    );
  });

/** A year of a person's days in each repository they worked in, made and reviewed; as anyone else sees them when `public` is set. */
export const getPersonDays = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(async ({ data }) =>
    sentDays(
      await personDaysOf(profileDeps(), viewerFor(data.public), data.login, undefined, false),
    ),
  );

/** What two people made together in public over the last twelve months: commits in repositories they share, and reviews of each other. */
export const getTogether = createServerFn({ method: "GET" })
  .validator(z.object({ a: z.string().min(1).max(39), b: z.string().min(1).max(39) }))
  .handler(({ data }) => togetherOf(deps(), viewerFor(false), data.a, data.b));
