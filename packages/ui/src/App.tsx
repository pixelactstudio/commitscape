import {
  Suspense,
  useDeferredValue,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  Activity,
  ActivityHeart,
  AlertCircle,
  CalendarCheck01,
  Folder,
  GitBranch01,
  GitCommit,
  GitPullRequest,
  Hexagon01,
  Map01,
  Package,
  ShieldTick,
  Tag01,
  Users01,
} from "@untitledui/icons";
import { useQuery } from "@tanstack/react-query";
import { OVERVIEW_TOP, type Dependencies, type Overview } from "@commitscape/data";
import type { Icon } from "./ds/Button";
import { ARRIVING_SKELETON_AFTER, Frame } from "./ds/frame/Frame";
import type { FrameNav, ReadModel, Visitor } from "./ds/frame/model";
import { PageBar } from "./ds/frame/PageBar";
import { PageBarContext } from "./pageBar";
import { useSiteParts } from "./ds/frame/site";
import { WindowControl } from "./ds/frame/WindowControl";
import { WindowButton } from "./ds/WindowButton";
import { Reading, Refreshing, useReading, useWaitSign } from "./ds/waiting";
import type { Meta } from "@commitscape/data";
import { useFocusHeading } from "./focus";
import { dataQuery, StaleContext, useLazySection, useSource } from "./data";
import { needing } from "./screens/deps/model";
import { day } from "./format";
import { ReportOffsetContext } from "./ds/now";
import { useShortcuts } from "./keys";
import { useReportSearch } from "./search/report";
import { useSearchSource } from "./search/source";
import { GitContext, type GitSource } from "./git/source";
import {
  GIT_SCREENS,
  GROUPS,
  paramsOf,
  screenRoute,
  screensOf,
  TITLES,
  UNWINDOWED,
  windowOf,
  type Go,
  type Route,
  type Screen,
} from "./route";
import { LoginsContext, ViewerContext } from "./reader";
import { ReportHrefContext, type UseReportHref } from "./reportHref";
import { codePath, isFolderPath } from "./code/address";
import { LinkContext } from "./entityLink";
import { FocusBar } from "./screens/FocusBar";
import type { ScreenBar } from "./screens/props";
import { SCREEN_VIEWS } from "./screens/registry";
import { routeTo } from "./to";
import { RepoContext } from "./repo";

const WINDOW_BUTTONS: Record<string, string> = {
  "30d": "30 days",
  "90d": "90 days",
  "1y": "12 months",
  all: "All of it",
};

const WINDOW_DAYS: Record<string, number> = { "30d": 30, "90d": 90, "1y": 365 };

const DAY = 86_400;

const noChange = () => () => {};

export type BuildState = {
  state: "built" | "failed" | "running" | "queued" | "none";
  title: string;
  detail?: string;
  progress?: number | null;
  at?: number | null;
  onRebuild?: () => void;
  rebuilding?: boolean;
};

const NO_LOGINS: ReadonlyMap<number, string> = new Map();

export type Extras = Partial<Record<Screen, ReactNode>>;

export type WorkspaceSlots = {
  label: string;
  owner: string;
  ownerHref?: string;
  name: string;
  visibility?: string | null;
  language?: string | null;
  stars?: number | null;
  license?: string | null;
  archived?: boolean;
  build?: BuildState | null;
  head?: string | null;
  actions?: ReactNode;
  share?: ReactNode;
  hero?: ReactNode;
  about?: string | null;
  viewer?: string | null;
  visitor?: Partial<Visitor>;
  link: (route: Route) => string;
  counts?: Partial<Record<Screen, { n: number; noun: string }>>;
};

/** Every screen of a Report in its workspace: the sidebar with the repository, the Window and the screens, and the screen beside it; the page owns the route. */
export default function App({
  route,
  go,
  slots,
  logins = NO_LOGINS,
  extras,
  notice,
  git,
  reportHref,
  arriving = null,
}: {
  route: Route;
  go: Go;
  slots: WorkspaceSlots;
  logins?: ReadonlyMap<number, string>;
  extras?: Extras;
  notice?: ReactNode;
  git?: GitSource;
  reportHref?: UseReportHref;
  /** The screen the reader has asked for while the page still holds the one before it. */
  arriving?: Screen | null;
}) {
  const source = useSource();
  return (
    <LoginsContext value={logins}>
      <ViewerContext value={slots.viewer ?? null}>
        <GitContext value={git ?? null}>
          <ReportHrefContext value={reportHref ?? null}>
            <ReportOffsetContext value={source.meta.offset ?? 0}>
              <Shell
                meta={source.meta}
                route={route}
                go={go}
                slots={slots}
                extras={extras}
                notice={notice}
                git={git ?? null}
                logins={logins}
                arriving={arriving}
              />
            </ReportOffsetContext>
          </ReportHrefContext>
        </GitContext>
      </ViewerContext>
    </LoginsContext>
  );
}

