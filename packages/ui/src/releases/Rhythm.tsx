import { useRef, useState } from "react";
import type { ReleaseRow } from "@commitscape/data";
import { monthLabel, niceMax, useChartWidth } from "../sheet/chart";
import { fill } from "../sheet/tones";
import { compact, date, grouped } from "../format";
import { filled, stepOf, stepTone, STEP_WORDS } from "./model";
import { sevenKinds } from "../story/kinds";
import { Tooltip } from "../charts/Tip";
import { useChartTip } from "../charts/tip";

export type Measure = "commits" | "people";

const DAY = 86_400;

/** What each release brought: a column on the day it shipped, as tall as its commits and split by the seven Commit Kinds (or as tall as its people); majors and minors named over a diamond, patches under a ring, a typical release dashed across and the Unreleased work dashed at today. Dragging across the chart picks a span to zoom to. */
export function Rhythm({
  tags,
  from,
  to,
  measure,
  waiting,
  height = 252,
  onPick,
  onZoom,
}: {
  tags: readonly ReleaseRow[];
  from: number;
  to: number;
  measure: Measure;
  waiting: number;
  height?: number;
  onPick: (tag: string) => void;
  onZoom?: (from: number, to: number) => void;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const gutter = 34;
  const right = 16;
  const top = 40;
  const axis = 22;
  const base = height - axis;
  const value = (t: ReleaseRow) => (measure === "people" ? t.people : t.commits);
  const shown = [...tags]
    .filter((t) => t.time >= from && t.time <= to)
    .sort((a, b) => a.time - b.time);
  const values = shown.map(value);
  const sorted = [...values].sort((a, b) => a - b);
  const typical = sorted.length > 0 ? (sorted[Math.floor((sorted.length - 1) / 2)] ?? 0) : null;
  const { top: max, ticks } = niceMax(Math.max(1, ...values, measure === "commits" ? waiting : 0));
  const plotW = Math.max(60, width - gutter - right);
  const x = (t: number) => gutter + 10 + ((t - from) / Math.max(1, to - from)) * (plotW - 20);
  const y = (v: number) => base - (v / max) * (base - top);
  const bw = Math.max(5, Math.min(18, (plotW / Math.max(1, shown.length + 1)) * 0.55));
  const months: number[] = [];
  const start = new Date(from * 1000);
  for (
    let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    d.getTime() / 1000 < to;
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))
  )
    months.push(d.getTime() / 1000);
  const every = Math.max(1, Math.ceil((months.length * 46) / plotW));
  const unit = measure === "people" ? "people" : "commits";
  const named = new Set<string>();
  shown.reduce((last, t) => {
    const cx = x(t.time);
    if (filled(stepOf(t)) && cx - last > 56) {
      named.add(t.name);
      return cx;
    }
    return last;
  }, -Infinity);
  const tip = useChartTip(
    shown.length,
    (i) => {
      const t = shown[i];
      if (!t) return null;
      const step = stepOf(t);
      const kinds = sevenKinds(t.kinds).filter((k) => k.commits > 0);
      return (
        <Tooltip
          title={`${t.name} · ${date(t.time)}`}
          rows={[
            {
              label: STEP_WORDS[step],
              value: `${grouped(t.commits)} commits`,
              tone: stepTone(step),
              shape: filled(step) ? "diamond" : "ring",
            },
            ...(measure === "commits"
              ? kinds.slice(0, 5).map((k) => ({
                  label: k.word,
                  value: grouped(k.commits),
                  tone: k.tone,
                }))
              : [{ label: "People", value: grouped(t.people), tone: "brand" as const }]),
          ]}
          hint={`Click to open ${t.name}`}
        />
      );
    },
    { onPick: (i) => shown[i] && onPick(shown[i].name) },
  );
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const moved = useRef(false);
  const timeAt = (clientX: number, svg: SVGSVGElement) => {
    const px = clientX - svg.getBoundingClientRect().left;
    return from + ((px - gutter - 10) / Math.max(1, plotW - 20)) * (to - from);
  };
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role="group"
        aria-label={`Every release from ${date(from)} to ${date(to)} on the day it shipped, as tall as the ${unit} it brought. Use the arrow keys to read each.`}
        className="focus-ring block touch-pan-y overflow-visible rounded-sm"
        {...tip.chart}
        onPointerDown={
          onZoom
            ? (e) => {
                if (e.button !== 0) return;
                moved.current = false;
                const t = timeAt(e.clientX, e.currentTarget);
                setDrag({ a: t, b: t });
                e.currentTarget.setPointerCapture(e.pointerId);
              }
            : undefined
        }
        onPointerMove={
          onZoom
            ? (e) => {
                if (!drag) return;
                const t = timeAt(e.clientX, e.currentTarget);
                if (Math.abs(x(t) - x(drag.b)) > 2) {
                  moved.current = true;
                  tip.chart.onMouseLeave();
                  setDrag({ a: drag.a, b: t });
                }
              }
            : undefined
        }
        onPointerUp={
          onZoom
            ? () => {
                if (drag && moved.current && Math.abs(drag.b - drag.a) > 3 * DAY)
                  onZoom(Math.min(drag.a, drag.b), Math.max(drag.a, drag.b));
                setDrag(null);
              }
            : undefined
        }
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
        {drag && Math.abs(x(drag.b) - x(drag.a)) > 2 && (
          <rect
            x={Math.min(x(drag.a), x(drag.b))}
            y={top - 8}
            width={Math.abs(x(drag.b) - x(drag.a))}
            height={base - top + 8}
            rx={3}
            fill="var(--brand-50)"
            stroke="var(--brand-200)"
          />
        )}
        {typical !== null && shown.length > 1 && (
          <line
            x1={gutter}
            x2={width}
            y1={y(typical)}
            y2={y(typical)}
            stroke="var(--color-text-disabled)"
            strokeDasharray="3 4"
          />
        )}
        {months.map((m, i) =>
          i % every === 0 ? (
            <g key={m}>
              <line x1={x(m)} x2={x(m)} y1={base} y2={base + 4} stroke="var(--chart-axis)" />
              <text x={x(m) + 3} y={base + 16} className="t-tick" fill="var(--chart-tick)">
                {monthLabel(m, i === 0)}
              </text>
            </g>
          ) : null,
        )}
        {shown.map((t, i) => {
          const step = stepOf(t);
          const big = filled(step);
          const cx = x(t.time);
          const colour = fill(stepTone(step));
          const total = value(t);
          const parts =
            measure === "commits"
              ? sevenKinds(t.kinds).filter((k) => k.commits > 0)
              : [{ key: "people", tone: "brand" as const, commits: t.people }];
          const known = parts.reduce((n, p) => n + p.commits, 0);
          let acc = 0;
          const dim = tip.at !== null && tip.at !== i;
          const head = y(total);
          return (
            <g key={t.name} opacity={dim ? 0.45 : 1}>
              {known === 0 && total > 0 ? (
                <rect
                  x={cx - bw / 2}
                  width={bw}
                  y={head}
                  height={base - head}
                  rx={2}
                  fill="var(--data-past)"
                />
              ) : (
                parts.map((p) => {
                  const v = known > 0 ? (p.commits / known) * total : 0;
                  const y1 = y(acc + v);
                  const y0 = y(acc);
                  acc += v;
                  return (
                    <rect
                      key={p.key}
                      x={cx - bw / 2}
                      width={bw}
                      y={y1}
                      height={Math.max(0.5, y0 - y1 - 1)}
                      rx={1.5}
                      fill={fill(p.tone)}
                    />
                  );
                })
              )}
              {big ? (
                <rect
                  x={cx - 4}
                  y={head - 15}
                  width={8}
                  height={8}
                  rx={1.5}
                  transform={`rotate(45 ${cx} ${head - 11})`}
                  fill={colour}
                />
              ) : (
                <circle
                  cx={cx}
                  cy={head - 11}
                  r={3.5}
                  fill="var(--color-bg-page)"
                  stroke={colour}
                  strokeWidth={step === "pre" ? 1 : 1.5}
                />
              )}
              {named.has(t.name) && (
                <text
                  x={cx}
                  y={head - 22}
                  textAnchor="middle"
                  fontSize={11.5}
                  fontWeight={600}
                  fill="var(--color-text-primary)"
                >
                  {t.name}
                </text>
              )}
              <rect
                x={cx - Math.max(8, bw / 2 + 2)}
                y={top - 8}
                width={Math.max(16, bw + 4)}
                height={base - top + 8}
                fill="transparent"
                className="cursor-pointer"
                {...tip.mark(i)}
              />
            </g>
          );
        })}
        {measure === "commits" && waiting > 0 && (
          <g pointerEvents="none">
            <rect
              x={x(to) - bw / 2}
              y={y(waiting)}
              width={bw}
              height={Math.max(2, base - y(waiting))}
              rx={2}
              fill="none"
              stroke="var(--color-text-tertiary)"
              strokeDasharray="2 2"
            />
          </g>
        )}
      </svg>
    </div>
  );
}
