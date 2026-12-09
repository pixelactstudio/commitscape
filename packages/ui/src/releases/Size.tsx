import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import type { ReleaseRow } from "@commitscape/data";
import { ChartFrame, Legend, TableView } from "../charts/common";
import { date, grouped, many } from "../format";
import { Panel } from "../kit/layout";
import { Quiet } from "../kit/primitives";
import { ReleaseColumns, ReleaseLines, type ReleasePoint, type Series } from "./charts";
import { daysText, KIND_COLOUR, kindsIn, MEASURES, type Measure } from "./model";

const SIZE_SERIES: Record<Measure, Series[]> = {
  commits: [
    { key: "commits", label: "Commits", colour: "var(--brand)" },
    { key: "merges", label: "Merges", colour: "var(--other)" },
  ],
  lines: [
    { key: "added", label: "Lines added", colour: "var(--added-solid)" },
    { key: "removed", label: "Lines removed", colour: "var(--removed-solid)" },
  ],
  people: [
    { key: "returning", label: "Had committed before", colour: "var(--blue-3)" },
    { key: "first", label: "First-time contributors", colour: "var(--green-3)" },
  ],
};

const UNITS: Record<Measure, string> = { commits: "commits", lines: "Lines Changed", people: "people" };

const WAIT: Series[] = [
  { key: "median", label: "Median wait", colour: "var(--brand)" },
  { key: "p90", label: "90th percentile", colour: "var(--s4)" },
];

/** In words, which releases a chart draws and over what range. */
export function spanWords(rows: readonly ReleaseRow[], listed: number): string {
  const first = rows[0];
  const last = rows.at(-1);
  if (!first || !last) return "No listed tag has a Release range";
  const which = rows.length < listed ? `The newest ${grouped(rows.length)} of ${many(listed, "listed tag", "listed tags")} with a Release range` : `${many(rows.length, "listed tag", "listed tags")} with a Release range`;
  return `${which}, ${first.name} (${date(first.time)}) to ${last.name} (${date(last.time)}), each counted from its base`;
}

function sizePoint(r: ReleaseRow): ReleasePoint {
  const counted = r.lines_added !== null && r.lines_removed !== null;
  return {
    key: r.name,
    time: r.time,
    note: counted ? null : (r.lines_note ?? "Lines Changed were not counted for this release"),
    commits: r.commits,
    merges: r.merges ?? 0,
    added: counted ? r.lines_added : null,
    removed: counted ? r.lines_removed : null,
    returning: Math.max(0, r.people - r.first_time),
    first: r.first_time,
  };
}

/** How big each release was, by commits, Lines Changed or people, oldest on the left; a release whose lines were not counted says why rather than showing zero. */
export function SizePerRelease({ rows, listed, measure, onMeasure, onPick }: { rows: ReleaseRow[]; listed: number; measure: Measure; onMeasure: (m: Measure) => void; onPick: (tag: string) => void }) {
  const points = rows.map(sizePoint);
  const series = SIZE_SERIES[measure];
  const uncounted = rows.filter((r) => r.lines_added === null || r.lines_removed === null);
  const reasons = [...new Set(uncounted.map((r) => r.lines_note ?? "Lines Changed were not counted"))];
  const head = ["Tag", "Date", "Commits", "Merges", "People", "First-time", "Files", "Lines added", "Lines removed"];
  const table = rows.map((r) => [r.name, date(r.time), r.commits, r.merges ?? 0, r.people, r.first_time, r.files ?? 0, r.lines_added ?? "not counted", r.lines_removed ?? "not counted"]);
  return (
    <Panel
      title="Size per release"
      description={spanWords(rows, listed)}
      actions={
        <SegmentedControl label="Measure releases by" size="sm" value={measure} onChange={(v) => onMeasure(v === "lines" || v === "people" ? v : "commits")}>
          {MEASURES.map((m) => (
            <SegmentedControlItem key={m.value} value={m.value} label={m.label} />
          ))}
        </SegmentedControl>
      }
    >
      {rows.length === 0 ? (
        <Quiet>No listed tag has a Release range.</Quiet>
      ) : (
        <ChartFrame label={`${UNITS[measure]} per release`} summary={`${UNITS[measure]} per release for ${spanWords(rows, listed)}`} table={<TableView title="Size per release" head={head} rows={table} />}>
          <div className="flex flex-col gap-2">
            <ReleaseColumns points={points} series={series} unit={UNITS[measure]} onPick={onPick} />
            <Legend items={series.map((s) => ({ label: s.label, colour: s.colour }))} />
            {measure === "lines" && uncounted.length > 0 && (
              <p className="m-0 type-caption">
                {many(uncounted.length, "release has", "releases have")} no Lines Changed: {reasons.join("; ")}.
              </p>
            )}
          </div>
        </ChartFrame>
      )}
    </Panel>
  );
}

