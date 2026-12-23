import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from "react";
import { defaultRangeExtractor, useWindowVirtualizer, type Range } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight } from "@untitledui/icons";
import { DayStrip } from "../drawings/DayStrip";
import { YearSpine } from "../drawings/YearSpine";
import {
  CommitRow,
  cx,
  GroupHeader,
  NoMatch,
  Notice,
  PhoneField,
  PhoneRow,
  Pressable,
  Refreshing,
  ringInside,
  SearchField,
  Spinner,
  WaitingPane,
  WaitMark,
} from "../ds";
import { grouped, short } from "../format";
import { useShortcuts } from "../keys";
import { flatten, moreWords, SIZES, SPINE_DAYS, spineEnd, spineShown, type Flat } from "./list";

export type ListCommit = {
  sha: string;
  title: string;
  pull: number | null;
  person: { name: string; login: string | null };
  kind: string;
  added: number | null;
  removed: number | null;
  time: string;
  /** When it was made, in hours on its author's clock. */
  hour: number;
};

export type ListDay = {
  day: number;
  title: string;
  count: number;
  release: { words: string; tag: string | null } | null;
  rows: ListCommit[];
  /** The day is the last loaded and more of it is still to be read. */
  cut: boolean;
};

export type CommitsViewProps = {
  title: string | null;
  sub: string | null;
  filters?: ReactNode;
  query: string;
  onQuery: (query: string) => void;
  history: { first: number; counts: readonly number[] } | null;
  onJump: (day: number) => void;
  days: ListDay[] | null;
  hrefOf: (sha: string) => string;
  releaseHref: (tag: string) => string | undefined;
  error: string | null;
  nothing: { title: string; reason: string; onClear?: () => void } | null;
  selected: string | null;
  onPick: (sha: string) => void;
  onClose?: () => void;
  more: { onMore: () => void; busy: boolean; failed?: boolean; loaded: number } | null;
  finish: string;
  back?: { label: string; onBack: () => void } | null;
  stale?: boolean;
  peek?: ReactNode;
  resetKey?: string;
};

const WIDE = "(min-width: 80rem)";
const STICKY_TOP = 52;
const LOAD_AHEAD = 24;

const sizes = (c: ListCommit) =>
  c.added === null || c.removed === null ? "" : `, +${short(c.added)} −${short(c.removed)}`;

const hidden: CSSProperties = { position: "absolute", top: 0, left: 0, width: "100%" };

