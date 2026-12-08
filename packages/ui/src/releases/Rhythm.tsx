import type { ReleaseSummary } from "@commitscape/data";
import { ChartFrame, TableView } from "../charts/common";
import { SeriesLegend, StackedColumns, type Point } from "../charts/Trend";
import { grouped, many } from "../format";
import { Panel } from "../kit/layout";
import { Quiet } from "../kit/primitives";
import { NumberCell, NumberStrip } from "../screens/kit";
import { daysText, yearPoints } from "./model";

export const familyLabel = (family: string | null) => (family === null ? "Tags without a version" : family === "" ? "Plain version tags" : family);

const SERIES = [
  { key: "stable", label: "Stable", colour: "var(--brand)" },
  { key: "pre_release", label: "Pre-release", colour: "var(--s4)" },
];

/** The release rhythm of the main family, its stable tags: events in the last year, the typical gap, the days since the last release and the quick patches as tiles, then release events per year by channel. */
export function Rhythm({ summary }: { summary: ReleaseSummary }) {
  const family = familyLabel(summary.family);
  const years = yearPoints(summary);
  const points: Point[] = years.map((y) => ({ key: y.key, label: y.label, title: y.label, stable: y.stable, pre_release: y.pre_release }));
  const first = years[0]?.label;
  const last = years.at(-1)?.label;
  const stable = years.reduce((n, y) => n + y.stable, 0);
  const pre = years.reduce((n, y) => n + y.pre_release, 0);
  return (
    <>
      <section aria-label="Release rhythm">
        <NumberStrip>
          <NumberCell id="events-year" value={grouped(summary.in_year)} label="stable release events in the last year" note={`${many(summary.events, "event", "events")} over the whole history`} />
          <NumberCell id="gap" value={daysText(summary.typical_gap_days)} label="typical gap between stable releases" note={summary.typical_gap_days_all != null ? `over the last year; ${daysText(summary.typical_gap_days_all)} over the whole history` : "over the last year"} />
          <NumberCell id="since-last" value={daysText(summary.since_last_days)} label="since the last stable release" note="to the end of the Report" />
          <NumberCell id="quick" value={grouped(summary.quick_patches)} label="quick patches" note={`of ${many(summary.patches, "stable patch release", "stable patch releases")}, within ${many(summary.quick_days, "day", "days")} of their base`} />
        </NumberStrip>
      </section>
      <Panel title="Release events per year" description={first && last ? `${family}, ${first} to ${last}, by channel. Tags less than ${summary.event_hours} hours apart are one event.` : `${family}, over the whole history`}>
        {points.length === 0 ? (
          <Quiet>No tag of this family has a version.</Quiet>
        ) : (
          <ChartFrame
            label="Release events per year"
            summary={`${many(stable, "stable release event", "stable release events")} and ${many(pre, "pre-release event", "pre-release events")} from ${first} to ${last}`}
            table={<TableView title="Release events per year" head={["Year", "Stable events", "Pre-release events", "Stable tags", "Pre-release tags"]} rows={years.map((y) => [y.label, y.stable, y.pre_release, y.stable_tags, y.pre_release_tags])} />}
          >
            <div className="flex flex-col gap-2">
              <StackedColumns plain points={points} series={SERIES} unit="release events" height={200} />
              <SeriesLegend series={SERIES} />
            </div>
          </ChartFrame>
        )}
      </Panel>
    </>
  );
}
