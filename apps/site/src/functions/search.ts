import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { db, siteGitHub } from "#/server/context";
import { env } from "#/server/env";
import { clientAddress } from "#/server/http";
import { allow } from "#/server/limits";
import { searchGitHub } from "#/server/search";
import { viewerOf } from "#/server/viewer";

const LIMIT = { action: "search", max: 90, seconds: 60 };

/** People and repositories on GitHub for the search box, asked with the signed-in person's own GitHub token. */
export const search = createServerFn({ method: "GET" })
  .validator(z.object({ q: z.string().max(80) }))
  .handler(async ({ data }) => {
    const request = getRequest();
    if (!(await allow(db(), LIMIT, clientAddress(request, env.CLIENT_IP_HEADER))))
      return { people: [], repositories: [] };
    const viewer = viewerOf(request);
    const s = await viewer.session();
    if (!s) return searchGitHub({ db: db(), github: siteGitHub() }, data.q);
    const token = await viewer.token().catch(() => null);
    if (!token) return { people: [], repositories: [] };
    return searchGitHub({ db: db(), github: siteGitHub() }, data.q, {
      token,
      scope: `user:${s.userId}`,
    });
  });
