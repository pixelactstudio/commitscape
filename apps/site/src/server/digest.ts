import "@tanstack/react-start/server-only";
import { and, between, count, desc, eq } from "drizzle-orm";
import {
  key,
  lastWeek,
  madeBy,
  WEEK,
  weekStart,
  type Digest,
  type DigestPerson,
  type DigestRelease,
  type Params,
  type VitalsReading,
  type VitalsStatus,
} from "@commitscape/data";
import { now, schema, type Db } from "@commitscape/server";
import { SiteError } from "./http";
import { repositoryWeeks } from "./repository-days";

const { githubReleases, pullRequests, vitalsWeeks } = schema;

export { DIGEST_PATH } from "@commitscape/data";

export const PULLS_LISTED = 30;
export const FEED_WEEKS = 8;
const OLDEST = Date.UTC(2005, 0, 3) / 1000;

export const ISSUES_NOTE =
  "Issues are not counted week by week: the Site reads only how fast they are answered.";

type Repo = {
  id: string;
  owner: string;
  name: string;
  pullsReadAt: number | null;
  indexId: number | null;
};

/** The week a digest is asked for: `from` when it is a Monday 00:00 UTC no later than the last whole week, else the last whole week; a 400 for any other `from`. */
export function weekAsked(params: Params, at: number): number {
  const latest = lastWeek(at);
  const raw = params.from;
  if (raw === undefined || raw === null || raw === "") return latest;
  const from = Number(raw);
  if (!Number.isInteger(from) || weekStart(from) !== from || from > latest || from < OLDEST)
    throw new SiteError(
      400,
      "A digest is of one whole week: from must be a Monday at 00:00 UTC, no later than last week.",
      { reason: "bad_week" },
    );
  return from;
}

const STATUS_WORDS: Record<VitalsStatus, string> = {
  active: "Active",
  quiet: "Quiet",
  abandoned: "Abandoned",
  archived: "Archived",
};

/** What changed in a repository's Vitals from one week's reading to the next, in words. */
export function vitalsChanges(now: VitalsReading | null, before: VitalsReading | null): string[] {
  if (!now || !before) return [];
  const out: string[] = [];
  if (now.status !== before.status)
    out.push(`Status went from ${STATUS_WORDS[before.status]} to ${STATUS_WORDS[now.status]}.`);
  if (now.maintainers !== before.maintainers)
    out.push(`Maintainers went from ${before.maintainers} to ${now.maintainers}.`);
  if (now.bus_factor !== before.bus_factor)
    out.push(
      `The Bus Factor went from ${before.bus_factor ?? "none"} to ${now.bus_factor ?? "none"}.`,
    );
  return out;
}

type Vitalish = { status?: VitalsStatus; maintainers?: unknown[]; bus_factor?: number | null };

async function readings(
  db: Db,
  repo: Repo,
  from: number,
  latest: number,
  vitals: Vitalish | null,
): Promise<{ now: VitalsReading | null; before: VitalsReading | null }> {
  const rows = await db
    .select()
    .from(vitalsWeeks)
    .where(and(eq(vitalsWeeks.repoId, repo.id), between(vitalsWeeks.week, from - WEEK, from)));
  const of = (week: number): VitalsReading | null => {
    const r = rows.find((x) => x.week === week);
    return r
      ? {
          week,
          status: r.status as VitalsStatus,
          maintainers: r.maintainers,
          bus_factor: r.busFactor,
        }
      : null;
  };
  const before = of(from - WEEK);
  const kept = of(from);
  if (from !== latest || !vitals?.status) return { now: kept, before };
  const row = {
    status: vitals.status,
    maintainers: vitals.maintainers?.length ?? 0,
    busFactor: vitals.bus_factor ?? null,
  };
  if (
    kept?.status !== row.status ||
    kept.maintainers !== row.maintainers ||
    kept.bus_factor !== row.busFactor
  )
    await db
      .insert(vitalsWeeks)
      .values({ repoId: repo.id, week: from, ...row, readAt: now() })
      .onConflictDoUpdate({
        target: [vitalsWeeks.repoId, vitalsWeeks.week],
        set: { ...row, readAt: now() },
      });
  return {
    now: {
      week: from,
      status: row.status,
      maintainers: row.maintainers,
      bus_factor: row.busFactor,
    },
    before,
  };
}

type Tag = { name?: string; time?: number };

