import type { ReactNode } from "react";
import {
  Activity,
  GitBranch01,
  GitCommit,
  GitPullRequest,
  Grid01,
  Hexagon01,
  HomeLine,
  Map01,
  Tag01,
  Users01,
} from "@untitledui/icons";
import type { DataSource, PullBoard } from "@commitscape/data";
import { TOTAL } from "../../gallery/atlas";
import {
  ATLAS_BOARD,
  ATLAS_WAITS,
  EMPTY_BOARD,
  HEADER_2852,
  HUGE_BOARD,
  INSIGHT_2852,
  LIVE_2852,
  MERGED_LIST,
  PULL_PAIRS,
  PULL_TREE,
  PULLS_NOW,
  TINY_BOARD,
} from "../../gallery/atlas/pulls";
import type { Gallery } from "../../gallery/story";
import { SourceContext } from "../data";
import { Frame } from "../ds/frame/Frame";
import type { FrameNav } from "../ds/frame/model";
import { GitContext, type GitSource } from "../git/source";
import type { BoardFilter } from "./board";
import { BoardView, type BoardViewProps } from "./BoardView";
import { CycleSkeletonView, CycleView } from "./CycleView";
import { EmptyPulls } from "./Empty";
import type { PullLinks } from "./links";
import { ListView } from "./ListView";
import { OneView, PullSkeletonView } from "./OneView";
import { Peek } from "./Peek";
import { GitHubAction, PullBar, PullsBar, PullsPhoneTabs, type PullsView } from "./PullsBar";
import { BoardSkeletonView } from "./Skeleton";

const noop = () => {};
const weeks = TOTAL.slice(-52);
const GITHUB = "https://github.com/northwind/atlas";
const HREFS = { open: "#", merged: "#", closed: "#", time: "#" };

const links: PullLinks = {
  pull: () => "#",
  person: () => "#",
  file: () => "#",
  commit: () => "#",
  issue: () => "#",
  github: GITHUB,
};

const source = {
  id: "atlas",
  meta: { name: "northwind/atlas" },
  get: async () => ({ commits: 2184, active_people: 23 }),
} as unknown as DataSource;

const git = { github: GITHUB, href: () => "#" } as unknown as GitSource;

const entry = (label: string, icon: FrameNav["groups"][number]["items"][number]["icon"]) => ({
  id: label,
  label,
  icon,
  href: "#",
  current: label === "Pull requests",
});

const nav: FrameNav = {
  home: "#",
  onSearch: noop,
  top: [
    { id: "home", label: "Home", icon: HomeLine, href: "#" },
    { id: "repositories", label: "Repositories", icon: Grid01, href: "#" },
  ],
  groups: [
    {
      items: [
        entry("Overview", Map01),
        entry("Terrain", Hexagon01),
        entry("People", Users01),
        entry("Activity", Activity),
      ],
    },
    {
      label: "Work",
      items: [
        entry("Pull requests", GitPullRequest),
        entry("Commits", GitCommit),
        entry("Branches", GitBranch01),
        entry("Releases", Tag01),
      ],
    },
  ],
  switcher: { kind: "repository", owner: "northwind", name: "atlas", weeks, choices: [] },
  account: { name: "Maya Chen", login: null, items: [] },
  read: { words: "Read 5 minutes ago", sha: "a91f3c2" },
  place: "northwind/atlas",
  page: "Pull requests",
  homeEntry: { href: "#", waiting: 6 },
  others: [],
};

const framed = (children: ReactNode, page = "Pull requests") => (
  <SourceContext value={source}>
    <GitContext value={git}>
      <Frame nav={{ ...nav, page }}>{children}</Frame>
    </GitContext>
  </SourceContext>
);

const bar = (view: PullsView, board: PullBoard) => (
  <PullsBar
    view={view}
    counts={board.counts}
    hrefs={HREFS}
    actions={<GitHubAction href={`${GITHUB}/pulls`} />}
  />
);

const peekOf = (board: PullBoard) => {
  const pull = board.rows[0];
  return pull ? (
    <Peek
      pull={pull}
      insight={INSIGHT_2852}
      usual={Math.round(3.67 * 3600)}
      you="maya"
      now={board.at}
      links={links}
      onNext={noop}
      onClose={noop}
    />
  ) : undefined;
};

const list = (board: PullBoard, over: Partial<BoardViewProps> = {}) =>
  framed(
    <>
      {bar("open", board)}
      <BoardView
        board={board}
        filter={{}}
        onFilter={noop}
        options={{ authors: [], reviewers: [], labels: [] }}
        sort="acts"
        onSort={noop}
        selected={board.rows[0]?.number ?? null}
        onSelect={noop}
        onOpen={noop}
        links={links}
        tabs={<PullsPhoneTabs view="open" counts={board.counts} hrefs={HREFS} />}
        peek={peekOf(board)}
        {...over}
      />
    </>,
  );

const nothing: BoardFilter = { q: "graphql" };

