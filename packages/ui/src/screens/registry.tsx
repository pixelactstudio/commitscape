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
import { BranchesActions, BranchesScreen, BranchesSkeleton } from "./Branches";
import { CodeScreen, CodeSkeleton } from "./Code";
import { Commits, CommitsLoading } from "./Commits";
import { DepsScreen, DepsSkeleton } from "./Deps";
import { IssuesScreen, IssuesSkeleton } from "./Issues";
import { DigestScreen, DigestSkeleton } from "./Digest";
import { Overview, OverviewSkeleton } from "./Overview";
import { People, PeopleSkeleton } from "./People";
import type { ScreenProps } from "./props";
import { PullsScreen, PullsSkeleton } from "./Pulls";
import { ReleasesActions, ReleasesScreen, ReleasesSkeleton } from "./Releases";
import { UNRELEASED } from "../releases/picker";
import { RiskScreen, RiskSkeleton } from "./Risk";
import { TerrainScreen, TerrainSkeleton } from "./Terrain";
import { VitalsScreen, VitalsSkeleton } from "./Vitals";

export type ScreenView = {
  icon: LucideIcon;
  Skeleton: ComponentType<{ route?: Route }>;
  View: ComponentType<ScreenProps & { extra?: ReactNode }> | null;
  Actions?: ComponentType<ScreenProps & { share?: ReactNode }>;
  subject?: (route: Route) => string | undefined;
  tabs?: boolean;
};

/** How each screen in `SCREEN_LIST` is drawn: its sidebar icon, its loading skeleton, its view, what its page bar holds, and the name of the one thing it shows. */
export const SCREEN_VIEWS: Record<Screen, ScreenView> = {
  overview: { icon: LayoutGrid, Skeleton: OverviewSkeleton, View: Overview },
  people: { icon: Users, Skeleton: PeopleSkeleton, View: People },
  activity: { icon: Pulse, Skeleton: ActivitySkeleton, View: Activity },
  commits: { icon: GitCommitHorizontal, Skeleton: CommitsLoading, View: Commits },
  risk: { icon: ShieldAlert, Skeleton: RiskSkeleton, View: RiskScreen },
  releases: {
    icon: Tag,
    Skeleton: ReleasesSkeleton,
    View: ReleasesScreen,
    Actions: ReleasesActions,
    subject: (route) => (route.tag === UNRELEASED ? "Unreleased work" : route.tag),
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
    Actions: BranchesActions,
  },
  pulls: { icon: GitPullRequest, Skeleton: PullsSkeleton, View: PullsScreen },
  issues: { icon: CircleDot, Skeleton: IssuesSkeleton, View: IssuesScreen },
};

export const SCREEN_SKELETONS = Object.fromEntries(
  Object.entries(SCREEN_VIEWS).map(([screen, v]) => [screen, v.Skeleton]),
) as Record<Screen, ScreenView["Skeleton"]>;
