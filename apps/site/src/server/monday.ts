import "@tanstack/react-start/server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { lastWeek, WEEK, type Monday, type NeedItem } from "@commitscape/data";
import { now, schema, type Db } from "@commitscape/server";
import { BAD_TOKEN, feedHolderOf, tokenViewer } from "./api-tokens";
import { repositoriesOf, type DashboardRepo } from "./dashboard";
import { escapeXml } from "./digest";
import type { FeedDeps } from "./feed";
import { followedOf, keptNeeds, marksOf, namesOf, personNeeds } from "./home";
import { SiteError } from "./http";
import { loginOf } from "./logins";
import { mine } from "./me";
import { ordered } from "./needs";
import { rowsOf } from "./pulls";
import { repositoryDays, repositoryWeeks } from "./repository-days";

const { githubReleases, pullRequests, pullReviews, user } = schema;

const DAY = 86_400;
const WAITS_SHOWN = 6;
const REPOSITORIES_SHOWN = 6;

export const MONDAY_FEED = { owner: "-", name: "monday" };

export const isMondayFeed = (owner: string, name: string): boolean =>
  owner === MONDAY_FEED.owner && name === MONDAY_FEED.name;

/** A person's Monday: what waits on them, and the last whole week in the repositories they pinned, or in the busiest of those Home follows when they pinned none. */
export async function mondayOf(
  db: Db,
  who: { userId: string; login: string },
  repos: readonly DashboardRepo[],
  needs?: readonly NeedItem[],
  at: number = now(),
): Promise<Monday> {
  const from = lastWeek(at);
  const to = from + WEEK - 1;
  const login = who.login.toLowerCase();
  const { ids } = followedOf(repos);
  const ready = repos.filter((r) => r.builtAt !== null && !r.left && !r.gone);
  const pinned = ready.filter((r) => r.pinned);
  const shown = pinned.length > 0 ? pinned : ready.filter((r) => ids.has(r.id));
  const listed = shown.map((r) => r.id);
  const everywhere = ready.map((r) => r.id);
  const [weeks, days, releases, own, waiting] = await Promise.all([
    repositoryWeeks(db, listed, from, to),
    repositoryDays(db, everywhere, login, Math.floor(from / DAY), 7),
    listed.length === 0
      ? []
      : db
          .select({ id: githubReleases.repoId, tag: githubReleases.tag })
          .from(githubReleases)
          .where(
            and(
              inArray(githubReleases.repoId, listed),
              sql`${githubReleases.publishedAt} between ${from} and ${to}`,
            ),
          )
          .orderBy(githubReleases.publishedAt),
    db.execute(sql`
      select
        (select count(*) from ${pullRequests} where repo_id = any(${sql.param(everywhere)}::text[]) and author = ${login} and state = 'MERGED' and merged_at between ${from} and ${to})::int as merged,
        (select count(*) from ${pullReviews} where repo_id = any(${sql.param(everywhere)}::text[]) and reviewer = ${login} and first_at between ${from} and ${to})::int as reviewed`),
    needs ?? storedNeeds(db, who.userId, repos),
  ]);
  const sum = (list: number[] | undefined) => (list ?? []).reduce((a, b) => a + b, 0);
  const mineIn = rowsOf<{ merged: number; reviewed: number }>(own)[0];
  return {
    from,
    to,
    login,
    waits: waiting.slice(0, WAITS_SHOWN),
    waitsMore: Math.max(0, waiting.length - WAITS_SHOWN),
    waitsIn: new Set(waiting.map((w) => w.repo.toLowerCase())).size,
    repositories: shown
      .map((r) => ({
        owner: r.owner,
        name: r.name,
        private: r.private,
        commits: weeks.get(r.id)?.commits ?? 0,
        people: weeks.get(r.id)?.people ?? 0,
        merged: weeks.get(r.id)?.merged ?? 0,
        yours: sum(days.get(r.id)?.yours),
        releases: releases.filter((x) => x.id === r.id).map((x) => x.tag),
      }))
      .sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name))
      .slice(0, REPOSITORIES_SHOWN),
    yours: {
      commits: [...days.values()].reduce((n, d) => n + sum(d.yours), 0),
      merged: mineIn?.merged ?? 0,
      reviewed: mineIn?.reviewed ?? 0,
    },
  };
}

