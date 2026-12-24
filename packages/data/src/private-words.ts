import type { AppState } from "./projects";

export const APP_NAME = "commitscape’s GitHub App";

export const NO_APP_HERE = "this server has no GitHub App set up.";

export const PRIVATE_REPOSITORY = `A private repository can be read only through ${APP_NAME}, installed on the account that owns it.`;

/** What a private repository needs before it can be read, in the same words on its own page, in Repositories and on its organisation's page. */
export function privateWords(
  owner: string,
  app: Pick<AppState, "configured" | "installed" | "covers"> | null,
  count = 1,
): string {
  const some = count === 1 ? "A private project" : `${count} private projects`;
  if (app && !app.configured) return `${some} cannot be read here: ${NO_APP_HERE}`;
  if (app?.installed && app.covers === "selected")
    return `${APP_NAME} is installed on ${owner}, but not on ${count === 1 ? "this private project" : `${count} of its private projects`}.`;
  return `${some} can be read only through ${APP_NAME}, installed on ${owner}.`;
}

/** The request to send an owner of an organisation who can install the App. */
export function installRequest(owner: string, link: string | null): string {
  return `Could you install ${APP_NAME} on ${owner}? It lets commitscape read our private repositories, so we can see who looks after what.${link ? ` ${link}` : ""}`;
}
