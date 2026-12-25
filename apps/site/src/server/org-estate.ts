import "@tanstack/react-start/server-only";
import {
  aside,
  keepAnswers,
  keptAnswers,
  notAgain,
  now,
  sha256,
  type Db,
} from "@commitscape/server";
import { apiOf } from "./github";
import { graphql, type GraphQL } from "./graphql";
import { SiteError } from "./http";
import { allow, ORG_LIMIT } from "./limits";
import type { Deps } from "./repos";

export const ESTATE_TTL = 6 * 3600;
export const ESTATE_LIST_TTL = 600;
const KEPT_AS = "5";
export const ESTATE_PAGES = 10;
export const ESTATE_PAGE = 100;
export const ESTATE_BATCH = 5;
export const ESTATE_BATCH_SHORT = 12;
export const ESTATE_MONTHS = 12;
export const ESTATE_BUDGET_MS = 4_500;
const AT_ONCE = 12;
const MANY = 60;
const AT_ONCE_OF_MANY = 4;
const UNFINISHED_FOR = 5_000;
const DAY = 86_400;
const RECENT_DAYS = 90;
const RESERVE_SHARE = 0.1;
const RESERVE_FLOOR = 100;
const MONTH_VARS = Array.from({ length: ESTATE_MONTHS }, (_, i) => `$s${i}`);

export type AccountKind = "organization" | "user";

export type Actor = { login: string | null; name: string };

export type EstateRepo = {
  id: string;
  githubId: number | null;
  full: string;
  name: string;
  private: boolean;
  archived: boolean;
  description: string | null;
  pushedAt: number | null;
  sizeKb: number | null;
  stars: number;
  pulls: number;
  issues: number;
  license: string | null;
  language: string | null;
  languages: { name: string; bytes: number }[];
  shown: boolean;
  commits90: number | null;
  months: number[] | null;
  people: (Actor & { commits: number })[];
  last: (Actor & { at: number }) | null;
  lastAt: number | null;
  bot: { name: string; commits: number } | null;
};

export type Estate =
  | { state: "sign_in" }
  | { state: "not_found" }
  | { state: "reading"; total: number; done: number }
  | {
      state: "ok";
      kind: AccountKind;
      mine: boolean;
      more: boolean;
      total: number;
      done: number;
      repos: EstateRepo[];
      at: number;
      stopped: { resetAt: number } | null;
    };

export type Asking = { userId: string; token: string };

type Cost = { cost: number; remaining: number; limit: number; resetAt: string };

type ListAnswer = {
  repositoryOwner: {
    __typename: string;
    repositories: {
      totalCount: number;
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: ({
        id: string;
        databaseId: number | null;
        nameWithOwner: string;
        isPrivate: boolean;
        isArchived: boolean;
        pushedAt: string | null;
      } | null)[];
    };
  } | null;
  viewer: { login: string };
  rateLimit?: Cost;
};

type Authored = { author: { name: string | null; user: { login: string } | null } | null };

type History = { totalCount: number };

type Target = {
  last?: { nodes: (Authored & { committedDate: string })[] };
  recent?: { totalCount: number; nodes: Authored[] };
  [month: `m${number}`]: History | undefined;
};

type RepoNode = {
  id: string;
  databaseId: number | null;
  isEmpty: boolean;
  nameWithOwner: string;
  isPrivate: boolean;
  isArchived: boolean;
  description: string | null;
  pushedAt: string | null;
  diskUsage: number | null;
  stargazerCount: number;
  primaryLanguage: { name: string } | null;
  licenseInfo: { spdxId: string | null } | null;
  languages: { edges: { size: number; node: { name: string } }[] } | null;
  pullRequests: { totalCount: number };
  issues: { totalCount: number };
  defaultBranchRef: { target: Target | null } | null;
};

type DetailAnswer = { nodes: (RepoNode | null)[]; rateLimit?: Cost };

const LIST = `query EstateList($login: String!, $after: String) {
  repositoryOwner(login: $login) {
    __typename
    repositories(first: ${ESTATE_PAGE}, after: $after, orderBy: {field: PUSHED_AT, direction: DESC}, ownerAffiliations: OWNER) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes { id databaseId nameWithOwner isPrivate isArchived pushedAt }
    }
  }
  viewer { login }
  rateLimit { cost remaining limit resetAt }
}`;

const actor = "author { name user { login } }";

export type Tier = "full" | "months" | "light";

const SINCE_VARS = ["$since: GitTimestamp!"];