/** How long commits waited for each release: the median and the 90th percentile of the days from a commit to its release's tag. */
export function WaitPerRelease({ rows, listed, onPick }: { rows: ReleaseRow[]; listed: number; onPick: (tag: string) => void }) {
  const points: ReleasePoint[] = rows.map((r) => ({ key: r.name, time: r.time, median: r.wait_median_days ?? null, p90: r.wait_p90_days ?? null }));
  const waited = rows.filter((r) => r.wait_median_days !== null && r.wait_median_days !== undefined);
  return (
    <Panel title="Wait from commit to release" description={`Days from each commit to its release's tag. ${spanWords(rows, listed)}`}>
      {waited.length === 0 ? (
        <Quiet>No listed release has commits to measure.</Quiet>
      ) : (
        <ChartFrame label="Wait from commit to release" summary={`Median wait per release from ${daysText(Math.min(...waited.map((r) => r.wait_median_days ?? 0)))} to ${daysText(Math.max(...waited.map((r) => r.wait_median_days ?? 0)))}`} table={<TableView title="Wait from commit to release" head={["Tag", "Date", "Median days", "90th percentile days"]} rows={rows.map((r) => [r.name, date(r.time), r.wait_median_days ?? "—", r.wait_p90_days ?? "—"])} />}>
          <div className="flex flex-col gap-2">
            <ReleaseLines points={points} series={WAIT} onPick={onPick} />
            <Legend items={WAIT.map((s) => ({ label: s.label, colour: s.colour, mark: "line" as const }))} />
          </div>
        </ChartFrame>
      )}
    </Panel>
  );
}

/** What each release was made of: its commits stacked by Commit Kind, oldest on the left. */
export function KindsPerRelease({ rows, listed, onPick }: { rows: ReleaseRow[]; listed: number; onPick: (tag: string) => void }) {
  const kinds = kindsIn(rows);
  const series: Series[] = kinds.map((k) => ({ key: `kind ${k}`, label: k[0]?.toUpperCase() + k.slice(1), colour: KIND_COLOUR[k] ?? "var(--other)" }));
  const points: ReleasePoint[] = rows.map((r) => ({ key: r.name, time: r.time, ...Object.fromEntries(kinds.map((k) => [`kind ${k}`, (r.kinds ?? []).find((x) => x.kind === k)?.commits ?? 0])) }));
  return (
    <Panel title="Commit Kinds per release" description={spanWords(rows, listed)}>
      {kinds.length === 0 ? (
        <Quiet>No listed release has commits with a Commit Kind.</Quiet>
      ) : (
        <ChartFrame label="Commit Kinds per release" summary={`Commits by kind per release: ${kinds.join(", ")}`} table={<TableView title="Commit Kinds per release" head={["Tag", ...series.map((s) => s.label)]} rows={rows.map((r) => [r.name, ...kinds.map((k) => (r.kinds ?? []).find((x) => x.kind === k)?.commits ?? 0)])} />}>
          <div className="flex flex-col gap-2">
            <ReleaseColumns points={points} series={series} unit="commits" onPick={onPick} />
            <Legend items={series.map((s) => ({ label: s.label, colour: s.colour }))} />
          </div>
        </ChartFrame>
      )}
    </Panel>
  );
}
