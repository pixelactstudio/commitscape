import "@tanstack/react-start/server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  isGathering,
  key,
  worthALook,
  type Affiliation,
  type Dependencies,
  type Finding,
  type Holder,
  type Lookup,
  type Org,
  type OrgRow,
  type People,
  type PersonCommits,
  type Vitals,
  type Waiting,
  type WorthInput,
} from "@commitscape/data";
import { cachedGet, noteSeenClosed, now, repoId, schema } from "@commitscape/server";
import { apiOf } from "./github";
import { SiteError } from "./http";
import { allow, ORG_LIMIT } from "./limits";
import { reportEntry, requestBuild, type Deps, type Viewer } from "./repos";

export const ORG_TTL = 600;
export const ORG_PAGES = 10;
export const ORG_PAGE = 100;
export const ORG_PEOPLE = 50;
export const READ_ALL_MAX = 20;
const AT_ONCE = 8;

const VITALS_KEY = key("/api/vitals", {});
const PEOPLE_KEY = key("/api/people", { window: "90d" });
const YEAR_PEOPLE_KEY = key("/api/people", { window: "1y" });
const DEPS_KEY = key("/api/deps", {});
const AFFILIATION_KEY = key("/api/affiliation", {});

export const SIGN_IN_AGAIN = "Sign in again so commitscape can ask GitHub with your account.";

export type AccountKind = "organization" | "user";

export type OrgAnswer =
  | { state: "sign_in"; words: string }
  | { state: "not_found"; owner: string }
  | {
      state: "ok";
      org: Org;
      kind: AccountKind;
      mine: boolean;
      more: boolean;
      languages: Record<string, string | null>;
      building: string[];
      worth: Finding[] | null;
    };

export type ReadAll =
  | { state: "sign_in"; words: string }
  | { state: "not_found"; owner: string }
  | { state: "ok"; queued: string[]; connect: string[]; failed: string[]; limited: boolean };

export type MyOrgs =
  | { state: "sign_in"; words: string }
  | { state: "ok"; orgs: { login: string; avatar: string | null }[] };

export type Listed = {
  id?: number;
  name: string;
  full_name: string;
  private: boolean;
  archived: boolean;
  pushed_at: string | null;
  language?: string | null;
  description?: string | null;
  stargazers_count?: number;
};

type Asking = { userId: string; token: string };

export const signIn = { state: "sign_in", words: SIGN_IN_AGAIN } as const;

export async function askingOf(viewer: Viewer): Promise<Asking | null> {
  const s = await viewer.session();
  if (!s) return null;
  const token = await viewer.token().catch(() => null);
  return token ? { userId: s.userId, token } : null;
}

function getter(deps: Deps, as: Asking) {
  return <T>(path: string) =>
    cachedGet<T>(deps.db, {
      url: `${apiOf(deps.github)}${path}`,
      token: as.token,
      scope: `user:${as.userId}`,
      ttl: ORG_TTL,
      fetcher: deps.github.fetcher,
    });
}

function refused(status: number): void {
  if (status === 429)
    throw new SiteError(
      429,
      "GitHub's rate limit for your account is spent just now. Try again later.",
    );
  if (status >= 500)
    throw new SiteError(503, "GitHub could not be asked just now. Try again in a moment.");
}

export const unix = (iso: string | null | undefined) => {
  const at = iso ? Date.parse(iso) : Number.NaN;
  return Number.isFinite(at) ? Math.floor(at / 1000) : null;
};

export async function inTurn<T, R>(items: T[], each: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await each(items[i] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, worker));
  return out;
}

type Listing =
  | { state: "sign_in" }
  | { state: "not_found" }
  | { state: "ok"; kind: AccountKind; mine: boolean; repos: Listed[]; more: boolean };

/** The repositories GitHub lists for an account with the viewer's token: an organisation's, the viewer's own, or another user's, most recently pushed first, at most ten pages. */
export async function listing(deps: Deps, as: Asking, owner: string): Promise<Listing> {
  const get = getter(deps, as);
  const [account, me] = await Promise.all([
    get<{ type?: string; login?: string }>(`/users/${encodeURIComponent(owner)}`),
    get<{ login?: string }>("/user"),
  ]);
  if (account.status === 401 || me.status === 401) return { state: "sign_in" };
  refused(account.status);
  if (account.status === 404 || !account.body) return { state: "not_found" };
  const kind: AccountKind = account.body.type === "Organization" ? "organization" : "user";
  const mine =
    kind === "user" && !!me.body?.login && me.body.login.toLowerCase() === owner.toLowerCase();
  const base =
    kind === "organization"
      ? `/orgs/${encodeURIComponent(owner)}/repos?type=all&sort=pushed`
      : mine
        ? "/user/repos?affiliation=owner&sort=pushed"
        : `/users/${encodeURIComponent(owner)}/repos?type=owner&sort=pushed`;
  const repos: Listed[] = [];
  for (let page = 1; page <= ORG_PAGES; page++) {
    const answer = await get<Listed[]>(`${base}&per_page=${ORG_PAGE}&page=${page}`);
    if (answer.status === 401) return { state: "sign_in" };
    refused(answer.status);
    if (answer.status === 404) return { state: "not_found" };
    const found = Array.isArray(answer.body) ? answer.body : [];
    repos.push(...found);
    if (found.length < ORG_PAGE) return { state: "ok", kind, mine, repos, more: false };
  }
  return { state: "ok", kind, mine, repos, more: true };
}

