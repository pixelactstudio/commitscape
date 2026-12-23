import type { IssueDetail, IssueList, IssueStats, Meta } from "@commitscape/data";
import type { Gallery } from "../../gallery/story";
import { GitContext, type GitSource } from "../git/source";
import type { Route } from "../route";
import { IssuesScreen } from "./Issues";

const END = 1_765_324_800;
const DAY = 86_400;

const issue = (number: number, title: string, state: "open" | "closed", author: string) => ({
  number,
  title,
  state,
  reason: state === "closed" ? "completed" : null,
  author,
  labels: number % 2 ? [{ name: "bug", colour: "d73a4a" }] : [],
  createdAt: END - (2860 - number) * DAY,
  closedAt: state === "closed" ? END - (2860 - number) * DAY + 3 * DAY : null,
  updatedAt: END - DAY,
  comments: number % 5,
  closedBy: state === "closed" ? [number - 1] : [],
});

const ROWS = [
  issue(2853, "A loader that throws leaves the page blank on slow networks", "open", "priya-nair"),
  issue(2849, "Route manifests are read twice on every deploy", "open", "jordanellis"),
  issue(2841, "Typed links lose the search after a redirect", "closed", "mayachen"),
  issue(2836, "Server actions drop files over two megabytes", "closed", "kenjiw"),
  issue(2830, "Document how to stream an error boundary", "open", "rileyb"),
];

const LIST: IssueList = {
  total: 412,
  counts: { open: 47, closed: 365 },
  span: { since: END - 365 * DAY, until: END },
  page: 1,
  pages: 9,
  read: true,
  rows: ROWS,
};

const weekly = (seed: number) => Array.from({ length: 52 }, (_, i) => ((i * seed) % 11) + 2);

const STATS: IssueStats = {
  span: LIST.span,
  read: true,
  total: 412,
  open: 47,
  opened: 318,
  closed: 301,
  trend: {
    unit: "week",
    from: END - 364 * DAY,
    opened: weekly(7),
    closed: weekly(5),
    open: Array.from({ length: 52 }, (_, i) => 30 + ((i * 13) % 29)),
  },
  people: [
    { login: "jordanellis", opened: 61, closedByPulls: 48 },
    { login: "priya-nair", opened: 44, closedByPulls: 52 },
    { login: "mayachen", opened: 31, closedByPulls: 77 },
  ],
};

const DETAIL: IssueDetail = {
  ...ROWS[2]!,
  pulls: [
    {
      number: 2840,
      title: "Keep the search when a link redirects",
      state: "merged",
      author: "mayachen",
      mergeCommit: null,
    },
  ],
  commit: null,
  url: "https://github.com/northwind/atlas/issues/2841",
};

const git = (id: string, stats: IssueStats = STATS) =>
  ({
    id,
    github: "https://github.com/northwind/atlas",
    href: () => "#",
    issues: async () => LIST,
    issueStats: async () => stats,
    issue: async () => DETAIL,
  }) as unknown as GitSource;

const screen = (source: GitSource, route: Partial<Route> = {}) => (
  <GitContext value={source}>
    <div className="bg-surface-sheet">
      <IssuesScreen
        meta={{ window: "1y" } as Meta}
        route={{ screen: "issues", ...route }}
        go={() => {}}
        params={{}}
      />
    </div>
  </GitContext>
);

const list = git("gallery-issues");

export default {
  title: "Pages/Issues",
  stories: [
    { name: "Issues", width: 1198, node: screen(list) },
    { name: "Issues, 820 wide", width: 726, node: screen(list) },
    { name: "Issues on a phone", width: 390, node: screen(list) },
    { name: "One issue", width: 1198, node: screen(list, { issue: 2841 }) },
    { name: "One issue on a phone", width: 390, node: screen(list, { issue: 2841 }) },
    {
      name: "None read",
      width: 1198,
      node: screen(git("gallery-issues-none", { ...STATS, read: false, total: 0 })),
    },
  ],
} satisfies Gallery;
