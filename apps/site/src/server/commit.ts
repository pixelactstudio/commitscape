import "@tanstack/react-start/server-only";
import { and, eq, or } from "drizzle-orm";
import {
  key,
  pullOf,
  type CodePull,
  type CommitDetail,
  type PullChecks,
  type PullState,
  type Released,
} from "@commitscape/data";
import { indexCommit, schema } from "@commitscape/server";
import { COMMITS_UNAVAILABLE } from "./commits";
import { SiteError } from "./http";
import { readable, reportEntry, type Deps, type Viewer } from "./repos";

const { pullRequests } = schema;

const STATES: Record<string, PullState> = { OPEN: "open", MERGED: "merged", CLOSED: "closed" };

/** One commit of a readable Report by its sha or the start of one: who made it, its files, its lines, the pull request it came from and the release it first shipped in. */
export async function commitDetail(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  sha: string,
): Promise<CommitDetail> {
  const row = await readable(deps, viewer, owner, name);
  if (row.indexId === null) throw new SiteError(404, COMMITS_UNAVAILABLE);
  const found = await indexCommit(deps.db, row.indexId, sha);
  if (found === "ambiguous")
    throw new SiteError(400, `More than one commit starts with ${sha}. Give more of its hash.`);
  if (found === null) throw new SiteError(404, `No commit ${sha} in this repository's history.`);
  const named = pullOf(found.subject);
  const [rows, released] = await Promise.all([
    deps.db
      .select({
        number: pullRequests.number,
        title: pullRequests.title,
        state: pullRequests.state,
        mergeCommit: pullRequests.mergeCommit,
        headSha: pullRequests.headSha,
        checks: pullRequests.checks,
      })
      .from(pullRequests)
      .where(
        and(
          eq(pullRequests.repoId, row.id),
          or(
            eq(pullRequests.mergeCommit, found.sha),
            eq(pullRequests.headSha, found.sha),
            named === null ? undefined : eq(pullRequests.number, named),
          ),
        ),
      ),
    reportEntry(deps, viewer, owner, name, key("/api/released", { sha: found.sha }), false).catch(
      () => null,
    ),
  ]);
  const pulls = rows.filter((p) => p.mergeCommit === found.sha || p.number === named);
  const headed = rows.find((p) => p.headSha === found.sha);
  const merged = pulls.find((p) => p.number !== named) ?? pulls[0];
  const checked = headed?.checks ? headed : merged?.checks ? merged : null;
  const pull: CodePull | null = merged
    ? { number: merged.number, title: merged.title, state: STATES[merged.state] ?? null }
    : named === null
      ? null
      : { number: named, title: null, state: null };
  const shipped = released as Partial<Released> | null;
  return {
    ...found,
    pull,
    released: shipped?.stable?.name ?? shipped?.any?.name ?? null,
    link: `https://github.com/${row.owner}/${row.name}/commit/${found.sha}`,
    checks: checked
      ? {
          state: checked.checks as PullChecks,
          pull: checked.number,
          head: checked.headSha === found.sha,
        }
      : null,
  };
}