/** One week of a repository as `Digest` says, from its Report's answers (`ask`, with the viewer's access) and the pull requests and releases the Site read from GitHub. Vitals are read once a week, when the last whole week is first asked, and compared with the reading of the week before. */
export async function digestOf(
  db: Db,
  repo: Repo,
  params: Params,
  ask: (key: string) => Promise<unknown>,
): Promise<Digest> {
  const at = now();
  const latest = lastWeek(at);
  const from = weekAsked(params, at);
  const to = from + WEEK - 1;
  const [people, releases, vitals] = await Promise.all([
    ask(key("/api/people", { from, to, top: 0 })) as Promise<{
      basis?: { commits: number; people: number };
      first_timers?: DigestPerson[];
    } | null>,
    ask(key("/api/releases", { top: 200 })) as Promise<{ tags?: Tag[] } | null>,
    ask("/api/vitals") as Promise<Vitalish | null>,
  ]);
  const [weeks, merged, list, published, read] = await Promise.all([
    repositoryWeeks(db, repo.indexId === null ? [] : [repo.id], from, to),
    db
      .select({ n: count() })
      .from(pullRequests)
      .where(and(eq(pullRequests.repoId, repo.id), between(pullRequests.mergedAt, from, to))),
    db
      .select({
        number: pullRequests.number,
        title: pullRequests.title,
        author: pullRequests.author,
        merged_at: pullRequests.mergedAt,
      })
      .from(pullRequests)
      .where(and(eq(pullRequests.repoId, repo.id), between(pullRequests.mergedAt, from, to)))
      .orderBy(desc(pullRequests.mergedAt), desc(pullRequests.number))
      .limit(PULLS_LISTED),
    db
      .select({ tag: githubReleases.tag, at: githubReleases.publishedAt, url: githubReleases.url })
      .from(githubReleases)
      .where(
        and(eq(githubReleases.repoId, repo.id), between(githubReleases.publishedAt, from, to)),
      ),
    readings(db, repo, from, latest, vitals),
  ]);
  const shipped = new Map<string, DigestRelease>();
  for (const t of releases?.tags ?? [])
    if (t.name && typeof t.time === "number" && t.time >= from && t.time <= to)
      shipped.set(t.name, { tag: t.name, at: t.time, url: null });
  for (const r of published)
    shipped.set(r.tag, { tag: r.tag, at: shipped.get(r.tag)?.at ?? r.at ?? from, url: r.url });
  const week = weeks.get(repo.id);
  return {
    repo: `${repo.owner}/${repo.name}`,
    from,
    to,
    latest,
    commits: week?.commits ?? people?.basis?.commits ?? 0,
    bots: week?.bots ?? 0,
    people: week?.people ?? people?.basis?.people ?? 0,
    new_people: people?.first_timers ?? [],
    pulls:
      repo.pullsReadAt === null
        ? null
        : {
            merged: merged[0]?.n ?? 0,
            list: list.map((p) => ({ ...p, merged_at: p.merged_at ?? from })),
          },
    pulls_note:
      repo.pullsReadAt === null
        ? "Pull requests are not read for this repository yet."
        : repo.pullsReadAt < to
          ? "Pull requests were last read before the week ended."
          : null,
    releases: [...shipped.values()].sort((a, b) => a.at - b.at),
    issues_note: ISSUES_NOTE,
    vitals: { ...read, changes: vitalsChanges(read.now, read.before) },
  };
}

const day = (at: number) => new Date(at * 1000).toISOString().slice(0, 10);

const plural = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** A digest's title: the repository and its week. */
export const digestTitle = (d: Digest): string =>
  `${d.repo}: the week of ${day(d.from)} to ${day(d.to)}, UTC`;

/** A digest as lines of text for a chat message or a feed item, linking to its page at `url`. */
export function digestLines(d: Digest, url: string): string[] {
  const lines = [
    `${plural(d.commits, "commit", "commits")} ${madeBy(d.people, d.bots)} on the default branch.`,
  ];
  if (d.new_people.length > 0)
    lines.push(
      `First commits: ${d.new_people.map((p) => p.person.login ?? p.person.name).join(", ")}.`,
    );
  lines.push(
    d.pulls === null
      ? (d.pulls_note ?? "Pull requests were not read.")
      : `${plural(d.pulls.merged, "pull request", "pull requests")} merged.`,
  );
  if (d.releases.length > 0) lines.push(`Released: ${d.releases.map((r) => r.tag).join(", ")}.`);
  lines.push(...d.vitals.changes);
  lines.push(url);
  return lines;
}

/** Text made safe to stand inside XML. */
export const escapeXml = (text: string) =>
  text.replace(
    /[<>&"']/g,
    (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c] ?? c,
  );

/** An RSS 2.0 feed of a repository's weekly digests, newest first: `home` is the Report's address and `link` makes each week's page address. */
export function rssOf(
  repo: string,
  digests: Digest[],
  home: string,
  link: (from: number) => string,
): string {
  const items = digests
    .map((d) => {
      const url = link(d.from);
      return [
        "<item>",
        `<title>${escapeXml(digestTitle(d))}</title>`,
        `<link>${escapeXml(url)}</link>`,
        `<guid isPermaLink="false">${escapeXml(`${repo}#${d.from}`)}</guid>`,
        `<pubDate>${new Date((d.to + 1) * 1000).toUTCString()}</pubDate>`,
        `<description>${escapeXml(digestLines(d, url).join("\n"))}</description>`,
        "</item>",
      ].join("");
    })
    .join("\n");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0"><channel>',
    `<title>${escapeXml(`${repo} on commitscape, week by week`)}</title>`,
    `<link>${escapeXml(home)}</link>`,
    `<description>${escapeXml(`What happened in ${repo} each week.`)}</description>`,
    items,
    "</channel></rss>",
    "",
  ].join("\n");
}
