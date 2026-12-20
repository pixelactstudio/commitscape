import type { KindCount } from "@commitscape/data";
import { useChartWidth } from "../sheet/chart";
import { fill } from "../sheet/tones";
import { grouped } from "../format";
import { sevenKinds } from "../story/kinds";
import { Tooltip } from "../charts/Tip";
import { useChartTip } from "../charts/tip";
import { DAY } from "./model";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (t: number) => {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

export type UnitMark = { at: number; label: string };

/** What went into a release: a block a commit on the day it reached main, stacked in its Commit Kind's colour, weekends shaded, the start and the tag named over the chart and the pre-releases between marked. */
export function Units({
  days,
  from,
  to,
  start,
  end,
  marks,
  height = 236,
}: {
  days: readonly { day: number; kinds: readonly KindCount[] }[];
  from: number;
  to: number;
  start: string;
  end: string;
  marks: readonly UnitMark[];
  height?: number;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const first = Math.min(Math.floor(from / DAY) * DAY, days[0]?.day ?? from);
  const last = Math.max(Math.floor(to / DAY) * DAY, days.at(-1)?.day ?? to);
  const by = new Map(days.map((d) => [d.day, sevenKinds(d.kinds)]));
  const list: { day: number; seven: ReturnType<typeof sevenKinds>; n: number }[] = [];
  for (let d = first; d <= last && list.length < 730; d += DAY) {
    const seven = by.get(d) ?? sevenKinds([]);
    list.push({ day: d, seven, n: seven.reduce((s, k) => s + k.commits, 0) });
  }
  const gutter = 30;
  const top = 34;
  const axis = 22;
  const base = height - axis;
  const plotW = Math.max(60, width - gutter - 8);
  const step = plotW / Math.max(1, list.length);
  const bw = Math.max(1.5, step - (step > 6 ? 2 : 0.5));
  const max = Math.max(1, ...list.map((d) => d.n));
  const block = Math.min(bw, (base - top) / max);
  const gap = block >= 5 ? 1.5 : 0;
  const x = (i: number) => gutter + i * step;
  const yOf = (n: number) => base - n * block;
  const tip = useChartTip(
    list.length,
    (i) => {
      const d = list[i];
      if (!d) return null;
      return (
        <Tooltip
          title={`${short(d.day)}: ${grouped(d.n)} ${d.n === 1 ? "commit" : "commits"}`}
          rows={d.seven
            .filter((k) => k.commits > 0)
            .slice(0, 5)
            .map((k) => ({ label: k.word, value: grouped(k.commits), tone: k.tone }))}
        />
      );
    },
    { skip: (i) => (list[i]?.n ?? 0) === 0 },
  );
  const ticks = [5, 10, 20, 50, 100, 200].filter((t) => t <= max).slice(-2);
  const weeks = list.flatMap((d, i) =>
    new Date(d.day * 1000).getUTCDay() === 1 ? [{ i, day: d.day }] : [],
  );
  const every = Math.max(1, Math.ceil((weeks.length * 52) / plotW));
  const markAt = (t: number) => list.findIndex((d) => d.day === Math.floor(t / DAY) * DAY);
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role="group"
        aria-label={`${grouped(list.reduce((s, d) => s + d.n, 0))} commits, a block each on the day they reached main. Use the arrow keys to read each day.`}
        className="focus-ring block overflow-visible rounded-sm"
        {...tip.chart}
      >
        {list.map((d, i) => {
          const wd = new Date(d.day * 1000).getUTCDay();
          return wd === 0 || wd === 6 ? (
            <rect
              key={`w${d.day}`}
              x={x(i)}
              y={top}
              width={step}
              height={base - top}
              fill="var(--color-bg-hover)"
            />
          ) : null;
        })}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={gutter} x2={width} y1={yOf(t)} y2={yOf(t)} stroke="var(--chart-grid)" />
            <text
              x={gutter - 8}
              y={yOf(t) + 3.5}
              textAnchor="end"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {t}
            </text>
          </g>
        ))}
        <line x1={gutter} x2={width} y1={base} y2={base} stroke="var(--chart-axis)" />
        {list.map((d, i) => {
          let n = 0;
          const dim = tip.at !== null && tip.at !== i;
          return (
            <g key={d.day} opacity={dim ? 0.4 : 1}>
              {d.seven.flatMap((k) =>
                Array.from({ length: k.commits }, (_, j) => {
                  const at = n++;
                  return (
                    <rect
                      key={`${k.key}${j}`}
                      x={x(i) + (step - bw) / 2}
                      y={yOf(at + 1) + gap / 2}
                      width={bw}
                      height={Math.max(0.5, block - gap)}
                      rx={block >= 5 ? 1.5 : 0}
                      fill={fill(k.tone)}
                    />
                  );
                }),
              )}
              <rect
                x={x(i)}
                y={top}
                width={step}
                height={base - top}
                fill="transparent"
                {...tip.mark(i)}
              />
            </g>
          );
        })}
        {weeks.map((w, j) =>
          j % every === 0 ? (
            <text
              key={w.day}
              x={x(w.i) + step / 2}
              y={base + 15}
              textAnchor="middle"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {short(w.day)}
            </text>
          ) : null,
        )}
        <text x={gutter} y={14} className="t-tick" fill="var(--color-text-secondary)">
          {start}
        </text>
        {marks.map((m) => {
          const i = markAt(m.at);
          if (i < 0) return null;
          return (
            <g key={m.label}>
              <line
                x1={x(i) + step / 2}
                x2={x(i) + step / 2}
                y1={20}
                y2={base}
                stroke="var(--color-text-disabled)"
                strokeDasharray="2 3"
              />
              <text
                x={x(i) + step / 2 - 4}
                y={14}
                textAnchor="end"
                className="t-tick"
                fill="var(--color-text-secondary)"
              >
                {m.label}
              </text>
            </g>
          );
        })}
        <text
          x={width}
          y={14}
          textAnchor="end"
          fontSize={11.5}
          fontWeight={600}
          fill="var(--color-text-primary)"
        >
          {end}
        </text>
      </svg>
    </div>
  );
}
