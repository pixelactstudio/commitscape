import "@tanstack/react-start/server-only";
import { sql, type SQL } from "drizzle-orm";
import type { PullSpan } from "@commitscape/data";
import { schema } from "@commitscape/server";

const { pullRequests, pullReviews } = schema;

/** Whether a login column holds a person: every Bot is kept with `[bot]` after its login. */
export const human = (column: string): SQL =>
  sql.raw(`(${column} is not null and ${column} not like '%[bot]')`);

/** A moment inside a span; one with no start holds everything up to its end. */
export const inside = (column: SQL, span: PullSpan): SQL =>
  span.since === null
    ? sql`${column} <= ${span.until}`
    : sql`${column} between ${span.since} and ${span.until}`;

/** The reviews that count, as a table: those people gave on pull requests somebody else opened. */
export const peopleReviews = (repoId: string): SQL => sql`(
  select v.* from ${pullReviews} v
  left join ${pullRequests} q on q.repo_id = v.repo_id and q.number = v.number
  where v.repo_id = ${repoId} and ${human("v.reviewer")} and v.reviewer is distinct from q.author)`;

/** When each pull request got its First review and its first approval, as a table of `number`, `first_at` and `approved_at`; one nobody reviewed is not in it. */
export const firstReviews = (repoId: string): SQL => sql`(
  select number, min(first_at) as first_at, min(approved_at) as approved_at
  from ${peopleReviews(repoId)} given group by number)`;

/** The pull requests opened in a span, as a table, each with the `wait` for its First review in seconds; null while nobody has reviewed it. */
export const openedWaits = (repoId: string, span: PullSpan): SQL => sql`(
  select p.number, p.created_at, p.folders, p.checks_seconds as checks,
    case when f.first_at is not null then greatest(f.first_at - p.created_at, 0) end as wait
  from ${pullRequests} p left join ${firstReviews(repoId)} f on f.number = p.number
  where p.repo_id = ${repoId} and ${inside(sql`p.created_at`, span)})`;

/** The reviews of one pull request that count, out of its stored rows: no Bot's and not its author's own. */
export const byPeople = <R extends { reviewer: string }>(
  reviews: readonly R[],
  author: string | null,
): R[] => reviews.filter((r) => !r.reviewer.endsWith("[bot]") && r.reviewer !== author);
