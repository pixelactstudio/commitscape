import "@tanstack/react-start/server-only";
import { and, eq } from "drizzle-orm";
import {
  GIT_FORMAT,
  type GitBranchCommit,
  type GitBranchFile,
  type GitBranchLive,
} from "@commitscape/data";
import { schema } from "@commitscape/server";
import { GITHUB_TTL } from "./github";
import { Refused, SiteError } from "./http";
import { readerFor, spendLines } from "./pull-github";
import { readable, type Deps, type Viewer } from "./repos";

const { repoBranches, repoGit } = schema;

const NAME_MAX = 255;
const FILES_CAP = 300;

type Gh = Record<string, unknown>;

const unprintable = (ch: string) => ch.charCodeAt(0) < 32 || ch === "\u007f";

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const list = (v: unknown): Gh[] => (Array.isArray(v) ? (v as Gh[]) : []);
const seconds = (v: unknown): number => {
  const at = typeof v === "string" ? Date.parse(v) : Number.NaN;
  return Number.isFinite(at) ? Math.floor(at / 1000) : 0;
};

const commitOf = (c: Gh): GitBranchCommit => {
  const info = (c.commit ?? {}) as Gh;
  const author = (info.author ?? {}) as Gh;
  const login = text((c.author as Gh | null)?.login);
  return {
    sha: text(c.sha),
    subject: text(info.message).split("\n", 1)[0]?.slice(0, 300) ?? "",
    author: text(author.name) || login,
    at: seconds(author.date),
  };
};

const fileOf = (f: Gh): GitBranchFile => {
  const status = text(f.status);
  const bare = typeof f.patch !== "string" && count(f.changes) === 0;
  const blind = bare && (status === "added" || status === "modified");
  return {
    path: text(f.filename),
    added: blind ? null : count(f.additions),
    removed: blind ? null : count(f.deletions),
  };
};

/** What a branch the last Build kept nothing of changes against the default branch, read from GitHub with the signed-in person's own token: its commits newest first and its files, most changed first. Someone signed out is told that nothing was read, and spends no request. A branch GitHub no longer has is a 404 that says so. */
export async function branchLive(
  deps: Deps,
  viewer: Viewer,
  owner: string,
  name: string,
  branch: string,
): Promise<GitBranchLive> {
  if (branch === "" || branch.length > NAME_MAX || [...branch].some(unprintable))
    throw new SiteError(400, "That is not a branch.");
  const row = await readable(deps, viewer, owner, name);
  const [[git], [named]] = await Promise.all([
    deps.db.select({ branch: repoGit.branch }).from(repoGit).where(eq(repoGit.repoId, row.id)),
    deps.db
      .select({ name: repoBranches.name })
      .from(repoBranches)
      .where(and(eq(repoBranches.repoId, row.id), eq(repoBranches.name, branch)))
      .limit(1),
  ]);
  if (!git || !named || branch === git.branch) throw new SiteError(404, "No such branch.");
  const reader = await readerFor(deps, viewer, row, false);
  if (!reader) return { read: false };
  await spendLines(deps, reader);
  const got = await reader.get<Gh>(
    `/compare/${encodeURIComponent(git.branch)}...${encodeURIComponent(branch)}`,
    GITHUB_TTL.pull,
  );
  if (got.status === 404)
    throw new SiteError(
      404,
      "GitHub no longer has this branch. It was deleted after the last read.",
    );
  if (got.status === 401 || got.status === 403)
    throw new Refused("GitHub did not let your token read this branch.");
  if (got.status < 200 || got.status >= 300 || !got.body)
    throw new SiteError(502, "GitHub could not be asked just now. Try again in a moment.");
  const commits = list(got.body.commits).map(commitOf).reverse();
  const files = list(got.body.files);
  const ordered = files
    .map((f) => ({ file: fileOf(f), changed: count(f.changes) }))
    .sort((a, b) => b.changed - a.changed)
    .map((f) => f.file);
  const ahead = count(got.body.ahead_by);
  return {
    read: true,
    cut: ahead > commits.length || files.length >= FILES_CAP,
    detail: {
      v: GIT_FORMAT,
      name: branch,
      against: git.branch,
      commits,
      commitsTotal: Math.max(ahead, commits.length),
      files: ordered,
      filesTotal: ordered.length,
      added: ordered.reduce((n, f) => n + (f.added ?? 0), 0),
      removed: ordered.reduce((n, f) => n + (f.removed ?? 0), 0),
    },
  };
}
