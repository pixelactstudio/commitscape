import type { ReactNode } from "react";
import type { Icon } from "../Button";
import type { ToastKind } from "../Toast";

export type NavEntry = {
  id: string;
  label: string;
  icon: Icon;
  lead?: ReactNode;
  href: string;
  current?: boolean;
  count?: number | null;
  shortcut?: string;
};

export type NavGroup = { label?: string; items: readonly NavEntry[] };

export type SwitcherChoice = {
  id: string;
  owner: string;
  name: string;
  href: string;
  current?: boolean;
  pinned?: boolean;
  weeks?: readonly number[] | null;
  waiting?: number | null;
};

export type SwitcherModel = {
  kind: "repository" | "you" | "organisation";
  name: string;
  owner?: string;
  weeks?: readonly number[] | null;
  login?: string | null;
  choices: readonly SwitcherChoice[];
  add?: { label: string; href: string };
  all?: { label: string; href: string };
  onUnpin?: (choice: SwitcherChoice) => void;
};

export type AccountItem = {
  id: string;
  label: string;
  icon: Icon;
  href?: string;
  onSelect?: () => void;
  harm?: boolean;
};

export type AccountModel = { name: string; login: string | null; items: readonly AccountItem[] };

export type ReadModel = {
  words: string;
  sha?: string | null;
  progress?: number | null;
  failed?: boolean;
  again?: { label: string; onClick: () => void; busy?: boolean };
};

/** Somebody without an account: what this is, and the one place that offers an account. `reason` says why here; `note` stands in its place; `bar` is the phone's line on top. */
export type Visitor = {
  whatIsThis: string;
  repository?: string;
  reason?: string;
  note?: ReactNode;
  bar?: boolean;
  onSignIn: () => void;
};

export type FrameNav = {
  home: string;
  onSearch?: () => void;
  top?: readonly NavEntry[];
  groups: readonly NavGroup[];
  switcher?: SwitcherModel | null;
  account?: AccountModel | null;
  read?: ReadModel | null;
  extra?: ReactNode;
  visitor?: Visitor | null;
  place: string;
  page: ReactNode;
  /** What stands for the place on a phone, when it is not the signed-in person or a repository. */
  lead?: ReactNode;
  homeEntry?: { href: string; current?: boolean; waiting?: number | null } | null;
  others?: readonly NavGroup[];
};

export type Note = {
  kind?: ToastKind;
  text: string;
  action?: { label: string; onClick: () => void };
};

/** The places above the pages: on the pages of a repository or an organisation only Home, since those have a list of their own. */
export const topOf = (nav: FrameNav): readonly NavEntry[] =>
  (nav.top ?? []).filter(
    (entry) => entry.id === "home" || !nav.switcher || nav.switcher.kind === "you",
  );
