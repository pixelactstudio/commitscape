import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { sentDays } from "@commitscape/data";
import { engineOf } from "#/server/engine";
import { personDaysOf } from "#/server/person-days";
import { readAhead, served, viewerFor } from "#/server/profile-served";
import { lookupProfile, profileNow } from "#/server/profiles";
import { survivalOf } from "#/server/survival";
import { togetherOf } from "#/server/together";
import { traitsOf } from "#/server/traits";
import { deps, profileDeps } from "#/server/viewer";
import { youWindowNow } from "#/server/you-window";

const person = z.object({ login: z.string().min(1).max(39) });
const seen = person.extend({ public: z.boolean().optional() });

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
