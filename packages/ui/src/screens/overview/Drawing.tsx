import { useCallback, useMemo, useRef, type ReactNode } from "react";
import { ChevronRight } from "@untitledui/icons";
import type { Days, Hill, Landscape, PullStats, Yours } from "@commitscape/data";
import { Key, PaneHeader, Pressable, cx, ringInside, useReportClock } from "../../ds";
import { ActivityDays, Columns, Hills, HistoryStrip, type HillRow } from "../../drawings";
import { rankRows, scaleHills } from "../../drawings/hillsLayout";
import { textWidth } from "../../drawings/format";
import { dayAt } from "../../format";
import { useTo } from "../../entityLink";
import * as to from "../../to";
import {
  dayNumber,
  daySeries,
  daysOfWeeks,
  historyWeeks,
  isMonthly,
  isoDay,
  weekSpan,
  type History,
} from "./series";
import { grouped, hillsTitle, inSpan, MONTHS, plural, short, word, type Span } from "./words";

const DAY = 86_400;

export type Tab = "commits" | "people" | "lines" | "merged";

export type Later<T> = {
  data: T | null;
  loading: boolean;
  missing?: boolean;
  error?: string | null;
};

export const NOT_COUNTED = "This Report was written before commitscape counted this.";

type Placed = { base: number; length: number; from: number; to: number };

/** Where the Window lies in a series that begins with the history, so two Windows share their days. `today` and `end` are the days of the anchor and of the Window's end. */
function place(landscape: Landscape, history: History | null, today: number, end: number): Placed {
  const base = history ? Math.min(history.firstDay, landscape.first_day) : landscape.first_day;
  const length = Math.max(1, Math.max(today, end) - base + 1);
  return {
    base,
    length,
    from: Math.max(0, landscape.first_day - base),
    to: Math.min(length, end - base + 1),
  };
}

export function useKept() {
  const kept = useRef(new Map<string, number[]>());
  return useCallback((key: string, o: Omit<Parameters<typeof daySeries>[0], "before">) => {
    const out = daySeries({ ...o, before: kept.current.get(key) });
    kept.current.set(key, out);
    return out;
  }, []);
}

type Kept = ReturnType<typeof useKept>;

function hillRows(
  landscape: Landscape,
  yours: Yours | null,
  placed: Placed,
  end: number,
  kept: Kept,
): HillRow[] {
  const monthly = isMonthly(landscape.periods.step);
  const window = {
    base: placed.base,
    length: placed.length,
    from: landscape.first_day,
    to: end,
  };
  const series = (
    key: string,
    part: { counts: number[]; days: number[] },
    first: number,
    periods: Landscape["periods"],
  ) =>
    kept(key, {
      ...window,
      ...(monthly
        ? { periods: { ...periods, counts: part.counts } }
        : { days: { first, counts: part.days } }),
    });
  const mine = new Map(yours?.folders.map((f) => [f.path, f]));
  const row = (hill: Pick<Hill, "path" | "counts" | "days">, name: string): HillRow => {
    const own = hill.path === "more" ? yours?.more : mine.get(hill.path);
    return {
      id: hill.path,
      name,
      days: series(`all:${hill.path}`, hill, landscape.first_day, landscape.periods),
      mine: own ? series(`you:${hill.path}`, own, yours!.first_day, yours!.periods) : undefined,
    };
  };
  const rows = landscape.hills.rows.map((h) => row(h, h.path.replace(/\/$/, "")));
  const more = landscape.hills.more;
  if (more)
    rows.push({ ...row({ path: "more", ...more }, `${grouped(more.folders)} more`), rest: true });
  return rows;
}

const busiest = (rows: HillRow[], landscape: Landscape, many: number): HillRow[] => {
  const count = new Map(landscape.hills.rows.map((h) => [h.path, h.commits]));
  return [...rows]
    .filter((r) => r.id !== "more")
    .sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0))
    .slice(0, many);
};

