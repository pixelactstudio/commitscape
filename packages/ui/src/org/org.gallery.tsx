import type { AppState, ProjectUse } from "@commitscape/data";
import {
  alloc,
  END,
  ORGANISATION,
  PEOPLE,
  REPOSITORY_WEEKS,
  shape,
  times,
  zeros,
  type PersonId,
} from "../../gallery/atlas";
import type { Gallery } from "../../gallery/story";
import { OrgLoading, OrgView } from "./OrgView";
import type { OrgData, OrgProject } from "./model";

const AT = END / 1000;
const DAY = 86_400;
const AGO: Record<string, number> = {
  Today: 0,
  Yesterday: 1,
  "2 days ago": 2,
  "3 days ago": 3,
  "6 days ago": 6,
  "9 days ago": 9,
  "12 days ago": 12,
  "2 weeks ago": 14,
  "3 weeks ago": 21,
  "5 weeks ago": 35,
  April: 240,
  "October 2025": 425,
  "November 2024": 760,
};

const ASKS: Record<string, OrgProject["ask"]> = {
  "atlas-legacy": { name: PEOPLE.jordan, login: null, why: "wrote_most" },
  "starter-shop": { name: PEOPLE.riley, login: null, why: "changed_last" },
  forms: { name: PEOPLE.femi, login: null, why: "wrote_most" },
};

const LANGUAGES = ["TypeScript", "Rust", "Go", "Python", "CSS", "Shell", "Elm", "Ruby"];

const blank = (name: string, rest: Partial<OrgProject> = {}): OrgProject => ({
  id: `northwind/${name}`,
  owner: "northwind",
  name,
  href: null,
  private: false,
  archived: false,
  says: null,
  lines: null,
  commits: null,
  lastCommit: null,
  weeks: null,
  keepers: null,
  ask: null,
  reading: false,
  sizeKb: null,
  open: null,
  stars: null,
  language: null,
  languages: [],
  commits90: null,
  months: null,
  readable: "yes",
  step: null,
  bot: null,
  ...rest,
});

const project = (q: (typeof ORGANISATION)[number], i: number): OrgProject => {
  const last = AT - AGO[q.last]! * DAY;
  return blank(q.name, {
    href: `/gh/northwind/${q.name}`,
    private: q.name === "billing",
    says: q.says,
    lines: q.kiloLines * 1_000,
    commits: q.commits,
    lastCommit: last,
    weeks: REPOSITORY_WEEKS[q.name] ?? zeros(52),
    keepers: q.by.map((id) => ({ name: PEOPLE[id as PersonId], login: null, commits: 6 })),
    ask: ASKS[q.name] ?? null,
    sizeKb: q.kiloLines * 40,
    open: (i * 3) % 11,
    language: LANGUAGES[i % 4]!,
    languages: [
      { name: LANGUAGES[i % 4]!, bytes: q.kiloLines * 30_000 },
      { name: LANGUAGES[(i + 4) % 8]!, bytes: q.kiloLines * 6_000 },
    ],
    commits90: Math.round(q.commits / 4),
    months: alloc(shape(i + 3, 12, 0.6), q.commits),
  });
};

const NORTHWIND: OrgData = {
  owner: "northwind",
  at: AT,
  kind: "organization",
  app: null,
  stopped: null,
  projects: ORGANISATION.map(project),
};

const USE: ProjectUse = {
  usedBy: { "northwind/forms": ["northwind/starter-shop", "northwind/status-page"] },
  advisories: {},
  read: 18,
  of: 18,
};

const APP: AppState = {
  configured: true,
  install: "https://github.com/apps/commitscape/installations/new?state=%2Forg%2Fnorthwind",
  manage: null,
  installed: false,
  covers: null,
  owners: "https://github.com/orgs/northwind/people",
};

const PART: OrgData = {
  ...NORTHWIND,
  app: APP,
  projects: [
    ...NORTHWIND.projects,
    blank("mobile", { reading: true, step: "reading" }),
    blank("load-tests", {
      keepers: [],
      commits90: 0,
      months: zeros(12),
      commits: 0,
      lastCommit: AT - 300 * DAY,
      sizeKb: 800,
    }),
    blank("support-bot", {
      private: true,
      readable: "app",
      keepers: [],
      commits90: 2,
      months: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0],
      commits: 2,
      lastCommit: AT - 20 * DAY,
      sizeKb: 2_400,
    }),
    { ...NORTHWIND.projects[0]!, id: "northwind/old-site", name: "old-site", archived: true },
  ],
};

