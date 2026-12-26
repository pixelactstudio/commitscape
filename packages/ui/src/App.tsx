import {
  memo,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { depsNeeds, historyDays, recentDays, WHOLE, type RecentDays } from "./briefs";
import { WindowControl } from "./ds/frame/WindowControl";
import { WindowButton } from "./ds/WindowButton";
import { Reading, Refreshing, useReading } from "./ds/waiting";
import type { Meta } from "@commitscape/data";
import { useFocusHeading } from "./focus";
import { briefQuery, StaleContext, useLazyBrief, useSource } from "./data";
import { day, dayAt } from "./format";
import { useAwake } from "./ds/awake";
import { ReportOffsetContext, useReportClock } from "./ds/now";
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
import type { ScreenProps } from "./screens/props";
import { loadRoute, useScreen, type ScreenView } from "./screens/registry";
import { routeTo } from "./to";
import { RepoContext } from "./repo";
import { SCREEN_ICONS, Workspace, type WorkspaceSlots } from "./workspace";

const WINDOW_BUTTONS: Record<string, string> = {
  "30d": "30 days",
  "90d": "90 days",
  "1y": "12 months",
  all: "All of it",
};

const WINDOW_DAYS: Record<string, number> = { "30d": 30, "90d": 90, "1y": 365 };

const SETTLE_MS = 200;

const noChange = () => () => {};

const NO_LOGINS: ReadonlyMap<number, string> = new Map();

export type Extras = Partial<Record<Screen, ReactNode>>;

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
  const setWindow = useCallback(
    (w: string) => go({ window: w, from: undefined, to: undefined }),
    [go],
  );
  const step = (by: number) => {
    const i = meta.windows.indexOf(span);
    const next = meta.windows[(i + by + meta.windows.length) % meta.windows.length];
    if (next) setWindow(next);
  };
  const screens = screensOf(git !== null);
  const awake = useAwake();
  useEffect(() => {
    if (!awake) return;
    const waiting = setTimeout(() => {
      for (const screen of screensOf(git !== null)) loadRoute({ screen }).catch(() => undefined);
    }, SETTLE_MS);
    return () => clearTimeout(waiting);
  }, [awake, git]);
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
  const { Skeleton, View, ownBar, named } = useScreen(shown.screen);
  const target = arriving ?? route.screen;
  const leaving = target !== shown.screen;
  const reading = leaving || deferredParams !== params || shown !== asked;
  useReading(reading);
  const { offset } = useReportClock();
  const today = dayAt(meta.anchor, offset);
  const drawn = View && (git || !GIT_SCREENS.includes(shown.screen));
  const windowed = !UNWINDOWED.has(route.screen) && !file;
  const client = useQueryClient();
  const recent = useQuery(briefQuery(source, recentDays, WHOLE)).data?.data;
  const history = recent && recent.days.length > 0 ? recent : null;
  const every = useMemo(() => briefQuery(source, historyDays, WHOLE), [source]);
  const everyDay = useQuery({ ...every, enabled: false }).data?.data;
  const dependencies = useLazyBrief(depsNeeds, {}).data;
  const hydrated = useSyncExternalStore(
    noChange,
    () => true,
    () => false,
  );
  const needed = hydrated && dependencies ? dependencies.needed : 0;
  const wide = shown.screen === "universe" || shown.screen === "code";
  const young = history !== null && today - history.first_day < 14;
  const begun = young && route.screen === "overview" ? history.first_day : null;
  const windowControl = useMemo(
    () =>
      !windowed ? undefined : begun !== null ? (
        <WindowButton label="All of it" since={`since ${day(begun)}`} fixed />
      ) : (
        <WindowControl
          {...windowOfPage({ history, last: today, windows: meta.windows, span, from, to })}
          history={everyDay ? { firstDay: everyDay.first_day, days: everyDay.days } : null}
          onWake={() => client.prefetchQuery(every)}
          value={ranged ? null : span}
          onSpan={setWindow}
          onRange={ranges ? (from, to) => go({ from, to, window: undefined }) : undefined}
        />
      ),
    [
      windowed,
      begun,
      history,
      today,
      meta.windows,
      span,
      from,
      to,
      everyDay,
      client,
      every,
      ranged,
      setWindow,
      ranges,
      go,
    ],
  );
  const heldControl = useDeferredValue(windowControl);

  const links = useMemo(() => ({ route: shown, go, link: slots.link }), [shown, go, slots.link]);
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
          weeks={history ? weeksOf(history, today) : undefined}
          {...own}
        >
          {shown.screen === "overview" && slots.hero}
          {notice}
          <div
            data-report
            className={wide ? "px-4 pt-3 empty:hidden sm:px-9" : "px-4 empty:hidden sm:px-9"}
          >
            {shown.screen !== "universe" && <FocusBar route={shown} go={go} />}
          </div>
          <StaleContext value={deferredParams !== params || shown !== asked}>
            <Refreshing
              busy={reading}
              className={shown.screen === "universe" ? "flex flex-1 flex-col" : undefined}
            >
              <Shown
                {...props}
                View={drawn ? View : null}
                Skeleton={Skeleton}
                windowControl={route.screen === shown.screen ? windowControl : heldControl}
              />
              {extras?.[shown.screen] && (
                <div className="flex w-full flex-col pb-8">{extras[shown.screen]}</div>
              )}
            </Refreshing>
          </StaleContext>
        </Workspace>
      </RepoContext>
    </LinkContext>
  );
}

const Shown = memo(function Shown({
  View,
  Skeleton,
  ...props
}: ScreenProps & Pick<ScreenView, "View" | "Skeleton">) {
  return (
    <Suspense
      fallback={
        <Reading>
          <Skeleton route={props.route} />
        </Reading>
      }
    >
      {View && <View {...props} />}
    </Suspense>
  );
});

const between = ({ from: start, days }: RecentDays, from: number, to: number) =>
  days.slice(Math.max(0, from - start), Math.max(0, to - start + 1)).reduce((a, b) => a + b, 0);

function weeksOf(history: RecentDays, last: number): number[] {
  return Array.from({ length: 52 }, (_, i) => {
    const end = last - (51 - i) * 7;
    return between(history, end - 6, end);
  });
}

function windowOfPage({
  history,
  last,
  windows,
  span,
  from: asked,
  to: until,
}: {
  history: RecentDays | null;
  last: number;
  windows: readonly string[];
  span: string;
  from: number | undefined;
  to: number | undefined;
}) {
  const first = history?.first_day ?? null;
  const startOf = (w: string) => {
    const length = WINDOW_DAYS[w];
    if (length === undefined) return first;
    return first === null ? last - length + 1 : Math.max(first, last - length + 1);
  };
  const countOf = (w: string) => {
    if (!history) return null;
    const start = startOf(w) ?? history.first_day;
    return start < history.from ? history.commits : between(history, start, last);
  };
  const ranged = asked !== undefined || until !== undefined;
  const from = ranged ? (asked ?? first) : startOf(span);
  const to = ranged ? (until ?? last) : last;
  return {
    label: ranged ? "Your dates" : (WINDOW_BUTTONS[span] ?? span),
    since: from === null ? undefined : ranged ? `${day(from)} to ${day(to)}` : `since ${day(from)}`,
    range: from === null ? null : { from, to },
    spans: windows.map((w) => ({
      value: w,
      label: WINDOW_BUTTONS[w] ?? w,
      commits: countOf(w),
    })),
  };
}
