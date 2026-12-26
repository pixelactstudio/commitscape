import { memo, useMemo } from "react";
import { dateMarks, dayName, dayOf, fit, MONTHS, num } from "./format";
import { useArrival, usePointer, useTween, useWidth } from "./hooks";
import { clamp, f1, paint, periodOf, sum, uprights } from "./math";
import { bands, layoutRiver, type RiverPerson } from "./riverLayout";
import { DataTable, Label, Surface, Words, type TipSpec } from "./surface";

export type RiverTarget = { person: string; day?: number };

export type RiverProps = {
  people: RiverPerson[];
  start: string;
  from?: number;
  to?: number;
  label: string;
  height?: number;
  labelWidth?: number;
  active?: RiverTarget | null;
  onHover?: (target: RiverTarget | null) => void;
  onSelect?: (target: RiverTarget) => void;
  /** Every day holds its week's or month's share: the whole of it is counted under the pointer. */
  period?: "week" | "month";
  still?: boolean;
  width?: number;
};

const Band = memo(function Band({
  path,
  line,
  fill,
  edge,
  dim,
}: {
  path: string;
  line: string;
  fill: string;
  edge: string;
  dim: boolean;
}) {
  return (
    <g
      style={{
        opacity: dim ? 0.3 : 1,
        transition: "opacity var(--move-quick)",
      }}
    >
      <path d={path} fill={paint(fill)} />
      <path d={line} fill="none" stroke={paint(edge)} opacity={0.5} />
    </g>
  );
});

const range = (a: Date, b: Date): string =>
  a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()} to ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}`
    : `${dayName(a)} to ${dayName(b)}`;

/** Who made the commits, as one river: the widest place is the busiest week. */
export function River({
  people,
  start,
  from: fromProp,
  to: toProp,
  label,
  height = 140,
  labelWidth = 110,
  active,
  onHover,
  onSelect,
  period,
  still,
  width: fallback = 810,
}: RiverProps) {
  const [box, width] = useWidth(fallback);
  const days = people.reduce((n, p) => Math.max(n, p.days.length), 0);
  const from = clamp(fromProp ?? 0, 0, Math.max(0, days - 1));
  const to = clamp(toProp ?? days, from, days);
  const [tFrom = from, tTo = to] = useTween([from, to], box);
  const named = useMemo(() => bands(people, from, to), [people, from, to]);
  const shownFrom = Math.round(tFrom);
  const shownTo = Math.round(tTo);
  const layout = useMemo(
    () => layoutRiver(named, { width, height, from: shownFrom, to: shownTo, labelWidth }),
    [named, width, height, shownFrom, shownTo, labelWidth],
  );
  useArrival(box, still);

  const ids = layout.bands.map((b) => b.id);
  const pointer = usePointer<RiverTarget>({
    active,
    onHover,
    onSelect,
    hit: (x, y) => {
      if (x > layout.plot) {
        const i = layout.labels.findIndex((l) => Math.abs(l - y) < 10);
        return i < 0 ? null : { person: ids[i]! };
      }
      const day = layout.day(x);
      return { person: ids[layout.band(day, y)]!, day };
    },
    step: (current, key) => {
      if (!ids.length) return null;
      if (!current) return { person: ids[0]!, day: to - 1 };
      let j = Math.max(0, ids.indexOf(current.person));
      let day = current.day ?? to - 1;
      if (key === "ArrowUp") j--;
      if (key === "ArrowDown") j++;
      const stride = period === "month" ? 30 : 7;
      if (key === "ArrowLeft") day -= stride;
      if (key === "ArrowRight") day += stride;
      if (key === "Home") day = from;
      if (key === "End") day = to - 1;
      return {
        person: ids[clamp(j, 0, ids.length - 1)]!,
        day: clamp(day, from, to - 1),
      };
    },
  });

  if (named.length === 0) return <Words title="No commits in this Window" height={height} />;
  if (named.length === 1)
    return (
      <Words
        title={`${named[0]!.you ? "You" : named[0]!.name} made every commit`}
        note="One band says nothing a sentence does not"
        height={height}
      />
    );

  const current = pointer.current;
  const hot = current ? ids.indexOf(current.person) : -1;
  const { plot, x } = layout;
  const marks = dateMarks(start, Math.round(tFrom), Math.round(tFrom) + layout.span, plot, 24);

  let tip: TipSpec | null = null;
  let cross = -1;
  if (hot >= 0 && current?.day !== undefined && current.day >= from) {
    const day = current.day;
    const [lo, hi] = period
      ? periodOf(start, day, period, from, to)
      : [Math.max(0, day - 3), day + 4];
    const week = (series: number[]) => sum(series.slice(lo, hi));
    const month = dayOf(start, day);
    const all = sum(named.map((p) => week(p.days)));
    const mine = week(named[hot]!.days);
    cross = x(day);
    let i = 0;
    while (i < layout.at.length - 1 && layout.at[i + 1]! <= day) i++;
    const b = layout.bands[hot]!;
    tip = {
      x: cross,
      y: (b.lo[i]! + b.hi[i]!) / 2,
      title: `${named[hot]!.name}, ${
        period === "month"
          ? `${MONTHS[month.getUTCMonth()]} ${month.getUTCFullYear()}`
          : range(dayOf(start, lo), dayOf(start, Math.max(lo, hi - 1)))
      }`,
      rows: [{ name: `${num(mine)} of ${num(all)} commits` }],
    };
  }

  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + 24}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Person", "Commits"]}
          rows={named.map((p) => [p.name, p.total])}
        />
      }
    >
      <path
        d={uprights(
          dateMarks(start, Math.round(tFrom), Math.round(tFrom) + layout.span, plot, 12).map((m) =>
            x(m.at),
          ),
          0,
          height + 4,
        )}
        stroke={paint("line-subtle")}
      />
      <g data-rise={height / 2}>
        {layout.bands.map((b, i) => (
          <Band
            key={b.id}
            path={b.path}
            line={b.line}
            fill={b.tone[0]}
            edge={b.tone[1]}
            dim={hot >= 0 && i !== hot}
          />
        ))}
      </g>
      {layout.bands.map((b, i) => (
        <g key={b.id}>
          <path
            d={`M${plot + 4} ${f1(b.end)}L${plot + 16} ${f1(layout.labels[i]!)}H${plot + 22}`}
            fill="none"
            stroke={paint("line-strong")}
          />
          <Label
            x={plot + 28}
            y={Math.round(layout.labels[i]!) - 8}
            kind="label-medium"
            tone={b.you ? "text-you" : "text-primary"}
          >
            {fit(b.name, labelWidth - 28)}
          </Label>
        </g>
      ))}
      {marks
        .filter((m) => x(m.at) < plot - 16)
        .map((m) => (
          <Label key={m.at} x={Math.round(x(m.at)) + 4} y={height + 8} tone="text-tertiary">
            {m.text}
          </Label>
        ))}
      {cross >= 0 ? (
        <path d={`M${f1(cross)} 0V${height}`} stroke={paint("text-primary")} pointerEvents="none" />
      ) : null}
    </Surface>
  );
}
