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
import { N, TOTAL } from "@commitscape/ui/atlas";
import {
  Button,
  Fact,
  Finding,
  Metric,
  PageBar,
  PaneHeader,
  PhoneMetric,
  Presence,
  Sidebar,
  WindowButton,
  type FrameNav,
  type NavGroup,
} from "@commitscape/ui/ds";
import { Hills, HistoryStrip } from "@commitscape/ui/drawings";
import { TERRAIN } from "@commitscape/ui/words";
import { compact, grouped } from "@commitscape/ui/format";
import {
  COMMITS_CHANGE,
  COMMITS_IN_YEAR,
  FOLDER_ROWS,
  HISTORY_START,
  LINES_ADDED,
  MERGED_CHANGE,
  MERGED_IN_YEAR,
  WEEKS,
  YEAR_RELEASES,
  YEAR_START,
} from "./atlas";

const DESCRIPTION = "A TypeScript web framework: file routes, streaming render and server actions.";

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

const METRICS = [
  { label: "Commits", value: grouped(COMMITS_IN_YEAR), change: COMMITS_CHANGE },
  { label: "People", value: "24", change: "+3" },
  { label: "Lines added", value: compact(LINES_ADDED), change: "+9%" },
  { label: "Pull requests merged", value: grouped(MERGED_IN_YEAR), change: MERGED_CHANGE },
];

function Alive() {
  return (
    <span className="flex h-6 shrink-0 items-center rounded-full bg-surface-selected px-2.25">
      <Presence state="active" className="text-primary" />
    </span>
  );
}

function Ledger() {
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden className="size-2 rounded-full bg-data-amount-4" />
      <span className="type-small-13 text-secondary">Everybody</span>
      <span aria-hidden className="ml-2 size-2 rounded-full bg-data-you" />
      <span className="type-small-13 text-secondary">You</span>
    </div>
  );
}

const hills = {
  label: "Commits a week in each folder of atlas, yours in blue",
  start: YEAR_START,
  still: true,
} as const;

/** The four things the Overview says to look at first, and the rest of what atlas is. */
export function LookAtFirst() {
  return (
    <div className="flex flex-col">
      <h3 className="px-6 pt-6 pb-2 type-heading-16 text-primary">Look at first</h3>
      <div className="flex flex-col divide-y divide-line-default pb-2">
        <Finding
          level="act"
          href="#"
          title="server/auth has no Active owner"
          reason="Tomás Ruiz made 67% of its commits and has gone. 38 commits changed it since."
          action="See who knows it next"
        />
        <Finding
          level="watch"
          href="#"
          title="2 packages have had no release in a year"
          reason="domlite and mdx-press, both in production."
          action="Open dependencies"
        />
        <Finding
          level="watch"
          icon={GitPullRequest}
          href="#"
          title="18 pull requests are Idle"
          reason="Nobody has touched them for 90 days."
          action="Open pull requests"
        />
        <Finding
          level="good"
          href="#"
          title="First reviews come in 3h 40m"
          reason="It was 9h in the 12 months before."
          action="See how long each step takes"
        />
      </div>
    </div>
  );
}

function About() {
  return (
    <div className="flex flex-col gap-3.5 border-t border-line-default p-6">
      <h3 className="type-heading-16 text-primary">About</h3>
      <dl className="flex flex-col gap-3.5">
        <Fact name="Maintainers" value="8" detail="3 commits or more in 90 days" />
        <Fact name="Bus Factor" value="3" detail="Jordan, you, Priya. It was 4." />
        <Fact name="Code" value="612k lines" detail="1,906 files in 10 folders" />
      </dl>
    </div>
  );
}

/** The name of the repository, whether it is alive, and what it is. */
export function Identity() {
  return (
    <div className="flex items-end gap-8 border-b border-line-default px-6 py-7">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-center gap-3.5">
          <span className="type-title-36 text-primary">atlas</span>
          <Alive />
        </div>
        <span className="type-body-14 text-secondary">{DESCRIPTION}</span>
      </div>
      {[
        ["TypeScript", "91% of the code"],
        ["MIT", "licence"],
        ["4,212", "stars"],
        ["v3.4.0", "released yesterday"],
      ].map(([value, name]) => (
        <span key={name} className="flex shrink-0 flex-col gap-1">
          <span className="type-body-14-medium text-primary">{value}</span>
          <span className="type-small-13 text-tertiary">{name}</span>
        </span>
      ))}
    </div>
  );
}

/** The first page of atlas, 1440 wide. */
export function OverviewPage() {
  return (
    <div className="flex h-full overflow-hidden rounded-t-xl border border-b-0 border-line-default bg-surface-canvas max-lg:w-215">
      <Sidebar nav={NAV} className="flex max-lg:hidden" />
      <div className="mt-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-t-xl border border-line-default bg-surface-sheet max-lg:ml-2">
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
        <Identity />
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex">
              {METRICS.map((m, i) => (
                <Metric key={m.label} {...m} current={i === 0} />
              ))}
            </div>
            <div className="flex flex-col gap-4 p-6">
              <PaneHeader
                lead
                title="Render passed router in August"
                note="Commits a week in each folder, on one scale up to 27. A commit that changes two folders counts in both."
              >
                <Ledger />
              </PaneHeader>
              <Hills {...hills} rows={FOLDER_ROWS} releases={YEAR_RELEASES} />
              <HistoryStrip
                weeks={TOTAL}
                start={HISTORY_START}
                from={N - 52}
                to={N}
                onWindow={() => {}}
                inset={[84, 44]}
                still
              />
            </div>
          </div>
          <aside className="flex w-85 shrink-0 flex-col border-l border-line-default max-lg:hidden">
            <LookAtFirst />
            <About />
          </aside>
        </div>
      </div>
    </div>
  );
}

const BUSIEST = [...FOLDER_ROWS]
  .sort((a, b) => b.days.reduce((n, v) => n + v, 0) - a.days.reduce((n, v) => n + v, 0))
  .slice(0, 6);

/** The first page of atlas as a phone shows it, 358 wide. */
export function OverviewCard() {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-line-strong bg-surface-sheet">
      <div className="flex flex-col gap-1.5 p-4">
        <div className="flex items-center justify-between">
          <span className="type-title-28 text-primary">atlas</span>
          <Alive />
        </div>
        <span className="type-body-14 text-secondary">{DESCRIPTION}</span>
      </div>
      <div className="grid grid-cols-2 border-t border-line-default">
        {METRICS.map((m, i) => (
          <PhoneMetric
            key={m.label}
            {...m}
            label={m.label === "Pull requests merged" ? "Merged" : m.label}
            current={i === 0}
          />
        ))}
      </div>
      <div className="flex flex-col gap-3 p-4">
        <PaneHeader
          title="Render passed router in August"
          note="Commits a week in the six busiest folders, yours in blue."
        />
        <Hills
          {...hills}
          rows={BUSIEST}
          amp={60}
          rowMin={26}
          labelWidth={64}
          valueWidth={32}
          width={324}
        />
      </div>
    </div>
  );
}
