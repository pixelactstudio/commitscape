import type { AppState } from "./projects";

export const APP_NAME = "commitscape’s GitHub App";

export const NO_APP_HERE =
  "This server has no GitHub App set up, so it cannot read private repositories.";

export const PRIVATE_REPOSITORY = `A private repository can be read only through ${APP_NAME}, installed on the account that owns it.`;

/** What a private repository needs before it can be read, in the same words on its own page, in Repositories and on its organisation's page. */
export function privateWords(
  owner: string,
  app: Pick<AppState, "configured" | "installed" | "covers"> | null,
  count = 1,
): string {
  const them = count === 1 ? "private project" : "private projects";
  const these = count === 1 ? "this one" : `these ${count}`;
  if (app && !app.configured) return `${NO_APP_HERE} It cannot read ${these}.`;
  if (app?.installed && app.covers === "selected")
    return `${APP_NAME} is installed on ${owner}, but not on ${count === 1 ? "this one" : `${count} of its ${them}`}.`;
  return `A ${count === 1 ? "private project" : `${count} private projects`} can be read only through ${APP_NAME}, installed on ${owner}.`;
}

/** The request to send an owner of an organisation who can install the App. */
export function installRequest(owner: string, link: string | null): string {
  return `Could you install ${APP_NAME} on ${owner}? It lets commitscape read our private repositories, so we can see who looks after what.${link ? ` ${link}` : ""}`;
}
