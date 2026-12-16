import "@tanstack/react-start/server-only";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { and, eq } from "drizzle-orm";
import { schema, type Db } from "@commitscape/server";

type GitHubProfile = { id: number | string; login: string; email?: string | null };

export type AuthConfig = {
  db: Db;
  baseURL: string;
  secret: string;
  github: { clientId: string; clientSecret: string } | null;
  plugins?: BetterAuthPlugin[];
  onSignIn: (userId: string, about: SignedIn) => Promise<void>;
};

/** What the Site knows of one sign-in: whether it made the person's account, and the request's headers when there was one. */
export type SignedIn = { first: boolean; headers: Headers | null };

/** Better Auth, signing in with GitHub only. It drops the `login` GitHub sends (the field takes no outside input), so `onSignIn` runs after every sign-in to keep it. */
export function createAuth(config: AuthConfig) {
  const made = new Set<string>();
  return betterAuth({
    baseURL: config.baseURL,
    secret: config.secret,
    database: drizzleAdapter(config.db, { provider: "pg", schema }),
    emailAndPassword: { enabled: false },
    socialProviders: config.github
      ? {
          github: {
            clientId: config.github.clientId,
            clientSecret: config.github.clientSecret,
            disableDefaultScope: true,
            mapProfileToUser: (profile: GitHubProfile) => ({
              email: profile.email || `${profile.id}+${profile.login}@users.noreply.github.com`,
            }),
          },
        }
      : {},
    user: { additionalFields: { login: { type: "string", required: false, input: false } } },
    account: { encryptOAuthTokens: true, accountLinking: { enabled: false } },
    session: {
      expiresIn: 30 * 24 * 3600,
      updateAge: 24 * 3600,
      cookieCache: { enabled: true, maxAge: 300 },
    },
    advanced: { cookiePrefix: "commitscape" },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            made.add(user.id);
          },
        },
      },
      session: {
        create: {
          after: async (session, context) => {
            const first = made.delete(session.userId);
            await config
              .onSignIn(session.userId, {
                first,
                headers: context?.headers ?? context?.request?.headers ?? null,
              })
              .catch(() => undefined);
          },
        },
      },
    },
    plugins: config.plugins ?? [],
  });
}

export type Auth = ReturnType<typeof createAuth>;

export type TokenCheck = { api: string; fetcher?: typeof fetch };

const CHECKED_FOR = 5 * 60_000;
const checked = new Map<string, { token: string; at: number; ok: boolean }>();

async function accepted(check: TokenCheck, userId: string, token: string): Promise<boolean> {
  const hit = checked.get(userId);
  if (hit && hit.token === token && Date.now() - hit.at < CHECKED_FOR) return hit.ok;
  const ok = await (check.fetcher ?? fetch)(`${check.api.replace(/\/$/, "")}/user`, {
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "commitscape",
    },
    signal: AbortSignal.timeout(10_000),
  }).then(
    (r) => r.status !== 401,
    () => true,
  );
  checked.delete(userId);
  checked.set(userId, { token, at: Date.now(), ok });
  if (checked.size > 10_000) checked.delete(checked.keys().next().value as string);
  return ok;
}

/** A person's GitHub user token, refreshed when expired; without request headers it is read by id, as just after sign-in. With `check`, GitHub is asked whether it still takes the token (kept a few minutes); a refused one is refreshed through its refresh token, and null means GitHub takes neither. */
export async function userTokenOf(
  auth: Auth,
  db: Db,
  userId: string,
  headers?: Headers,
  check?: TokenCheck,
): Promise<string | null> {
  const [linked] = await db
    .select({ id: schema.account.id, refresh: schema.account.refreshToken })
    .from(schema.account)
    .where(and(eq(schema.account.userId, userId), eq(schema.account.providerId, "github")));
  if (!linked) return null;
  const answer = await auth.api
    .getAccessToken({ body: { accountId: linked.id, userId }, headers })
    .catch(() => null);
  const token = answer?.accessToken ?? null;
  if (!token || !check || (await accepted(check, userId, token))) return token;
  if (!linked.refresh) return null;
  const renewed = await auth.api
    .refreshToken({ body: { accountId: linked.id, userId }, headers })
    .catch(() => null);
  const fresh = renewed?.accessToken ?? null;
  return fresh && (await accepted(check, userId, fresh)) ? fresh : null;
}
