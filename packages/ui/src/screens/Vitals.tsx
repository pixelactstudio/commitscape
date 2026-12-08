import { Skeleton } from "@astryxdesign/core/Skeleton";
import type { Vitals } from "@commitscape/data";
import { AreaTrend, type Point } from "../charts/Trend";
import { TableView } from "../charts/common";
import { Name } from "../components/Name";
import { useData } from "../data";
import { Explain } from "../explain";
import { compact, date, duration, grouped, many } from "../format";
import { Meter, Panel, PanelSkeleton } from "../kit/layout";
import { percent, StackBar, STATE_COLOUR } from "../risk/charts";
import { Failed, NumberCell, NumberStrip, ScreenFrame } from "./kit";
import { useReload } from "./reload";
import { openers, type ScreenProps } from "./props";

const STATUS_WORDS: Record<Vitals["status"], string> = {
  active: "Active",
  quiet: "Quiet",
  abandoned: "No commits in a year",
  archived: "Archived",
};

const STATUS_NOTES: Record<Vitals["status"], string> = {
  active: "someone made 3 or more commits in the last 90 days",
  quiet: "a commit in the last 365 days, but no Maintainer",
  abandoned: "no commit in the last 365 days",
  archived: "GitHub says the repository is archived",
};

function monthPoints(v: Vitals): Point[] {
  return v.months.map((m, i) => {
    const d = new Date(m.start * 1000);
    const label = d.toLocaleDateString("en", { month: "short", year: "numeric", timeZone: "UTC" });
    return { key: String(m.start), label, tick: i === 0 || d.getUTCMonth() === 0 ? d.toLocaleDateString("en", { year: "numeric", timeZone: "UTC" }) : undefined, commits: m.commits, people: m.people };
  });
}

function change(now: number, before: number): string {
  if (before === 0) return now === 0 ? "none in either" : "none the 90 days before";
  const delta = Math.round(((now - before) / before) * 100);
  return `${delta >= 0 ? "+" : ""}${delta}% on the 90 days before (${grouped(before)})`;
}

