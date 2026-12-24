import { useId, useMemo } from "react";
import { barStep, besideLines, binned, layoutActivity, onLines } from "./activityLayout";
import { count, dateMarks, dayName, dayOf, short, textWidth } from "./format";
import { useArrival, usePointer, useTween, useWidth } from "./hooks";
import { clamp, f1, paint } from "./math";
import { DataTable, Label, Ramp, Surface, type TipSpec } from "./surface";

export type ActivityDaysProps = {
  /** What was added on each day: lines, commits or people. */
  added: number[];
  /** What was removed, drawn under the line. */
  removed?: number[];
  start: string;
  from?: number;
  to?: number;
  releases?: { day: number; name: string }[];
  /** People who came and went, each on their day. */
  moments?: { day: number; text: string }[];
  /** Words beside a day that removed far more than any other, whose bar is cut. */
  note?: { title: string; detail?: string };
  label: string;
  /** What one unit is, and several when adding an "s" is wrong. */
  noun?: string;
  plural?: string;
  /** How a bar of several days is made: their sum, or the largest of them. */
  combine?: "sum" | "max";
  /** The height of the largest day added. */
  up?: number;
  /** The whole height of the plot, above the line and below it, the same whatever is shown. */
  room?: number;
  /** The phone's drawing: fewer, wider bars and no rows of releases and people. Under 560 wide by itself. */
  narrow?: boolean;
  active?: number | null;
  onHover?: (day: number | null) => void;
  /** The first and last day of the bar pressed. */
  onSelect?: (first: number, last: number) => void;
  still?: boolean;
  width?: number;
};

const TOP = 74;
const MOMENTS_AT_MOST = 3;

const axisWords = (v: number) => (v >= 1e6 ? `${v / 1e6}M` : v >= 1e3 ? `${v / 1e3}k` : String(v));