function detailQuery(tier: Tier): string {
  const vars = [
    "$ids: [ID!]!",
    ...(tier === "full" ? SINCE_VARS : []),
    ...(tier === "light" ? [] : MONTH_VARS.map((v) => `${v}: GitTimestamp!`)),
  ].join(", ");
  const history = [
    `last: history(first: 1) { nodes { committedDate ${actor} } }`,
    ...(tier === "full"
      ? [`recent: history(first: 100, since: $since) { totalCount nodes { ${actor} } }`]
      : []),
    ...(tier === "light"
      ? []
      : MONTH_VARS.map(
          (v, i) =>
            `m${i}: history(first: 1, since: ${v}${i < ESTATE_MONTHS - 1 ? `, until: ${MONTH_VARS[i + 1]}` : ""}) { totalCount }`,
        )),
  ].join("\n        ");
  return `query EstateDetail(${vars}) {
  nodes(ids: $ids) {
    ... on Repository {
      id databaseId nameWithOwner isPrivate isArchived isEmpty description pushedAt diskUsage stargazerCount
      primaryLanguage { name }
      licenseInfo { spdxId }
      languages(first: 6, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name } } }
      pullRequests(states: OPEN) { totalCount }
      issues(states: OPEN) { totalCount }
      defaultBranchRef { target { ... on Commit {
        ${history}
      } } }
    }
  }
  rateLimit { cost remaining limit resetAt }
}`;
}

const DETAIL: Record<Tier, string> = {
  full: detailQuery("full"),
  months: detailQuery("months"),
  light: detailQuery("light"),
};

/** How much of a repository's history is worth asking for: a push to the default branch is a push, so one with none in the last 90 days has no change in them, and one with none in a year none in twelve months; those are not asked about at all. */
export function tierOf(pushedAt: number | null, at: number): Tier {
  if (pushedAt === null) return "light";
  const ago = at - pushedAt;
  return ago <= RECENT_DAYS * DAY ? "full" : ago <= 366 * DAY ? "months" : "light";
}

const allowance = new Map<string, { remaining: number; limit: number; resetAt: number }>();

function noted(userId: string, c: Cost | undefined) {
  if (!c) return 0;
  const resetAt = Math.floor(Date.parse(c.resetAt) / 1000);
  allowance.set(userId, {
    remaining: c.remaining,
    limit: c.limit,
    resetAt: Number.isFinite(resetAt) ? resetAt : now() + 3600,
  });
  if (allowance.size > 500) allowance.delete(allowance.keys().next().value as string);
  return c.cost;
}

/** When the allowance of this reader's GitHub token is below what is kept back for their other pages, and when it refills. */
export function lowAllowance(userId: string): { resetAt: number } | null {
  const seen = allowance.get(userId);
  if (!seen || seen.resetAt <= now()) return null;
  const reserve = Math.max(RESERVE_FLOOR, Math.floor(seen.limit * RESERVE_SHARE));
  return seen.remaining < reserve ? { resetAt: seen.resetAt } : null;
}

/** Forgets what was seen of every reader's allowance. */
export function forgetAllowance(): void {
  allowance.clear();
}

/** The first moment of each of the last twelve calendar months, oldest first, in UTC seconds. */
export function monthStarts(at: number): number[] {
  const d = new Date(at * 1000);
  return Array.from({ length: ESTATE_MONTHS }, (_, i) => {
    const back = ESTATE_MONTHS - 1 - i;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back, 1) / 1000;
  });
}

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

const unix = (text: string | null | undefined) => {
  const at = text ? Date.parse(text) : Number.NaN;
  return Number.isFinite(at) ? Math.floor(at / 1000) : null;
};

const isBot = (a: Actor) => /\[bot\]$/i.test(a.login ?? "") || /\[bot\]$/i.test(a.name);

const actorOf = (c: Authored["author"]): Actor | null =>
  c ? { login: c.user?.login ?? null, name: c.name ?? c.user?.login ?? "" } : null;

/** Whose commits a list of authors is made of, bots left out, most commits first. */
export function peopleOf(nodes: readonly Authored[]): (Actor & { commits: number })[] {
  const by = new Map<string, Actor & { commits: number }>();
  for (const n of nodes) {
    const who = actorOf(n.author);
    if (!who || !who.name || isBot(who)) continue;
    const key = (who.login ?? who.name).toLowerCase();
    const known = by.get(key);
    if (known) known.commits++;
    else by.set(key, { ...who, commits: 1 });
  }
  return [...by.values()].sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name));
}

const BOT_COMMITS = 3;

const botName = (a: Actor) => (a.login ?? a.name).replace(/\[bot\]$/i, "");

