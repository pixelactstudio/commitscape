import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { TipCard } from "../charts/Tip";
import { useHydrated } from "../charts/hydrated";
import { niceTicks } from "../charts/ticks";
import { CHART } from "../design/tokens";
import { compact, date, grouped } from "../format";

const TICK = { ...CHART.tick, style: { fontVariantNumeric: "tabular-nums" } } as const;

export type Series = { key: string; label: string; colour: string };

export type ReleasePoint = { key: string; time: number; note?: string | null } & Record<string, number | string | null | undefined>;

type Payload = { name?: string; value?: number | null; color?: string; payload?: ReleasePoint };

function Tip({ active, payload, unit, series, hint }: { active?: boolean; payload?: Payload[]; unit: string; series: Series[]; hint?: string }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  const values = series.map((s) => ({ s, v: p[s.key] }));
  const known = values.filter((x) => typeof x.v === "number");
  const total = known.reduce((n, x) => n + Number(x.v), 0);
  return (
    <div className="max-w-80 rounded-lg border border-line bg-raised text-primary shadow-lg">
      <TipCard
        title={`${p.key}, ${date(p.time)}`}
        value={known.length > 0 ? grouped(total) : "Not counted"}
        unit={known.length > 0 ? unit : undefined}
        rows={series.length > 1 ? known.map((x) => ({ label: x.s.label, value: grouped(Number(x.v)), swatch: x.s.colour })) : []}
        body={known.length === 0 && p.note ? p.note : undefined}
        hint={hint}
      />
    </div>
  );
}

/** One column per release, oldest on the left, its measures stacked; a release whose measure was not counted has no column and its tooltip says why. A click on a column picks that release. */
export function ReleaseColumns({ points, series, unit, height = 220, onPick }: { points: ReleasePoint[]; series: Series[]; unit: string; height?: number; onPick?: (name: string) => void }) {
  const hydrated = useHydrated();
  const ticks = niceTicks(Math.max(0, ...points.map((p) => series.reduce((n, s) => n + (typeof p[s.key] === "number" ? Number(p[s.key]) : 0), 0))));
  if (!hydrated) return <Skeleton height={height} />;
  return (
    <div style={{ height }} className={`fade -mx-1 ${onPick ? "[&_.recharts-surface]:cursor-pointer" : ""}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={points}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          barCategoryGap="18%"
          onClick={(s) => {
            const i = Number(s?.activeTooltipIndex);
            const p = Number.isInteger(i) ? points[i] : undefined;
            if (p && onPick) onPick(p.key);
          }}
        >
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis dataKey="key" tick={TICK} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={16} />
          <YAxis tickFormatter={(v: number) => compact(v)} tick={TICK} tickLine={false} axisLine={false} width={42} allowDecimals={false} ticks={ticks} domain={[0, ticks.at(-1) ?? 1]} />
          <Tooltip content={<Tip unit={unit} series={series} hint={onPick ? "Select for this release" : undefined} />} cursor={{ fill: "var(--color-overlay-hover)" }} />
          {series.map((s) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} stackId="a" fill={s.colour} maxBarSize={28} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

type LinePayload = { name?: string; value?: number | null; color?: string; payload?: ReleasePoint };

function LineTip({ active, payload }: { active?: boolean; payload?: LinePayload[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]?.payload;
  if (!p) return null;
  return (
    <div className="rounded-lg border border-line bg-raised text-primary shadow-lg">
      <TipCard title={`${p.key}, ${date(p.time)}`} rows={payload.map((x) => ({ label: x.name ?? "", value: x.value === null || x.value === undefined ? "—" : `${grouped(Math.round(x.value * 10) / 10)} days`, swatch: x.color }))} />
    </div>
  );
}

/** Measures in days per release as lines, oldest release on the left; a release without the measure leaves a gap. */
export function ReleaseLines({ points, series, height = 220, onPick }: { points: ReleasePoint[]; series: Series[]; height?: number; onPick?: (name: string) => void }) {
  const hydrated = useHydrated();
  if (!hydrated) return <Skeleton height={height} />;
  return (
    <div style={{ height }} className={`fade -mx-1 ${onPick ? "[&_.recharts-surface]:cursor-pointer" : ""}`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={points}
          margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
          onClick={(s) => {
            const i = Number(s?.activeTooltipIndex);
            const p = Number.isInteger(i) ? points[i] : undefined;
            if (p && onPick) onPick(p.key);
          }}
        >
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis dataKey="key" tick={TICK} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={16} />
          <YAxis tickFormatter={(v: number) => compact(v)} tick={TICK} tickLine={false} axisLine={false} width={42} />
          <Tooltip content={<LineTip />} cursor={{ stroke: "var(--color-border-emphasized)" }} />
          {series.map((s) => (
            <Line key={s.key} type="linear" dataKey={s.key} name={s.label} stroke={s.colour} strokeWidth={2} dot={{ r: 2.5 }} connectNulls={false} isAnimationActive={false} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