function peopleOf(answer: unknown): PersonCommits[] {
  const rows = (answer as People | null)?.people ?? [];
  return rows.slice(0, ORG_PEOPLE).map((p) => ({ person: p.person, commits: p.commits }));
}

type Read = { row: OrgRow; worth: WorthInput | null };

function holderOf(answer: unknown): { holder: Holder | null; people: number } {
  const p = answer as People | null;
  if (!p || isGathering(p)) return { holder: null, people: 0 };
  const top = p.bus_factor?.people[0];
  const total = p.people.reduce((n, r) => n + r.commits, 0);
  const row = top ? p.people.find((r) => r.person.id === top.person.id) : undefined;
  return {
    holder:
      top && total > 0
        ? {
            name: top.person.name,
            state: row?.state ?? null,
            share: top.commits / total,
            last: row?.last_commit ?? null,
          }
        : null,
    people: p.basis?.people ?? p.people.length,
  };
}

function vulnerableOf(answer: unknown): WorthInput["vulnerable"] {
  const d = answer as Dependencies | null;
  if (!d || isGathering(d) || !Array.isArray(d.packages)) return [];
  return d.packages
    .filter((x) => x.vulns.length > 0)
    .map((x) => ({ name: x.name, resolved: x.resolved, wanted: x.wanted, vulns: x.vulns }));
}

async function rowOf(deps: Deps, viewer: Viewer, repo: Listed, built: boolean): Promise<Read> {
  const [owner = "", name = repo.name] = repo.full_name.split("/");
  const row: OrgRow = {
    name: repo.name,
    remote: repo.full_name,
    private: repo.private,
    archived: repo.archived,
    pushed_at: unix(repo.pushed_at),
    built,
    vitals: null,
    people: [],
  };
  if (!built) return { row, worth: null };
  try {
    const [vitals, people, affiliation] = await Promise.all([
      reportEntry(deps, viewer, owner, name, VITALS_KEY, false),
      reportEntry(deps, viewer, owner, name, PEOPLE_KEY, false),
      reportEntry(deps, viewer, owner, name, AFFILIATION_KEY, false).catch(() => null),
    ]);
    const v = (vitals as Vitals | null) ?? null;
    const elephant = (affiliation as Partial<Affiliation> | null)?.elephant;
    const read = {
      ...row,
      vitals: v,
      people: peopleOf(people),
      ...(typeof elephant === "number" ? { elephant } : {}),
    };
    if (!v) return { row: read, worth: null };
    const [year, packages] = await Promise.all([
      v.bus_factor === 1
        ? reportEntry(deps, viewer, owner, name, YEAR_PEOPLE_KEY, false).catch(() => null)
        : null,
      reportEntry(deps, viewer, owner, name, DEPS_KEY, false).catch(() => null),
    ]);
    const { holder, people: count } = holderOf(year);
    return {
      row: read,
      worth: {
        repo: repo.full_name,
        name: repo.name,
        vitals: v,
        holder,
        people: count,
        vulnerable: vulnerableOf(packages),
      },
    };
  } catch {
    return { row, worth: null };
  }
}

async function waitingOf(deps: Deps, ids: string[]): Promise<Map<string, Waiting>> {
  if (ids.length === 0) return new Map();
  const { pullRequests } = schema;
  const rows = await deps.db
    .select({
      repoId: pullRequests.repoId,
      open: sql<number>`count(*)::int`,
      oldest: sql<number>`min(${pullRequests.createdAt})`,
    })
    .from(pullRequests)
    .where(and(inArray(pullRequests.repoId, ids), eq(pullRequests.state, "OPEN")))
    .groupBy(pullRequests.repoId);
  return new Map(rows.map((r) => [r.repoId, { open: Number(r.open), oldest: Number(r.oldest) }]));
}