function Shell({
  meta,
  route,
  go,
  slots,
  extras,
  notice,
  git,
  logins,
  arriving,
}: {
  meta: Meta;
  route: Route;
  go: Go;
  slots: WorkspaceSlots;
  extras?: Extras;
  notice?: ReactNode;
  git: GitSource | null;
  logins: ReadonlyMap<number, string>;
  arriving: Screen | null;
}) {
  const source = useSource();
  const ranges = source.ranges === true;
  const { from, to } = route;
  const span = windowOf(route, meta);
  const params = useMemo(
    () => paramsOf({ screen: "overview", from, to, window: span }, meta),
    [from, to, span, meta],
  );
  const deferredParams = useDeferredValue(params);
  const last = useRef(route);
  if (JSON.stringify(last.current) !== JSON.stringify(route)) last.current = route;
  const asked = last.current;
  const shown = useDeferredValue(asked);
  const ranged = route.from !== undefined || route.to !== undefined;
  const props = {
    meta,
    route: shown,
    go,
    params: deferredParams,
    viewer: slots.viewer ?? null,
    licence: slots.license ?? null,
    ...(slots.about === undefined ? {} : { about: slots.about }),
  };
  const setWindow = (w: string) => go({ window: w, from: undefined, to: undefined });
  const step = (by: number) => {
    const i = meta.windows.indexOf(span);
    const next = meta.windows[(i + by + meta.windows.length) % meta.windows.length];
    if (next) setWindow(next);
  };
  const screens = screensOf(git !== null);
  const choose = (s: Screen) => go(screenRoute(route, s));
  const shortcuts: Record<string, () => void> = {
    w: () => !UNWINDOWED.has(route.screen) && step(1),
    W: () => !UNWINDOWED.has(route.screen) && step(-1),
  };
  if (route.file) shortcuts.Escape = () => go({ file: undefined }, true);
  else if (route.held) shortcuts.Escape = () => go({ held: undefined }, true);
  const numbered = GROUPS.flatMap((g) => g.screens)
    .filter((s) => screens.includes(s))
    .slice(0, 9);
  numbered.forEach((s, i) => {
    shortcuts[String(i + 1)] = () => choose(s);
  });
  useShortcuts(shortcuts);
  const commit = route.screen === "commits" ? route.sha : undefined;
  const file =
    git && route.screen === "code" && !isFolderPath(codePath(route)) ? codePath(route) : null;
  useFocusHeading(commit ?? (file ? `code:${file}` : route.screen));
  const { Skeleton, View, ownBar, named } = SCREEN_VIEWS[shown.screen];
  const target = arriving ?? route.screen;
  const leaving = target !== shown.screen;
  const comingSkeleton = useWaitSign(leaving, ARRIVING_SKELETON_AFTER, 0);
  useReading(leaving || deferredParams !== params || shown !== asked);
  const Coming = SCREEN_VIEWS[target].Skeleton;
  const drawn = View && (git || !GIT_SCREENS.includes(shown.screen));
  const windowed = !UNWINDOWED.has(route.screen) && !file;
  const overview = useQuery(
    dataQuery<Overview>(source, "/api/overview", { window: "all", top: OVERVIEW_TOP }),
  );
  const history = historyOf(overview.data?.data ?? undefined);
  const dependencies = useLazySection<Dependencies>("/api/deps", {}).data;
  const hydrated = useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );
  const needed = hydrated && dependencies ? needing(dependencies.packages) : 0;
  const wide = shown.screen === "universe" || shown.screen === "code";
  const young = history !== null && Math.floor(meta.anchor / DAY) - history.firstDay < 14;
  const windowControl = !windowed ? undefined : young && route.screen === "overview" ? (
    <WindowButton label="All of it" since={`since ${day(history.firstDay)}`} fixed />
  ) : (
    <WindowControl
      {...windowOfPage({ history, anchor: meta.anchor, windows: meta.windows, span, route })}
      value={ranged ? null : span}
      onSpan={setWindow}
      onRange={ranges ? (from, to) => go({ from, to, window: undefined }) : undefined}
    />
  );

  const links = useMemo(() => ({ route, go, link: slots.link }), [route, go, slots.link]);
  useSearchSource(
    useReportSearch({
      data: source,
      git,
      route,
      go,
      window: span,
      owner: slots.owner,
      name: slots.name,
      screens,
      icons: SCREEN_ICONS,
      logins,
      viewer: slots.viewer,
    }),
  );
  const repo = useMemo(
    () => ({
      owner: slots.owner,
      name: slots.name,
      visibility: slots.visibility,
      about: slots.about,
      language: slots.language,
      stars: slots.stars,
      license: slots.license,
      archived: slots.archived,
    }),
    [
      slots.owner,
      slots.name,
      slots.visibility,
      slots.about,
      slots.language,
      slots.stars,
      slots.license,
      slots.archived,
    ],
  );
  const own = drawn
    ? ownBar?.({
        ...props,
        window: windowControl,
        actions: slots.actions,
        share: slots.share,
        link: slots.link,
      })
    : null;
  return (
    <LinkContext value={links}>
      <RepoContext value={repo}>
        <Workspace
          slots={
            needed
              ? {
                  ...slots,
                  counts: { ...slots.counts, deps: { n: needed, noun: "packages that need you" } },
                }
              : slots
          }
          route={shown}
          current={target}
          screens={screens}
          named={
            drawn
              ? named?.({
                  ...props,
                  share: slots.share,
                  hrefOf: (to) => slots.link(routeTo(shown, to)),
                })
              : undefined
          }
          windowControl={
            route.screen === "overview" && windowControl && !young ? (
              <span className="contents max-sm:hidden">{windowControl}</span>
            ) : (
              windowControl
            )
          }
          weeks={history ? weeksOf(history, meta.anchor) : undefined}
          {...own}
        >
          {shown.screen === "overview" && slots.hero}
          {notice}
          <div className={wide ? "px-4 pt-3 empty:hidden sm:px-9" : "px-4 empty:hidden sm:px-9"}>
            {shown.screen !== "universe" && <FocusBar route={shown} go={go} />}
          </div>
          <StaleContext value={deferredParams !== params || shown !== asked}>
            <Refreshing
              busy={(deferredParams !== params || shown !== asked) && !leaving}
              className={shown.screen === "universe" ? "flex flex-1 flex-col" : undefined}
            >
              {leaving && comingSkeleton ? (
                <Reading>
                  <Coming route={{ ...shown, screen: target }} />
                </Reading>
              ) : (
                <>
                  <Suspense
                    fallback={
                      <Reading>
                        <Skeleton route={shown} />
                      </Reading>
                    }
                  >
                    {drawn && <View {...props} windowControl={windowControl} />}
                  </Suspense>
                  {extras?.[shown.screen] && (
                    <div className="flex w-full flex-col pb-8">{extras[shown.screen]}</div>
                  )}
                </>
              )}
            </Refreshing>
          </StaleContext>
        </Workspace>
      </RepoContext>
    </LinkContext>
  );
}

