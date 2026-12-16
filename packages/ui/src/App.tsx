import { Suspense, useDeferredValue, useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  CircleDot,
  CalendarDays,
  CodeXml,
  Flame,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  HeartPulse,
  Hexagon,
  LayoutDashboard,
  Package,
  Tag,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  BuildStatus,
  Nav,
  Panel,
  RepoIdentity,
  SearchField,
  Space,
  TopBar,
  type BuildState,
} from "./shell/Shell";
import { WindowControl } from "./shell/Window";
import type { Meta } from "@commitscape/data";
import { TipLayer } from "./charts/Tip";
import { useFocusHeading } from "./components/focus";
import { Key } from "./components/Key";
import { AnimatePresence, DURATION, EASE, motion } from "./motion";
import { StandingContext } from "./components/Name";
import { CountingContext, StaleContext, useSource } from "./data";
import { WINDOW_WORDS } from "./format";
import { HelpContext, LoginsContext } from "./help";
import { SHORTCUT_WORDS, useShortcuts } from "./keys";
import { Dates } from "./Dates";
import { Palette } from "./Palette";
import { GitContext, type GitSource } from "./git/source";
import {
  focusOf,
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
import { ReportHrefContext, type UseReportHref } from "./deps/links";
import { LinkContext } from "./kit/link";
import { CommitSheet } from "./commits/CommitSheet";
import { FocusBar } from "./components/FocusBar";
import { SCREEN_VIEWS } from "./screens/registry";
import { RepoContext } from "./story/context";

const WINDOW_BUTTONS: Record<string, string> = {
  "30d": "30 days",
  "90d": "90 days",
  "1y": "12 months",
  all: "All time",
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
  build?: BuildState | null;
  actions?: ReactNode;
  hero?: ReactNode;
  about?: string | null;
  viewer?: string | null;
  history?: { bars: { value: number; inWindow: boolean }[]; from: string } | null;
  link: (route: Route) => string;
  counts?: Partial<Record<Screen, { n: number; noun: string }>>;
};

/** Every screen of a Report in its workspace: the sidebar with the repository, the Window and the screens, and the screen beside it; the page owns the route. */
export default function App({
  route,
  go,
  slots,
  logins = NO_LOGINS,
  standing,
  extras,
  notice,
  counting = false,
  git,
  reportHref,
}: {
  route: Route;
  go: Go;
  slots: WorkspaceSlots;
  logins?: ReadonlyMap<number, string>;
  standing?: (login: string) => string;
  extras?: Extras;
  notice?: ReactNode;
  counting?: boolean;
  git?: GitSource;
  reportHref?: UseReportHref;
}) {
  const source = useSource();
  return (
    <LoginsContext value={logins}>
      <StandingContext value={standing ?? null}>
        <CountingContext value={counting}>
          <TipLayer>
            <GitContext value={git ?? null}>
              <ReportHrefContext value={reportHref ?? null}>
                <Shell
                  meta={source.meta}
                  route={route}
                  go={go}
                  slots={slots}
                  extras={extras}
                  notice={notice}
                  git={git ?? null}
                />
              </ReportHrefContext>
            </GitContext>
          </TipLayer>
        </CountingContext>
      </StandingContext>
    </LoginsContext>
  );
}

function windowReason(screen: Screen): { short: string; long: string } {
  return screen === "universe"
    ? {
        short: "It has its own timeline",
        long: "Not used here: the Universe has its own timeline.",
      }
    : {
        short: "Reads the whole history",
        long: "Not used here: this screen is read at the last Build, over the whole history.",
      };
}

function Shell({
  meta,
  route,
  go,
  slots,
  extras,
  notice,
  git,
}: {
  meta: Meta;
  route: Route;
  go: Go;
  slots: WorkspaceSlots;
  extras?: Extras;
  notice?: ReactNode;
  git: GitSource | null;
}) {
  const ranges = useSource().ranges === true;
  const [help, setHelp] = useState(false);
  const [palette, setPalette] = useState(false);
  const { from, to } = route;
  const span = windowOf(route, meta);
  const params = useMemo(
    () => paramsOf({ screen: "overview", from, to, window: span }, meta),
    [from, to, span, meta],
  );
  const deferredParams = useDeferredValue(params);
  const ranged = route.from !== undefined || route.to !== undefined;
  const props = { meta, route, go, params: deferredParams };
  const setWindow = (w: string) => go({ window: w, from: undefined, to: undefined });
  const step = (by: number) => {
    const i = meta.windows.indexOf(span);
    const next = meta.windows[(i + by + meta.windows.length) % meta.windows.length];
    if (next) setWindow(next);
  };
  const screens = screensOf(git !== null);
  const choose = (s: Screen) => go(screenRoute(route, s));
  const shortcuts: Record<string, () => void> = {
    "?": () => setHelp((h) => !h),
    "/": () => {
      const box = document.querySelector<HTMLInputElement>("[data-commit-search] input");
      if (route.screen === "commits" && box) box.focus();
      else setPalette(true);
    },
    "mod+k": () => setPalette((p) => !p),
    w: () => !UNWINDOWED.has(route.screen) && step(1),
    W: () => !UNWINDOWED.has(route.screen) && step(-1),
  };
  if (help) shortcuts.Escape = () => setHelp(false);
  else if (route.file) shortcuts.Escape = () => go({ file: undefined }, true);
  screens.forEach((s, i) => {
    shortcuts[String(i + 1)] = () => choose(s);
  });
  useShortcuts(shortcuts);
  useFocusHeading(route.screen);
  const { Skeleton, View } = SCREEN_VIEWS[route.screen];
  const drawn = View && (git || !GIT_SCREENS.includes(route.screen));
  const windowed = !UNWINDOWED.has(route.screen);
  const spans = meta.windows.map((w) => ({ value: w, label: WINDOW_BUTTONS[w] ?? w }));
  const reason = windowReason(route.screen);
  const wide = route.screen === "universe" || route.screen === "code";
  const window = (
    <WindowControl
      spans={spans}
      value={ranged ? null : span}
      onChange={setWindow}
      disabled={!windowed}
      reason={reason.short}
      history={slots.history?.bars}
      from={slots.history?.from}
      range={ranges ? <Dates route={route} go={go} /> : undefined}
    />
  );

  const links = useMemo(() => ({ route, go, link: slots.link }), [route, go, slots.link]);
  const repo = useMemo(
    () => ({
      owner: slots.owner,
      name: slots.name,
      visibility: slots.visibility,
      about: slots.about,
      viewer: slots.viewer,
    }),
    [slots.owner, slots.name, slots.visibility, slots.about, slots.viewer],
  );
  return (
    <LinkContext value={links}>
      <HelpContext value={help}>
        <RepoContext value={repo}>
          <Workspace
            slots={slots}
            route={route}
            screens={screens}
            window={window}
            onSearch={() => setPalette(true)}
            help={help}
            wide={wide}
          >
            {route.screen === "overview" && slots.hero}
            <div
              className={
                wide
                  ? "px-4 pt-3 empty:hidden sm:px-sheet-pad"
                  : "px-4 empty:hidden sm:px-sheet-pad"
              }
            >
              {notice}
              <FocusBar route={route} go={go} />
              {help && (
                <Help
                  ranged={ranged}
                  span={span}
                  filtered={!!focusOf(route).folder}
                  screens={screens.length}
                  windowed={windowed}
                />
              )}
            </div>
            <StaleContext value={deferredParams !== params}>
              <ScreenMotion screen={route.screen}>
                <Suspense fallback={<Skeleton />}>
                  {drawn && (
                    <View
                      {...props}
                      extra={route.screen === "people" ? extras?.people : undefined}
                    />
                  )}
                </Suspense>
                {route.screen !== "people" && extras?.[route.screen] && (
                  <div className="mx-auto flex w-full max-w-sheet flex-col pb-8">
                    {extras[route.screen]}
                  </div>
                )}
              </ScreenMotion>
            </StaleContext>
          </Workspace>
        </RepoContext>
        <CommitSheet sha={route.sha} go={go} />
        <Palette
          isOpen={palette}
          onOpenChange={setPalette}
          window={span}
          go={go}
          route={route}
          screens={screens}
          scope={slots.label}
        />
      </HelpContext>
    </LinkContext>
  );
}

/** The column a workspace screen reads in: the sheet's width, or the whole main area for the Universe and Code. */
export function ScreenColumn({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return <div className={wide ? "w-full" : "w-full pb-8"}>{children}</div>;
}

const SCREEN_ICONS: Record<Screen, LucideIcon> = {
  overview: LayoutDashboard,
  activity: Activity,
  people: Users,
  universe: Hexagon,
  commits: GitCommitHorizontal,
  pulls: GitPullRequest,
  issues: CircleDot,
  branches: GitBranch,
  releases: Tag,
  digest: CalendarDays,
  code: CodeXml,
  risk: Flame,
  deps: Package,
  vitals: HeartPulse,
};

/** A Report's space: the panel with the repository, its screens in three groups and its Build, and the main area with the top bar (the screen's title, the Window, the actions). */
export function Workspace({
  slots,
  route,
  screens,
  window,
  onSearch,
  help = false,
  wide = false,
  children,
}: {
  slots: WorkspaceSlots;
  route: Pick<Route, "screen"> & Partial<Route>;
  screens: readonly Screen[];
  window?: ReactNode;
  onSearch?: () => void;
  help?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  const groups = GROUPS.map((g) => ({
    label: g.title,
    items: g.screens
      .filter((s) => screens.includes(s))
      .map((s) => {
        const count = slots.counts?.[s];
        return {
          id: s,
          icon: SCREEN_ICONS[s],
          label: TITLES[s],
          href: slots.link(screenRoute({ ...route } as Route, s)),
          on: route.screen === s,
          count: count && count.n > 0 ? count.n : undefined,
          end: help ? <Key keys={String(screens.indexOf(s) + 1)} /> : undefined,
        };
      }),
  })).filter((g) => g.items.length > 0);
  const panel = (close?: () => void) => (
    <Panel
      label={`${slots.label}: its Report`}
      search={
        onSearch ? (
          <SearchField
            onOpen={() => {
              close?.();
              onSearch();
            }}
            placeholder="Search this Report"
          />
        ) : undefined
      }
      identity={
        <RepoIdentity
          owner={slots.owner}
          ownerHref={slots.ownerHref}
          name={slots.name}
          visibility={slots.visibility}
          language={slots.language}
          stars={slots.stars}
          href={slots.link({ screen: "overview" })}
        />
      }
      nav={<Nav label="Screens of this Report" groups={groups} onPick={close} />}
      foot={slots.build ? <BuildStatus {...slots.build} /> : undefined}
    />
  );
  const top = (openMenu: () => void) => (
    <TopBar
      title={TITLES[route.screen]}
      window={window}
      onMenu={openMenu}
      actions={<>{slots.actions}</>}
    />
  );
  return (
    <Space panel={panel} top={top} wide={wide}>
      {children}
    </Space>
  );
}

function ScreenMotion({ screen, children }: { screen: Screen; children: ReactNode }) {
  return (
    <AnimatePresence initial={false}>
      <motion.div
        key={screen}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: DURATION.fast, ease: EASE.out }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

function Help({
  ranged,
  span,
  filtered,
  screens,
  windowed,
}: {
  ranged: boolean;
  span: string;
  filtered: boolean;
  screens: number;
  windowed: boolean;
}) {
  return (
    <section
      aria-label="Help"
      className="fade mt-5 flex flex-col gap-3 rounded-lg border border-brand-line bg-surface p-panel text-sm"
    >
      <p className="m-0 text-pretty">
        {windowed ? (
          <>
            Every number is over{" "}
            <strong>{ranged ? "the dates chosen" : (WINDOW_WORDS[span] ?? span)}</strong>
            {filtered ? ", and Commits, Risk and the Universe over the Focus" : ""}.
          </>
        ) : (
          <>
            Code, branches and pull requests are read from git at the last Build, over the whole
            history, not over a Window.
          </>
        )}{" "}
        What each one means is now shown beneath it, and every key is ringed on screen.
      </p>
      <dl className="m-0 grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {SHORTCUT_WORDS.map(([keys, words]) => (
          <div key={keys} className="grid grid-cols-[6.5rem_1fr] items-center gap-2">
            <dt className="flex items-center gap-1 text-secondary">
              {keys === "1–9" ? (
                <>
                  <Key keys="1" /> to <Key keys={String(screens)} />
                </>
              ) : (
                <Key keys={keys} />
              )}
            </dt>
            <dd className="m-0">{words}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
