import { eq } from "drizzle-orm";
import { RELEASE_BODY_MAX } from "@commitscape/data";
import { now, schema, type Db } from "@commitscape/server";
import { graphql, type GitHubApi } from "./github";

const { githubReleases, repositories } = schema;

const PAGE = 100;
export const RELEASE_PAGES = 10;
export const RELEASES_AGAIN_SECONDS = 600;

type ReleaseNode = {
  tagName: string;
  name: string | null;
  isPrerelease: boolean;
  isDraft: boolean;
  publishedAt: string | null;
  url: string;
  description?: string | null;
};
type Page = {
  repository: {
    releases: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      nodes: ReleaseNode[];
    };
  } | null;
};

const QUERY = `query($owner: String!, $name: String!, $after: String, $first: Int!) {
  repository(owner: $owner, name: $name) {
    releases(first: $first, after: $after, orderBy: { field: CREATED_AT, direction: DESC }) {
      pageInfo { hasNextPage endCursor }
      nodes { tagName name isPrerelease isDraft publishedAt url description }
    }
  }
}`;

/** A GitHub release as its row keeps it; drafts are left out. */
export function releaseRow(
  repoId: string,
  n: ReleaseNode,
): typeof githubReleases.$inferInsert | null {
  if (n.isDraft || !n.tagName) return null;
  return {
    repoId,
    tag: n.tagName.slice(0, 250),
    name: n.name ? n.name.slice(0, 300) : null,
    prerelease: n.isPrerelease,
    publishedAt: n.publishedAt ? Math.floor(Date.parse(n.publishedAt) / 1000) : null,
    url: n.url,
    body: n.description?.trim().slice(0, RELEASE_BODY_MAX) || null,
  };
}

/** Reads a repository's GitHub releases, newest first, in one paged list of at most a thousand, and keeps them in place of those read before; skipped when they were read less than ten minutes ago. Returns how many were kept, or null when skipped. */
export async function readReleases(
  db: Db,
  gh: GitHubApi,
  repoId: string,
  owner: string,
  name: string,
  at = now(),
): Promise<number | null> {
  const [row] = await db
    .select({ readAt: repositories.releasesReadAt })
    .from(repositories)
    .where(eq(repositories.id, repoId));
  if (!row || (row.readAt !== null && at - row.readAt < RELEASES_AGAIN_SECONDS)) return null;
  const rows = new Map<string, typeof githubReleases.$inferInsert>();
  let after: string | null = null;
  for (let page = 0; page < RELEASE_PAGES; page++) {
    const data: Page = await graphql<Page>(gh, QUERY, { owner, name, after, first: PAGE });
    const list = data.repository?.releases;
    if (!list) break;
    for (const n of list.nodes) {
      const r = releaseRow(repoId, n);
      if (r && !rows.has(r.tag)) rows.set(r.tag, r);
    }
    if (!list.pageInfo.hasNextPage) break;
    after = list.pageInfo.endCursor;
  }
  await db.transaction(async (tx) => {
    await tx.delete(githubReleases).where(eq(githubReleases.repoId, repoId));
    if (rows.size > 0) await tx.insert(githubReleases).values([...rows.values()]);
    await tx.update(repositories).set({ releasesReadAt: at }).where(eq(repositories.id, repoId));
  });
  return rows.size;
}
