import type { ProjectUse } from "@commitscape/data";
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

const project = (q: (typeof ORGANISATION)[number]): OrgProject => ({
  id: `northwind/${q.name}`,
  owner: "northwind",
  name: q.name,
  href: `/gh/northwind/${q.name}`,
  private: q.name === "billing",
  archived: false,
  says: q.says,
  lines: q.kiloLines * 1_000,
  commits: q.commits,
  lastCommit: AT - AGO[q.last]! * DAY,
  weeks: REPOSITORY_WEEKS[q.name] ?? zeros(52),
  keepers: q.by.map((id) => ({ name: PEOPLE[id as PersonId], login: null })),
  ask: ASKS[q.name] ?? null,
  reading: false,
});

const NORTHWIND: OrgData = { owner: "northwind", at: AT, projects: ORGANISATION.map(project) };

const USE: ProjectUse = {
  usedBy: { "northwind/forms": ["northwind/starter-shop", "northwind/status-page"] },
  advisories: {},
  read: 18,
  of: 18,
};

const unread = (name: string, rest: Partial<OrgProject> = {}): OrgProject => ({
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
  ...rest,
});

const PART: OrgData = {
  ...NORTHWIND,
  projects: [
    ...NORTHWIND.projects,
    unread("mobile", { reading: true }),
    unread("support-bot", { private: true }),
    unread("load-tests"),
    { ...NORTHWIND.projects[0]!, id: "northwind/old-site", name: "old-site", archived: true },
  ],
};

const MANY: OrgData = {
  ...NORTHWIND,
  projects: times(223, (i) => {
    const size = shape(i + 5, 3, 0.9)[0]!;
    const keepers = i % 9 === 0 ? 0 : i % 3 === 0 ? 1 : 2 + (i % 4);
    const name = i % 7 === 0 ? `northwind-platform-integration-service-${i}` : `service-${i}`;
    return {
      id: `northwind/${name}`,
      owner: "northwind",
      name,
      href: `/gh/northwind/${name}`,
      private: false,
      archived: false,
      says: i % 2 ? `Part ${i} of the platform` : null,
      lines: Math.round(1_000 + size * 40_000),
      commits: keepers * (3 + (i % 11)),
      lastCommit: AT - (i % 80) * DAY,
      weeks: alloc(shape(i + 11, 52, 0.6), keepers * (3 + (i % 11))),
      keepers: times(keepers, (k) => ({
        name: Object.values(PEOPLE)[(i + k) % 12]!,
        login: null,
      })),
      ask: keepers ? null : { name: PEOPLE.priya, login: null, why: "wrote_most" },
      reading: false,
    };
  }),
};

const ONE: OrgData = { ...NORTHWIND, projects: [NORTHWIND.projects[0]!] };

const noop = () => undefined;

export const northwind = () => view(NORTHWIND);

const view = (data: OrgData, use: ProjectUse | null = USE) => (
  <OrgView data={data} use={use} onCopy={noop} onRead={noop} onReadAll={noop} onOpen={noop} />
);

const gallery: Gallery = {
  title: "Organisation",
  stories: [
    { name: "Every project", width: 1192, node: view(NORTHWIND) },
    { name: "On a phone", width: 390, node: view(NORTHWIND) },
    { name: "At 820", width: 747, node: view(NORTHWIND) },
    { name: "One project", width: 1192, node: view(ONE, null) },
    { name: "223 projects", width: 1192, node: view(MANY, null) },
    { name: "223 projects on a phone", width: 390, node: view(MANY, null) },
    { name: "Some not read", width: 1192, node: view(PART, null) },
    { name: "Some not read on a phone", width: 390, node: view(PART, null) },
    {
      name: "From a Shared link",
      width: 1192,
      node: (
        <OrgView
          data={{ ...PART, projects: PART.projects.map((p) => ({ ...p, href: null })) }}
          linked={false}
        />
      ),
    },
    { name: "No project", width: 1192, node: view({ ...NORTHWIND, projects: [] }, null) },
    { name: "Loading", width: 1192, node: <OrgLoading /> },
    { name: "Loading on a phone", width: 390, node: <OrgLoading /> },
  ],
};

export default gallery;