/** The column a workspace screen reads in: the sheet's width, or the whole main area for the Universe and Code. */
export function ScreenColumn({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return <div className={wide ? "w-full" : "w-full pb-8"}>{children}</div>;
}

type History = { firstDay: number; days: readonly number[] };

function historyOf(overview: Overview | undefined): History | null {
  if (!overview || overview.days.length === 0) return null;
  return { firstDay: overview.first_day, days: overview.days };
}

const between = ({ firstDay, days }: History, from: number, to: number) =>
  days
    .slice(Math.max(0, from - firstDay), Math.max(0, to - firstDay + 1))
    .reduce((a, b) => a + b, 0);

function weeksOf(history: History, anchor: number): number[] {
  const last = Math.floor(anchor / DAY);
  return Array.from({ length: 52 }, (_, i) => {
    const end = last - (51 - i) * 7;
    return between(history, end - 6, end);
  });
}

function windowOfPage({
  history,
  anchor,
  windows,
  span,
  route,
}: {
  history: History | null;
  anchor: number;
  windows: readonly string[];
  span: string;
  route: Route;
}) {
  const last = Math.floor(anchor / DAY);
  const first = history?.firstDay ?? null;
  const startOf = (w: string) => {
    const length = WINDOW_DAYS[w];
    if (length === undefined) return first;
    return first === null ? last - length + 1 : Math.max(first, last - length + 1);
  };
  const ranged = route.from !== undefined || route.to !== undefined;
  const from = ranged ? (route.from ?? first) : startOf(span);
  const to = ranged ? (route.to ?? last) : last;
  return {
    label: ranged ? "Your dates" : (WINDOW_BUTTONS[span] ?? span),
    since: from === null ? undefined : ranged ? `${day(from)} to ${day(to)}` : `since ${day(from)}`,
    range: from === null ? null : { from, to },
    history,
    spans: windows.map((w) => ({
      value: w,
      label: WINDOW_BUTTONS[w] ?? w,
      commits: history ? between(history, startOf(w) ?? history.firstDay, last) : null,
    })),
  };
}

const SCREEN_ICONS: Record<Screen, Icon> = {
  overview: Map01,
  universe: Hexagon01,
  people: Users01,
  activity: Activity,
  pulls: GitPullRequest,
  commits: GitCommit,
  branches: GitBranch01,
  releases: Tag01,
  issues: AlertCircle,
  digest: CalendarCheck01,
  code: Folder,
  risk: ShieldTick,
  deps: Package,
  vitals: ActivityHeart,
};

function readOf(
  build: BuildState | null | undefined,
  head: string | null | undefined,
): ReadModel | null {
  if (!build) return null;
  const again = build.onRebuild
    ? { label: "Read again", onClick: build.onRebuild, busy: build.rebuilding }
    : undefined;
  if (build.state === "running" || build.state === "queued")
    return {
      words: build.detail ? `${build.title}: ${build.detail}` : build.title,
      progress: build.progress ?? 0,
    };
  return {
    words: build.title,
    sha: head,
    failed: build.state === "failed",
    ...(build.at == null ? {} : { at: build.at }),
    again,
  };
}

/** A Report's page in the frame: the repository in the sidebar with its pages and what was read, and the sheet with the page's name, the Window and the actions. */
export function Workspace({
  slots,
  route,
  current,
  screens,
  windowControl,
  weeks,
  onSearch,
  named,
  bar,
  page,
  children,
}: {
  slots: WorkspaceSlots;
  route: Pick<Route, "screen"> & Partial<Route>;
  /** The screen shown as current in the sidebar, when it is not the one on show yet. */
  current?: Screen;
  screens: readonly Screen[];
  windowControl?: ReactNode;
  weeks?: readonly number[] | null;
  onSearch?: () => void;
  /** What the screen itself puts in the page bar. */
  named?: ScreenBar;
  /** A page bar of the screen's own, in place of the screen's name and actions. */
  bar?: ReactNode;
  /** What the phone's bar names the page. */
  page?: string;
  children: ReactNode;
}) {
  const site = useSiteParts();
  const [tabsSlot, setTabsSlot] = useState<HTMLElement | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const slotsOfBar = useMemo(
    () => ({ tabs: tabsSlot, actions: actionsSlot }),
    [tabsSlot, actionsSlot],
  );
  const groups = GROUPS.map((g) => ({
    label: g.title === "Story" ? undefined : g.title,
    items: g.screens
      .filter((s) => screens.includes(s))
      .map((s) => ({
        id: s,
        label: TITLES[s],
        icon: SCREEN_ICONS[s],
        href: slots.link(screenRoute({ ...route } as Route, s)),
        current: (current ?? route.screen) === s,
        count: slots.counts?.[s]?.n || null,
      })),
  })).filter((g) => g.items.length > 0);
  const full = `${slots.owner}/${slots.name}`;
  const nav: FrameNav = {
    home: site.home,
    onSearch: onSearch ?? site.onSearch,
    top: site.top,
    groups,
    switcher: {
      kind: "repository",
      owner: slots.owner,
      name: slots.name,
      weeks: weeks === undefined ? [] : weeks,
      choices: site.choices.map((c) => ({ ...c, current: c.id === full.toLowerCase() })),
      organisations: site.organisations,
      add: site.add,
      all: site.all,
      onUnpin: site.onUnpin,
    },
    account: site.account,
    visitor: site.visitor && { ...site.visitor, repository: slots.name, ...slots.visitor },
    read: readOf(slots.build, slots.head),
    extra: site.extra,
    place: full,
    page: page ?? named?.title ?? TITLES[route.screen],
    homeEntry: site.homeEntry,
    others: site.others,
  };
  return (
    <Frame nav={nav}>
      {bar ?? (
        <PageBar
          title={named?.title ?? TITLES[route.screen]}
          crumb={named?.crumb}
          phoneActions={named?.phoneActions}
          tabs={
            SCREEN_VIEWS[route.screen].tabs ? (
              <div ref={setTabsSlot} className="contents" />
            ) : undefined
          }
          actions={
            <>
              {named?.actions}
              <span ref={setActionsSlot} className="contents" />
              {windowControl}
              {named?.instead ?? slots.actions}
            </>
          }
        />
      )}
      <div className="flex w-full flex-1 flex-col">
        <PageBarContext value={slotsOfBar}>{children}</PageBarContext>
      </div>
    </Frame>
  );
}
