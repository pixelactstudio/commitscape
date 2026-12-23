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

export type FrameNav = {
  home: string;
  onSearch?: () => void;
  top?: readonly NavEntry[];
  groups: readonly NavGroup[];
  switcher?: SwitcherModel | null;
  account?: AccountModel | null;
  read?: ReadModel | null;
  extra?: ReactNode;
  visitor?: { whatIsThis: string; repository?: string; onSignIn: () => void } | null;
  place: string;
  page: string;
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
