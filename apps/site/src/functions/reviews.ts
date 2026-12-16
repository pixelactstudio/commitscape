import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { fileReviewers, reviewedFiles } from "#/server/review-comments";
import { deps, viewerOf } from "#/server/viewer";

const repo = z.object({ owner: z.string().min(1).max(100), repo: z.string().min(1).max(100) });

/** Who left review comments on a file, or under a folder, over the last year. */
export const getFileReviewers = createServerFn({ method: "GET" })
  .validator(repo.extend({ path: z.string().min(1).max(1000) }))
  .handler(({ data }) =>
    fileReviewers(deps(), viewerOf(getRequest()), data.owner, data.repo, data.path),
  );

/** The files a GitHub login left review comments on over the last year. */
export const getReviewedFiles = createServerFn({ method: "GET" })
  .validator(repo.extend({ login: z.string().min(1).max(60) }))
  .handler(({ data }) =>
    reviewedFiles(deps(), viewerOf(getRequest()), data.owner, data.repo, data.login),
  );
