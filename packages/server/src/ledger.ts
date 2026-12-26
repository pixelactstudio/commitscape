import { AsyncLocalStorage } from "node:async_hooks";
import type { SQL } from "drizzle-orm";
import type { Db } from "./db/client";

type Read = { at: number; whole: string };

export type Effect = (request: Request) => void;

/** What an answer was made from while it was made: the rows it read, how long what it was told holds, whether it changed anything, and what is to be done each time it is given. */
export class Ledger {
  readonly reads = new Map<string, Read>();
  readonly effects: Effect[] = [];
  until = Number.POSITIVE_INFINITY;
  spoiled = false;
  wrote = false;
  open = 0;
  heldAt = 0;
  about: { repos: readonly string[]; indexes: readonly number[] } | null = null;
}

const COLUMN_OF: Record<string, string> = {
  user: "id",
  session: "user_id",
  account: "user_id",
  verification: "id",
  repositories: "id",
  repo_names: "id",
  builds: "repo_id",
  shares: "id",
  repo_people: "repo_id",
  profiles: "login",
  surviving: "repo_id",
  repo_ages: "repo_id",
  pull_requests: "repo_id",
  pull_closes: "repo_id",
  issues: "repo_id",
  review_comments: "repo_id",
  github_releases: "repo_id",
  pull_reviews: "repo_id",
  people: "login",
  person_settings: "user_id",
  proofs: "id",
  copies: "id",
  kept_packs: "pack",
  copy_packs: "copy_id",
  copy_repositories: "copy_id",
  closings: "key",
  lent_tokens: "repo_id",
  api_tokens: "user_id",
  gathered: "repo_id",
  repo_events: "repo_id",
  private_work: "login",
  user_repositories: "user_id",
  person_homes: "user_id",
  done_needs: "user_id",
  person_days: "login",
  repo_git: "repo_id",
  repo_blobs: "repo_id",
  repo_branches: "repo_id",
  repo_branch_details: "repo_id",
  repo_tags: "repo_id",
  repo_states: "repo_id",
  stored_indexes: "id",
  vitals_weeks: "repo_id",
  digest_hooks: "repo_id",
};

const WITH_THEIR_INDEX = [
  "index_commits",
  "index_commit_lines",
  "index_days",
  "index_files",
  "index_file_paths",
  "index_folders",
  "index_persons",
  "index_people",
  "index_head_files",
];

const ON_THEIR_OWN_CLOCK = ["access", "github_cache", "rate_limits"];

/** How the changes to every table are told apart: by the column a trigger names them by, with their Stored Index, or not at all for those whose rows say themselves how long they hold. */
export const NOTED = {
  by: COLUMN_OF,
  withIndex: WITH_THEIR_INDEX,
  ownClock: ON_THEIR_OWN_CLOCK,
} as const;

const TABLE = new RegExp(
  `\\b(${[...Object.keys(COLUMN_OF), ...WITH_THEIR_INDEX].join("|")})\\b`,
  "g",
);
const WRITTEN = /\b(?:insert\s+into|update|delete\s+from)\s+(?:only\s+)?"?([a-z_]+)"?/gi;
const NOT_PLAIN =
  /\b(?:or|not|case|union|except|intersect|exists|any|all|with|over|filter|using|natural)\b|\bselect\b[\s\S]*\bselect\b/i;
