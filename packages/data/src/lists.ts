// Generated from crates/commitscape-report/src/lists.rs by its tests. Do not edit.

export type ListSpec = {
  name: string;
  top: number | null;
  paths: string[];
  roles: string[];
  default_roles: string[];
  strength: string | null;
  facets: { name: string; default: string | null; field: string | null }[];
};

export const LIST_PARAMS: readonly string[] = [
  "list",
  "top",
  "offset",
  "sort",
  "prefix",
  "roles",
  "strength",
  "family",
  "channel",
  "line",
];

export const LIST_TOP_MAX = 1000;

export const ROLE_WORDS: readonly string[] = ["code", "test", "docs", "ci", "dependencies"];

export const STRENGTH_WORDS: readonly string[] = ["strong", "moderate", "weak"];

export const LISTS: Record<string, ListSpec[]> = Object.fromEntries([
  [
    "/api/overview",
    [
      {
        default_roles: [],
        facets: [],
        name: "people",
        paths: [],
        roles: [],
        strength: null,
        top: 100,
      },
    ],
  ],
  [
    "/api/people",
    [
      {
        default_roles: [],
        facets: [],
        name: "people",
        paths: [],
        roles: [],
        strength: null,
        top: null,
      },
    ],
  ],
  [
    "/api/person",
    [
      {
        default_roles: [],
        facets: [],
        name: "work",
        paths: ["path"],
        roles: ["role"],
        strength: null,
        top: 20,
      },
      {
        default_roles: [],
        facets: [],
        name: "areas",
        paths: ["folder"],
        roles: [],
        strength: null,
        top: 50,
      },
    ],
  ],
  [
    "/api/map",
    [
      {
        default_roles: [],
        facets: [],
        name: "children",
        paths: ["path"],
        roles: ["role"],
        strength: null,
        top: 200,
      },
    ],
  ],
  [
    "/api/file",
    [
      {
        default_roles: [],
        facets: [],
        name: "commits",
        paths: [],
        roles: [],
        strength: null,
        top: 30,
      },
      {
        default_roles: [],
        facets: [],
        name: "owners",
        paths: [],
        roles: [],
        strength: null,
        top: 50,
      },
      {
        default_roles: [],
        facets: [],
        name: "coupled",
        paths: ["path"],
        roles: ["role"],
        strength: null,
        top: 12,
      },
    ],
  ],
  [
    "/api/risk",
    [
      {
        default_roles: ["code"],
        facets: [],
        name: "hotspots",
        paths: ["path"],
        roles: ["role"],
        strength: null,
        top: 50,
      },
      {
        default_roles: ["code"],
        facets: [],
        name: "coupling",
        paths: ["first", "second"],
        roles: ["first_role", "second_role"],
        strength: "strength",
        top: 50,
      },
      {
        default_roles: ["code"],
        facets: [],
        name: "coupling_same_folder",
        paths: ["first", "second"],
        roles: ["first_role", "second_role"],
        strength: "strength",
        top: 50,
      },
      {
        default_roles: ["code"],
        facets: [],
        name: "groups",
        paths: ["folder"],
        roles: ["role"],
        strength: null,
        top: 30,
      },
      {
        default_roles: ["code"],
        facets: [],
        name: "coupled_files",
        paths: ["path"],
        roles: ["role"],
        strength: null,
        top: 30,
      },
      {
        default_roles: [],
        facets: [],
        name: "departed",
        paths: ["folder"],
        roles: [],
        strength: null,
        top: 30,
      },
      {
        default_roles: [],
        facets: [],
        name: "quiet",
        paths: ["folder"],
        roles: [],
        strength: null,
        top: 30,
      },
      {
        default_roles: [],
        facets: [],
        name: "islands",
        paths: ["folder"],
        roles: [],
        strength: null,
        top: 30,
      },
      {
        default_roles: [],
        facets: [],
        name: "folders",
        paths: ["folder"],
        roles: [],
        strength: null,
        top: 1000,
      },
    ],
  ],
  [
    "/api/risk/person",
    [
      {
        default_roles: [],
        facets: [],
        name: "folders",
        paths: ["folder"],
        roles: [],
        strength: null,
        top: 50,
      },
      {
        default_roles: [],
        facets: [],
        name: "hotspots",
        paths: ["path"],
        roles: ["role"],
        strength: null,
        top: 50,
      },
      {
        default_roles: [],
        facets: [],
        name: "files",
        paths: ["path"],
        roles: ["role"],
        strength: null,
        top: 100,
      },
    ],
  ],
  [
    "/api/files",
    [
      {
        default_roles: [],
        facets: [],
        name: "files",
        paths: ["path"],
        roles: ["role"],
        strength: null,
        top: 100,
      },
    ],
  ],
  [
    "/api/codeowners",
    [
      {
        default_roles: [],
        facets: [],
        name: "rules",
        paths: [],
        roles: [],
        strength: null,
        top: 200,
      },
    ],
  ],
  [
    "/api/releases",
    [
      {
        default_roles: [],
        facets: [
          { default: null, field: "main_family", name: "family" },
          { default: "stable", field: null, name: "channel" },
          { default: null, field: null, name: "line" },
        ],
        name: "tags",
        paths: ["name"],
        roles: [],
        strength: null,
        top: 100,
      },
    ],
  ],
  [
    "/api/release",
    [
      {
        default_roles: [],
        facets: [],
        name: "people",
        paths: [],
        roles: [],
        strength: null,
        top: 100,
      },
      {
        default_roles: [],
        facets: [],
        name: "areas",
        paths: ["folder"],
        roles: [],
        strength: null,
        top: 15,
      },
    ],
  ],
  [
    "/api/deps",
    [
      {
        default_roles: [],
        facets: [],
        name: "packages",
        paths: ["name"],
        roles: [],
        strength: null,
        top: 1000,
      },
    ],
  ],
]);
