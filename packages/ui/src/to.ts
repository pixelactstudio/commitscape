import { NO_DRILL, screenRoute, type Route } from "./route";

export type Target = Partial<Route>;

const folderPath = (path: string) =>
  path === "" || path === "/" ? "/" : path.endsWith("/") ? path : `${path}/`;

/** Where a person in this Report is: the People screen open on them. */
export const person = (id: number): Target => ({ screen: "people", id });

/** A person's commits on the Commits screen, merges hidden. */
export const personCommits = (id: number): Target => ({
  screen: "commits",
  ...NO_DRILL,
  merges: "out",
  who: id,
});

/** The merged pull requests a GitHub login opened. */
export const pullsBy = (login: string): Target => ({
  screen: "pulls",
  state: "merged",
  author: login,
});

/** The merged pull requests a GitHub login reviewed. */
export const reviewedBy = (login: string): Target => ({
  screen: "pulls",
  state: "merged",
  reviewer: login,
});

/** A file on the Code screen, at a line when one is given. */
export const file = (path: string, line?: number): Target => ({ screen: "code", code: path, line });

/** A folder on the Code screen. */
export const folder = (path: string): Target => ({
  screen: "code",
  code: folderPath(path),
  line: undefined,
});

/** The commits under a path. */
export const under = (path: string): Target => ({
  screen: "commits",
  ...NO_DRILL,
  merges: "out",
  under: path,
});

/** One commit, on its own page. */
export const commit = (sha: string): Target => ({ screen: "commits", sha });

/** One pull request. */
export const pull = (n: number): Target => ({ screen: "pulls", pr: n });

/** One issue on the Issues screen. */
export const issue = (n: number): Target => ({ screen: "issues", issue: n });

/** The issues a GitHub login opened. */
export const issuesBy = (login: string): Target => ({ screen: "issues", author: login });

/** One release. */
export const release = (tag: string): Target => ({ screen: "releases", tag });

/** The commits a release brought, from its base, on the Commits screen. */
export const releaseCommits = (tag: string, base?: string | null): Target => ({
  screen: "commits",
  ...NO_DRILL,
  tag,
  base: base ?? undefined,
});

/** The branches; a branch with a pull request opens that. */
export const branch = (pr?: number | null): Target => (pr ? pull(pr) : { screen: "branches" });

/** One branch, on its own page. */
export const branchPage = (name: string): Target => ({ screen: "branches", branch: name });

/** One dependency on the Dependencies screen. */
export const dep = (ecosystem: string, name: string): Target => ({
  screen: "deps",
  eco: ecosystem,
  find: name,
});

/** The whole route a target opens from the one on view: the Window and Focus kept, the old screen's own params dropped; a target without a screen opens over the one on view. */
export function routeTo(route: Route, target: Target): Route {
  return target.screen === undefined
    ? { ...route, ...target }
    : { ...screenRoute(route, target.screen), ...target, screen: target.screen };
}
