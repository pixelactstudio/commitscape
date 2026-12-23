import { createContext, useContext, type ReactNode } from "react";
import type {
  AccountModel,
  FrameNav,
  NavEntry,
  NavGroup,
  SwitcherChoice,
  SwitcherOrganisation,
} from "./model";

export type SiteParts = {
  home: string;
  onSearch?: () => void;
  top: readonly NavEntry[];
  account: AccountModel | null;
  visitor: { whatIsThis: string; onSignIn: () => void } | null;
  homeEntry: FrameNav["homeEntry"];
  others: readonly NavGroup[];
  choices: readonly SwitcherChoice[];
  organisations: readonly SwitcherOrganisation[];
  back: string | null;
  add?: { label: string; href: string };
  all?: { label: string; href: string };
  onUnpin?: (choice: SwitcherChoice) => void;
  extra?: ReactNode;
};

const NONE: SiteParts = {
  home: "/",
  top: [],
  account: null,
  visitor: null,
  homeEntry: null,
  others: [],
  choices: [],
  organisations: [],
  back: null,
};

export const SitePartsContext = createContext<SiteParts>(NONE);

/** What every page's frame shares and only the Site knows: Home, you, your repositories and Search. */
export function useSiteParts(): SiteParts {
  return useContext(SitePartsContext);
}
