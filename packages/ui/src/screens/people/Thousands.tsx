import { useMemo } from "react";
import { ChevronDown } from "@untitledui/icons";
import type { Crowd } from "@commitscape/data";
import {
  Choice,
  cx,
  Filter,
  NoMatch,
  PaneHeader,
  Pressable,
  ringInside,
  SearchField,
  useReportClock,
} from "../../ds";
import { Arrivals, lifeScale } from "../../drawings";
import { grouped, month } from "../../format";
import { LivesHead, LivesRows, PhoneLives, type Opens, type Sheet } from "./Lives";
import { lifeOf, rowOfLife, yearAt, type Listed, type RowContext } from "./lines";
import { Coming, listedOfLife, Part, Standing, type ReadLives } from "./PeopleView";
import { chunks, matches, type PeopleState, type Presence } from "./state";
import { inWindow, stillHereNote, windowName } from "./words";

export type ThousandsProps = {
  repo: string;
  crowd: Crowd;
  window: string;
  anchor: number;
  context: RowContext;
  directory: readonly Listed[] | null;
  view: PeopleState;
  onView: (change: Partial<PeopleState>) => void;
  links: Opens;
  Lives: ReadLives;
};

const PAGE = 50;

const BAND_WIDTH = 180;

const bandName = (from: number, to: number | null) =>
  from === 1 && to === 1
    ? "One commit"
    : to === null
      ? `Over ${grouped(from - 1)} commits`
      : `${grouped(from)} to ${grouped(to)}`;

function bandTitle(bands: Crowd["bands"]): string {
  const top = [...bands].sort((a, b) => b.people - a.people)[0];
  if (!top || top.people === 0) return "Nobody committed in this Window";
  const made =
    top.from === 1 && top.to === 1
      ? "one commit"
      : top.to === null
        ? `over ${grouped(top.from - 1)} commits`
        : `${grouped(top.from)} to ${grouped(top.to)} commits`;
  return `${grouped(top.people)} people made ${made}`;
}

function cohortTitle(cohorts: Crowd["cohorts"], people: number, year: number): string {
  const top = [...cohorts].sort((a, b) => b.came - a.came)[0];
  if (!top) return "The years they came";
  const when = top.year === year ? "this year" : `in ${top.year}`;
  return top.came * 2 > people
    ? `More than half of them came ${when}`
    : `${grouped(top.came)} came ${when}, more than in any other year`;
}

function Bands({ crowd, window }: { crowd: Crowd; window: string }) {
  const bands = [...crowd.bands].sort((a, b) => b.from - a.from).filter((b) => b.people > 0);
  const people = Math.max(1, ...bands.map((b) => b.people));
  const commits = Math.max(1, ...bands.map((b) => b.commits));
  const bar = (value: number, most: number, tone: string, words: string) => (
    <div className="flex items-center gap-2.5">
      <span aria-hidden className="flex w-45 shrink-0">
        <span
          className={cx("h-2 min-w-0.5 rounded-[2px]", tone)}
          style={{ width: (value / most) * BAND_WIDTH }}
        />
      </span>
      <span className="type-small-13 whitespace-nowrap text-secondary">
        {grouped(value)} {words}
      </span>
    </div>
  );
  return (
    <>
      <PaneHeader
        title={bandTitle(crowd.bands)}
        note={`People and commits, by how many each made ${inWindow(window)}.`}
      />
      <ul className="flex flex-col gap-4.5">
        {bands.map((b) => (
          <li key={b.from} className="flex flex-col gap-1.5">
            <span className="type-body-14-medium text-primary">{bandName(b.from, b.to)}</span>
            {bar(b.people, people, "bg-data-amount-5", b.people === 1 ? "person" : "people")}
            {bar(b.commits, commits, "bg-data-amount-3", b.commits === 1 ? "commit" : "commits")}
          </li>
        ))}
      </ul>
    </>
  );
}

