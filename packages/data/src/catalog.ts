// Generated from crates/commitscape-report/src/catalog.rs by its tests. Do not edit.

export type CatalogParam = { name: string; about: string; required: boolean; values: string[] };

export type CatalogList = { name: string; top: number | null };

export type CatalogEntry = {
  path: string;
  title: string;
  about: string;
  type: string;
  kind: "screen" | "section" | "head" | "gathered";
  window: boolean;
  params: CatalogParam[];
  lists: CatalogList[];
  csv: boolean;
};

export const CATALOG_WINDOWS: readonly string[] = ["30d", "90d", "1y", "all"];

export const CATALOG: readonly CatalogEntry[] = [
  {
    path: "/api/overview",
    title: "Overview",
    about:
      "A repository's size, age, languages, the people who built it most and what happened when.",
    type: "Overview",
    kind: "screen",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
    ],
    lists: [{ name: "people", top: 100 }],
    csv: true,
  },
  {
    path: "/api/activity",
    title: "Activity",
    about:
      "Commits over time, the weekly rhythm, the kinds of commits and the releases in the Window.",
    type: "Activity",
    kind: "screen",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
    ],
    lists: [],
    csv: false,
  },
  {
    path: "/api/people",
    title: "People",
    about:
      "Everyone who committed in the Window: commits, lines, the folders they worked in, and whether each is Active, Quiet or Gone.",
    type: "People",
    kind: "screen",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
    ],
    lists: [{ name: "people", top: null }],
    csv: true,
  },
  {
    path: "/api/person",
    title: "Person",
    about:
      "One person's work in the repository: when they committed, the files and areas they worked on.",
    type: "Person",
    kind: "screen",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
      {
        name: "id",
        about: "The person's id, from the people answer (`person.id`).",
        required: true,
        values: [],
      },
    ],
    lists: [
      { name: "work", top: 20 },
      { name: "areas", top: 50 },
    ],
    csv: true,
  },
  {
    path: "/api/map",
    title: "Map",
    about: "The code by folder: lines, changes and who holds each file and folder.",
    type: "MapLevel",
    kind: "screen",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
      {
        name: "path",
        about: "The folder to open, like `src/`; the top level when left out.",
        required: false,
        values: [],
      },
    ],
    lists: [{ name: "children", top: 200 }],
    csv: true,
  },
  {
    path: "/api/file",
    title: "File",
    about: "One file: its commits, who owns it, and the files that change with it.",
    type: "File",
    kind: "screen",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
      {
        name: "path",
        about: "The file's path at HEAD, like `src/main.rs`.",
        required: true,
        values: [],
      },
    ],
    lists: [
      { name: "commits", top: 30 },
      { name: "owners", top: 50 },
      { name: "coupled", top: 12 },
    ],
    csv: true,
  },
  {
    path: "/api/stats",
    title: "Stats",
    about:
      "The Report's headline numbers over the whole history: commits, people, Bus Factor, maintainers, lines of code.",
    type: "Stats",
    kind: "screen",
    window: false,
    params: [],
    lists: [],
    csv: false,
  },
  {
    path: "/api/vitals",
    title: "Vitals",
    about:
      "Whether the repository is alive: Bus Factor, Active people, release rhythm, the activity trend and its status words.",
    type: "Vitals",
    kind: "section",
    window: false,
    params: [],
    lists: [],
    csv: false,
  },
  {
    path: "/api/risk",
    title: "Risk",
    about:
      "Where the code is fragile and who can deal with it: a summary, Hotspots, Change Coupling, Coupling Groups, areas whose owners left or went quiet, Knowledge Islands and the folder tree.",
    type: "Risk",
    kind: "section",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
      {
        name: "rank",
        about:
          "How Hotspots are ranked: Churn times lines (the default) or Churn times Complexity.",
        required: false,
        values: ["lines", "complexity"],
      },
    ],
    lists: [
      { name: "hotspots", top: 50 },
      { name: "coupling", top: 50 },
      { name: "coupling_same_folder", top: 50 },
      { name: "groups", top: 30 },
      { name: "coupled_files", top: 30 },
      { name: "departed", top: 30 },
      { name: "quiet", top: 30 },
      { name: "islands", top: 30 },
      { name: "folders", top: 1000 },
    ],
    csv: true,
  },
  {
    path: "/api/risk/person",
    title: "If this person left",
    about:
      "What the code would lose if one person left: the areas they lead or hold alone, their Hotspots, the files only they changed, and how much code would have no Active main owner.",
    type: "RiskPerson",
    kind: "section",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
      {
        name: "id",
        about: "The person's id, from the people answer (`person.id`).",
        required: true,
        values: [],
      },
    ],
    lists: [
      { name: "folders", top: 50 },
      { name: "hotspots", top: 50 },
      { name: "files", top: 100 },
    ],
    csv: true,
  },
  {
    path: "/api/risk/trend",
    title: "Risk trend",
    about:
      "Risk quarter by quarter over the whole history: commits, people, Bus Factor, Active people, who joined and went quiet, Knowledge Islands.",
    type: "RiskTrend",
    kind: "section",
    window: false,
    params: [],
    lists: [],
    csv: false,
  },
  {
    path: "/api/files",
    title: "Files",
    about:
      "Every file at HEAD: its Role, class, lines, Complexity, Churn, fixes, authors, dates, whether it is a Hotspot, and its main owner.",
    type: "FileTable",
    kind: "section",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
    ],
    lists: [{ name: "files", top: 100 }],
    csv: true,
  },
  {
    path: "/api/codeowners",
    title: "CODEOWNERS",
    about:
      "The repository's CODEOWNERS rules set against who really changes the files each rule covers.",
    type: "CodeOwners",
    kind: "section",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
    ],
    lists: [{ name: "rules", top: 200 }],
    csv: true,
  },
  {
    path: "/api/releases",
    title: "Releases",
    about:
      "Every tag with its release range: commits, people, kinds, waits, families and channels, the release rhythm by year, and the work not released yet.",
    type: "Releases",
    kind: "section",
    window: false,
    params: [],
    lists: [{ name: "tags", top: 100 }],
    csv: true,
  },
  {
    path: "/api/release",
    title: "Release",
    about: "One release: its range from its base, the people and areas in it, and its notes.",
    type: "ReleaseReport",
    kind: "section",
    window: false,
    params: [
      { name: "tag", about: "The tag's name, like `v19.1.0`.", required: true, values: [] },
      {
        name: "base",
        about: "The tag to count from; the release's default base when left out.",
        required: false,
        values: [],
      },
      {
        name: "channel",
        about:
          "Which tags may be the default base: stable ones (the default), pre-releases too, or every tag.",
        required: false,
        values: ["stable", "pre-release", "all"],
      },
    ],
    lists: [
      { name: "people", top: 100 },
      { name: "areas", top: 15 },
    ],
    csv: true,
  },
  {
    path: "/api/released",
    title: "Released in",
    about:
      "Which release first holds a commit: the first stable tag of the main family and the first tag of any kind.",
    type: "Released",
    kind: "section",
    window: false,
    params: [
      {
        name: "sha",
        about: "The commit's sha, whole or its first 7 or more characters.",
        required: false,
        values: [],
      },
      {
        name: "pull",
        about: "Instead of a sha, a merged pull request's number: its merge commit is asked.",
        required: false,
        values: [],
      },
    ],
    lists: [],
    csv: false,
  },
  {
    path: "/api/affiliation",
    title: "Affiliation",
    about: "Which companies the commits come from, by the email domains of their authors.",
    type: "Affiliation",
    kind: "head",
    window: false,
    params: [],
    lists: [],
    csv: false,
  },
  {
    path: "/api/responses",
    title: "Responses",
    about: "How fast issues and pull requests are answered on GitHub.",
    type: "Responses",
    kind: "gathered",
    window: false,
    params: [],
    lists: [],
    csv: false,
  },
  {
    path: "/api/deps",
    title: "Dependencies",
    about:
      "The repository's dependencies from its manifests, each with its version, how far behind it is, known vulnerabilities and licence.",
    type: "Dependencies",
    kind: "gathered",
    window: false,
    params: [],
    lists: [{ name: "packages", top: 1000 }],
    csv: true,
  },
  {
    path: "/api/codeowners/file",
    title: "CODEOWNERS file",
    about:
      "The repository's own CODEOWNERS file at HEAD, from .github/, the root or docs/; null when it has none.",
    type: "OwnersFile",
    kind: "gathered",
    window: false,
    params: [],
    lists: [],
    csv: false,
  },
  {
    path: "/api/codeowners/compare",
    title: "CODEOWNERS check",
    about:
      "The repository's own CODEOWNERS file set against its history: the share of files a rule covers, the owners it names who are no longer Active, and the folders whose most frequent committers it does not name.",
    type: "OwnersCompared",
    kind: "section",
    window: true,
    params: [
      {
        name: "window",
        about:
          "The Window every number is worked out over: the last 30 days, 90 days, year, or all of the history (the default).",
        required: false,
        values: ["30d", "90d", "1y", "all"],
      },
      {
        name: "from",
        about:
          "Instead of a Window, the start of a range of dates, in Unix seconds at the start of a day.",
        required: false,
        values: [],
      },
      {
        name: "to",
        about:
          "Instead of a Window, the end of a range of dates, in Unix seconds at the end of a day.",
        required: false,
        values: [],
      },
    ],
    lists: [],
    csv: false,
  },
];
