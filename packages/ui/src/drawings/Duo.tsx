import { useId, useMemo } from "react";
import {
  circleUnit,
  inShape,
  isleUnit,
  layoutIsle,
  layoutLayers,
  layoutPile,
  layoutWaits,
  layoutWeeks,
  packCircles,
  shapePath,
  WAIT_FROM,
  WAIT_TO,
  type PileRelease,
} from "./duoLayout";
import { count, dateMarks, dayName, dayOf, hours, MONTHS, num, textWidth } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, f1, paint, sum, uprights } from "./math";
import { DataTable, Label, Ramp, Surface, Words, type TipSpec } from "./surface";

const AXIS = 28;

const isoDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

const percent = (share: number) => `${Math.round(share * 100)}%`;

const stepped = (current: number | null, key: string, n: number) => {
  if (current === null || key === "Home") return key === "End" ? n - 1 : 0;
  if (key === "End") return n - 1;
  const by = key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1;
  return clamp(current + by, 0, n - 1);
};

/** Commits over time on a scale shared with its neighbours: one value a week, or a month. */
export function WeekHill({
  values,
  from,
  step = "week",
  max,
  height = 120,
  note,
  label,
  width: fallback = 412,
}: {
  values: readonly number[];
  from: number;
  step?: "week" | "month";
  max: number;
  height?: number;
  note?: string;
  label: string;
  width?: number;
}) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box);
  const head = note ? 22 : 8;
  const layout = useMemo(
    () => layoutWeeks(values, { width, height, max, head }),
    [values, width, height, max, head],
  );
  const start = isoDay(from);
  const perStep = step === "week" ? 7 : 30.44;
  const days = Math.round(values.length * perStep);
  const x = (day: number) => layout.x(day / perStep);
  const marks = dateMarks(start, 0, days, width, 36, 12);
  const first = new Date(Date.parse(start)).getUTCFullYear();
  const years =
    !marks.length || x(marks[0]!.at) > 44 ? [{ at: 0, text: String(first) }, ...marks] : marks;
  const name = (i: number) => {
    const d = dayOf(start, Math.round(i * perStep));
    return step === "week"
      ? `Week of ${dayName(d, true)}`
      : `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  };
  const pointer = usePointer<number>({
    hit: (px) => clamp(Math.round((px / width) * (values.length - 1)), 0, values.length - 1),
    step: (current, key) => stepped(current, key, values.length),
  });
  const hot = pointer.current;
  const tip: TipSpec | null =
    hot === null
      ? null
      : {
          x: layout.x(hot),
          y: layout.top,
          title: name(hot),
          rows: [{ name: "Commits", value: num(values[hot] ?? 0) }],
          above: true,
        };
  if (!values.some(Boolean)) return <Words title="No commits in this time" height={height} />;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + AXIS}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={[step === "week" ? "Week" : "Month", "Commits"]}
          rows={values.map((v, i) => [name(i), v])}
        />
      }
    >
      <defs>
        <Ramp id={`${uid}a`} ramp="amount" from={height} to={8} />
        <Ramp id={`${uid}e`} ramp="crest" from={height} to={8} />
      </defs>
      <path
        d={uprights(
          marks.map((m) => x(m.at)),
          0,
          height,
        )}
        stroke={paint("line-subtle")}
      />
      <g data-rise={height}>
        <path d={layout.area} fill={`url(#${uid}a)`} />
        <path d={layout.line} fill="none" stroke={`url(#${uid}e)`} strokeWidth={1.5} />
      </g>
      <path d={`M0 ${height + 0.5}H${width}`} stroke={paint("line-strong")} />
      {hot !== null ? (
        <path d={`M${f1(layout.x(hot))} 0V${height}`} stroke={paint("line-control")} />
      ) : null}
      {note ? (
        <Label x={0} y={0} tone="text-secondary">
          {note}
        </Label>
      ) : null}
      {years
        .filter((m) => x(m.at) + 34 <= width)
        .map((m) => (
          <Label key={m.at} x={Math.round(x(m.at)) + 4} y={height + 12} tone="text-tertiary">
            {m.text}
          </Label>
        ))}
    </Surface>
  );
}

