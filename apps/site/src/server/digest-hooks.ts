import "@tanstack/react-start/server-only";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { DIGEST_PATH, key, lastWeek, type Digest } from "@commitscape/data";
import { now, openToken, schema, sealToken } from "@commitscape/server";
import { digestLines, digestTitle } from "./digest";
import { SiteError } from "./http";
import type { Deps, Viewer } from "./repos";

const { digestHooks, repositories } = schema;

type DigestHookKind = schema.DigestHookKind;

export const HOOK_MS = 10_000;
const DISCORD_MAX = 2000;

export type DigestHook = {
  kind: DigestHookKind;
  hint: string;
  createdAt: number;
  sentAt: number | null;
  failure: string | null;
};

const BAD_URL =
  "Give a Slack or Discord incoming webhook: https://hooks.slack.com/services/… or https://discord.com/api/webhooks/…";

/** What kind of incoming webhook an address is, Slack's or Discord's, over https only; null for any other address, so the Site never posts anywhere else. */
export function hookKind(text: string): DigestHookKind | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (url.hostname === "hooks.slack.com" && /^\/services\/[\w/-]+$/.test(url.pathname))
    return "slack";
  if (
    ["discord.com", "discordapp.com", "ptb.discord.com", "canary.discord.com"].includes(
      url.hostname,
    ) &&
    /^\/api\/webhooks\/\d+\/[\w-]+$/.test(url.pathname)
  )
    return "discord";
  return null;
}

/** A webhook address as the Site shows it again: its host and its last four characters, never the secret part. */
export const hintOf = (text: string): string =>
  `${new URL(text.trim()).host}/…${text.trim().slice(-4)}`;

const sealed = (deps: Pick<Deps, "tokenSecret">): string => {
  if (!deps.tokenSecret)
    throw new SiteError(503, "This Site cannot keep webhooks: it has no TOKEN_SECRET.", {
      reason: "no_secret",
    });
  return deps.tokenSecret;
};

/** The webhook a person set for a repository's weekly digest, without its address. */
export async function hookOf(
  deps: Pick<Deps, "db">,
  userId: string,
  repoId: string,
): Promise<DigestHook | null> {
  const [row] = await deps.db
    .select({
      kind: digestHooks.kind,
      hint: digestHooks.hint,
      createdAt: digestHooks.createdAt,
      sentAt: digestHooks.sentAt,
      failure: digestHooks.failure,
    })
    .from(digestHooks)
    .where(and(eq(digestHooks.userId, userId), eq(digestHooks.repoId, repoId)));
  return row ?? null;
}

/** Keeps a person's Slack or Discord webhook for a repository's weekly digest, encrypted, in place of any before; a 400 for any other address. */
export async function saveHook(
  deps: Pick<Deps, "db" | "tokenSecret">,
  userId: string,
  repoId: string,
  url: string,
): Promise<DigestHook> {
  const kind = hookKind(url);
  if (!kind) throw new SiteError(400, BAD_URL, { reason: "bad_webhook" });
  const row = {
    kind,
    url: sealToken(sealed(deps), url.trim()),
    hint: hintOf(url),
    createdAt: now(),
    sentWeek: null,
    sentAt: null,
    failure: null,
  };
  await deps.db
    .insert(digestHooks)
    .values({ id: crypto.randomUUID(), userId, repoId, ...row })
    .onConflictDoUpdate({ target: [digestHooks.userId, digestHooks.repoId], set: row });
  return { kind, hint: row.hint, createdAt: row.createdAt, sentAt: null, failure: null };
}

/** Removes a person's webhook for a repository; false when there was none. */
export async function dropHook(
  deps: Pick<Deps, "db">,
  userId: string,
  repoId: string,
): Promise<boolean> {
  const gone = await deps.db
    .delete(digestHooks)
    .where(and(eq(digestHooks.userId, userId), eq(digestHooks.repoId, repoId)))
    .returning({ id: digestHooks.id });
  return gone.length > 0;
}

/** The body a Slack or Discord incoming webhook takes for a digest. */
export function hookBody(kind: DigestHookKind, d: Digest, url: string): string {
  const text = [`*${digestTitle(d)}*`, ...digestLines(d, url)].join("\n");
  return JSON.stringify(
    kind === "slack"
      ? { text }
      : { content: text.replace(/^\*(.*)\*$/m, "**$1**").slice(0, DISCORD_MAX) },
  );
}

export type HookDeps = Deps & {
  site: string;
  viewerOf: (userId: string, hookId: string) => Viewer;
  entry: (deps: Deps, viewer: Viewer, owner: string, name: string, key: string) => Promise<unknown>;
  post?: typeof fetch;
};

/** Sends last week's digest to every webhook not sent it yet, each read as its person with their own GitHub token, so a repository they can no longer read is not sent; notes each one sent or why it failed. Returns how many were sent. */
export async function sendHooks(deps: HookDeps): Promise<number> {
  const week = lastWeek(now());
  const secret = deps.tokenSecret;
  if (!secret) return 0;
  const due = await deps.db
    .select({
      id: digestHooks.id,
      userId: digestHooks.userId,
      kind: digestHooks.kind,
      url: digestHooks.url,
      owner: repositories.owner,
      name: repositories.name,
    })
    .from(digestHooks)
    .innerJoin(repositories, eq(repositories.id, digestHooks.repoId))
    .where(or(isNull(digestHooks.sentWeek), lt(digestHooks.sentWeek, week)));
  let sent = 0;
  for (const hook of due) {
    const failed = async (why: string) =>
      deps.db
        .update(digestHooks)
        .set({ failure: why.slice(0, 300) })
        .where(eq(digestHooks.id, hook.id));
    const target = openToken(secret, hook.url);
    if (!target || !hookKind(target)) {
      await failed("The webhook could not be read again; set it once more.");
      continue;
    }
    try {
      const d = (await deps.entry(
        deps,
        deps.viewerOf(hook.userId, hook.id),
        hook.owner,
        hook.name,
        key(DIGEST_PATH, { from: week }),
      )) as Digest | null;
      if (!d) throw new Error("The Report has no digest of that week.");
      const page = `${deps.site}/gh/${hook.owner}/${hook.name}?screen=digest&id=${week}`;
      const answer = await (deps.post ?? fetch)(target, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: hookBody(hook.kind, d, page),
        redirect: "error",
        signal: AbortSignal.timeout(HOOK_MS),
      });
      if (!answer.ok) throw new Error(`The webhook answered ${answer.status}.`);
      await deps.db
        .update(digestHooks)
        .set({ sentWeek: week, sentAt: now(), failure: null })
        .where(eq(digestHooks.id, hook.id));
      sent++;
    } catch (e) {
      await failed(e instanceof Error ? e.message : String(e));
    }
  }
  return sent;
}
