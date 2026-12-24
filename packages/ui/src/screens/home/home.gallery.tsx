import type { ReactNode } from "react";
import type {
  LatelyEvent,
  LatelyFeed,
  MyRepositories,
  MyRepository,
  NeedItem,
  Needs,
  PersonDays,
} from "@commitscape/data";
import type { Gallery } from "../../../gallery/story";
import { END, MY_YEAR, PEOPLE, sum, times } from "../../../gallery/atlas";
import { HomeView, type HomeViewProps } from "./View";

const DAY = 86_400;
const now = END / 1000 + 14 * 3600;
const firstDay = Math.floor(now / DAY) - 364;

const pull = (
  kind: "review" | "changes" | "approved",
  number: number,
  title: string,
  who: string,
  ago: number,
  more: Partial<NeedItem> = {},
): NeedItem =>
  ({
    kind,
    key: `${kind}:${number}`,
    repo: "northwind/atlas",
    number,
    title,
    url: `https://github.com/northwind/atlas/pull/${number}`,
    who,
    at: now - ago,
    files: 14,
    additions: 340,
    deletions: 72,
    checks: null,
    approvers: [],
    ...more,
  }) as NeedItem;

const items: NeedItem[] = [
  pull("review", 2852, "Server actions for nested forms", PEOPLE.priya, 3600),
  pull("changes", 2831, "Stream errors past the shell", PEOPLE.jordan, 3 * 3600, {
    checks: { passed: 4, failed: 2, running: 0, total: 6 },
  } as Partial<NeedItem>),
  pull("approved", 2844, "Drop the Node 18 shims", PEOPLE.priya, 5 * 3600, {
    approvers: [PEOPLE.priya, PEOPLE.jordan],
    checks: { passed: 6, failed: 0, running: 0, total: 6 },
  } as Partial<NeedItem>),
  {
    kind: "vulnerable",
    key: "vulnerable:net",
    repo: "quarry-labs/ledger",
    name: "golang.org/x/net",
    ecosystem: "Go",
    version: "0.17.0",
    severity: "high",
    fixed: "0.23.0",
    advisories: 1,
    at: now - 2 * DAY,
  },
  {
    kind: "hotspot",
    key: "hotspot:session",
    repo: "northwind/atlas",
    path: "server/auth/session.ts",
    owner: PEOPLE.tomas,
    ownerLast: now - 630 * DAY,
    yours: 6,
    commits: 22,
    at: now - 630 * DAY,
  },
];

const needs: Needs = {
  items,
  done: 0,
  github: "read",
  checkedAt: now - 120,
  repos: times(27, (i) => `northwind/repo-${i}`),
  failed: [],
};

const event = (
  kind: LatelyEvent["kind"],
  who: string | null,
  title: string,
  ago: number,
): LatelyEvent => ({
  kind,
  repo: "northwind/atlas",
  at: now - ago,
  who,
  number: 2800,
  title,
  url: "https://github.com/northwind/atlas",
  count: null,
  yours: false,
  tag: null,
  yourCommits: null,
});

const lately: LatelyFeed = {
  since: now - 3 * DAY,
  until: now,
  first: false,
  repositories: 27,
  totals: { opened: 4, merged: 9, reviews: 12, releases: 1 },
  events: [
    event("merged", PEOPLE.jordan, "Cache the route manifest", 720),
    event("opened", PEOPLE.priya, "Server actions for nested forms", 3600),
    { ...event("release", null, "v3.4.0", DAY), tag: "v3.4.0", count: 316, yourCommits: 13 },
    event("changes", PEOPLE.kenji, "Smaller route tree", DAY + 7200),
  ],
  more: 0,
};

const first = (days: readonly number[], total: number) => {
  let left = total;
  return days.map((n) => {
    const taken = Math.min(n, left);
    left -= taken;
    return taken;
  });
};

const days: PersonDays = {
  login: "mayachen",
  scope: "self",
  firstDay,
  made: times(365, (i) => sum(MY_YEAR.map((r) => r.made[i] ?? 0))),
  reviewed: times(365, (i) => sum(MY_YEAR.map((r) => r.reviewed[i] ?? 0))),
  before: { made: 1210, reviewed: 195 },
  repositories: MY_YEAR.slice(0, 6).map((r, i) => ({
    owner: r.owner,
    name: r.name,
    private: false,
    made: r.made,
    reviewed: r.reviewed,
    opened: first(r.made, [147, 0, 22, 9, 6, 4][i] ?? 0),
    total: sum(r.made) + sum(r.reviewed),
    place: null,
  })),
  others: { repositories: 21, made: 71, reviewed: 0 },
  unnamed: { repositories: 0, made: 0, reviewed: 0 },
  source: "github",
  readAt: now,
};

