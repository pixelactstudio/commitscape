import "@tanstack/react-start/server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { inFilter, workKeyOf, type Work, type WorkItem, type WorkMore } from "@commitscape/data";
import { schema } from "@commitscape/server";
import type { ProfileDeps, ProfileViewer } from "./profiles";
import { rowsOf } from "./pulls";
import { releaseArrivals, releasedBy } from "./release-arrivals";

const { indexCommits, pullRequests, pullReviews, repositories } = schema;

const DAY = 86_400;

type Repo = { id: string; owner: string; name: string; private: boolean; si: number | null };

/** What the Site's read repositories add to a Proof of Work: the release that first held each item, who reviewed each pull request, and the reviews the person gave in the same days. A private repository counts only for a viewer who can open it. */
export async function workMoreOf(
  deps: Pick<ProfileDeps, "db">,
  viewer: ProfileViewer,
  work: Pick<Work, "login" | "from" | "to" | "filter" | "items">,
): Promise<WorkMore> {
  const { db } = deps;
  const login = work.login.toLowerCase();
  const from = Date.parse(`${work.from}T00:00:00Z`) / 1000;
  const to = Date.parse(`${work.to}T00:00:00Z`) / 1000 + DAY - 1;
  const by = new Map<string, WorkItem[]>();
  for (const i of work.items)
    by.set(i.repo.toLowerCase(), [...(by.get(i.repo.toLowerCase()) ?? []), i]);
  const [named, reviewed] = await Promise.all([
    by.size === 0
      ? []
      : db
          .select({
            id: repositories.id,
            owner: repositories.owner,
            name: repositories.name,
            private: repositories.isPrivate,
            si: repositories.indexId,
          })
          .from(repositories)
          .where(inArray(repositories.id, [...by.keys()])),
    db
      .select({
        id: repositories.id,
        owner: repositories.owner,
        name: repositories.name,
        private: repositories.isPrivate,
        si: repositories.indexId,
        pulls: sql<number>`count(*)::int`,
      })
      .from(pullReviews)
      .innerJoin(repositories, eq(repositories.id, pullReviews.repoId))
      .where(
        and(
          eq(pullReviews.reviewer, login),
          sql`${pullReviews.firstAt} between ${from} and ${to}`,
        ),
      )
      .groupBy(repositories.id),
  ]);
  const opens = async <T extends Repo>(list: T[]): Promise<T[]> => {
    const open = await Promise.all(
      list.map(
        async (r) =>
          !r.private || ((await viewer.sees?.(r.owner, r.name).catch(() => false)) ?? false),
      ),
    );
    return list.filter((_, i) => open[i]);
  };
  const [read, given] = await Promise.all([opens(named), opens(reviewed)]);
  const released: WorkMore["released"] = {};
  const releases: WorkMore["releases"] = [];
  const reviewers: WorkMore["reviewers"] = {};
  await Promise.all(
    read.map(async (repo) => {
      const items = by.get(repo.id) ?? [];
      const numbers = items.flatMap((i) => (i.number === null ? [] : [i.number]));
      const [pulls, reviews, tags] = await Promise.all([
        numbers.length === 0
          ? []
          : db
              .select({ number: pullRequests.number, sha: pullRequests.mergeCommit })
              .from(pullRequests)
              .where(and(eq(pullRequests.repoId, repo.id), inArray(pullRequests.number, numbers))),
        numbers.length === 0
          ? []
          : db
              .select({ number: pullReviews.number, reviewer: pullReviews.reviewer })
              .from(pullReviews)
              .where(and(eq(pullReviews.repoId, repo.id), inArray(pullReviews.number, numbers)))
              .orderBy(pullReviews.firstAt),
        repo.si === null ? [] : releaseArrivals(db, repo.si),
      ]);
      for (const r of reviews) {
        if (r.reviewer === login || r.reviewer.endsWith("[bot]")) continue;
        const key = workKeyOf({ repo: repo.id, number: r.number, sha: null });
        reviewers[key] = [...(reviewers[key] ?? []), r.reviewer];
      }
      if (repo.si === null || tags.length === 0) return;
      const shaOf = new Map(pulls.map((p) => [p.number, p.sha]));
      const wanted = items.flatMap((i) => {
        const sha = i.number === null ? i.sha : shaOf.get(i.number);
        return sha && /^[0-9a-f]{40,64}$/i.test(sha) ? [{ key: workKeyOf(i), sha }] : [];
      });
      if (wanted.length === 0) return;
      const landed = new Map(
        rowsOf<{ sha: string; at: number | string }>(
          await db.execute(sql`
            select encode(c.sha, 'hex') as sha, c.arrival as at
            from unnest(${sql.param(wanted.map((w) => w.sha))}::text[]) as w(sha)
            join ${indexCommits} c on c.si = ${repo.si} and c.sha = decode(w.sha, 'hex')
            where c.arrival is not null`),
        ).map((r) => [r.sha, Number(r.at)]),
      );
      const counts = new Map<string, { at: number; items: number }>();
      for (const w of wanted) {
        const at = landed.get(w.sha.toLowerCase());
        const tag = at === undefined ? null : releasedBy(tags, at);
        if (!tag) continue;
        released[w.key] = tag.tag;
        counts.set(tag.tag, { at: tag.at, items: (counts.get(tag.tag)?.items ?? 0) + 1 });
      }
      for (const [tag, c] of counts)
        releases.push({ repo: `${repo.owner}/${repo.name}`, tag, at: c.at, items: c.items });
    }),
  );
  const repos = given
    .map((r) => ({ repo: `${r.owner}/${r.name}`, pulls: r.pulls }))
    .filter((r) => inFilter(r, work.filter))
    .sort((a, b) => b.pulls - a.pulls || a.repo.localeCompare(b.repo));
  return {
    released,
    releases: releases.sort((a, b) => b.at - a.at || a.repo.localeCompare(b.repo)),
    reviewers,
    reviews: { pulls: repos.reduce((n, r) => n + r.pulls, 0), repositories: repos },
    read: read.length,
    of: by.size,
  };
}
