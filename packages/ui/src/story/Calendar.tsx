import { heatCap, heatFill, useChartWidth } from "../sheet/chart";
import { useChartTip } from "../charts/tip";
import { Tooltip } from "../charts/Tip";
import { grouped } from "../format";
import { MONTH_NAMES } from "./time";

/** A square a day, a column a week from Monday, the months written along the top, the busiest day ringed and the longest streak bracketed under its days. */
export function Calendar({
  firstDay,
  days,
  label,
  streak,
}: {
  firstDay: number;
  days: readonly number[];
  label: string;
  streak?: { from: number; days: number } | null;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(807);
  const gutter = 36;
  const lead = (firstDay + 3) % 7;
  const weeks = Math.max(1, Math.ceil((lead + days.length) / 7));
  const gap = 3;
  const size = Math.max(6, Math.min(14, (width - gutter - gap * (weeks - 1)) / weeks));
  const top = 18;
  const h = top + 7 * size + 6 * gap + (streak ? 22 : 4);
  const max = Math.max(0, ...days);
  const busiest = days.indexOf(max);
  const cap = heatCap(days);
  const hover = useChartTip(
    days.length,
    (i) => (
      <Tooltip
        title={new Date((firstDay + i) * 86_400_000).toUTCString().slice(0, 16)}
        rows={[
          {
            label: "Commits",
            value: grouped(days[i] ?? 0),
            colour: heatFill(Math.max(1, days[i] ?? 0), cap),
          },
        ]}
      />
    ),
    { across: 7, down: 1 },
  );
  const pos = (i: number) => {
    const k = lead + i;
    return { x: gutter + Math.floor(k / 7) * (size + gap), y: top + (k % 7) * (size + gap) };
  };
  const months: { x: number; text: string }[] = [];
  days.forEach((_, i) => {
    const d = new Date((firstDay + i) * 86_400_000);
    if (d.getUTCDate() === 1 || i === 0) {
      const m = d.getUTCMonth();
      const x = pos(i).x;
      if (months.length === 0 || x - (months.at(-1)?.x ?? 0) > 34)
        months.push({
          x,
          text: m === 0 ? `${MONTH_NAMES[m]} ${d.getUTCFullYear()}` : (MONTH_NAMES[m] ?? ""),
        });
    }
  });
  const s =
    streak && streak.days > 1
      ? { a: pos(streak.from - firstDay), b: pos(streak.from - firstDay + streak.days - 1) }
      : null;
  return (
    <div ref={ref} className="w-full">
      <svg
        width={Math.min(width, gutter + weeks * (size + gap))}
        height={h}
        role="group"
        aria-label={`${label}. Use the arrow keys to read each day.`}
        className="focus-ring block rounded-sm"
        {...hover.chart}
      >
        {months.map((m) => (
          <text key={m.x} x={m.x} y={10} className="t-tick" fill="var(--chart-tick)">
            {m.text}
          </text>
        ))}
        {["Mon", "Wed", "Fri", "Sun"].map((w, i) => (
          <text
            key={w}
            x={0}
            y={top + i * 2 * (size + gap) + size - 1}
            className="t-tick"
            fill="var(--chart-tick)"
          >
            {w}
          </text>
        ))}
        {days.map((n, i) => {
          const p = pos(i);
          return (
            <rect
              key={i}
              x={p.x}
              y={p.y}
              width={size}
              height={size}
              rx={Math.min(3, size / 4)}
              fill={heatFill(n, cap)}
              stroke={hover.at === i ? "var(--color-text-primary)" : undefined}
              strokeWidth={1.5}
              {...hover.mark(i)}
            />
          );
        })}
        {busiest >= 0 && max > 0 && (
          <rect
            x={pos(busiest).x - 1.5}
            y={pos(busiest).y - 1.5}
            width={size + 3}
            height={size + 3}
            rx={Math.min(4, size / 3)}
            fill="none"
            stroke="var(--color-text-primary)"
            strokeWidth={1.5}
          />
        )}
        {s && (
          <g>
            <path
              d={`M${s.a.x} ${top + 7 * (size + gap) + 2} v4 H${s.b.x + size} v-4`}
              fill="none"
              stroke="var(--color-text-tertiary)"
            />
            <text
              x={(s.a.x + s.b.x + size) / 2}
              y={top + 7 * (size + gap) + 18}
              textAnchor="middle"
              className="t-tick"
              fill="var(--color-text-secondary)"
            >
              {`${grouped(streak?.days ?? 0)} days in a row`}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