export function CommitsDrawing({
  landscape,
  yours,
  history,
  anchor,
  span,
  onRange,
  expanded,
  onExpand,
  windowControl,
  still,
}: {
  landscape: Landscape;
  yours: Yours | null;
  history: History | null;
  anchor: number;
  span: Span;
  onRange?: (from: number, to: number) => void;
  expanded: boolean;
  onExpand: (on: boolean) => void;
  windowControl?: ReactNode;
  still?: boolean;
}) {
  const { go } = useTo();
  const kept = useKept();
  const { now, offset } = useReportClock();
  const end = dayAt(landscape.to, offset);
  const today = dayAt(anchor, offset);
  const monthly = isMonthly(landscape.periods.step);
  const { placed, rows, labelWidth, ceiling, own } = useMemo(() => {
    const placed = place(landscape, history, today, end);
    const rows = hillRows(landscape, yours, placed, end, kept);
    const labelWidth = Math.min(
      230,
      Math.max(84, ...rows.map((r) => Math.ceil(textWidth(r.name)) + 14)),
    );
    const { ceiling, own } = scaleHills(rankRows(rows, placed.from, placed.to), {
      width: 810,
      from: placed.from,
      to: placed.to,
      amp: 148,
      rowMin: 30,
      by: "auto",
      labelWidth,
      valueWidth: 44,
    });
    return { placed, rows, labelWidth, ceiling, own };
  }, [landscape, yours, history, today, end, kept]);
  const hills = landscape.hills;
  const title = hillsTitle(hills, span, now);
  const releases = landscape.releases.map((r) => ({
    day: dayAt(r.time, offset) - placed.base,
    name: r.name,
  }));
  const yourPart = rows.some((r) => r.mine);
  const unit = monthly ? "month" : "week";
  const most = grouped(monthly ? hills.most : ceiling);
  const scale = own
    ? `Each row has a scale of its own: its tallest hill is its busiest ${unit}.`
    : `One scale for all of them, up to ${most}.`;
  const note = !hills.commits
    ? `Commits a ${unit} in each folder.`
    : hills.more
      ? `Commits a ${unit} in the ${word(hills.rows.length)} folders that carry the work, the other ${grouped(hills.more.folders)} in one row. ${scale}`
      : `Commits a ${unit} in each folder. ${scale} A commit that changes two folders counts in both.`;
  const yoursToo = yourPart ? ", yours in blue" : "";
  const select = (target: { row: string }) => {
    if (target.row !== "more") go(to.folder(target.row));
  };
  const range =
    onRange &&
    ((from: number, until: number) =>
      onRange((placed.base + from) * DAY, (placed.base + until - 1) * DAY));
  const six = useMemo(
    () => (expanded ? rows : busiest(rows, landscape, 6)),
    [expanded, rows, landscape],
  );
  const drawn = {
    start: isoDay(placed.base),
    from: placed.from,
    to: placed.to,
    monthly,
    onSelect: select,
    emptyNote: span === "all" ? undefined : "Choose a longer Window to see the hills.",
    ...(still === undefined ? {} : { still }),
  };
  return (
    <div className="flex flex-1 flex-col gap-5 p-6 max-sm:gap-4 max-sm:px-4">
      <div className="flex items-start gap-4">
        <PaneHeader
          lead
          id="hills-title"
          title={title}
          note={
            <>
              <span className="max-xl:hidden">{note}</span>
              <span className="max-sm:hidden xl:hidden">
                Commits a {unit} in each folder{yoursToo}.
              </span>
              <span className="sm:hidden">
                Commits a {unit} in the {expanded ? "" : "six busiest "}folders{yoursToo}.
              </span>
            </>
          }
          className="min-w-0 flex-1"
        />
        {yourPart && (
          <div className="flex h-6.5 shrink-0 items-center gap-4 max-xl:hidden">
            <Key tone="amount">Everybody</Key>
            <Key tone="you">You</Key>
          </div>
        )}
      </div>
      <div className="flex flex-1 flex-col max-sm:hidden">
        <Hills
          {...drawn}
          fill
          rowAmp={Math.max(44, Math.min(96, Math.round(960 / Math.max(1, rows.length))))}
          rows={rows}
          releases={releases.length ? releases : undefined}
          label={`${title}. Commits a ${unit} in each folder.`}
          by={own ? "row" : "all"}
          rowMin={
            rows.length < 8 ? Math.min(64, Math.round(320 / Math.max(1, rows.length))) : undefined
          }
          labelWidth={labelWidth}
          onWindow={range}
        />
      </div>
      <div className="sm:hidden">
        <Hills
          {...drawn}
          rows={six}
          by="auto"
          label={`${title}. Commits a ${unit} in the busiest folders.`}
          amp={104}
          rowMin={34}
          labelWidth={64}
          valueWidth={36}
          width={358}
        />
      </div>
      {history && onRange && (
        <Strip history={history} first={landscape.first_day} last={end} onRange={onRange} />
      )}
      <div className="flex items-center justify-between gap-3 sm:hidden">
        <span className="[&_button]:min-h-11">{windowControl}</span>
        {rows.length > 6 && (
          <Pressable
            onClick={() => onExpand(!expanded)}
            className={cx(
              "flex h-12 cursor-pointer items-center gap-1.5 rounded-sm type-body-16-medium text-primary",
              ringInside,
            )}
          >
            {expanded ? "Six busiest" : `All ${word(rows.length)}`}
            <ChevronRight size={18} className="text-tertiary" aria-hidden />
          </Pressable>
        )}
      </div>
    </div>
  );
}

