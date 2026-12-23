import "@tanstack/react-start/server-only";
import { eq } from "drizzle-orm";
import { now, schema } from "@commitscape/server";
import type { Deps } from "./repos";

const { personSettings, user } = schema;

export type WindowChoice = schema.WindowChoice;
export type ClockChoice = schema.ClockChoice;
export type DigestChoice = schema.DigestChoice;
export type StartChoice = schema.StartChoice;

export type Settings = {
  window: WindowChoice | null;
  clock: { mode: ClockChoice; zone: string | null };
  digest: DigestChoice;
  buildDone: boolean;
  start: StartChoice;
  email: string | null;
  joined: number | null;
};

export type SettingsChange = {
  window?: WindowChoice | null;
  clock?: { mode: ClockChoice; zone?: string | null };
  digest?: DigestChoice;
  buildDone?: boolean;
  start?: StartChoice;
};

/** Whether a name is a time zone this runtime knows, like "Europe/Lisbon". */
export function knownZone(zone: string): boolean {
  if (zone.length === 0 || zone.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

const NOREPLY = /@users\.noreply\.github\.com$/i;

/** A person's settings: the Window every Report opens on (null: each Report's own), their clock, the digest of what needs them, whether a Build they started tells them when it ends, and whether they start at Home or where they last were; with the address mail would go to and when they first signed in. */
export async function settingsOf(deps: Pick<Deps, "db">, userId: string): Promise<Settings> {
  const [[row], [who]] = await Promise.all([
    deps.db.select().from(personSettings).where(eq(personSettings.userId, userId)),
    deps.db
      .select({ email: user.email, createdAt: user.createdAt })
      .from(user)
      .where(eq(user.id, userId)),
  ]);
  return {
    window: row?.window ?? null,
    clock: { mode: row?.clock ?? "commits", zone: row?.zone ?? null },
    digest: row?.digest ?? "off",
    buildDone: row?.buildDone ?? false,
    start: row?.start ?? "home",
    email: who?.email && !NOREPLY.test(who.email) ? who.email : null,
    joined: who ? Math.floor(who.createdAt.getTime() / 1000) : null,
  };
}

/** Keeps the settings a person changed and returns them all; a clock that names a zone must name one this runtime knows. */
export async function saveSettings(
  deps: Pick<Deps, "db">,
  userId: string,
  change: SettingsChange,
): Promise<Settings> {
  const set: Partial<typeof personSettings.$inferInsert> = { updatedAt: now() };
  if (change.window !== undefined) set.window = change.window;
  if (change.digest !== undefined) set.digest = change.digest;
  if (change.buildDone !== undefined) set.buildDone = change.buildDone;
  if (change.start !== undefined) set.start = change.start;
  if (change.clock !== undefined) {
    const zone =
      change.clock.mode === "utc" || change.clock.mode === "commits"
        ? null
        : (change.clock.zone ?? null);
    if (
      (change.clock.mode === "zone" || change.clock.mode === "browser") &&
      (zone === null || !knownZone(zone))
    )
      throw new Error("That is not a time zone we know.");
    set.clock = change.clock.mode;
    set.zone = zone;
  }
  await deps.db
    .insert(personSettings)
    .values({ userId, updatedAt: now(), ...set })
    .onConflictDoUpdate({ target: personSettings.userId, set });
  return settingsOf(deps, userId);
}
