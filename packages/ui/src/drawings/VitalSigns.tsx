import { useId, useMemo } from "react";
import { MONTHS } from "./format";
import { useArrival, usePointer, useWidth } from "./hooks";
import { clamp, paint } from "./math";
import { layoutSign } from "./signsLayout";
import { DataTable, Label, Ramp, Surface, type TipSpec } from "./surface";

export type Sign = {
  id: string;
  name: string;
  /** What is counted. */
  note: string;
  /** A point a month, the last one now; each counts the months up to it. */
  values: number[];
  /** The number now, as it is written. */
  value: string;
  /** "1,950 a year ago". */
  was?: string;
  /** The change is for the worse. */
  bad?: boolean;
  /** Drawn as steps, for a small count. */
  step?: boolean;
  /** How a point is written beside the pointer. */
  format?: (value: number) => string;
};

export type VitalSignsProps = {
  signs: Sign[];
  /** The month of the first point, as an ISO date. */
  start: string;
  label: string;
  active?: number | null;
  onHover?: (month: number | null) => void;
  onSelect?: (month: number) => void;
  still?: boolean;
  width?: number;
};

const STRIP = 58;
const ROW = STRIP + 24;
const YEAR = 12;

const monthName = (start: string, i: number): string => {
  const origin = new Date(Date.parse(start));
  const at = origin.getUTCMonth() + i;
  return `${MONTHS[at % 12]!.slice(0, 3)} ${origin.getUTCFullYear() + Math.floor(at / 12)}`;
};

/** The signs over four years on one time line, as a chart recorder writes them. */
export function VitalSigns({
  signs,
  start,
  label,
  active,
  onHover,
  onSelect,
  still,
  width: fallback = 1150,
}: VitalSignsProps) {
  const uid = useId();
  const [box, width] = useWidth(fallback);
  useArrival(box, still);
  const narrow = width < 700;
  const left = narrow ? 0 : 248;
  const right = narrow ? 96 : 340;
  const plot = Math.max(1, width - left - right - 6);
  const height = narrow ? ROW + 34 : ROW;
  const strip = useMemo(
    () =>
      signs.map((s) =>
        layoutSign(s.values, {
          width: plot,
          height: STRIP,
          ...(s.step ? { step: true } : {}),
        }),
      ),
    [signs, plot],
  );
  const n = signs.reduce((a, s) => Math.max(a, s.values.length), 0);
  const marks = Array.from({ length: n }, (_, i) => i).filter(
    (i) => (n - 1 - i) % YEAR === 0,
  );
  const x = (i: number) => (n > 1 ? (plot * i) / (n - 1) : 0);
  const pointer = usePointer<number>({
    active,
    onHover,
    onSelect,
    hit: (px) =>
      n ? clamp(Math.round(((px - left) / plot) * (n - 1)), 0, n - 1) : null,
    step: (current, key) => {
      if (current === null || key === "End") return n - 1;
      if (key === "Home") return 0;
      const by =
        key === "ArrowLeft" ? -1 : key === "ArrowRight" ? 1 : key === "ArrowUp" ? -YEAR : YEAR;
      return clamp(current + by, 0, n - 1);
    },
  });
  const month = pointer.current;
  const write = (s: Sign, v: number) => s.format?.(v) ?? String(v);
  const tip: TipSpec | null =
    month === null
      ? null
      : {
          x: left + x(month),
          y: 12,
          title: monthName(start, month),
          rows: signs.map((s) => ({
            name: s.name,
            value: write(s, s.values[month] ?? 0),
          })),
        };
  const total = signs.length * height;

  return (
    <Surface
      box={box}
      label={label}
      width={width}
      height={total + 20}
      pointer={pointer}
      tip={tip}
      table={
        <DataTable
          caption={label}
          columns={["Sign", "Now", "A year ago"]}
          rows={signs.map((s) => [s.name, s.value, s.was ?? "–"])}
        />
      }
    >
      {signs.map((s, k) => {
        const layout = strip[k]!;
        const top = k * height + (narrow ? 34 : 0);
        const now = s.values.length - 1;
        const then = now - YEAR;
        return (
          <g key={s.id}>
            <g transform={`translate(${left} ${top})`}>
              <defs>
                <Ramp
                  id={`${uid}a${k}`}
                  ramp="amount"
                  from={STRIP}
                  to={4}
                />
                <Ramp id={`${uid}e${k}`} ramp="crest" from={STRIP} to={4} />
              </defs>
              {marks.map((i) => (
                <path
                  key={i}
                  d={`M${x(i)} 0V${STRIP + 16}`}
                  stroke={paint("line-subtle")}
                />
              ))}
              <g data-rise={STRIP}>
                <path
                  d={layout.area}
                  fill={`url(#${uid}a${k})`}
                  fillOpacity={0.8}
                />
                <path
                  d={layout.line}
                  fill="none"
                  stroke={`url(#${uid}e${k})`}
                  strokeWidth={1.75}
                />
              </g>
              <path
                d={`M0 ${STRIP + 0.5}H${plot}`}
                stroke={paint("line-strong")}
              />
              {then >= 0 ? (
                <circle
                  cx={x(then)}
                  cy={layout.y(s.values[then]!)}
                  r={3.5}
                  fill={paint("surface-sheet")}
                  stroke={paint("text-primary")}
                  strokeWidth={1.5}
                />
              ) : null}
              {now >= 0 ? (
                <circle
                  cx={plot}
                  cy={layout.y(s.values[now]!)}
                  r={4}
                  fill={paint("text-primary")}
                  stroke={paint("surface-sheet")}
                  strokeWidth={1.5}
                />
              ) : null}
              {month !== null && s.values[month] !== undefined ? (
                <circle
                  cx={x(month)}
                  cy={layout.y(s.values[month])}
                  r={4}
                  fill={paint("text-primary")}
                />
              ) : null}
            </g>
            <Label
              x={0}
              y={narrow ? k * height + 2 : top + STRIP / 2 - 9}
              kind="body-medium"
              tone="text-primary"
            >
              {s.name}
            </Label>
            <Label
              x={0}
              y={narrow ? k * height + 20 : top + STRIP / 2 + 11}
              kind="small"
              tone="text-tertiary"
            >
              {s.note}
            </Label>
            <text
              x={left + plot + 6 + 32}
              y={top + STRIP / 2 + 10}
              className="type-figure-28 max-sm:type-figure-20"
              fill={paint("text-primary")}
            >
              {s.value}
            </text>
            {s.was && !narrow ? (
              <Label
                x={width}
                y={top + STRIP / 2 - 5}
                anchor="end"
                kind="body"
                tone={s.bad ? "text-watch" : "text-secondary"}
              >
                {s.was}
              </Label>
            ) : null}
            {k < signs.length - 1 ? (
              <path
                d={`M0 ${k * height + height - 0.5}H${width}`}
                stroke={paint("line-subtle")}
              />
            ) : null}
          </g>
        );
      })}
      {marks.map((i) => (
        <Label
          key={i}
          x={left + x(i)}
          y={total + 4}
          anchor={i === n - 1 ? "end" : "start"}
          tone="text-tertiary"
        >
          {i === n - 1 ? "Now" : monthName(start, i)}
        </Label>
      ))}
      {month !== null ? (
        <path
          d={`M${left + x(month)} 0V${total}`}
          stroke={paint("text-primary")}
          pointerEvents="none"
        />
      ) : null}
    </Surface>
  );
}
