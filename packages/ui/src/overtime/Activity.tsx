import type { Activity as Data } from "@commitscape/data";
import { ChartFrame, TableView } from "../charts/common";
import { SeriesLegend, StackedColumns, type Point, type Series } from "../charts/Trend";
import { Explain } from "../explain";
import { grouped, many, share, within } from "../format";
import { Panel } from "../kit/layout";
import { NumberCell, NumberStrip } from "../screens/kit";
import { LinesChart, type Row } from "./charts";
import { periodLabel, periodTitle } from "./periods";

const KIND_COLOURS: Record<string, string> = {
  features: "var(--s1)",
  fixes: "var(--removed-solid)",
  refactors: "var(--s3)",
  performance: "var(--s5)",
  style: "var(--s7)",
  tests: "var(--green-3)",
  docs: "var(--s2)",
  dependencies: "var(--s6)",
  CI: "var(--s8)",
  build: "var(--orange-3)",
  chores: "var(--blue-2)",
  reverts: "var(--s4)",
  unclassified: "var(--other)",
};

const SCOPE_COLOURS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)", "var(--s6)", "var(--s7)", "var(--s8)"];

function base(t: Data["over_time"], p: Data["over_time"]["periods"][number]) {
  return { key: String(p.start), label: periodLabel(t.step, p.start), title: periodTitle(t.step, p.start) };
}

/** The kinds of work in each week or month of the Window, stacked. */
export function KindsOverTime({ a }: { a: Data }) {
  const t = (a as Partial<Data>).over_time;
  if (!t || t.periods.length === 0) return null;
  const span = within(a.window);
  const totals = t.kinds.map((_, i) => t.periods.reduce((n, p) => n + (p.kinds[i] ?? 0), 0));
  const order = t.kinds.map((k, i) => ({ k, i })).filter(({ i }) => (totals[i] ?? 0) > 0);
  const series: Series[] = order.map(({ k }) => ({ key: k, label: k, colour: KIND_COLOURS[k] ?? "var(--other)" }));
  const points: Point[] = t.periods.map((p) => ({ ...base(t, p), ...Object.fromEntries(order.map(({ k, i }) => [k, p.kinds[i] ?? 0])) }));
  const all = totals.reduce((n, v) => n + v, 0);
  return (
    <Panel title="Kinds of work over time" description={`${many(all, "commit", "commits")} ${span} by kind of work, by ${t.step}`}>
      <ChartFrame
        label={`Kinds of work by ${t.step}`}
        summary={order.map(({ k, i }) => `${k} ${share(totals[i] ?? 0, all)}`).join(", ")}
        table={<TableView title="Kinds of work over time" head={[t.step === "week" ? "Week of" : "Month", ...order.map(({ k }) => k)]} rows={t.periods.map((p) => [periodTitle(t.step, p.start), ...order.map(({ i }) => p.kinds[i] ?? 0)])} />}
      >
        <div className="flex flex-col gap-2">
          <StackedColumns plain points={points} series={series} unit="commits" height={240} />
          <SeriesLegend series={series} />
        </div>
      </ChartFrame>
      <Explain>Commits that are not merges, bots counted, each under the kind of work its subject or its files show; unclassified ones could be told by neither.</Explain>
    </Panel>
  );
}

/** The scopes used most in each week or month of the Window, stacked, with the other scoped commits together. */
export function ScopesOverTime({ a }: { a: Data }) {
  const t = (a as Partial<Data>).over_time;
  if (!t || t.scopes.length === 0) return null;
  const span = within(a.window);
  const series: Series[] = [...t.scopes.map((s, i) => ({ key: `s${i}`, label: s, colour: SCOPE_COLOURS[i] ?? "var(--other)" })), { key: "other", label: "Other scopes", colour: "var(--other)" }];
  const points: Point[] = t.periods.map((p) => ({ ...base(t, p), ...Object.fromEntries(t.scopes.map((_, i) => [`s${i}`, p.scopes[i] ?? 0])), other: p.other_scopes }));
  return (
    <Panel title="Scopes over time" description={`The ${many(t.scopes.length, "scope", "scopes")} used most ${span}, by ${t.step}, and every other scope together`}>
      <ChartFrame
        label={`Scopes by ${t.step}`}
        summary={`Commits of ${t.scopes.join(", ")} and other scopes by ${t.step}`}
        table={<TableView title="Scopes over time" head={[t.step === "week" ? "Week of" : "Month", ...t.scopes, "Other scopes"]} rows={t.periods.map((p) => [periodTitle(t.step, p.start), ...t.scopes.map((_, i) => p.scopes[i] ?? 0), p.other_scopes])} />}
      >
        <div className="flex flex-col gap-2">
          <StackedColumns plain points={points} series={series} unit="commits" height={240} />
          <SeriesLegend series={series} />
        </div>
      </ChartFrame>
    </Panel>
  );
}

function range(from: number, to: number | null): string {
  if (to === null) return `${grouped(from)}+`;
  return from === to ? grouped(from) : `${grouped(from)}–${grouped(to)}`;
}