async function storedNeeds(
  db: Db,
  userId: string,
  repos: readonly DashboardRepo[],
): Promise<NeedItem[]> {
  const [kept, marks] = await Promise.all([keptNeeds(db, userId, repos), marksOf(db, userId)]);
  const left = new Set(repos.filter((r) => r.left).flatMap(namesOf));
  return ordered(
    (kept?.items ?? []).filter((i) => {
      const mark = marks.get(i.key);
      return !left.has(i.repo.toLowerCase()) && (mark === undefined || (i.at ?? 0) > mark);
    }),
  );
}

const count = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

function waitLine(w: NeedItem): string {
  switch (w.kind) {
    case "review":
      return `${w.who ?? "Somebody"} asked for your review: #${w.number} ${w.title}, ${w.repo}`;
    case "changes":
      return `${w.who ?? "A reviewer"} asked you for changes: #${w.number} ${w.title}, ${w.repo}`;
    case "checks":
      return `Checks failed: #${w.number} ${w.title}, ${w.repo}`;
    case "approved":
      return `Approved and not merged: #${w.number} ${w.title}, ${w.repo}`;
    case "vulnerable":
      return `${w.name} has a known vulnerability${w.fixed ? `, fixed in ${w.fixed}` : ""}: ${w.repo}`;
    case "hotspot":
      return `${w.path} lost its main owner, and ${w.yours} of its ${w.commits} commits are yours: ${w.repo}`;
  }
}

/** A Monday as one title and its lines; the title counts and names nothing, so it is safe wherever a reader shows it. */
export function mondayWords(m: Monday): { title: string; lines: string[] } {
  const waits = m.waits.length + m.waitsMore;
  return {
    title:
      waits === 0
        ? "Nothing waits for you"
        : `${count(waits, "thing")} ${waits === 1 ? "waits" : "wait"} for you in ${count(m.waitsIn, "repository", "repositories")}`,
    lines: [
      ...m.waits.map(waitLine),
      ...(m.waitsMore > 0 ? [`And ${m.waitsMore} more on Home`] : []),
      ...m.repositories.map(
        (r) =>
          `${r.owner}/${r.name}: ${count(r.commits, "commit")} by ${count(r.people, "person", "people")}, ${r.merged} merged${r.yours > 0 ? `, ${r.yours} yours` : ""}${r.releases.length > 0 ? `, released ${r.releases.join(", ")}` : ""}`,
      ),
    ],
  };
}

/** A person's Mondays as an RSS feed, the newest only: the key in its address opens this feed and nothing else, what it says is what they could open themselves, and it stops when the token it was made from is revoked. */
export async function mondayFeed(f: FeedDeps, shown: string, key: string): Promise<Response> {
  const { db } = f.deps;
  const holder = await feedHolderOf(db, shown, key, MONDAY_FEED.owner, MONDAY_FEED.name);
  if (!holder) throw new SiteError(401, BAD_TOKEN, { reason: "bad_token" });
  const viewer = tokenViewer(holder, f.address, f.githubToken);
  const token = await viewer.token();
  const [who] = await db.select().from(user).where(eq(user.id, holder.userId));
  const github = { db, github: f.deps.github };
  const login = await loginOf(github, holder.userId, async () => token);
  if (!who || !login) throw new SiteError(401, BAD_TOKEN, { reason: "bad_token" });
  const named = { login, name: who.name, image: who.image ?? null };
  const listed = token ? await mine(github, holder.userId, named, token).catch(() => null) : null;
  const repos = await repositoriesOf(
    db,
    listed ?? { user: { login, name: who.name, avatar: null }, installations: [], install: null },
    holder.userId,
  );
  const person = { userId: holder.userId, login, token };
  const needs = await personNeeds(f.deps, viewer, person, repos);
  const m = await mondayOf(db, person, repos, needs.items);
  const { title, lines } = mondayWords(m);
  const page = `${f.site}/monday`;
  return new Response(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0"><channel>',
      "<title>Your Mondays on commitscape</title>",
      `<link>${escapeXml(page)}</link>`,
      "<description>What waits for you, and what happened last week in the repositories you pinned.</description>",
      "<item>",
      `<title>${escapeXml(title)}</title>`,
      `<link>${escapeXml(page)}</link>`,
      `<guid isPermaLink="false">monday#${m.from}</guid>`,
      `<pubDate>${new Date((m.to + 1) * 1000).toUTCString()}</pubDate>`,
      `<description>${escapeXml(lines.join("\n"))}</description>`,
      "</item></channel></rss>",
      "",
    ].join("\n"),
    {
      headers: {
        "content-type": "application/rss+xml; charset=utf-8",
        "cache-control": "private, no-store",
        "referrer-policy": "no-referrer",
      },
    },
  );
}
