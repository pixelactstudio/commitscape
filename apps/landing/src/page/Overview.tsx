import {
  Activity,
  ActivityHeart,
  Folder,
  GitBranch01,
  GitCommit,
  GitPullRequest,
  Hexagon01,
  HomeLine,
  Map01,
  Package,
  Share07,
  ShieldTick,
  SwitchHorizontal01,
  Tag01,
  Users01,
} from "@untitledui/icons";
import {
  Button,
  PageBar,
  Sidebar,
  WindowButton,
  type FrameNav,
  type NavGroup,
} from "@commitscape/ui/ds";
import { compact, grouped } from "@commitscape/ui/format";
import { About, LookAtFirst } from "@commitscape/ui/overview/Aside";
import { CommitsDrawing } from "@commitscape/ui/overview/Drawing";
import { Head } from "@commitscape/ui/overview/Head";
import { Numbers } from "@commitscape/ui/overview/Numbers";
import { TERRAIN } from "@commitscape/ui/words";
import {
  ANCHOR,
  COMMITS_CHANGE,
  COMMITS_IN_YEAR,
  LANDSCAPE,
  LINES_ADDED,
  MERGED_CHANGE,
  MERGED_IN_YEAR,
  OUTLINE,
  WEEKS,
  WHOLE_HISTORY,
  YOU,
  YOURS,
} from "./atlas";

const REPOSITORY = {
  owner: "northwind",
  name: "atlas",
  about: "A TypeScript web framework: file routes, streaming render and server actions.",
  license: "MIT",
  stars: 4212,
  visibility: "Public",
  archived: false,
  yours: false,
};

const entry = (label: string, icon: NavGroup["items"][number]["icon"], count?: number) => ({
  id: label,
  label,
  icon,
  href: "#",
  count,
  current: label === "Overview",
});

const NAV: FrameNav = {
  home: "#",
  onSearch: () => {},
  top: [{ id: "home", label: "Home", icon: HomeLine, href: "#", count: 6 }],
  switcher: { kind: "repository", owner: "northwind", name: "atlas", weeks: WEEKS, choices: [] },
  groups: [
    {
      items: [
        entry("Overview", Map01),
        entry(TERRAIN, Hexagon01),
        entry("People", Users01),
        entry("Activity", Activity),
      ],
    },
    {
      label: "Work",
      items: [
        entry("Pull requests", GitPullRequest, 47),
        entry("Commits", GitCommit),
        entry("Branches", GitBranch01, 12),
        entry("Releases", Tag01),
      ],
    },
    {
      label: "Code",
      items: [
        entry("Files", Folder),
        entry("Risk", ShieldTick),
        entry("Dependencies", Package, 3),
        entry("Vitals", ActivityHeart),
      ],
    },
  ],
  place: "northwind/atlas",
  page: "Overview",
};

const NUMBERS = [
  {
    id: "commits" as const,
    label: "Commits",
    value: grouped(COMMITS_IN_YEAR),
    change: COMMITS_CHANGE,
  },
  { id: "people" as const, label: "People", value: "24", change: "+3" },
  { id: "lines" as const, label: "Lines added", value: compact(LINES_ADDED), change: "+9%" },
  {
    id: "merged" as const,
    label: "Pull requests merged",
    short: "Merged",
    value: grouped(MERGED_IN_YEAR),
    change: MERGED_CHANGE,
  },
];

const FINDINGS = [
  {
    key: "left" as const,
    level: "act" as const,
    title: "server/auth has no Active owner",
    reason: "Tomás Ruiz made 67% of its commits and has gone. 38 commits changed it since.",
    action: "See who knows it next",
    to: { screen: "code" as const },
  },
  {
    key: "packages" as const,
    level: "watch" as const,
    title: "2 packages have had no release in a year",
    reason: "domlite and mdx-press, both in production.",
    action: "Open dependencies",
    to: { screen: "deps" as const },
  },
  {
    key: "idle" as const,
    level: "watch" as const,
    title: "18 pull requests are Idle",
    reason: "Nobody has touched them for 90 days.",
    action: "Open pull requests",
    to: { screen: "pulls" as const },
  },
  {
    key: "review" as const,
    level: "good" as const,
    title: "First reviews come in 3h 40m",
    reason: "It was 9h in the 12 months before.",
    action: "See how long each step takes",
    to: { screen: "pulls" as const },
  },
];

const nothing = () => {};

/** What the Overview shows of the repository above its numbers. */
export function Identity() {
  return <Head repo={REPOSITORY} outline={OUTLINE} anchor={ANCHOR} />;
}

/** The four things the Overview says to look at first. */
export function Look() {
  return <LookAtFirst findings={FINDINGS} loading={false} failed={false} />;
}

/**
 * The first page of atlas, made of the product's own Overview parts: 1440 wide with its frame,
 * narrower without the frame and the column, and on a phone as the product lays itself out there.
 */
export function OverviewPage() {
  return (
    <div className="flex h-full overflow-hidden rounded-t-xl border border-b-0 border-line-default bg-surface-canvas max-sm:rounded-xl max-sm:border-b max-sm:border-line-strong">
      <Sidebar nav={NAV} className="flex max-lg:hidden" />
      <div className="mt-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-t-xl border border-line-default bg-surface-sheet max-lg:ml-2 max-sm:m-0 max-sm:border-0">
        <div className="max-sm:hidden">
          <PageBar
            as="div"
            title="Overview"
            actions={
              <>
                <WindowButton label="12 months" since="since 10 Dec 2025" />
                <Button icon={SwitchHorizontal01}>Compare</Button>
                <Button icon={Share07}>Share</Button>
              </>
            }
          />
        </div>
        <Identity />
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <Numbers numbers={NUMBERS} tab="commits" onTab={nothing} />
            <CommitsDrawing
              landscape={LANDSCAPE}
              yours={YOURS}
              history={WHOLE_HISTORY}
              anchor={ANCHOR}
              span="1y"
              onRange={nothing}
              expanded={false}
              onExpand={nothing}
              windowControl={<WindowButton label="12 months" />}
            />
          </div>
          <aside className="flex w-85 shrink-0 flex-col divide-y divide-line-default border-l border-line-default max-lg:hidden">
            <Look />
            <About outline={OUTLINE} loading={false} you={YOU} />
          </aside>
        </div>
      </div>
    </div>
  );
}