/** How many files each commit of the Window changed: in size ranges, the Bulk Commits marked, and the median and 90th percentile in each week or month. */
export function SizesPanel({ a }: { a: Data }) {
  const s = (a as Partial<Data>).sizes;
  const t = (a as Partial<Data>).over_time;
  if (!s || !t || s.commits === 0) return null;
  const span = within(a.window);
  const points: Point[] = s.buckets.map((b) => {
    const bulk = b.from > s.max_changeset_size;
    return { key: String(b.from), label: range(b.from, b.to), title: `${range(b.from, b.to)} files`, commits: bulk ? 0 : b.commits, bulk: bulk ? b.commits : 0 };
  });
  const rows: Row[] = t.periods.map((p) => ({ ...base(t, p), median: p.median_files, p90: p.p90_files, commits: p.commits }));
  return (
    <Panel title="Commit sizes" description={`Files changed by each of the ${many(s.commits, "commit", "commits")} ${span}, merges left out`}>
      <NumberStrip>
        <NumberCell id="size-median" value={grouped(s.median)} label="files, the median" note={span} />
        <NumberCell id="size-p90" value={grouped(s.p90)} label="files, 90th percentile" note="9 in 10 commits change no more" />
        <NumberCell id="size-p99" value={grouped(s.p99)} label="files, 99th percentile" />
        <NumberCell id="size-max" value={grouped(s.max)} label="files, the largest" />
        <NumberCell id="size-bulk" value={grouped(s.bulk)} label="Bulk Commits" note={`over ${grouped(s.max_changeset_size)} files, ${share(s.bulk, s.commits)}`} />
      </NumberStrip>
      <div className="grid gap-gutter @min-[64rem]:grid-cols-2">
        <ChartFrame label="Commits by files changed" summary={s.buckets.map((b) => `${range(b.from, b.to)} files: ${b.commits}`).join(", ")} table={<TableView title="Commits by files changed" head={["Files changed", "Commits", "Share"]} rows={s.buckets.map((b) => [range(b.from, b.to), b.commits, share(b.commits, s.commits)])} />}>
          <div className="flex flex-col gap-2">
            <span className="type-label">Commits by files changed</span>
            <StackedColumns
              plain
              points={points}
              series={[
                { key: "commits", label: "Commits", colour: "var(--brand)" },
                { key: "bulk", label: "Bulk Commits", colour: "var(--orange-3)" },
              ]}
              unit="commits"
              height={220}
            />
          </div>
        </ChartFrame>
        <ChartFrame label={`Files changed per commit by ${t.step}`} summary={`The median and 90th percentile of files changed per commit, by ${t.step}`} table={<TableView title="Files changed per commit over time" head={[t.step === "week" ? "Week of" : "Month", "Commits", "Median", "90th percentile", "Largest", "Bulk Commits"]} rows={t.periods.map((p) => [periodTitle(t.step, p.start), p.commits, p.median_files, p.p90_files, p.max_files, p.bulk])} />}>
          <div className="flex flex-col gap-2">
            <span className="type-label">Files changed per commit, by {t.step}</span>
            <LinesChart
              rows={rows}
              measures={[
                { key: "median", label: "Median", colour: "var(--brand)" },
                { key: "p90", label: "90th percentile", colour: "var(--s4)", dash: true },
              ]}
              unit="files"
            />
          </div>
        </ChartFrame>
      </div>
      <Explain>A commit’s size is the number of files it changed. Bulk Commits change more than {grouped(s.max_changeset_size)} files; Churn, Change Coupling and Ownership leave them out. Bots are counted.</Explain>
    </Panel>
  );
}

/** How much of each week's or month's work was done by Bots. */
export function BotsPanel({ a }: { a: Data }) {
  const t = (a as Partial<Data>).over_time;
  if (!t || t.periods.length === 0) return null;
  const bots = t.periods.reduce((n, p) => n + p.bots, 0);
  const all = t.periods.reduce((n, p) => n + p.commits, 0);
  if (bots === 0) return null;
  const span = within(a.window);
  const points: Point[] = t.periods.map((p) => ({ ...base(t, p), people: p.commits - p.bots, bots: p.bots }));
  const series: Series[] = [
    { key: "people", label: "By people", colour: "var(--brand)" },
    { key: "bots", label: "By Bots", colour: "var(--other)" },
  ];
  return (
    <Panel title="Bot share over time" description={`Bots made ${share(bots, all)} of the ${grouped(all)} commits ${span}: ${grouped(bots)}`}>
      <ChartFrame label={`Commits by people and by Bots, by ${t.step}`} summary={`${grouped(bots)} of ${grouped(all)} commits by Bots`} table={<TableView title="Bot share over time" head={[t.step === "week" ? "Week of" : "Month", "Commits", "By Bots", "Share"]} rows={t.periods.map((p) => [periodTitle(t.step, p.start), p.commits, p.bots, share(p.bots, p.commits)])} />}>
        <div className="flex flex-col gap-2">
          <StackedColumns plain points={points} series={series} unit="commits" height={220} />
          <SeriesLegend series={series} />
        </div>
      </ChartFrame>
      <Explain>Commits that are not merges. Bots are automation accounts, known by a [bot] name or a short list of known ones.</Explain>
    </Panel>
  );
}
