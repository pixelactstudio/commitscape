import type { Dependencies, Dependency } from "@commitscape/data";
import { DEPENDENCIES, END, KESTREL_PACKAGES, PEOPLE } from "../../../gallery/atlas";
import type { Gallery } from "../../../gallery/story";
import { DepsView, type DepsViewProps } from "./DepsView";

const ANCHOR = Math.round(END / 1000);

type Sample = Omit<(typeof DEPENDENCIES)[number], "ecosystem"> & { ecosystem?: "npm" | "cargo" };

const MAJORS = { latest: 0, patch: 0, minor: 0, major1: 1, major2: 2 };

const LEVELS = {
  latest: "current",
  patch: "patch",
  minor: "minor",
  major1: "major",
  major2: "major",
} as const;

const PRIORITIES = { Act: "act", Plan: "plan", Watch: "watch", Fine: "fine" } as const;

function dependency(s: Sample, i: number): Dependency {
  const name = s.name ?? `package-${i}`;
  const version = s.version ?? "1.4.2";
  return {
    ecosystem: s.ecosystem ?? "npm",
    name,
    wanted: version,
    resolved: version,
    used_at: null,
    dev: s.run === "Development",
    manifests: ["package.json"],
    latest: s.latest ?? (s.level === "latest" ? version : "2.0.0"),
    latest_at: ANCHOR - 86_400,
    behind: {
      level: LEVELS[s.level],
      exact: true,
      majors: MAJORS[s.level],
      minors: 0,
      patches: 0,
      releases: s.releases ?? null,
      days: s.days || null,
    },
    licence: "MIT",
    downloads: null,
    downloads_days: null,
    deprecated: name === "mdx-press",
    deprecation:
      name === "mdx-press"
        ? "No longer maintained. Move to inkwell, which reads the same files."
        : null,
    pinned: null,
    vulns:
      name === "certkit"
        ? [
            {
              id: "GHSA-1",
              aliases: [],
              summary: "Certificates are not checked",
              severity: "high",
              score: 8.1,
              fixed: "0.10.66",
              published: null,
            },
          ]
        : [],
    repo: null,
    archived: false,
    last_commit: null,
    maintainers: null,
    bus_factor: null,
    sampled: false,
    status: "healthy",
    priority: PRIORITIES[s.priority],
    reasons: name === "domlite" ? ["abandoned"] : [],
    git: s.by
      ? {
          added_at: ANCHOR - 400 * 86_400,
          added_by: PEOPLE[s.by],
          bumps: 3,
          bot_bumps: 1,
          last_bump_at: null,
          last_bump_by: null,
          last_bump_bot: false,
          bumpers: [],
        }
      : null,
  };
}

function report(packages: Dependency[], manifests: string[]): Dependencies {
  return {
    read_at: ANCHOR - 6 * 3600,
    github: "read",
    osv: "read",
    manifests,
    summary: {
      total: packages.length,
      runtime: packages.filter((d) => !d.dev).length,
      dev: packages.filter((d) => d.dev).length,
      unanswered: 0,
      by_priority: [],
      by_status: [],
      by_behind: [],
      by_ecosystem: [],
      by_manifest: [],
      licences: [],
      vulnerable: 1,
      advisories: 1,
      by_severity: [],
      fixable: 1,
      days_behind: 0,
      ages: [],
      actions: 0,
      actions_pinned: 0,
    },
    history: {
      read: true,
      why: null,
      commits: 200,
      first_at: null,
      added: 130,
      removed: 4,
      bumps: 420,
      bot_bumps: 260,
      bot_share: 0.62,
      bumps_year: 118,
      bot_bumps_year: 74,
      quarters: [],
      months: [],
      bumpers: [],
    },
    packages,
    lists: {},
  };
}

const ATLAS = report(DEPENDENCIES.map(dependency), ["package.json", "crates/server/Cargo.toml"]);

const KESTREL = report(KESTREL_PACKAGES.map(dependency), ["package.json"]);

const ONE = report(
  [
    dependency(
      {
        name: "flagparse",
        ecosystem: "cargo",
        version: "2.3.1",
        latest: "2.3.1",
        level: "latest",
        priority: "Fine",
        run: "Production",
        days: 0,
        by: "maya",
      },
      0,
    ),
  ],
  ["Cargo.toml"],
);

const OFFLINE = report(
  ATLAS.packages.slice(0, 5).map((d) => ({
    ...d,
    latest: null,
    latest_at: null,
    deprecated: false,
    vulns: [],
    priority: "unknown",
    behind: { ...d.behind, level: "unknown", releases: null, days: null },
  })),
  ["package.json"],
);

const base: Omit<DepsViewProps, "deps"> = {
  anchor: ANCHOR,
  filter: {},
  all: false,
  page: 1,
  reportHref: () => undefined,
  href: () => "#",
  onFilter: () => {},
};

const gallery: Gallery = {
  title: "Screens/Dependencies",
  stories: [
    { name: "126 packages", width: 1198, node: <DepsView {...base} deps={ATLAS} /> },
    { name: "Phone", width: 390, node: <DepsView {...base} deps={ATLAS} /> },
    { name: "Narrow, 820", width: 820, node: <DepsView {...base} deps={ATLAS} /> },
    { name: "Phone, all", width: 390, node: <DepsView {...base} deps={ATLAS} all /> },
    { name: "2,418 packages", width: 1198, node: <DepsView {...base} deps={KESTREL} /> },
    { name: "Only one", width: 1198, node: <DepsView {...base} deps={ONE} /> },
    { name: "Registries not asked", width: 1198, node: <DepsView {...base} deps={OFFLINE} /> },
    {
      name: "Nothing matches",
      width: 1198,
      node: <DepsView {...base} deps={ATLAS} filter={{ find: "nothing-like-it" }} />,
    },
  ],
};

export default gallery;