/** The Commit List: the commits a day at a time under their heading, read on as the page scrolls, the year standing beside them, and the one picked. Only what is near the screen stands in the document. */
export function CommitsView({
  title,
  sub,
  filters,
  query,
  onQuery,
  history,
  onJump,
  days,
  hrefOf,
  releaseHref,
  error,
  nothing,
  selected,
  onPick,
  onClose,
  more,
  finish,
  back,
  stale = false,
  peek,
  resetKey,
}: CommitsViewProps) {
  const [shut, setShut] = useState<ReadonlySet<number>>(new Set());
  const [opened, setOpened] = useState<ReadonlyMap<number, number>>(new Map());
  const area = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [margin, setMargin] = useState(0);

  const byDay = useMemo(() => new Map((days ?? []).map((d) => [d.day, d])), [days]);
  const flat = useMemo(
    () => (days ? flatten(days, { shut, opened, selected }) : []),
    [days, shut, opened, selected],
  );
  const tail = days !== null && !nothing && (days.length > 0 || more !== null);
  const count = flat.length + (tail ? 1 : 0);
  const stickies = useMemo(() => flat.flatMap((f, i) => (f.kind === "day" ? [i] : [])), [flat]);
  const active = useRef(0);
  const rangeExtractor = useCallback(
    (range: Range) => {
      const current = [...stickies].reverse().find((i) => range.startIndex >= i) ?? stickies[0];
      if (current === undefined) return defaultRangeExtractor(range);
      active.current = current;
      return [...new Set([current, ...defaultRangeExtractor(range)])].sort((a, b) => a - b);
    },
    [stickies],
  );

  const virtualizer = useWindowVirtualizer({
    count,
    estimateSize: (i) => SIZES[flat[i]?.kind ?? "end"],
    getItemKey: (i) => flat[i]?.key ?? "tail",
    overscan: 10,
    scrollMargin: margin,
    scrollPaddingStart: STICKY_TOP + SIZES.day + 8,
    scrollPaddingEnd: 16,
    initialRect: { width: 1280, height: 900 },
    rangeExtractor,
  });
  const items = virtualizer.getVirtualItems();
  const range = virtualizer.range;
  const toTop = () => {
    const top = area.current ? area.current.getBoundingClientRect().top + window.scrollY : 0;
    if (window.scrollY > top - STICKY_TOP) window.scrollTo({ top: Math.max(0, top - STICKY_TOP) });
  };

  useLayoutEffect(() => {
    const read = () => {
      const el = area.current;
      if (el) setMargin(Math.round(el.getBoundingClientRect().top + window.scrollY) + 1);
    };
    read();
    window.addEventListener("resize", read);
    const watch = new ResizeObserver(read);
    if (head.current) watch.observe(head.current);
    return () => {
      window.removeEventListener("resize", read);
      watch.disconnect();
    };
  }, []);

  const last = items.at(-1)?.index ?? -1;
  const onMore = useRef(more?.onMore);
  onMore.current = more?.onMore;
  const reading = more !== null && !more.busy && !more.failed && !nothing && !stale;
  const loaded = more?.loaded;
  useEffect(() => {
    if (reading && last >= count - LOAD_AHEAD) onMore.current?.();
  }, [reading, last, count, loaded]);

  const lastReset = useRef(resetKey);
  useEffect(() => {
    if (lastReset.current === resetKey) return;
    lastReset.current = resetKey;
    toTop();
  }, [resetKey]);

  const dayAt = (index: number | undefined): number | null => {
    const f = index === undefined ? undefined : flat[index];
    return f && "day" in f ? f.day : null;
  };
  const topDay = dayAt(range?.startIndex);
  const bottomDay = dayAt(range?.endIndex) ?? dayAt(Math.min(flat.length - 1, range?.endIndex ?? 0));

  const newest = useMemo(() => {
    if (!history || history.counts.length === 0) return null;
    let busy = history.counts.length - 1;
    while (busy > 0 && !history.counts[busy]) busy--;
    return history.first + busy;
  }, [history]);
  const [spineAt, setSpineAt] = useState<number | null>(null);
  const spineLast =
    history && newest !== null
      ? spineEnd({ newest, first: history.first, top: topDay, end: spineAt })
      : null;
  if (spineLast !== spineAt) setSpineAt(spineLast);
  const spine = useMemo(() => {
    if (!history || spineLast === null) return null;
    const from = spineLast - SPINE_DAYS + 1;
    return {
      first: from,
      days: Array.from(
        { length: SPINE_DAYS },
        (_, i) => history.counts[from + i - history.first] ?? 0,
      ),
    };
  }, [history, spineLast]);
  const spineWindow =
    spine && topDay !== null
      ? spineShown([topDay, bottomDay ?? topDay], spine.first, spine.days.length)
      : null;

  const move = (by: 1 | -1) => {
    const rows = flat.flatMap((f, index) => (f.kind === "row" ? [{ sha: f.row.sha, index }] : []));
    const at = selected === null ? -1 : rows.findIndex((r) => r.sha === selected);
    const next = rows[Math.max(0, Math.min(rows.length - 1, at + by))];
    if (!next) return;
    onPick(next.sha);
    virtualizer.scrollToIndex(next.index, { align: "auto" });
    const focus = () =>
      area.current
        ?.querySelector<HTMLElement>(`[data-sha="${next.sha}"] [data-stretch]`)
        ?.focus({ preventScroll: true });
    requestAnimationFrame(() => requestAnimationFrame(focus));
  };
  useShortcuts({ j: () => move(1), k: () => move(-1) });

  const press = (sha: string) => (e: MouseEvent<HTMLElement>) => {
    if (e.detail === 0 || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (!window.matchMedia(WIDE).matches) return;
    e.preventDefault();
    onPick(sha);
  };

  const jump = (day: number) => {
    toTop();
    onJump(day);
  };

  const render = (f: Flat<ListCommit> | undefined, index: number) => {
    if (!f)
      return tail && index === flat.length ? (
        <Tail more={more} finish={finish} />
      ) : null;
    if (f.kind === "day") {
      const d = byDay.get(f.day);
      if (!d) return null;
      const open = !shut.has(d.day);
      return (
        <div role="heading" aria-level={3}>
          <GroupHeader
            title={d.title}
            count={d.count}
            open={open}
            onClick={() => setShut(toggled(shut, d.day))}
            className="top-13! max-sm:top-0! max-sm:h-11 max-sm:px-4 max-sm:[&_svg]:hidden"
            note={
              d.release && (
                <span className="max-sm:hidden">
                  {d.release.words}
                  {d.release.tag && (
                    <Pressable href={releaseHref(d.release.tag)} className="hov:underline">
                      {d.release.tag}
                    </Pressable>
                  )}
                </span>
              )
            }
            aside={
              <>
                {!d.cut && (
                  <span className="block max-md:hidden">
                    <DayStrip hours={d.rows.map((r) => r.hour)} />
                  </span>
                )}
                {d.release && (
                  <span className="type-small-13 text-tertiary sm:hidden">
                    {d.release.tag ? `In ${d.release.tag}` : d.release.words}
                  </span>
                )}
              </>
            }
          />
        </div>
      );
    }
    if (f.kind === "row") {
      const c = f.row;
      return (
        <div
          data-sha={c.sha}
          data-commit
          className="max-sm:border-b max-sm:border-line-subtle"
        >
          <div className="max-sm:hidden">
            <CommitRow
              title={c.title}
              author={c.person}
              folder={c.kind}
              pull={c.pull}
              added={c.added}
              removed={c.removed}
              time={c.time}
              selected={c.sha === selected}
              href={hrefOf(c.sha)}
              onOpen={press(c.sha)}
            />
          </div>
          <div className="sm:hidden">
            <PhoneRow
              person={c.person}
              title={c.title}
              reason={`${c.kind}${sizes(c)}`}
              age={c.time}
              href={hrefOf(c.sha)}
            />
          </div>
        </div>
      );
    }
    if (f.kind === "more")
      return (
        <Pressable
          onClick={() => setOpened(new Map(opened).set(f.day, (opened.get(f.day) ?? 0) + f.step))}
          className={cx(
            "flex h-10 w-full cursor-pointer items-center gap-1 pl-13 type-small-13 text-primary hov:bg-surface-hover max-sm:h-13 max-sm:pl-14 max-sm:type-body-16",
            ringInside,
          )}
        >
          <span className="max-sm:hidden">{moreWords(f.left, f.step)}</span>
          <span className="sm:hidden">{grouped(f.step)} more</span>
          <ChevronDown size={14} className="text-tertiary max-sm:hidden" aria-hidden />
          <ChevronRight size={16} className="text-tertiary sm:hidden" aria-hidden />
        </Pressable>
      );
    return null;
  };

  return (
    <div
      className="flex min-w-0 flex-col"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose?.();
      }}
    >
      <div
        ref={head}
        className="flex flex-col gap-4 px-6 pt-7 pb-5 max-sm:gap-2.5 max-sm:px-4 max-sm:pt-4 max-sm:pb-4.5"
      >
        <div className="flex items-end gap-6 max-lg:flex-col max-lg:items-stretch max-lg:gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex items-center gap-3">
              {title === null ? (
                <span
                  aria-hidden
                  className="my-1 h-6.5 w-80 max-w-full rounded-[3px] bg-data-track"
                />
              ) : (
                <h2 className="type-title-28 text-primary">{title}</h2>
              )}
              <WaitMark waiting={stale} label="Reading commits" />
            </div>
            {sub === null ? (
              <span aria-hidden className="my-1 h-3 w-96 max-w-full rounded-[3px] bg-data-track" />
            ) : (
              <p className="min-h-5 type-body-14 text-secondary">{sub}</p>
            )}
          </div>
          {filters && (
            <div
              role="toolbar"
              aria-label="Narrow the commits"
              className="flex shrink-0 gap-2 max-sm:hidden"
            >
              {filters}
            </div>
          )}
        </div>
        <div data-commit-search className="flex flex-col gap-2.5">
          <Search query={query} onQuery={onQuery} />
          {filters && (
            <div
              role="toolbar"
              aria-label="Narrow the commits"
              className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:hidden [&>*]:h-11 [&>*]:shrink-0 [&>*]:rounded-xl"
            >
              {filters}
            </div>
          )}
        </div>
        {back && (
          <Pressable
            onClick={back.onBack}
            className={cx(
              "self-start rounded-sm type-body-14 text-primary underline-offset-2 hov:underline",
              ringInside,
            )}
          >
            {back.label}
          </Pressable>
        )}
      </div>
      <div
        ref={area}
        className="flex min-h-[calc(100dvh-13rem)] min-w-0 border-t border-line-default"
      >
        <div className="hidden w-28 shrink-0 lg:block">
          {spine && (
            <div className="sticky top-13 h-[min(58rem,calc(100dvh-4.5rem))]">
              <YearSpine
                label="Commits a day over a year, the newest at the top. Press a day to jump to it."
                days={spine.days}
                start={new Date(spine.first * 86_400_000).toISOString().slice(0, 10)}
                shown={spineWindow}
                onSelect={(i) => jump(spine.first + i)}
              />
            </div>
          )}
        </div>
        <Refreshing busy={stale} mark={false} className="flex min-w-0 flex-1 flex-col">
          {error !== null && days === null ? (
            <Notice kind="failed">The commits could not be read. {error}</Notice>
          ) : days === null ? (
            <WaitingPane
              height="calc(100dvh - 13rem)"
              rows={24}
              shape="one"
              rowClassName="h-11"
              words="Reading commits"
            />
          ) : nothing ? (
            nothing.onClear ? (
              <NoMatch title={nothing.title} reason={nothing.reason} onClear={nothing.onClear} />
            ) : (
              <div className="flex flex-col gap-1 px-6 py-10">
                <h3 className="type-heading-16 text-primary">{nothing.title}</h3>
                <p className="type-body-14 text-secondary">{nothing.reason}</p>
              </div>
            )
          ) : (
            <div
              data-commit-list
              className="relative w-full"
              style={{ height: virtualizer.getTotalSize() }}
            >
              {items.map((v) => {
                const sticky = v.index === active.current && flat[v.index]?.kind === "day";
                return (
                  <div
                    key={v.key}
                    data-index={v.index}
                    ref={virtualizer.measureElement}
                    className={sticky ? "sticky top-13 z-10 max-sm:top-0" : undefined}
                    style={
                      sticky ? undefined : { ...hidden, transform: `translateY(${v.start - margin}px)` }
                    }
                  >
                    {render(flat[v.index], v.index)}
                  </div>
                );
              })}
            </div>
          )}
        </Refreshing>
        {peek && (
          <div className="hidden w-91 shrink-0 border-l border-line-default xl:block">
            <div className="sticky top-13 max-h-[calc(100dvh-4.5rem)] overflow-y-auto">{peek}</div>
          </div>
        )}
      </div>
    </div>
  );
}

