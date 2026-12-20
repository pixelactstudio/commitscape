import type { EngineRepo, ProfileRepo } from "@commitscape/data";
import type { DashboardRepo } from "#/server/dashboard";

export type StandRow = {
  owner: string;
  name: string;
  language: string | null;
  commits: number;
  state: "report" | "building" | "none";
  progress: number | null;
  engine: EngineRepo | null;
};

const idOf = (owner: string, name: string) => `${owner}/${name}`.toLowerCase();

/** Every repository a person works in, for Where you stand: those with a Report (where their Standings are), then those being built, then those with commits of theirs but no Report yet; never one without a commit of theirs. */
export function standRows(
  engine: readonly EngineRepo[],
  profile: readonly ProfileRepo[],
  installed: readonly DashboardRepo[],
): StandRow[] {
  const byId = new Map<string, StandRow>();
  const lang = new Map(profile.map((p) => [idOf(p.owner, p.name), p.language]));
  const built = new Map(installed.map((r) => [r.id, r]));
  for (const e of engine)
    byId.set(idOf(e.owner, e.name), {
      owner: e.owner,
      name: e.name,
      language:
        lang.get(idOf(e.owner, e.name)) ?? built.get(idOf(e.owner, e.name))?.language ?? null,
      commits: e.commits,
      state: "report",
      progress: null,
      engine: e,
    });
  for (const p of profile) {
    const id = idOf(p.owner, p.name);
    if (byId.has(id) || p.commits <= 0) continue;
    const d = built.get(id);
    byId.set(id, {
      owner: p.owner,
      name: p.name,
      language: p.language,
      commits: p.commits,
      state: d && (d.report === "building" || d.report === "queued") ? "building" : "none",
      progress: d?.progress ?? null,
      engine: null,
    });
  }
  const rank = { report: 0, building: 1, none: 2 } as const;
  return [...byId.values()].sort((a, b) => rank[a.state] - rank[b.state] || b.commits - a.commits);
}
