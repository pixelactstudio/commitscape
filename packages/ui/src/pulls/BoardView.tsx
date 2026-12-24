import { useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "@untitledui/icons";
import type { BoardGroup, BoardPull, PullBoard } from "@commitscape/data";
import { Waits, type Waiting } from "../drawings";
import { cx, GroupHeader, NoMatch, Notice, PhonePullRow, PullRow, ringInside, Key } from "../ds";
import { grouped } from "../format";
import { useShortcuts } from "../keys";
import {
  checksOf,
  FIRST_SHOWN,
  GROUP_WORDS,
  groupsOf,
  idleNote,
  isFiltered,
  leadOf,
  matches,
  moreOf,
  type BoardFilter,
} from "./board";
import { FilterBar, PhoneFilters, SortMenu, type FilterOptions } from "./FilterBar";
import { choosesRow, type PullLinks } from "./links";
import { waited } from "./time";

export const BOARD_SORTS = [
  { value: "acts", label: "By who acts next" },
  { value: "created", label: "Newest opened" },
  { value: "oldest", label: "Oldest opened" },
  { value: "updated", label: "Recently updated" },
  { value: "size", label: "Largest" },
  { value: "comments", label: "Most comments" },
];

const PHONE_SHOWN: Record<BoardGroup, number> = {
  you: 5,
  first_review: 2,
  reviewers: 2,
  author: 1,
  merge: 1,
  idle: 0,
};

const who = (login: string) => ({ name: login, login });

/** Everyone a review of a pull request is with: those asked for one, then those who gave one. */
export const reviewersOf = (row: { reviewers: string[]; asked?: { login: string }[] }) =>
  [...new Set([...(row.asked ?? []).map((a) => a.login), ...row.reviewers])].map(who);

const sorted = (rows: BoardPull[], sort: string): BoardPull[] => {
  const by: Record<string, (a: BoardPull, b: BoardPull) => number> = {
    created: (a, b) => b.createdAt - a.createdAt,
    oldest: (a, b) => a.createdAt - b.createdAt,
    updated: (a, b) => b.updatedAt - a.updatedAt,
    size: (a, b) => b.additions + b.deletions - (a.additions + a.deletions),
    comments: (a, b) => (b.comments ?? -1) - (a.comments ?? -1),
  };
  const order = by[sort];
  return order ? [...rows].sort(order) : rows;
};

/** The pull request the side panel shows when the address names none: the first row on the page. */
export function firstShown(board: PullBoard, filter: BoardFilter, sort: string): number | null {
  const rows = board.rows.filter((r) => matches(r, filter, board.at));
  if (sort !== "acts") return sorted(rows, sort)[0]?.number ?? null;
  return groupsOf(rows).find((g) => FIRST_SHOWN[g.group] > 0)?.rows[0]?.number ?? null;
}

export function waitingOf(board: PullBoard, now: number): Waiting[] {
  return board.rows.map((r) => ({
    id: String(r.number),
    hours: Math.max(0, now - r.since) / 3600,
    words: waited(Math.max(0, now - r.since)),
    mine: r.group === "you",
    name: r.title,
    ...(r.author ? { who: r.author } : {}),
  }));
}

export const COLUMNS_END = {
  waited: "Waited",
  merged: "Merged",
  closed: "Closed",
  all: "Updated",
} as const;

export function ColumnHeads({ end }: { end: string }) {
  return (
    <div className="@container max-sm:hidden">
      <div className="flex h-7.5 items-center gap-3 border-b border-line-subtle pr-6 pl-5 type-small-13 text-tertiary">
        <span aria-hidden className="w-4 shrink-0" />
        <span className="w-14 shrink-0">Number</span>
        <span className="min-w-0 flex-1">Title</span>
        <span className="w-5 shrink-0 @max-xl:hidden">By</span>
        <span className="w-11 shrink-0 @max-lg:hidden">Size</span>
        <span className="w-11 shrink-0 text-right @max-2xl:hidden">Lines</span>
        <span className="w-13 shrink-0 @max-2xl:hidden">Review</span>
        <span
          className="w-11.5 shrink-0 text-right"
          title={end === COLUMNS_END.waited ? "Since it was last somebody’s turn" : undefined}
        >
          {end}
        </span>
      </div>
    </div>
  );
}

function ShowMore({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "flex h-10.5 w-full cursor-pointer items-center gap-1 border-b border-line-subtle pr-6 pl-12 type-small-13 text-primary hov:bg-surface-hover",
        ringInside,
      )}
    >
      {label}
      <ChevronDown size={14} className="text-tertiary" aria-hidden />
    </button>
  );
}

function PhoneMore({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "flex h-11 w-full cursor-pointer items-center gap-1 pl-11 type-body-16-medium text-primary",
        ringInside,
      )}
    >
      {label}
      <ChevronRight size={16} className="text-tertiary" aria-hidden />
    </button>
  );
}

