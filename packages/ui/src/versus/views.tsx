import { useState, type ReactNode } from "react";
import { Crown } from "lucide-react";
import { windowRows, type VersusFull, type VersusPerson } from "@commitscape/data";
import { compact, grouped } from "../format";
import { Badge, Swatch, cx } from "../sheet/atoms";
import { Segmented } from "../sheet/controls";
import { niceMax, useChartWidth } from "../sheet/chart";
import { SecHead, Section } from "../sheet/layout";
import { SectionState } from "../sheet/states";
import { Tooltip } from "../charts/Tip";
import { useChartTip } from "../charts/tip";
import { SIDE, winnerOf, type Side } from "./tone";
import {
  buckets,
  first,
  formatOf,
  periodsOf,
  quartersOf,
  shownDays,
  streakSpan,
  weekdays,
  type Bucket,
  type VersusSpan,
} from "./model";

const DAY = 86_400;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (d: number) => {
  const t = new Date(d * DAY * 1000);
  return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`;
};
const monthYear = (d: number) => {
  const t = new Date(d * DAY * 1000);
  return `${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}`;
};

const WEEKDAYS = [
  "Mondays",
  "Tuesdays",
  "Wednesdays",
  "Thursdays",
  "Fridays",
  "Saturdays",
  "Sundays",
];

type Pair = { label: string; long: string; a: number | null; b: number | null };

type Form =
  | { kind: "bars"; list: Pair[]; values?: boolean; categories?: boolean; noun: string }
  | { kind: "dumbbell"; list: Pair[]; noun: string }
  | { kind: "lines"; list: Pair[]; noun: string; format: (n: number) => string }
  | {
      kind: "streaks";
      a: { from: number; to: number } | null;
      b: { from: number; to: number } | null;
      range: [number, number];
    }
  | { kind: "totals" };

type View = {
  key: string;
  label: string;
  a: number | null;
  b: number | null;
  lowerWins: boolean;
  winner: Side | "tie" | null;
  format: (n: number) => string;
  form: Form;
  reading: boolean;
};

function median(list: number[]): number | null {
  if (list.length === 0) return null;
  const s = [...list].sort((x, y) => x - y);
  return ((s[Math.floor((s.length - 1) / 2)] ?? 0) + (s[Math.ceil((s.length - 1) / 2)] ?? 0)) / 2;
}

function windowForm(view: string, v: VersusFull, span: Exclude<VersusSpan, "all">): Form {
  const { a, b } = v.people;
  const da = shownDays(a, span);
  const db = shownDays(b, span);
  const range: [number, number] = [da.firstDay, da.firstDay + da.days.length - 1];
  const sum = (d: { firstDay: number; days: readonly number[] }, from: number, to: number) =>
    d.days.reduce((s, n, i) => (d.firstDay + i >= from && d.firstDay + i <= to ? s + n : s), 0);
  const periods = periodsOf(range[0], range[1], span === "1y" ? "month" : "week");
  if (view === "contributions")
    return {
      kind: "bars",
      noun: "contributions",
      list: periods.map((p) => ({
        label: p.label,
        long: p.long,
        a: sum(da, p.from, p.to),
        b: sum(db, p.from, p.to),
      })),
    };
  if (view === "activeDays") {
    const wa = weekdays(da);
    const wb = weekdays(db);
    return {
      kind: "bars",
      categories: true,
      noun: "active days",
      list: WEEKDAYS.map((d, i) => ({
        label: d.slice(0, 3),
        long: d,
        a: wa[i] ?? 0,
        b: wb[i] ?? 0,
      })),
    };
  }
  if (view === "longestStreak")
    return { kind: "streaks", a: streakSpan(da), b: streakSpan(db), range };
  const ma = a.merged;
  const mb = b.merged;
  if (!ma || !mb) return { kind: "totals" };
  const inside = (list: typeof ma, from: number, to: number) =>
    list.filter((m) => m.day >= from && m.day <= to);
  if (view === "prsMerged")
    return {
      kind: "bars",
      noun: "merged",
      list: periods.map((p) => ({
        label: p.label,
        long: p.long,
        a: inside(ma, p.from, p.to).length,
        b: inside(mb, p.from, p.to).length,
      })),
    };
  if (view === "linesAdded")
    return {
      kind: "bars",
      values: true,
      categories: true,
      noun: "lines added",
      list: quartersOf(range[0], range[1]).map((p) => ({
        label: p.label,
        long: p.long,
        a: inside(ma, p.from, p.to).reduce((s, m) => s + m.added, 0),
        b: inside(mb, p.from, p.to).reduce((s, m) => s + m.added, 0),
      })),
    };
  if (view === "hoursToMerge")
    return {
      kind: "lines",
      noun: "median time to merge",
      format: formatOf("hoursToMerge", 0, 0),
      list: periods.map((p) => ({
        label: p.label,
        long: p.long,
        a: median(inside(ma, p.from, p.to).map((m) => m.hours)),
        b: median(inside(mb, p.from, p.to).map((m) => m.hours)),
      })),
    };
  return { kind: "totals" };
}

function allForm(view: string, v: VersusFull): Form {
  const { a, b } = v.people;
  const years = [...new Set([...a.years, ...b.years].map((y) => y.year))].sort((x, y) => x - y);
  const of = (p: VersusPerson, year: number, k: "commits" | "reviews") =>
    p.years.find((y) => y.year === year)?.[k] ?? 0;
  const from = years.findIndex((y) => of(a, y, "commits") + of(b, y, "commits") > 0);
  const kept = from < 0 ? [] : years.slice(from);
  if (kept.length < 2) return { kind: "totals" };
  const list = (k: "commits" | "reviews"): Pair[] =>
    kept.map((y) => ({ label: String(y), long: String(y), a: of(a, y, k), b: of(b, y, k) }));
  if (view === "commits") return { kind: "bars", noun: "commits", list: list("commits") };
  if (view === "reviews") return { kind: "dumbbell", noun: "reviews", list: list("reviews") };
  return { kind: "totals" };
}

function viewsOf(
  v: VersusFull,
  mode: "window" | "all",
  span: VersusSpan,
  reading: boolean,
): View[] {
  const wa = span !== "all" ? v.people.a.windows?.[span] : undefined;
  const wb = span !== "all" ? v.people.b.windows?.[span] : undefined;
  const windowed = mode === "window" && span !== "all" && wa && wb;
  const list = windowed ? windowRows(wa, wb) : v.rows;
  return list.map((r) => ({
    key: r.view,
    label: r.view === "surviving" ? "Surviving Lines" : r.label.replace(", merged", ""),
    a: r.a,
    b: r.b,
    lowerWins: r.view === "hoursToMerge",
    winner: winnerOf({ a: r.a, b: r.b, lowerWins: r.view === "hoursToMerge", winner: r.winner }),
    format: formatOf(r.view, r.a, r.b),
    form: windowed ? windowForm(r.view, v, span) : allForm(r.view, v),
    reading,
  }));
}

const TOP = 14;
const PLOT = 58;
const AXIS = 16;

function Frame({
  width,
  scale,
  labels,
  ends,
  band,
  children,
  chart,
  label,
}: {
  width: number;
  scale?: string;
  labels?: { x: number; text: string }[];
  ends?: [string, string];
  band?: { x: number; w: number } | null;
  children: ReactNode;
  chart?: object;
  label: string;
}) {
  const h = TOP + PLOT + AXIS + 4;
  return (
    <svg
      width={width}
      height={h}
      role="group"
      aria-label={`${label}. Use the arrow keys to read each mark.`}
      className="focus-ring block overflow-visible rounded-sm"
      {...chart}
    >
      {band && (
        <rect
          x={band.x}
          y={TOP - 2}
          width={band.w}
          height={PLOT + 2}
          rx={3}
          fill="var(--color-bg-hover)"
        />
      )}
      {scale && (
        <text x={0} y={9} className="t-tick" fill="var(--chart-tick)">
          {scale}
        </text>
      )}
      <line
        x1={0}
        x2={width}
        y1={TOP + PLOT + 0.5}
        y2={TOP + PLOT + 0.5}
        stroke="var(--chart-axis)"
      />
      {children}
      {labels?.map((l) => (
        <text
          key={`${l.x}${l.text}`}
          x={l.x}
          y={TOP + PLOT + AXIS}
          textAnchor="middle"
          className="t-tick"
          fill="var(--chart-tick)"
        >
          {l.text}
        </text>
      ))}
      {ends && (
        <>
          <text x={0} y={TOP + PLOT + AXIS} className="t-tick" fill="var(--chart-tick)">
            {ends[0]}
          </text>
          <text
            x={width}
            y={TOP + PLOT + AXIS}
            textAnchor="end"
            className="t-tick"
            fill="var(--chart-tick)"
          >
            {ends[1]}
          </text>
        </>
      )}
    </svg>
  );
}

function usePairTip(
  list: readonly Pair[],
  names: Record<Side, string>,
  noun: string,
  fmt = grouped,
) {
  return useChartTip(list.length, (i) => {
    const p = list[i];
    if (!p) return null;
    return (
      <Tooltip
        title={`${p.long}, ${noun}`}
        rows={(["a", "b"] as const).map((s) => ({
          label: names[s],
          value: p[s] === null ? "none" : fmt(p[s] ?? 0),
          colour: SIDE[s].fill,
        }))}
      />
    );
  });
}

function Bars({
  form,
  width,
  names,
}: {
  form: Extract<Form, { kind: "bars" }>;
  width: number;
  names: Record<Side, string>;
}) {
  const { list } = form;
  const max = Math.max(1, ...list.flatMap((p) => [p.a ?? 0, p.b ?? 0]));
  const { top } = niceMax(max, 1);
  const step = width / Math.max(1, list.length);
  const bw = Math.max(1.5, Math.min(form.values ? 22 : 12, step * 0.36));
  const y = (n: number) => TOP + PLOT - (Math.min(n, top) / top) * (PLOT - (form.values ? 12 : 0));
  const tip = usePairTip(list, names, form.noun);
  const ends: [string, string] | undefined = form.categories
    ? undefined
    : [list[0]?.long ?? "", list.at(-1)?.long ?? ""];
  return (
    <Frame
      width={width}
      scale={form.values ? undefined : compact(top)}
      ends={ends}
      labels={
        form.categories
          ? list.map((p, i) => ({ x: i * step + step / 2, text: p.label }))
          : undefined
      }
      band={tip.at === null ? null : { x: tip.at * step, w: step }}
      chart={tip.chart}
      label={`${form.noun} side by side`}
    >
      {list.map((p, i) => {
        const cx = i * step + step / 2;
        return (
          <g key={p.long}>
            {(["a", "b"] as const).map((s) => {
              const n = p[s] ?? 0;
              const x = s === "a" ? cx - bw - 1 : cx + 1;
              return (
                <g key={s}>
                  {n > 0 && (
                    <rect
                      x={x}
                      y={y(n)}
                      width={bw}
                      height={TOP + PLOT - y(n)}
                      rx={Math.min(2, bw / 3)}
                      fill={SIDE[s].fill}
                    />
                  )}
                  {form.values && (
                    <text
                      x={x + bw / 2}
                      y={y(n) - 4}
                      textAnchor="middle"
                      className="t-tick"
                      fill={SIDE[s].ink}
                    >
                      {compact(n)}
                    </text>
                  )}
                </g>
              );
            })}
            <rect
              x={i * step}
              y={TOP}
              width={step}
              height={PLOT}
              fill="transparent"
              {...tip.mark(i)}
            />
          </g>
        );
      })}
    </Frame>
  );
}

function Dumbbell({
  form,
  width,
  names,
}: {
  form: Extract<Form, { kind: "dumbbell" }>;
  width: number;
  names: Record<Side, string>;
}) {
  const { list } = form;
  const { top } = niceMax(Math.max(1, ...list.flatMap((p) => [p.a ?? 0, p.b ?? 0])), 1);
  const step = width / Math.max(1, list.length);
  const y = (n: number) => TOP + PLOT - (n / top) * PLOT;
  const tip = usePairTip(list, names, form.noun);
  return (
    <Frame
      width={width}
      scale={compact(top)}
      ends={[list[0]?.long ?? "", list.at(-1)?.long ?? ""]}
      band={tip.at === null ? null : { x: tip.at * step, w: step }}
      chart={tip.chart}
      label={`${form.noun} side by side`}
    >
      {list.map((p, i) => {
        const cx = i * step + step / 2;
        const ya = y(p.a ?? 0);
        const yb = y(p.b ?? 0);
        return (
          <g key={p.long}>
            <line x1={cx} x2={cx} y1={ya} y2={yb} stroke="var(--chart-axis)" strokeWidth={1.5} />
            <circle cx={cx} cy={ya} r={3} fill={SIDE.a.fill} />
            <circle cx={cx} cy={yb} r={3} fill={SIDE.b.fill} />
            <rect
              x={i * step}
              y={TOP}
              width={step}
              height={PLOT}
              fill="transparent"
              {...tip.mark(i)}
            />
          </g>
        );
      })}
    </Frame>
  );
}

function Lines({
  form,
  width,
  names,
}: {
  form: Extract<Form, { kind: "lines" }>;
  width: number;
  names: Record<Side, string>;
}) {
  const { list } = form;
  const { top } = niceMax(Math.max(1, ...list.flatMap((p) => [p.a ?? 0, p.b ?? 0])), 1);
  const step = width / Math.max(1, list.length);
  const y = (n: number) => TOP + PLOT - (Math.min(n, top) / top) * PLOT;
  const tip = usePairTip(list, names, form.noun, form.format);
  const path = (s: Side) =>
    list
      .map((p, i) => {
        const n = p[s];
        if (n === null) return null;
        const prev = i > 0 ? list[i - 1]?.[s] : null;
        return `${prev === null || prev === undefined ? "M" : "L"}${i * step + step / 2},${y(n)}`;
      })
      .filter(Boolean)
      .join(" ");
  return (
    <Frame
      width={width}
      scale={form.format(top)}
      ends={[list[0]?.long ?? "", list.at(-1)?.long ?? ""]}
      band={tip.at === null ? null : { x: tip.at * step, w: step }}
      chart={tip.chart}
      label={`${form.noun} side by side`}
    >
      {(["b", "a"] as const).map((s) => (
        <g key={s}>
          <path d={path(s)} fill="none" stroke={SIDE[s].fill} strokeWidth={1.75} />
          {list.map((p, i) => {
            const n = p[s];
            const lone =
              n !== null &&
              (list[i - 1]?.[s] ?? null) === null &&
              (list[i + 1]?.[s] ?? null) === null;
            return lone ? (
              <circle key={p.long} cx={i * step + step / 2} cy={y(n)} r={2} fill={SIDE[s].fill} />
            ) : null;
          })}
        </g>
      ))}
      {list.map((p, i) => (
        <rect
          key={p.long}
          x={i * step}
          y={TOP}
          width={step}
          height={PLOT}
          fill="transparent"
          {...tip.mark(i)}
        />
      ))}
    </Frame>
  );
}

function Streaks({
  form,
  width,
  names,
}: {
  form: Extract<Form, { kind: "streaks" }>;
  width: number;
  names: Record<Side, string>;
}) {
  const [from, to] = form.range;
  const x = (d: number) => ((d - from) / Math.max(1, to - from)) * width;
  const runs = (["a", "b"] as const).filter((s) => form[s] !== null);
  const tip = useChartTip(runs.length, (i) => {
    const s = runs[i];
    const r = s ? form[s] : null;
    if (!s || !r) return null;
    const n = r.to - r.from + 1;
    return (
      <Tooltip
        title={`${names[s]}’s longest streak`}
        rows={[
          {
            label: `${short(r.from)} – ${short(r.to)}`,
            value: `${grouped(n)} ${n === 1 ? "day" : "days"}`,
            colour: SIDE[s].fill,
          },
        ]}
      />
    );
  });
  return (
    <Frame
      width={width}
      ends={[monthYear(from), monthYear(to)]}
      chart={tip.chart}
      label="The longest streaks"
    >
      {(["a", "b"] as const).map((s, row) => {
        const r = form[s];
        const cy = TOP + 14 + row * 26;
        if (!r)
          return (
            <text key={s} x={0} y={cy + 4} className="t-tick" fill="var(--chart-tick)">
              No streak
            </text>
          );
        const x0 = x(r.from);
        const w = Math.max(4, x(r.to + 1) - x0);
        const words = `${short(r.from)} – ${short(r.to)}`;
        const right = x0 + w + 6 + words.length * 5.6 <= width;
        const i = runs.indexOf(s);
        return (
          <g key={s}>
            <line x1={0} x2={width} y1={cy} y2={cy} stroke="var(--chart-grid)" />
            <rect
              x={x0}
              y={cy - 5}
              width={w}
              height={10}
              rx={2}
              fill={SIDE[s].fill}
              opacity={tip.at === null || tip.at === i ? 1 : 0.5}
              {...tip.mark(i)}
            />
            <text
              x={right ? x0 + w + 6 : x0 - 6}
              y={cy + 3.5}
              textAnchor={right ? "start" : "end"}
              className="t-tick"
              fill={SIDE[s].ink}
            >
              {words}
            </text>
          </g>
        );
      })}
    </Frame>
  );
}

function Totals({ view, width }: { view: View; width: number }) {
  const most = Math.max(view.a ?? 0, view.b ?? 0);
  const least = Math.min(view.a ?? Infinity, view.b ?? Infinity);
  const share = (n: number | null) =>
    n === null || most <= 0 ? 0 : view.lowerWins ? least / Math.max(n, 0.01) : n / most;
  return (
    <svg width={width} height={TOP + PLOT + AXIS + 4} aria-hidden className="block">
      {(["a", "b"] as const).map((s, row) => {
        const cy = TOP + 14 + row * 26;
        const w = share(view[s]) * width;
        return (
          <g key={s}>
            <rect x={0} y={cy - 5} width={width} height={10} rx={2} fill="var(--chart-grid)" />
            {w > 0 && <rect x={0} y={cy - 5} width={w} height={10} rx={2} fill={SIDE[s].fill} />}
          </g>
        );
      })}
      <text x={0} y={TOP + PLOT + AXIS} className="t-tick" fill="var(--chart-tick)">
        {view.lowerWins ? "Shorter bar is slower" : "Totals"}
      </text>
    </svg>
  );
}

function FormOf({ view, names }: { view: View; names: Record<Side, string> }) {
  const [ref, width] = useChartWidth<HTMLDivElement>(240);
  const f = view.form;
  return (
    <div ref={ref} className="w-full">
      {f.kind === "bars" ? (
        <Bars form={f} width={width} names={names} />
      ) : f.kind === "dumbbell" ? (
        <Dumbbell form={f} width={width} names={names} />
      ) : f.kind === "lines" ? (
        <Lines form={f} width={width} names={names} />
      ) : f.kind === "streaks" ? (
        <Streaks form={f} width={width} names={names} />
      ) : (
        <Totals view={view} width={width} />
      )}
    </div>
  );
}

function Figure({ view, side }: { view: View; side: Side }) {
  const n = view[side];
  const lead = view.winner === side;
  return (
    <span
      className={cx("flex items-center gap-1.5", side === "b" && "flex-row-reverse")}
      title={n === null && !view.reading ? "not known" : undefined}
    >
      <Swatch colour={SIDE[side].fill} />
      <span
        className="t-figure-m tabular-nums whitespace-nowrap"
        style={{ color: lead ? SIDE[side].ink : "var(--color-text-secondary)" }}
      >
        {n === null ? (
          view.reading ? (
            <span className="t-small text-ink-3">Reading</span>
          ) : (
            "–"
          )
        ) : (
          view.format(n)
        )}
      </span>
    </span>
  );
}

function Tile({ view, names }: { view: View; names: Record<Side, string> }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 border-rule xl:[&:not(:nth-child(4n+1))]:border-l xl:[&:not(:nth-child(4n+1))]:pl-5">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="truncate t-body-m text-ink">{view.label}</span>
          {view.lowerWins && <span className="t-micro text-ink-3">lower wins</span>}
        </span>
        {view.winner === "tie" ? (
          <Badge>Tie</Badge>
        ) : view.winner ? (
          <Badge tone={SIDE[view.winner].badge}>
            <Crown size={11} aria-hidden />
            {names[view.winner]}
          </Badge>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2">
        <Figure view={view} side="a" />
        <Figure view={view} side="b" />
      </div>
      <FormOf view={view} names={names} />
    </div>
  );
}

/** Each view with its own form and its own winner, never a total: the Window's views, or everything GitHub and the read repositories show of them; `reading` says a missing number is still on its way. */
export function ViewByView({
  v,
  span,
  reading = false,
}: {
  v: VersusFull;
  span: VersusSpan;
  reading?: boolean;
}) {
  const windowed = span !== "all" && !!v.people.a.windows && !!v.people.b.windows;
  const [chosen, setChosen] = useState<"window" | "all">("window");
  const mode = windowed ? chosen : "all";
  const views = viewsOf(v, mode, span, reading);
  const names = { a: first(v.people.a), b: first(v.people.b) };
  return (
    <Section label="View by view">
      <div className="flex w-full min-w-0 flex-col gap-5">
        <SecHead
          title="View by view"
          sub={
            mode === "window"
              ? "Each view has its own winner, in the Window, as GitHub counts it."
              : "Each view has its own winner, all time. Lines that still run count only repositories commitscape has read."
          }
          right={
            windowed && (
              <Segmented
                label="Which numbers"
                value={mode}
                onChange={setChosen}
                options={[
                  { value: "window", label: "Window" },
                  { value: "all", label: "All time" },
                ]}
              />
            )
          }
        />
        <div
          className={cx(
            "grid w-full grid-cols-1 gap-x-5 gap-y-8 sm:grid-cols-2",
            views.length % 4 === 0 ? "xl:grid-cols-4" : "xl:grid-cols-3",
          )}
        >
          {views.map((view) => (
            <Tile key={view.key} view={view} names={names} />
          ))}
        </div>
      </div>
    </Section>
  );
}

const M_TOP = 20;
const M_PLOT = 154;

function cutOf(list: readonly Bucket[]): { top: number; ticks: number[] } {
  const all = list.flatMap((k) => [k.a, k.b]).sort((x, y) => y - x);
  const [peak = 0, next = 0] = all;
  return niceMax(peak > next * 2 && next > 0 ? next * 1.1 : Math.max(1, peak), 4);
}

function Lines2({ list, names }: { list: readonly Bucket[]; names: Record<Side, string> }) {
  const [ref, width] = useChartWidth<HTMLDivElement>(1079);
  const gutter = 34;
  const right = 64;
  const plot = Math.max(80, width - gutter - right);
  const { top, ticks } = cutOf(list);
  const step = list.length > 1 ? plot / (list.length - 1) : plot;
  const x = (i: number) => gutter + (list.length > 1 ? i * step : plot / 2);
  const y = (n: number) => M_TOP + M_PLOT - (Math.min(n, top) / top) * M_PLOT;
  const base = M_TOP + M_PLOT;
  const every = Math.max(1, Math.ceil(52 / Math.max(1, step)));
  const led = step >= 34;
  const height = base + 26 + (led ? 30 : 0);
  const tip = useChartTip(list.length, (i) => {
    const k = list[i];
    if (!k) return null;
    return (
      <Tooltip
        title={k.long}
        rows={(["a", "b"] as const).map((s) => ({
          label: names[s],
          value: grouped(k[s]),
          colour: SIDE[s].fill,
        }))}
      />
    );
  });
  const line = (s: Side) => list.map((k, i) => `${i ? "L" : "M"}${x(i)},${y(k[s])}`).join(" ");
  const area = (s: Side) => `${line(s)} L${x(list.length - 1)},${base} L${x(0)},${base} Z`;
  const last = list.length - 1;
  const ends = (["a", "b"] as const).map((s) => ({ s, y: y(list[last]?.[s] ?? 0) }));
  const [ea, eb] = ends as [{ s: Side; y: number }, { s: Side; y: number }];
  if (Math.abs(ea.y - eb.y) < 14) {
    const mid = (ea.y + eb.y) / 2;
    const up = ea.y <= eb.y ? ea : eb;
    const down = up === ea ? eb : ea;
    up.y = mid - 7;
    down.y = mid + 7;
  }
  return (
    <div ref={ref} className="w-full">
      <svg
        width={width}
        height={height}
        role="group"
        aria-label="Contributions side by side. Use the arrow keys to read each period."
        className="focus-ring block overflow-visible rounded-sm"
        {...tip.chart}
      >
        {tip.at !== null && (
          <rect
            x={x(tip.at) - Math.min(step, 60) / 2}
            y={M_TOP}
            width={Math.min(step, 60)}
            height={M_PLOT}
            rx={3}
            fill="var(--color-bg-hover)"
          />
        )}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={gutter}
              x2={gutter + plot}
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
        {(["b", "a"] as const).map((s) => (
          <g key={s}>
            <path d={area(s)} fill={SIDE[s].fill} opacity={0.08} />
            <path d={line(s)} fill="none" stroke={SIDE[s].fill} strokeWidth={2} />
            {list.map((k, i) => (
              <circle
                key={k.key}
                cx={x(i)}
                cy={y(k[s])}
                r={tip.at === i ? 4.5 : 3.5}
                fill="var(--color-bg-primary)"
                stroke={SIDE[s].fill}
                strokeWidth={2}
              />
            ))}
            {list.map((k, i) =>
              k[s] > top ? (
                <text
                  key={`cut${k.key}`}
                  x={x(i) + 7}
                  y={M_TOP - 6}
                  className="t-tick"
                  fontWeight={600}
                  fill={SIDE[s].ink}
                >
                  {grouped(k[s])}, cut at the scale
                </text>
              ) : null,
            )}
          </g>
        ))}
        {[ea, eb].map((e) => (
          <text
            key={e.s}
            x={x(last) + 9}
            y={e.y + 4}
            className="t-tick"
            fontWeight={600}
            fill={SIDE[e.s].ink}
          >
            {names[e.s]}
          </text>
        ))}
        {list.map((k, i) =>
          i % every === 0 || i === last ? (
            <text
              key={k.key}
              x={x(i)}
              y={base + 17}
              textAnchor="middle"
              className="t-tick"
              fill="var(--chart-tick)"
            >
              {i % every === 0 ? k.label : ""}
            </text>
          ) : null,
        )}
        {led && (
          <g>
            <text x={0} y={base + 47} className="t-tick" fill="var(--chart-tick)">
              Led
            </text>
            {list.map((k, i) => {
              const who: Side | null = k.a > k.b ? "a" : k.b > k.a ? "b" : null;
              const text = grouped(Math.max(k.a, k.b));
              const w = text.length * 6.6 + 12;
              return (
                <g key={k.key}>
                  <rect
                    x={x(i) - w / 2}
                    y={base + 34}
                    width={w}
                    height={18}
                    rx={4}
                    fill={who ? SIDE[who].soft : "var(--color-bg-hover)"}
                    opacity={who ? 0.45 : 1}
                  />
                  <text
                    x={x(i)}
                    y={base + 47}
                    textAnchor="middle"
                    className="t-tick"
                    fontWeight={600}
                    fill={who ? SIDE[who].ink : "var(--chart-tick)"}
                  >
                    {text}
                  </text>
                  <rect
                    x={x(i) - Math.min(step, 60) / 2}
                    y={M_TOP}
                    width={Math.min(step, 60)}
                    height={base - M_TOP}
                    fill="transparent"
                    {...tip.mark(i)}
                  />
                </g>
              );
            })}
          </g>
        )}
        {!led &&
          list.map((k, i) => (
            <rect
              key={k.key}
              x={x(i) - Math.min(step, 60) / 2}
              y={M_TOP}
              width={Math.min(step, 60)}
              height={M_PLOT}
              fill="transparent"
              {...tip.mark(i)}
            />
          ))}
      </svg>
    </div>
  );
}

/** Contributions side by side as two lines, a point a month (a week in a short Window, a year for all time), each named at its end; under each period, who led it and with how many. */
export function MonthByMonth({
  v,
  span,
  now = Date.now() / 1000,
}: {
  v: VersusFull;
  span: VersusSpan;
  you?: string | null;
  now?: number;
}) {
  const { list, unit } = buckets(v, span, now);
  const title = span === "all" ? "Year by year" : span === "1y" ? "Month by month" : "Week by week";
  const names = { a: first(v.people.a), b: first(v.people.b) };
  return (
    <Section label={title}>
      <div className="flex w-full min-w-0 flex-col gap-4">
        <SecHead
          title={title}
          sub={`Contributions ${unit}: commits, pull requests, reviews and issues. Under each ${unit.replace("a ", "")}, who led it and with how many.`}
        />
        {list.some((k) => k.a + k.b > 0) ? (
          <Lines2 list={list} names={names} />
        ) : (
          <SectionState
            title="No contributions in the Window"
            text="Neither of them has public work on GitHub in this span."
            minHeight={208}
          />
        )}
      </div>
    </Section>
  );
}
