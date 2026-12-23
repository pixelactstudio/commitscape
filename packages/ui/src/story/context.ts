import { createContext, useContext } from "react";
import type { PersonRef } from "@commitscape/data";
import { LoginsContext } from "../help";

export type RepoFacts = {
  owner: string;
  name: string;
  visibility?: string | null;
  about?: string | null;
  language?: string | null;
  stars?: number | null;
  license?: string | null;
  archived?: boolean;
  viewer?: string | null;
};

export const RepoContext = createContext<RepoFacts | null>(null);

/** What the Site knows of the repository on screen beyond its Report: its name, visibility, GitHub description and who is looking. */
export function useRepo(): RepoFacts | null {
  return useContext(RepoContext);
}

/** Whether a person of the Report is the one looking at it, by their GitHub login. */
export function useIsYou(): (
  person: Pick<PersonRef, "id" | "login"> | null | undefined,
) => boolean {
  const viewer = useContext(RepoContext)?.viewer?.toLowerCase() ?? null;
  const logins = useContext(LoginsContext);
  return (person) => {
    if (!viewer || !person) return false;
    const login = person.login ?? logins.get(person.id) ?? null;
    return login !== null && login.toLowerCase() === viewer;
  };
}
