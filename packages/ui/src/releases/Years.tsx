import type { ReleaseRow, YearEvents } from "@commitscape/data";
import { niceMax, useChartWidth } from "../sheet/chart";
import { fill } from "../sheet/tones";
import { Tooltip, type TooltipRow } from "../charts/Tip";
import { useChartTip } from "../charts/tip";
import { stepOf, stepTone, type StepKey } from "./model";

type Year = { year: number; major: number; minor: number; patch: number; pre: number };

const STEPS = ["patch", "minor", "major"] as const;

/** Releases a year by step: a column a year with its majors, minors and patches stacked, and a thin grey column beside it for the year's pre-releases, every year from the first to this one. */
export function Years({
  years,
  tags,
  now,
  height = 236,
}: {
  years: readonly YearEvents[];
  tags: readonly ReleaseRow[];
  now: number;
  height?: number;
}) {
  const [ref, width] = useChartWidth<HTMLDivElement>(560);
  const thisYear = new Date(now * 1000).getUTCFullYear();
  const counts = new Map<number, Year>();
  for (const t of tags) {
    if (!t.version) continue;
    const y = new Date(t.time * 1000).getUTCFullYear();
    const row = counts.get(y) ?? { year: y, major: 0, minor: 0, patch: 0, pre: 0 };
    row[stepOf(t)] += 1;
    counts.set(y, row);
  }
  const first = Math.min(years[0]?.year ?? thisYear, ...counts.keys());
  const list: Year[] = [];
  for (let y = first; y <= thisYear; y++)
    list.push(counts.get(y) ?? { year: y, major: 0, minor: 0, patch: 0, pre: 0 });
  const shown = list.slice(-Math.max(1, Math.floor((width - 30) / 56)));
  const gutter = 30;
  const top = 22;
  const base = height - 40;
  const stable = (e: Year) => e.major + e.minor + e.patch;
  const { top: max, ticks } = niceMax(
    Math.max(1, ...shown.map((e) => Math.max(stable(e), e.pre))),
    3,
  );
  const step = (width - gutter) / Math.max(1, shown.length);
  const bw = Math.min(40, step * 0.5);
  const y = (v: number) => base - (v / max) * (base - top);
  const tip = useChartTip(shown.length, (i) => {
    const e = shown[i];
    if (!e) return null;
    const rows: TooltipRow[] = (["major", "minor", "patch"] as StepKey[])
      .filter((k) => e[k as keyof Year] > 0)
      .map((k) => ({
        label: k === "major" ? "Major" : k === "minor" ? "Minor" : "Patch",
        value: String(e[k as keyof Year]),
        tone: stepTone(k),
      }));
    if (e.pre > 0) rows.push({ label: "Pre-release", value: String(e.pre), tone: "past" });
    return <Tooltip title={`${e.year}${e.year === thisYear ? ", so far" : ""}`} rows={rows} />;
  });
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role="group"
        aria-label="Releases a year by step, with the pre-releases beside them. Use the arrow keys to read each year."
        className="focus-ring block overflow-visible rounded-sm"
        {...tip.chart}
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
          const x = cx - bw / 2 - 4;
          const current = e.year === thisYear;
          let acc = 0;
          const dim = tip.at !== null && tip.at !== i;
          return (
            <g key={e.year} opacity={dim ? 0.45 : 1}>
              {STEPS.map((k) => {
                const v = e[k];
                if (v <= 0) return null;
                const y1 = y(acc + v);
                const y0 = y(acc);
                acc += v;
                return (
                  <rect
                    key={k}
                    x={x}
                    y={y1}
                    width={bw}
                    height={Math.max(1, y0 - y1 - 1.5)}
                    rx={2}
                    fill={fill(stepTone(k))}
                  />
                );
              })}
              {e.pre > 0 && (
                <rect
                  x={x + bw + 3}
                  y={y(e.pre)}
                  width={6}
                  height={base - y(e.pre)}
                  rx={2}
                  fill="var(--data-past)"
                />
              )}
              {stable(e) > 0 && (
                <text
                  x={x + bw / 2}
                  y={y(stable(e)) - 6}
                  textAnchor="middle"
                  fontSize={11.5}
                  fontWeight={600}
                  fill="var(--color-text-primary)"
                >
                  {stable(e)}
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
              <rect
                x={gutter + i * step}
                y={top}
                width={step}
                height={base - top}
                fill="transparent"
                {...tip.mark(i)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
