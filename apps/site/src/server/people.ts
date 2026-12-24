import "@tanstack/react-start/server-only";
import { and, eq, inArray, or } from "drizzle-orm";
import type { PrivateShow } from "@commitscape/data";
import { schema, type Db } from "@commitscape/server";
import type { Deps } from "./repos";

const { indexPeople, people } = schema;

/** Whether any name an account goes by is a Bot's: GitHub ends those of its apps in [bot]. */
export const isBot = (...names: (string | null | undefined)[]): boolean =>
  names.some((name) => /(?:\[bot\]|-bot)$/i.test(name?.trim() ?? ""));

/** The people of a Stored Index that are Bots, by their number in it. */
export async function botsOf(db: Db, indexId: number | null): Promise<Set<number>> {
  if (indexId === null) return new Set();
  const rows = await db
    .selectDistinct({ person: indexPeople.person })
    .from(indexPeople)
    .where(and(eq(indexPeople.si, indexId), eq(indexPeople.bot, true)));
  return new Set(rows.flatMap((r) => (r.person === null ? [] : [r.person])));
}

/** The logins that chose to stay out of comparisons, from a list. */
export async function hiddenAmong(deps: Pick<Deps, "db">, logins: string[]): Promise<Set<string>> {
  const lower = [...new Set(logins.map((l) => l.toLowerCase()))];
  if (lower.length === 0) return new Set();
  const rows = await deps.db
    .select({ login: people.login })
    .from(people)
    .where(and(inArray(people.login, lower), eq(people.hidden, true)));
  return new Set(rows.map((r) => r.login));
}

/** Whether one login chose to stay out of comparisons. */
export async function isHidden(deps: Pick<Deps, "db">, login: string): Promise<boolean> {
  return (await hiddenAmong(deps, [login])).has(login.toLowerCase());
}

export type Choices = {
  hidden: boolean;
  privateShow: PrivateShow;
  versus: boolean;
  listed: boolean;
  showLocation: boolean;
};

const chosen = (row: typeof people.$inferSelect | undefined): Choices => ({
  hidden: row?.hidden ?? false,
  privateShow:
    row?.namePrivate && row.privateShow === "hidden" ? "named" : (row?.privateShow ?? "hidden"),
  versus: row?.versus ?? true,
  listed: row?.listed ?? true,
  showLocation: row?.showLocation ?? true,
});

/** Keeps what a person chose others to see of them: nothing at all, their private work left out, counted or named, a Versus with them, their place in lists of people, and where they live. */
export async function saveChoices(
  deps: Pick<Deps, "db">,
  userId: string,
  login: string,
  change: Partial<Choices>,
): Promise<Choices> {
  const set = {
    userId,
    updatedAt: Math.floor(Date.now() / 1000),
    ...(change.hidden === undefined ? {} : { hidden: change.hidden }),
    ...(change.privateShow === undefined
      ? {}
      : { privateShow: change.privateShow, namePrivate: false }),
    ...(change.versus === undefined ? {} : { versus: change.versus }),
    ...(change.listed === undefined ? {} : { listed: change.listed }),
    ...(change.showLocation === undefined ? {} : { showLocation: change.showLocation }),
  };
  const [row] = await deps.db
    .insert(people)
    .values({ login: login.toLowerCase(), ...set })
    .onConflictDoUpdate({ target: people.login, set })
    .returning();
  return chosen(row);
}

/** What a person chose others to see of them. */
export async function choicesOf(deps: Pick<Deps, "db">, login: string): Promise<Choices> {
  const [row] = await deps.db.select().from(people).where(eq(people.login, login.toLowerCase()));
  return chosen(row);
}

/** What each of some people chose others to see of them, for those who chose anything, by lower case login. */
export async function choicesAmong(
  deps: Pick<Deps, "db">,
  logins: string[],
): Promise<Map<string, Choices>> {
  const lower = [...new Set(logins.map((l) => l.toLowerCase()))];
  if (lower.length === 0) return new Map();
  const rows = await deps.db.select().from(people).where(inArray(people.login, lower));
  return new Map(rows.map((r) => [r.login, chosen(r)]));
}

/** The logins among some that chose to stay out of lists of people. */
export async function unlistedAmong(
  deps: Pick<Deps, "db">,
  logins: string[],
): Promise<Set<string>> {
  const lower = [...new Set(logins.map((l) => l.toLowerCase()))];
  if (lower.length === 0) return new Set();
  const rows = await deps.db
    .select({ login: people.login })
    .from(people)
    .where(
      and(inArray(people.login, lower), or(eq(people.hidden, true), eq(people.listed, false))),
    );
  return new Set(rows.map((r) => r.login));
}
