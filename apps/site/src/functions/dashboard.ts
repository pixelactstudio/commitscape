import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { auth, githubTokenOf } from "#/server/auth";
import { db } from "#/server/context";
import { dashboardOf } from "#/server/dashboard";
import { engineOf } from "#/server/engine";
import { needsOf } from "#/server/needs";
import { reportEntry } from "#/server/repos";
import { env } from "#/server/env";
import { reasonOf, SiteError } from "#/server/http";
import { loginOf } from "#/server/logins";
import { mine } from "#/server/me";
import { choosePrivate, privateReposOf } from "#/server/private-work";
import { deps, profileDeps, viewerOf } from "#/server/viewer";

async function signedIn() {
  const request = getRequest();
  const s = await auth.api.getSession({ headers: request.headers });
  if (!s) throw new SiteError(401, "Sign in to see your dashboard.");
  const token = await githubTokenOf(s.user.id, request.headers);
  const login = await loginOf(profileDeps(), s.user.id, async () => token);
  return {
    userId: s.user.id,
    login,
    token,
    user: { login, name: s.user.name, image: s.user.image ?? null },
  };
}

/** The signed-in person's dashboard; `reason` says why their repositories could not be listed: GitHub no longer takes their sign-in (`token_lost`) or GitHub failed (`github`). */
export const getDashboard = createServerFn({ method: "GET" }).handler(async () => {
  const who = await signedIn();
  const empty = {
    user: { login: who.login, name: who.user.name, avatar: who.user.image },
    installations: [],
    install: null,
  };
  const found: { reason: "token_lost" | "github" | null } = {
    reason: who.token ? null : "token_lost",
  };
  const listed = who.token
    ? await mine(profileDeps(), who.userId, who.user, who.token, env.GITHUB_APP_SLUG).catch(
        (e: unknown) => {
          found.reason =
            e instanceof SiteError && reasonOf(e) === "token_lost" ? "token_lost" : "github";
          return empty;
        },
      )
    : empty;
  return {
    reason: found.reason,
    login: who.login,
    install: env.GITHUB_APP_SLUG
      ? `https://github.com/apps/${env.GITHUB_APP_SLUG}/installations/new`
      : null,
    ...(await dashboardOf(profileDeps(), listed, who.token)),
  };
});

/** Chooses what one of the signed-in person's private repositories shows on their public Profile. */
export const setPrivateWork = createServerFn({ method: "POST" })
  .validator(
    z.object({ repo: z.string().min(3).max(140), show: z.enum(["hidden", "counts", "named"]) }),
  )
  .handler(async ({ data }) => {
    const who = await signedIn();
    if (!who.login) throw new SiteError(400, "GitHub has not told us your username yet.");
    const own = await privateReposOf(db(), who.login);
    if (!own.some((r) => r.repo.toLowerCase() === data.repo.toLowerCase()))
      throw new SiteError(404, "That is not one of your private repositories.");
    await choosePrivate(db(), who.login, data.repo, data.show);
    return privateReposOf(db(), who.login);
  });

/** What waits on the signed-in person across their repositories, most pressing first: review requests and reviews on their pull requests from GitHub, vulnerable dependencies where they are a Maintainer, and Hotspots they work in whose main owner is Gone. */
export const getNeeds = createServerFn({ method: "GET" }).handler(async () => {
  const who = await signedIn();
  if (!who.login) return { items: [], github: "not_asked" as const, repos: [], failed: [] };
  const login = who.login;
  const request = getRequest();
  const viewer = viewerOf(request);
  const d = deps();
  const listed = who.token
    ? await mine(profileDeps(), who.userId, who.user, who.token, env.GITHUB_APP_SLUG).catch(
        () => null,
      )
    : null;
  const connected = listed
    ? (await dashboardOf(profileDeps(), listed, null)).repositories
        .filter((r) => r.builtAt !== null)
        .map((r) => `${r.owner}/${r.name}`)
    : [];
  const worked = (
    await engineOf(d, { ...viewer, login: async () => login }, login).catch(() => ({ repos: [] }))
  ).repos.map((r) => `${r.owner}/${r.name}`);
  const gh = who.token ? { api: d.github.api, token: who.token, fetcher: d.github.fetcher } : null;
  return needsOf(
    { gh, read: (owner, name, key) => reportEntry(d, viewer, owner, name, key, false) },
    login,
    [...connected, ...worked],
  );
});
