import type { DepPriority, DepReason, Dependency, DepStatus, Severity } from "@commitscape/data";
import { PRIORITY, type Mark } from "../sheet/tones";

const PRIORITIES: readonly DepPriority[] = ["act", "plan", "watch", "fine", "unknown"];

const SEVERITIES: readonly Severity[] = ["critical", "high", "medium", "low", "unknown"];

export const STATUS_WORDS: Record<DepStatus, { title: string; words: string }> = {
  retired: { title: "Retired", words: "Deprecated on its registry, or archived on GitHub" },
  abandoned: { title: "Abandoned", words: "No commit and no release in the last 365 days" },
  one_person: {
    title: "One person",
    words: "One person made more than 80% of its commits in the last year",
  },
  quiet: { title: "Quiet", words: "No one made 3 commits in the last 90 days" },
  healthy: { title: "Healthy", words: "Kept by more than one person, with a Maintainer" },
  unknown: {
    title: "Unknown",
    words: "Its repository was not read: none was found, or GitHub was not asked",
  },
};

export const PRIORITY_WORDS: Record<DepPriority, { title: string; words: string; tone: Mark }> = {
  act: {
    title: "Act",
    words: "A known vulnerability, or deprecated or archived and used at run time",
    tone: PRIORITY.act ?? "orange",
  },
  plan: {
    title: "Plan",
    words:
      "Deprecated or archived in development, abandoned at run time, or two or more majors behind at run time",
    tone: PRIORITY.plan ?? "blue",
  },
  watch: {
    title: "Watch",
    words: "Kept by one person, quiet, abandoned in development, or a major behind",
    tone: PRIORITY.watch ?? "sky",
  },
  fine: { title: "Fine", words: "Nothing to do", tone: PRIORITY.fine ?? "mist" },
  unknown: {
    title: "Unknown",
    words: "Neither its upstream nor its versions are known",
    tone: "past",
  },
};

export const SEVERITY_WORDS: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  medium: "Moderate",
  low: "Low",
  unknown: "Not rated",
};

export type BehindColumn = "current" | "patch" | "minor" | "major" | "majors";

export const BEHIND_COLUMNS: readonly { key: BehindColumn; title: string }[] = [
  { key: "current", title: "Current" },
  { key: "patch", title: "Patches" },
  { key: "minor", title: "Minors" },
  { key: "major", title: "1 major" },
  { key: "majors", title: "2 or more" },
];

/** The column of the Behind matrix a dependency falls in, or null when its versions are not known. */
export function behindColumn(dep: Pick<Dependency, "behind">): BehindColumn | null {
  switch (dep.behind.level) {
    case "current":
    case "ahead":
      return "current";
    case "patch":
      return "patch";
    case "minor":
      return "minor";
    case "major":
      return dep.behind.majors >= 2 ? "majors" : "major";
    case "unknown":
      return null;
  }
}

export const STATUS_ROWS: readonly DepStatus[] = [
  "healthy",
  "quiet",
  "one_person",
  "abandoned",
  "retired",
  "unknown",
];

/** The dependency furthest behind in time, the one longest since a newer release came out; null when none is behind. */
export function oldestOf(packages: readonly Dependency[]): Dependency | null {
  let best: Dependency | null = null;
  for (const d of packages) {
    if (d.behind.level !== "major" && d.behind.level !== "minor" && d.behind.level !== "patch")
      continue;
    if (
      !best ||
      (d.behind.days ?? -1) > (best.behind.days ?? -1) ||
      ((d.behind.days ?? -1) === (best.behind.days ?? -1) && d.behind.majors > best.behind.majors)
    )
      best = d;
  }
  return best;
}

