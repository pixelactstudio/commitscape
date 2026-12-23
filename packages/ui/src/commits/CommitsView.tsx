import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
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
  ringInside,
  SearchField,
  SkeletonRow,
} from "../ds";
import { grouped, short } from "../format";
import { useShortcuts } from "../keys";

export type ListCommit = {
  sha: string;
  href: string;
  title: string;
  pull: number | null;
  person: { name: string; login: string | null };
  kind: string;
  added: number | null;
  removed: number | null;
  time: string;
};

export type ListDay = {
  day: number;
  title: string;
  count: number;
  release: { words: string; tag: string | null; href?: string } | null;
  /** When each commit of the day was made, in hours on its author's clock; nothing for a day still coming in. */
  hours: number[] | null;
  rows: ListCommit[];
  cut: boolean;
};

export type CommitsViewProps = {
  title: string | null;
  sub: string | null;
  filters?: ReactNode;
  query: string;
  onQuery: (query: string) => void;
  spine: { first: number; days: number[] } | null;
  onJump: (day: number) => void;
  days: ListDay[] | null;
  error: string | null;
  nothing: { title: string; reason: string; onClear?: () => void } | null;
  selected: string | null;
  onPick: (sha: string) => void;
  onClose?: () => void;
  more: { onMore: () => void; busy: boolean } | null;
  back?: { label: string; onBack: () => void } | null;
  stale?: boolean;
  peek?: ReactNode;
};

const DAY_SHOWN = 4;
const WIDE = "(min-width: 80rem)";

const sizes = (c: ListCommit) =>
  c.added === null || c.removed === null ? "" : `, +${short(c.added)} −${short(c.removed)}`;