/** People of a repository too large for a line each: the years they came as layers, a list to choose from and how much each made. */
export function Thousands(props: ThousandsProps) {
  const { crowd, repo, window, context, directory, view, onView, links, Lives } = props;
  const byId = useMemo(() => new Map(crowd.lives.map((l) => [l.person.id, l])), [crowd.lives]);
  const max = useMemo(
    () => lifeScale(crowd.lives.map((l) => lifeOf(rowOfLife(l, context), crowd.weeks))),
    [crowd.lives, crowd.weeks, context],
  );
  const column = windowName(window) ?? "All commits";
  const sheet: Sheet = {
    weeksStart: crowd.weeks_start,
    weeks: crowd.weeks,
    max,
    window: undefined,
    columns: { window: column, reviews: false, all: false },
  };
  const { offset } = useReportClock();
  const anchorYear = yearAt(props.anchor, offset);
  const newest = crowd.cohorts.at(-1);
  const years = useMemo(
    () =>
      crowd.cohorts.map((c) => {
        const months = Array<number>(crowd.month_starts.length).fill(0);
        c.counts.forEach((v, i) => {
          months[c.from + i] = v;
        });
        return { year: c.year, came: c.came, here: c.here, months };
      }),
    [crowd.cohorts, crowd.month_starts.length],
  );
  const firstMonth = crowd.month_starts[0] ?? 0;
  const one = years.length === 1 ? years[0]! : null;
  const most = Math.max(0, ...(one?.months ?? []));
  const monthAt = (i: number) => month(Math.floor((crowd.month_starts[i] ?? firstMonth) / 86_400));

  const narrowed = view.find !== "" || view.year !== null;
  const listed = useMemo(() => {
    const busiest = crowd.by_state[view.state].flatMap((id) => {
      const l = byId.get(id);
      return l ? [listedOfLife(l)] : [];
    });
    if (!narrowed && view.more === 0) return { rows: busiest, total: crowd[view.state] };
    if (directory === null) return null;
    const kept = directory
      .filter((l) =>
        view.find !== ""
          ? matches(view.find, l.person.name, context.loginOf(l.person))
          : view.year !== null
            ? yearAt(l.first, offset) === view.year
            : l.state === view.state,
      )
      .sort((a, b) => b.inWindow - a.inWindow || b.commits - a.commits);
    return { rows: kept.slice(0, busiest.length + view.more * PAGE), total: kept.length };
  }, [
    crowd,
    byId,
    directory,
    view.state,
    view.find,
    view.year,
    view.more,
    narrowed,
    context,
    offset,
  ]);

  const rest = listed ? listed.total - listed.rows.length : 0;

  return (
    <>
      <div className="flex items-end gap-8 px-6 pt-7 pb-6 max-lg:flex-col max-lg:items-start max-lg:gap-4 max-sm:px-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="type-title-28 text-balance text-primary">
            {window === "all"
              ? `${grouped(crowd.people)} people have committed to ${repo}`
              : `${grouped(crowd.window_people)} of ${grouped(crowd.people)} people committed ${inWindow(window)}`}
          </h2>
          {newest && <p className="type-body-14 text-secondary">{stillHereNote(crowd, newest)}</p>}
        </div>
        <Standing crowd={crowd} />
      </div>
      <section
        aria-label="The years they came"
        className="flex flex-col gap-5 border-t border-line-default p-6 max-sm:p-4"
      >
        <PaneHeader
          lead
          title={
            one
              ? `${grouped(most)} people committed in ${monthAt(one.months.indexOf(most))}, the most in one month`
              : cohortTitle(crowd.cohorts, crowd.people, anchorYear)
          }
          note={
            one
              ? `How many people committed in each month since ${monthAt(0)}.`
              : `A layer is a year: the people whose first commit was in it, and how many of them committed in each month since ${monthAt(0)}.`
          }
        />
        <Arrivals
          label={one ? "People, month by month" : "The people of each year, month by month"}
          years={years}
          start={new Date(firstMonth * 1000).toISOString().slice(0, 10)}
          height={300}
          active={view.year === null ? null : { year: view.year }}
          onSelect={
            one ? undefined : (t) => onView({ year: t.year === view.year ? null : t.year, more: 0 })
          }
        />
      </section>
      <div className="flex border-t border-line-default max-lg:flex-col">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-15 flex-wrap items-center gap-2 px-6 py-2 max-sm:px-4">
            <SearchField
              value={view.find}
              onChange={(find) => onView({ find, more: 0 })}
              label={`Find one of ${grouped(crowd.people)} people`}
              className="max-sm:h-11 max-sm:w-full"
            />
            <span className="flex-1" />
            {view.year !== null && (
              <Filter
                name="Came in"
                value={String(view.year)}
                onClear={() => onView({ year: null, more: 0 })}
              />
            )}
            {!narrowed && (
              <Choice<Presence>
                label="Who to list"
                value={view.state}
                onChange={(state) => onView({ state, more: 0 })}
                options={[
                  { value: "active", label: "Active" },
                  { value: "quiet", label: "Quiet" },
                  { value: "gone", label: "Gone" },
                ]}
              />
            )}
          </div>
          <div className="border-t border-line-default">
            <LivesHead first="Most commits first" sheet={sheet} />
          </div>
          {listed === null ? (
            <Coming />
          ) : listed.rows.length === 0 ? (
            <NoMatch
              title="Nobody here"
              reason={
                view.find ? `Nobody is called anything like “${view.find}”.` : "Nobody to list."
              }
              onClear={() => onView({ find: "", year: null, more: 0 })}
            />
          ) : (
            chunks(listed.rows, PAGE).map((some) => (
              <Part
                key={some[0]!.person.id}
                listed={some}
                known={byId}
                context={context}
                windowCommits={crowd.window_commits}
                Lives={Lives}
                height={52}
              >
                {(rows) => (
                  <>
                    <LivesRows
                      rows={rows}
                      sheet={sheet}
                      label="People"
                      href={links.href}
                      onOpen={links.onOpen}
                    />
                    <PhoneLives rows={rows} sheet={sheet} label="People" href={links.href} />
                  </>
                )}
              </Part>
            ))
          )}
          {rest > 0 && (
            <Pressable
              onClick={() => onView({ more: view.more + 1 })}
              className={cx(
                "flex h-12 cursor-pointer items-center gap-1 border-t border-line-default px-6 type-body-14 text-primary max-sm:min-h-11 max-sm:px-4",
                ringInside,
              )}
            >
              Show {grouped(Math.min(PAGE, rest))} of {grouped(rest)} more
              <ChevronDown size={16} className="text-tertiary" aria-hidden />
            </Pressable>
          )}
        </div>
        <aside
          aria-label="How much each made"
          className="flex shrink-0 flex-col gap-4.5 border-line-default p-6 max-lg:border-t max-sm:p-4 lg:w-85 lg:border-l"
        >
          <Bands crowd={crowd} window={window} />
        </aside>
      </div>
    </>
  );
}
