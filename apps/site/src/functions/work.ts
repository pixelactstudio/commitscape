import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { chosenWork } from "@commitscape/data";
import { auth } from "#/server/auth";
import { db } from "#/server/context";
import { SiteError } from "#/server/http";
import { loginFor, profileDeps, profileViewer } from "#/server/viewer";
import { workMoreOf } from "#/server/work-more";
import { sharedWork, shareWork, unshareWork, WorkGateError, workOf } from "#/server/work";

const ask = z.object({
  login: z.string().min(1).max(39),
  from: z.string().length(10),
  to: z.string().length(10),
  filter: z.string().max(140).nullable().optional(),
});

/** A person's Proof of Work for a period, or the sign-in again it needs when it is too big for the Site's shared GitHub allowance. */
export const getWork = createServerFn({ method: "GET" })
  .validator(ask)
  .handler(async ({ data }) => {
    try {
      return await workOf(profileDeps(), profileViewer(getRequest()), data.login, data);
    } catch (e) {
      if (e instanceof WorkGateError) return e.gate;
      throw e;
    }
  });

/** What the repositories the Site has read add to a Proof of Work: the release that first held each item, who reviewed it, and the reviews the person gave; null when the Proof of Work itself could not be read. */
export const getWorkMore = createServerFn({ method: "GET" })
  .validator(ask)
  .handler(async ({ data }) => {
    const viewer = profileViewer(getRequest());
    try {
      return await workMoreOf(
        profileDeps(),
        viewer,
        await workOf(profileDeps(), viewer, data.login, data),
      );
    } catch (e) {
      if (e instanceof WorkGateError) return null;
      throw e;
    }
  });

async function me() {
  const s = await auth.api.getSession({ headers: getRequest().headers });
  if (!s) throw new SiteError(401, "Sign in to share your Proof of Work.");
  return { userId: s.user.id, login: await loginFor(getRequest(), s.user.id) };
}

/** Keeps the signed-in person's Proof of Work as a link, holding only what they chose to have on it. */
export const shareMyWork = createServerFn({ method: "POST" })
  .validator(
    ask.extend({
      privateRepos: z.array(z.string().max(140)).max(200),
      counts: z.boolean().optional(),
      off: z.array(z.string().max(140)).max(200).optional(),
      prsOnly: z.boolean().optional(),
      reviews: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const who = await me();
    if (who.login?.toLowerCase() !== data.login.toLowerCase())
      throw new SiteError(403, "Only the person themselves can share their Proof of Work.");
    const work = await workOf(profileDeps(), profileViewer(getRequest()), data.login, data);
    const chosen = chosenWork(work, { off: data.off, prsOnly: data.prsOnly });
    return {
      id: await shareWork(
        db(),
        who.userId,
        data.reviews === false ? { ...chosen, noReviews: true } : chosen,
        data.privateRepos,
        data.counts ?? false,
      ),
    };
  });

/** A shared Proof of Work. */
export const getSharedWork = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string().min(1).max(40) }))
  .handler(({ data }) => sharedWork(db(), data.id));

/** What the repositories read here add to a shared Proof of Work, as the reader may see it. */
export const getSharedWorkMore = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string().min(1).max(40) }))
  .handler(async ({ data }) => {
    const work = await sharedWork(db(), data.id);
    return workMoreOf(profileDeps(), profileViewer(getRequest()), {
      ...work,
      items: work.items.filter((i) => i.repo !== ""),
    });
  });

/** Deletes a shared Proof of Work. */
export const deleteSharedWork = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().min(1).max(40) }))
  .handler(async ({ data }) => {
    await unshareWork(db(), (await me()).userId, data.id);
    return { deleted: true };
  });
