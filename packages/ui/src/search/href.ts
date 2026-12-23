import { queryOf } from "../route";
import { routeTo, type Target } from "../to";

/** The address of a place in a repository's Report. */
export function reportHref(repo: string, target: Target): string {
  return `/gh/${repo}${queryOf(routeTo({ screen: "overview" }, target))}`;
}
