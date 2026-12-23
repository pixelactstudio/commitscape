import {
  Activity,
  ActivityHeart,
  Building07,
  FileCheck02,
  Folder,
  GitBranch01,
  GitCommit,
  GitPullRequest,
  Grid01,
  Hexagon01,
  HomeLine,
  Image01,
  Map01,
  Package,
  Scales01,
  Settings01,
  ShieldTick,
  Tag01,
  User01,
  Users01,
} from "@untitledui/icons";
import type { Gallery } from "../../../gallery/story";
import { TOTAL } from "../../../gallery/atlas";
import { Button } from "../Button";
import { PaneHeader } from "../PaneHeader";
import { RepositoryTile } from "../RepositoryTile";
import { ViewTab } from "../ViewTab";
import { Frame } from "./Frame";
import type { FrameNav, NavGroup } from "./model";
import { PageBar } from "./PageBar";
import { Pane, SideColumn } from "./Panes";
import { WindowControl } from "./WindowControl";

const weeks = TOTAL.slice(-52);
const noop = () => {};

const entry = (
  label: string,
  icon: FrameNav["groups"][number]["items"][number]["icon"],
  count?: number,
) => ({
  id: label,
  label,
  icon,
  href: "#",
  count,
});

const current = (groups: NavGroup[], label: string): NavGroup[] =>
  groups.map((group) => ({
    ...group,
    items: group.items.map((item) => ({ ...item, current: item.label === label })),
  }));

const account = {
  name: "Maya Chen",
  login: null,
  items: [
    { id: "profile", label: "Profile", icon: User01, href: "#" },
    { id: "settings", label: "Settings", icon: Settings01, href: "#" },
  ],
};

const top = [
  { id: "home", label: "Home", icon: HomeLine, href: "#", count: 6 },
  { id: "repositories", label: "Repositories", icon: Grid01, href: "#", count: 27 },
];

const repository: NavGroup[] = [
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
      entry("Dependencies", Package),
      entry("Vitals", ActivityHeart),
    ],
  },
];

const yours: NavGroup[] = [
  {
    label: "You",
    items: [
      entry("Profile", User01),
      entry("Proof of work", FileCheck02),
      entry("Cards", Image01),
      entry("Versus", Scales01),
    ],
  },
  {
    label: "Pinned",
    items: ["northwind/atlas", "northwind/atlas-cli", "northwind/ledger"].map((name) => ({
      ...entry(name, Grid01),
      lead: <RepositoryTile weeks={weeks} size={18} />,
    })),
  },
  { label: "Organisations", items: [entry("Northwind", Building07)] },
];

const base: FrameNav = {
  home: "#",
  onSearch: noop,
  top,
  groups: current(repository, "Overview"),
  switcher: {
    kind: "repository",
    owner: "northwind",
    name: "atlas",
    weeks,
    choices: ["atlas-cli", "ledger"].map((name) => ({
      id: name,
      owner: "northwind",
      name,
      href: "#",
      weeks,
    })),
    add: { label: "Add a repository", href: "#" },
    all: { label: "All repositories", href: "#" },
  },
  account,
  read: { words: "Read 5 minutes ago", sha: "a91f3c2" },
  place: "northwind/atlas",
  page: "Overview",
  homeEntry: { href: "#", waiting: 6 },
  others: yours,
};

const organisation: FrameNav = {
  ...base,
  groups: current(
    [
      {
        items: [
          entry("Overview", Map01),
          entry("Repositories", Grid01, 18),
          entry("People", Users01),
        ],
      },
    ],
    "Overview",
  ),
  switcher: { kind: "organisation", name: "Northwind", choices: [] },
  read: null,
};

const own: FrameNav = {
  ...base,
  groups: current(yours, "Profile"),
  switcher: { kind: "you", name: "Maya Chen", login: null, choices: [] },
  read: null,
  place: "Maya Chen",
  page: "Profile",
};

const visitor: FrameNav = {
  ...base,
  top: [],
  account: null,
  homeEntry: null,
  visitor: { whatIsThis: "#", repository: "atlas", onSignIn: noop },
};

const page = (
  <>
    <PageBar
      title="Overview"
      tabs={
        <>
          <ViewTab label="Open" count={47} current />
          <ViewTab label="Merged" />
        </>
      }
      actions={
        <>
          <WindowControl
            label="12 months"
            since="since 10 Dec 2025"
            spans={[
              { value: "30d", label: "30 days", commits: 238 },
              { value: "90d", label: "90 days", commits: 726 },
              { value: "1y", label: "12 months", commits: 2184 },
              { value: "all", label: "All of it", commits: 9412 },
            ]}
            value="1y"
            onSpan={noop}
            history={{ firstDay: 17_960, days: TOTAL }}
            range={{ from: 17_960 + TOTAL.length - 52, to: 17_960 + TOTAL.length - 1 }}
            onRange={noop}
          />
          <Button>Compare</Button>
          <Button variant="primary">Share</Button>
        </>
      }
    />
    <SideColumn
      aside={
        <Pane>
          <PaneHeader
            title="Three people made 82% of the commits"
            note="Commits in 12 months, by person."
          />
          <div className="h-48 rounded-md bg-data-track" />
        </Pane>
      }
    >
      <Pane>
        <PaneHeader
          lead
          title="Render passed router in August"
          note="Commits a week, by folder."
          link={{ label: "All 24 people", href: "#" }}
        />
        <div className="h-80 rounded-md bg-data-track" />
      </Pane>
      <Pane>
        <PaneHeader title="A release every 23 days" note="Releases in 12 months." />
        <div className="h-32 rounded-md bg-data-track" />
      </Pane>
    </SideColumn>
  </>
);

const framed = (nav: FrameNav) => <Frame nav={nav}>{page}</Frame>;

export default {
  title: "Frame",
  stories: [
    { name: "Repository 1440", width: 1440, height: 900, node: framed(base) },
    { name: "Organisation 1440", width: 1440, height: 900, node: framed(organisation) },
    { name: "Your pages 1440", width: 1440, height: 900, node: framed(own) },
    { name: "Visitor 1440", width: 1440, height: 900, node: framed(visitor) },
    { name: "Wide 1920", width: 1920, height: 1000, node: framed(base) },
    { name: "Rail 820", width: 820, height: 1180, node: framed(base) },
    { name: "Phone 390", width: 390, height: 844, node: framed(base) },
    {
      name: "Phone everything else",
      width: 390,
      height: 844,
      node: framed(base),
      press: ["All pages"],
    },
    {
      name: "Phone another repository",
      width: 390,
      height: 844,
      node: framed(base),
      press: ["All pages", "Another"],
    },
    { name: "Phone which time", width: 390, height: 844, node: framed(base), press: ["12 months"] },
    { name: "Window menu", width: 1440, height: 900, node: framed(base), press: ["12 months"] },
  ],
} satisfies Gallery;