/** A repository's Vitals at the last Build: its Status, Maintainers, Bus Factor, release rhythm and 90-day trend, its commits and people month by month for two years, how much of the last year's changes the busiest files took, and its code by whether its main owner is still Active. */
export function VitalsScreen({ meta, go, route }: ScreenProps) {
  const { data: v, error, stale } = useData<Vitals>("/api/vitals", {});
  const reload = useReload();
  const open = openers(go, route);
  if (error || !v) return <Failed words={error} retry={reload} />;
  const points = monthPoints(v);
  const k = v.knowledge;
  const c = v.concentration;
  return (
    <ScreenFrame stale={stale}>
      <section aria-label="Vitals in numbers">
        <NumberStrip>
          <NumberCell id="status" value={STATUS_WORDS[v.status]} label="status" note={STATUS_NOTES[v.status]} />
          <NumberCell id="maintainers" value={grouped(v.maintainers.length)} label="Maintainers" note="3 or more commits in the last 90 days" />
          <NumberCell id="bus" value={v.bus_factor === null ? "—" : grouped(v.bus_factor)} label="Bus Factor" note="over the whole history" />
          <NumberCell id="last" value={v.last_commit === null ? "—" : date(v.last_commit)} label="last commit" note={v.last_commit === null ? undefined : `${duration((meta.anchor - v.last_commit) / 86_400)} before the last Build`} />
          <NumberCell
            id="releases"
            value={grouped(v.releases.in_year)}
            label="releases in the last year"
            note={[v.releases.typical_gap_days !== null ? `usually ${duration(v.releases.typical_gap_days)} apart` : null, v.releases.since_last_days !== null ? `the last ${duration(v.releases.since_last_days)} ago` : "none yet"].filter(Boolean).join(", ")}
          />
        </NumberStrip>
      </section>
      <section aria-label="The last 90 days">
        <NumberStrip>
          <NumberCell id="commits90" value={grouped(v.trend.commits)} label="commits in the last 90 days" note={change(v.trend.commits, v.trend.commits_before)} />
          <NumberCell id="people90" value={grouped(v.trend.people)} label="people in the last 90 days" note={change(v.trend.people, v.trend.people_before)} />
          <NumberCell id="old" value={v.older_than_year === null ? "—" : percent(v.older_than_year)} label="of code lines older than a year" note={`of ${compact(v.code_lines)} lines of code at HEAD`} />
        </NumberStrip>
      </section>
      <div className="grid items-stretch gap-gutter @min-[56rem]:grid-cols-2">
        <Panel title="Commits each month" description="Commits on the default branch, merges left out, in each of the last 24 calendar months">
          <AreaTrend points={points} series={{ key: "commits", label: "commits", colour: "var(--brand)" }} unit="commits" height={200} />
          <TableView head={["Month", "Commits", "People"]} rows={v.months.map((m, i) => [points[i]?.label ?? "", m.commits, m.people])} />
        </Panel>
        <Panel title="People each month" description="People who made at least one of those commits, in each of the last 24 calendar months">
          <AreaTrend points={points} series={{ key: "people", label: "people", colour: "var(--s4)" }} unit="people" height={200} />
        </Panel>
      </div>
      <div className="grid items-stretch gap-gutter @min-[56rem]:grid-cols-2">
        <Panel title="Who knows the code" description={`${compact(k.lines)} lines of code at HEAD by the state of each file's main owner over the whole history`}>
          <StackBar
            label="Code lines by the state of their main owner"
            unit="lines"
            parts={[
              { key: "active", label: "Active", value: k.active, colour: STATE_COLOUR.active, note: "Main owner made a commit in the last 180 days" },
              { key: "quiet", label: "Quiet", value: k.quiet, colour: STATE_COLOUR.quiet, note: "Main owner's last commit was 180 to 365 days ago" },
              { key: "gone", label: "Gone", value: k.gone, colour: STATE_COLOUR.gone, note: "Main owner has made no commit in 365 days" },
              { key: "nobody", label: "Nobody", value: k.nobody, colour: STATE_COLOUR.nobody, note: "No counted commit names an owner" },
            ]}
          />
        </Panel>
        <Panel title="Where the changes go" description="Changes to code files in the last 365 days">
          {c && c.files > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="m-0 type-ui">
                The busiest {c.busiest}% of the code files that changed, {many(c.files, "file", "files")}, took <span className="font-semibold tnum">{percent(c.share)}</span> of the changes ({grouped(c.changes)}).
              </p>
              <Meter value={c.share} label={`Share of the changes the busiest ${c.busiest}% of files took`} />
            </div>
          ) : (
            <p className="m-0 type-description">No code file changed in the last 365 days.</p>
          )}
        </Panel>
      </div>
      <Panel title="Maintainers" description="Everyone with 3 or more commits on the default branch in the last 90 days, most first">
        {v.maintainers.length === 0 ? (
          <p className="m-0 type-description">No one made 3 commits in the last 90 days.</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0 type-ui">
            {v.maintainers.map((m) => (
              <li key={m.person.id} className="flex items-center justify-between gap-2">
                <Name p={m.person} onOpen={open.person} />
                <span className="flex-none type-caption tnum">{many(m.commits, "commit", "commits")}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Explain>
        Vitals are read at the last Build over the whole history, whatever Window is chosen. A Maintainer made 3 or more commits in the last 90 days; the Bus Factor is the fewest people who together hold more than 80% of the commits. Months are calendar months, commits on
        the default branch without merges. Where the changes go counts the changes to code files in the last 365 days; who knows the code counts the lines at HEAD by the state of each file's main owner today.
      </Explain>
    </ScreenFrame>
  );
}

/** The Vitals screen while its answer is fetched. */
export function VitalsSkeleton() {
  return (
    <ScreenFrame label="Loading">
      <Skeleton height={96} index={1} />
      <Skeleton height={96} index={2} />
      <div className="grid gap-gutter @min-[56rem]:grid-cols-2">
        <PanelSkeleton title="Commits each month" height={200} />
        <PanelSkeleton title="People each month" height={200} />
      </div>
    </ScreenFrame>
  );
}
