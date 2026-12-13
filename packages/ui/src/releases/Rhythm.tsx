import type { ReleaseRow } from "@commitscape/data";
import { monthLabel, niceMax, useChartWidth } from "../sheet/chart";
import { fill } from "../sheet/tones";
import { compact, grouped } from "../format";
import { filled, stepOf, stepTone } from "./model";

export type Measure = "commits" | "people";

/** Release rhythm: each release of the span as a lollipop on the day it shipped, as tall as the commits (or people) it brought; majors and minors named, patches small, a typical release dashed across, and the work still waiting at the right edge. */
export function Rhythm({
  tags,
  from,
  to,
  measure,
  waiting,
  height = 276,
  onPick,
}: {
  tags: readonly ReleaseRow[];
  from: number;
  to: number;
  measure: Measure;
  waiting: number;
  height?: number;
  onPick: (tag: string) => void;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const gutter = 34;
  const right = 72;
  const top = 46;
  const axis = 24;
  const base = height - axis;
  const value = (t: ReleaseRow) => (measure === "people" ? t.people : t.commits);
  const values = tags.map(value);
  const sorted = [...values].sort((a, b) => a - b);
  const typical = sorted.length > 0 ? (sorted[Math.floor((sorted.length - 1) / 2)] ?? 0) : null;
  const { top: max, ticks } = niceMax(Math.max(1, ...values, measure === "commits" ? waiting : 0));
  const plotW = Math.max(60, width - gutter - right);
  const x = (t: number) => gutter + 10 + ((t - from) / Math.max(1, to - from)) * (plotW - 10);
  const y = (v: number) => base - (v / max) * (base - top);
  const months: number[] = [];
  const start = new Date(from * 1000);
  for (
    let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    d.getTime() / 1000 < to;
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
  )
    months.push(d.getTime() / 1000);
  const every = Math.max(1, Math.ceil((months.length * 52) / plotW));
  const unit = measure === "people" ? "people" : "commits";
  const named = new Set<string>();
  tags.reduce((last, t) => {
    const cx = x(t.time);
    if (filled(stepOf(t)) && cx - last > 64) {
      named.add(t.name);
      return cx;
    }
    return last;
  }, -Infinity);
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`Every release of the last 12 months on the day it shipped, as tall as the ${unit} it brought`}
        className="block overflow-visible"
      >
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
              {compact(t)}
            </text>
          </g>
        ))}
        {typical !== null && tags.length > 1 && (
          <g>
            <line
              x1={gutter}
              x2={width}
              y1={y(typical)}
              y2={y(typical)}
              stroke="var(--color-text-disabled)"
              strokeDasharray="3 4"
            />
            <text
              x={gutter + 4}
              y={y(typical) - 6}
              className="t-tick"
              fill="var(--color-text-tertiary)"
            >
              a typical release, {grouped(typical)} {unit}
            </text>
          </g>
        )}
        {months.map((m, i) =>
          i % every === 0 ? (
            <g key={m}>
              <line x1={x(m)} x2={x(m)} y1={base} y2={base + 4} stroke="var(--chart-axis)" />
              <text x={x(m) + 3} y={base + 16} className="t-tick" fill="var(--chart-tick)">
                {monthLabel(m)}
              </text>
            </g>
          ) : null,
        )}
        {tags.map((t) => {
          const step = stepOf(t);
          const big = filled(step);
          const cx = x(t.time);
          const cy = y(value(t));
          const colour = fill(stepTone(step));
          const labelled = named.has(t.name);
          return (
            <g key={t.name} className="cursor-pointer" onClick={() => onPick(t.name)}>
              <title>{`${t.name}: ${grouped(value(t))} ${unit}`}</title>
              <line
                x1={cx}
                x2={cx}
                y1={base}
                y2={cy + (big ? 6 : 4)}
                stroke={colour}
                strokeWidth={big ? 2 : 1.5}
              />
              <circle
                cx={cx}
                cy={cy}
                r={big ? 6 : 4}
                fill={colour}
                stroke="var(--color-bg-page)"
                strokeWidth={1.5}
              />
              {labelled && (
                <>
                  <text
                    x={cx}
                    y={cy - 13}
                    textAnchor="middle"
                    fontSize={11.5}
                    fontWeight={600}
                    fill="var(--color-text-primary)"
                  >
                    {t.name}
                  </text>
                  <text
                    x={cx}
                    y={cy - 27}
                    textAnchor="middle"
                    className="t-tick"
                    fill="var(--color-text-tertiary)"
                  >
                    {grouped(value(t))} {unit}
                  </text>
                </>
              )}
              <rect
                x={cx - 8}
                y={Math.min(cy - 8, base - 16)}
                width={16}
                height={base - Math.min(cy - 8, base - 16)}
                fill="transparent"
              />
            </g>
          );
        })}
        {measure === "commits" && waiting > 0 && (
          <g>
            <line
              x1={x(to)}
              x2={x(to)}
              y1={base}
              y2={y(waiting) + 4}
              stroke="var(--color-text-secondary)"
              strokeWidth={1.5}
              strokeDasharray="2 2"
            />
            <circle
              cx={x(to)}
              cy={y(waiting)}
              r={4}
              fill="var(--color-bg-page)"
              stroke="var(--color-text-secondary)"
              strokeWidth={1.5}
              strokeDasharray="2 1.5"
            />
            <text
              x={x(to) + 9}
              y={y(waiting) + 4}
              className="t-tick"
              fontWeight={500}
              fill="var(--color-text-secondary)"
            >
              {grouped(waiting)} waiting
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