const PAIR = /"(\w+)"\."(\w+)" = "(\w+)"\."(\w+)"/g;
const ALIASED =
  /\b(?:from|join) "(\w+)" (?:as )?(?:"|(?!(?:where|left|inner|right|full|cross|join|on|limit|order|group|offset|for)\b)\w)/i;
const PLANS_KEPT = 5000;
const CHANGES_KEPT = 200_000;

type Plan = {
  writes: boolean;
  reads: { table: string; params: number[] | null }[];
};

const plans = new Map<string, Plan>();
const changes = new Map<string, number>();
const current = new AsyncLocalStorage<Ledger>();

let clock = 1;
let floor = 1;
let hears = false;

const noteOf = (table: string, key: string | null) => (key === null ? table : `${table}\n${key}`);

const watchers = new Map<string, (key: string) => void>();

/** Calls `on` with the key of each row of a table heard to change, until the returned function is called; changes too many to name are left out. */
export function watchRows(table: string, on: (key: string) => void): () => void {
  watchers.set(table, on);
  return () => void watchers.delete(table);
}

/** Says that changes to the tables are heard from now on, or no longer are; whatever was made before is not held to be right any more. */
export function hearing(on: boolean): void {
  hears = on;
  clock += 1;
  floor = clock;
  changes.clear();
}

/** Whether changes to the tables are heard as they are made, without which no answer may be kept. */
export const isHearing = (): boolean => hears;

/** Takes in one change as Postgres announces it: a table, and the key of the rows that changed unless they were many. */
export function heardChange(payload: string): void {
  clock += 1;
  if (changes.size >= CHANGES_KEPT) {
    changes.clear();
    floor = clock;
  }
  const at = payload.indexOf("\n");
  if (at < 0) {
    changes.set(payload, clock);
    changes.set(`${payload}\n`, clock);
    return;
  }
  changes.set(payload.slice(0, at), clock);
  changes.set(payload, clock);
  watchers.get(payload.slice(0, at))?.(payload.slice(at + 1));
}

/** Whether everything an answer was made from is still as it was. */
export function holds(ledger: Ledger): boolean {
  if (!hears || ledger.spoiled || ledger.until <= Date.now()) return false;
  if (ledger.heldAt === clock) return true;
  for (const [note, { at, whole }] of ledger.reads)
    if (at < floor || (changes.get(note) ?? 0) > at || (changes.get(whole) ?? 0) > at) return false;
  ledger.heldAt = clock;
  return true;
}

/** Whether the rows of a table under one key are still as they were at `since`; never while changes are not heard. */
export const stillAs = (table: string, key: string, since: number): boolean =>
  hears &&
  since >= floor &&
  (changes.get(noteOf(table, key)) ?? 0) <= since &&
  (changes.get(`${table}\n`) ?? 0) <= since;

/** A ledger as it is now, to keep beside a finished answer: what work still running writes down later is not in it. */
export function sealed(from: Ledger): Ledger {
  const own = new Ledger();
  for (const [note, read] of from.reads) own.reads.set(note, read);
  own.effects.push(...from.effects);
  own.until = from.until;
  own.spoiled = from.spoiled || from.open > 0;
  return own;
}

function noteOn(ledger: Ledger, table: string, key: string | null, at = clock): void {
  const note = noteOf(table, key);
  const had = ledger.reads.get(note);
  if (!had || had.at > at) ledger.reads.set(note, { at, whole: `${table}\n` });
}

/** The ledger of the answer being made, if one is. */
export const ledger = (): Ledger | undefined => current.getStore();

/** Notes that the answer being made rests on the rows of a table under one key, or on the whole table; as they were at `since` when given. */
export function restsOn(table: string, key: string | null, since?: number): void {
  const on = current.getStore();
  if (on) noteOn(on, table, key, since);
}

/** The moment now, to give `restsOn` when only the rows read say what they rest on. */
export const moment = (): number => clock;

/** Notes that the answer being made holds until a time in milliseconds at most. */
export function holdsUntil(ms: number): void {
  const on = current.getStore();
  if (on && ms < on.until) on.until = ms;
}

/** Notes that the answer being made is not to be given again: something failed, or came too late for it. */
export function notAgain(): void {
  const on = current.getStore();
  if (on) on.spoiled = true;
}

/** Does something now, and again with each later request that is given the kept answer. */
export function eachTime(request: Request, effect: Effect): void {
  current.getStore()?.effects.push(effect);
  effect(request);
}

/** Adds what one answer was made from to the answer being made with it. */
export function takesIn(from: Ledger): void {
  const on = current.getStore();
  if (!on || on === from) return;
  for (const [note, read] of from.reads) {
    const had = on.reads.get(note);
    if (!had || had.at > read.at) on.reads.set(note, read);
  }
  on.effects.push(...from.effects);
  on.until = Math.min(on.until, from.until);
  on.spoiled ||= from.spoiled || from.open > 0;
  on.wrote ||= from.wrote;
}

/** Runs work whose reads are written down in a ledger. */
export const within = <T>(ledger: Ledger, run: () => T): T => current.run(ledger, run);

/** Runs work the answer being made does not rest on: a note of a visit, or a question whose answer says itself how long it holds. */
export const aside = <T>(run: () => PromiseLike<T>): Promise<T> =>
  current.run(new Ledger(), async () => await run());

/** Runs work that reads only what concerns some repositories and Stored Indexes, however it asks for it, so only changes to those count. */
export async function about<T>(
  repos: readonly string[],
  indexes: readonly (number | null)[],
  run: () => PromiseLike<T>,
): Promise<T> {
  const on = current.getStore();
  if (!on) return run();
  const own = new Ledger();
  own.about = { repos, indexes: indexes.filter((si) => si !== null) };
  own.wrote = on.wrote;
  try {
    return await current.run(own, async () => await run());
  } finally {
    takesIn(own);
  }
}

/** A database to ask in SQL of one's own about some repositories, whose Stored Indexes are named when the question goes on after the repositories' rows were read; only changes to those count for the answer. */
export const scoped = (
  db: Pick<Db, "execute">,
  repos: readonly string[],
  indexes: readonly (number | null)[] = [],
): { execute: (query: SQL) => Promise<unknown> } => ({
  execute: (query) => about(repos, indexes, () => db.execute(query)),
});

function boundTo(text: string): Map<string, number[]> {
  const bound = new Map<string, number[]>();
  const from = text.search(/\bfrom\b/i);
  const where = text.search(/\bwhere\b/i);
  if (from < 0 || where < from || NOT_PLAIN.test(text) || ALIASED.test(text)) return bound;
  const said = text.slice(where).split(/\b(?:group by|order by|limit|offset|for)\b/i)[0] ?? "";
  for (const m of said.matchAll(/("\w+"\."\w+") = \$(\d+)/g))
    bound.set(m[1] ?? "", [Number(m[2]) - 1]);
  for (const m of said.matchAll(/("\w+"\."\w+") in \((\$\d+(?:, \$\d+)*)\)/g))
    bound.set(
      m[1] ?? "",
      (m[2] ?? "").split(", ").map((p) => Number(p.slice(1)) - 1),
    );
  const pairs = [...text.slice(from).matchAll(PAIR)].map(
    ([, a, b, c, d]) => [`"${a}"."${b}"`, `"${c}"."${d}"`] as const,
  );
  for (let changed = true; changed;) {
    changed = false;
    for (const [a, b] of [...pairs, ...pairs.map(([x, y]) => [y, x] as const)]) {
      const known = bound.get(a);
      if (!known || bound.has(b)) continue;
      bound.set(b, known);
      changed = true;
    }
  }
  return bound;
}

/** What a query reads and whether it changes anything, from its words: each table, and which of its params name the rows, when the query is plain enough to say so. */
export function planOf(text: string): Plan {
  const had = plans.get(text);
  if (had) return had;
  const writes = [...text.matchAll(WRITTEN)].some(([, table = ""]) => {
    const name = table.toLowerCase();
    return Object.hasOwn(COLUMN_OF, name) || WITH_THEIR_INDEX.includes(name);
  });
  const bound = boundTo(text);
  const reads = [...new Set(text.match(TABLE) ?? [])].map((table) => ({
    table,
    params:
      bound.get(
        `"${table}"."${WITH_THEIR_INDEX.includes(table) ? "si" : (COLUMN_OF[table] ?? "")}"`,
      ) ?? null,
  }));
  const plan = { writes, reads };
  if (plans.size >= PLANS_KEPT) plans.clear();
  plans.set(text, plan);
  return plan;
}

const MANY = 200;

/** Writes down what a query reads on the ledger of the answer being made; the Site's database client calls it with every query. */
export function noteQuery(text: string, params: readonly unknown[]): void {
  const on = current.getStore();
  if (!on) return;
  const plan = planOf(text);
  if (plan.writes) on.wrote = true;
  for (const { table, params: at } of plan.reads) {
    const own = WITH_THEIR_INDEX.includes(table) ? "stored_indexes" : table;
    const told = on.about && tellsApart(own, on.about);
    const keys = told || at?.map((i) => params[i]);
    if (!keys || keys.length > MANY) noteOn(on, own, null);
    else for (const key of keys) noteOn(on, own, String(key));
  }
}

function tellsApart(
  table: string,
  about: NonNullable<Ledger["about"]>,
): readonly (string | number)[] | null {
  if (table === "stored_indexes") return about.indexes;
  return table === "repositories" || COLUMN_OF[table] === "repo_id" ? about.repos : null;
}