/** The bot that changed a repository most in its newest commits, when it did so three times or more. */
export function botOf(nodes: readonly Authored[]): { name: string; commits: number } | null {
  const by = new Map<string, { name: string; commits: number }>();
  for (const n of nodes) {
    const who = actorOf(n.author);
    if (!who || !who.name || !isBot(who)) continue;
    const name = botName(who);
    const known = by.get(name.toLowerCase());
    if (known) known.commits++;
    else by.set(name.toLowerCase(), { name, commits: 1 });
  }
  const top = [...by.values()].sort(
    (a, b) => b.commits - a.commits || a.name.localeCompare(b.name),
  )[0];
  return top && top.commits >= BOT_COMMITS ? top : null;
}

const licenseOf = (info: RepoNode["licenseInfo"]) =>
  info?.spdxId && info.spdxId !== "NOASSERTION" ? info.spdxId : null;

/** One repository as GitHub described it, or what is known of it when GitHub showed no history. */
export function repoOf(node: RepoNode, tier: Tier = "full"): EstateRepo {
  const target = node.defaultBranchRef?.target ?? null;
  const empty = node.isEmpty === true;
  const counted = tier === "light" || target?.m0 !== undefined;
  const shown = empty || (!!target && (tier !== "full" || !!target.recent) && counted);
  const last = target?.last?.nodes[0];
  const lastBy = last ? actorOf(last.author) : null;
  const lastAt = unix(last?.committedDate);
  return {
    id: node.id,
    githubId: node.databaseId,
    full: node.nameWithOwner,
    name: node.nameWithOwner.split("/")[1] ?? node.nameWithOwner,
    private: node.isPrivate,
    archived: node.isArchived,
    description: node.description || null,
    pushedAt: unix(node.pushedAt),
    sizeKb: node.diskUsage,
    stars: node.stargazerCount,
    pulls: node.pullRequests.totalCount,
    issues: node.issues.totalCount,
    license: licenseOf(node.licenseInfo),
    language: node.primaryLanguage?.name ?? null,
    languages: (node.languages?.edges ?? []).map((e) => ({ name: e.node.name, bytes: e.size })),
    shown,
    commits90: shown ? (target?.recent?.totalCount ?? 0) : null,
    months: shown
      ? Array.from({ length: ESTATE_MONTHS }, (_, i) => target?.[`m${i}`]?.totalCount ?? 0)
      : null,
    people: shown ? peopleOf(target?.recent?.nodes ?? []) : [],
    last: lastBy && lastAt !== null && !isBot(lastBy) ? { ...lastBy, at: lastAt } : null,
    lastAt,
    bot: shown ? botOf(target?.recent?.nodes ?? []) : null,
  };
}

const keyOf = (scope: string, ...parts: string[]) =>
  sha256(["estate", KEPT_AS, scope, ...parts].join("\n"));

const listKey = (scope: string, owner: string, after: string | null) =>
  keyOf(scope, "list", owner.toLowerCase(), after ?? "");

function gqlOf(deps: Deps, as: Asking): GraphQL {
  return { api: apiOf(deps.github), token: as.token, fetcher: deps.github.fetcher, patient: true };
}

function stub(n: Named): EstateRepo {
  return {
    id: n.id,
    githubId: n.githubId,
    full: n.full,
    name: n.full.split("/")[1] ?? n.full,
    private: n.private,
    archived: n.archived,
    description: null,
    pushedAt: null,
    sizeKb: null,
    stars: 0,
    pulls: 0,
    issues: 0,
    license: null,
    language: null,
    languages: [],
    shown: false,
    commits90: null,
    months: null,
    people: [],
    last: null,
    lastAt: null,
    bot: null,
  };
}

type Named = {
  id: string;
  githubId: number | null;
  pushedAt: number | null;
  full: string;
  private: boolean;
  archived: boolean;
};

type Listed = {
  kind: AccountKind;
  mine: boolean;
  total: number;
  more: boolean;
  ids: Named[];
};

