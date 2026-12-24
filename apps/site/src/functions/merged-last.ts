import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { mergedLastOf } from "#/server/merged-last";
import { profileDeps, profileViewer } from "#/server/viewer";

/** The pull requests somebody merged last, from one read of GitHub. */
export const getMergedLast = createServerFn({ method: "GET" })
  .validator(z.object({ login: z.string().min(1).max(39) }))
  .handler(({ data }) => mergedLastOf(profileDeps(), profileViewer(getRequest()), data.login));
