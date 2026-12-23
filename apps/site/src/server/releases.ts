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

export const pullUrl = (repo: { owner: string; name: string }, n: number) =>
  `https://github.com/${repo.owner}/${repo.name}/pull/${n}`;

async function releasesOf(
  db: Db,
  repoId: string,
  tags: string[] | null,
): Promise<Map<string, GitHubRelease>> {
  const mine = eq(githubReleases.repoId, repoId);
  const short = {
    tag: githubReleases.tag,
    name: githubReleases.name,
    prerelease: githubReleases.prerelease,
    published_at: githubReleases.publishedAt,
    url: githubReleases.url,
  };
  const rows: (GitHubRelease & { tag: string })[] =
    tags === null
      ? await db.select(short).from(githubReleases).where(mine)
      : await db
          .select({ ...short, body: githubReleases.body })
          .from(githubReleases)
          .where(and(mine, inArray(githubReleases.tag, tags.length > 0 ? tags : [""])));
  return new Map(rows.map(({ tag, ...r }) => [tag, r]));
}

function inShort(release: GitHubRelease | undefined): GitHubRelease | null {
  if (!release) return null;
  const { body: _, ...kept } = release;
  return kept;
}

async function pullsOf(db: Db, repo: Repo, numbers: number[]): Promise<Map<number, NamedPull>> {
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

export type NamedPull = Omit<HostedPull, "commit">;

/** What GitHub knows of a repository's releases and pull requests, wherever it is kept: in Postgres, or in a Copy. */
export type Hosted = {
  owner: string;
  name: string;
  releasesReadAt: number | null;
  releases: (tags: string[] | null) => Promise<Map<string, GitHubRelease>>;
  pulls: (numbers: number[]) => Promise<Map<number, NamedPull>>;
  mergedAs: (number: number) => Promise<string | null>;
};

/** A repository's releases and pull requests as the Site read them from GitHub. */
export const hostedIn = (db: Db, repo: Repo): Hosted => ({
  owner: repo.owner,
  name: repo.name,
  releasesReadAt: repo.releasesReadAt,
  releases: (tags) => releasesOf(db, repo.id, tags),
  pulls: (numbers) => pullsOf(db, repo, numbers),
  mergedAs: async (number) => {
    const [found] = await db
      .select({ commit: pullRequests.mergeCommit })
      .from(pullRequests)
      .where(and(eq(pullRequests.repoId, repo.id), eq(pullRequests.number, number)));
    return found?.commit ?? null;
  },
});

/** What the GitHub rows joined into a release answer depend on, for its ETag. */
export const joinedVersion = (repo: Repo): string =>
  `${repo.releasesReadAt ?? 0}.${repo.pullsReadAt ?? 0}`;

/** A `/api/released` question asked by pull request number, asked instead by the commit it was merged as; unchanged when it names a sha or no pull request. Null when the pull request is not stored as merged. */
export async function pullAsked(
  hosted: Hosted,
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
  const commit = await hosted.mergedAs(n);
  return commit ? { ...params, sha: commit } : null;
}

/** A release answer with what GitHub knows joined in: each tag's GitHub release (name, pre-release flag, published time, link, and of one release its description; null for a tag with none), each pull request a release's subjects name (title, labels, author) with its notes linking them, and the pull request a `/api/released` question named. */
export async function withGitHub(
  hosted: Hosted,
  path: string,
  params: Params,
  value: unknown,
): Promise<unknown> {
  if (value === null || typeof value !== "object" || !JOINED_PATHS.includes(path)) return value;
  const v = value as Json;
  if (path === "/api/releases") {
    const tags = (Array.isArray(v.tags) ? v.tags : []) as Json[];
    const all = await hosted.releases(null);
    const named = new Set(tags.map((t) => String(t.name)));
    return {
      ...v,
      tags: tags.map((t) => ({ ...t, github: inShort(all.get(String(t.name))) })),
      github: {
        read_at: hosted.releasesReadAt,
        releases: all.size,
        unmatched: [...all.keys()].filter((k) => !named.has(k)).length,
      },
    };
  }
  if (path === "/api/release") {
    const tag = String(v.tag);
    const pulls = (Array.isArray(v.pulls) ? v.pulls : []) as { number: number; commit: string }[];
    const [releases, found] = await Promise.all([
      hosted.releases([tag]),
      hosted.pulls(pulls.map((p) => p.number)),
    ]);
    const notes =
      typeof v.notes === "string"
        ? linkedNotes(
            v.notes,
            (n) => pullUrl(hosted, n),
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
          url: pullUrl(hosted, p.number),
        }),
      })),
    };
  }
  const held = [v.stable, v.any]
    .filter((h): h is Json => !!h && typeof h === "object")
    .map((h) => String(h.name));
  const n = Number(params.pull);
  const [releases, pulls] = await Promise.all([
    hosted.releases(held),
    hosted.pulls(Number.isInteger(n) ? [n] : []),
  ]);
  const join = (h: unknown) =>
    h && typeof h === "object"
      ? { ...(h as Json), github: inShort(releases.get(String((h as Json).name))) }
      : h;
  const pull = pulls.get(n);
  return {
    ...v,
    stable: join(v.stable),
    any: join(v.any),
    ...(pull ? { pull: { ...pull, commit: String(v.commit) } } : {}),
  };
}
