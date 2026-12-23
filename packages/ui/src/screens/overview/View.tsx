import { useRef, useState, type ReactNode } from "react";
import type { Ages, Days, Landscape, Outline, PullStats, Yours } from "@commitscape/data";
import { useShortcuts } from "../../keys";
import { AgePane } from "./Age";
import { About, LookAtFirst } from "./Aside";
import { CommitsDrawing, DaysDrawing, MergedDrawing, type Later, type Tab } from "./Drawing";
import { Head, type RepoInfo } from "./Head";
import { Numbers, type NumberTab } from "./Numbers";
import { RiverPane, WhoList } from "./River";
import type { History } from "./series";
import { change, grouped, short, type FindingFact, type Span } from "./words";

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

function numbersOf(landscape: Landscape, merged: Merged): NumberTab[] {
  const { now, before } = landscape;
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
      change: merged.merged === null ? null : change(merged.merged, merged.before),
      none: merged.why,
      loading: merged.loading,
    },
  ];
}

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
  const numbers = numbersOf(landscape, merged);
  const [person, setPerson] = useState<string | null>(null);
  return (
    <div ref={root}>
      <Head repo={repo} outline={outline} anchor={anchor} />
      <div className="flex flex-col border-b border-line-default xl:flex-row">
        <div className="flex min-w-0 flex-1 flex-col">
          <Numbers numbers={numbers} tab={tab} onTab={onTab} />
          <div role="tabpanel" aria-label={numbers.find((n) => n.id === tab)?.label}>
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
              />
            ) : tab === "merged" ? (
              <MergedDrawing
                stats={merged.stats}
                merged={merged.merged}
                loading={merged.loading}
                span={span}
              />
            ) : (
              <DaysDrawing landscape={landscape} days={days} lines={tab === "lines"} />
            )}
          </div>
        </div>
        <div className="flex flex-col border-line-default max-xl:border-t max-sm:border-t sm:max-xl:flex-row sm:max-xl:divide-x sm:max-xl:divide-line-default xl:w-85 xl:divide-y xl:divide-line-default xl:border-l">
          <LookAtFirst {...look} />
          <About outline={outline} loading={false} you={you} />
        </div>
      </div>
      <div className="flex flex-col border-b border-line-default xl:flex-row">
        <RiverPane
          landscape={landscape}
          you={you}
          span={span}
          anchor={anchor}
          active={person}
          onActive={setPerson}
        />
        <WhoList
          landscape={landscape}
          you={you}
          span={span}
          anchor={anchor}
          active={person}
          onActive={setPerson}
        />
      </div>
      <AgePane ages={ages} expanded={expanded} onExpand={onExpand} />
    </div>
  );
}
