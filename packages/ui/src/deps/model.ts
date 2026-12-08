import type { Dependency, DepStatus } from "@commitscape/data";

export const DEP_STATUSES: readonly DepStatus[] = ["retired", "abandoned", "one_person", "quiet", "healthy", "unknown"];

export const FLAGGED: ReadonlySet<DepStatus> = new Set<DepStatus>(["retired", "abandoned", "one_person"]);

export const STATUS_WORDS: Record<DepStatus, { title: string; words: string }> = {
  retired: { title: "Retired", words: "Deprecated on its registry, or archived on GitHub" },
  abandoned: { title: "Abandoned", words: "No commit and no release in the last 365 days" },
  one_person: { title: "One person", words: "One person made more than 80% of its commits in the last year" },
  quiet: { title: "Quiet", words: "No one made 3 commits in the last 90 days" },
  healthy: { title: "Healthy", words: "Kept by more than one person, with a Maintainer" },
  unknown: { title: "Unknown", words: "Its repository was not read: none was found, or GitHub was not asked" },
};

export type DepFilter = { status?: string; ecosystem?: string };

export type DepGroup = { status: DepStatus; packages: Dependency[] };

/** Whether a dependency's status needs a look: retired, abandoned or one person. */
export function isFlagged(dep: Pick<Dependency, "status">): boolean {
  return FLAGGED.has(dep.status);
}

function shown(dep: Dependency, filter: DepFilter): boolean {
  if (filter.ecosystem && dep.ecosystem !== filter.ecosystem) return false;
  if (filter.status === "flagged") return isFlagged(dep);
  if (filter.status && filter.status !== "all") return dep.status === filter.status;
  return true;
}

/** The dependencies a filter keeps, grouped by status in the order retired, abandoned, one person, quiet, healthy, unknown, each group by ecosystem then name; empty groups are left out. */
export function groupDeps(packages: readonly Dependency[], filter: DepFilter): DepGroup[] {
  const kept = packages.filter((d) => shown(d, filter));
  return DEP_STATUSES.map((status) => ({
    status,
    packages: kept.filter((d) => d.status === status).sort((a, b) => a.ecosystem.localeCompare(b.ecosystem) || a.name.localeCompare(b.name)),
  })).filter((g) => g.packages.length > 0);
}

/** Each ecosystem with how many direct dependencies it has, most first. */
export function ecosystemsOf(packages: readonly Dependency[]): { ecosystem: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const d of packages) counts.set(d.ecosystem, (counts.get(d.ecosystem) ?? 0) + 1);
  return [...counts].map(([ecosystem, count]) => ({ ecosystem, count })).sort((a, b) => b.count - a.count || a.ecosystem.localeCompare(b.ecosystem));
}

/** How many dependencies have each status. */
export function countsOf(packages: readonly Dependency[]): Record<DepStatus, number> {
  const counts = Object.fromEntries(DEP_STATUSES.map((s) => [s, 0])) as Record<DepStatus, number>;
  for (const d of packages) counts[d.status] += 1;
  return counts;
}

/** Whether any registry answered: false when the dependencies were listed from the manifests alone, as `--offline` does. */
export function registriesRead(packages: readonly Dependency[]): boolean {
  return packages.some((d) => d.latest !== null || d.latest_at !== null || d.repo !== null || d.deprecated);
}