export type CirclePerson = {
  name: string;
  commits: number;
  held: boolean;
  you: boolean;
};

/** A circle a person, as large as their commits, on a scale shared with its neighbours. */
export function PeopleCircles({
  people,
  peers,
  height = 168,
  trim = false,
  label,
  width: fallback = 412,
}: {
  people: readonly CirclePerson[];
  /** The commits of every side's people, so that all are drawn to one scale. */
  peers: readonly (readonly number[])[];
  /** The box the scale is set by. */
  height?: number;
  /** Makes the drawing only as high as its circles. */
  trim?: boolean;
  label: string;
  width?: number;
}) {
  const [box, width] = useWidth(fallback);
  const { circles, drawn } = useMemo(() => {
    const unit = Math.min(
      ...peers.filter((p) => p.length).map((p) => circleUnit(p, { width, height })),
    );
    const packed = packCircles(
      people.map((p) => p.commits),
      { width, height, unit: Number.isFinite(unit) ? unit : 1, all: true },
    );
    if (!trim || !packed.length) return { circles: packed, drawn: height };
    const top = Math.min(...packed.map((c) => c.y - c.r));
    const bottom = Math.max(...packed.map((c) => c.y + c.r));
    return {
      circles: packed.map((c) => ({ ...c, y: c.y - top + 2 })),
      drawn: Math.ceil(bottom - top) + 4,
    };
  }, [people, peers, width, height, trim]);
  const pointer = usePointer<number>({
    hit: (x, y) => circles.findIndex((c) => Math.hypot(c.x - x, c.y - y) <= c.r + 1),
    step: (current, key) => stepped(current, key, circles.length),
  });
  const at =
    pointer.current !== null && pointer.current >= 0 ? circles[pointer.current] : undefined;
  const hot = at ? people[at.index] : undefined;
  const tip: TipSpec | null =
    at && hot
      ? {
          x: at.x,
          y: at.y - at.r,
          title: hot.you ? `${hot.name} (you)` : hot.name,
          rows: [{ name: count(hot.commits, "commit") }],
          above: true,
        }
      : null;
  if (!people.length) return <Words title="No commits by a person" height={height} />;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={drawn}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Person", "Commits"]}
          rows={people.map((p) => [p.you ? `${p.name} (you)` : p.name, p.commits])}
        />
      }
    >
      {circles.map((c, i) => {
        const person = people[c.index]!;
        return (
          <circle
            key={c.index}
            cx={f1(c.x)}
            cy={f1(c.y)}
            r={f1(c.r)}
            fill={paint(person.you ? "data-you" : person.held ? "data-amount-6" : "data-amount-4")}
            stroke={pointer.current === i ? paint("text-primary") : undefined}
            strokeWidth={2}
          />
        );
      })}
      {circles.map((c) =>
        people[c.index]!.you && c.r >= 14 ? (
          <Label
            key={c.index}
            x={c.x}
            y={c.y - 8}
            anchor="middle"
            kind="label-medium"
            tone="text-inverse"
          >
            You
          </Label>
        ) : null,
      )}
    </Surface>
  );
}

type Isle = ReturnType<typeof layoutIsle>;

function trimmed(whole: Isle): { shape: Isle; drawn: number } {
  const ys = [...whole.flat, ...whole.side, ...whole.top].map(([, y]) => y);
  const off = Math.min(...ys) - 6;
  const move = (points: Isle["flat"]) => points.map(([x, y]) => [x, y - off] as const);
  return {
    shape: {
      flat: move(whole.flat),
      side: move(whole.side),
      top: move(whole.top),
      middle: move(whole.middle),
      core: move(whole.core),
      centre: [whole.centre[0], whole.centre[1] - off],
    },
    drawn: Math.ceil(Math.max(...ys) - off) + 6,
  };
}

