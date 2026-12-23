import "@tanstack/react-start/server-only";
import { and, eq } from "drizzle-orm";
import type { PrivateShow, Profile, ProfileRepo } from "@commitscape/data";
import { now, schema, type Db } from "@commitscape/server";
import { choicesOf } from "./people";

const { privateWork, profiles } = schema;

export type PrivateRepo = {
  repo: string;
  commits: number;
  prsMerged: number;
  reviews: number;
  language: string | null;
  colour: string | null;
  last: string | null;
  show: PrivateShow;
};

const nameOf = (r: ProfileRepo) => `${r.owner}/${r.name}`.toLowerCase();

async function ownPrivate(db: Db, login: string): Promise<ProfileRepo[]> {
  const [row] = await db
    .select({ data: profiles.data })
    .from(profiles)
    .where(and(eq(profiles.login, login.toLowerCase()), eq(profiles.scope, "self")));
  if (!row?.data) return [];
  return (JSON.parse(row.data) as Profile).repositories.filter((r) => r.private);
}

/** What each of a person's private repositories shows to everyone else: what they chose for it, else what they chose for all of them. */
export async function shownBy(db: Db, login: string): Promise<(repo: string) => PrivateShow> {
  const [rows, { privateShow }] = await Promise.all([
    db.select().from(privateWork).where(eq(privateWork.login, login.toLowerCase())),
    choicesOf({ db }, login),
  ]);
  const own = new Map(rows.map((r) => [r.repo, r.show as PrivateShow]));
  return (repo) => own.get(repo.toLowerCase()) ?? privateShow;
}

/** Whether a reader could open a repository themselves. */
export type Sees = (owner: string, name: string) => Promise<boolean>;

/** A person's private repositories, from the Profile read with their own sign-in, and what each shows to everyone else. */
export async function privateReposOf(db: Db, login: string): Promise<PrivateRepo[]> {
  const [repos, showOf] = await Promise.all([ownPrivate(db, login), shownBy(db, login)]);
  return repos
    .map((r) => ({
      repo: `${r.owner}/${r.name}`,
      commits: r.commits,
      prsMerged: r.prsMerged,
      reviews: r.reviews,
      language: r.language,
      colour: r.colour,
      last: r.last,
      show: showOf(nameOf(r)),
    }))
    .sort((a, b) => b.commits + b.prsMerged - (a.commits + a.prsMerged));
}

/** Chooses what one of a person's private repositories shows to everyone else. */
export async function choosePrivate(
  db: Db,
  login: string,
  repo: string,
  show: PrivateShow,
): Promise<void> {
  await db
    .insert(privateWork)
    .values({ login: login.toLowerCase(), repo: repo.toLowerCase(), show, updatedAt: now() })
    .onConflictDoUpdate({
      target: [privateWork.login, privateWork.repo],
      set: { show, updatedAt: now() },
    });
}

/** Forgets what a person chose for single private repositories, so their choice for all of them holds. */
export async function forgetPrivateChoices(db: Db, login: string): Promise<void> {
  await db.delete(privateWork).where(eq(privateWork.login, login.toLowerCase()));
}

/** A public Profile with the private work its person chose to show: every shown repository's numbers summed apart from the public totals, and those to be named listed with a lock, only for a reader who could open them anyway. */
export async function withPrivateWork(db: Db, p: Profile, sees?: Sees): Promise<Profile> {
  const showOf = await shownBy(db, p.identity.login);
  const shown = (await ownPrivate(db, p.identity.login)).filter(
    (r) => showOf(nameOf(r)) !== "hidden",
  );
  if (shown.length === 0) return p;
  const listed = new Set(p.repositories.map(nameOf));
  const opens = await Promise.all(
    shown.map(
      async (r) =>
        showOf(nameOf(r)) === "named" &&
        !listed.has(nameOf(r)) &&
        ((await sees?.(r.owner, r.name).catch(() => false)) ?? false),
    ),
  );
  const named = shown.filter((_, i) => opens[i]);
  const sum = (k: "commits" | "prsMerged" | "reviews") => shown.reduce((n, r) => n + r[k], 0);
  return {
    ...p,
    repositories: [...p.repositories, ...named.map((r) => ({ ...r, private: true }))],
    privateWork: {
      repositories: shown.length,
      named: named.length,
      commits: sum("commits"),
      prsMerged: sum("prsMerged"),
      reviews: sum("reviews"),
    },
  };
}
