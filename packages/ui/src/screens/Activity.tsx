import { useContext } from "react";
import type { Activity as ActivityAnswer, Days } from "@commitscape/data";
import { activityWeek } from "../briefs";
import { ActivityView } from "../activity/ActivityView";
import {
  kindsOf,
  leadOf,
  seriesOf,
  showOf,
  sizeSentence,
  weekFinding,
  windowWords,
  type Series,
  type Show,
} from "../activity/model";
import { StaleContext, useBrief, useData } from "../data";
import { Notice, SkeletonRow, useReportClock } from "../ds";
import { useTo } from "../entityLink";
import { dayAt } from "../format";
import { activityAsked, NO_DRILL, windowOf, type Drill } from "../route";
import * as to from "../to";
import type { ScreenProps } from "./props";

const DAY = 86_400;

/** The Activity screen: a day of the Window opens its commits, as do an hour of the week and a kind of work. */
export function Activity(props: ScreenProps) {
  return props.route.person === undefined ? <EveryDay {...props} /> : <OnePerson {...props} />;
}

function EveryDay(props: ScreenProps) {
  const days = useData<Days>("/api/days", props.params);
  return days.data ? <WithDays {...props} days={days.data} /> : <OnePerson {...props} />;
}

function WithDays({ days, ...props }: ScreenProps & { days: Days }) {
  const week = useBrief(activityWeek, activityAsked(props.route, props.params)).data;
  return (
    <Page
      {...props}
      series={seriesOf(days, null)}
      everyDay
      week={week}
      error={null}
    />
  );
}

function OnePerson(props: ScreenProps) {
  const activity = useData<ActivityAnswer>(
    "/api/activity",
    activityAsked(props.route, props.params),
  );
  return (
    <Page
      {...props}
      series={seriesOf(null, activity.data)}
      week={activity.data}
      error={activity.error}
    />
  );
}

function Page({
  meta,
  route,
  go,
  series,
  everyDay = false,
  week,
  error,
}: ScreenProps & {
  series: Series | null;
  everyDay?: boolean;
  week: Pick<ActivityAnswer, "week" | "sizes"> | null;
  error: string | null;
}) {
  const stale = useContext(StaleContext);
  const link = useTo();
  const { offset } = useReportClock();
  if (!series)
    return (
      <div className="px-6 py-7 max-sm:px-4">
        <Notice kind="failed">Activity could not be read. {error}</Notice>
      </div>
    );
  const window = windowOf(route, meta);
  const ranged = route.from !== undefined || route.to !== undefined;
  const lines = series.added !== null && series.removed !== null;
  const shows: Show[] = [
    ...(lines ? (["lines"] as const) : []),
    "commits",
    ...(series.people ? (["people"] as const) : []),
  ];
  const asked = showOf(route.view);
  const show: Show = shows.includes(asked) ? asked : "commits";
  const lead = leadOf(series, everyDay && !lines ? asked : show, windowWords(window, ranged));
  const last = series.first + series.commits.length - 1;
  const inSpan = (day: number) => day >= series.first && day <= last;
  const commits = (drill: Drill) => ({
    screen: "commits" as const,
    ...NO_DRILL,
    q: undefined,
    merges: "out",
    who: route.person,
    ...drill,
  });
  const within = window === "all" && !ranged ? {} : { since: series.first, until: last };
  return (
    <ActivityView
      lead={lead}
      show={show}
      shows={shows}
      onShow={(next) => go({ view: next === "lines" ? undefined : next }, true)}
      start={new Date(series.first * DAY * 1000).toISOString().slice(0, 10)}
      releases={series.releases
        .map((r) => ({ day: dayAt(r.time, offset), name: r.name }))
        .filter((r) => inSpan(r.day))
        .map((r) => ({ ...r, day: r.day - series.first }))}
      moments={series.marks
        .filter((m) => inSpan(m.day))
        .map((m) => ({
          day: m.day - series.first,
          text: `${m.person.name.split(" ")[0]}’s ${m.first ? "first commit" : "last"}`,
        }))}
      onDays={(from, until) =>
        go(commits({ since: series.first + from, until: series.first + until }))
      }
      week={week?.week.length ? week.week : null}
      weekTitle={week?.week.length ? weekFinding(week.week) : null}
      onWeek={({ day, hour }) => go(commits({ ...within, weekday: day, hour }))}
      kinds={kindsOf(series)}
      sizes={sizeSentence(week?.sizes ?? null)}
      kindHref={(kind) => link.href(to.routeTo(route, commits({ ...within, kind: String(kind) })))}
      stale={stale}
    />
  );
}

/** The Activity screen while it is read: the finding, the days and the two panes under them, in their shape. */
export function ActivitySkeleton() {
  return (
    <div aria-busy className="flex w-full flex-col">
      <div className="flex flex-col gap-4 border-b border-line-default px-6 pt-7 pb-6 max-sm:px-4">
        <span aria-hidden className="h-6.5 w-110 max-w-full rounded-[3px] bg-data-track" />
        <span aria-hidden className="h-3 w-140 max-w-full rounded-[3px] bg-data-track" />
        <SkeletonRow shape="chart" className="h-105! px-0! max-sm:h-64!" />
      </div>
      <div className="flex flex-col lg:flex-row lg:divide-x lg:divide-line-default">
        <div className="flex-1 p-6 max-sm:p-4">
          <SkeletonRow shape="chart" className="h-80! px-0!" />
        </div>
        <div className="p-6 max-sm:p-4 lg:w-[29rem]">
          {Array.from({ length: 5 }, (_, i) => (
            <SkeletonRow key={i} shape="two" className="px-0!" />
          ))}
        </div>
      </div>
    </div>
  );
}
