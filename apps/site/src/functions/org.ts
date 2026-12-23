import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { env } from "#/server/env";
import { orgOf, readAll, viewerOrgs } from "#/server/org";
import { projectsOf, projectUse } from "#/server/projects";
import { deps, viewerOf } from "#/server/viewer";

const ownerInput = z.object({ owner: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/) });

const installLink = () =>
  env.GITHUB_APP_SLUG ? `https://github.com/apps/${env.GITHUB_APP_SLUG}/installations/new` : null;

/** An organisation's or user's repositories for the signed-in viewer, with the GitHub App's install link. */
export const getOrg = createServerFn({ method: "GET" })
  .validator(ownerInput)
  .handler(async ({ data }) => ({
    ...(await orgOf(deps(), viewerOf(getRequest()), data.owner)),
    install: installLink(),
  }));

/** Queues Builds of up to twenty of an account's unread repositories, with the GitHub App's install link for the private ones it cannot read. */
export const readAllOrg = createServerFn({ method: "POST" })
  .validator(ownerInput)
  .handler(async ({ data }) => ({
    ...(await readAll(deps(), viewerOf(getRequest()), data.owner)),
    install: installLink(),
  }));

/** The organisations the signed-in viewer belongs to. */
export const getMyOrgs = createServerFn({ method: "GET" }).handler(() =>
  viewerOrgs(deps(), viewerOf(getRequest())),
);

/** Every project of an account: who looks after it, whom to ask when nobody does, its weeks and its open pull requests. */
export const getProjects = createServerFn({ method: "GET" })
  .validator(ownerInput)
  .handler(async ({ data }) => ({
    ...(await projectsOf(deps(), viewerOf(getRequest()), data.owner)),
    install: installLink(),
  }));

/** Which of an account's projects use another of them, and how many vulnerable dependencies each has. */
export const getProjectUse = createServerFn({ method: "GET" })
  .validator(ownerInput)
  .handler(({ data }) => projectUse(deps(), viewerOf(getRequest()), data.owner));
