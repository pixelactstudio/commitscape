import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { SEARCH_KINDS, type SearchKind } from "@commitscape/data";
import { holdsUntil } from "@commitscape/server";
import { auth, githubTokenOf } from "#/server/auth";
import { db, siteGitHub } from "#/server/context";
import { repositoriesOf, type DashboardRepo } from "#/server/dashboard";
import { env } from "#/server/env";
import { clientAddress, SiteError } from "#/server/http";
import { allow } from "#/server/limits";
import { loginOf } from "#/server/logins";
import { mine } from "#/server/me";
import { readable, reportEntry } from "#/server/repos";
import { searchGitHub } from "#/server/search";
import { CONTENT_KINDS, NAME_KINDS, searchYours, type SearchRepo } from "#/server/search-yours";
import { searchTurn } from "#/server/turns";
import { deps, profileDeps, viewerOf } from "#/server/viewer";

const LIMIT = { action: "search", max: 90, seconds: 60 };

/** People and repositories on GitHub for the search box, asked with the signed-in person's own GitHub token. */
export const search = createServerFn({ method: "GET" })
  .validator(z.object({ q: z.string().max(80) }))
  .handler(async ({ data }) => {
    const request = getRequest();
    if (!(await allow(db(), LIMIT, clientAddress(request, env.CLIENT_IP_HEADER))))
      return { people: [], repositories: [] };
    const viewer = viewerOf(request);
    const s = await viewer.session();
    if (!s) return searchGitHub({ db: db(), github: siteGitHub() }, data.q);
    const token = await viewer.token().catch(() => null);
    if (!token) return { people: [], repositories: [] };
    return searchGitHub({ db: db(), github: siteGitHub() }, data.q, {
      token,
      scope: `user:${s.userId}`,
    });
  });

const LISTED_FOR = 60_000;
const LISTS_KEPT = 1000;
const lists = new Map<string, { at: number; repos: Promise<DashboardRepo[]> }>();

function openedBy(
  person: { id: string; name: string; image?: string | null },
  headers: Headers,
): Promise<DashboardRepo[]> {
  const hit = lists.get(person.id);
  if (hit && hit.at > Date.now() - LISTED_FOR) {
    holdsUntil(hit.at + LISTED_FOR);
    return hit.repos;
  }
  const repos = (async () => {
    const token = await githubTokenOf(person.id, headers);
    const login = await loginOf(profileDeps(), person.id, async () => token);
    const who = { login, name: person.name, image: person.image ?? null };
    const listed = token
      ? await mine(profileDeps(), person.id, who, token).catch(() => null)
      : null;
    return repositoriesOf(
      db(),
      listed ?? {
        user: { login, name: person.name, avatar: null },
        installations: [],
        install: null,
      },
      person.id,
    );
  })();
  if (lists.size >= LISTS_KEPT) lists.clear();
  lists.set(person.id, { at: Date.now(), repos });
  repos.catch(() => lists.delete(person.id));
  return repos;
}

const YOURS_LIMIT = { action: "search-yours", max: 300, seconds: 60 };

const asked = z.object({
  q: z.string().max(120),
  kind: z.enum(SEARCH_KINDS).optional(),
  repo: z
    .string()
    .regex(/^[^/\s]{1,100}\/[^/\s]{1,100}$/)
    .optional(),
});

/** One search of a person's: at most one of names and one of contents at a time for them, a few at a time for everybody, and none for letters typed over since. */
async function searching(data: z.infer<typeof asked>, kinds: readonly SearchKind[]) {
  const request = getRequest();
  const s = await auth.api.getSession({ headers: request.headers });
  if (!s) throw new SiteError(401, "Sign in to search your repositories.");
  if (!(await allow(db(), YOURS_LIMIT, `user:${s.user.id}`)))
    throw new SiteError(429, "That is a lot of searching. Wait a minute and go on.");
  const viewer = viewerOf(request);
  const repos: SearchRepo[] = [...(await openedBy(s.user, request.headers))];
  if (data.repo && !repos.some((r) => r.id === data.repo?.toLowerCase())) {
    const [owner = "", name = ""] = data.repo.split("/");
    const row = await readable(deps(), viewer, owner, name, false).catch(() => null);
    if (row)
      repos.push({
        id: row.id,
        owner: row.owner,
        name: row.name,
        private: row.isPrivate,
        description: null,
        language: row.language,
        stars: row.stars,
        builtAt: row.reportAt,
        viewedAt: null,
        pinned: false,
        left: false,
        gone: false,
      });
  }
  return searchTurn(`${s.user.id} ${kinds.join()}`, request.signal, () =>
    searchYours(
      db(),
      repos,
      data,
      kinds,
      (id, key) => {
        const [owner = "", name = ""] = id.split("/");
        return reportEntry(deps(), viewer, owner, name, key, false);
      },
      { signal: request.signal },
    ),
  );
}

/** Repositories, pull requests, people, branches and releases by name in every repository the signed-in person can open; the repositories they opened last while nothing is typed. */
export const searchNames = createServerFn({ method: "GET" })
  .validator(asked)
  .handler(({ data }) => searching(data, NAME_KINDS));

/** Files, commits and, within one repository, dependencies in every repository the signed-in person can open. */
export const searchContents = createServerFn({ method: "GET" })
  .validator(asked)
  .handler(({ data }) => searching(data, CONTENT_KINDS));
