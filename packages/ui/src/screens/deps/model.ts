import {
  fixedIn,
  type Dependencies,
  type Dependency,
  type DepPriority,
  type Severity,
} from "@commitscape/data";
import type { PackageLevel, TerracePackage } from "../../drawings/terraces-geometry";
import { grouped } from "../../format";
import { ago, capital, inWords } from "../say";

export type Need = "act" | "plan" | "watch" | "fine";

export const CROWDED = 400;

export const idOf = (d: Pick<Dependency, "ecosystem" | "name">) => `${d.ecosystem}:${d.name}`;

export const needOf = (d: Pick<Dependency, "priority">): Need =>
  d.priority === "unknown" ? "fine" : d.priority;

/** How far behind a package is, or null when its versions are not known. */
export function levelOf(d: Pick<Dependency, "behind">): PackageLevel | null {
  switch (d.behind.level) {
    case "current":
    case "ahead":
      return "latest";
    case "patch":
    case "minor":
      return d.behind.level;
    case "major":
      return d.behind.majors >= 2 ? "majors" : "major";
    case "unknown":
      return null;
  }
}

export function terracePackages(list: readonly Dependency[]): TerracePackage[] {
  return list.flatMap((d) => {
    const level = levelOf(d);
    return level
      ? [{ name: d.name, level, priority: needOf(d), production: !d.dev, days: d.behind.days ?? 0 }]
      : [];
  });
}

const URGENCY: Record<DepPriority, number> = { act: 0, plan: 1, watch: 2, fine: 3, unknown: 4 };

const SEVERITIES: readonly Severity[] = ["critical", "high", "medium", "low", "unknown"];

export const worstOf = (d: Pick<Dependency, "vulns">): Severity | null =>
  SEVERITIES.find((s) => d.vulns.some((v) => v.severity === s)) ?? null;

const severity = (d: Dependency) => {
  const worst = worstOf(d);
  return worst ? SEVERITIES.indexOf(worst) : SEVERITIES.length;
};

/** What needs somebody first: by priority, then how severe, then how long behind. */
export function ranked(list: readonly Dependency[]): Dependency[] {
  return [...list].sort(
    (a, b) =>
      URGENCY[a.priority] - URGENCY[b.priority] ||
      severity(a) - severity(b) ||
      (b.behind.days ?? 0) - (a.behind.days ?? 0) ||
      a.name.localeCompare(b.name),
  );
}

export const usedVersion = (d: Pick<Dependency, "resolved" | "wanted">) =>
  d.resolved ?? (d.wanted || "any");

const PLAIN = /^[\w@][\w@./:+-]*$/;

export type Manager = "npm" | "pnpm" | "yarn" | "bun";

const LOCKFILES: readonly (readonly [string, Manager])[] = [
  ["pnpm-lock.yaml", "pnpm"],
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["yarn.lock", "yarn"],
  ["package-lock.json", "npm"],
  ["npm-shrinkwrap.json", "npm"],
];

const ADD: Record<Manager, { add: string; dev: string }> = {
  npm: { add: "npm install", dev: "-D " },
  pnpm: { add: "pnpm add", dev: "-D " },
  yarn: { add: "yarn add", dev: "-D " },
  bun: { add: "bun add", dev: "-d " },
};

/** The package manager of the nearest lockfile at or above the package's package.json among a repository's files; npm when no lockfile says. */
export function managerOf(d: Pick<Dependency, "manifests">, files: ReadonlySet<string>): Manager {
  let dir = d.manifests.find((m) => m.endsWith("package.json")) ?? "";
  do {
    dir = dir.slice(0, dir.lastIndexOf("/") + 1);
    const found = LOCKFILES.find(([name]) => files.has(dir + name));
    if (found) return found[1];
    dir = dir.slice(0, -1);
  } while (dir !== "");
  return "npm";
}

