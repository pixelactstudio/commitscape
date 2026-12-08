import type { BehindLevel, DepPriority, DepReason, Dependency, DepStatus, Severity } from "@commitscape/data";

export const DEP_STATUSES: readonly DepStatus[] = ["retired", "abandoned", "one_person", "quiet", "healthy", "unknown"];

export const PRIORITIES: readonly DepPriority[] = ["act", "plan", "watch", "fine", "unknown"];

export const LEVELS: readonly BehindLevel[] = ["major", "minor", "patch", "current", "ahead", "unknown"];

export const SEVERITIES: readonly Severity[] = ["critical", "high", "medium", "low", "unknown"];

export const STATUS_WORDS: Record<DepStatus, { title: string; words: string }> = {
  retired: { title: "Retired", words: "Deprecated on its registry, or archived on GitHub" },
  abandoned: { title: "Abandoned", words: "No commit and no release in the last 365 days" },
  one_person: { title: "One person", words: "One person made more than 80% of its commits in the last year" },
  quiet: { title: "Quiet", words: "No one made 3 commits in the last 90 days" },
  healthy: { title: "Healthy", words: "Kept by more than one person, with a Maintainer" },
  unknown: { title: "Unknown", words: "Its repository was not read: none was found, or GitHub was not asked" },
};

export const PRIORITY_WORDS: Record<DepPriority, { title: string; words: string; colour: string }> = {
  act: { title: "Act", words: "A known vulnerability, or deprecated or archived and used at run time", colour: "var(--removed-solid)" },
  plan: { title: "Plan", words: "Deprecated or archived in development, abandoned at run time, or two or more majors behind at run time", colour: "var(--s2)" },
  watch: { title: "Watch", words: "Kept by one person, quiet, abandoned in development, or a major behind", colour: "var(--s4)" },
  fine: { title: "Fine", words: "Nothing to do", colour: "var(--green-3)" },
  unknown: { title: "Unknown", words: "Neither its upstream nor its versions are known", colour: "var(--other)" },
};

export const LEVEL_WORDS: Record<BehindLevel, { title: string; colour: string }> = {
  major: { title: "Behind a major", colour: "var(--s2)" },
  minor: { title: "Behind a minor", colour: "var(--s4)" },
  patch: { title: "Behind a patch", colour: "var(--s7)" },
  current: { title: "Current", colour: "var(--green-3)" },
  ahead: { title: "Ahead of the latest", colour: "var(--s1)" },
  unknown: { title: "Unknown", colour: "var(--other)" },
};

export const SEVERITY_WORDS: Record<Severity, { title: string; colour: string }> = {
  critical: { title: "Critical", colour: "var(--removed-solid)" },
  high: { title: "High", colour: "var(--s2)" },
  medium: { title: "Medium", colour: "var(--s4)" },
  low: { title: "Low", colour: "var(--s7)" },
  unknown: { title: "Not rated", colour: "var(--other)" },
};

export const AGE_WORDS: Record<string, string> = {
  under_30_days: "Under 30 days",
  "30_to_90_days": "30–90 days",
  "90_to_180_days": "90–180 days",
  "180_days_to_1_year": "180 days–1 year",
  "1_to_2_years": "1–2 years",
  over_2_years: "Over 2 years",
};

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

export type DepFilter = { prio?: string; eco?: string; level?: string; use?: string; find?: string; status?: string };

/** The dependencies a filter keeps: a priority (or `flagged` for act and plan), an ecosystem, how far behind, run time or dev, a status, and a part of the name. */
export function filterDeps(packages: readonly Dependency[], f: DepFilter): Dependency[] {
  const find = f.find?.trim().toLowerCase();
  return packages.filter((d) => {
    if (f.prio === "flagged" ? d.priority !== "act" && d.priority !== "plan" : f.prio && d.priority !== f.prio) return false;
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

export const SORTS = Object.keys(KEYS);

/** The dependencies in the order a sort names (`field` smallest first, `-field` largest first), ties by priority then name; by priority when it names none. */
export function sortDeps(packages: readonly Dependency[], sort: string | undefined): Dependency[] {
  const down = sort?.startsWith("-") ?? false;
  const field = sort?.replace(/^-/, "") ?? "priority";
  const key = KEYS[field] ?? byPriority;
  const tie = (a: Dependency, b: Dependency) => rank(PRIORITIES, a.priority) - rank(PRIORITIES, b.priority) || b.vulns.length - a.vulns.length || a.name.localeCompare(b.name);
  return [...packages].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    const by = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return (down ? -by : by) || tie(a, b);
  });
}

/** Each ecosystem with how many direct dependencies it has, most first. */
export function ecosystemsOf(packages: readonly Dependency[]): { ecosystem: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const d of packages) counts.set(d.ecosystem, (counts.get(d.ecosystem) ?? 0) + 1);
  return [...counts].map(([ecosystem, count]) => ({ ecosystem, count })).sort((a, b) => b.count - a.count || a.ecosystem.localeCompare(b.ecosystem));
}

/** Whether any registry answered: false when the dependencies were listed from the manifests alone, as `--offline` does. */
export function registriesRead(packages: readonly Dependency[]): boolean {
  return packages.some((d) => d.latest !== null || d.latest_at !== null || d.repo !== null || d.deprecated);
}
