import "@tanstack/react-start/server-only";
import { eq } from "drizzle-orm";
import { lendToken, now, readGathered, schema } from "@commitscape/server";
import { keptEntry } from "./answers";
import { allow, GATHER_LIMIT } from "./limits";
import type { Deps, Row, Viewer } from "./repos";

const { gathered } = schema;

export type GatheredRow = typeof gathered.$inferSelect;

export const GATHERED_FOR = 24 * 3600;
export const ASK_AGAIN_AFTER = 600;
export const QUEUED_FOR = 3600;

export const GATHERING = { gathering: true } as const;

export type GatheredFound =
  | { kind: "answer"; value: unknown; version: string }
  | { kind: "gathering" }
  | { kind: "none" };

/** A repository's `gathered` row, if it was ever asked for. */
export async function gatheredRow(
  deps: Pick<Deps, "db">,
  repoId: string,
): Promise<GatheredRow | undefined> {
  const [row] = await deps.db.select().from(gathered).where(eq(gathered.repoId, repoId));
  return row;
}

/** One Gathered Section's answer from what the Builder stored for a repository, read once per gather; undefined when it stored none under that key. */
export async function gatheredAnswer(
  deps: Pick<Deps, "storage">,
  row: GatheredRow,
  key: string,
): Promise<unknown> {
  if (!row.key) return undefined;
  const object = row.key;
  const kept = await keptEntry(`gathered:${object}@${row.gatheredAt ?? 0}`, () =>
    readGathered(deps.storage, object),
  );
  const answers = (kept?.value ?? {}) as Record<string, unknown>;
  return Object.hasOwn(answers, key) ? answers[key] : undefined;
}

const pending = (row: GatheredRow | undefined, at: number) =>
  row?.state === "queued" && row.askedAt > at - QUEUED_FOR;

function wanted(
  row: GatheredRow | undefined,
  at: number,
  hasToken: boolean,
  lacking: boolean,
): boolean {
  if (!row) return true;
  if (row.askedAt > at - ASK_AGAIN_AFTER) return false;
  if (!row.key || lacking) return true;
  return (row.gatheredAt ?? 0) < at - GATHERED_FOR || (row.github === "not_asked" && hasToken);
}

/** Asks the Builder to gather a repository's Gathered Sections when it never has, when they are a day old, when GitHub was not asked and the viewer has a token to lend, or when `lacking` says the stored ones miss a key or most registry answers; never twice within ten minutes, within the address's limit, and never for someone signed out. The viewer's token is lent, sealed, for the gather to ask GitHub with. Returns whether a gather is on its way. */
export async function requestGather(
  deps: Deps,
  viewer: Viewer,
  repo: Row,
  lacking = false,
): Promise<boolean> {
  const at = now();
  const row = await gatheredRow(deps, repo.id);
  if (pending(row, at)) return true;
  const session = await viewer.session().catch(() => null);
  if (!session) return false;
  const token = await viewer.token().catch(() => null);
  if (!wanted(row, at, !!token, lacking)) return false;
  if (!(await allow(deps.db, GATHER_LIMIT, viewer.address))) return false;
  const queue = await deps.queue().catch(() => null);
  if (!queue?.gather) return false;
  await deps.db
    .insert(gathered)
    .values({ repoId: repo.id, state: "queued", askedAt: at })
    .onConflictDoUpdate({ target: gathered.repoId, set: { state: "queued", askedAt: at } });
  if (deps.tokenSecret && token && !repo.isPrivate)
    await lendToken(deps.db, deps.tokenSecret, repo.id, session.userId, token);
  await queue.gather({ repoId: repo.id });
  return true;
}

const mostlySilent = (value: unknown): boolean => {
  const summary = (value as { summary?: { total?: number; unanswered?: number } } | null)?.summary;
  return (summary?.unanswered ?? 0) * 2 > (summary?.total ?? 0);
};

/** A Gathered Section of a readable repository: its stored answer, asking for a fresh gather when that one is due or the registries gave most of it no answer; else whether one is on its way. */
export async function gatheredEntry(
  deps: Deps,
  viewer: Viewer,
  repo: Row,
  key: string,
): Promise<GatheredFound> {
  const row = await gatheredRow(deps, repo.id);
  const value = row ? await gatheredAnswer(deps, row, key) : undefined;
  const lacking = !!row?.key && (value === undefined || mostlySilent(value));
  const asking = requestGather(deps, viewer, repo, lacking).catch(() => false);
  if (row && value !== undefined)
    return { kind: "answer", value, version: `${row.key}@${row.gatheredAt ?? 0}` };
  return (await asking) ? { kind: "gathering" } : { kind: "none" };
}