export async function buildingOf(deps: Deps, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const { builds } = schema;
  const rows = await deps.db
    .select({ repoId: builds.repoId })
    .from(builds)
    .where(and(inArray(builds.repoId, ids), inArray(builds.state, ["queued", "running"])));
  return [...new Set(rows.map((r) => r.repoId))];
}

/** An organisation's or user's repositories as the signed-in viewer's GitHub token lists them, each with its Vitals and people of the last 90 days where commitscape has a Report the viewer may read. Never asks with the Site's token. */
export async function orgOf(deps: Deps, viewer: Viewer, owner: string): Promise<OrgAnswer> {
  if (!repoId(owner, "x")) throw new SiteError(400, "That is not a GitHub account's name.");
  const as = await askingOf(viewer);
  if (!as) return signIn;
  if (!(await allow(deps.db, ORG_LIMIT, `user:${as.userId}`)))
    throw new SiteError(429, "You have asked for many organisations this hour. Try again later.");
  const listed = await listing(deps, as, owner);
  if (listed.state === "sign_in") return signIn;
  if (listed.state === "not_found") return { state: "not_found", owner };
  await noteSeenClosed(
    deps.db,
    listed.repos.filter((r) => r.private).map((r) => ({ name: r.full_name, githubId: r.id })),
  );
  const ids = listed.repos.map((r) => r.full_name.toLowerCase());
  const reported = ids.length
    ? await deps.db
        .select({ id: schema.repositories.id, reportKey: schema.repositories.reportKey })
        .from(schema.repositories)
        .where(inArray(schema.repositories.id, ids))
    : [];
  const built = new Set(reported.filter((r) => r.reportKey).map((r) => r.id));
  const read = await inTurn(listed.repos, (r) =>
    rowOf(deps, viewer, r, built.has(r.full_name.toLowerCase())),
  );
  const rows = read.map((r) => r.row);
  const readable = read.flatMap((r) => (r.worth ? [r.worth] : []));
  const at = now();
  const worth = await waitingOf(
    deps,
    readable.map((w) => w.repo.toLowerCase()),
  )
    .then((waiting) =>
      worthALook(
        readable.map((w) => ({ ...w, waiting: waiting.get(w.repo.toLowerCase()) ?? null })),
        at,
      ),
    )
    .catch(() => null);
  const building = await buildingOf(deps, ids).catch(() => []);
  const languages = Object.fromEntries(listed.repos.map((r) => [r.full_name, r.language ?? null]));
  return {
    state: "ok",
    org: { owner, read_at: at, rows },
    kind: listed.kind,
    mine: listed.mine,
    more: listed.more,
    languages,
    building,
    worth,
  };
}

/** Queues Builds of up to twenty of an account's unread, unarchived repositories through the usual Build requests and their limits; a private one commitscape's GitHub App is not installed on is named in `connect`. */
export async function readAll(deps: Deps, viewer: Viewer, owner: string): Promise<ReadAll> {
  const found = await orgOf(deps, viewer, owner);
  if (found.state !== "ok") return found;
  const unread = found.org.rows
    .filter((r) => !r.built && !r.archived && r.remote)
    .slice(0, READ_ALL_MAX);
  const done: ReadAll = { state: "ok", queued: [], connect: [], failed: [], limited: false };
  for (const row of unread) {
    const [o = "", n = ""] = (row.remote ?? "").split("/");
    try {
      const state: Lookup = await requestBuild(deps, viewer, o, n);
      if (state.build?.state === "queued" || state.build?.state === "running")
        done.queued.push(row.remote ?? row.name);
      else done.failed.push(row.remote ?? row.name);
    } catch (e) {
      const status = e instanceof SiteError ? e.status : 500;
      if (status === 403 && row.private) done.connect.push(row.remote ?? row.name);
      else if (status === 429 || status === 503) {
        done.limited = true;
        break;
      } else done.failed.push(row.remote ?? row.name);
    }
  }
  return done;
}

/** The organisations the signed-in viewer belongs to, as GitHub lists them for their own token. */
export async function viewerOrgs(deps: Deps, viewer: Viewer): Promise<MyOrgs> {
  const as = await askingOf(viewer);
  if (!as) return signIn;
  const answer = await getter(
    deps,
    as,
  )<{ login: string; avatar_url?: string | null }[]>("/user/orgs?per_page=100");
  if (answer.status === 401) return signIn;
  refused(answer.status);
  const orgs = Array.isArray(answer.body) ? answer.body : [];
  return { state: "ok", orgs: orgs.map((o) => ({ login: o.login, avatar: o.avatar_url ?? null })) };
}
