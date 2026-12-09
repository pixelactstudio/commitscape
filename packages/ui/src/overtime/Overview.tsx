import type { Overview as Data } from "@commitscape/data";
import { ChartFrame, TableView } from "../charts/common";
import { Explain } from "../explain";
import { compact, date, grouped, within } from "../format";
import { Panel } from "../kit/layout";
import { Quiet } from "../screens/kit";
import { LinesChart, UpDownChart, type Row } from "./charts";
import { periodLabel, periodTitle } from "./periods";

const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${grouped(Math.abs(n))}`;

/** Lines added and removed in each week or month of the Window, with the lines there were at each one's end. */
export function LinesPanel({ o }: { o: Data }) {
  const t = (o as Partial<Data>).lines_over_time;
  const span = within(o.window);
  if (!t) return null;
  const added = t.periods.reduce((n, p) => n + p.added, 0);
  const removed = t.periods.reduce((n, p) => n + p.removed, 0);
  const rows: Row[] = t.periods.map((p) => ({ key: String(p.start), label: periodLabel(t.step, p.start), title: periodTitle(t.step, p.start), added: p.added, removed: p.removed, lines: p.lines }));
  const last = t.periods.at(-1);
  return (
    <Panel title="Lines added and removed" description={t.counted ? `${signed(added)} and −${grouped(removed)} lines ${span}, by ${t.step}: ${signed(added - removed)} net` : `Lines ${span}`}>
      {!t.counted ? (
        <Quiet>Lines are not counted in this Report.</Quiet>
      ) : (
        <div className="grid gap-gutter @min-[64rem]:grid-cols-2">
          <ChartFrame
            label={`Lines added and removed by ${t.step}`}
            summary={`${grouped(added)} lines added and ${grouped(removed)} removed ${span}`}
            table={<TableView title="Lines added and removed" head={[t.step === "week" ? "Week of" : "Month", "Added", "Removed", "Net", "Lines at its end"]} rows={t.periods.map((p) => [periodTitle(t.step, p.start), p.added, p.removed, signed(p.added - p.removed), p.lines])} />}
          >
            <UpDownChart rows={rows} up={[{ key: "added", label: "Added", colour: "var(--added-solid)" }]} down={[{ key: "removed", label: "Removed", colour: "var(--removed-solid)" }]} unit="lines" />
          </ChartFrame>
          <ChartFrame label={`Lines of code over time, by ${t.step}`} summary={`${grouped(t.before)} lines before the Window, ${grouped(last?.lines ?? t.before)} at its end`}>
            <LinesChart rows={rows} measures={[{ key: "lines", label: "Lines at the end of each period", colour: "var(--brand)" }]} unit="lines" />
          </ChartFrame>
        </div>
      )}
      <Explain>
        From the lines each commit added and removed, as counted for each person: merges, Bulk Commits (more than 50 files), commits listed to be ignored by blame, generated and vendored files and lockfiles are left out; bots are counted. The lines at a
        period’s end add up every such change from the first commit, so they differ from the lines at HEAD in the numbers above.
      </Explain>
    </Panel>
  );
}

/** Each quarter of the whole history to the Window's end: the people who made commits, those who joined, and the lines there were at its end. */
export function GrowthPanel({ o }: { o: Data }) {
  const quarters = (o as Partial<Data>).quarters ?? [];
  if (quarters.length === 0) return null;
  const first = quarters[0];
  const last = quarters.at(-1);
  const counted = (o as Partial<Data>).lines_over_time?.counted ?? false;
  const rows: Row[] = quarters.map((q) => ({ key: q.quarter, label: q.quarter, title: q.quarter, people: q.people, joined: q.joined, commits: q.commits, lines: q.lines }));
  const most = quarters.reduce((best, q) => (q.people > best.people ? q : best), quarters[0] ?? { people: 0, quarter: "" });
  return (
    <Panel title="The whole history by quarter" description={`Each quarter from ${first?.quarter} to ${last?.quarter} (to ${last ? date(last.end) : "—"}), whatever the Window: most people in ${most.quarter}, ${grouped(most.people)}`}>
      <div className="grid gap-gutter @min-[64rem]:grid-cols-2">
        <ChartFrame
          label="People by quarter"
          summary={`People who made commits each quarter, from ${grouped(first?.people ?? 0)} in ${first?.quarter} to ${grouped(last?.people ?? 0)} in ${last?.quarter}`}
          table={<TableView title="The whole history by quarter" head={["Quarter", "Commits", "People", "Joined", "Lines added", "Lines removed", "Lines at its end"]} rows={quarters.map((q) => [q.quarter, q.commits, q.people, q.joined, counted ? q.added : "—", counted ? q.removed : "—", counted ? q.lines : "—"])} />}
        >
          <div className="flex flex-col gap-2">
            <span className="type-label">People with a commit, and who joined</span>
            <LinesChart
              rows={rows}
              measures={[
                { key: "people", label: "People with a commit", colour: "var(--s1)" },
                { key: "joined", label: "Joined (first commit)", colour: "var(--green-3)", dash: true },
              ]}
              unit="people"
            />
          </div>
        </ChartFrame>
        {counted ? (
          <ChartFrame label="Lines of code by quarter" summary={`${compact(last?.lines ?? 0)} lines at the end of ${last?.quarter}`}>
            <div className="flex flex-col gap-2">
              <span className="type-label">Lines at each quarter’s end</span>
              <LinesChart rows={rows} measures={[{ key: "lines", label: "Lines", colour: "var(--brand)" }]} unit="lines" />
            </div>
          </ChartFrame>
        ) : (
          <Quiet>Lines are not counted in this Report.</Quiet>
        )}
      </div>
      <Explain>People count each person once a quarter, bots left out; joined counts those whose first commit on the default branch fell in it. Commits leave out merges.</Explain>
    </Panel>
  );
}
