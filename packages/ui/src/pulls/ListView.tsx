import { useRef, type ReactNode } from "react";
import { GitMerge, GitPullRequest, XCircle } from "@untitledui/icons";
import type { PullList, PullRow as Row } from "@commitscape/data";
import { Button, cx, NoMatch, PhonePullRow, PullRow, SkeletonRow } from "../ds";
import { grouped, within } from "../format";
import { useShortcuts } from "../keys";
import { checksOf, isFiltered, type BoardFilter } from "./board";
import { ColumnHeads, COLUMNS_END, reviewersOf } from "./BoardView";
import { FilterBar, PhoneFilters, SortMenu, type FilterOptions } from "./FilterBar";
import { choosesRow, type PullLinks } from "./links";
import { waited } from "./time";

export type ListState = "open" | "merged" | "closed" | "all";

const WORD: Record<ListState, string> = {
  open: "open",
  merged: "merged",
  closed: "closed without a merge",
  all: "opened",
};

export function listSorts(state: ListState): { value: string; label: string }[] {
  const first =
    state === "merged" ? "Latest merged" : state === "closed" ? "Latest closed" : "Newest opened";
  return [
    { value: "default", label: first },
    ...(state === "open" || state === "all" ? [] : [{ value: "created", label: "Newest opened" }]),
    { value: "updated", label: "Recently updated" },
    { value: "oldest", label: "Oldest opened" },
    { value: "size", label: "Largest" },
    { value: "comments", label: "Most comments" },
  ];
}

const when = (r: Row, state: ListState): number =>
  state === "merged"
    ? (r.mergedAt ?? r.updatedAt)
    : state === "closed"
      ? (r.closedAt ?? r.updatedAt)
      : r.updatedAt;

export function StateMark({ row }: { row: Pick<Row, "state" | "draft"> }) {
  const look =
    row.state === "merged"
      ? { Icon: GitMerge, word: "Merged" }
      : row.state === "closed"
        ? { Icon: XCircle, word: "Closed" }
        : { Icon: GitPullRequest, word: row.draft ? "Draft" : "Open" };
  return (
    <span className="inline-flex" title={look.word}>
      <look.Icon size={16} className="shrink-0 text-secondary" aria-hidden />
      <span className="sr-only">{look.word}</span>
    </span>
  );
}

export type ListViewProps = {
  state: ListState;
  list: PullList;
  span: string;
  stale: boolean;
  now: number;
  filter: BoardFilter;
  onFilter: (change: BoardFilter) => void;
  options: FilterOptions;
  sort: string;
  onSort: (sort: string) => void;
  onPage: (page: number) => void;
  selected: number | null;
  onSelect: (number: number) => void;
  onOpen: (number: number) => void;
  links: PullLinks;
  peek?: ReactNode;
  tabs?: ReactNode;
};