const repository = (r: (typeof MY_YEAR)[number], i: number): MyRepository => ({
  id: `${r.owner}/${r.name}`,
  owner: r.owner,
  name: r.name,
  private: false,
  description: null,
  language: "TypeScript",
  stars: 100,
  account: r.owner,
  sources: ["committed"],
  state: "ready",
  progress: null,
  readAt: now,
  viewedAt: null,
  pinned: i < 2,
  followed: true,
  left: false,
  days: r.made,
  yours: r.made,
  commits: r.commits * 3,
  yourCommits: r.commits,
  lastCommit: now - DAY,
  week: {
    commits: [60, 2, 2, 8, 29, 79][i] ?? 0,
    bots: i === 5 ? 12 : 0,
    people: [8, 1, 2, 4, 14, 41][i] ?? 0,
    newcomers: i === 3 ? 1 : 0,
    opened: 0,
    merged: [19, 0, 1, 0, 12, 38][i] ?? 0,
    reviews: 3,
    releases: 0,
  },
  open: [47, 2, 6, 11, 38, 140][i] ?? 0,
  waiting: i === 0 ? 4 : 0,
});

const listed = MY_YEAR.slice(0, 6).map(repository);

const repositories: MyRepositories = {
  firstDay,
  chosen: true,
  repositories: [
    ...listed,
    ...times(21, (i) => ({
      ...listed[1]!,
      id: `mayachen/other-${i}`,
      name: `other-${i}`,
      pinned: false,
      followed: false,
    })),
  ],
};

const Frame = ({ children }: { children: ReactNode }) => (
  <div className="flex">
    <div className="w-60 shrink-0 bg-surface-canvas max-[68.75rem]:hidden" />
    <div className="min-w-0 flex-1">{children}</div>
  </div>
);

function Shown(change: Partial<HomeViewProps>) {
  return (
    <Frame>
      <HomeView
        login="mayachen"
        now={now}
        needs={needs}
        needsFailed={false}
        lately={lately}
        latelyFailed={false}
        repositories={repositories}
        repositoriesFailed={false}
        days={days}
        daysFailed={false}
        offline={false}
        onDone={() => Promise.resolve()}
        onRetry={() => undefined}
        {...change}
      />
    </Frame>
  );
}

const loading = {
  now: null,
  needs: null,
  lately: null,
  repositories: null,
  days: null,
};

export default {
  title: "Home",
  stories: [
    { name: "ordinary", width: 1440, node: <Shown /> },
    { name: "820 wide", width: 820, node: <Shown /> },
    { name: "phone", width: 390, node: <Shown /> },
    {
      name: "nothing waits",
      width: 1440,
      node: <Shown needs={{ ...needs, items: [], done: 2 }} />,
    },
    { name: "nothing waits, phone", width: 390, node: <Shown needs={{ ...needs, items: [] }} /> },
    { name: "offline", width: 1440, node: <Shown offline /> },
    {
      name: "GitHub does not answer, phone",
      width: 390,
      node: <Shown needs={{ ...needs, github: "kept", checkedAt: now - 3600 }} />,
    },
    { name: "loading", width: 1440, node: <Shown {...loading} /> },
    { name: "loading, phone", width: 390, node: <Shown {...loading} /> },
    {
      name: "nothing yet",
      width: 1440,
      node: (
        <Shown
          needs={{ ...needs, items: [], repos: [] }}
          lately={{ ...lately, events: [], first: true }}
          repositories={{ ...repositories, repositories: [] }}
          days={{
            ...days,
            made: times(365, () => 0),
            reviewed: times(365, () => 0),
            before: null,
            repositories: [],
            others: { repositories: 0, made: 0, reviewed: 0 },
          }}
        />
      ),
    },
    {
      name: "a part failed",
      width: 1440,
      node: (
        <Shown
          needs={{ ...needs, github: "failed" }}
          days={null}
          daysFailed
          lately={null}
          latelyFailed
        />
      ),
    },
  ],
} satisfies Gallery;
