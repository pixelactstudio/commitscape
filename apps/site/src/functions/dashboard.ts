import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { key } from "@commitscape/data";
import { auth, githubTokenOf } from "#/server/auth";
import { db } from "#/server/context";
import {
  allowanceOf,
  chooseRepositories,
  dashboardOf,
  pinRepository,
  repositoriesOf,
} from "#/server/dashboard";
import {
  followedOf,
  latelyIn,
  markNeed,
  myRepositories,
  personNeeds,
  visitOf,
  withCommits,
} from "#/server/home";
import { lookup, reportEntry } from "#/server/repos";
import { env } from "#/server/env";
import { reasonOf, sameOrigin, SiteError } from "#/server/http";
import { loginOf } from "#/server/logins";
import { feedQueryOf } from "#/server/api-tokens";
import { mine } from "#/server/me";
import { MONDAY_FEED, mondayOf } from "#/server/monday";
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

async function installedOf(who: Awaited<ReturnType<typeof signedIn>>) {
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
  return { listed, reason: found.reason };
}

/** The signed-in person's dashboard, read from Postgres and GitHub's cache only (the allowance is `getAllowance`); `reason` says why their repositories could not be listed: GitHub no longer takes their sign-in (`token_lost`) or GitHub failed (`github`). */
export const getDashboard = createServerFn({ method: "GET" }).handler(async () => {
  const who = await signedIn();
  const { listed, reason } = await installedOf(who);
  return {
    reason,
    login: who.login,
    accounts: listed.installations.map((i) => ({
      account: i.account,
      manage: i.org
        ? `https://github.com/organizations/${i.account}/settings/installations/${i.id}`
        : `https://github.com/settings/installations/${i.id}`,
    })),
    install: env.GITHUB_APP_SLUG
      ? `https://github.com/apps/${env.GITHUB_APP_SLUG}/installations/new`
      : null,
    ...(await dashboardOf(profileDeps(), listed, null, who.userId)),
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

/** Pins or unpins a repository the signed-in person can open; six at most. */
export const setPinned = createServerFn({ method: "POST" })
  .validator(
    z.object({
      owner: z.string().min(1).max(100),
      repo: z.string().min(1).max(100),
      pinned: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    if (!sameOrigin(getRequest(), env.BETTER_AUTH_URL))
      throw new SiteError(403, "Not from this Site.");
    const who = await signedIn();
    const found = await lookup(deps(), viewerOf(getRequest()), data.owner, data.repo);
    if (found.status === "not_found" || found.status === "private")
      throw new SiteError(404, "There is no repository by that name you can open.");
    await pinRepository(db(), who.userId, found.id, data.pinned);
    return { id: found.id, pinned: data.pinned };
  });

/** Chooses what one of the signed-in person's private repositories shows on their public Profile. */
export const setPrivateWork = createServerFn({ method: "POST" })
  .validator(
    z.object({ repo: z.string().min(3).max(140), show: z.enum(["hidden", "counts", "named"]) }),
  )
  .handler(async ({ data }) => {
    const who = await changing();
    if (!who.login) throw new SiteError(400, "GitHub has not told us your username yet.");
    const own = await privateReposOf(db(), who.login);
    if (!own.some((r) => r.repo.toLowerCase() === data.repo.toLowerCase()))
      throw new SiteError(404, "That is not one of your private repositories.");
    await choosePrivate(db(), who.login, data.repo, data.show);
    return privateReposOf(db(), who.login);
  });

/** What waits on the signed-in person in the repositories Home follows, most pressing first and without what they marked done: review requests and their own pull requests from GitHub, vulnerable dependencies where they are a Maintainer, and Hotspots they work in whose main owner is Gone. */
export const getNeeds = createServerFn({ method: "GET" }).handler(async () => {
  const who = await signedIn();
  const { login, userId } = who;
  if (!login)
    return {
      items: [],
      done: 0,
      github: "not_asked" as const,
      checkedAt: null,
      repos: [],
      failed: [],
    };
  const { listed } = await installedOf(who);
  return personNeeds(
    deps(),
    viewerOf(getRequest()),
    { userId, login, token: who.token },
    await repositoriesOf(db(), listed, userId),
  );
});

async function changing() {
  if (!sameOrigin(getRequest(), env.BETTER_AUTH_URL))
    throw new SiteError(403, "Not from this Site.");
  return signedIn();
}

/** Marks something that waits on the signed-in person as done, or takes the mark back; it returns when it asks again. */
export const setNeedDone = createServerFn({ method: "POST" })
  .validator(z.object({ key: z.string().min(3).max(600), done: z.boolean() }))
  .handler(async ({ data }) => {
    const who = await changing();
    await markNeed(db(), who.userId, data.key, data.done);
    return data;
  });

/** What happened in the repositories Home follows since the signed-in person was last here. */
export const getLately = createServerFn({ method: "GET" }).handler(async () => {
  const who = await signedIn();
  const { listed } = await installedOf(who);
  const [repos, visit] = await Promise.all([
    repositoriesOf(db(), listed, who.userId),
    visitOf(db(), who.userId),
  ]);
  const feed = await latelyIn(db(), [...followedOf(repos).ids], who.login, visit);
  const viewer = viewerOf(getRequest());
  return withCommits(feed, who.login, (repo, tag) => {
    const [owner = "", name = ""] = repo.split("/");
    return reportEntry(deps(), viewer, owner, name, key("/api/release", { tag }), false);
  });
});

/** Every repository the signed-in person can open, with a year of its days and of theirs, its last week and whether Home follows it. */
export const getMyRepositories = createServerFn({ method: "GET" }).handler(async () => {
  const who = await signedIn();
  const { listed } = await installedOf(who);
  return myRepositories(db(), listed, who.userId);
});

/** Chooses which of the signed-in person's repositories Home follows, and which are left out of their lists; only repositories they can open. */
export const chooseMyRepositories = createServerFn({ method: "POST" })
  .validator(
    z.object({
      repositories: z
        .array(
          z.object({
            id: z.string().min(3).max(201),
            followed: z.boolean().optional(),
            left: z.boolean().optional(),
          }),
        )
        .min(1)
        .max(500),
    }),
  )
  .handler(async ({ data }) => {
    const who = await changing();
    const { listed } = await installedOf(who);
    const theirs = new Set(
      (await repositoriesOf(db(), listed, who.userId)).flatMap((r) =>
        r.gone && r.builtAt === null ? [] : [r.id],
      ),
    );
    const asked = data.repositories.map((r) => ({ ...r, id: r.id.toLowerCase() }));
    if (asked.some((r) => !theirs.has(r.id)))
      throw new SiteError(404, "There is no repository by that name you can open.");
    await chooseRepositories(db(), who.userId, asked, listed);
    return { chosen: asked.length };
  });

/** The Monday mail as a page: what waits on the signed-in person as last read, and the last whole week in the repositories they pinned. */
export const getMonday = createServerFn({ method: "GET" }).handler(async () => {
  const who = await signedIn();
  if (!who.login) return null;
  const { listed } = await installedOf(who);
  return mondayOf(
    db(),
    { userId: who.userId, login: who.login },
    await repositoriesOf(db(), listed, who.userId),
  );
});

/** The address of the signed-in person's own feed of their Mondays; its key opens nothing else, and revoking their "RSS feeds" token stops it. */
export const makeMondayFeed = createServerFn({ method: "POST" }).handler(async () => {
  const who = await changing();
  const query = await feedQueryOf(db(), who.userId, MONDAY_FEED.owner, MONDAY_FEED.name);
  return `${env.BETTER_AUTH_URL.replace(/\/$/, "")}/api/feeds/${MONDAY_FEED.owner}/${MONDAY_FEED.name}?${query}`;
});
