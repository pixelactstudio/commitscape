import { createContext, useContext } from "react";

export type RepoFacts = {
  owner: string;
  name: string;
  visibility?: string | null;
  about?: string | null;
  language?: string | null;
  stars?: number | null;
  license?: string | null;
  archived?: boolean;
};

export const RepoContext = createContext<RepoFacts | null>(null);

/** What the Site knows of the repository on screen beyond its Report: its name, visibility and GitHub description. */
export function useRepo(): RepoFacts | null {
  return useContext(RepoContext);
}
