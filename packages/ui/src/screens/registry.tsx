import type { ComponentType, ReactNode } from "react";
import {
  CircleDot,
  FileCode,
  HeartPulse,
  Package,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  LayoutGrid,
  Orbit,
  ShieldAlert,
  Tag,
  Users,
  Activity as Pulse,
  CalendarDays,
  type LucideIcon,
} from "lucide-react";
import type { Route, Screen } from "../route";
import { Activity, ActivitySkeleton } from "./Activity";
import type { BarProps } from "./bar";
import { branchesBar, BranchesScreen, BranchesSkeleton } from "./Branches";
import { CodeScreen, CodeSkeleton } from "./Code";
import { Commits, CommitsLoading } from "./Commits";
import { DepsScreen, DepsSkeleton } from "./Deps";
import { IssuesScreen, IssuesSkeleton } from "./Issues";
import { DigestScreen, DigestSkeleton } from "./Digest";
import { Overview, OverviewSkeleton } from "./Overview";
import { People, peopleBar, PeopleSkeleton } from "./People";
import type { NamedProps, ScreenBar, ScreenProps } from "./props";
import { PullsBarFor, PullsScreen, PullsSkeleton } from "./Pulls";
import { releasesBar, ReleasesScreen, ReleasesSkeleton } from "./Releases";
import { RiskScreen, RiskSkeleton } from "./Risk";
import { TerrainScreen, TerrainSkeleton } from "./Terrain";
import { VitalsScreen, VitalsSkeleton } from "./Vitals";

export type ScreenView = {
  icon: LucideIcon;
  Skeleton: ComponentType<{ route?: Route }>;
  View: ComponentType<ScreenProps> | null;
  Bar?: ComponentType<BarProps>;
  named?: (props: NamedProps) => ScreenBar;
  tabs?: boolean;
};

/** How each screen in `SCREEN_LIST` is drawn: its sidebar icon, its loading skeleton, its view, and what its page bar holds. */
export const SCREEN_VIEWS: Record<Screen, ScreenView> = {
  overview: { icon: LayoutGrid, Skeleton: OverviewSkeleton, View: Overview },
  people: { icon: Users, Skeleton: PeopleSkeleton, View: People, named: peopleBar },
  activity: { icon: Pulse, Skeleton: ActivitySkeleton, View: Activity },
  commits: { icon: GitCommitHorizontal, Skeleton: CommitsLoading, View: Commits },
  risk: { icon: ShieldAlert, Skeleton: RiskSkeleton, View: RiskScreen },
  releases: {
    icon: Tag,
    Skeleton: ReleasesSkeleton,
    View: ReleasesScreen,
    named: releasesBar,
  },
  digest: { icon: CalendarDays, Skeleton: DigestSkeleton, View: DigestScreen },
  deps: { icon: Package, Skeleton: DepsSkeleton, View: DepsScreen },
  vitals: { icon: HeartPulse, Skeleton: VitalsSkeleton, View: VitalsScreen },
  universe: { icon: Orbit, Skeleton: TerrainSkeleton, View: TerrainScreen, tabs: true },
  code: { icon: FileCode, Skeleton: CodeSkeleton, View: CodeScreen },
  branches: {
    icon: GitBranch,
    Skeleton: BranchesSkeleton,
    View: BranchesScreen,
    named: branchesBar,
  },
  pulls: { icon: GitPullRequest, Skeleton: PullsSkeleton, View: PullsScreen, Bar: PullsBarFor },
  issues: { icon: CircleDot, Skeleton: IssuesSkeleton, View: IssuesScreen },
};

export const SCREEN_SKELETONS = Object.fromEntries(
  Object.entries(SCREEN_VIEWS).map(([screen, v]) => [screen, v.Skeleton]),
) as Record<Screen, ScreenView["Skeleton"]>;
