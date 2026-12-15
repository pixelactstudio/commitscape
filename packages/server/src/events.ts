import { and, eq, inArray, like, or } from "drizzle-orm";
import { OTHER_TAGS, tagFamilyOf } from "@commitscape/data";
import type { Db } from "./db/client";
import { repoEvents } from "./db/schema";
import { isBotAuthor } from "./git-rows";
import { now } from "./time";

export type BuildEvent = {
  kind: "push" | "tag_created" | "first_commit";
  ref: string;
  actor?: string | null;
  title?: string | null;
  count?: number | null;
  at: number;
};

export type BuildPerson = { name: string; login: string | null; first: number };

const EVENTS_MAX = 20;

/** The id of the event a Build writes for one kind and ref, so it is written once and a webhook's event for the same ref can replace it. */
export const buildEventId = (repoId: string, kind: string, ref: string): string =>
  `build:${repoId}:${kind}:${ref}`;

const personKey = (p: { name: string; login: string | null }) =>
  (p.login ?? p.name).toLowerCase();

/** What a published Report shows new against the Report before it: a new head with how many commits it added, and the people whose first commit it holds. Nothing when there was no Report before. */
export function reportEvents(
  before: { head: string | null; commits: number | null; people: BuildPerson[] } | null,
  after: { head: string | null; commits: number; people: BuildPerson[] },
  at = now(),
): BuildEvent[] {
  if (!before) return [];
  const events: BuildEvent[] = [];
  if (after.head && before.head && after.head !== before.head) {
    const added = before.commits === null ? 0 : after.commits - before.commits;
    events.push({ kind: "push", ref: after.head, count: added > 0 ? added : null, at });
  }
  if (before.people.length > 0) {
    const known = new Set(before.people.map(personKey));
    events.push(
      ...after.people
        .filter((p) => !known.has(personKey(p)) && !isBotAuthor(p.name, p.login))
        .sort((a, b) => b.first - a.first)
        .slice(0, EVENTS_MAX)
        .map((p) => ({
          kind: "first_commit" as const,
          ref: personKey(p),
          actor: p.login?.toLowerCase() ?? p.name,
          title: p.name,
          at: p.first,
        })),
    );
  }
  return events;
}

/** The version tags a Build read that the Build before it did not; nothing when there were none before. */
export function tagEvents(
  before: string[],
  after: { name: string; at: number }[],
): BuildEvent[] {
  if (before.length === 0) return [];
  const known = new Set(before);
  return after
    .filter((t) => !known.has(t.name) && tagFamilyOf(t.name).key !== OTHER_TAGS)
    .sort((a, b) => b.at - a.at)
    .slice(0, EVENTS_MAX)
    .map((t) => ({ kind: "tag_created" as const, ref: t.name, title: t.name, at: t.at }));
}

/** Writes a Build's events to a repository's feed, skipping each one a webhook already told of: a push to the same head, or a tag created or released under the same name. */
export async function recordBuildEvents(
  db: Db,
  repoId: string,
  events: BuildEvent[],
): Promise<number> {
  if (events.length === 0) return 0;
  const heads = events.filter((e) => e.kind === "push").map((e) => e.ref);
  const tags = events.filter((e) => e.kind === "tag_created").map((e) => e.ref);
  const told =
    heads.length + tags.length === 0
      ? []
      : await db
          .select({ kind: repoEvents.kind, title: repoEvents.title, url: repoEvents.url })
          .from(repoEvents)
          .where(
            and(
              eq(repoEvents.repoId, repoId),
              or(
                ...heads.map((h) =>
                  and(eq(repoEvents.kind, "push"), like(repoEvents.url, `%/commit/${h}`)),
                ),
                ...(tags.length > 0
                  ? [
                      and(
                        inArray(repoEvents.kind, ["tag_created", "release"]),
                        inArray(repoEvents.title, tags),
                      ),
                    ]
                  : []),
              ),
            ),
          );
  const fresh = events.filter((e) =>
    e.kind === "push"
      ? !told.some((t) => t.kind === "push" && t.url?.endsWith(`/commit/${e.ref}`))
      : e.kind === "tag_created"
        ? !told.some((t) => t.kind !== "push" && t.title === e.ref)
        : true,
  );
  if (fresh.length === 0) return 0;
  const written = await db
    .insert(repoEvents)
    .values(
      fresh.map((e) => ({
        id: buildEventId(repoId, e.kind, e.ref),
        repoId,
        kind: e.kind,
        actor: e.actor ?? null,
        title: e.title?.slice(0, 300) ?? null,
        url: null,
        count: e.count ?? null,
        at: e.at,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: repoEvents.id });
  return written.length;
}

/** Removes the event a Build wrote for a ref once a webhook tells of the same one. */
export async function forgetBuildEvent(
  db: Db,
  repoId: string,
  kind: BuildEvent["kind"],
  ref: string,
): Promise<void> {
  await db.delete(repoEvents).where(eq(repoEvents.id, buildEventId(repoId, kind, ref)));
}
