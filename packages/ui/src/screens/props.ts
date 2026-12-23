import type { ReactNode } from "react";
import type { Params } from "@commitscape/data";
import type { Meta } from "@commitscape/data";
import { NO_DRILL, type Drill, type Go, type Route } from "../route";
import * as to from "../to";

export type ScreenProps = {
  meta: Meta;
  route: Route;
  go: Go;
  params: Params;
  viewer?: string | null;
  licence?: string | null;
  about?: string | null;
  /** The page's Window control, for a screen that shows it beside its drawing on a phone. */
  windowControl?: ReactNode;
};

/** What a screen needs to say what its page bar shows. */
export type NamedProps = ScreenProps & {
  hrefOf: (target: to.Target) => string;
  share?: ReactNode;
};

export type ScreenBar = {
  title?: ReactNode;
  crumb?: { page: string; href: string };
  actions?: ReactNode;
  /** What stands in place of the actions every page of the repository has. */
  instead?: ReactNode;
  /** False where the page draws its own actions on a phone. */
  phoneActions?: boolean;
};

export function folderOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i + 1);
}

/** Where a click on a person, a file, a folder or a number of commits goes: the same Report, another screen or the Code window over this one. */
export function openers(go: ScreenProps["go"], route: Route) {
  const open = (target: to.Target) => go(to.routeTo(route, target));
  return {
    person: (id: number) => open(to.person(id)),
    file: (path: string) => open(to.file(path)),
    code: (path: string, line?: number) => open(to.file(path, line)),
    folder: (path: string) => open(to.folder(path)),
    commits: (drill: Drill) =>
      go({
        screen: "commits",
        id: undefined,
        file: undefined,
        q: undefined,
        tab: undefined,
        ...NO_DRILL,
        merges: "out",
        ...drill,
      }),
  };
}