/** The code as a piece of land, as large as its lines; the part nobody Active looks after lies flat and grey. */
export function CodeIsle({
  lines,
  unowned,
  seed,
  peers,
  lean = 0.5,
  height = 184,
  trim = false,
  label,
  width: fallback = 412,
}: {
  lines: number;
  /** The share of the lines with no Active main owner, or null when not known. */
  unowned: number | null;
  seed: number;
  /** Every side's lines and seed, so that all are drawn to one scale. */
  peers: readonly { lines: number; seed: number }[];
  /** Where the middle stands, as a share of the width. */
  lean?: number;
  /** The box the scale is set by. */
  height?: number;
  /** Makes the drawing only as high as its land. */
  trim?: boolean;
  label: string;
  width?: number;
}) {
  const [box, width] = useWidth(fallback);
  const { shape, drawn } = useMemo(() => {
    const unit = Math.min(...peers.map((p) => isleUnit(p.lines, { width, height, seed: p.seed })));
    const whole = layoutIsle(lines, unowned, { width, height, unit, seed, cx: width * lean });
    return trim ? trimmed(whole) : { shape: whole, drawn: height };
  }, [lines, unowned, seed, peers, lean, width, height, trim]);
  const parts = [
    ...(shape.top.length ? (["held"] as const) : []),
    ...(shape.flat.length ? (["flat"] as const) : []),
  ];
  const pointer = usePointer<"held" | "flat">({
    hit: (x, y) =>
      inShape(shape.flat, x, y)
        ? "flat"
        : inShape(shape.top, x, y) || inShape(shape.side, x, y)
          ? "held"
          : null,
    step: (current) =>
      parts[(current === null ? 0 : parts.indexOf(current) + 1) % parts.length] ?? null,
  });
  const gone = unowned ?? 0;
  const hot = pointer.current;
  const tip: TipSpec | null = hot
    ? {
        x: shape.centre[0],
        y: shape.centre[1] - 20,
        title: hot === "flat" ? "No Active owner" : "Looked after",
        rows: [
          {
            name:
              unowned === null
                ? `${num(lines)} lines`
                : `${num(lines * (hot === "flat" ? gone : 1 - gone))} lines`,
            value: unowned === null ? undefined : percent(hot === "flat" ? gone : 1 - gone),
          },
        ],
        above: true,
      }
    : null;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={drawn}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Part", "Lines"]}
          rows={
            unowned === null
              ? [["All lines", lines]]
              : [
                  ["Looked after", Math.round(lines * (1 - gone))],
                  ["No Active owner", Math.round(lines * gone)],
                ]
          }
        />
      }
    >
      {shape.flat.length ? (
        <path
          d={shapePath(shape.flat)}
          fill={paint("data-ground")}
          stroke={paint(hot === "flat" ? "text-primary" : "line-control")}
          strokeLinejoin="round"
        />
      ) : null}
      {shape.side.length ? (
        <>
          <path d={shapePath(shape.side)} fill={paint("data-amount-5")} />
          <path d={shapePath(shape.side)} fill={paint("data-shade-far")} />
          <path
            d={shapePath(shape.top)}
            fill={paint("data-amount-5")}
            stroke={hot === "held" ? paint("text-primary") : undefined}
          />
          <path d={shapePath(shape.middle)} fill={paint("data-amount-6")} />
          <path d={shapePath(shape.core)} fill={paint("data-amount-7")} />
        </>
      ) : null}
    </Surface>
  );
}

const LAYER_TONES = [
  "data-amount-7",
  "data-amount-6",
  "data-amount-5",
  "data-amount-4",
  "data-old-1",
  "data-old-2",
  "data-old-3",
] as const;

