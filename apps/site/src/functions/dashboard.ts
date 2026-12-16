import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { auth, githubTokenOf } from "#/server/auth";
import { db } from "#/server/context";
import { allowanceOf, dashboardOf } from "#/server/dashboard";
import { engineOf } from "#/server/engine";
import { needsOf } from "#/server/needs";
import { reportEntry } from "#/server/repos";
import { env } from "#/server/env";
import { sameOrigin, SiteError } from "#/server/http";
import { loginOf } from "#/server/logins";
import { mine } from "#/server/me";
import { pinsOf, setPin } from "#/server/pins";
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

/** The signed-in person's dashboard. */
export const getDashboard = createServerFn({ method: "GET" }).handler(async () => {
  const who = await signedIn();
  const empty = {
    user: { login: who.login, name: who.user.name, avatar: who.user.image },
    installations: [],
    install: null,
  };
  let lost = !who.token;
  let failed = false;
  const listed = who.token
    ? await mine(profileDeps(), who.userId, who.user, who.token, env.GITHUB_APP_SLUG).catch(
        (e: unknown) => {
          if (e instanceof SiteError && e.status === 401) lost = true;
          else failed = true;
          return empty;
        },
      )
    : empty;
  return {
    login: who.login,
    signIn: lost ? ("lost" as const) : ("ok" as const),
    github: failed ? ("failed" as const) : ("ok" as const),
    accounts: listed.installations.map((i) => ({
      account: i.account,
      manage: i.org
        ? `https://github.com/organizations/${i.account}/settings/installations/${i.id}`
        : `https://github.com/settings/installations/${i.id}`,
    })),
    pins: await pinsOf(db(), who.userId),
    install: env.GITHUB_APP_SLUG
      ? `https://github.com/apps/${env.GITHUB_APP_SLUG}/installations/new`
      : null,
    ...(await dashboardOf(profileDeps(), listed, who.token)),
  };
});

/** The signed-in person's GitHub allowance, read from GitHub each time; asking costs nothing. Null when GitHub no longer accepts their sign-in. */
export const getAllowance = createServerFn({ method: "GET" }).handler(async () => {
  const request = getRequest();
  const s = await auth.api.getSession({ headers: request.headers });
  if (!s) throw new SiteError(401, "Sign in to see your GitHub allowance.");
  const token = await githubTokenOf(s.user.id, request.headers);
  return token ? allowanceOf(profileDeps(), token) : null;
});

/** Pins one of the signed-in person's repositories to their panel, or unpins it; six at most. */
export const pinRepository = createServerFn({ method: "POST" })
  .validator(z.object({ repo: z.string().min(3).max(140), pinned: z.boolean() }))
  .handler(async ({ data }) => {
    if (!sameOrigin(getRequest(), env.BETTER_AUTH_URL))
      throw new SiteError(403, "Not from this Site.");
    const who = await signedIn();
    if (!data.pinned) return setPin(db(), who.userId, data.repo, false, []);
    if (!who.token) throw new SiteError(401, "Sign in again to pin repositories.");
    const listed = await mine(profileDeps(), who.userId, who.user, who.token, env.GITHUB_APP_SLUG);
    const theirs = listed.installations.flatMap((i) => i.repositories.map((r) => r.name));
    return setPin(db(), who.userId, data.repo, true, theirs);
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
