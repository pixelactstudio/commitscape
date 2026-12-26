import "@tanstack/react-start/server-only";
import { and, eq, or } from "drizzle-orm";
import {
  key,
  pullOf,
  type CodePull,
  type CommitDetail,
  type CommitPatch,
  type PullChecks,
  type PullState,
  type Released,
} from "@commitscape/data";
import { cachedGet, indexCommit, schema } from "@commitscape/server";
import { TOKEN_LOST } from "#/lib/token-lost";
import { COMMITS_UNAVAILABLE } from "./commits";
import { apiOf } from "./github";
import { Refused, SiteError } from "./http";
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

const COMMIT_TTL = 30 * 86_400;

type Gh = Record<string, unknown>;

const text = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : 0);

const FILES_A_PAGE = 300;
const FILE_PAGES = 10;

/** A commit's whole message and each file's changed lines, which only GitHub has, asked with the signed-in person's own token and kept for them. Addresses written in the message are left out. GitHub lists 300 files a page: the first page, or with `rest` every page after it up to GitHub's 3,000 files. `more` says it lists more files than these hold. */
export async function commitPatch(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  sha: string,
  rest = false,
): Promise<CommitPatch> {
  const row = await readable(deps, viewer, owner, name);
  const s = await viewer.session();
  const token = s ? await viewer.token() : null;
  if (!s) throw new SiteError(401, "Sign in with GitHub to read the change.");
  if (!token) throw new SiteError(401, TOKEN_LOST, { reason: "token_lost" });
  const url = `${apiOf(deps.github)}/repos/${row.owner}/${row.name}/commits/${sha}`;
  const read = async (page: number) => {
    const answer = await cachedGet<Gh>(deps.db, {
      url: page === 1 ? url : `${url}?page=${page}`,
      token,
      scope: `user:${s.userId}`,
      ttl: COMMIT_TTL,
      fetcher: deps.github.fetcher,
    });
    if ([401, 403, 404, 422].includes(answer.status))
      throw new Refused("GitHub did not let your token read this commit.");
    const body = answer.status >= 200 && answer.status < 300 ? answer.body : null;
    if (!body?.commit || !Array.isArray(body.files))
      throw new SiteError(502, "GitHub could not be asked just now. Try again in a moment.");
    return { body, files: body.files as Gh[] };
  };
  let page = rest ? 2 : 1;
  const { body, files } = await read(page);
  let more = files.length === FILES_A_PAGE;
  while (rest && more && page < FILE_PAGES) {
    const next = (await read(++page)).files;
    files.push(...next);
    more = next.length === FILES_A_PAGE;
  }
  const stats = (body.stats ?? {}) as Gh;
  return {
    message: text((body.commit as Gh).message).replace(/ ?<([^<>\s]*)>/g, (all, held: string) =>
      held.includes("@") ? "" : all,
    ),
    files: files.map((f) => ({
      path: text(f.filename),
      old: text(f.previous_filename) || null,
      added: num(f.additions),
      removed: num(f.deletions),
      patch: text(f.patch) || null,
    })),
    added: num(stats.additions),
    removed: num(stats.deletions),
    more,
  };
}
