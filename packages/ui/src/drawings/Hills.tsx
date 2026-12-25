import { memo, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { count, dateMarks, dayName, dayOf, fitPath, MONTHS, num, textWidth } from "./format";
import {
  dayAt,
  layoutHills,
  rankRows,
  ridge,
  stretchFactor,
  rowAt,
  type HillRow,
  type HillsScale,
  type LaidHill,
} from "./hillsLayout";
import { useArrival, usePointer, useTween, useWidth } from "./hooks";
import { clamp, f1, paint, periodOf, sum, uprights } from "./math";
import { DataTable, Label, Ramp, Surface, Words, type TipSpec } from "./surface";

export type HillTarget = { row: string; day?: number };

export type HillsProps = {
  rows: HillRow[];
  /** The date of the first day of every row's `days`. */
  start: string;
  /** The Window, as day numbers: from `from` up to but not including `to`. */
  from?: number;
  to?: number;
  releases?: { day: number; name: string }[];
  /** What the drawing says, in a sentence. */
  label: string;
  /** The height of the busiest week. */
  amp?: number;
  rowMin?: number;
  /** The height of the busiest week of a row that has a scale of its own. */
  rowAmp?: number;
  /** Grows to the height the page leaves it, by standing its rows further apart. */
  fill?: boolean;
  /** Every row on one scale, each on its own, or each on its own when one scale leaves a good part flat. */
  by?: HillsScale;
  maxRows?: number;
  labelWidth?: number;
  valueWidth?: number;
  active?: HillTarget | null;
  onHover?: (target: HillTarget | null) => void;
  onSelect?: (target: HillTarget) => void;
  /** A stretch of weeks was dragged across. */
  onWindow?: (from: number, to: number) => void;
  /** Every day of a row holds its month's share: a month is named, and no day is marked. */
  monthly?: boolean;
  /** What stands under "No commits in this Window". */
  emptyNote?: string;
  still?: boolean;
  width?: number;
};

const Row = memo(function Row({
  row,
  dim,
  uid,
  amp,
  reach,
}: {
  row: LaidHill;
  dim: boolean;
  uid: string;
  amp: number;
  reach: number;
}) {
  const top = row.base - reach;
  const fill = `${uid}f${row.id}`;
  const edge = `${uid}e${row.id}`;
  const mine = `${uid}m${row.id}`;
  return (
    <g
      data-rise={row.base}
      style={{
        opacity: dim ? 0.22 : 1,
        transition: "opacity var(--move-quick)",
      }}
    >
      <defs>
        <Ramp id={fill} ramp={row.you ? "you" : "amount"} from={row.base} to={top} />
        <Ramp id={edge} ramp="crest" from={row.base} to={top} />
        {row.mineArea ? (
          <Ramp id={mine} ramp="you" from={row.base} to={row.base - amp * 0.72} />
        ) : null}
      </defs>
      <path d={row.area} fill={`url(#${fill})`} />
      {row.mineArea ? (
        <>
          <path d={row.mineArea} fill={`url(#${mine})`} />
          <path d={row.mineLine} fill="none" stroke={paint("data-you")} />
        </>
      ) : null}
      <path
        d={row.line}
        fill="none"
        stroke={row.you ? paint("data-you") : `url(#${edge})`}
        strokeWidth={1.5}
      />
      {row.quiet ? (
        <path
          d={row.quiet}
          fill="none"
          stroke={paint("line-strong")}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeDasharray="0.1 4"
        />
      ) : null}
      <path d={row.marks} stroke={paint("data-amount-4")} />
      <path d={row.myMarks} stroke={paint("data-you")} />
    </g>
  );
});

const WEEK = 7;

/** The Overview's main drawing: one row a folder, commits a week as hills, yours in blue, a mark for every day. */
export function Hills({
  rows,
  start,
  from: fromProp,
  to: toProp,
  releases,
  label,
  amp = 148,
  rowMin = 30,
  rowAmp,
  fill = false,
  by = "all",
  maxRows,
  labelWidth = 84,
  valueWidth = 44,
  active,
  onHover,
  onSelect,
  onWindow,
  monthly,
  emptyNote,
  still,
  width: fallback = 810,
}: HillsProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  const days = rows.reduce((n, r) => Math.max(n, r.days.length), 0);
  const from = clamp(fromProp ?? 0, 0, Math.max(0, days - 1));
  const to = clamp(toProp ?? days, from, days);
  const ranked = useMemo(() => rankRows(rows, from, to, maxRows), [rows, from, to, maxRows]);
  const extra = releases ? 46 : 24;
  const place = useRef<HTMLDivElement>(null);
  const [given, setGiven] = useState(0);
  useLayoutEffect(() => {
    const el = place.current;
    if (!fill || !el || typeof ResizeObserver === "undefined") return;
    setGiven(Math.round(el.clientHeight));
    const watch = new ResizeObserver(() => setGiven(Math.round(el.clientHeight)));
    watch.observe(el);
    return () => watch.disconnect();
  }, [fill]);
  const target = useMemo(
    () =>
      layoutHills(ranked, {
        width,
        from,
        to,
        amp,
        rowMin,
        rowAmp,
        by,
        labelWidth,
        valueWidth,
        marks: !monthly,
      }),
    [ranked, width, from, to, amp, rowMin, rowAmp, by, labelWidth, valueWidth, monthly],
  );
  const n = target.rows.length;
  const moving = useTween([from, to, ...target.scales, ...target.rows.map((r) => r.base)], box);
  const [tFrom = from, tTo = to] = moving;
  const settled =
    tFrom === from && tTo === to && target.scales.every((v, i) => v === moving[2 + i]);
  const room = fill && given > extra ? given - extra : undefined;
  const layout = useMemo(() => {
    const flowing = settled ? target.rows.map((r) => r.base) : moving.slice(2 + n);
    const k = stretchFactor(flowing, room);
    if (settled && k === 1) return target;
    return layoutHills(ranked, {
      width,
      from: settled ? from : Math.round(tFrom),
      to: settled ? to : Math.round(tTo),
      amp,
      rowMin,
      rowAmp,
      by: target.own ? "row" : "all",
      labelWidth,
      valueWidth,
      scales: (settled ? target.scales : moving.slice(2, 2 + n)).map((v) => v * k),
      bases: flowing.map((b) => Math.round(b * k)),
      marks: !monthly,
    });
  }, [
    ranked,
    target,
    moving,
    settled,
    room,
    n,
    tFrom,
    tTo,
    width,
    from,
    to,
    amp,
    rowMin,
    rowAmp,
    labelWidth,
    valueWidth,
    monthly,
  ]);
  const shownFrom = settled ? from : Math.round(tFrom);

  useArrival(box, still);

  const ids = layout.rows.map((r) => r.id);
  const pointer = usePointer<HillTarget>({
    active,
    onHover,
    onSelect,
    onBrush:
      onWindow &&
      ((a, b) => {
        const [x0, x1] = a < b ? [a, b] : [b, a];
        const d0 = dayAt(target, x0 - labelWidth, from);
        const d1 = dayAt(target, x1 - labelWidth, from) + 1;
        const lo = from + Math.floor((d0 - from) / WEEK) * WEEK;
        const hi = Math.min(to, lo + Math.ceil((d1 - lo) / WEEK) * WEEK);
        onWindow(lo, hi);
      }),
    hit: (x, y) => {
      if (!ids.length) return null;
      const day = dayAt(target, x - labelWidth, from);
      return { row: ids[rowAt(target, day, y)]!, day };
    },
    step: (current, key) => {
      if (!ids.length) return null;
      if (!current) return { row: ids.at(-1)!, day: to - 1 };
      let j = Math.max(0, ids.indexOf(current.row));
      let day = current.day ?? to - 1;
      if (key === "ArrowUp") j--;
      if (key === "ArrowDown") j++;
      const stride = monthly ? 30 : WEEK;
      if (key === "ArrowLeft") day -= stride;
      if (key === "ArrowRight") day += stride;
      if (key === "Home") day = from;
      if (key === "End") day = to - 1;
      return {
        row: ids[clamp(j, 0, ids.length - 1)]!,
        day: clamp(day, from, to - 1),
      };
    },
  });

  if (!ranked.some((r) => r.total))
    return <Words title="No commits in this Window" {...(emptyNote ? { note: emptyNote } : {})} />;

  const current = pointer.current;
  const hot = current ? layout.rows.findIndex((r) => r.id === current.row) : -1;
  const hotRow = layout.rows[hot];
  const H = layout.height;
  const total = H + extra;
  const { plot, x } = layout;
  const marks = dateMarks(start, shownFrom, shownFrom + layout.span, plot, 30);

  let tip: TipSpec | null = null;
  let cross: { x: number; y: number } | null = null;
  if (hotRow && current?.day !== undefined && current.day >= from) {
    const day = current.day;
    const row = ranked[hot]!;
    const [lo, hi] = monthly
      ? periodOf(start, day, "month", from, to)
      : [Math.max(0, day - 3), day + 4];
    const week = (series?: number[]) => sum(series?.slice(lo, hi) ?? []);
    const named = dayOf(start, day);
    cross = { x: labelWidth + x(day), y: ridge(layout, hot, day) };
    tip = {
      ...cross,
      title: monthly
        ? `${MONTHS[named.getUTCMonth()]} ${named.getUTCFullYear()}`
        : `Week of ${dayName(dayOf(start, day - 3))}`,
      rows: [
        ...(row.you
          ? []
          : [
              {
                swatch: "data-amount-4",
                name: row.name,
                value: count(week(row.days), "commit"),
              },
            ]),
        ...(row.you || row.mine
          ? [
              {
                swatch: "data-you",
                name: "You",
                value: count(week(row.you ? row.days : row.mine), "commit"),
              },
            ]
          : []),
      ],
    };
  }

  const shown: { x: number; name: string }[] = [];
  let right = Infinity;
  for (const release of [...(releases ?? [])].sort((a, b) => b.day - a.day)) {
    if (release.day < from || release.day >= to) continue;
    const w = textWidth(release.name);
    const at = Math.min(labelWidth + x(release.day) - w / 2, width - valueWidth - w + 8);
    if (at + w + 6 > right) continue;
    right = at;
    shown.push({ x: at, name: release.name });
  }

  const drawing = (
    <Surface
      box={box}
      label={label}
      width={width}
      height={total}
      pointer={pointer}
      tip={tip}
      overlay={
        pointer.brush ? (
          <div
            className="pointer-events-none absolute top-0 border-x border-line-strong bg-surface-selected opacity-50"
            style={{
              left: Math.min(...pointer.brush),
              width: Math.abs(pointer.brush[1] - pointer.brush[0]),
              height: H,
            }}
          />
        ) : null
      }
      table={
        <DataTable
          caption={label}
          columns={["Folder", "Commits", "Yours"]}
          rows={[...ranked]
            .reverse()
            .map((r) => [r.name, r.total, sum((r.you ? r.days : r.mine)?.slice(from, to) ?? [])])}
        />
      }
    >
      <g transform={`translate(${labelWidth} 0)`}>
        <path
          d={uprights(
            (releases ?? []).filter((r) => r.day >= from && r.day < to).map((r) => x(r.day)),
            0,
            H,
          )}
          stroke={paint("line-default")}
        />
        <path
          d={uprights(
            marks.map((m) => x(m.at)),
            H - 4,
            H + 2,
          )}
          stroke={paint("line-strong")}
        />
        {layout.rows.map((row, j) => (
          <Row
            key={row.id}
            row={row}
            uid={uid}
            amp={amp}
            reach={layout.reach[j]!}
            dim={hot >= 0 && row.id !== hotRow!.id}
          />
        ))}
        {layout.giant ? (
          <g>
            <path
              d={`M${f1(layout.giant.x - 11)} ${f1(layout.giant.y + 15)}l22 -6M${f1(layout.giant.x - 11)} ${f1(layout.giant.y + 19)}l22 -6`}
              stroke={paint("surface-sheet")}
              strokeWidth={3}
            />
            <Label
              x={Math.min(layout.giant.x + 16, plot - 108)}
              y={layout.giant.y}
              kind="label-medium"
              tone="text-primary"
            >
              {num(layout.giant.week)} in one {monthly ? "month" : "week"}
            </Label>
          </g>
        ) : null}
      </g>
      {layout.rows.map((row) => {
        const on = hot < 0 || row.id === hotRow!.id;
        return (
          <g key={row.id}>
            <Label
              x={0}
              y={row.base - 13}
              kind="label-medium"
              tone={hot >= 0 && on ? "text-primary" : on ? "text-secondary" : "text-tertiary"}
            >
              {fitPath(row.name, labelWidth - 12)}
            </Label>
            <Label
              x={width}
              y={row.base - 13}
              kind="label-medium"
              anchor="end"
              tone={on ? "text-primary" : "text-tertiary"}
            >
              {num(row.total)}
            </Label>
          </g>
        );
      })}
      {marks
        .filter((m) => x(m.at) < plot - 16 && x(m.at) >= 0)
        .map((m) => (
          <Label key={m.at} x={labelWidth + Math.round(x(m.at)) + 4} y={H + 4} tone="text-tertiary">
            {m.text}
          </Label>
        ))}
      {releases ? (
        <>
          <Label x={0} y={H + 26} tone="text-tertiary">
            Releases
          </Label>
          {shown.map((s) => (
            <Label key={s.name} x={Math.round(s.x)} y={H + 26}>
              {s.name}
            </Label>
          ))}
        </>
      ) : null}
      {cross ? (
        <g pointerEvents="none">
          <path d={`M${f1(cross.x)} 0V${H}`} stroke={paint("text-primary")} />
          <circle
            cx={cross.x}
            cy={cross.y}
            r={4}
            fill={paint("text-primary")}
            stroke={paint("surface-sheet")}
            strokeWidth={2}
          />
        </g>
      ) : null}
    </Surface>
  );
  if (!fill) return drawing;
  return (
    <div
      ref={place}
      className="relative flex-1"
      style={{ minHeight: (target.rows.at(-1)?.base ?? 0) + 10 + extra }}
    >
      <div className="absolute inset-0">{drawing}</div>
    </div>
  );
}
