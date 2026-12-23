import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { cardPage } from "#/server/card-page";
import { readProfile } from "#/server/profiles";
import { deps, profileDeps, publicReader } from "#/server/viewer";

/** The Cards a person's Cards page offers; their public Profile is read with the viewer's own token when none is stored. */
export const getCardPage = createServerFn({ method: "GET" })
  .validator(
    z.object({
      login: z.string().min(1).max(39),
      repo: z.string().max(140).optional(),
      org: z.string().max(39).optional(),
      vs: z.string().max(39).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const reader = publicReader(getRequest());
    const page = await cardPage(deps(), data.login, data);
    if (page.status === "reading")
      void readProfile(profileDeps(), reader, data.login, true).catch(() => null);
    return page;
  });
