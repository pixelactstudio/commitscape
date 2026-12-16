import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { compact } from "../format";
import { useChartTip } from "../charts/tip";
import { fill, type Mark } from "./tones";

/** An element's width, measured before first paint and kept as it resizes; `fallback` is used on the server. */
export function useChartWidth<T extends HTMLElement>(
  fallback = 807,
): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setWidth(Math.max(120, Math.round(el.getBoundingClientRect().width)));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width];
}

/** The top of a scale that the tallest mark reaches 85–95% of, on round steps. */
export function niceMax(max: number, steps = 4): { top: number; ticks: number[] } {
  if (max <= 0) return { top: steps, ticks: Array.from({ length: steps + 1 }, (_, i) => i) };
  const raw = max / 0.9 / steps;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const top = step * steps;
  return { top, ticks: Array.from({ length: steps + 1 }, (_, i) => i * step) };
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** A month written out for a time axis: "Jan 2026" at a year's start, else "Feb". */
export function monthLabel(seconds: number, withYear = false): string {
  const d = new Date(seconds * 1000);
  const m = d.getUTCMonth();
  return m === 0 || withYear ? `${MONTHS[m]} ${d.getUTCFullYear()}` : (MONTHS[m] ?? "");
}

export type Bar = {
  at: number;
  value: number;
  tone?: Mark;
  parts?: { value: number; tone?: Mark; colour?: string }[];
  past?: boolean;
  compare?: number;
};

export type Annotation = {
  at: number;
  label: ReactNode;
  kind?: "pin" | "diamond" | "hollow";
  tone?: Mark;
};

/** Columns over time with the sheet's grid: horizontal lines only, a solid baseline, the scale in a left gutter and the months written out under the axis; `minPart` keeps every non-zero part of a stack at least that many pixels tall. */
export function TimeColumns({
  bars,
  height = 198,
  from,
  to,
  annotations = [],
  unit,
  label,
  gutter = 34,
  tip,
  cap,
  minPart = 0,
}: {
  bars: readonly Bar[];
  height?: number;
  from: number;
  to: number;
  annotations?: readonly Annotation[];
  unit?: string;
  label: string;
  gutter?: number;
  tip?: (bar: Bar, i: number) => ReactNode;
  cap?: number;
  minPart?: number;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const hover = useChartTip(bars.length, (i) => tip?.(bars[i] as Bar, i));
  const lane = annotations.length > 0 ? 22 : 0;
  const axis = 22;
  const plotH = height - axis - lane;
  const plotW = Math.max(40, width - gutter);
  const max = cap ?? Math.max(1, ...bars.map((b) => Math.max(b.value, b.compare ?? 0)));
  const { top, ticks } = niceMax(max);
  const span = Math.max(1, to - from);
  const x = (t: number) => gutter + ((t - from) / span) * plotW;
  const slot = bars.length > 0 ? plotW / bars.length : plotW;
  const barW = Math.max(1.5, Math.min(28, slot * 0.72));
  const y = (v: number) => lane + plotH - (Math.min(v, top) / top) * plotH;
  const months: number[] = [];
  const start = new Date(from * 1000);
  for (
    let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    d.getTime() / 1000 < to;
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
  )
    months.push(d.getTime() / 1000);
  const every = Math.max(1, Math.ceil((months.length * 56) / plotW));
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role={tip ? "group" : "img"}
        aria-label={tip ? `${label}. Use the arrow keys to read each bar.` : label}
        className={tip ? "focus-ring block overflow-visible rounded-sm" : "block overflow-visible"}
        {...(tip ? hover.chart : {})}
      >
        {tip && hover.at !== null && (
          <rect
            x={x((bars[hover.at] as Bar).at)}
            y={lane}
            width={slot}
            height={plotH}
            rx={3}
            fill="var(--color-bg-hover)"
          />
        )}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={gutter}
              x2={width}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 0 ? "var(--chart-axis)" : "var(--chart-grid)"}
            />
            <text
              x={gutter - 8}
              y={y(t) + 3.5}
              textAnchor="end"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {t === 0 ? "0" : `${compact(t)}${unit ?? ""}`}
            </text>
          </g>
        ))}
        {bars.map((b, i) => {
          const cx = x(b.at) + slot / 2;
          const left = cx - barW / 2;
          const nodes: ReactNode[] = [];
          if (b.compare !== undefined && b.compare > 0)
            nodes.push(
              <rect
                key="c"
                x={left - 1.5}
                width={barW + 3}
                y={y(b.compare)}
                height={y(0) - y(b.compare)}
                rx={2}
                fill="var(--data-past-soft)"
              />,
            );
          if (b.parts && b.parts.length > 0) {
            let base = 0;
            let floor = y(0);
            b.parts.forEach((p, j) => {
              if (p.value <= 0) return;
              const h = Math.max(minPart, y(base) - y(base + p.value));
              nodes.push(
                <rect
                  key={j}
                  x={left}
                  width={barW}
                  y={floor - h}
                  height={Math.max(0.5, h - (base > 0 ? 1.5 : 0))}
                  rx={1.5}
                  fill={p.colour ?? fill(p.tone ?? "mist")}
                />,
              );
              floor -= h;
              base += p.value;
            });
          } else if (b.value > 0) {
            nodes.push(
              <rect
                key="v"
                x={left}
                width={barW}
                y={y(b.value)}
                height={Math.max(1, y(0) - y(b.value))}
                rx={Math.min(2.5, barW / 3)}
                fill={b.past ? "var(--data-past)" : fill(b.tone ?? "brand")}
              />,
            );
          }
          if (b.value > top && b.parts === undefined)
            nodes.push(
              <text
                key="cut"
                x={cx}
                y={lane + 9}
                textAnchor="middle"
                className="t-tick"
                fontWeight={500}
                fill="var(--color-text-secondary)"
              >
                {compact(b.value)}
              </text>,
            );
          return (
            <g key={i}>
              {nodes}
              {tip && (
                <rect
                  x={x(b.at)}
                  y={lane}
                  width={slot}
                  height={plotH}
                  fill="transparent"
                  {...hover.mark(i)}
                />
              )}
            </g>
          );
        })}
        {months.map((m, i) =>
          i % every === 0 ? (
            <g key={m}>
              <line x1={x(m)} x2={x(m)} y1={y(0)} y2={y(0) + 4} stroke="var(--chart-axis)" />
              <text x={x(m) + 4} y={y(0) + 15} className="t-tick" fill="var(--chart-tick)">
                {monthLabel(m, i === 0)}
              </text>
            </g>
          ) : null,
        )}
        {annotations.map((a, i) => {
          const ax = x(a.at);
          if (ax < gutter || ax > width) return null;
          return (
            <g key={i}>
              <line
                x1={ax}
                x2={ax}
                y1={lane - 4}
                y2={y(0)}
                stroke="var(--chart-axis)"
                strokeDasharray="1.5 2.5"
              />
              {a.kind === "pin" ? (
                <g>
                  <circle
                    cx={ax}
                    cy={lane - 12}
                    r={8.5}
                    fill="var(--color-bg-page)"
                    stroke="var(--color-text-primary)"
                    strokeWidth={1.25}
                  />
                  <text
                    x={ax}
                    y={lane - 8.5}
                    textAnchor="middle"
                    className="t-tick"
                    fontWeight={600}
                    fill="var(--color-text-primary)"
                  >
                    {a.label}
                  </text>
                </g>
              ) : (
                <rect
                  x={ax - 4}
                  y={lane - 16}
                  width={8}
                  height={8}
                  rx={1.5}
                  transform={`rotate(45 ${ax} ${lane - 12})`}
                  fill={a.kind === "hollow" ? "var(--color-bg-page)" : fill(a.tone ?? "violet")}
                  stroke={fill(a.tone ?? "violet")}
                  strokeWidth={a.kind === "hollow" ? 1.5 : 0}
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** The count a heat map's brightest swatch starts at: the 95th percentile of the cells with work, so one outlier does not dim every other cell. */
export function heatCap(values: readonly number[]): number {
  const on = values.filter((v) => v > 0).sort((a, b) => a - b);
  return on[Math.min(on.length - 1, Math.floor(on.length * 0.95))] ?? 1;
}

/** A heat cell's fill for a value on a 0–5 scale against the busiest. */
export function heatFill(value: number, max: number): string {
  if (value <= 0 || max <= 0) return "var(--heat-0)";
  const step = Math.min(5, Math.max(1, Math.ceil((value / max) * 5)));
  return `var(--heat-${step})`;
}

/** The scale of a heat map: five swatches between its real lowest and highest numbers. */
export function HeatScale({ low, high }: { low: ReactNode; high: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 t-small text-ink-3">
      {low}
      {[1, 2, 3, 4, 5].map((s) => (
        <span
          key={s}
          aria-hidden
          className="size-2.5 rounded-[2px]"
          style={{ background: `var(--heat-${s})` }}
        />
      ))}
      {high}
    </span>
  );
}
