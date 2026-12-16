import { useLayoutEffect, useRef, useState } from "react";
import { heatCap, heatFill, HeatScale } from "../sheet/chart";
import { useChartTip } from "../charts/tip";
import { Tooltip } from "../charts/Tip";
import { useChartWidth } from "../sheet/chart";
import { grouped, share } from "../format";
import { WEEKDAYS } from "./time";

const PARTS = [
  { label: "Night", from: 0, to: 6 },
  { label: "Morning", from: 6, to: 12 },
  { label: "Afternoon", from: 12, to: 18 },
  { label: "Evening", from: 18, to: 24 },
] as const;

/** Commits by weekday and hour on each author's own clock: a heat cell an hour, the busiest ringed, the parts of the day totalled under the columns. With `fill` it grows to the height its column gives it: taller rows, up to a third more, and the scale at the bottom. */
export function WeekGrid({
  week,
  label,
  gap = 2,
  cell = 28,
  parts = true,
  inline = false,
  scale = true,
  fill = false,
}: {
  week: readonly (readonly number[])[];
  label: string;
  gap?: number;
  cell?: number;
  parts?: boolean;
  inline?: boolean;
  scale?: boolean;
  fill?: boolean;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(720);
  const gutter = 40;
  const size = Math.max(8, Math.min(cell, (width - gutter - gap * 23) / 24));
  const box = useRef<HTMLDivElement>(null);
  const key = useRef<HTMLSpanElement>(null);
  const [room, setRoom] = useState(0);
  const base = Math.min(size, cell);
  const rowH = fill ? Math.min(base * 1.3, base + room) : base;
  const rowNow = useRef(rowH);
  rowNow.current = rowH;
  useLayoutEffect(() => {
    const outer = box.current;
    const grid = ref.current;
    if (!fill || !outer || !grid) return;
    const read = () => {
      const used = grid.offsetHeight + (key.current?.offsetHeight ?? 0) + 12;
      const free = outer.clientHeight - (used - 7 * rowNow.current);
      setRoom(Math.max(0, Math.floor(free / 7) - base));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(outer);
    return () => watch.disconnect();
  }, [fill, base, ref]);
  let max = 0;
  let busy: [number, number] = [-1, -1];
  let total = 0;
  week.forEach((hours, d) =>
    hours.forEach((n, h) => {
      total += n;
      if (n > max) {
        max = n;
        busy = [d, h];
      }
    }),
  );
  const low = Math.min(...week.flatMap((h) => h.filter((n) => n > 0)), max);
  const cap = heatCap(week.flat());
  const hover = useChartTip(
    7 * 24,
    (i) => {
      const n = week[Math.floor(i / 24)]?.[i % 24] ?? 0;
      return (
        <Tooltip
          title={`${WEEKDAYS[Math.floor(i / 24)]} ${String(i % 24).padStart(2, "0")}:00`}
          rows={[{ label: "Commits", value: grouped(n), colour: heatFill(Math.max(1, n), cap) }]}
        />
      );
    },
    { across: 1, down: 24 },
  );
  const sum = (from: number, to: number) =>
    week.reduce((s, hours) => s + hours.slice(from, to).reduce((a, b) => a + b, 0), 0);
  const gridW = 24 * size + 23 * gap;
  const h = 18 + 7 * rowH + 6 * gap;
  return (
    <div
      ref={box}
      className={
        fill ? "flex w-full flex-1 flex-col justify-between gap-3" : "flex w-full flex-col gap-3"
      }
    >
      <div ref={ref} className="w-full">
        <svg
          width={gutter + gridW}
          height={h}
          role="group"
          aria-label={`${label}. Use the arrow keys to read each hour.`}
          className="focus-ring block rounded-sm"
          {...hover.chart}
        >
          {[0, 3, 6, 9, 12, 15, 18, 21].map((hr) => (
            <text
              key={hr}
              x={gutter + hr * (size + gap)}
              y={10}
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {`${String(hr).padStart(2, "0")}:00`}
            </text>
          ))}
          {week.map((hours, d) => (
            <g key={d}>
              <text
                x={0}
                y={18 + d * (rowH + gap) + rowH / 2 + 4}
                className="t-tick"
                fontWeight={d === busy[0] ? 600 : 400}
                fill={d === busy[0] ? "var(--color-text-primary)" : "var(--chart-tick)"}
              >
                {WEEKDAYS[d]}
              </text>
              {hours.map((n, hr) => (
                <rect
                  key={hr}
                  x={gutter + hr * (size + gap)}
                  y={18 + d * (rowH + gap)}
                  width={size}
                  height={rowH}
                  rx={Math.min(4, size / 5)}
                  fill={heatFill(n, cap)}
                  stroke={hover.at === d * 24 + hr ? "var(--color-text-primary)" : undefined}
                  strokeWidth={1.5}
                  {...hover.mark(d * 24 + hr)}
                />
              ))}
            </g>
          ))}
          {busy[0] >= 0 && (
            <rect
              x={gutter + busy[1] * (size + gap) - 1.5}
              y={18 + busy[0] * (rowH + gap) - 1.5}
              width={size + 3}
              height={rowH + 3}
              rx={Math.min(5, size / 4)}
              fill="none"
              stroke="var(--color-text-primary)"
              strokeWidth={1.5}
            />
          )}
        </svg>
        {parts && (
          <div className="mt-2 flex" style={{ paddingInlineStart: gutter, width: gutter + gridW }}>
            {PARTS.map((p) => (
              <div
                key={p.label}
                className="flex flex-1 flex-col items-center gap-0.5 border-t border-(--chart-axis) pt-2"
                style={{ marginInline: gap }}
              >
                {inline ? (
                  <span className="t-small text-ink-3">
                    {p.label}{" "}
                    <span className="t-small-m text-ink">{share(sum(p.from, p.to), total)}</span>
                  </span>
                ) : (
                  <>
                    <span className="t-small text-ink-3">{p.label}</span>
                    <span className="t-small-m text-ink">{share(sum(p.from, p.to), total)}</span>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      {scale && max > 0 && (
        <span ref={key} className="flex items-center gap-4">
          <HeatScale
            low={grouped(low)}
            high={`${grouped(cap)}${cap < max ? "+" : ""} ${cap === 1 && cap === max ? "commit" : "commits"} in an hour`}
          />
          <span className="inline-flex items-center gap-1.5 t-small text-ink-3">
            <span
              aria-hidden
              className="size-2.5 rounded-[2px]"
              style={{ background: "var(--heat-0)" }}
            />
            none
          </span>
        </span>
      )}
    </div>
  );
}