/** The code cut open: a layer a year, the newest on top, each as thick as its share of the lines. */
export function AgeLayers({
  bins,
  height = 150,
  labelWidth = 92,
  label,
  width: fallback = 412,
}: {
  /** The newest first; seven at most. */
  bins: readonly { name: string; lines: number }[];
  height?: number;
  labelWidth?: number;
  label: string;
  width?: number;
}) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  const plot = Math.max(1, width - labelWidth);
  const cut = useMemo(
    () =>
      layoutLayers(
        bins.map((b) => b.lines),
        { width: plot, height },
      ),
    [bins, plot, height],
  );
  const total = sum(bins.map((b) => b.lines));
  const pointer = usePointer<number>({
    hit: (_, y) => {
      const i = cut.cuts.findIndex((c) => c > y) - 1;
      return i >= 0 && i < bins.length ? i : null;
    },
    step: (current, key) => stepped(current, key, bins.length),
  });
  const hot = pointer.current;
  const tip: TipSpec | null =
    hot === null || !bins[hot]
      ? null
      : {
          x: labelWidth + plot / 2,
          y: cut.centres[hot]!,
          title: bins[hot].name,
          rows: [
            {
              name: `${num(bins[hot].lines)} lines`,
              value: percent(bins[hot].lines / Math.max(1, total)),
            },
          ],
          above: true,
        };
  let last = -99;
  const named = bins.map((b, i) => {
    const at = cut.centres[i]!;
    if (!b.lines || at - last < 14) return false;
    last = at;
    return true;
  });
  if (!total) return <Words title="Lines are not counted" height={height} />;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Written", "Lines"]}
          rows={bins.map((b) => [b.name, b.lines])}
        />
      }
    >
      <clipPath id={`${uid}c`}>
        <rect x={0} y={0} width={plot} height={height} />
      </clipPath>
      <g transform={`translate(${labelWidth} 0)`}>
        <g clipPath={`url(#${uid}c)`}>
          {cut.layers.map((d, i) => (
            <path
              key={bins[i]!.name}
              d={d}
              fill={paint(LAYER_TONES[i] ?? "data-old-3")}
              opacity={hot === null || hot === i ? 1 : 0.55}
            />
          ))}
        </g>
      </g>
      {bins.map((b, i) =>
        named[i] ? (
          <Label
            key={b.name}
            x={0}
            y={Math.round(cut.centres[i]! - 8)}
            tone={i < 4 ? "text-secondary" : "text-tertiary"}
          >
            {b.name}
          </Label>
        ) : null,
      )}
    </Surface>
  );
}

const STOPS = [
  [3600, "1 hour"],
  [86_400, "1 day"],
  [604_800, "1 week"],
] as const;

/** How long the first review took, over the same axis of time on both sides; the line is the median. */
export function WaitSpread({
  density,
  waits,
  median,
  withinDay,
  max,
  height = 120,
  compact = false,
  label,
  width: fallback = 412,
}: {
  density: readonly number[];
  /** Every first review's wait in seconds, ascending. */
  waits: readonly number[];
  median: number;
  withinDay: number | null;
  max: number;
  height?: number;
  /** Leaves out the words over the median, on a phone. */
  compact?: boolean;
  label: string;
  width?: number;
}) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box);
  const layout = useMemo(
    () => layoutWaits(density, median, { width, height, max }),
    [density, median, width, height, max],
  );
  const half = `half by ${hours(median / 3600)}`;
  const over =
    withinDay === null
      ? null
      : `${percent(1 - withinDay)} ${compact ? "over" : "waited over"} a day`;
  const halfWidth = textWidth(half, 7);
  const overStart = width - (over ? textWidth(over, 6.6) : 0);
  const left = layout.median - 8 - halfWidth >= 0;
  const halfAt = left ? layout.median - 8 : layout.median + 8;
  const halfEnd = left ? layout.median - 8 : layout.median + 8 + halfWidth;
  const crowded = halfEnd + 6 > overStart;
  const struck = layout.median > overStart - 6;
  const under = (seconds: number) =>
    waits.length ? waits.filter((w) => w <= seconds).length / waits.length : 0;
  const stops = [3600, 14_400, 86_400, 259_200, 604_800];
  const pointer = usePointer<number>({
    hit: (px) => {
      const at = stops.map((s) => Math.abs(layout.x(s) - px));
      return at.indexOf(Math.min(...at));
    },
    step: (current, key) => stepped(current, key, stops.length),
  });
  const hot = pointer.current === null ? null : (stops[pointer.current] ?? null);
  const tip: TipSpec | null =
    hot === null
      ? null
      : {
          x: layout.x(hot),
          y: 30,
          title: `Within ${hours(hot / 3600)}`,
          rows: [{ name: "Had a first review", value: percent(under(hot)) }],
          above: true,
        };
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + AXIS}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Within", "Had a first review"]}
          rows={stops.map((s) => [hours(s / 3600), percent(under(s))])}
        />
      }
    >
      <defs>
        <Ramp id={`${uid}a`} ramp="amount" from={height} to={18} />
      </defs>
      <path
        d={uprights(
          STOPS.map(([s]) => layout.x(s)),
          0,
          height,
        )}
        stroke={paint("line-subtle")}
      />
      <g data-rise={height}>
        <path d={layout.area} fill={`url(#${uid}a)`} />
        <path d={layout.curve} fill="none" stroke={paint("data-amount-6")} strokeWidth={1.5} />
      </g>
      <path
        d={`M${f1(layout.median)} 4V${height}`}
        stroke={paint("text-primary")}
        strokeWidth={2}
      />
      <path d={`M0 ${height + 0.5}H${width}`} stroke={paint("line-strong")} />
      {compact ? null : (
        <Label
          x={Math.round(halfAt)}
          y={2}
          anchor={left ? "end" : "start"}
          kind="small-medium"
          tone="text-primary"
        >
          {half}
        </Label>
      )}
      {over ? (
        <Label
          x={struck ? Math.round(layout.median - 8) : width}
          y={crowded && !compact ? 20 : 2}
          anchor="end"
          kind="small"
        >
          {over}
        </Label>
      ) : null}
      {STOPS.filter(([s]) => s / 3600 > WAIT_FROM && s / 3600 <= WAIT_TO).map(([s, text]) => (
        <Label
          key={s}
          x={Math.round(Math.min(layout.x(s) + 4, width - textWidth(text, 6)))}
          y={height + 12}
          tone="text-tertiary"
        >
          {text}
        </Label>
      ))}
    </Surface>
  );
}

