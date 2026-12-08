import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import type { FlowMonth, People as Data, PersonRef } from "@commitscape/data";
import { ChartFrame, TableView } from "../charts/common";
import { StackedColumns, type Point } from "../charts/Trend";
import { Name } from "../components/Name";
import { Explain } from "../explain";
import { date, duration, grouped, many, share, within } from "../format";
import { Panel } from "../kit/layout";
import { BarList, Quiet } from "../screens/kit";
import { LinesChart, UpDownChart, type Row } from "./charts";
import { periodLabel, periodTitle } from "./periods";

type Open = (id: number) => void;

const MONTHS_SHOWN = 12;

const NAMES_SHOWN = 6;

const FIRST_SHOWN = 20;

function Names({ ids, named, onOpen }: { ids: number[]; named: Map<number, PersonRef>; onOpen: Open }) {
  if (ids.length === 0) return <span className="text-secondary">—</span>;
  const shown = ids.slice(0, NAMES_SHOWN);
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {shown.map((id) => (
        <Name key={id} p={named.get(id)} onOpen={onOpen} />
      ))}
      {ids.length > shown.length && <span className="type-caption">and {grouped(ids.length - shown.length)} more</span>}
    </span>
  );
}

/** Each month of the Window: who joined, who came back and who went quiet, with the people Active at its end, as a chart and then month by month with names. */
export function FlowPanel({ data, onOpen }: { data: Data; onOpen: Open }) {
  const flow = (data as Partial<Data>).flow;
  const [shown, setShown] = useState(MONTHS_SHOWN);
  if (!flow || flow.months.length === 0) return null;
  const span = within(data.window);
  const named = new Map(flow.named.map((p) => [p.id, p]));
  const sum = (f: (m: FlowMonth) => number[]) => flow.months.reduce((n, m) => n + f(m).length, 0);
  const rows: Row[] = flow.months.map((m) => ({ key: String(m.start), label: periodLabel("month", m.start), title: periodTitle("month", m.start), joined: m.joined.length, returned: m.returned.length, went_quiet: m.went_quiet.length, active: m.active }));
  const newest = [...flow.months].reverse();
  return (
    <Panel title="Joined, came back, went quiet" description={`${many(sum((m) => m.joined), "person", "people")} joined ${span}, ${grouped(sum((m) => m.returned))} came back and ${grouped(sum((m) => m.went_quiet))} went quiet, by month`}>
      <div className="grid gap-gutter @min-[64rem]:grid-cols-2">
        <ChartFrame label="Joined, came back and went quiet by month" summary={`Each month ${span}: who joined and came back above the line, who went quiet below it`} table={<TableView title="Joined, came back, went quiet" head={["Month", "Joined", "Came back", "Went quiet", "Active at its end"]} rows={flow.months.map((m) => [periodTitle("month", m.start), m.joined.length, m.returned.length, m.went_quiet.length, m.active])} />}>
          <UpDownChart
            rows={rows}
            up={[
              { key: "joined", label: "Joined", colour: "var(--green-3)" },
              { key: "returned", label: "Came back", colour: "var(--blue-2)" },
            ]}
            down={[{ key: "went_quiet", label: "Went quiet", colour: "var(--s4)" }]}
            unit="people"
          />
        </ChartFrame>
        <ChartFrame label="Active at the end of each month" summary={`${grouped(flow.months.at(-1)?.active ?? 0)} Active at the end of the Window`}>
          <LinesChart rows={rows} measures={[{ key: "active", label: "Active at the month’s end", colour: "var(--s1)" }]} unit="people" />
        </ChartFrame>
      </div>
      <div className="overflow-x-auto">
        <table aria-label="Month by month" className="w-full min-w-max border-collapse type-caption">
          <thead>
            <tr className="text-start">
              {["Month", "Active", "Joined", "Came back", "Went quiet"].map((h) => (
                <th key={h} scope="col" className="px-2 py-1.5 text-start font-medium whitespace-nowrap">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {newest.slice(0, shown).map((m) => (
              <tr key={m.start} className="border-t border-line align-top">
                <td className="px-2 py-1.5 whitespace-nowrap text-primary">{periodTitle("month", m.start)}</td>
                <td className="px-2 py-1.5 tnum">{grouped(m.active)}</td>
                <td className="px-2 py-1.5">
                  <Names ids={m.joined} named={named} onOpen={onOpen} />
                </td>
                <td className="px-2 py-1.5">
                  <Names ids={m.returned} named={named} onOpen={onOpen} />
                </td>
                <td className="px-2 py-1.5">
                  <Names ids={m.went_quiet} named={named} onOpen={onOpen} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {newest.length > shown && (
        <div>
          <Button label={`Show ${grouped(Math.min(MONTHS_SHOWN, newest.length - shown))} more months`} variant="ghost" size="sm" onClick={() => setShown(shown + MONTHS_SHOWN)} />
        </div>
      )}
      <Explain>
        Joined is a person’s first commit on the default branch. Someone goes quiet when {flow.active_days} days pass after their last commit, and comes back with their next one. Active counts those with a commit in the {flow.active_days} days up
        to the month’s end. Bots are left out.
      </Explain>
    </Panel>
  );
}

function stay(from: number, to: number | null): string {
  if (to === 1) return "Within a day";
  if (to === null) return `${duration(from)} or more`;
  return `${duration(from)} to ${duration(to)}`;
}

/** How long the people of the Window have stayed: the time from each one's first commit to their last, in ranges, split by whether they are still Active. */
export function TenurePanel({ data }: { data: Data }) {
  const tenure = (data as Partial<Data>).tenure;
  if (!tenure || tenure.people === 0) return null;
  const span = within(data.window);
  const points: Point[] = tenure.buckets.map((b) => ({ key: String(b.from_days), label: stay(b.from_days, b.to_days), title: stay(b.from_days, b.to_days), active: b.active, left: b.people - b.active }));
  return (
    <Panel title="How long people stay" description={`Of ${many(tenure.people, "person", "people")} with a commit ${span}, half stayed ${duration(tenure.median_days)} or less from their first commit to their last`}>
      <ChartFrame label="How long people stay" summary={tenure.buckets.map((b) => `${stay(b.from_days, b.to_days)}: ${b.people}`).join(", ")} table={<TableView title="How long people stay" head={["From first to last commit", "Everyone", "Still Active"]} rows={tenure.buckets.map((b) => [stay(b.from_days, b.to_days), b.people, b.active])} />}>
        <StackedColumns
          plain
          points={points}
          series={[
            { key: "active", label: "Still Active", colour: "var(--green-3)" },
            { key: "left", label: "No longer Active", colour: "var(--other)" },
          ]}
          unit="people"
          height={220}
        />
      </ChartFrame>
      <Explain>Over the whole history up to the Window’s end. Someone still Active may stay longer yet, so the newest people stand in the short ranges. Bots are left out.</Explain>
    </Panel>
  );
}

/** The fewest people who together made more than 80% of the Window's commits, named. */
export function BusFactorPanel({ data, onOpen }: { data: Data; onOpen: Open }) {
  const set = (data as Partial<Data>).bus_factor;
  if (!set || set.commits === 0) return null;
  const span = within(data.window);
  const line = Math.round(set.line * 100);
  return (
    <Panel title="Bus Factor" description={`${many(set.people.length, "person", "people")} made ${share(set.held, set.commits)} of the ${grouped(set.commits)} commits ${span}, the fewest over ${line}%`}>
      <BarList
        label="The fewest who made most of the commits"
        max={set.people[0]?.commits ?? 1}
        items={set.people.map((p) => ({ key: String(p.person.id), label: p.person.name, value: p.commits, shown: `${grouped(p.commits)} · ${share(p.commits, set.commits)}`, onClick: () => onOpen(p.person.id), title: `${p.person.name}’s work` }))}
      />
      <Explain>Commits that are not merges, bots left out. If these people stopped, no one else has made most of the work in this Window.</Explain>
    </Panel>
  );
}

/** The people whose first commit falls in the Window, newest first. */
export function FirstTimersPanel({ data, onOpen }: { data: Data; onOpen: Open }) {
  const first = (data as Partial<Data>).first_timers;
  const [shown, setShown] = useState(FIRST_SHOWN);
  if (!first) return null;
  const span = within(data.window);
  if (data.window === "all") {
    return (
      <Panel title="First-time contributors" description="Over all time everyone is new">
        <Quiet>Choose a shorter Window to see who made their first commit in it.</Quiet>
      </Panel>
    );
  }
  return (
    <Panel title="First-time contributors" description={`${many(first.length, "person", "people")} made their first commit on the default branch ${span}`}>
      {first.length === 0 ? (
        <Quiet>Everyone with a commit {span} had made one before.</Quiet>
      ) : (
        <ol aria-label="First commits" className="m-0 flex list-none flex-col p-0">
          {first.slice(0, shown).map((f) => (
            <li key={f.person.id} className="flex items-center justify-between gap-3 border-t border-line px-2 py-1.5 first:border-t-0">
              <Name p={f.person} onOpen={onOpen} />
              <span className="flex-none type-caption tnum">
                first {date(f.first)} · {many(f.commits, "commit", "commits")}
              </span>
            </li>
          ))}
        </ol>
      )}
      {first.length > shown && (
        <div>
          <Button label={`Show ${grouped(Math.min(FIRST_SHOWN, first.length - shown))} more`} variant="ghost" size="sm" onClick={() => setShown(shown + FIRST_SHOWN)} />
        </div>
      )}
    </Panel>
  );
}