/** The command that moves a package on, or null when there is no safe one to give; `manager` is null while an npm package's is not known. */
export function fixCommand(d: Dependency, manager: Manager | null = "npm"): string | null {
  const behind = levelOf(d) !== null && levelOf(d) !== "latest";
  const target = d.vulns.length ? fixedIn(d) : behind && !d.deprecated ? d.latest : null;
  if (!target || !PLAIN.test(d.name) || !PLAIN.test(target)) return null;
  switch (d.ecosystem) {
    case "npm":
      if (manager === null) return null;
      return `${ADD[manager].add} ${d.dev ? ADD[manager].dev : ""}${d.name}@${target}`;
    case "cargo":
      return d.vulns.length
        ? `cargo update ${d.name} --precise ${target}`
        : `cargo add ${d.dev ? "--dev " : ""}${d.name}@${target}`;
    case "go":
      return `go get ${d.name}@v${target.replace(/^v/, "")}`;
    case "python":
      return `pip install ${d.name}==${target}`;
    case "rubygems":
      return `bundle update ${d.name}`;
    case "composer":
      return `composer require ${d.name}:^${target}`;
    case "nuget":
      return `dotnet add package ${d.name} --version ${target}`;
    default:
      return null;
  }
}

const REGISTRIES: Record<string, { name: string; page: (name: string) => string }> = {
  npm: { name: "npm", page: (n) => `https://www.npmjs.com/package/${n}` },
  cargo: { name: "crates.io", page: (n) => `https://crates.io/crates/${n}` },
  go: { name: "the Go module proxy", page: (n) => `https://pkg.go.dev/${n}` },
  python: { name: "PyPI", page: (n) => `https://pypi.org/project/${n}/` },
  rubygems: { name: "RubyGems", page: (n) => `https://rubygems.org/gems/${n}` },
  composer: { name: "Packagist", page: (n) => `https://packagist.org/packages/${n}` },
  nuget: { name: "NuGet", page: (n) => `https://www.nuget.org/packages/${n}` },
  maven: {
    name: "Maven Central",
    page: (n) => `https://central.sonatype.com/artifact/${n.replace(":", "/")}`,
  },
  actions: {
    name: "GitHub",
    page: (n) => `https://github.com/${n.split("/").slice(0, 2).join("/")}`,
  },
};

export const registryPage = (d: Pick<Dependency, "ecosystem" | "name">) =>
  REGISTRIES[d.ecosystem]?.page(encodeURI(d.name)) ?? undefined;

export const registryName = (ecosystem: string) => REGISTRIES[ecosystem]?.name ?? ecosystem;

const SEVERITY_WORDS: Record<Severity, string> = {
  critical: "critical",
  high: "high",
  medium: "moderate",
  low: "low",
  unknown: "unrated",
};

/** Why a package needs somebody, in a few words. */
export function reasonLine(d: Dependency): string {
  const worst = worstOf(d);
  if (worst) {
    if (d.vulns.length === 1)
      return worst === "unknown"
        ? "A known vulnerability"
        : `A known vulnerability, ${SEVERITY_WORDS[worst]} severity`;
    const some = `${capital(inWords(d.vulns.length))} known vulnerabilities`;
    return worst === "unknown" ? some : `${some}, the worst ${SEVERITY_WORDS[worst]}`;
  }
  if (d.deprecated) return "Deprecated by its author";
  if (d.archived) return "Archived on GitHub";
  if (d.reasons.includes("abandoned")) return "No commit or release in a year";
  if (d.behind.level === "major")
    return d.behind.majors === 1
      ? "One major version behind"
      : `${capital(inWords(d.behind.majors))} major versions behind`;
  if (d.reasons.includes("one_person")) return "One person keeps it";
  if (d.reasons.includes("quiet")) return "Nobody made three commits to it in 90 days";
  if (d.behind.level === "minor" || d.behind.level === "patch") return "A newer version is out";
  return "On the latest version";
}

export function whyLine(d: Dependency): string {
  const used = `${usedVersion(d)} is in use`;
  if (d.vulns.length) {
    const fixed = fixedIn(d);
    return fixed ? `${used}, ${fixed} fixes it.` : `${used}. No fixed version is out yet.`;
  }
  if (d.deprecated) return d.deprecation ? d.deprecation : `${used}.`;
  const level = levelOf(d);
  if (d.latest && level && level !== "latest") return `${used} and ${d.latest} is out.`;
  return `${used}.`;
}