/** Commits that wait, rising until a release takes them, on a scale shared with its neighbours. */
export function ReleasePile({
  waiting,
  releases,
  firstDay,
  max,
  height = 120,
  label,
  width: fallback = 412,
}: {
  waiting: readonly number[];
  releases: readonly PileRelease[];
  firstDay: number;
  max: number;
  height?: number;
  label: string;
  width?: number;
}) {
  const [box, width] = useWidth(fallback);
  useArrival(box);
  const layout = useMemo(
    () => layoutPile(waiting, releases, firstDay, { width, height, max }),
    [waiting, releases, firstDay, width, height, max],
  );
  const start = isoDay(firstDay * 86_400);
  const marks = dateMarks(start, 0, waiting.length, width, 40, 2);
  const pointer = usePointer<number>({
    hit: (px) => {
      if (!layout.releases.length) return null;
      const at = layout.releases.map((r) => Math.abs(r.x - px));
      return at.indexOf(Math.min(...at));
    },
    step: (current, key) =>
      layout.releases.length ? stepped(current, key, layout.releases.length) : null,
  });
  const hot = pointer.current === null ? undefined : layout.releases[pointer.current];
  const tip: TipSpec | null = hot
    ? {
        x: hot.x,
        y: hot.y,
        title: hot.name,
        rows: [
          { name: dayName(dayOf(start, hot.day), true) },
          { name: `${count(hot.waited, "commit")} waited` },
        ],
        above: true,
      }
    : null;
  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={height + AXIS}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Release", "Commits that waited"]}
          rows={layout.releases.map((r) => [r.name, r.waited])}
        />
      }
    >
      <g data-rise={height}>
        <path d={layout.area} fill={paint("data-amount-2")} />
        <path
          d={layout.line}
          fill="none"
          stroke={paint("data-amount-5")}
          strokeWidth={1.25}
          strokeLinejoin="round"
        />
        <path d={layout.stems} stroke={paint("data-amount-7")} strokeWidth={2} />
      </g>
      {hot ? <circle cx={f1(hot.x)} cy={f1(hot.y)} r={4} fill={paint("text-primary")} /> : null}
      <path d={`M0 ${height + 0.5}H${width}`} stroke={paint("line-strong")} />
      {marks
        .filter((m) => layout.x(m.at) + 30 <= width)
        .map((m) => (
          <Label key={m.at} x={Math.round(layout.x(m.at)) + 4} y={height + 12} tone="text-tertiary">
            {m.text}
          </Label>
        ))}
    </Surface>
  );
}
