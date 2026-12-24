import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Ages, Days, Landscape, Outline, PullStats, Yours } from "@commitscape/data";
import { useShortcuts } from "../../keys";
import { AgePane } from "./Age";
import { About, LookAtFirst } from "./Aside";
import { CommitsDrawing, DaysDrawing, MergedDrawing, type Later, type Tab } from "./Drawing";
import { Head, type RepoInfo } from "./Head";
import { Numbers, type NumberTab } from "./Numbers";
import { OnlyAuthor, RiverPane, WhoList } from "./River";
import type { History } from "./series";
import { change, grouped, plural, short, type FindingFact, type Span } from "./words";

export type Merged = {
  stats: PullStats | null;
  merged: number | null;
  before: number | null;
  loading: boolean;
  /** Why there is no number. */
  why: string;
};

export type Look = {
  findings: readonly FindingFact[];
  loading: boolean;
  failed: boolean;
  lastRead?: string | undefined;
  onRetry?: () => void;
};

export type OverviewViewProps = {
  repo: RepoInfo;
  anchor: number;
  span: Span;
  you: number | null;
  landscape: Landscape;
  outline: Outline | null;
  history: History | null;
  yours: Yours | null;
  ages: Later<Ages>;
  days: Later<Days>;
  merged: Merged;
  look: Look;
  tab: Tab;
  onTab: (tab: Tab) => void;
  expanded: boolean;
  onExpand: (on: boolean) => void;
  onRange?: (from: number, to: number) => void;
  windowControl?: ReactNode;
};

/** J and K move to the next row of the list that has the focus, or of the first list on the page. */
export function useRows() {
  const root = useRef<HTMLDivElement>(null);
  const step = (by: number) => {
    const lists = [...(root.current?.querySelectorAll<HTMLElement>("[data-list]") ?? [])].filter(
      (l) => l.offsetParent !== null,
    );
    const active = document.activeElement as HTMLElement | null;
    const list = lists.find((l) => l.contains(active)) ?? lists[0];
    const rows = [...(list?.querySelectorAll<HTMLElement>("[data-stretch][href]") ?? [])];
    const at = active ? rows.indexOf(active) : -1;
    rows[at === -1 ? 0 : Math.max(0, Math.min(rows.length - 1, at + by))]?.focus();
  };
  useShortcuts({ j: () => step(1), k: () => step(-1) });
  return root;
}

function Held({ tab, children }: { tab: Tab; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(0);
  useEffect(() => {
    const el = inner.current;
    if (!el || tab !== "commits" || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setHeld(Math.round(el.getBoundingClientRect().height)));
    watch.observe(el);
    return () => watch.disconnect();
  }, [tab]);
  return (
    <div
      className="flex flex-1 flex-col"
      style={tab === "commits" || held === 0 ? undefined : { minHeight: held }}
    >
      <div ref={inner} className="flex flex-1 flex-col">
        {children}
      </div>
    </div>
  );
}

/** The four numbers, each set beside the Window before only when the repository was there to be counted in it. */
export function numbersOf(
  landscape: Landscape,
  merged: Merged,
  firstCommit: number | null,
): NumberTab[] {
  const { now } = landscape;
  const younger = firstCommit !== null && firstCommit >= landscape.from;
  const before = younger ? null : landscape.before;
  return [
    {
      id: "commits",
      label: "Commits",
      value: grouped(now.commits),
      change: change(now.commits, before?.commits),
    },
    {
      id: "people",
      label: "People",
      value: grouped(now.people),
      change: change(now.people, before?.people),
    },
    {
      id: "lines",
      label: "Lines added",
      value: now.lines_added === null ? null : short(now.lines_added),
      change:
        now.lines_added === null ? null : change(now.lines_added, before?.lines_added ?? null),
      none: "Not counted yet",
    },
    {
      id: "merged",
      label: "Pull requests merged",
      short: "Merged",
      value: merged.merged === null ? null : grouped(merged.merged),
      change: merged.merged === null || younger ? null : change(merged.merged, merged.before),
      none: merged.why,
      loading: merged.loading,
    },
  ];
}

const TALL_HILLS = 9;

/** A repository on one page: what it is, four numbers over its hills, who writes it and how old its code is. */
export function OverviewView({
  repo,
  anchor,
  span,
  you,
  landscape,
  outline,
  history,
  yours,
  ages,
  days,
  merged,
  look,
  tab,
  onTab,
  expanded,
  onExpand,
  onRange,
  windowControl,
}: OverviewViewProps) {
  const root = useRows();
  const numbers = numbersOf(landscape, merged, outline?.first_commit ?? null);
  const uncounted = landscape.now.lines_added === null ? 0 : landscape.now.uncounted_commits;
  const [person, setPerson] = useState<string | null>(null);
  const tall = landscape.hills.rows.length + (landscape.hills.more ? 1 : 0) >= TALL_HILLS;
  const alone = landscape.river.people === 1;
  const [live, setLive] = useState(false);
  useEffect(() => setLive(true), []);
  return (
    <div ref={root}>
      <Head repo={repo} outline={outline} anchor={anchor} />
      <div className="flex flex-col border-b border-line-default xl:flex-row">
        <div className="flex min-w-0 flex-1 flex-col">
          <Numbers numbers={numbers} tab={tab} onTab={onTab} />
          {uncounted > 0 && (
            <p className="border-b border-line-default px-6 py-2 type-small-13 text-tertiary max-sm:px-4">
              Lines added: {plural(uncounted, "big commit")} not counted.
            </p>
          )}
          <div
            role="tabpanel"
            aria-label={numbers.find((n) => n.id === tab)?.label}
            className="flex flex-1 flex-col"
          >
            <Held tab={tab}>
              {tab === "commits" ? (
                <CommitsDrawing
                  landscape={landscape}
                  yours={yours}
                  history={history}
                  anchor={anchor}
                  span={span}
                  onRange={onRange}
                  expanded={expanded}
                  onExpand={onExpand}
                  windowControl={windowControl}
                  still={live}
                />
              ) : tab === "merged" ? (
                <MergedDrawing
                  stats={merged.stats}
                  merged={merged.merged}
                  loading={merged.loading}
                  span={span}
                  still={live}
                />
              ) : (
                <DaysDrawing
                  landscape={landscape}
                  days={days}
                  lines={tab === "lines"}
                  still={live}
                />
              )}
            </Held>
          </div>
        </div>
        <div className="flex flex-col border-line-default max-xl:border-t max-sm:border-t sm:max-xl:flex-row sm:max-xl:divide-x sm:max-xl:divide-line-default xl:w-85 xl:divide-y xl:divide-line-default xl:border-l">
          <LookAtFirst {...look} />
          <About outline={outline} loading={false} you={you} />
          {tall && !alone && (
            <WhoList
              landscape={landscape}
              you={you}
              span={span}
              active={person}
              onActive={setPerson}
              column
            />
          )}
        </div>
      </div>
      <div className="flex flex-col border-b border-line-default xl:flex-row">
        {alone ? (
          <OnlyAuthor landscape={landscape} you={you} span={span} />
        ) : (
          <>
            <RiverPane
              landscape={landscape}
              you={you}
              span={span}
              active={person}
              onActive={setPerson}
            />
            <WhoList
              landscape={landscape}
              you={you}
              span={span}
              active={person}
              onActive={setPerson}
              hideWide={tall}
            />
          </>
        )}
      </div>
      <AgePane ages={ages} firstCommit={outline?.first_commit ?? null} />
    </div>
  );
}
