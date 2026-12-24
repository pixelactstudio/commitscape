import { use, type ComponentType } from "react";
import { SCREENS, type Route, type Screen } from "../route";
import type { BarProps, OwnBar } from "./bar";
import { partsOf } from "./parts";
import type { NamedProps, ScreenBar, ScreenProps } from "./props";

export type ScreenView = {
  Skeleton: ComponentType<{ route?: Route }>;
  View: ComponentType<ScreenProps> | null;
  ownBar?: (props: BarProps) => OwnBar | null;
  named?: (props: NamedProps) => ScreenBar;
};

/** How each screen in `SCREEN_LIST` is drawn: its loading skeleton, its view, and what its page bar holds, each in a file of its own that is fetched when the screen is asked for. */
const SCREEN_VIEWS: Record<Screen, () => Promise<ScreenView>> = {
  overview: () =>
    import("./Overview").then((m) => ({ Skeleton: m.OverviewSkeleton, View: m.Overview })),
  people: () =>
    import("./People").then((m) => ({
      Skeleton: m.PeopleSkeleton,
      View: m.People,
      named: m.peopleBar,
    })),
  activity: () =>
    import("./Activity").then((m) => ({ Skeleton: m.ActivitySkeleton, View: m.Activity })),
  commits: () =>
    import("./Commits").then((m) => ({
      Skeleton: m.CommitsLoading,
      View: m.Commits,
      ownBar: m.commitBar,
    })),
  risk: () => import("./Risk").then((m) => ({ Skeleton: m.RiskSkeleton, View: m.RiskScreen })),
  releases: () =>
    import("./Releases").then((m) => ({
      Skeleton: m.ReleasesSkeleton,
      View: m.ReleasesScreen,
      named: m.releasesBar,
    })),
  digest: () =>
    import("./Digest").then((m) => ({ Skeleton: m.DigestSkeleton, View: m.DigestScreen })),
  deps: () => import("./Deps").then((m) => ({ Skeleton: m.DepsSkeleton, View: m.DepsScreen })),
  vitals: () =>
    import("./Vitals").then((m) => ({ Skeleton: m.VitalsSkeleton, View: m.VitalsScreen })),
  universe: () =>
    import("./Terrain").then((m) => ({ Skeleton: m.TerrainSkeleton, View: m.TerrainScreen })),
  code: () =>
    import("./Code").then((m) => ({
      Skeleton: m.CodeSkeleton,
      View: m.CodeScreen,
      ownBar: m.codeBar,
    })),
  branches: () =>
    import("./Branches").then((m) => ({
      Skeleton: m.BranchesSkeleton,
      View: m.BranchesScreen,
      named: m.branchesBar,
    })),
  pulls: () =>
    import("./Pulls").then((m) => ({
      Skeleton: m.PullsSkeleton,
      View: m.PullsScreen,
      ownBar: m.pullsBar,
    })),
  issues: () =>
    import("./Issues").then((m) => ({ Skeleton: m.IssuesSkeleton, View: m.IssuesScreen })),
};

const known = new Map<Screen, ScreenView>();
const coming = new Map<Screen, Promise<ScreenView>>();

/** Fetches the code of a screen, once. */
function loadScreen(screen: Screen): Promise<ScreenView> {
  const had = coming.get(screen);
  if (had) return had;
  const asked = SCREEN_VIEWS[screen]().then(
    (view) => {
      known.set(screen, view);
      return view;
    },
    (e: unknown) => {
      coming.delete(screen);
      throw e;
    },
  );
  coming.set(screen, asked);
  return asked;
}

/** Fetches the code of what an address shows: its screen, and the part of it the address asks for. */
export const loadRoute = (route: Route): Promise<unknown> =>
  Promise.all([loadScreen(route.screen), ...partsOf(route).map((part) => part.load())]);

/** The parts of a screen; suspends while its code is on the way. */
export function useScreen(screen: Screen): ScreenView {
  return known.get(screen) ?? use(loadScreen(screen));
}

/** The loading skeleton of the screen an address asks for. */
export function ScreenSkeleton({ route }: { route: Route }) {
  const { Skeleton } = useScreen(route.screen);
  return <Skeleton route={route} />;
}

if (typeof window === "undefined")
  for (const screen of SCREENS) loadScreen(screen).catch(() => undefined);