/** The Commit List: the commits a day at a time under their heading, the year standing beside them, and the one picked. */
export function CommitsView({
  title,
  sub,
  filters,
  query,
  onQuery,
  spine,
  onJump,
  days,
  error,
  nothing,
  selected,
  onPick,
  onClose,
  more,
  back,
  stale = false,
  peek,
}: CommitsViewProps) {
  const [shut, setShut] = useState<ReadonlySet<number>>(new Set());
  const [whole, setWhole] = useState<ReadonlySet<number>>(new Set());
  const list = useRef<HTMLDivElement>(null);
  const top = useTopDay(list, days);
  const rowsOf = (d: ListDay) =>
    whole.has(d.day) ||
    d.rows.length <= DAY_SHOWN + 1 ||
    d.rows.some((r, i) => i >= DAY_SHOWN && r.sha === selected)
      ? d.rows
      : d.rows.slice(0, DAY_SHOWN);

  const move = (by: 1 | -1) => {
    const all = (days ?? []).flatMap((d) => (shut.has(d.day) ? [] : rowsOf(d).map((r) => r.sha)));
    const at = selected === null ? -1 : all.indexOf(selected);
    const next = all[Math.max(0, Math.min(all.length - 1, at + by))];
    if (!next) return;
    onPick(next);
    requestAnimationFrame(() => {
      const row = list.current?.querySelector<HTMLElement>(`[data-sha="${next}"] [data-stretch]`);
      row?.focus();
      row?.scrollIntoView({ block: "nearest" });
    });
  };
  useShortcuts({ j: () => move(1), k: () => move(-1) });

  const press = (sha: string) => (e: MouseEvent<HTMLElement>) => {
    if (e.detail === 0 || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (!window.matchMedia(WIDE).matches) return;
    e.preventDefault();
    onPick(sha);
  };

  const spineShown = ((): [number, number] | null => {
    if (!spine || top === null) return null;
    const last = Math.max(0, Math.min(spine.days.length - 1, top - spine.first));
    return [Math.max(0, last - 3), last];
  })();

  return (
    <div
      className="flex min-w-0 flex-col"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose?.();
      }}
    >
      <div className="flex flex-col gap-4 px-6 pt-7 pb-5 max-sm:gap-2.5 max-sm:px-4 max-sm:pt-4 max-sm:pb-4.5">
        <div className="flex items-end gap-6 max-lg:flex-col max-lg:items-stretch max-lg:gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {title === null ? (
              <span
                aria-hidden
                className="my-1 h-6.5 w-80 max-w-full rounded-[3px] bg-data-track"
              />
            ) : (
              <h2 className="type-title-28 text-primary">{title}</h2>
            )}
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
      <div className="flex min-w-0 border-t border-line-default">
        {spine && (
          <div className="hidden w-28 shrink-0 lg:block">
            <div className="sticky top-13 h-[min(58rem,calc(100dvh-4.5rem))]">
              <YearSpine
                label="Commits a day over a year, the newest at the top. Press a day to jump to it."
                days={spine.days}
                start={new Date(spine.first * 86_400_000).toISOString().slice(0, 10)}
                shown={spineShown}
                onSelect={(i) => onJump(spine.first + i)}
              />
            </div>
          </div>
        )}
        <div
          ref={list}
          aria-busy={stale || days === null || undefined}
          className={cx("flex min-w-0 flex-1 flex-col", stale && "opacity-60")}
        >
          {error !== null && days === null ? (
            <Notice kind="failed">The commits could not be read. {error}</Notice>
          ) : days === null ? (
            Array.from({ length: 9 }, (_, i) => <SkeletonRow key={i} />)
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
            days.map((d) => {
              const open = !shut.has(d.day);
              const rows = rowsOf(d);
              return (
                <section key={d.day} data-day={d.day} aria-label={d.title}>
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
                            <Pressable href={d.release.href} className="hov:underline">
                              {d.release.tag}
                            </Pressable>
                          )}
                        </span>
                      )
                    }
                    aside={
                      <>
                        {d.hours && (
                          <span className="block max-md:hidden">
                            <DayStrip hours={d.hours} />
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
                  {open && (
                    <ul>
                      {rows.map((c) => (
                        <li
                          key={c.sha}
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
                              href={c.href}
                              onOpen={press(c.sha)}
                            />
                          </div>
                          <div className="sm:hidden">
                            <PhoneRow
                              person={c.person}
                              title={c.title}
                              reason={`${c.kind}${sizes(c)}`}
                              age={c.time}
                              href={c.href}
                            />
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {open && rows.length < d.rows.length && (
                    <Pressable
                      onClick={() => setWhole(new Set(whole).add(d.day))}
                      className={cx(
                        "flex h-10 w-full cursor-pointer items-center gap-1 pl-13 type-small-13 text-primary hov:bg-surface-hover max-sm:h-13 max-sm:pl-14 max-sm:type-body-16",
                        ringInside,
                      )}
                    >
                      <span className="max-sm:hidden">
                        Show {grouped(d.rows.length - rows.length)} more
                      </span>
                      <span className="sm:hidden">{grouped(d.rows.length - rows.length)} more</span>
                      <ChevronDown size={14} className="text-tertiary max-sm:hidden" aria-hidden />
                      <ChevronRight size={16} className="text-tertiary sm:hidden" aria-hidden />
                    </Pressable>
                  )}
                </section>
              );
            })
          )}
          {days !== null && !nothing && more && (
            <Pressable
              onClick={more.onMore}
              disabled={more.busy}
              className={cx(
                "flex h-13 w-full cursor-pointer items-center justify-center gap-1 border-t border-line-default type-body-14 text-primary hov:bg-surface-hover",
                ringInside,
              )}
            >
              {more.busy ? "Reading…" : "Older commits"}
              <ChevronDown size={16} className="text-tertiary" aria-hidden />
            </Pressable>
          )}
        </div>
        {peek && (
          <div className="hidden w-91 shrink-0 border-l border-line-default xl:block">
            <div className="sticky top-13 max-h-[calc(100dvh-4.5rem)] overflow-y-auto">{peek}</div>
          </div>
        )}
      </div>
    </div>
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

function useTopDay(
  list: RefObject<HTMLDivElement | null>,
  days: readonly ListDay[] | null,
): number | null {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      const sections = list.current?.querySelectorAll<HTMLElement>("[data-day]");
      const first = [...(sections ?? [])].find((s) => s.getBoundingClientRect().bottom > 100);
      setTop(first ? Number(first.dataset.day) : null);
    };
    const later = () => {
      frame ||= requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", later, { passive: true });
    return () => {
      window.removeEventListener("scroll", later);
      cancelAnimationFrame(frame);
    };
  }, [list, days]);
  return top ?? days?.[0]?.day ?? null;
}
