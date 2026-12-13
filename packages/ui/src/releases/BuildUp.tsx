import { niceMax, useChartWidth } from "../sheet/chart";
import { fill } from "../sheet/tones";
import { compact, grouped } from "../format";
import { kindOf } from "../commits/stream";
import { DAY, type BuildPoint } from "./model";

export type Mark = { at: number; label: string; total: number };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (t: number) => {
  const d = new Date(t * 1000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

/** A release building up from its base to its tag: the commits that had reached main by each day, stacked by Commit Kind, the start and the tag named, the pre-releases between marked. */
export function BuildUp({
  points,
  kinds,
  start,
  end,
  marks,
  height = 230,
}: {
  points: readonly BuildPoint[];
  kinds: readonly string[];
  start: string;
  end: string;
  marks: readonly Mark[];
  height?: number;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>();
  const gutter = 34;
  const right = 40;
  const top = 34;
  const axis = 22;
  const base = height - axis;
  const total = points.at(-1)?.total ?? 0;
  const { top: max, ticks } = niceMax(Math.max(1, total), 3);
  const first = points[0]?.day ?? 0;
  const last = points.at(-1)?.day ?? first + DAY;
  const span = Math.max(DAY, last + DAY - first);
  const plotW = Math.max(60, width - gutter - right);
  const x = (t: number) => gutter + ((t - first) / span) * plotW;
  const y = (v: number) => base - (v / max) * (base - top);
  const layers = kinds.map((k, i) => {
    const upper = points.map((p) => p.parts.slice(0, i + 1).reduce((s, q) => s + q.value, 0));
    const lower = points.map((p) => p.parts.slice(0, i).reduce((s, q) => s + q.value, 0));
    const step = (vals: number[]) =>
      points.flatMap((p, j) => [
        `${x(p.day)},${y(vals[j] ?? 0)}`,
        `${x(p.day + DAY)},${y(vals[j] ?? 0)}`,
      ]);
    const d = `M${step(upper).join(" L")} L${step(lower).reverse().join(" L")} Z`;
    return { kind: k, d };
  });
  const outline = points
    .flatMap((p) => [`${x(p.day)},${y(p.total)}`, `${x(p.day + DAY)},${y(p.total)}`])
    .join(" L");
  const weeks: number[] = [];
  const firstMonday = first + ((7 - ((Math.floor(first / DAY) + 3) % 7)) % 7) * DAY;
  const daysLong = span / DAY;
  const stride = daysLong > 400 ? 91 : daysLong > 120 ? 28 : 7;
  for (let t = stride === 7 ? firstMonday : first; t <= last; t += stride * DAY) weeks.push(t);
  const every = Math.max(1, Math.ceil((weeks.length * 56) / plotW));
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`The release building up, ${grouped(total)} commits by Kind`}
        className="block overflow-visible"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={gutter}
              x2={width - right + 10}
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
        {layers.map((l) => (
          <path key={l.kind} d={l.d} fill={fill(kindOf(l.kind).tone)} fillOpacity={0.9} />
        ))}
        {points.length > 0 && (
          <path
            d={`M${outline}`}
            fill="none"
            stroke="var(--color-text-primary)"
            strokeOpacity={0.7}
            strokeWidth={1.25}
          />
        )}
        {weeks.map((w, i) =>
          i % every === 0 ? (
            <g key={w}>
              <line x1={x(w)} x2={x(w)} y1={base} y2={base + 4} stroke="var(--chart-axis)" />
              <text x={x(w) + 3} y={base + 15} className="t-tick" fill="var(--chart-tick)">
                {short(w)}
              </text>
            </g>
          ) : null,
        )}
        <text x={gutter + 2} y={12} className="t-tick" fill="var(--color-text-secondary)">
          {start}
        </text>
        {marks.map((m) => {
          const mx = x(Math.floor(m.at / DAY) * DAY + DAY);
          return (
            <g key={m.label}>
              <line
                x1={mx}
                x2={mx}
                y1={18}
                y2={base}
                stroke="var(--chart-axis)"
                strokeDasharray="1.5 2.5"
              />
              <text
                x={mx - 6}
                y={12}
                textAnchor="end"
                className="t-tick"
                fill="var(--color-text-secondary)"
              >
                {m.label} · {grouped(m.total)} in
              </text>
            </g>
          );
        })}
        {points.length > 0 && (
          <g>
            <text
              x={x(last + DAY)}
              y={12}
              textAnchor="end"
              fontSize={11}
              fontWeight={600}
              fill="var(--color-text-primary)"
            >
              {end}
            </text>
            <circle
              cx={x(last + DAY)}
              cy={y(total)}
              r={4}
              fill="var(--data)"
              stroke="var(--color-bg-page)"
              strokeWidth={1.5}
            />
            <text
              x={x(last + DAY) + 8}
              y={y(total) + 4}
              fontSize={11.5}
              fontWeight={600}
              fill="var(--color-text-primary)"
            >
              {grouped(total)}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