async function listAll(
  deps: Deps,
  as: Asking,
  owner: string,
  scope: string,
  ask = true,
): Promise<Listed | "not_found" | null> {
  const gh = gqlOf(deps, as);
  const ids: Named[] = [];
  let after: string | null = null;
  let head: Omit<Listed, "ids" | "more"> | null = null;
  for (let page = 0; page < ESTATE_PAGES; page++) {
    const key = listKey(scope, owner, after);
    const [kept] = [...(await keptAnswers<ListAnswer>(deps.db, [key])).values()];
    if (!kept && !ask) return null;
    const data: ListAnswer =
      kept ?? (await graphql<ListAnswer>(gh, LIST, { login: owner, after }, 0));
    if (!kept) {
      noted(as.userId, data.rateLimit);
      await keepAnswers(deps.db, [{ key, body: data }], ESTATE_LIST_TTL);
    }
    const found = data.repositoryOwner;
    if (!found) return "not_found";
    head ??= {
      kind: found.__typename === "Organization" ? "organization" : "user",
      mine:
        found.__typename !== "Organization" &&
        data.viewer.login.toLowerCase() === owner.toLowerCase(),
      total: found.repositories.totalCount,
    };
    for (const n of found.repositories.nodes)
      if (n)
        ids.push({
          id: n.id,
          githubId: n.databaseId,
          pushedAt: unix(n.pushedAt),
          full: n.nameWithOwner,
          private: n.isPrivate,
          archived: n.isArchived,
        });
    const next = found.repositories.pageInfo;
    if (!next.hasNextPage || !next.endCursor)
      return { ...head, total: ids.length, more: false, ids };
    after = next.endCursor;
  }
  return { ...(head as NonNullable<typeof head>), more: true, ids };
}

async function detailOf(
  deps: Deps,
  as: Asking,
  batch: readonly Named[],
  at: number,
  tier: Tier,
): Promise<EstateRepo[]> {
  const starts = monthStarts(at);
  const since = Math.floor(at / DAY) * DAY - RECENT_DAYS * DAY;
  const vars = {
    ids: batch.map((b) => b.id),
    ...(tier === "full" ? { since: iso(since) } : {}),
    ...(tier === "light" ? {} : Object.fromEntries(starts.map((s, i) => [`s${i}`, iso(s)]))),
  };
  try {
    const gh: GraphQL = { ...gqlOf(deps, as), later: true };
    const data = await graphql<DetailAnswer>(gh, DETAIL[tier], vars, 0);
    noted(as.userId, data.rateLimit);
    return batch.map((b, i) => {
      const node = data.nodes[i];
      return node ? repoOf(node, tier) : stub(b);
    });
  } catch (e) {
    const status = e instanceof SiteError ? e.status : 0;
    if (batch.length > 1 && (status === 502 || status === 504)) {
      const half = Math.ceil(batch.length / 2);
      const parts = await Promise.all([
        detailOf(deps, as, batch.slice(0, half), at, tier),
        detailOf(deps, as, batch.slice(half), at, tier),
      ]);
      return parts.flat();
    }
    if (batch.length === 1 && (status === 502 || status === 504)) return batch.map(stub);
    throw e;
  }
}

const chunks = <T>(list: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );

type Known = { scope: string; day: string; listed: Listed; whole: string };

function known(as: Asking, owner: string, at: number, listed: Listed): Known {
  const scope = `user:${as.userId}`;
  const day = String(Math.floor(at / DAY));
  const shape = sha256(
    listed.ids.map((n) => `${n.id}:${n.private ? 1 : 0}${n.archived ? 1 : 0}`).join(","),
  );
  return { scope, day, listed, whole: keyOf(scope, "all", owner.toLowerCase(), day, shape) };
}

const listScope = (as: Asking, at: number) => `user:${as.userId}\n${Math.floor(at / DAY)}`;

async function wholeOf(
  deps: Deps,
  as: Asking,
  owner: string,
  at: number,
): Promise<Estate | undefined> {
  const listed = await listAll(deps, as, owner, listScope(as, at), false);
  if (!listed) return undefined;
  if (listed === "not_found") return { state: "not_found" };
  const { whole } = known(as, owner, at, listed);
  return (await keptAnswers<Estate>(deps.db, [whole])).get(whole);
}

type Far = Extract<Estate, { state: "reading" }>;
type Job = { answer: Promise<Estate>; far: Far };

const jobs = new WeakMap<Db, Map<string, Job>>();

function jobOf(deps: Deps, as: Asking, owner: string, at: number): Job {
  const mine = jobs.get(deps.db) ?? new Map<string, Job>();
  jobs.set(deps.db, mine);
  const key = [as.userId, as.token, owner.toLowerCase()].join("\n");
  const running = mine.get(key);
  if (running) return running;
  const far: Far = { state: "reading", total: 0, done: 0 };
  const job = { answer: aside(() => readAll(deps, as, owner, at, far)), far };
  mine.set(key, job);
  const forget = () => void mine.delete(key);
  const heard = () => setTimeout(forget, UNFINISHED_FOR).unref();
  job.answer.then((e) => (e.state === "ok" && !e.stopped ? forget() : heard()), heard);
  return job;
}

