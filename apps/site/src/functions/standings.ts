import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { auth } from "#/server/auth";
import { db } from "#/server/context";
import { env } from "#/server/env";
import { sameOrigin, SiteError } from "#/server/http";
import { choicesOf, saveChoices } from "#/server/people";
import { forgetPrivateChoices } from "#/server/private-work";
import { standingsOf } from "#/server/standings";
import { deps, loginFor, profileViewer } from "#/server/viewer";

const where = z.object({
  owner: z.string().min(1).max(100),
  repo: z.string().min(1).max(100),
  focus: z.string().max(39).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
});

/** Everyone's Standings in a repository the Site has built, or with `limit` the first in each view, the viewer and the person in focus. */
export const getStandings = createServerFn({ method: "GET" })
  .validator(where)
  .handler(({ data }) =>
    standingsOf(deps(), profileViewer(getRequest()), data.owner, data.repo, data.focus, data.limit),
  );

async function signedIn() {
  const s = await auth.api.getSession({ headers: getRequest().headers });
  if (!s) throw new SiteError(401, "Not signed in.");
  const login = await loginFor(getRequest(), s.user.id);
  if (!login) throw new SiteError(401, "Not signed in with GitHub.");
  return { userId: s.user.id, login };
}

/** What the signed-in person chose others to see of them. */
export const getMyChoices = createServerFn({ method: "GET" }).handler(async () => {
  const me = await signedIn().catch(() => null);
  return me ? { login: me.login, ...(await choicesOf({ db: db() }, me.login)) } : null;
});

/** Saves what the signed-in person chose others to see of them; a choice for all their private work replaces those for single repositories. */
export const saveMyChoices = createServerFn({ method: "POST" })
  .validator(
    z.object({
      hidden: z.boolean().optional(),
      privateShow: z.enum(["hidden", "counts", "named"]).optional(),
      versus: z.boolean().optional(),
      listed: z.boolean().optional(),
      showLocation: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    if (!sameOrigin(getRequest(), env.BETTER_AUTH_URL))
      throw new SiteError(403, "Not from this Site.");
    const me = await signedIn();
    if (data.privateShow !== undefined) await forgetPrivateChoices(db(), me.login);
    return { login: me.login, ...(await saveChoices({ db: db() }, me.userId, me.login, data)) };
  });