export function shortWhy(d: Dependency): string {
  if (d.vulns.length) {
    const fixed = fixedIn(d);
    return fixed ? `${fixed} fixes it.` : "No fixed version is out yet.";
  }
  if (d.deprecated) return d.git?.added_by ? `${d.git.added_by} added it.` : whyLine(d);
  return `${usedVersion(d)} is in use.`;
}

export function behindLine(d: Dependency): string {
  const level = levelOf(d);
  if (d.reasons.includes("abandoned") && level === "latest") return "No release in a year";
  if (level === null) return "Unknown";
  if (level === "latest") return "On the latest";
  const releases = d.behind.releases;
  const days = d.behind.days;
  const parts = [
    releases ? `${grouped(releases)} ${releases === 1 ? "release" : "releases"}` : null,
    days ? `${grouped(days)} ${days === 1 ? "day" : "days"}` : null,
  ].filter(Boolean);
  if (parts.length) return parts.join(", ");
  return level === "majors" ? "Two majors or more" : `A ${level} behind`;
}

/** Whether any registry answered: false when the packages were only read from the manifests. */
export const registriesRead = (list: readonly Dependency[]) =>
  list.some((d) => d.latest !== null || d.latest_at !== null || d.repo !== null || d.deprecated);

const joined = (words: readonly string[]) => {
  if (words.length <= 1) return words[0] ?? "";
  if (words.length > 3) return `${words.slice(0, 2).join(", ")} and ${words.length - 2} more`;
  return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
};

export type Tally = {
  total: number;
  act: number;
  plan: number;
  watch: number;
  production: number;
  development: number;
  latest: number;
  major: number;
  unknown: number;
};

export function tally(packages: readonly Dependency[]): Tally {
  const t: Tally = {
    total: packages.length,
    act: 0,
    plan: 0,
    watch: 0,
    production: 0,
    development: 0,
    latest: 0,
    major: 0,
    unknown: 0,
  };
  for (const d of packages) {
    const need = needOf(d);
    if (need === "fine") t[d.dev ? "development" : "production"]++;
    else t[need]++;
    const level = levelOf(d);
    if (level === null) t.unknown++;
    else if (level === "latest") t.latest++;
    else if (level === "major" || level === "majors") t.major++;
  }
  return t;
}

/** How many packages need somebody, as the finding and the sidebar count them: in a long list only those that need them now. */
export function needing(packages: readonly Dependency[]): number {
  const t = tally(packages);
  return t.total > CROWDED ? t.act : t.act + t.plan;
}

const packagesWord = (n: number) => `${grouped(n)} ${n === 1 ? "package" : "packages"}`;