const loading = framed(
  <>
    <PullsBar
      view="open"
      counts={null}
      hrefs={HREFS}
      actions={<GitHubAction href={`${GITHUB}/pulls`} />}
    />
    <BoardSkeletonView />
  </>,
);

const merged = framed(
  <>
    {bar("merged", ATLAS_BOARD)}
    <ListView
      state="merged"
      list={MERGED_LIST}
      span="in the last year"
      stale={false}
      now={PULLS_NOW}
      filter={{}}
      onFilter={noop}
      options={{ authors: [], reviewers: [], labels: [] }}
      sort="default"
      onSort={noop}
      onPage={noop}
      selected={MERGED_LIST.rows[0]?.number ?? null}
      onSelect={noop}
      onOpen={noop}
      links={links}
      tabs={<PullsPhoneTabs view="merged" counts={ATLAS_BOARD.counts} hrefs={HREFS} />}
    />
  </>,
);

const one = (over: { failed?: boolean } = {}) =>
  framed(
    <>
      <PullBar number={2852} back="#" place="1 of 4 that wait for you" next="#" />
      <OneView
        h={HEADER_2852}
        now={PULLS_NOW}
        you="maya"
        links={links}
        insight={over.failed ? undefined : INSIGHT_2852}
        insightFailed={over.failed ?? false}
        onRetry={noop}
        waits={ATLAS_WAITS}
        live={LIVE_2852}
        tree={over.failed ? null : PULL_TREE}
        pairs={PULL_PAIRS}
        asked={LIVE_2852.asked}
        commits={[
          {
            sha: "a91f3c2",
            subject: "Parse nested field names",
            author: "Priya Nair",
            at: PULLS_NOW - 7200,
          },
          {
            sha: "77b0d14",
            subject: "Keep the action id on a nested form",
            author: "Priya Nair",
            at: PULLS_NOW - 9000,
          },
        ]}
        description={<p>A form inside a form now keeps its own action.</p>}
        branch="#"
      />
    </>,
    "Pull request 2852",
  );

const time = (waits = ATLAS_WAITS) =>
  framed(
    <>
      <PullsBar view="time" counts={ATLAS_BOARD.counts} hrefs={HREFS} />
      <CycleView
        waits={waits}
        window="1y"
        board={ATLAS_BOARD}
        links={links}
        now={PULLS_NOW}
        allUnreviewed="#"
        tabs={<PullsPhoneTabs view="time" counts={ATLAS_BOARD.counts} hrefs={HREFS} />}
      />
    </>,
  );

const empty = (board: PullBoard) =>
  framed(
    <>
      {bar("open", board)}
      <EmptyPulls board={board} route={{ screen: "pulls" }} />
    </>,
  );

export default {
  title: "Pull requests",
  stories: [
    { name: "The list", width: 1440, height: 1080, node: list(ATLAS_BOARD) },
    { name: "The list at 820", width: 820, height: 1180, node: list(ATLAS_BOARD) },
    { name: "The list on a phone", width: 390, node: list(ATLAS_BOARD) },
    { name: "A great deal", width: 1440, height: 1080, node: list(HUGE_BOARD) },
    { name: "One waits", width: 1440, height: 900, node: list(TINY_BOARD) },
    {
      name: "Nothing matches",
      width: 1440,
      height: 900,
      node: list(ATLAS_BOARD, {
        filter: nothing,
        elsewhere: { label: "See the 4 that were merged", href: "#" },
      }),
    },
    {
      name: "GitHub does not answer",
      width: 1440,
      height: 1080,
      node: list(ATLAS_BOARD, { stale: { since: "09:14", retry: noop } }),
    },
    { name: "None yet", width: 1440, height: 900, node: empty(EMPTY_BOARD) },
    { name: "Loading", width: 1440, height: 900, node: loading },
    { name: "Loading on a phone", width: 390, height: 844, node: loading },
    { name: "Merged", width: 1440, height: 900, node: merged },
    { name: "Merged on a phone", width: 390, node: merged },
    { name: "One pull request", width: 1440, node: one() },
    { name: "One pull request at 820", width: 820, node: one() },
    { name: "One pull request on a phone", width: 390, node: one() },
    { name: "One pull request, its files unread", width: 1440, node: one({ failed: true }) },
    {
      name: "One pull request, loading",
      width: 1440,
      height: 900,
      node: framed(<PullSkeletonView />),
    },
    { name: "How long it takes", width: 1440, node: time() },
    { name: "How long it takes on a phone", width: 390, node: time() },
    {
      name: "How long, nothing merged",
      width: 1440,
      height: 900,
      node: time({
        ...ATLAS_WAITS,
        merged: 0,
        mergedBefore: null,
        steps: [],
        sizes: [],
        folders: [],
        months: [],
        late: { past: null, total: 0, folder: null, longest: [] },
      }),
    },
    { name: "How long, loading", width: 1440, height: 900, node: framed(<CycleSkeletonView />) },
  ],
} satisfies Gallery;
