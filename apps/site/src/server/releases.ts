import "@tanstack/react-start/server-only";
import { and, eq, inArray } from "drizzle-orm";
import { linkedNotes, type GitHubRelease, type HostedPull, type Params } from "@commitscape/data";
import { schema, type Db } from "@commitscape/server";

const { githubReleases, pullRequests } = schema;

export const JOINED_PATHS: readonly string[] = ["/api/releases", "/api/release", "/api/released"];

type Repo = {
  id: string;
  owner: string;
  name: string;
  releasesReadAt: number | null;
  pullsReadAt: number | null;
};
type Json = Record<string, unknown>;

const pullUrl = (repo: Repo, n: number) =>
  `https://github.com/${repo.owner}/${repo.name}/pull/${n}`;

async function releasesOf(
  db: Db,
  repoId: string,
  tags: string[] | null,
): Promise<Map<string, GitHubRelease>> {
  const where =
    tags === null
      ? eq(githubReleases.repoId, repoId)
      : and(
          eq(githubReleases.repoId, repoId),
          inArray(githubReleases.tag, tags.length > 0 ? tags : [""]),
        );
  const rows = await db.select().from(githubReleases).where(where);
  return new Map(
    rows.map((r) => [
      r.tag,
      { name: r.name, prerelease: r.prerelease, published_at: r.publishedAt, url: r.url },
    ]),
  );
}

async function pullsOf(
  db: Db,
  repo: Repo,
  numbers: number[],
): Promise<Map<number, Omit<HostedPull, "commit">>> {
  const wanted = [...new Set(numbers.filter((n) => Number.isInteger(n) && n > 0 && n < 2 ** 31))];
  if (wanted.length === 0) return new Map();
  const rows = await db
    .select({
      number: pullRequests.number,
      title: pullRequests.title,
      author: pullRequests.author,
      labels: pullRequests.labels,
      state: pullRequests.state,
    })
    .from(pullRequests)
    .where(and(eq(pullRequests.repoId, repo.id), inArray(pullRequests.number, wanted)));
  return new Map(
    rows.map((r) => [
      r.number,
      {
        number: r.number,
        title: r.title,
        author: r.author,
        labels: r.labels ?? [],
        state: r.state.toLowerCase(),
        url: pullUrl(repo, r.number),
      },
    ]),
  );
}

/** What the GitHub rows joined into a release answer depend on, for its ETag. */
export const joinedVersion = (repo: Repo): string =>
  `${repo.releasesReadAt ?? 0}.${repo.pullsReadAt ?? 0}`;

/** A `/api/released` question asked by pull request number, asked instead by the commit it was merged as; unchanged when it names a sha or no pull request. Null when the pull request is not stored as merged. */
export async function pullAsked(
  db: Db,
  repo: Repo,
  path: string,
  params: Params,
): Promise<Params | null> {
  if (
    path !== "/api/released" ||
    (params.sha !== undefined && params.sha !== "") ||
    params.pull === undefined ||
    params.pull === ""
  )
    return params;
  const n = Number(params.pull);
  if (!Number.isInteger(n) || n <= 0 || n >= 2 ** 31) return null;
  const [found] = await db
    .select({ commit: pullRequests.mergeCommit })
    .from(pullRequests)
    .where(and(eq(pullRequests.repoId, repo.id), eq(pullRequests.number, n)));
  return found?.commit ? { ...params, sha: found.commit } : null;
}

/** A release answer with what GitHub knows joined in: each tag's GitHub release (name, pre-release flag, published time, link; null for a tag with none), each pull request a release's subjects name (title, labels, author) with its notes linking them, and the pull request a `/api/released` question named. */
export async function withGitHub(
  db: Db,
  repo: Repo,
  path: string,
  params: Params,
  value: unknown,
): Promise<unknown> {
  if (value === null || typeof value !== "object" || !JOINED_PATHS.includes(path)) return value;
  const v = value as Json;
  if (path === "/api/releases") {
    const tags = (Array.isArray(v.tags) ? v.tags : []) as Json[];
    const all = await releasesOf(db, repo.id, null);
    const named = new Set(tags.map((t) => String(t.name)));
    return {
      ...v,
      tags: tags.map((t) => ({ ...t, github: all.get(String(t.name)) ?? null })),
      github: {
        read_at: repo.releasesReadAt,
        releases: all.size,
        unmatched: [...all.keys()].filter((k) => !named.has(k)).length,
      },
    };
  }
  if (path === "/api/release") {
    const tag = String(v.tag);
    const pulls = (Array.isArray(v.pulls) ? v.pulls : []) as { number: number; commit: string }[];
    const [releases, found] = await Promise.all([
      releasesOf(db, repo.id, [tag]),
      pullsOf(
        db,
        repo,
        pulls.map((p) => p.number),
      ),
    ]);
    const notes =
      typeof v.notes === "string"
        ? linkedNotes(
            v.notes,
            (n) => pullUrl(repo, n),
            (n) => found.get(n)?.author ?? null,
          )
        : v.notes;
    return {
      ...v,
      notes,
      github: tag === "HEAD" ? null : (releases.get(tag) ?? null),
      pulls: pulls.map((p) => ({
        ...p,
        ...(found.get(p.number) ?? {
          title: null,
          author: null,
          labels: [],
          state: null,
          url: pullUrl(repo, p.number),
        }),
      })),
    };
  }
  const held = [v.stable, v.any]
    .filter((h): h is Json => !!h && typeof h === "object")
    .map((h) => String(h.name));
  const n = Number(params.pull);
  const [releases, pulls] = await Promise.all([
    releasesOf(db, repo.id, held),
    pullsOf(db, repo, Number.isInteger(n) ? [n] : []),
  ]);
  const join = (h: unknown) =>
    h && typeof h === "object"
      ? { ...(h as Json), github: releases.get(String((h as Json).name)) ?? null }
      : h;
  const pull = pulls.get(n);
  return {
    ...v,
    stable: join(v.stable),
    any: join(v.any),
    ...(pull ? { pull: { ...pull, commit: String(v.commit) } } : {}),
  };
}
