import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { branchLive } from "#/server/branch-github";
import { branchesOf, branchInsight, gitStatus, pathHistory } from "#/server/git";
import { commitDetail, commitPatch } from "#/server/commit";
import { deps, viewerOf } from "#/server/viewer";

const repo = z.object({ owner: z.string().min(1).max(100), repo: z.string().min(1).max(100) });

/** What git data a repository has: the version its files are addressed by, and the counts. */
export const getGitStatus = createServerFn({ method: "GET" })
  .validator(repo)
  .handler(({ data }) => gitStatus(deps(), viewerOf(getRequest()), data.owner, data.repo));

/** A repository's branches as its last Build stored them, for the page drawn on the server. */
export const getBranches = createServerFn({ method: "GET" })
  .validator(repo)
  .handler(({ data }) => branchesOf(deps(), viewerOf(getRequest()), data.owner, data.repo));

/** How a file or folder has changed: how many commits, and the newest with who made them. */
export const getPathHistory = createServerFn({ method: "GET" })
  .validator(repo.extend({ path: z.string().max(1000) }))
  .handler(({ data }) =>
    pathHistory(deps(), viewerOf(getRequest()), data.owner, data.repo, data.path),
  );

/** Who holds the files a branch changes, and which of them the default branch changed after the branch left it. */
export const getBranchInsight = createServerFn({ method: "GET" })
  .validator(repo.extend({ position: z.number().int().min(0).max(100_000) }))
  .handler(({ data }) =>
    branchInsight(deps(), viewerOf(getRequest()), data.owner, data.repo, data.position),
  );

/** What a branch changes against the default branch, read from GitHub with the signed-in person's own token when the last Build kept nothing of it. */
export const getBranchLive = createServerFn({ method: "GET" })
  .validator(repo.extend({ branch: z.string().min(1).max(255) }))
  .handler(({ data }) =>
    branchLive(deps(), viewerOf(getRequest()), data.owner, data.repo, data.branch),
  );

/** One commit by its hash or the start of one: who made it, its files, its pull request and its release. */
export const getCommit = createServerFn({ method: "GET" })
  .validator(repo.extend({ sha: z.string().regex(/^[0-9a-f]{7,64}$/) }))
  .handler(({ data }) =>
    commitDetail(deps(), viewerOf(getRequest()), data.owner, data.repo, data.sha),
  );

/** A commit's whole message and its changed lines, read from GitHub with the signed-in person's own token. */
export const getCommitPatch = createServerFn({ method: "GET" })
  .validator(
    repo.extend({ sha: z.string().regex(/^[0-9a-f]{40,64}$/), rest: z.boolean().optional() }),
  )
  .handler(({ data }) =>
    commitPatch(deps(), viewerOf(getRequest()), data.owner, data.repo, data.sha, data.rest),
  );
