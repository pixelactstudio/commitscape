import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { gone, readCopy } from "#/server/copies";
import { deps, patience, profileDeps, profileViewer } from "#/server/viewer";
import { WorkGateError, workOf, workSoFar } from "#/server/work";
import { workMoreOf } from "#/server/work-more";

const ask = z.object({
  login: z.string().min(1).max(39),
  from: z.string().length(10),
  to: z.string().length(10),
  filter: z.string().max(140).nullable().optional(),
});

/** A person's Proof of Work for a period, what is read so far of one still being read, or the sign-in again it needs when it is too big for the Site's shared GitHub allowance. */
export const getWork = createServerFn({ method: "GET" })
  .validator(ask.extend({ again: z.boolean().optional() }))
  .handler(async ({ data }) => {
    try {
      return await workSoFar(profileDeps(), profileViewer(getRequest()), data.login, data, {
        again: data.again,
        soon: patience(getRequest()),
      });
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

/** A shared Proof of Work, and what the repositories read here added to it when it was made. */
export const getSharedWork = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string().min(1).max(40) }))
  .handler(async ({ data }) => {
    const copy = await readCopy(deps(), data.id);
    if (copy.kind !== "work") throw gone();
    return { work: copy.work, more: copy.more };
  });