/** The worst severity among a dependency's known vulnerabilities, or null when it has none. */
export function worstOf(dep: Pick<Dependency, "vulns">): Severity | null {
  return SEVERITIES.find((s) => dep.vulns.some((v) => v.severity === s)) ?? null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One reason for a dependency's priority in a few words. */
export function reasonWords(dep: Dependency, reason: DepReason): string {
  switch (reason) {
    case "vulnerable": {
      const worst = SEVERITIES.find((s) => dep.vulns.some((v) => v.severity === s));
      return `${plural(dep.vulns.length, "known vulnerability", "known vulnerabilities")}${worst && worst !== "unknown" ? `, the worst ${worst}` : ""}`;
    }
    case "deprecated":
      return dep.deprecation ? `Deprecated: ${dep.deprecation}` : "Deprecated on its registry";
    case "archived":
      return "Archived on GitHub";
    case "abandoned":
      return "No commit or release in a year";
    case "majors_behind":
    case "major_behind":
      return `${plural(dep.behind.majors, "major", "majors")} behind`;
    case "one_person":
      return "One person makes its commits";
    case "quiet":
      return "Nobody made 3 commits in 90 days";
  }
}

/** How far behind a dependency is, in a few words, such as "2 majors" or "current". */
export function behindWords(dep: Dependency): string {
  const b = dep.behind;
  switch (b.level) {
    case "major":
      return plural(b.majors, "major", "majors");
    case "minor":
      return plural(b.minors, "minor", "minors");
    case "patch":
      return plural(Math.max(1, b.patches), "patch", "patches");
    case "current":
      return b.exact ? "current" : "range allows the latest";
    case "ahead":
      return "ahead of the latest";
    case "unknown":
      return "—";
  }
}

export type DepFilter = {
  prio?: string;
  eco?: string;
  level?: string;
  use?: string;
  find?: string;
  status?: string;
};

/** The dependencies a filter keeps: a priority (or `flagged` for act and plan), an ecosystem, how far behind, run time or dev, a status, and a part of the name. */
export function filterDeps(packages: readonly Dependency[], f: DepFilter): Dependency[] {
  const find = f.find?.trim().toLowerCase();
  return packages.filter((d) => {
    if (
      f.prio === "flagged"
        ? d.priority !== "act" && d.priority !== "plan"
        : f.prio && d.priority !== f.prio
    )
      return false;
    if (f.eco && d.ecosystem !== f.eco) return false;
    if (f.level && d.behind.level !== f.level) return false;
    if (f.use === "runtime" && d.dev) return false;
    if (f.use === "dev" && !d.dev) return false;
    if (f.status && d.status !== f.status) return false;
    if (find && !d.name.toLowerCase().includes(find)) return false;
    return true;
  });
}

const rank = <T extends string>(list: readonly T[], value: T) => list.indexOf(value);

const byPriority = (d: Dependency) => rank(PRIORITIES, d.priority);

const KEYS: Record<string, (d: Dependency) => number | string> = {
  priority: byPriority,
  name: (d) => d.name.toLowerCase(),
  behind: (d) => d.behind.majors * 1_000_000 + d.behind.minors * 1_000 + d.behind.patches,
  days: (d) => d.behind.days ?? -1,
  vulns: (d) => d.vulns.length,
  latest_at: (d) => d.latest_at ?? 0,
  downloads: (d) => d.downloads ?? -1,
  bumps: (d) => d.git?.bumps ?? -1,
  added: (d) => d.git?.added_at ?? 0,
  last_commit: (d) => d.last_commit ?? 0,
};

/** The dependencies in the order a sort names (`field` smallest first, `-field` largest first), ties by priority then name; by priority when it names none. */
export function sortDeps(packages: readonly Dependency[], sort: string | undefined): Dependency[] {
  const down = sort?.startsWith("-") ?? false;
  const field = sort?.replace(/^-/, "") ?? "priority";
  const key = KEYS[field] ?? byPriority;
  const tie = (a: Dependency, b: Dependency) =>
    rank(PRIORITIES, a.priority) - rank(PRIORITIES, b.priority) ||
    b.vulns.length - a.vulns.length ||
    a.name.localeCompare(b.name);
  return [...packages].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    const by =
      typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return (down ? -by : by) || tie(a, b);
  });
}

/** Whether any registry answered: false when the dependencies were listed from the manifests alone, as `--offline` does. */
export function registriesRead(packages: readonly Dependency[]): boolean {
  return packages.some(
    (d) => d.latest !== null || d.latest_at !== null || d.repo !== null || d.deprecated,
  );
}
