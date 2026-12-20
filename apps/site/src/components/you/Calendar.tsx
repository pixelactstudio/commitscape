import { Tooltip, useChartTip } from "@commitscape/ui";
import { useChartWidth } from "@commitscape/ui/sheet";
import { busiest, DAY, heatLevels, monthWord, weekday, type Days } from "./days";

const ROWS = ["Mon", "", "Wed", "", "Fri", "", "Sun"];

/** A square a day, a column a week, Monday on top, shaded by the person's own spread of days; the months named above, each month's total under its bracket, the busiest day ringed. */
export function Calendar({
  days,
  label,
  heat = "heat",
  totals = true,
}: {
  days: Days;
  label: string;
  heat?: "heat" | "teal";
  totals?: boolean;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const gutter = 30;
  const top = 20;
  const lead = weekday(days.firstDay);
  const weeks = Math.max(1, Math.ceil((lead + days.days.length) / 7));
  const step = Math.min(22, (width - gutter) / weeks);
  const cell = Math.max(3, step - Math.max(1.5, step * 0.18));
  const gridH = 7 * step - (step - cell);
  const height = top + gridH + (totals ? 36 : 6);
  const level = heatLevels(days.days);
  const fillOf = (n: number) => {
    const l = level(n);
    if (l === 0) return "var(--heat-0)";
    return heat === "teal"
      ? `color-mix(in oklab, var(--cat-teal) ${TEAL[l]}%, var(--heat-0))`
      : `var(--heat-${l})`;
  };
  const peak = busiest(days);
  const hover = useChartTip(
    days.days.length,
    (i) => {
      const n = days.days[i] ?? 0;
      return (
        <Tooltip
          title={new Date((days.firstDay + i) * DAY * 1000).toLocaleDateString("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}
          rows={[
            {
              label: n === 1 ? "Contribution" : "Contributions",
              value: n.toLocaleString("en-US"),
              colour: fillOf(Math.max(1, n)),
            },
          ]}
        />
      );
    },
    { across: 7, down: 1 },
  );
  const at = (i: number) => {
    const k = lead + i;
    return { x: gutter + Math.floor(k / 7) * step, y: top + (k % 7) * step };
  };
  const months: { year: number; month: number; first: number; last: number; total: number }[] = [];
  days.days.forEach((n, i) => {
    const d = new Date((days.firstDay + i) * DAY * 1000);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth();
    const col = Math.floor((lead + i) / 7);
    const m = months.at(-1);
    if (!m || m.year !== year || m.month !== month)
      months.push({ year, month, first: col, last: col, total: n });
    else {
      m.last = col;
      m.total += n;
    }
  });
  const by = top + gridH + 10;
  const minLabel = 34;
  return (
    <div className="w-full overflow-x-auto">
      <div ref={ref} className="w-full min-w-[620px]">
        <svg
          width={width}
          height={height}
          role="group"
          aria-label={`${label}. Use the arrow keys to read each day.`}
          className="focus-ring block rounded-sm"
          {...hover.chart}
        >
          {ROWS.map((r, i) =>
            r ? (
              <text
                key={r}
                x={0}
                y={top + i * step + cell - 2}
                className="t-tick"
                fill="var(--chart-tick)"
              >
                {r}
              </text>
            ) : null,
          )}
          {days.days.map((n, i) => {
            const p = at(i);
            return (
              <rect
                key={i}
                x={p.x}
                y={p.y}
                width={cell}
                height={cell}
                rx={Math.min(3, cell / 4)}
                fill={fillOf(n)}
                stroke={hover.at === i ? "var(--color-text-primary)" : undefined}
                strokeWidth={1.5}
                {...hover.mark(i)}
              />
            );
          })}
          {peak && (
            <rect
              x={at(peak.day - days.firstDay).x - 2}
              y={at(peak.day - days.firstDay).y - 2}
              width={cell + 4}
              height={cell + 4}
              rx={Math.min(5, cell / 2.4)}
              fill="none"
              stroke="var(--color-text-primary)"
              strokeWidth={1.5}
              pointerEvents="none"
            />
          )}
          {months.map((m, k) => {
            const x0 = gutter + m.first * step;
            const x1 = gutter + m.last * step + cell;
            const wide = x1 - x0 >= minLabel || k === months.length - 1;
            return (
              <g key={`${m.year}-${m.month}`}>
                {wide && (
                  <text x={x0} y={11} className="t-tick" fill="var(--chart-tick)">
                    {monthWord(m.year, m.month, k === 0 && m.month !== 0 && months.length > 13)}
                  </text>
                )}
                {totals && (
                  <>
                    <path
                      d={`M${x0} ${by} v4 H${Math.max(x0, x1 - 4)} v-4`}
                      stroke="var(--chart-axis)"
                      fill="none"
                    />
                    {wide && (
                      <text
                        x={(x0 + x1) / 2}
                        y={by + 19}
                        textAnchor="middle"
                        className="t-micro tabular-nums"
                        fontWeight={500}
                        fill="var(--color-text-secondary)"
                      >
                        {m.total.toLocaleString("en-US")}
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

const TEAL = [0, 22, 40, 60, 80, 100];
