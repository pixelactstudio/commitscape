import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { auth } from "#/server/auth";
import { db } from "#/server/context";
import { env } from "#/server/env";
import { sameOrigin, SiteError } from "#/server/http";
import { choicesOf, saveChoices } from "#/server/people";
import { forgetPrivateChoices } from "#/server/private-work";
import { loginFor } from "#/server/viewer";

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
