import {
  Activity,
  GitCommit,
  Hexagon01,
  Link01,
  Map01,
  SwitchHorizontal01,
  Users01,
} from "@untitledui/icons";
import type { EngineView, Profile } from "@commitscape/data";
import type { Gallery } from "../../gallery/story";
import { TOTAL } from "../../gallery/atlas";
import { twoRepositories } from "../compare/compare.gallery";
import { Button, Frame, PageBar, type FrameNav } from "../ds";
import { northwind } from "../org/org.gallery";
import { shared } from "../person/proof.gallery";
import {
  identity,
  JORDAN_CHECKS,
  MAYA_CALENDAR,
  MAYA_DAYS,
  MAYA_YEARS,
  NOW,
  TOGETHER,
} from "../person/sample";
import { OverviewSample } from "../screens/overview/overview.gallery";
import { v } from "../versus/versus.gallery";
import { CopyShell, ProfileCopy, VersusCopy } from "./CopyViews";
import { copyFoot, type CopyOf } from "./model";

const noop = () => {};

const head = { id: "sample", title: "", path: "#", at: NOW, takenOut: 0 };

const profile: CopyOf<"profile"> = {
  ...head,
  kind: "profile",
  title: "Maya Chen (@mayachen)",
  profile: {
    identity: identity(),
    calendar: MAYA_CALENDAR,
    years: MAYA_YEARS,
    months: [
      {
        month: "2026-08",
        contributions: 260,
        prsMerged: 172,
        prs: { merged: 172, open: 4, closed: 6 },
      },
    ],
    read: { prs: 182, prsTotal: 182, requests: 4, complete: true },
  } as unknown as Profile,
  engine: {
    repos: [{ owner: "northwind", name: "atlas" }],
  } as unknown as EngineView,
  traits: { archetypes: [], achievements: [], complete: true, checks: JORDAN_CHECKS },
  windows: [
    {
      span: "1y",
      from: null,
      to: NOW,
      contributions: 1585,
      before: null,
      activeDays: 295,
      days: 364,
      commits: 1179,
      prsMerged: 172,
      reviews: 224,
      issues: null,
    },
  ],
  days: { ...MAYA_DAYS, repositories: MAYA_DAYS.repositories.filter((r) => !r.private) },
};

const versus: CopyOf<"versus"> = {
  ...head,
  kind: "versus",
  title: "@mayachen and @jordanellis",
  versus: v,
  days: null,
  together: TOGETHER,
};

const visitor = (place: string, reason?: string): FrameNav => ({
  home: "#",
  onSearch: noop,
  top: [],
  groups: [],
  switcher: null,
  account: null,
  visitor: { whatIsThis: "#", onSignIn: noop, reason },
  place,
  page: place,
  homeEntry: null,
  others: [],
});

const entry = (label: string, icon: FrameNav["groups"][number]["items"][number]["icon"]) => ({
  id: label,
  label,
  icon,
  href: "#",
  current: label === "Overview",
});

const report: FrameNav = {
  ...visitor("northwind/atlas"),
  groups: [
    {
      items: [
        entry("Overview", Map01),
        entry("Terrain", Hexagon01),
        entry("People", Users01),
        entry("Activity", Activity),
        entry("Commits", GitCommit),
      ],
    },
  ],
  switcher: {
    kind: "repository",
    owner: "northwind",
    name: "atlas",
    weeks: TOTAL.slice(-52),
    choices: [],
  },
  visitor: { whatIsThis: "#", onSignIn: noop, repository: "atlas" },
  read: { words: "Made today, 14:02", sha: "a91f3c2" },
  page: "Overview",
};

const reportCopy = (
  <Frame nav={report}>
    <PageBar
      title="Overview"
      actions={
        <>
          <Button icon={SwitchHorizontal01}>Compare</Button>
          <Button icon={Link01}>Copy link</Button>
        </>
      }
    />
    <OverviewSample />
  </Frame>
);

const profileCopy = (
  <CopyShell
    nav={{
      ...visitor("Maya Chen", "Put your own year beside Maya’s, and see where you both work."),
      page: "Profile",
    }}
    title="Maya Chen"
    onCopyLink={noop}
    narrow
  >
    <ProfileCopy copy={profile} onCopyLink={noop} />
  </CopyShell>
);

const versusCopy = (
  <CopyShell
    nav={{
      ...visitor("@mayachen and @jordanellis", "Put your own year beside one of theirs."),
      page: "Versus",
    }}
    title="Versus"
    onCopyLink={noop}
    narrow
  >
    <VersusCopy copy={versus} />
  </CopyShell>
);

const comparing = (
  <CopyShell
    nav={visitor("Comparing two repositories")}
    title="Comparing two repositories"
    onCopyLink={noop}
    foot={copyFoot({ kind: "compare", at: NOW, takenOut: 0 })}
  >
    {twoRepositories()}
  </CopyShell>
);

const organisation = (
  <CopyShell
    nav={{
      ...visitor(
        "northwind",
        "See yourself in northwind: your commits in blue, and what waits for you.",
      ),
      page: "Overview",
    }}
    title="northwind"
    onCopyLink={noop}
    foot={copyFoot({ kind: "org", at: NOW, takenOut: 1 })}
  >
    {northwind()}
  </CopyShell>
);

const gallery: Gallery = {
  title: "Copies",
  stories: [
    { name: "Report", width: 1440, height: 1800, node: reportCopy },
    { name: "Report, phone", width: 390, height: 844, node: reportCopy },
    { name: "Profile", width: 1440, height: 1380, node: profileCopy },
    { name: "Profile, phone", width: 390, node: profileCopy },
    { name: "Profile, 820", width: 820, node: profileCopy },
    { name: "Versus, 820", width: 820, node: versusCopy },
    { name: "Versus", width: 1440, height: 1827, node: versusCopy },
    { name: "Versus, phone", width: 390, node: versusCopy },
    { name: "Proof of work", width: 1440, height: 1608, node: shared() },
    { name: "Proof of work, phone", width: 390, node: shared() },
    { name: "Comparing", width: 1440, node: comparing },
    { name: "Comparing, phone", width: 390, node: comparing },
    { name: "Organisation", width: 1440, node: organisation },
    { name: "Organisation, phone", width: 390, node: organisation },
  ],
};

export default gallery;
