import "@tanstack/react-start/server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, count, desc, eq } from "drizzle-orm";
import { aside, moment, now, restsOn, schema, sha256, type Db } from "@commitscape/server";
import { SiteError } from "./http";
import type { Viewer } from "./repos";

const { apiTokens } = schema;

export const TOKEN_START = "csp_";
export const TOKENS_MAX = 20;
export const NAME_MAX = 60;
export const USED_EVERY = 60;
const SHOWN = TOKEN_START.length + 8;
const TOKEN_MAX = 200;

export const BAD_TOKEN =
  "That API token is not one this Site gave, or it was revoked. Make a new one on your account page.";

export type ApiToken = {
  id: string;
  name: string;
  prefix: string;
  createdAt: number;
  usedAt: number | null;
};

export type MadeToken = ApiToken & { token: string };

export type Holder = { tokenId: string; userId: string };

/** Makes a personal API token for a person; only its hash is kept, so the token itself is shown this once. */
export async function makeToken(db: Db, userId: string, name: string): Promise<MadeToken> {
  const named = name.trim();
  if (named.length === 0 || named.length > NAME_MAX)
    throw new SiteError(400, `Name the token in 1 to ${NAME_MAX} characters.`, {
      reason: "bad_name",
    });
  const [held] = await db
    .select({ n: count() })
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId));
  if ((held?.n ?? 0) >= TOKENS_MAX)
    throw new SiteError(
      400,
      `You have ${TOKENS_MAX} tokens already. Revoke one you no longer use first.`,
      { reason: "too_many_tokens" },
    );
  const token = `${TOKEN_START}${randomBytes(30).toString("base64url")}`;
  const made = {
    id: crypto.randomUUID(),
    name: named,
    prefix: token.slice(0, SHOWN),
    createdAt: now(),
    usedAt: null,
  };
  await db.insert(apiTokens).values({ ...made, userId, hash: sha256(token) });
  return { ...made, token };
}

/** A person's API tokens, newest first: name, the first characters, when made and when last used; never the token. */
export async function listTokens(db: Db, userId: string): Promise<ApiToken[]> {
  return db
    .select({
      id: apiTokens.id,
      name: apiTokens.name,
      prefix: apiTokens.prefix,
      createdAt: apiTokens.createdAt,
      usedAt: apiTokens.usedAt,
    })
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(desc(apiTokens.createdAt), desc(apiTokens.id));
}

/** Revokes one of a person's API tokens; false when they have no such token. */
export async function revokeToken(db: Db, userId: string, id: string): Promise<boolean> {
  const gone = await db
    .delete(apiTokens)
    .where(and(eq(apiTokens.id, id), eq(apiTokens.userId, userId)))
    .returning({ id: apiTokens.id });
  return gone.length > 0;
}

/** Whether a bearer token is shaped like a personal API token. */
export const isPersonalToken = (token: string): boolean =>
  token.startsWith(TOKEN_START) && token.length <= TOKEN_MAX;

/** The person a personal API token acts as, noting when it was used at most once a minute; null when it is not a token this Site holds. */
export async function holderOf(db: Db, token: string): Promise<Holder | null> {
  if (!isPersonalToken(token)) return null;
  const since = moment();
  const [row] = await aside(() =>
    db
      .select({ id: apiTokens.id, userId: apiTokens.userId, usedAt: apiTokens.usedAt })
      .from(apiTokens)
      .where(eq(apiTokens.hash, sha256(token))),
  );
  restsOn("api_tokens", row?.userId ?? null, since);
  if (!row) return null;
  const at = now();
  if ((row.usedAt ?? 0) < at - USED_EVERY)
    await aside(() =>
      db.update(apiTokens).set({ usedAt: at }).where(eq(apiTokens.id, row.id)),
    );
  return { tokenId: row.id, userId: row.userId };
}

/** The bearer token a request carries, or null. */
export function bearerOf(request: Request): string | null {
  return /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("authorization") ?? "")?.[1] ?? null;
}

export const TOKEN_SESSION = "token:";

/** Whether a Viewer's session is an API token rather than a signed-in browser. */
export const isTokenSession = (sessionId: string): boolean => sessionId.startsWith(TOKEN_SESSION);

/** The Viewer an API token acts as: its person, their own GitHub token, and never the Site's own pages. */
export function tokenViewer(
  holder: Holder,
  address: string,
  githubToken: (userId: string) => Promise<string | null>,
): Viewer {
  let token: Promise<string | null> | undefined;
  return {
    address,
    sameOrigin: false,
    session: async () => ({ id: `${TOKEN_SESSION}${holder.tokenId}`, userId: holder.userId }),
    token: () => (token ??= githubToken(holder.userId).catch(() => null)),
  };
}

/** The Viewer of an API request: the person of the personal API token it carries, else whoever its cookies sign in; a bearer token this Site does not hold is a 401. */
export async function apiViewer(
  db: Db,
  request: Request,
  cookies: () => Viewer,
  address: string,
  githubToken: (userId: string) => Promise<string | null>,
): Promise<Viewer> {
  const bearer = bearerOf(request);
  if (bearer === null) return cookies();
  const holder = await holderOf(db, bearer);
  if (!holder) throw new SiteError(401, BAD_TOKEN, { reason: "bad_token" });
  return tokenViewer(holder, address, githubToken);
}

const FEED_TOKEN = "RSS feeds";

/** The key a feed address carries for one repository: made from a token's stored hash, it opens that one feed and stops when the token is revoked. */
export function feedKeyOf(hash: string, owner: string, name: string): string {
  return createHmac("sha256", hash)
    .update(`feed:${owner.toLowerCase()}/${name.toLowerCase()}`)
    .digest("base64url");
}

/** Who a feed address acts for: the token whose first characters it names and whose key matches this repository, or null. */
export async function feedHolderOf(
  db: Db,
  shown: string,
  key: string,
  owner: string,
  name: string,
): Promise<Holder | null> {
  if (shown.length !== SHOWN || !shown.startsWith(TOKEN_START) || key.length === 0) return null;
  const rows = await db
    .select({ id: apiTokens.id, userId: apiTokens.userId, hash: apiTokens.hash })
    .from(apiTokens)
    .where(eq(apiTokens.prefix, shown));
  const given = Buffer.from(key);
  for (const row of rows) {
    const made = Buffer.from(feedKeyOf(row.hash, owner, name));
    if (made.length === given.length && timingSafeEqual(made, given))
      return { tokenId: row.id, userId: row.userId };
  }
  return null;
}

/** The query that opens one repository's feed for a person, from their "RSS feeds" token, made the first time it is asked for. */
export async function feedQueryOf(
  db: Db,
  userId: string,
  owner: string,
  name: string,
): Promise<string> {
  const held = () =>
    db
      .select({ prefix: apiTokens.prefix, hash: apiTokens.hash })
      .from(apiTokens)
      .where(and(eq(apiTokens.userId, userId), eq(apiTokens.name, FEED_TOKEN)))
      .limit(1);
  let [row] = await held();
  if (!row) {
    await makeToken(db, userId, FEED_TOKEN);
    [row] = await held();
  }
  if (!row) throw new SiteError(500, "The feed address could not be made.");
  return `t=${encodeURIComponent(row.prefix)}&key=${feedKeyOf(row.hash, owner, name)}`;
}
