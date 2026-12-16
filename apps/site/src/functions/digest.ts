import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { feedQueryOf } from "#/server/api-tokens";
import { dropHook, hookOf, saveHook } from "#/server/digest-hooks";
import { env } from "#/server/env";
import { sameOrigin, SiteError } from "#/server/http";
import { readable } from "#/server/repos";
import { deps, viewerOf } from "#/server/viewer";

const repo = z.object({ owner: z.string().min(1).max(100), repo: z.string().min(1).max(100) });

async function mine(owner: string, name: string, writing: boolean) {
  const request = getRequest();
  if (writing && !sameOrigin(request, env.BETTER_AUTH_URL))
    throw new SiteError(403, "Not from this Site.");
  const viewer = viewerOf(request);
  const s = await viewer.session();
  if (!s) throw new SiteError(401, "Not signed in.");
  const row = await readable(deps(), viewer, owner, name, false);
  return { userId: s.userId, repoId: row.id };
}

/** The signed-in person's Slack or Discord webhook for a repository's weekly digest, without its address. */
export const getDigestHook = createServerFn({ method: "GET" })
  .validator(repo)
  .handler(async ({ data }) => {
    const { userId, repoId } = await mine(data.owner, data.repo, false);
    return { hook: await hookOf(deps(), userId, repoId) };
  });

/** Keeps the signed-in person's webhook for a repository's weekly digest. */
export const setDigestHook = createServerFn({ method: "POST" })
  .validator(repo.extend({ url: z.string().min(1).max(500) }))
  .handler(async ({ data }) => {
    const { userId, repoId } = await mine(data.owner, data.repo, true);
    return saveHook(deps(), userId, repoId, data.url);
  });

/** Removes the signed-in person's webhook for a repository's weekly digest. */
export const dropDigestHook = createServerFn({ method: "POST" })
  .validator(repo)
  .handler(async ({ data }) => {
    const { userId, repoId } = await mine(data.owner, data.repo, true);
    return dropHook(deps(), userId, repoId);
  });

/** The address of a repository's weekly digest feed for the signed-in person: its key opens only this repository's feed, and revoking their "RSS feeds" token stops it. */
export const makeFeedAddress = createServerFn({ method: "POST" })
  .validator(repo)
  .handler(async ({ data }) => {
    const { userId } = await mine(data.owner, data.repo, true);
    const query = await feedQueryOf(deps().db, userId, data.owner, data.repo);
    return `${env.BETTER_AUTH_URL.replace(/\/$/, "")}/api/feeds/${data.owner}/${data.repo}?${query}`;
  });
