import "@tanstack/react-start/server-only";
import type { Lookup } from "@commitscape/data";
import { SiteError } from "./http";
import { lookup, type Deps, type Viewer } from "./repos";
import { comparedNames } from "#/lib/compare";

/** What the Site knows of each compared repository, in the order asked: a private one the viewer cannot see reads as not found, like on its own page. Two to four distinct repositories, else a 400. */
export async function compareOf(deps: Deps, viewer: Viewer, names: string[]): Promise<Lookup[]> {
  const asked = comparedNames(names);
  if (!asked) throw new SiteError(400, "Compare two to four repositories, each named owner/name.");
  return Promise.all(asked.map((n) => lookup(deps, viewer, n.owner, n.name)));
}
