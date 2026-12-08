import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Legend } from "../charts/common";
import { useHydrated } from "../charts/hydrated";
import { TipCard } from "../charts/Tip";
import { CHART } from "../design/tokens";
import { compact, grouped } from "../format";

const TICK = { ...CHART.tick, style: { fontVariantNumeric: "tabular-nums" } } as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** A period's short name on an axis: "12 Jan" for a week, "Jan 2025" for a month. */
export function periodLabel(step: string, start: number): string {
  const d = new Date(start * 1000);
  const month = MONTHS[d.getUTCMonth()] ?? "";
  return step === "week" ? `${d.getUTCDate()} ${month}` : `${month} ${d.getUTCFullYear()}`;
}

/** A period's full name: "Week of 12 Jan 2025" or "Jan 2025". */
export function periodTitle(step: string, start: number): string {
  const d = new Date(start * 1000);
  const month = MONTHS[d.getUTCMonth()] ?? "";
  return step === "week" ? `Week of ${d.getUTCDate()} ${month} ${d.getUTCFullYear()}` : `${month} ${d.getUTCFullYear()}`;
}

export type Row = { key: string; label: string; title: string } & Record<string, number | string>;

export type Measure = { key: string; label: string; colour: string; dash?: boolean };

type Payload = { name?: string; value?: number | null; color?: string; payload?: Row };

function Tip({ active, payload, unit, absolute = false }: { active?: boolean; payload?: Payload[]; unit?: string; absolute?: boolean }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  return (
    <div className="rounded-lg border border-line bg-raised text-primary shadow-lg">
      <TipCard
        title={row?.title ?? ""}
        kicker={unit}
        rows={payload.map((x) => ({ label: x.name ?? "", value: x.value === null || x.value === undefined ? "—" : grouped(absolute ? Math.abs(x.value) : x.value), swatch: x.color }))}
      />
    </div>
  );
}

/** Several measures as lines over time, one point per period; the axis starts at zero unless a value is below it. */
export function LinesChart({ rows, measures, height = 220, unit }: { rows: Row[]; measures: Measure[]; height?: number; unit?: string }) {
  const hydrated = useHydrated();
  if (!hydrated) return <Skeleton height={height} />;
  return (
    <div className="flex flex-col gap-2">
      <div style={{ height }} className="-mx-1">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={24} />
            <YAxis tickFormatter={(v: number) => compact(v)} tick={TICK} tickLine={false} axisLine={false} width={42} allowDecimals={false} domain={[0, "auto"]} />
            <Tooltip content={<Tip unit={unit} />} cursor={{ stroke: "var(--color-border-emphasized)" }} />
            {measures.map((m) => (
              <Line key={m.key} type="linear" dataKey={m.key} name={m.label} stroke={m.colour} strokeWidth={2} strokeDasharray={m.dash ? "4 3" : undefined} dot={false} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Legend items={measures.map((m) => ({ label: m.label, colour: m.colour, mark: m.dash ? ("dash" as const) : ("line" as const) }))} />
    </div>
  );
}

/** Measures that add up drawn above the axis and measures that take away drawn below it, one column per period. */
export function UpDownChart({ rows, up, down, height = 220, unit }: { rows: Row[]; up: Measure[]; down: Measure[]; height?: number; unit?: string }) {
  const hydrated = useHydrated();
  if (!hydrated) return <Skeleton height={height} />;
  const drawn = rows.map((r) => ({ ...r, ...Object.fromEntries(down.map((m) => [m.key, -Number(r[m.key] ?? 0)])) }));
  return (
    <div className="flex flex-col gap-2">
      <div style={{ height }} className="-mx-1">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={drawn} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} stackOffset="sign" barCategoryGap="18%">
            <CartesianGrid vertical={false} stroke={CHART.grid} />
            <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={18} />
            <YAxis tickFormatter={(v: number) => compact(Math.abs(v))} tick={TICK} tickLine={false} axisLine={false} width={42} allowDecimals={false} />
            <Tooltip content={<Tip unit={unit} absolute />} cursor={{ fill: "var(--color-overlay-hover)" }} />
            {[...up, ...down].map((m) => (
              <Bar key={m.key} dataKey={m.key} name={m.label} stackId="a" fill={m.colour} maxBarSize={24} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[...up, ...down].map((m) => ({ label: m.label, colour: m.colour }))} />
    </div>
  );
}
