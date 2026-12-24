import "@tanstack/react-start/server-only";
import { and, eq, sql } from "drizzle-orm";
import type { Identity, Profile, ProfileMonth, ProfilePr } from "@commitscape/data";
import { schema, type Db } from "@commitscape/server";
import { heldRows } from "./held-rows";

const { profiles } = schema;

const MOST_KEPT = 48_000_000;
const MIXED = /"isPrivate":true|"restrictedContributionsCount":[1-9]/;

type Scope = Profile["scope"];
type Marks = { months: boolean; listed: boolean };

export type KeptProfile = Marks & {
  identity: string;
  identityAt: number;
  fetchedAt: number | null;
  profile: Profile | null;
};

type Read = Omit<KeptProfile, "identity" | "identityAt">;

const held = heldRows<Read>(MOST_KEPT);

const VERSION = sql<string>`${profiles}.xmin::text`;

const asKept = (p: Profile): Profile => ({ ...p, read: { ...p.read, requests: 0 } });

const rowOf = (login: string, scope: Scope) =>
  and(eq(profiles.login, login.toLowerCase()), eq(profiles.scope, scope));

/** Adds pull requests to the month they were opened in, by how they ended. */
export function withOutcomes(
  month: (key: string) => ProfileMonth,
  prs: readonly Pick<ProfilePr, "state" | "createdAt">[],
) {
  for (const pr of prs) {
    const m = month(pr.createdAt.slice(0, 7));
    m.prs ??= { merged: 0, open: 0, closed: 0 };
    m.prs[pr.state === "MERGED" ? "merged" : pr.state === "OPEN" ? "open" : "closed"]++;
  }
}

/** A stored Profile brought up to what the Site now draws: without the commit clock older copies kept, and with the pull requests opened each month, by how they ended, worked out from its pull requests when it was saved before those were counted. */
export function upgraded(stored: Profile): Profile {
  const p: Profile = { ...stored, read: { ...stored.read } };
  Reflect.deleteProperty(p, "clock");
  Reflect.deleteProperty(p, "marks");
  Reflect.deleteProperty(p.read, "clockAt");
  if (!p.read.complete || p.prs.length === 0 || p.months.some((m) => m.prs)) return p;
  const months = new Map(p.months.map((m) => [m.month, { ...m }]));
  const month = (key: string) => {
    let m = months.get(key);
    if (!m) {
      m = { month: key, contributions: 0, prsMerged: 0 };
      months.set(key, m);
    }
    return m;
  };
  withOutcomes(month, p.prs);
  return { ...p, months: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1)) };
}

async function readRow(db: Db, login: string, scope: Scope): Promise<Read & { size: number }> {
  const [row] = await db
    .select({ data: profiles.data, fetchedAt: profiles.fetchedAt })
    .from(profiles)
    .where(rowOf(login, scope));
  const nothing = {
    fetchedAt: row?.fetchedAt ?? null,
    profile: null,
    months: false,
    listed: false,
  };
  if (!row?.data) return { ...nothing, size: 0 };
  const size = row.data.length;
  const data = JSON.parse(row.data) as Profile & { marks?: Marks };
  if (data.marks)
    return { fetchedAt: row.fetchedAt, profile: asKept(upgraded(data)), ...data.marks, size };
  const [older] = await db.select({ raw: profiles.raw }).from(profiles).where(rowOf(login, scope));
  const raw = JSON.parse(older?.raw ?? "{}") as { months?: unknown; listed?: unknown };
  const marks = { months: raw.months !== undefined, listed: raw.listed !== undefined };
  const publicOnly =
    marks.listed || (!MIXED.test(older?.raw ?? "") && !row.data.includes('"private":true'));
  return {
    fetchedAt: row.fetchedAt,
    profile: scope === "self" || publicOnly ? asKept(upgraded(data)) : null,
    ...marks,
    size,
  };
}

/** What is stored of a person, read again for nothing from GitHub, or null when nothing is. A public copy read before private work was left out of its days and its numbers holds no Profile, unless GitHub gave none to leave out. What was read from the row before is given again until the row changes, so nobody may change it. */
export async function keptProfile(
  db: Db,
  login: string,
  scope: Scope,
): Promise<KeptProfile | null> {
  const [row] = await db
    .select({
      identity: profiles.identity,
      identityAt: profiles.identityAt,
      version: VERSION,
    })
    .from(profiles)
    .where(rowOf(login, scope));
  if (!row) return null;
  const { identity, identityAt, version } = row;
  const key = `${login.toLowerCase()}:${scope}`;
  let read = held.get(db, key, version);
  if (!read) {
    const { size, ...made } = await readRow(db, login, scope);
    held.set(db, key, version, size, made);
    read = made;
  }
  return { identity, identityAt, ...read };
}

/** Who a person is as last stored, and when their Profile was read, if it was. */
export async function keptIdentity(db: Db, login: string) {
  const [row] = await db
    .select({
      identity: profiles.identity,
      identityAt: profiles.identityAt,
      fetchedAt: profiles.fetchedAt,
    })
    .from(profiles)
    .where(rowOf(login, "public"));
  return row ? { ...row, identity: JSON.parse(row.identity) as Identity } : null;
}

/** GitHub's own answers a stored Profile was made from. */
export async function rawOf<T>(db: Db, login: string, scope: Scope): Promise<T | null> {
  const [row] = await db.select({ raw: profiles.raw }).from(profiles).where(rowOf(login, scope));
  return row?.raw ? (JSON.parse(row.raw) as T) : null;
}

/** Stores a Profile with GitHub's answers it was made from. */
export async function keepProfile(
  db: Db,
  scope: Scope,
  profile: Profile,
  raw: { months?: unknown; listed?: unknown },
  at: number,
): Promise<void> {
  const login = profile.identity.login.toLowerCase();
  const marks = { months: raw.months !== undefined, listed: raw.listed !== undefined };
  const data = JSON.stringify({ ...profile, marks });
  const fields = {
    githubId: profile.identity.githubId,
    identity: JSON.stringify(profile.identity),
    identityAt: at,
    data,
    raw: JSON.stringify(raw),
    fetchedAt: profile.fetchedAt,
  };
  const [row] = await db
    .insert(profiles)
    .values({ login, scope, ...fields })
    .onConflictDoUpdate({ target: [profiles.login, profiles.scope], set: fields })
    .returning({ version: VERSION });
  if (row)
    held.set(db, `${login}:${scope}`, row.version, data.length, {
      fetchedAt: profile.fetchedAt,
      profile: asKept(profile),
      ...marks,
    });
}

/** Stores who a person is, whatever else is stored of them. */
export async function keepIdentity(db: Db, identity: Identity, at: number): Promise<void> {
  const fields = {
    githubId: identity.githubId,
    identity: JSON.stringify(identity),
    identityAt: at,
  };
  await db
    .insert(profiles)
    .values({ login: identity.login.toLowerCase(), scope: "public", ...fields })
    .onConflictDoUpdate({ target: [profiles.login, profiles.scope], set: fields });
}