const github = (i: number): OrgProject => {
  const live = i % 5 === 0;
  const keepers = live ? (i % 3) + 1 : 0;
  const size = shape(i + 5, 3, 0.9)[0]!;
  const commits = live ? 20 + (i % 40) * 7 : i % 7 === 0 ? 3 : 0;
  const name = i % 9 === 0 ? `northwind-platform-integration-service-${i}` : `service-${i}`;
  return blank(name, {
    private: i % 4 === 0,
    readable: i % 4 === 0 && i % 8 === 0 ? "app" : "yes",
    says: i % 3 ? `Part ${i} of the platform` : null,
    commits,
    commits90: live ? commits / 3 : 0,
    lastCommit: AT - (live ? i % 30 : 40 + (i % 700)) * DAY,
    sizeKb: Math.round(100 + size * 90_000),
    open: i % 6,
    language: LANGUAGES[i % 8]!,
    languages: [{ name: LANGUAGES[i % 8]!, bytes: Math.round(10_000 + size * 900_000) }],
    keepers: times(keepers, (k) => ({
      name: Object.values(PEOPLE)[(i + k) % 12]!,
      login: null,
      commits: 4 + k,
    })),
    months: alloc(shape(i + 1, 12, 0.7), commits),
    ask: keepers
      ? null
      : { name: Object.values(PEOPLE)[i % 12]!, login: null, why: "changed_last" },
    archived: i % 31 === 0,
  });
};

const many = (n: number): OrgData => ({
  ...NORTHWIND,
  app: APP,
  projects: times(n, github),
});

const noop = () => undefined;

export const northwind = () => view(NORTHWIND);

const view = (data: OrgData, use: ProjectUse | null = USE) => (
  <OrgView data={data} use={use} onCopy={noop} onRead={noop} onReadAll={noop} onOpen={noop} />
);

const gallery: Gallery = {
  title: "Organisation",
  stories: [
    { name: "Every project", width: 1440, node: view(NORTHWIND) },
    { name: "On a phone", width: 390, node: view(NORTHWIND) },
    { name: "At 820", width: 820, node: view(NORTHWIND) },
    {
      name: "One project",
      width: 1440,
      node: view({ ...NORTHWIND, projects: [project(ORGANISATION[0]!, 0)] }, null),
    },
    {
      name: "Three projects",
      width: 1440,
      node: view({ ...NORTHWIND, projects: ORGANISATION.slice(0, 3).map(project) }, null),
    },
    { name: "600 projects read from GitHub alone", width: 1440, node: view(many(600), null) },
    { name: "600 projects at 2560", width: 2560, node: view(many(600), null) },
    { name: "600 projects on a phone", width: 390, node: view(many(600), null) },
    {
      name: "Some not read, one reading, private ones the App cannot read",
      width: 1440,
      node: view(PART, null),
    },
    { name: "Some not read on a phone", width: 390, node: view(PART, null) },
    {
      name: "The App is not set up on this server",
      width: 1440,
      node: view({ ...PART, app: { ...APP, configured: false, install: null } }, null),
    },
    {
      name: "The App is installed on part of the account",
      width: 1440,
      node: view(
        {
          ...PART,
          app: {
            ...APP,
            installed: true,
            covers: "selected",
            install: null,
            manage: "https://github.com/organizations/northwind/settings/installations/1",
          },
        },
        null,
      ),
    },
    {
      name: "GitHub's allowance ran low",
      width: 1440,
      node: view({ ...many(120), stopped: { resetAt: AT + 1_500, done: 120, of: 578 } }, null),
    },
    {
      name: "From a Shared link",
      width: 1440,
      node: (
        <OrgView
          data={{ ...PART, app: null, projects: PART.projects.map((p) => ({ ...p, href: null })) }}
          linked={false}
        />
      ),
    },
    { name: "No project", width: 1440, node: view({ ...NORTHWIND, projects: [] }, null) },
    { name: "Loading", width: 1440, node: <OrgLoading /> },
    { name: "Loading on a phone", width: 390, node: <OrgLoading /> },
    {
      name: "Reading GitHub, 240 of 578",
      width: 1440,
      node: <OrgLoading owner="northwind" done={240} of={578} />,
    },
  ],
};

export default gallery;