/** Every day of the Window: what was added above the line and what was removed below it. A long Window is drawn a week or a month a bar. */
export function ActivityDays({
  added,
  removed,
  start,
  from: fromProp,
  to: toProp,
  releases,
  moments,
  note,
  label,
  noun = "line",
  plural,
  combine = "sum",
  up,
  room,
  narrow: narrowProp,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 1150,
}: ActivityDaysProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const narrow = narrowProp ?? width < 560;
  const rise = up ?? (narrow ? 132 : 170);
  const axis = narrow ? 0 : 44;
  const rows = !narrow && !!(releases || moments);
  const top = rows ? TOP : narrow ? 20 : 8;
  const from = clamp(fromProp ?? 0, 0, Math.max(0, added.length - 1));
  const to = clamp(toProp ?? added.length, from, added.length);
  const [tFrom = from, tTo = to] = useTween([from, to], box);
  const shownFrom = Math.round(tFrom);
  const shownTo = Math.round(tTo);
  const step = barStep(shownTo - shownFrom, narrow);
  const bins = useMemo(
    () => ({
      added: binned(added, shownFrom, shownTo, step, combine),
      removed: removed ? binned(removed, shownFrom, shownTo, step, combine) : undefined,
    }),
    [added, removed, shownFrom, shownTo, step, combine],
  );
  const layout = useMemo(
    () =>
      layoutActivity(bins.added, bins.removed, {
        width,
        up: rise,
        from: 0,
        to: bins.added.length,
        axis,
        depth: narrow ? 0.85 : undefined,
        ...(room === undefined ? {} : { room }),
      }),
    [bins, width, rise, axis, narrow, room],
  );
  const { zero, down, scale, plot, cut, bar } = layout;
  const xDay = (day: number) => layout.x((day - shownFrom) / step);
  const firstOf = (i: number) => shownFrom + i * step;
  const lastOf = (i: number) => Math.min(shownTo, firstOf(i) + step) - 1;
  const binOf = (day: number) =>
    clamp(Math.floor((day - shownFrom) / step), 0, Math.max(0, bins.added.length - 1));

  const pointer = usePointer<number>({
    active,
    onHover,
    onSelect: onSelect && ((day) => onSelect(firstOf(binOf(day)), lastOf(binOf(day)))),
    hit: (x) => (x >= axis ? firstOf(layout.day(x)) : null),
    step: (current, key, shift) => {
      if (current === null) return firstOf(binOf(to - 1));
      if (key === "Home") return from;
      if (key === "End") return firstOf(binOf(to - 1));
      const many = shift ? 7 : 1;
      const by =
        (key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : 0) * many +
        (key === "ArrowUp" ? -7 : key === "ArrowDown" ? 7 : 0);
      return firstOf(clamp(binOf(current) + by, 0, bins.added.length - 1));
    },
  });

  const bottom = zero + down + 2;
  const height = bottom + 26;
  const current = pointer.current;
  const at = current !== null && current >= from && current < to ? binOf(current) : null;
  let tip: TipSpec | null = null;
  if (at !== null) {
    const first = firstOf(at);
    tip = {
      x: layout.x(at) + bar / 2,
      y: top + zero - (bins.added[at] ?? 0) * scale,
      title:
        step === 1
          ? dayName(dayOf(start, first), true)
          : step === 7
            ? `Week of ${dayName(dayOf(start, first), true)}`
            : `From ${dayName(dayOf(start, first), true)}`,
      rows: [
        {
          swatch: "data-amount-5",
          name: removed ? "Added" : "",
          value: count(bins.added[at] ?? 0, noun, plural),
        },
        ...(bins.removed
          ? [
              {
                swatch: "data-rest",
                name: "Removed",
                value: count(bins.removed[at] ?? 0, noun, plural),
              },
            ]
          : []),
      ],
    };
  }

  const marks = dateMarks(start, shownFrom, shownTo, plot, 30);
  const inside = <T extends { day: number }>(items: T[] | undefined) =>
    (items ?? []).filter((r) => r.day >= from && r.day < to);
  const released = rows
    ? onLines(
        inside(releases).map((r) => ({
          ...r,
          x: xDay(r.day),
          width: textWidth(r.name, 7),
        })),
        axis,
        width,
      )
    : [];
  const people = rows
    ? besideLines(
        inside(moments).map((m) => ({ ...m, x: xDay(m.day), width: textWidth(m.text, 6.4) })),
        axis,
        width,
        MOMENTS_AT_MOST,
      )
    : [];
  const said = note ?? (cut ? { title: `${short(cut.value)} removed`, detail: undefined } : null);
  const noteWidth = textWidth(said?.title ?? "", 7);
  const cutLeft = cut ? cut.x + 22 + noteWidth > width : false;

  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={top + height}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Month", ...(removed ? ["Added", "Removed"] : [plural ?? `${noun}s`])]}
          rows={monthly(start, added, removed, from, to, combine)}
        />
      }
    >
      <defs>
        <Ramp id={`${uid}c`} ramp="crest" from={zero} to={zero - rise} />
      </defs>
      {released.map((r) => (
        <path key={r.name} d={`M${f1(r.x)} 18V${top + zero}`} stroke={paint("line-default")} />
      ))}
      {people.map((m) => (
        <g key={`${m.day}:${m.text}`}>
          <path
            d={`M${f1(m.x)} 48V${top + zero}`}
            stroke={paint("text-tertiary")}
            strokeDasharray="1.5 3"
          />
          <circle cx={m.x} cy={46} r={3} fill={paint("text-primary")} />
        </g>
      ))}
      {layout.grid.map((v) => (
        <path
          key={v}
          d={`M${axis} ${f1(top + zero - v * scale)}H${width}${
            removed && v * scale <= down ? `M${axis} ${f1(top + zero + v * scale)}H${width}` : ""
          }`}
          stroke={paint("line-subtle")}
        />
      ))}
      {marks.map((m) => (
        <path key={m.at} d={`M${f1(xDay(m.at))} ${top + bottom}v6`} stroke={paint("line-strong")} />
      ))}
      <g data-rise={top + zero}>
        <path d={layout.up} transform={`translate(0 ${top})`} fill={`url(#${uid}c)`} />
        <path d={layout.below} transform={`translate(0 ${top})`} fill={paint("data-rest")} />
        {cut ? (
          <g>
            <rect
              x={f1(cut.x)}
              y={top + zero + 1}
              width={f1(Math.max(2, bar - 0.7))}
              height={down}
              fill={paint("text-primary")}
            />
            <path
              d={`M${f1(cut.x - 6)} ${top + bottom - 20}l17 -9M${f1(cut.x - 6)} ${top + bottom - 13}l17 -9`}
              stroke={paint("surface-sheet")}
              strokeWidth={3}
            />
          </g>
        ) : null}
      </g>
      <path d={`M${axis} ${top + zero + 0.5}H${width}`} stroke={paint("line-strong")} />
      {released.length > 0 ? (
        <Label x={0} y={0} tone="text-tertiary">
          Releases
        </Label>
      ) : null}
      {people.length > 0 ? (
        <Label x={0} y={38} tone="text-tertiary">
          People
        </Label>
      ) : null}
      {released.map((r) => (
        <Label key={r.name} x={r.at} y={0} anchor="middle" kind="label-medium">
          {r.name}
        </Label>
      ))}
      {people.map((m) => (
        <Label
          key={`${m.day}:${m.text}`}
          x={m.anchor === "start" ? m.x + 8 : m.x - 8}
          y={38}
          anchor={m.anchor}
          tone="text-primary"
        >
          {m.text}
        </Label>
      ))}
      {(narrow
        ? layout.grid.slice(-1)
        : [
            ...[...layout.grid].reverse(),
            0,
            ...(removed ? layout.grid.filter((v) => v * scale <= down) : []).map((v) => -v),
          ]
      ).map((v) => (
        <Label
          key={v}
          x={0}
          y={Math.round(top + zero - v * scale - (narrow ? 18 : 8))}
          tone="text-tertiary"
        >
          {axisWords(Math.abs(v))}
        </Label>
      ))}
      {marks
        .filter((m) => xDay(m.at) < width - 16)
        .map((m) => (
          <Label
            key={m.at}
            x={Math.round(xDay(m.at)) + 4}
            y={top + bottom + 8}
            tone="text-tertiary"
          >
            {m.text}
          </Label>
        ))}
      {cut && said ? (
        <g>
          <Label
            x={cutLeft ? cut.x - 10 : cut.x + 28}
            y={top + bottom - (narrow ? 48 : 56)}
            anchor={cutLeft ? "end" : "start"}
            kind="body-medium"
            tone="text-primary"
          >
            {said.title}
          </Label>
          {said.detail ? (
            <Label
              x={cutLeft ? cut.x - 10 : cut.x + 28}
              y={top + bottom - (narrow ? 28 : 36)}
              anchor={cutLeft ? "end" : "start"}
              kind="small"
            >
              {said.detail}
            </Label>
          ) : null}
        </g>
      ) : null}
      {tip ? (
        <path
          d={`M${f1(tip.x)} ${top}V${top + bottom}`}
          stroke={paint("text-primary")}
          pointerEvents="none"
        />
      ) : null}
    </Surface>
  );
}

function monthly(
  start: string,
  added: number[],
  removed: number[] | undefined,
  from: number,
  to: number,
  combine: "sum" | "max",
): (string | number)[][] {
  const out = new Map<string, [number, number]>();
  for (let d = from; d < to; d++) {
    const date = dayOf(start, d);
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    const [a, r] = out.get(key) ?? [0, 0];
    out.set(key, [
      combine === "max" ? Math.max(a, added[d] ?? 0) : a + (added[d] ?? 0),
      r + (removed?.[d] ?? 0),
    ]);
  }
  return [...out].map(([k, [a, r]]) => (removed ? [k, a, r] : [k, a]));
}
