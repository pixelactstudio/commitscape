import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { env } from "#/server/env";
import { viewerOrgs } from "#/server/org";
import { readAll } from "#/server/org-read";
import { projectsOf, projectUse } from "#/server/projects";
import { deps, viewerOf } from "#/server/viewer";

const ownerInput = z.object({ owner: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/) });

/** Queues Builds of up to twenty of an account's repositories that have no Report, those the GitHub App can read among the private ones. */
export const readAllOrg = createServerFn({ method: "POST" })
  .validator(ownerInput)
  .handler(({ data }) => readAll(deps(), viewerOf(getRequest()), data.owner));

/** The organisations the signed-in viewer belongs to. */
export const getMyOrgs = createServerFn({ method: "GET" }).handler(() =>
  viewerOrgs(deps(), viewerOf(getRequest())),
);

/** Every project of an account as GitHub describes it, and of those with a Report as the Report does: who looks after it, whom to ask when nobody does, its months and its open pull requests. While a large account is still being read it answers how far that is. */
export const getProjects = createServerFn({ method: "GET" })
  .validator(ownerInput)
  .handler(({ data }) =>
    projectsOf(
      deps(),
      viewerOf(getRequest()),
      data.owner,
      undefined,
      null,
      undefined,
      env.GITHUB_APP_SLUG,
    ),
  );

/** Which of an account's projects use another of them, and how many vulnerable dependencies each has. */
export const getProjectUse = createServerFn({ method: "GET" })
  .validator(ownerInput)
  .handler(({ data }) => projectUse(deps(), viewerOf(getRequest()), data.owner));