export type BoardViewProps = {
  board: PullBoard;
  now: number;
  filter: BoardFilter;
  onFilter: (change: BoardFilter) => void;
  options: FilterOptions;
  sort: string;
  onSort: (sort: string) => void;
  selected: number | null;
  onSelect: (number: number) => void;
  onOpen: (number: number) => void;
  links: PullLinks;
  peek?: ReactNode;
  tabs?: ReactNode;
  stale?: { since: string; retry: () => void } | null;
  elsewhere?: { label: string; href: string } | undefined;
};

/** Every open pull request by who acts next: the finding, how long each has waited, the filters, the groups, and the chosen one beside them. */
export function BoardView({
  board,
  now,
  filter,
  onFilter,
  options,
  sort,
  onSort,
  selected,
  onSelect,
  onOpen,
  links,
  peek,
  tabs,
  stale,
  elsewhere,
}: BoardViewProps) {
  const [closed, setClosed] = useState<Partial<Record<BoardGroup, boolean>>>({ idle: true });
  const [shown, setShown] = useState<Record<string, number>>({});
  const [hovered, setHovered] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const rows = board.rows.filter((r) => matches(r, filter, board.at));
  const grouping = sort === "acts";
  const groups = grouping ? groupsOf(rows) : [];
  const flat = grouping ? [] : sorted(rows, sort);
  const limit = (key: string, fallback: number) => shown[key] ?? fallback;
  const show = (key: string, from: number, add: number) =>
    setShown((s) => ({ ...s, [key]: from + add }));
  const visible = grouping
    ? groups.flatMap((g) =>
        closed[g.group]
          ? []
          : g.rows.slice(0, limit(g.group, g.group === "idle" ? 50 : FIRST_SHOWN[g.group])),
      )
    : flat.slice(0, limit("flat", 50));

  const step = (by: number) => {
    const at = visible.findIndex((r) => r.number === selected);
    const next = visible[Math.min(visible.length - 1, Math.max(0, at + by))];
    if (!next) return;
    onSelect(next.number);
    list.current
      ?.querySelector<HTMLElement>(`[data-pull="${next.number}"] [data-stretch]`)
      ?.focus();
  };
  useShortcuts({
    j: () => step(1),
    k: () => step(-1),
    f: () => search.current?.focus(),
  });

  const lead = leadOf(board, now);
  const waiting = waitingOf(board, now);
  const title = stale ? lead.title.replace(/waits? for you$/, "waited for you") : lead.title;
  const sub = stale ? `At ${stale.since}. Something may have moved since.` : lead.sub;
  const drawing = (height: number) => (
    <Waits
      label="Open pull requests by how long each waits for the next step"
      items={waiting}
      height={height}
      width={height > 48 ? 358 : 400}
      active={hovered === null ? null : String(hovered)}
      onHover={(id) => setHovered(id === null ? null : Number(id))}
      onSelect={(id) => onSelect(Number(id))}
    />
  );

  const row = (r: BoardPull) => {
    const checks = checksOf(r);
    return (
      <div
        key={r.number}
        data-pull={r.number}
        onDoubleClick={() => onOpen(r.number)}
        onMouseEnter={() => setHovered(r.number)}
        onMouseLeave={() => setHovered(null)}
        className={r.number === hovered ? "bg-surface-hover" : undefined}
      >
        <PullRow
          number={r.number}
          title={r.title}
          checks={checks.state}
          failed={checks.failed}
          labels={r.labels.map((l) => l.name)}
          author={who(r.author ?? "someone")}
          lines={r.additions + r.deletions}
          reviewers={reviewersOf(r)}
          waiting={waited(Math.max(0, now - r.since))}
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
  };
  const phoneRow = (r: BoardPull) => (
    <PhonePullRow
      key={r.number}
      number={r.number}
      title={r.title}
      author={r.author ?? "someone"}
      yours={r.yours}
      lines={r.additions + r.deletions}
      checks={checksOf(r).state}
      waiting={waited(Math.max(0, now - r.since))}
      href={links.pull(r.number)}
    />
  );

  const nothing = rows.length === 0 && isFiltered(filter);
  return (
    <div className="flex flex-col sm:min-h-[calc(100dvh-4.25rem)]">
      {stale && (
        <Notice kind="old" action={{ label: "Try again", onClick: stale.retry }}>
          GitHub has not answered since {stale.since}. This is the list from then. Every page about
          the code itself is complete.
        </Notice>
      )}
      <div className="flex min-w-0 flex-1">
        <div ref={list} className="flex min-w-0 flex-1 flex-col">
          <div className="flex flex-wrap items-end gap-x-8 gap-y-4 px-6 pt-6 pb-3 max-sm:px-4 max-sm:pt-4">
            <div className="flex min-w-60 flex-1 flex-col gap-1">
              <h2 className="type-title-28 text-balance text-primary">{title}</h2>
              <p className="type-body-14 text-secondary">{sub}</p>
            </div>
            <div className="flex w-100 max-w-full flex-col gap-2 max-xl:w-89 max-sm:hidden">
              <div className="flex items-center gap-4">
                <span className="flex-1 type-small-13 text-secondary">
                  Open, by how long each waits for the next step
                </span>
                <Key tone="you">For you</Key>
              </div>
              {drawing(48)}
            </div>
            <div className="flex w-full flex-col gap-3 sm:hidden">
              {drawing(76)}
              <div className="flex gap-4.5">
                <Key tone="you">For you</Key>
                <Key tone="amount">For others</Key>
              </div>
            </div>
          </div>
          {tabs}
          <FilterBar
            filter={filter}
            onFilter={onFilter}
            options={options}
            search={search}
            end={
              <>
                <span aria-hidden className="w-1" />
                <SortMenu value={sort} options={BOARD_SORTS} onChange={onSort} />
              </>
            }
          />
          <PhoneFilters filter={filter} onFilter={onFilter} />
          {nothing ? (
            <NoMatch
              title={
                filter.q
                  ? `No open pull request says “${filter.q}”`
                  : "No open pull request matches"
              }
              reason={`Titles, people, labels and folders of all ${grouped(board.rows.length)} were searched.`}
              onClear={() =>
                onFilter({
                  q: undefined,
                  author: undefined,
                  reviewer: undefined,
                  label: undefined,
                  size: undefined,
                  review: undefined,
                  stale: undefined,
                  draft: undefined,
                })
              }
              elsewhere={elsewhere}
            />
          ) : (
            <>
              <ColumnHeads end="Waited" />
              <div className="max-sm:hidden">
                {groups.map(({ group, rows: own }) => {
                  const open = !closed[group];
                  const count = limit(group, group === "idle" ? 50 : FIRST_SHOWN[group]);
                  const more = moreOf(own.length - count);
                  return (
                    <div key={group}>
                      <GroupHeader
                        title={GROUP_WORDS[group].title}
                        count={own.length}
                        note={group === "idle" ? idleNote(own, now) : GROUP_WORDS[group].note}
                        open={open}
                        onClick={() => setClosed((c) => ({ ...c, [group]: open }))}
                        className="sm:top-13"
                      />
                      {open && own.slice(0, count).map(row)}
                      {open && own.length > count && (
                        <ShowMore label={more.label} onClick={() => show(group, count, more.add)} />
                      )}
                    </div>
                  );
                })}
                {!grouping && visible.map(row)}
                {!grouping && flat.length > visible.length && (
                  <ShowMore
                    label={moreOf(flat.length - visible.length).label}
                    onClick={() =>
                      show("flat", visible.length, moreOf(flat.length - visible.length).add)
                    }
                  />
                )}
              </div>
              <div className="sm:hidden">
                {groups.map(({ group, rows: own }) => {
                  const key = `phone-${group}`;
                  const count = limit(key, PHONE_SHOWN[group]);
                  const rest = own.length - count;
                  return (
                    <section key={group} className="border-t border-line-default pb-2">
                      <div className="flex flex-col px-4 pt-4.5 pb-2">
                        <h3 className="flex gap-2 type-heading-16 text-primary">
                          {GROUP_WORDS[group].title}
                          <span className="type-body-14 text-secondary">{grouped(own.length)}</span>
                        </h3>
                        <p className="type-small-13 text-secondary">{GROUP_WORDS[group].short}</p>
                      </div>
                      <div className="divide-y divide-line-subtle">
                        {own.slice(0, count).map(phoneRow)}
                      </div>
                      {rest > 0 && (
                        <PhoneMore
                          label={count === 0 ? "Show them" : `${grouped(Math.min(rest, 50))} more`}
                          onClick={() => show(key, count, Math.min(rest, 50))}
                        />
                      )}
                    </section>
                  );
                })}
                {!grouping && (
                  <div className="divide-y divide-line-subtle border-t border-line-default">
                    {visible.map(phoneRow)}
                    {flat.length > visible.length && (
                      <PhoneMore
                        label={moreOf(flat.length - visible.length).label}
                        onClick={() => show("flat", visible.length, 50)}
                      />
                    )}
                  </div>
                )}
              </div>
              {board.more > 0 && (
                <p className="px-6 py-4 type-small-13 text-tertiary max-sm:px-4">
                  The {grouped(board.rows.length)} touched last are grouped here.{" "}
                  <button
                    type="button"
                    onClick={() => onSort("created")}
                    className={cx("cursor-pointer text-primary underline", ringInside)}
                  >
                    See all {grouped(board.counts.open)} newest first
                  </button>
                </p>
              )}
            </>
          )}
        </div>
        {peek && !nothing && (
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
