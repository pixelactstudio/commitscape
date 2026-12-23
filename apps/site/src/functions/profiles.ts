import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import type { Profile } from "@commitscape/data";
import { siteAnalytics } from "#/server/context";
import { lookupProfile, readProfile } from "#/server/profiles";
import { engineOf } from "#/server/engine";
import { personDaysOf } from "#/server/person-days";
import { togetherOf } from "#/server/together";
import { commitsOnDay } from "#/server/day-commits";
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

/** A person's Profile from GitHub's yearly totals, quickly; each one served is counted once in ten minutes per person, cold (read from GitHub) or warm (the stored copy). */
export const getProfile = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(async ({ data }) => {
    const request = getRequest();
    const profile = await readProfile(profileDeps(), viewerFor(data.public), data.login);
    const s = await profileViewer(request).session();
    siteAnalytics().capture(
      "profile served",
      { userId: s?.userId ?? null, headers: request.headers },
      { cold: profile.read.requests > 0, own: profile.scope === "self" },
      data.login.toLowerCase(),
    );
    return withoutPrs(profile);
  });

/** A person's whole Profile, their pull requests read too. */
export const getFullProfile = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(async ({ data }) =>
    withoutPrs(await readProfile(profileDeps(), viewerFor(data.public), data.login, true)),
  );

/** What the engine knows of a person in the repositories the Site has built, and which of the repositories they committed to wait to be read. */
export const getEngine = createServerFn({ method: "GET" })
  .validator(person)
  .handler(async ({ data }) => {
    const viewer = profileViewer(getRequest());
    const profile = await readProfile(profileDeps(), viewer, data.login).catch(() => null);
    return profile
      ? survivalOf(deps(), viewer, data.login, profile.repositories)
      : engineOf(deps(), viewer, data.login);
  });

/** A person's Archetypes and Achievements. */
export const getTraits = createServerFn({ method: "GET" })
  .validator(seen)
  .handler(({ data }) => traitsOf(profileDeps(), viewerFor(data.public), data.login));

/** A person's commits on one day, in the public repositories the Site has read. */
export const getDayCommits = createServerFn({ method: "GET" })
  .validator(person.extend({ day: z.number().int().min(0).max(200_000) }))
  .handler(({ data }) => commitsOnDay(deps(), data.login, data.day));

/** A person's figures in a Window of 30 days, 90 days, 12 months or all time. */
export const getYouWindow = createServerFn({ method: "GET" })
  .validator(seen.extend({ span: z.enum(["30d", "90d", "1y", "all"]) }))
  .handler(async ({ data }) => {
    const viewer = viewerFor(data.public);
    const profile = await readProfile(profileDeps(), viewer, data.login);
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
