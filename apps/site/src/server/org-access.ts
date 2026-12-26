import "@tanstack/react-start/server-only";
import { and, inArray, isNotNull } from "drizzle-orm";
import type { AppState } from "@commitscape/data";
import { cachedGet, holdsUntil, installationOfAccount, now, schema } from "@commitscape/server";
import { apiOf } from "./github";
import type { AccountKind } from "./org-estate";
import type { Deps } from "./repos";

const { builds, repositories } = schema;

const PAGES = 10;
const REPOSITORIES_TTL = 60;
const INSTALLATION_FOR = 180;

type Installation = Awaited<ReturnType<typeof installationOfAccount>>;

const kept = new Map<string, { until: number; found: Installation }>();

async function installationOnce(deps: Deps, owner: string): Promise<Installation> {
  const key = owner.toLowerCase();
  const known = kept.get(key);
  if (known && known.until > now()) {
    holdsUntil(known.until * 1000);
    return known.found;
  }
  let found: Installation;
  try {
    found = await installationOfAccount(deps.app, owner);
  } catch {
    return null;
  }
  if (kept.size > 500) kept.clear();
  kept.set(key, { until: now() + INSTALLATION_FOR, found });
  return found;
}

/** Forgets where the GitHub App was last found installed or not installed, so a change is seen at once; otherwise each answer is kept for three minutes. */
export function forgetInstallations(): void {
  kept.clear();
}

export type Access = { app: AppState | null; connected: Set<string> };

export type Reading = { state: "queued" | "running"; step: string | null };

const installUrl = (slug: string | undefined, back: string) =>
  slug
    ? `https://github.com/apps/${slug}/installations/new?state=${encodeURIComponent(back)}`
    : null;

const manageUrl = (owner: string, kind: AccountKind, id: number) =>
  kind === "organization"
    ? `https://github.com/organizations/${owner}/settings/installations/${id}`
    : `https://github.com/settings/installations/${id}`;

async function coveredBy(
  deps: Deps,
  as: { userId: string; token: string },
  installation: number,
): Promise<Set<string>> {
  const covered = new Set<string>();
  for (let page = 1; page <= PAGES; page++) {
    const answer = await cachedGet<{ repositories?: { full_name: string }[] }>(deps.db, {
      url: `${apiOf(deps.github)}/user/installations/${installation}/repositories?per_page=100&page=${page}`,
      token: as.token,
      scope: `user:${as.userId}`,
      ttl: REPOSITORIES_TTL,
      fetcher: deps.github.fetcher,
    });
    const found = answer.body?.repositories ?? [];
    for (const r of found) covered.add(r.full_name.toLowerCase());
    if (found.length < 100) break;
  }
  return covered;
}

/** Which private repositories of an account commitscape's GitHub App can read for the reader, and what the App's state on that account is, so the page can say what to do; nothing when the account has no private repository the reader can see. */
export async function accessOf(
  deps: Deps,
  as: { userId: string; token: string },
  owner: string,
  kind: AccountKind,
  privateNames: readonly string[],
  slug: string | undefined,
  back: string,
): Promise<Access> {
  if (privateNames.length === 0) return { app: null, connected: new Set() };
  const names = privateNames.map((n) => n.toLowerCase());
  const known = await deps.db
    .select({ id: repositories.id })
    .from(repositories)
    .where(and(inArray(repositories.id, names), isNotNull(repositories.installationId)));
  const connected = new Set(known.map((r) => r.id));
  const configured = !!(deps.app?.appId && deps.app.privateKey);
  const owners = kind === "organization" ? `https://github.com/orgs/${owner}/people` : null;
  const install = configured ? installUrl(slug, back) : null;
  const installed = configured ? await installationOnce(deps, owner) : null;
  if (installed) {
    if (installed.covers === "all") for (const n of names) connected.add(n);
    else
      for (const n of await coveredBy(deps, as, installed.id).catch(() => new Set<string>()))
        connected.add(n);
  }
  return {
    connected,
    app: {
      configured,
      install,
      manage: installed ? manageUrl(owner, kind, installed.id) : null,
      installed: !!installed,
      covers: installed?.covers ?? null,
      owners,
    },
  };
}

/** The repositories among `ids` a Build is queued or running for, and how far each is. */
export async function readingOf(deps: Deps, ids: readonly string[]): Promise<Map<string, Reading>> {
  const out = new Map<string, Reading>();
  if (ids.length === 0) return out;
  const rows = await deps.db
    .select({ repoId: builds.repoId, state: builds.state, step: builds.step })
    .from(builds)
    .where(and(inArray(builds.repoId, [...ids]), inArray(builds.state, ["queued", "running"])));
  for (const r of rows) {
    const state = r.state === "running" ? "running" : "queued";
    if (out.get(r.repoId)?.state === "running") continue;
    out.set(r.repoId, { state, step: r.step });
  }
  return out;
}