/** Pull requests of one state, a page at a time, with the same filters and rows as the open list. */
export function ListView({
  state,
  list,
  span,
  stale,
  now,
  filter,
  onFilter,
  options,
  sort,
  onSort,
  onPage,
  selected,
  onSelect,
  onOpen,
  links,
  peek,
  tabs,
}: ListViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const step = (by: number) => {
    const at = list.rows.findIndex((r) => r.number === selected);
    const next = list.rows[Math.min(list.rows.length - 1, Math.max(0, at + by))];
    if (!next) return;
    onSelect(next.number);
    box.current?.querySelector<HTMLElement>(`[data-pull="${next.number}"] [data-stretch]`)?.focus();
  };
  useShortcuts({ j: () => step(1), k: () => step(-1), f: () => search.current?.focus() });

  const total = list.total;
  const noun = total === 1 ? "pull request" : "pull requests";
  const title =
    state === "open"
      ? `${grouped(total)} open ${noun}`
      : total === 0
        ? `No pull request ${WORD[state]} ${span}`
        : `${grouped(total)} ${WORD[state]} ${span}`;
  const all = state === "all" ? null : list.counts[state];
  const sub =
    state === "open"
      ? "Every one that is open now, however long ago it was opened."
      : state === "all"
        ? "Every pull request opened then, whatever became of it."
        : all === total
          ? "Newest first unless another order is chosen."
          : `Filtered from ${grouped(all ?? 0)}.`;
  const per =
    list.page < list.pages || list.pages < 2
      ? list.rows.length
      : (total - list.rows.length) / (list.pages - 1);
  const from = (list.page - 1) * per + 1;
  const end = state === "open" ? "Opened" : COLUMNS_END[state];
  const age = (r: Row) =>
    waited(Math.max(0, now - (state === "open" ? r.createdAt : when(r, state))));
  const row = (r: Row) => (
    <div key={r.number} data-pull={r.number} onDoubleClick={() => onOpen(r.number)}>
      <PullRow
        number={r.number}
        title={r.title}
        checks={checksOf({}).state}
        mark={<StateMark row={r} />}
        labels={r.labels.map((l) => l.name)}
        author={{ name: r.author ?? "someone", login: r.author }}
        lines={r.additions + r.deletions}
        reviewers={reviewersOf(r)}
        waiting={age(r)}
        selected={r.number === selected}
        href={links.pull(r.number)}
        onOpen={(e) => {
          if (!choosesRow(e)) return;
          e.preventDefault();
          onSelect(r.number);
        }}
      />
    </div>
  );
  const clear = () =>
    onFilter({
      q: undefined,
      author: undefined,
      reviewer: undefined,
      label: undefined,
      size: undefined,
      review: undefined,
      stale: undefined,
      draft: undefined,
    });
  return (
    <div className="flex flex-col sm:min-h-[calc(100dvh-4.25rem)]">
      <div className="flex min-w-0 flex-1">
        <div ref={box} className={cx("flex min-w-0 flex-1 flex-col", stale && "opacity-60")}>
          <div className="flex flex-col gap-1 px-6 pt-6 pb-3 max-sm:px-4 max-sm:pt-4">
            <h2 className="type-title-28 text-balance text-primary">{title}</h2>
            <p className="type-body-14 text-secondary max-sm:type-body-16">{sub}</p>
          </div>
          {tabs}
          <FilterBar
            filter={filter}
            onFilter={onFilter}
            options={options}
            search={search}
            placeholder="Filter by title or number"
            end={
              <>
                <span aria-hidden className="w-1" />
                <SortMenu value={sort} options={listSorts(state)} onChange={onSort} />
              </>
            }
          />
          <PhoneFilters filter={filter} onFilter={onFilter} />
          {total === 0 ? (
            isFiltered(filter) ? (
              <NoMatch
                title={
                  filter.q
                    ? `No pull request here says “${filter.q}”`
                    : "No pull request here matches"
                }
                reason="Try fewer words, or another author, label, size or review."
                onClear={clear}
              />
            ) : state === "open" || span !== within("all") ? (
              <p className="px-6 py-10 type-body-14 text-secondary max-sm:px-4">
                {state === "open" ? "Nothing waits." : "Choose a longer Window to see more."}
              </p>
            ) : null
          ) : (
            <>
              <ColumnHeads end={end} />
              <div className="max-sm:hidden">{list.rows.map(row)}</div>
              <div className="divide-y divide-line-subtle border-t border-line-default sm:hidden">
                {list.rows.map((r) => (
                  <PhonePullRow
                    key={r.number}
                    number={r.number}
                    title={r.title}
                    author={r.author ?? "someone"}
                    lines={r.additions + r.deletions}
                    checks="none"
                    mark={<StateMark row={r} />}
                    waiting={age(r)}
                    href={links.pull(r.number)}
                  />
                ))}
              </div>
              <div className="flex min-h-13 flex-wrap items-center gap-3 px-6 py-2 max-sm:px-4">
                <span className="flex-1 type-small-13 text-tertiary">
                  {grouped(from)} to {grouped(from + list.rows.length - 1)} of {grouped(total)}
                </span>
                {list.pages > 1 && (
                  <>
                    <Button
                      disabled={list.page <= 1}
                      onClick={() => onPage(list.page - 1)}
                      className="max-sm:h-11"
                    >
                      The page before
                    </Button>
                    <Button
                      disabled={list.page >= list.pages}
                      onClick={() => onPage(list.page + 1)}
                      className="max-sm:h-11"
                    >
                      The next {grouped(Math.max(0, Math.min(per, total - list.page * per)) || per)}
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
        {peek && total > 0 && (
          <aside
            aria-label="The chosen pull request"
            className="w-100 shrink-0 border-l border-line-default max-xl:hidden"
          >
            <div className="sticky top-13 max-h-[calc(100dvh-3.75rem)] overflow-y-auto">{peek}</div>
          </aside>
        )}
      </div>
    </div>
  );
}

export function ListSkeletonRows() {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: 8 }, (_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  );
}