/** The finding the page opens with and the line under it; `retry` when most packages got no answer. */
export function lead(
  deps: Dependencies,
  anchor: number,
  now = anchor,
  offset = 0,
): { title: string; note: string; brief?: string; retry?: boolean } {
  const t = tally(deps.packages);
  const files = joined([...new Set(deps.manifests.map((m) => m.slice(m.lastIndexOf("/") + 1)))]);
  const silent = deps.summary.unanswered;
  if (silent * 2 > t.total)
    return {
      title: `No answer for ${grouped(silent)} of ${packagesWord(t.total)}`,
      note: `From ${files}. Their registries or GitHub did not answer, so more may need you than this page shows. Try again in a few minutes.`,
      retry: true,
    };
  if (!registriesRead(deps.packages))
    return {
      title:
        t.total === 1
          ? "One package, not set against its registry"
          : `${packagesWord(t.total)}, not set against their registries`,
      note: `From ${files}. The registries were not asked, so nothing is known about newer versions.`,
    };
  const counted = new Map<string, number>();
  for (const d of deps.packages) {
    const name = registryName(d.ecosystem);
    counted.set(name, (counted.get(name) ?? 0) + 1);
  }
  const registries = joined([...counted].sort((a, b) => b[1] - a[1]).map(([name]) => name));
  const when =
    deps.read_at >= anchor - 60 ? "when this Report was made" : ago(now, deps.read_at, offset);
  const unheard = silent > 0;
  const unchecked = [
    deps.osv === "read" ? "" : " Known vulnerabilities were not checked.",
    unheard
      ? ` ${packagesWord(silent)} got no answer from ${silent === 1 ? "its registry" : "their registries"} or GitHub, so more may need you.`
      : "",
  ].join("");
  const from = `From ${files}, set against ${registries} ${when}.${unchecked}`;
  const brief = `Set against ${registries} ${when}.${unchecked}`;
  if (t.total > CROWDED)
    return {
      title: t.act
        ? `${grouped(t.act)} of ${grouped(t.total)} packages need you now`
        : `None of ${grouped(t.total)} packages ${unheard ? "is known to need" : "needs"} you now`,
      note: `${grouped(t.plan)} more need a plan. ${grouped(t.latest)} are on their latest version.${unchecked}`,
    };
  const need = needing(deps.packages);
  if (need === 0 && t.latest === t.total)
    return t.total === 1
      ? {
          title: "Your one package is on its latest version",
          note: `${from} A step down is one kind of version further behind.`,
        }
      : {
          title: `All ${grouped(t.total)} packages are on their latest version`,
          note: from,
          brief,
        };
  if (need === 0)
    return {
      title:
        t.total === 1
          ? `Your one package ${unheard ? "is not known to" : "does not"} need you`
          : `None of your ${grouped(t.total)} packages ${unheard ? "is known to need" : "needs"} you`,
      note: from,
      brief,
    };
  return {
    title: `${grouped(need)} of ${packagesWord(t.total)} ${need === 1 ? "needs" : "need"} you`,
    note: from,
    brief,
  };
}

export function behindTitle(t: Tally): string {
  return t.major === 0
    ? "None is a major version behind"
    : `${grouped(t.major)} ${t.major === 1 ? "is" : "are"} a major version or more behind`;
}

export function terraceTitle(t: Tally): string {
  const latest =
    t.latest === 0
      ? "None is on its latest version"
      : `${grouped(t.latest)} ${t.latest === 1 ? "is on its" : "are on their"} latest version`;
  const major = t.major === 0 ? "none is a major version behind" : behindTitle(t);
  return `${latest}, ${major}`;
}

export type DepFilter = {
  prio?: string | undefined;
  eco?: string | undefined;
  level?: string | undefined;
  use?: string | undefined;
  find?: string | undefined;
  status?: string | undefined;
};

export const filtered = (f: DepFilter) =>
  Boolean(f.prio || f.eco || f.level || f.use || f.find || f.status);

/** The packages an address keeps: what to do, where from, where it runs, how far behind and a part of the name. */
export function filterDeps(packages: readonly Dependency[], f: DepFilter): Dependency[] {
  const find = f.find?.trim().toLowerCase();
  const level = f.level === "current" ? "latest" : f.level;
  return packages.filter(
    (d) =>
      (!f.prio ||
        (f.prio === "flagged"
          ? d.priority === "act" || d.priority === "plan"
          : needOf(d) === f.prio)) &&
      (!f.eco || d.ecosystem === f.eco) &&
      (!level || levelOf(d) === level) &&
      (f.use !== "runtime" || !d.dev) &&
      (f.use !== "dev" || d.dev) &&
      (!f.status || d.status === f.status) &&
      (!find || d.name.toLowerCase().includes(find)),
  );
}

export function moreWords(rest: readonly Dependency[]): string {
  const not = rest.filter((d) => needOf(d) !== "fine").length;
  if (not === 0) return `${grouped(rest.length)} more, all fine`;
  return `${grouped(rest.length)} more, all but ${grouped(not)} fine`;
}

/** The list as tab-separated lines, for pasting into a sheet. */
export function asTable(packages: readonly Dependency[]): string {
  const head = ["What to do", "Package", "In use", "Latest", "Behind", "Runs in", "Added by"];
  const rows = packages.map((d) => [
    capital(needOf(d)),
    d.name,
    usedVersion(d),
    d.latest ?? "",
    behindLine(d),
    d.dev ? "Development" : "Production",
    d.git?.added_by ?? "",
  ]);
  return [head, ...rows].map((r) => r.join("\t")).join("\n");
}