/** Every repository of an account as GitHub alone describes it, for the signed-in reader's own token: its size, languages, stars, open pull requests and issues, its last push and change, and its commits on the default branch over twelve calendar months and the last ninety days with who made them. It is read once behind whoever asks: a call waits `budgetMs` for it at most, then says how far it is, `total` being 0 until the list is there; a reading that could not finish says so to everyone who asks within five seconds, then is tried again. The list is asked for again every ten minutes (a repository that left it, or turned private or public, is seen then), the details are kept for this reader for six hours, and the reading stops kindly while the reader's GitHub allowance is below what is kept back for their other pages. */
export async function readEstate(
  deps: Deps,
  as: Asking,
  owner: string,
  budgetMs = ESTATE_BUDGET_MS,
  at = now(),
): Promise<Estate> {
  const there = await wholeOf(deps, as, owner, at);
  if (there) return there;
  notAgain();
  const { answer, far } = jobOf(deps, as, owner, at);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Estate>((go) => {
    timer = setTimeout(() => go({ ...far }), budgetMs);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

async function readAll(
  deps: Deps,
  as: Asking,
  owner: string,
  at: number,
  far: Far,
): Promise<Estate> {
  const reader = `user:${as.userId}`;
  const first = listKey(listScope(as, at), owner, null);
  if (
    (await keptAnswers(deps.db, [first])).size === 0 &&
    !(await allow(deps.db, ORG_LIMIT, reader))
  )
    throw new SiteError(429, "You have asked for many organisations this hour. Try again later.");
  let found: Listed | "not_found" | null;
  try {
    found = await listAll(deps, as, owner, listScope(as, at));
  } catch (e) {
    if (e instanceof SiteError && e.detail.reason === "token_lost") return { state: "sign_in" };
    throw e;
  }
  if (!found || found === "not_found") return { state: "not_found" };
  far.total = found.ids.length;
  return detailsOf(deps, as, known(as, owner, at, found), at, far);
}

async function detailsOf(
  deps: Deps,
  as: Asking,
  { scope, day, listed, whole }: Known,
  at: number,
  far: Far,
): Promise<Estate> {
  const flags = new Map(listed.ids.map((n) => [n.id, n]));
  const tiers: Tier[] = ["full", "months", "light"];
  const batches = tiers.flatMap((tier) =>
    chunks(
      listed.ids.filter((n) => tierOf(n.pushedAt, at) === tier),
      tier === "light" ? ESTATE_BATCH_SHORT : ESTATE_BATCH,
    ).map((ids) => ({ tier, ids })),
  );
  const keys = batches.map((b) =>
    keyOf(scope, "detail", day, b.tier, b.ids.map((x) => x.id).join(",")),
  );
  const kept = await keptAnswers<EstateRepo[]>(deps.db, keys);
  const found = new Map<number, EstateRepo[]>();
  batches.forEach((_, i) => {
    const there = kept.get(keys[i]!);
    if (there) found.set(i, there);
  });
  const count = () => [...found.values()].reduce((n, rows) => n + rows.length, 0);
  far.done = count();
  let stopped: { resetAt: number } | null = null;
  const todo = batches.map((_, i) => i).filter((i) => !found.has(i));
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      stopped = lowAllowance(as.userId);
      if (stopped) return;
      const i = todo[next++]!;
      let rows: EstateRepo[];
      try {
        rows = await detailOf(deps, as, batches[i]!.ids, at, batches[i]!.tier);
      } catch (e) {
        if (e instanceof SiteError && e.status === 503) {
          stopped = { resetAt: allowance.get(as.userId)?.resetAt ?? now() + 300 };
          return;
        }
        throw e;
      }
      found.set(i, rows);
      far.done = count();
      await keepAnswers(deps.db, [{ key: keys[i]!, body: rows }], ESTATE_TTL);
    }
  };
  try {
    const workers = todo.length > MANY ? AT_ONCE_OF_MANY : AT_ONCE;
    await Promise.all(Array.from({ length: Math.min(workers, todo.length) }, worker));
  } catch (e) {
    if (e instanceof SiteError && e.detail.reason === "token_lost") return { state: "sign_in" };
    throw e;
  }
  const repos = batches
    .flatMap((_, i) => found.get(i) ?? [])
    .map((r) => {
      const listedAs = flags.get(r.id);
      return listedAs ? { ...r, private: listedAs.private, archived: listedAs.archived } : r;
    });
  const complete = repos.length === listed.ids.length;
  const result: Estate = {
    state: "ok",
    kind: listed.kind,
    mine: listed.mine,
    more: listed.more,
    total: listed.ids.length,
    done: repos.length,
    repos,
    at,
    stopped: complete ? null : stopped,
  };
  if (complete) await keepAnswers(deps.db, [{ key: whole, body: result }], ESTATE_TTL);
  return result;
}
