import "@tanstack/react-start/server-only";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { aside, holdsUntil, moment, notAgain, restsOn } from "@commitscape/server";
import { db, siteAnalytics, siteGitHub } from "./context";
import { env } from "./env";
import { kept, Shelf } from "./shelf";
import { syncLogin } from "./logins";
import { createAuth, RENEWED_AFTER, SESSION_FOR, userTokenOf } from "./sign-in";

const made = createAuth({
  db: db(),
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  github:
    env.GITHUB_APP_CLIENT_ID && env.GITHUB_APP_CLIENT_SECRET
      ? { clientId: env.GITHUB_APP_CLIENT_ID, clientSecret: env.GITHUB_APP_CLIENT_SECRET }
      : null,
  plugins: [tanstackStartCookies()],
  onSignIn: async (userId, { first, headers }) => {
    siteAnalytics().capture("signed in", { userId, headers }, { first });
    await syncLogin(
      { db: db(), github: siteGitHub() },
      userId,
      await userTokenOf(made, db(), userId, undefined, siteGitHub()),
    );
  },
});

type Session = Awaited<ReturnType<typeof made.api.getSession>>;

const PEOPLE_BYTES = 8 * 1024 ** 2;
const SESSION_COOKIE = /(?:^|;)\s*((?:__Secure-)?commitscape\.session_token=[^;]*)/g;

const sessions = new Shelf<Session>(PEOPLE_BYTES);
const tokens = new Shelf<string | null>(PEOPLE_BYTES);

async function sessionOf(headers: Headers): Promise<Session> {
  const cookie = [...(headers.get("cookie") ?? "").matchAll(SESSION_COOKIE)]
    .map((m) => m[1])
    .join(";");
  if (cookie === "") return null;
  return kept(
    sessions,
    cookie,
    (s) => (s ? 2048 : null),
    async () => {
      const since = moment();
      const found = await aside(() => made.api.getSession({ headers }));
      if (!found) {
        notAgain();
        return null;
      }
      restsOn("session", found.user.id, since);
      restsOn("user", found.user.id, since);
      holdsUntil(found.session.expiresAt.getTime() - (SESSION_FOR - RENEWED_AFTER) * 1000);
      return found;
    },
  );
}

/** Better Auth, signing in with GitHub only; every sign-in keeps the person's login and is counted. Whose session a cookie is, is read once and kept while the session and the person are as they were. */
export const auth = {
  handler: made.handler,
  api: { getSession: ({ headers }: { headers: Headers }) => sessionOf(headers) },
};

/** A person's GitHub user token, refreshed when it has expired or GitHub no longer takes it; null when GitHub takes none of theirs. Kept no longer than the token and GitHub's word on it hold. */
export function githubTokenOf(userId: string, headers?: Headers): Promise<string | null> {
  return kept(
    tokens,
    userId,
    (token) => (token ? 1024 : null),
    () => userTokenOf(made, db(), userId, headers, siteGitHub()),
  );
}
