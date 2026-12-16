import { createContext } from "react";

export type SiteHit = {
  id: string;
  group: string;
  label: string;
  href: string;
  hint?: string;
  face?: string | null;
  kind: "person" | "repo" | "versus" | "search";
};

export type SiteSearch = {
  bootstrap: () => SiteHit[] | Promise<SiteHit[]>;
  search: (query: string) => Promise<SiteHit[]>;
  open: (href: string) => void;
};

/** The Site-wide search (repositories and people), offered to every command menu inside it, a Report's included. */
export const SiteSearchContext = createContext<SiteSearch | null>(null);
