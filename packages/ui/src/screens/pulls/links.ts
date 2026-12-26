import { useContext, useMemo } from "react";
import { useGit } from "../../git/source";
import { LoginsContext } from "../../reader";
import type { PullLinks } from "../../pulls/links";
import type { PullsView } from "../../pulls/PullsBar";
import { routeTo, commit, file, issue, person } from "../../to";
import type { Route } from "../../route";

/** Which of its lists the Pull requests page shows. */
export function viewOf(route: Pick<Route, "tab" | "state">): PullsView {
  if (route.tab === "time") return "time";
  return route.state === "merged" || route.state === "closed" || route.state === "all"
    ? route.state
    : "open";
}

/** Where the tabs of the Pull requests page lead. */
export function tabHrefs(href: (route: Route) => string, route: Route) {
  const base: Route = {
    ...route,
    screen: "pulls",
    pr: undefined,
    id: undefined,
    page: undefined,
    by: undefined,
    tab: undefined,
    state: undefined,
  };
  return {
    open: href(base),
    merged: href({ ...base, state: "merged" }),
    closed: href({ ...base, state: "closed" }),
    time: href({ ...base, tab: "time" }),
  };
}

/** Where the names, files and numbers on a pull request lead. */
export function useLinks(route: Route): PullLinks {
  const git = useGit();
  const logins = useContext(LoginsContext);
  return useMemo(() => {
    const ids = new Map([...logins].map(([id, login]) => [login.toLowerCase(), id]));
    return {
      pull: (number) =>
        git.href({ ...route, screen: "pulls", pr: number, id: undefined, tab: undefined }),
      pullTab: (number, tab) =>
        git.href({ ...route, screen: "pulls", pr: number, id: undefined, tab }),
      person: (login) => {
        const id = ids.get(login.toLowerCase());
        return id === undefined ? undefined : git.href(routeTo(route, person(id)));
      },
      file: (path) => git.href(routeTo(route, file(path))),
      commit: (sha) => git.href(routeTo(route, commit(sha))),
      issue: (number) => (git.issue ? git.href(routeTo(route, issue(number))) : undefined),
      github: git.github,
    };
  }, [git, route, logins]);
}
