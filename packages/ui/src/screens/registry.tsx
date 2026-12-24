import type { ComponentType } from "react";
import type { Route, Screen } from "../route";
import { Activity, ActivitySkeleton } from "./Activity";
import type { BarProps, OwnBar } from "./bar";
import { branchesBar, BranchesScreen, BranchesSkeleton } from "./Branches";
import { codeBar, CodeScreen, CodeSkeleton } from "./Code";
import { commitBar, Commits, CommitsLoading } from "./Commits";
import { DepsScreen, DepsSkeleton } from "./Deps";
import { IssuesScreen, IssuesSkeleton } from "./Issues";
import { DigestScreen, DigestSkeleton } from "./Digest";
import { Overview, OverviewSkeleton } from "./Overview";
import { People, peopleBar, PeopleSkeleton } from "./People";
import type { NamedProps, ScreenBar, ScreenProps } from "./props";
import { pullsBar, PullsScreen, PullsSkeleton } from "./Pulls";
import { releasesBar, ReleasesScreen, ReleasesSkeleton } from "./Releases";
import { RiskScreen, RiskSkeleton } from "./Risk";
import { TerrainScreen, TerrainSkeleton } from "./Terrain";
import { VitalsScreen, VitalsSkeleton } from "./Vitals";

export type ScreenView = {
  Skeleton: ComponentType<{ route?: Route }>;
  View: ComponentType<ScreenProps> | null;
  ownBar?: (props: BarProps) => OwnBar | null;
  named?: (props: NamedProps) => ScreenBar;
  tabs?: boolean;
};

/** How each screen in `SCREEN_LIST` is drawn: its loading skeleton, its view, and what its page bar holds. */
export const SCREEN_VIEWS: Record<Screen, ScreenView> = {
  overview: { Skeleton: OverviewSkeleton, View: Overview },
  people: { Skeleton: PeopleSkeleton, View: People, named: peopleBar },
  activity: { Skeleton: ActivitySkeleton, View: Activity },
  commits: { Skeleton: CommitsLoading, View: Commits, ownBar: commitBar },
  risk: { Skeleton: RiskSkeleton, View: RiskScreen },
  releases: {
    Skeleton: ReleasesSkeleton,
    View: ReleasesScreen,
    named: releasesBar,
  },
  digest: { Skeleton: DigestSkeleton, View: DigestScreen },
  deps: { Skeleton: DepsSkeleton, View: DepsScreen },
  vitals: { Skeleton: VitalsSkeleton, View: VitalsScreen },
  universe: { Skeleton: TerrainSkeleton, View: TerrainScreen, tabs: true },
  code: { Skeleton: CodeSkeleton, View: CodeScreen, ownBar: codeBar },
  branches: {
    Skeleton: BranchesSkeleton,
    View: BranchesScreen,
    named: branchesBar,
  },
  pulls: { Skeleton: PullsSkeleton, View: PullsScreen, ownBar: pullsBar },
  issues: { Skeleton: IssuesSkeleton, View: IssuesScreen },
};

export const SCREEN_SKELETONS = Object.fromEntries(
  Object.entries(SCREEN_VIEWS).map(([screen, v]) => [screen, v.Skeleton]),
) as Record<Screen, ScreenView["Skeleton"]>;
