import type { Profile } from "@commitscape/data";
import { Tooltip, useChartTip } from "@commitscape/ui";
import { Fact, heatCap, heatFill, SectionState, useChartWidth } from "@commitscape/ui/sheet";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const pad = (h: number) => `${String(h).padStart(2, "0")}:00`;
const share = (part: number, whole: number) =>
  whole > 0 ? `${Math.round((part * 100) / whole)}%` : "–";

/** When a person's newest commits were made, on each commit's own clock: a weekday by hour heat map, the busiest cell ringed, and the busiest hour, weekend and late-night shares under it. */
export function CommitClock({ clock, failed }: { clock: Profile["clock"]; failed: boolean }) {
  const [ref, width] = useChartWidth<HTMLDivElement>(560);
  const week = clock?.week && clock.week.length === 7 ? clock.week : null;
  const hover = useChartTip(
    7 * 24,
    (i) => {
      const n = week?.[Math.floor(i / 24)]?.[i % 24] ?? 0;
      return (
        <Tooltip
          title={`${WEEKDAYS[Math.floor(i / 24)]}, ${pad(i % 24)}`}
          rows={[
            {
              label: "Commits",
              value: String(n),
              colour: heatFill(Math.max(1, n), heatCap(week?.flat() ?? [])),
            },
          ]}
        />
      );
    },
    { across: 1, down: 24 },
  );
  if (!clock || clock.sampled === 0 || !week)
    return failed ? (
      <SectionState
        kind="error"
        title="GitHub did not hand over commit times"
        text="Its commit search limits how often it is asked. commitscape asks again on a visit after a few minutes."
        minHeight={220}
      />
    ) : (
      <SectionState
        title="No commits to read the time of"
        text="GitHub's commit search has no commits by them yet."
        minHeight={220}
      />
    );
  const gutter = 34;
  const step = (width - gutter) / 24;
  const cell = Math.max(4, step - 3);
  const rowH = Math.min(20, cell);
  const top = 18;
  const height = top + 7 * rowH + 6 * 3;
  const max = heatCap(week.flat());
  let peak = { d: 0, h: 0, n: -1 };
  week.forEach((row, d) => row.forEach((n, h) => n > peak.n && (peak = { d, h, n })));
  const all = week.flat().reduce((a, b) => a + b, 0);
  const weekend = [5, 6].reduce((s, d) => s + (week[d] ?? []).reduce((a, b) => a + b, 0), 0);
  const late = week.reduce((s, row) => s + (row[22] ?? 0) + (row[23] ?? 0), 0);
  return (
    <div className="flex flex-col gap-4">
      <div ref={ref} className="w-full">
        <svg
          width={width}
          height={height}
          role="group"
          aria-label={`Most commits on ${WEEKDAYS[peak.d]}s at ${pad(peak.h)}. Use the arrow keys to read each hour.`}
          className="focus-ring block rounded-sm"
          {...hover.chart}
        >
          {[0, 6, 12, 18].map((h) => (
            <text key={h} x={gutter + h * step} y={10} className="t-tick" fill="var(--chart-tick)">
              {pad(h)}
            </text>
          ))}
          {week.map((row, d) => (
            <g key={d}>
              <text
                x={0}
                y={top + d * (rowH + 3) + rowH / 2 + 3.5}
                className="t-tick"
                fill="var(--chart-tick)"
              >
                {DAYS[d]}
              </text>
              {row.map((n, h) => (
                <rect
                  key={h}
                  x={gutter + h * step}
                  y={top + d * (rowH + 3)}
                  width={cell}
                  height={rowH}
                  rx={2.5}
                  fill={heatFill(n, max)}
                  stroke={hover.at === d * 24 + h ? "var(--color-text-primary)" : undefined}
                  strokeWidth={1.5}
                  {...hover.mark(d * 24 + h)}
                />
              ))}
            </g>
          ))}
          <rect
            x={gutter + peak.h * step - 2}
            y={top + peak.d * (rowH + 3) - 2}
            width={cell + 4}
            height={rowH + 4}
            rx={4}
            fill="none"
            stroke="var(--color-text-primary)"
            strokeWidth={1.5}
            pointerEvents="none"
          />
        </svg>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <Fact label="Busiest" value={`${WEEKDAYS[peak.d]}, ${pad(peak.h).slice(0, 5)}`} />
        <Fact label="Weekends" value={share(weekend, all)} />
        <Fact label="After 22:00" value={share(late, all)} />
      </div>
    </div>
  );
}
