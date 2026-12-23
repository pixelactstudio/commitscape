import "@tanstack/react-start/server-only";
import { SiteError } from "./http";
import { projectsOf } from "./projects";
import { requestBuild, type Deps, type Viewer } from "./repos";

export const READ_ALL_MAX = 20;

export type ReadAll =
  | { state: "sign_in"; words: string }
  | { state: "not_found"; owner: string }
  | { state: "reading"; done: number; of: number }
  | { state: "ok"; queued: string[]; failed: string[]; limited: boolean; left: number };

/** Queues Builds of up to twenty of an account's repositories that have no Report, most recently pushed first, through the usual Build requests and their limits. Archived ones and private ones commitscape's GitHub App cannot read are never asked for; `left` says how many more could be read after these. */
export async function readAll(deps: Deps, viewer: Viewer, owner: string): Promise<ReadAll> {
  const found = await projectsOf(deps, viewer, owner);
  if (found.state !== "ok") return found;
  const wanted = found.projects
    .filter((p) => p.readAt === null && !p.archived && !p.reading && p.readable !== "app")
    .sort((a, b) => (b.pushedAt ?? 0) - (a.pushedAt ?? 0));
  const done: Extract<ReadAll, { state: "ok" }> = {
    state: "ok",
    queued: [],
    failed: [],
    limited: false,
    left: 0,
  };
  const turn = wanted.slice(0, READ_ALL_MAX);
  for (const p of turn) {
    const full = `${p.owner}/${p.name}`;
    try {
      const state = await requestBuild(deps, viewer, p.owner, p.name);
      if (state.build?.state === "queued" || state.build?.state === "running")
        done.queued.push(full);
      else done.failed.push(full);
    } catch (e) {
      const status = e instanceof SiteError ? e.status : 500;
      if (status === 429 || status === 503) {
        done.limited = true;
        done.left = wanted.length - done.queued.length;
        return done;
      }
      done.failed.push(full);
    }
  }
  done.left = wanted.length - done.queued.length;
  return done;
}
