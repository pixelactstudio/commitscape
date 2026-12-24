import { useMemo, useState, type ReactNode } from "react";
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
import type { Icon } from "./ds/Button";
import { Frame } from "./ds/frame/Frame";
import type { FrameNav, ReadModel, Visitor } from "./ds/frame/model";
import { PageBar } from "./ds/frame/PageBar";
import { useSiteParts } from "./ds/frame/site";
import { PageBarContext } from "./pageBar";
import { GROUPS, screenRoute, TABBED, TITLES, type Route, type Screen } from "./route";
import type { ScreenBar } from "./screens/props";

export type BuildState = {
  state: "built" | "failed" | "running" | "queued" | "none";
  title: string;
  detail?: string;
  progress?: number | null;
  at?: number | null;
  onRebuild?: () => void;
  rebuilding?: boolean;
};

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

/** The column a workspace screen reads in: the sheet's width, or the whole main area for the Universe and Code. */
export function ScreenColumn({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return <div className={wide ? "w-full" : "w-full pb-8"}>{children}</div>;
}

export const SCREEN_ICONS: Record<Screen, Icon> = {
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
            TABBED.has(route.screen) ? (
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
