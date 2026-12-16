import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { issueDetail, issueStats, listIssues } from "#/server/issues";
import { deps, viewerOf } from "#/server/viewer";

const repo = z.object({ owner: z.string().min(1).max(100), repo: z.string().min(1).max(100) });

const span = {
  window: z.enum(["30d", "90d", "1y", "all"]).optional(),
  from: z.number().int().min(0).max(1_000_000).optional(),
  to: z.number().int().min(0).max(1_000_000).optional(),
};

/** A repository's issues from Postgres, filtered and a page at a time, each with the pull requests that close it. */
export const getIssues = createServerFn({ method: "GET" })
  .validator(
    repo.extend({
      state: z.enum(["open", "closed", "all"]).optional(),
      author: z.string().max(60).optional(),
      label: z.string().min(1).max(100).optional(),
      q: z.string().max(200).optional(),
      page: z.number().int().min(1).max(10_000).optional(),
      ...span,
    }),
  )
  .handler(({ data }) => listIssues(deps(), viewerOf(getRequest()), data.owner, data.repo, data));

/** What a repository's issues add up to over the Window: opened, closed, the backlog over time and who opened and closed them. */
export const getIssueStats = createServerFn({ method: "GET" })
  .validator(repo.extend(span))
  .handler(({ data }) => issueStats(deps(), viewerOf(getRequest()), data.owner, data.repo, data));

/** One issue with the pull requests that close it and the commit that shipped it. */
export const getIssue = createServerFn({ method: "GET" })
  .validator(repo.extend({ number: z.number().int().min(1) }))
  .handler(({ data }) =>
    issueDetail(deps(), viewerOf(getRequest()), data.owner, data.repo, data.number),
  );
