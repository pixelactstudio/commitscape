import { Skeleton } from "@astryxdesign/core/Skeleton";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { RiskTrend, TrendPoint } from "@commitscape/data";
import { ChartFrame, Legend, TableView } from "../charts/common";
import { useHydrated } from "../charts/hydrated";
import { StackedColumns, type Point } from "../charts/Trend";
import { TipCard } from "../charts/Tip";
import { useLazyData } from "../data";
import { CHART } from "../design/tokens";
import { compact, date, grouped } from "../format";
import { Panel } from "../kit/layout";

type Measure = { key: keyof TrendPoint; label: string; colour: string };

const PEOPLE: Measure[] = [
  { key: "active", label: "Active people", colour: "var(--s1)" },
  { key: "bus_factor", label: "Bus Factor", colour: "var(--removed-solid)" },
  { key: "joined", label: "Joined", colour: "var(--green-3)" },
  { key: "went_quiet", label: "Went quiet", colour: "var(--s4)" },
  { key: "islands", label: "Knowledge islands", colour: "var(--s6)" },
];

const TICK = { ...CHART.tick, style: { fontVariantNumeric: "tabular-nums" } } as const;

type Payload = { name?: string; value?: number | null; color?: string; payload?: TrendPoint };

function Tip({ active, payload }: { active?: boolean; payload?: Payload[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload;
  return (
    <div className="rounded-lg border border-line bg-raised text-primary shadow-lg">
      <TipCard title={p?.quarter ?? ""} rows={payload.map((x) => ({ label: x.name ?? "", value: x.value === null || x.value === undefined ? "—" : grouped(x.value), swatch: x.color }))} />
    </div>
  );
}

function Lines({ points, measures, height = 240 }: { points: TrendPoint[]; measures: Measure[]; height?: number }) {
  const hydrated = useHydrated();
  if (!hydrated) return <Skeleton height={height} />;
  return (
    <div style={{ height }} className="-mx-1">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis dataKey="quarter" tick={TICK} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
          <YAxis tickFormatter={(v: number) => compact(v)} tick={TICK} tickLine={false} axisLine={false} width={38} allowDecimals={false} />
          <Tooltip content={<Tip />} cursor={{ stroke: "var(--color-border-emphasized)" }} />
          {measures.map((m) => (
            <Line key={m.key} type="linear" dataKey={m.key} name={m.label} stroke={m.colour} strokeWidth={m.key === "bus_factor" ? 2.5 : 1.75} dot={false} connectNulls={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Whether the project is getting safer: Bus Factor, Active people, who joined and went quiet, Knowledge Islands and commits, one point per quarter over the whole history. */
export function RiskOverTime() {
  const trend = useLazyData<RiskTrend>("/api/risk/trend", {});
  const t = trend.data;
  if (trend.error) {
    return (
      <Panel title="Risk over time" description="Every quarter over the whole history">
        <p className="m-0 type-caption">{trend.error}</p>
      </Panel>
    );
  }
  if (!t) {
    return (
      <Panel title="Risk over time" description="Every quarter over the whole history">
        <Skeleton height={240} />
      </Panel>
    );
  }
  const points = t.points;
  const first = points[0];
  const last = points.at(-1);
  const commits: Point[] = points.map((p) => ({ key: p.quarter, label: p.quarter, title: p.quarter, commits: p.commits }));
  const head = ["Quarter", "Commits", "People", "Active", "Bus Factor", "Joined", "Went quiet", "Islands"];
  const rows = points.map((p) => [p.quarter, p.commits, p.people, p.active, p.bus_factor ?? "—", p.joined, p.went_quiet, p.islands]);
  return (
    <Panel
      title="Risk over time"
      description={first && last ? `Each quarter from ${first.quarter} to ${last.quarter} (to ${date(last.end)}, so the last is partial), whatever the Window: Bus Factor and islands over the year up to each quarter's end, Active over the ${t.basis.active_days} days before it` : "Every quarter over the whole history"}
    >
      {points.length === 0 ? (
        <p className="m-0 type-caption">No commits on the default branch.</p>
      ) : (
        <div className="grid gap-gutter @min-[64rem]:grid-cols-2">
          <ChartFrame label="People and Bus Factor by quarter" summary={`From ${first?.quarter} to ${last?.quarter}: Bus Factor ${first?.bus_factor ?? "none"} then ${last?.bus_factor ?? "none"}, Active people ${first?.active} then ${last?.active}`} table={<TableView title="Risk over time" head={head} rows={rows} />}>
            <div className="flex flex-col gap-2">
              <span className="type-label">People and Bus Factor</span>
              <Lines points={points} measures={PEOPLE} />
              <Legend items={PEOPLE.map((m) => ({ label: m.label, colour: m.colour, mark: "line" as const }))} />
            </div>
          </ChartFrame>
          <ChartFrame label="Commits by quarter" summary={`${grouped(points.reduce((n, p) => n + p.commits, 0))} commits without merges from ${first?.quarter} to ${last?.quarter}`}>
            <div className="flex flex-col gap-2">
              <span className="type-label">Commits without merges</span>
              <StackedColumns plain points={commits} series={[{ key: "commits", label: "Commits", colour: "var(--brand)" }]} unit="commits" height={240} />
            </div>
          </ChartFrame>
        </div>
      )}
    </Panel>
  );
}
