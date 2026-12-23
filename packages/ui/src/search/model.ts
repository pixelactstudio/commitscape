import type { ReactNode } from "react";
import type { Icon } from "../ds/Button";

export type SearchKindId =
  | "file"
  | "pull"
  | "person"
  | "branch"
  | "release"
  | "commit"
  | "package"
  | "repository"
  | "issue"
  | "page"
  | "action"
  | "github";

export type SearchHit = {
  /** The same thing found twice has the same id, so it is listed once. */
  id: string;
  kind: SearchKindId;
  title: string;
  detail?: string;
  /** What it is or what Enter does, on the right. */
  word?: string;
  icon?: Icon;
  lead?: ReactNode;
  /** How close it stands to what was typed, when its name does not say it: 0 first, 5 last. */
  far?: number;
  /** It is in the repository on screen. */
  near?: boolean;
  /** Its repository, `owner/name`, when it is in one. */
  repo?: string;
  /** What Enter does with it, when that is not to open it. */
  enter?: string;
  /** The group it stands in when not the one of its kind, like Open or Merged. */
  group?: string;
  href?: string;
  run?: () => void;
  external?: boolean;
  copy?: string;
  map?: () => void;
  preview?: () => ReactNode;
};

export type SearchGroup = { id: string; label: string; hits: SearchHit[]; note?: string };
