import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import type { Profile } from "@commitscape/data";
import { eachTime } from "@commitscape/server";
import { siteAnalytics } from "#/server/context";
import { lookupProfile, profileNow } from "#/server/profiles";
import { engineOf } from "#/server/engine";
import { personDaysOf } from "#/server/person-days";
import { togetherOf } from "#/server/together";
import { survivalOf } from "#/server/survival";
import { traitsOf } from "#/server/traits";
import { youWindowOf } from "#/server/you-window";
import { deps, profileDeps, profileViewer, publicReader } from "#/server/viewer";

const withoutPrs = (p: Profile): Profile => ({ ...p, prs: [] });

const person = z.object({ login: z.string().min(1).max(39) });
const seen = person.extend({ public: z.boolean().optional() });

const viewerFor = (asOthers: boolean | undefined) =>
  asOthers ? publicReader(getRequest()) : profileViewer(getRequest());

/** Who a GitHub login is, at once. */
export const getProfileLookup = createServerFn({ method: "GET" })
  .validator(person)
  .handler(({ data }) => lookupProfile(profileDeps(), profileViewer(getRequest()), data.login));

/** A person's Profile from GitHub's yearly totals, at once from the stored copy when there is one, a newer one read behind it; the person's own visit reads the copy others see too, so that it is there when they look at it; each one served is counted once in ten minutes per person, cold (read from GitHub) or warm (the stored copy). */
export const getProfile = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(async ({ data }) => {
    const request = getRequest();
    const profile = await profileNow(profileDeps(), viewerFor(data.public), data.login);
    if (profile.scope === "self")
      void profileNow(profileDeps(), publicReader(request), data.login).catch(() => null);
    const s = await profileViewer(request).session();
    eachTime(request, ({ headers }) =>
      siteAnalytics().capture(
        "profile served",
        { userId: s?.userId ?? null, headers },
        { cold: profile.read.requests > 0, own: profile.scope === "self" },
        data.login.toLowerCase(),
      ),
    );
    return withoutPrs(profile);
  });

/** A person's whole Profile, their pull requests read too. */
export const getFullProfile = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(async ({ data }) =>
    withoutPrs(await profileNow(profileDeps(), viewerFor(data.public), data.login, { full: true })),
  );

/** What the engine knows of a person in the repositories the Site has built, and which of the repositories they committed to wait to be read. */
export const getEngine = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(async ({ data }) => {
    const viewer = profileViewer(getRequest());
    const as = data.public ? { ...viewer, login: async () => null } : viewer;
    const profile = await profileNow(profileDeps(), as, data.login).catch(() => null);
    return profile
      ? survivalOf(deps(), as, data.login, profile.repositories)
      : engineOf(deps(), as, data.login);
  });

/** A person's Archetypes and Achievements. */
export const getTraits = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(({ data }) => traitsOf(profileDeps(), viewerFor(data.public), data.login));

/** A person's figures in a Window of 30 days, 90 days, 12 months or all time. */
export const getYouWindow = createServerFn({ method: "GET" })
  .validator(seen.extend({ span: z.enum(["30d", "90d", "1y", "all"]) }))
  .handler(async ({ data }) => {
    const viewer = viewerFor(data.public);
    const profile = await profileNow(profileDeps(), viewer, data.login);
    const token = await viewer.token().catch(() => null);
    const github = profileDeps().github;
    return youWindowOf(
      profile,
      data.span,
      token ? { api: github.api, token, fetcher: github.fetcher } : null,
    );
  });

/** A year of a person's days in each repository they worked in, made and reviewed; as anyone else sees them when `public` is set. */
export const getPersonDays = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(({ data }) => personDaysOf(profileDeps(), viewerFor(data.public), data.login));

/** What two people made together in public over the last twelve months: commits in repositories they share, and reviews of each other. */
export const getTogether = createServerFn({ method: "GET" })
  .validator(z.object({ a: z.string().min(1).max(39), b: z.string().min(1).max(39) }))
  .handler(({ data }) => togetherOf(deps(), profileViewer(getRequest()), data.a, data.b));
