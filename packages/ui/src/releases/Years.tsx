import type { YearEvents } from "@commitscape/data";
import { niceMax, useChartWidth } from "../sheet/chart";

/** Release events a year: a column a year, the stable ones in purple with the pre-releases on top in its tint, every year from the first to this one. */
export function Years({
  years,
  now,
  height = 236,
}: {
  years: readonly YearEvents[];
  now: number;
  height?: number;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(560);
  const first = years[0]?.year;
  const thisYear = new Date(now * 1000).getUTCFullYear();
  const list: YearEvents[] = [];
  if (first !== undefined) {
    const by = new Map(years.map((y) => [y.year, y]));
    for (let y = first; y <= Math.max(thisYear, years.at(-1)?.year ?? thisYear); y++)
      list.push(
        by.get(y) ?? { year: y, stable: 0, pre_release: 0, stable_tags: 0, pre_release_tags: 0 },
      );
  }
  const shown = list.slice(-Math.max(1, Math.floor((width - 30) / 52)));
  const gutter = 30;
  const top = 22;
  const base = height - 40;
  const { top: max, ticks } = niceMax(
    Math.max(1, ...shown.map((y) => y.stable + y.pre_release)),
    3,
  );
  const step = (width - gutter) / Math.max(1, shown.length);
  const bw = Math.min(44, step * 0.7);
  const y = (v: number) => base - (v / max) * (base - top);
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="Release events a year, stable and pre-release"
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
              {t}
            </text>
          </g>
        ))}
        {shown.map((e, i) => {
          const cx = gutter + i * step + step / 2;
          const x = cx - bw / 2;
          const all = e.stable + e.pre_release;
          const current = e.year === thisYear;
          return (
            <g key={e.year}>
              <title>{`${e.year}: ${e.stable} stable, ${e.pre_release} pre-release`}</title>
              {e.stable > 0 && (
                <rect
                  x={x}
                  y={y(e.stable)}
                  width={bw}
                  height={base - y(e.stable)}
                  rx={3}
                  fill="var(--data)"
                />
              )}
              {e.pre_release > 0 && (
                <rect
                  x={x}
                  y={y(all)}
                  width={bw}
                  height={Math.max(1, y(e.stable) - y(all) - (e.stable > 0 ? 2 : 0))}
                  rx={3}
                  fill="var(--brand-200)"
                />
              )}
              {e.stable > 0 && base - y(e.stable) > 22 && (
                <text
                  x={cx}
                  y={y(e.stable) + 16}
                  textAnchor="middle"
                  fontSize={11.5}
                  fontWeight={600}
                  fill="var(--color-text-on-accent)"
                >
                  {e.stable}
                </text>
              )}
              {e.pre_release > 0 && (
                <text
                  x={cx}
                  y={y(all) - 6}
                  textAnchor="middle"
                  fontSize={11.5}
                  fontWeight={500}
                  fill="var(--color-text-primary)"
                >
                  {all}
                </text>
              )}
              <text
                x={cx}
                y={base + 17}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={current ? 600 : 400}
                fill={current ? "var(--color-text-primary)" : "var(--chart-tick)"}
              >
                {e.year}
              </text>
              {current && (
                <text
                  x={cx}
                  y={base + 32}
                  textAnchor="middle"
                  className="t-tick"
                  fill="var(--chart-tick)"
                >
                  so far
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