function Strip({
  history,
  first,
  last,
  onRange,
}: {
  history: History;
  first: number;
  last: number;
  onRange: (from: number, to: number) => void;
}) {
  const weeks = historyWeeks(history);
  const [from, until] = weekSpan(weeks, first, last);
  const pick = (a: number, b: number) => {
    const [x, y] = daysOfWeeks(weeks, history, a, b);
    onRange(x * DAY, y * DAY);
  };
  const shared = {
    weeks: weeks.weeks,
    start: isoDay(weeks.startDay),
    from,
    to: until,
    onWindow: pick,
  };
  return (
    <div className="max-sm:hidden">
      <div className="max-xl:hidden">
        <HistoryStrip {...shared} inset={[84, 44]} width={810} />
      </div>
      <div className="xl:hidden">
        <HistoryStrip {...shared} inset={[0, 0]} width={676} />
      </div>
    </div>
  );
}

export function DaysDrawing({
  landscape,
  days,
  lines,
  still,
}: {
  landscape: Landscape;
  days: Later<Days>;
  lines: boolean;
  still?: boolean;
}) {
  const now = landscape.now;
  const d = days.data;
  const { offset } = useReportClock();
  const counted = !lines || (now.lines_added !== null && d?.added !== null);
  const title = lines
    ? now.lines_added === null
      ? "The lines are still being counted"
      : `${short(now.lines_added)} lines added, ${short(now.lines_removed ?? 0)} removed`
    : `${plural(now.people, "person", "people")} committed`;
  const note = lines
    ? "Lines each day, added above the line and removed below it."
    : "People with a commit on each day.";
  return (
    <div className="flex flex-col gap-5 p-6 max-sm:gap-4 max-sm:px-4">
      <PaneHeader lead id="hills-title" title={title} note={note} />
      {days.missing ? (
        <p className="type-body-14 text-secondary">{NOT_COUNTED}</p>
      ) : !d || !counted ? (
        <div role="status" className="h-60 type-body-14 text-tertiary">
          {days.loading ? "Loading" : (days.error ?? "Not counted yet.")}
        </div>
      ) : (
        <ActivityDays
          label={`${title}. ${note}`}
          start={isoDay(d.first_day)}
          added={lines ? (d.added ?? []) : d.people}
          removed={lines ? (d.removed ?? undefined) : undefined}
          noun={lines ? "line" : "person"}
          plural={lines ? "lines" : "people"}
          combine={lines ? "sum" : "max"}
          releases={d.releases.map((r) => ({
            day: dayAt(r.time, offset) - d.first_day,
            name: r.name,
          }))}
          width={810}
          {...(still === undefined ? {} : { still })}
        />
      )}
    </div>
  );
}

export function MergedDrawing({
  stats,
  merged,
  loading,
  span,
  still,
}: {
  stats: PullStats | null;
  merged: number | null;
  loading: boolean;
  span: Span;
  still?: boolean;
}) {
  const months = stats?.months ?? null;
  const unit = months?.unit ?? "week";
  const startOf = (i: number) => {
    const d = new Date((months?.from ?? 0) * 1000);
    return unit === "week"
      ? (months?.from ?? 0) + i * 7 * DAY
      : Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + i, 1) / 1000;
  };
  const titleOf = (i: number) => {
    const d = new Date(startOf(i) * 1000);
    return unit === "week"
      ? `Week of ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
      : `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  };
  const title =
    merged === null
      ? "Pull requests merged"
      : `${plural(merged, "pull request")} merged ${inSpan[span]}`;
  return (
    <div className="flex flex-col gap-5 p-6 max-sm:gap-4 max-sm:px-4">
      <PaneHeader
        lead
        id="hills-title"
        title={title}
        note={`A column a ${unit}.${stats?.reading ? ` Counted from the ${grouped(stats.reading.have)} pull requests read so far.` : ""}`}
      />
      {!months ? (
        <div role="status" className="h-60 type-body-14 text-tertiary">
          {loading ? "Loading" : "The pull requests of this repository are not read yet."}
        </div>
      ) : (
        <Columns
          label={`${title}, a ${unit} at a time`}
          weeks={months.merged}
          start={isoDay(dayNumber(months.from))}
          titleOf={titleOf}
          noun="pull request"
          height={240}
          width={810}
          {...(still === undefined ? {} : { still })}
        />
      )}
    </div>
  );
}
