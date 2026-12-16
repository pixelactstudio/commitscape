import type { Params, RiskTrend, TrendPoint } from "@commitscape/data";
import { useLazyData } from "../data";
import { grouped } from "../format";
import { Col, fill, SecHead, SectionState, SkelBars, useChartWidth } from "../sheet";
import { PairTrends } from "./PairTrends";

const QUARTERS = 12;
const ROW = 68;
const GX = 128;
const DAY = 86_400;
const SPANS: Record<string, number> = { "30d": 30, "90d": 90, "1y": 365 };

type Measure = {
  name: string;
  key: "bus_factor" | "islands" | "active" | "went_quiet";
  kind: "step" | "line" | "bars";
};

const MEASURES: Measure[] = [
  { name: "Bus Factor", key: "bus_factor", kind: "step" },
  { name: "Knowledge Islands", key: "islands", kind: "line" },
  { name: "Active people", key: "active", kind: "bars" },
  { name: "Went quiet", key: "went_quiet", kind: "bars" },
];

function Chart({ points, from, width }: { points: TrendPoint[]; from: number; width: number }) {
  const n = points.length;
  const step = (width - GX) / Math.max(1, n);
  const height = 22 + MEASURES.length * ROW;
  const base = 22 + MEASURES.length * ROW - 22;
  const years = points
    .map((p, i) => ({
      i,
      year: new Date(p.start * 1000).getUTCFullYear(),
      first: new Date(p.start * 1000).getUTCMonth() < 3,
    }))
    .filter((y) => y.first);
  return (
    <svg
      width={width}
      height={height}
      role="img"
      aria-label={`Risk a quarter at a time, from ${points[0]?.quarter ?? ""} to ${points.at(-1)?.quarter ?? ""}`}
      className="block"
    >
      {MEASURES.map((m, k) => {
        const y0 = 22 + k * ROW;
        const y1 = y0 + ROW - 22;
        const values = points.map((p) => p[m.key] ?? 0);
        const max = Math.max(1, ...values) * 1.15;
        const y = (v: number) => y1 - (v / max) * (y1 - y0);
        const now = points.at(-1)?.[m.key];
        const was = points[0]?.[m.key];
        const nowText = now === null || now === undefined ? "–" : grouped(now);
        const wasText =
          m.key === "went_quiet"
            ? "this quarter"
            : `from ${was === null || was === undefined ? "–" : grouped(was)}`;
        const pts = values.map((v, i) => [GX + i * step + step / 2, y(v)] as const);
        const path =
          m.kind === "step"
            ? `${pts.map((p, i) => (i === 0 ? `M${GX} ${p[1]}` : `H${p[0] - step / 2} V${p[1]}`)).join(" ")} H${width}`
            : pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0]} ${p[1]}`).join(" ");
        const last = pts.at(-1);
        return (
          <g key={m.key}>
            <text x={0} y={y0 + 12} fontSize={12} fill="var(--color-text-secondary)">
              {m.name}
            </text>
            <text
              x={0}
              y={y0 + 34}
              fontSize={17}
              fontWeight={500}
              fill="var(--color-text-primary)"
              className="tabular-nums"
            >
              {nowText}
              <tspan dx={6} fontSize={11} fontWeight={400} fill="var(--color-text-tertiary)">
                {wasText}
              </tspan>
            </text>
            <line x1={GX} x2={width} y1={y1} y2={y1} stroke="var(--chart-axis)" />
            {m.kind === "bars" ? (
              points.map((p, i) => {
                const v = p[m.key] ?? 0;
                if (v <= 0) return null;
                return (
                  <rect
                    key={p.quarter}
                    x={GX + i * step + 3}
                    y={y(v)}
                    width={Math.max(2, step - 6)}
                    height={y1 - y(v)}
                    rx={2}
                    fill={p.end >= from ? fill("brand") : "var(--data-past)"}
                  >
                    <title>{`${p.quarter}: ${grouped(v)}`}</title>
                  </rect>
                );
              })
            ) : (
              <>
                <path
                  d={path}
                  fill="none"
                  stroke={fill("brand")}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {m.kind === "line" && last && (
                  <circle
                    cx={last[0]}
                    cy={last[1]}
                    r={3.5}
                    fill={fill("brand")}
                    stroke="var(--color-bg-page)"
                    strokeWidth={1.5}
                  />
                )}
              </>
            )}
          </g>
        );
      })}
      {years.map((y) => (
        <g key={y.year}>
          <line
            x1={GX + y.i * step}
            x2={GX + y.i * step}
            y1={base}
            y2={base + 4}
            stroke="var(--chart-axis)"
          />
          <text x={GX + y.i * step + 3} y={base + 16} className="t-tick" fill="var(--chart-tick)">
            {y.year}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** Whether the project is getting safer: Bus Factor, Knowledge Islands, Active people and who went quiet, a quarter at a time over the last three years, the Window's quarters in purple. */
export function Trend({ asked }: { asked: Params }) {
  const trend = useLazyData<RiskTrend>("/api/risk/trend", {});
  const [ref, width] = useChartWidth<HTMLDivElement>(418);
  const points = trend.data?.points.slice(-QUARTERS) ?? [];
  const end = points.at(-1)?.end ?? 0;
  const from =
    typeof asked.from === "number"
      ? asked.from
      : asked.window && SPANS[asked.window]
        ? end - (SPANS[asked.window] ?? 0) * DAY
        : 0;
  return (
    <Col className="lg:flex-[419_1_0%]">
      <SecHead
        title="Risk trend"
        sub={`A quarter at a time${points.length >= QUARTERS ? ", the last three years" : ""}.`}
      />
      <div ref={ref} className="w-full">
        {trend.error ? (
          <SectionState
            kind="error"
            title="The trend could not be read"
            text={trend.error}
            minHeight={294}
          />
        ) : !trend.data ? (
          <SkelBars h={294} n={12} />
        ) : points.length === 0 ? (
          <SectionState
            title="No quarter yet"
            text="There are no commits on the default branch."
            minHeight={294}
          />
        ) : (
          <Chart points={points} from={from} width={width} />
        )}
      </div>
      {trend.data && <PairTrends pairs={trend.data.pairs ?? []} quarters={QUARTERS} />}
    </Col>
  );
}