function Tail({ more, finish }: { more: CommitsViewProps["more"]; finish: string }) {
  if (more?.failed)
    return (
      <div className="flex h-18 items-center justify-center gap-2 type-body-14 text-secondary">
        The older commits could not be read.
        <Pressable
          onClick={more.onMore}
          className={cx("rounded-sm text-primary underline underline-offset-2", ringInside)}
        >
          Try again
        </Pressable>
      </div>
    );
  if (more)
    return (
      <div
        role="status"
        className="flex h-18 items-center justify-center gap-2 type-small-13 text-tertiary"
      >
        <Spinner size={16} />
        Reading older commits
      </div>
    );
  return (
    <p className="flex h-18 items-center justify-center type-small-13 text-tertiary">{finish}</p>
  );
}

const toggled = (set: ReadonlySet<number>, value: number): ReadonlySet<number> => {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
};

function Search({ query, onQuery }: { query: string; onQuery: (query: string) => void }) {
  const [text, setText] = useState(query);
  const asked = useRef(query);
  useEffect(() => {
    if (asked.current !== query) {
      asked.current = query;
      setText(query);
    }
  }, [query]);
  useEffect(() => {
    if (text === asked.current) return;
    const wait = setTimeout(() => {
      asked.current = text;
      onQuery(text);
    }, 250);
    return () => clearTimeout(wait);
  }, [text, onQuery]);
  const words = "Find a commit by its message, id or person";
  return (
    <>
      <SearchField
        label={words}
        value={text}
        onChange={setText}
        className="h-10! w-full! max-sm:hidden!"
      />
      <PhoneField
        label={words}
        placeholder="A message, an id, a person"
        value={text}
        onChange={setText}
        className="sm:hidden!"
      />
    </>
  );
}
