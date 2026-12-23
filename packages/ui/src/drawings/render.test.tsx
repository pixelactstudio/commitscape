import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vite-plus/test";
import {
  ActiveBand,
  ActivityDays,
  Arrivals,
  BackToBack,
  CodeAge,
  CodeAgeList,
  Columns,
  Core,
  Hills,
  HistoryStrip,
  Hotspots,
  HowFarApart,
  Languages,
  LifeLines,
  NotThere,
  OneMarkEach,
  River,
  Shoreline,
  SmallHill,
  SmallYear,
  Stems,
  Steps,
  Tide,
  VitalSigns,
  Waits,
  Week,
  WhatStillRuns,
  YearSpine,
} from "./index";

const start = "2025-12-11";
const PHONE = 358;

function drawings(series: number[]): Record<string, ReactElement> {
  const n = series.length;
  const day = (i: number) => series[i] ?? 0;
  const some = n > 0;
  return {
    hills: (
      <Hills
        label="Hills"
        start={start}
        width={PHONE}
        rows={some ? [{ id: "a", name: "src", days: series }] : []}
        releases={[{ day: 0, name: "v1" }]}
        active={{ row: "a", day: n - 1 }}
      />
    ),
    history: (
      <HistoryStrip
        weeks={series}
        start={start}
        from={Math.max(0, n - 13)}
        to={n}
        onWindow={() => {}}
        width={PHONE}
      />
    ),
    river: (
      <River
        label="River"
        start={start}
        width={PHONE}
        people={[
          { id: "a", name: "A", days: series },
          { id: "b", name: "B", days: series, you: true },
        ]}
      />
    ),
    strata: (
      <CodeAge
        label="Years"
        width={PHONE}
        labels={["2025", "2026"]}
        axis={["2025", "2026"]}
        whole={some ? [day(0), day(1)] : []}
        step="year"
        places={
          some ? [{ id: "a", name: "a", lines: [day(0), day(1)], before: day(0), middle: 200 }] : []
        }
      />
    ),
    ageRows: (
      <CodeAgeList
        labels={["2025", "2026"]}
        whole={some ? [day(0), day(1)] : []}
        places={
          some ? [{ id: "a", name: "a", lines: [day(0), day(1)], before: day(0), middle: 200 }] : []
        }
      />
    ),
    columns: <Columns label="Columns" start={start} weeks={series} width={PHONE} />,
    small: <SmallHill label="Small" days={series} width={PHONE} />,
    shoreline: (
      <Shoreline
        label="Year"
        start={start}
        width={PHONE}
        repositories={some ? [{ id: "a", name: "a", made: series, reviewed: series }] : []}
      />
    ),
    waits: (
      <Waits
        label="Waits"
        width={PHONE}
        items={series.map((h, i) => ({ id: String(i), hours: h }))}
        active="0"
      />
    ),
    marks: <OneMarkEach count={day(0)} size={96} label="Marks" />,
    week: (
      <Week
        label="Week"
        width={PHONE}
        hours={Array.from({ length: 7 }, (_, d) =>
          Array.from({ length: 24 }, (_, h) => day(d * 24 + h)),
        )}
      />
    ),
    spine: <YearSpine label="Spine" start={start} days={series} shown={[0, 0]} />,
    tide: (
      <Tide
        label="Tide"
        start={start}
        width={PHONE}
        days={series}
        releases={[{ day: 0, name: "v1" }]}
        active={1}
      />
    ),
    lives: (
      <LifeLines
        label="Lives"
        start={start}
        width={PHONE}
        people={[{ id: "a", name: "A", weeks: series, state: "Gone", last: "Last" }]}
        active={{ person: "a", week: 0 }}
      />
    ),
    band: <ActiveBand active={series} label="Band" width={PHONE} />,
    arrivals: (
      <Arrivals
        label="Arrivals"
        start="2011-06-01"
        width={PHONE}
        years={some ? [{ year: 2011, came: n, here: 1, months: series }] : []}
      />
    ),
    core: (
      <Core
        label="Core"
        now={2026}
        view={[0, 10]}
        onView={() => {}}
        runs={series.map((lines) => ({ lines, year: 2025 }))}
        parts={[{ name: "main", from: 0 }]}
      />
    ),
    hotspots: (
      <Hotspots
        label="Hotspots"
        width={PHONE}
        files={series.map((v, i) => ({
          id: String(i),
          name: "a.ts",
          commits: v,
          lines: v * 10,
          state: "Active",
        }))}
      />
    ),
    apart: (
      <HowFarApart
        label="Apart"
        width={PHONE}
        names={["a", "b"]}
        rows={series.slice(0, 6).map((v, i) => ({
          id: String(i),
          name: "Commits",
          what: "in 12 months",
          values: [v, day(i + 1)],
        }))}
      />
    ),
    back: (
      <BackToBack
        label="Back"
        start={start}
        width={PHONE}
        left={{ name: "a", days: series, you: true }}
        right={{ name: "b", days: series }}
      />
    ),
    still: (
      <WhatStillRuns
        label="Still"
        width={PHONE}
        years={series.slice(0, 18).map((v, i) => ({ year: 2000 + i, added: v, left: v / 2 }))}
      />
    ),
    languages: (
      <Languages
        label="Languages"
        width={PHONE}
        years={series.slice(0, 20).map((_, i) => 2000 + i)}
        languages={some ? [{ name: "Go", values: series.slice(0, 20) }] : []}
      />
    ),
    smallYear: (
      <SmallYear
        label="Small year"
        start={start}
        days={n}
        width={PHONE}
        posts={series
          .slice(0, 40)
          .map((v, i) => ({ id: String(i), day: i, repository: "a/b", lines: v }))}
      />
    ),
    steps: (
      <Steps
        label="Steps"
        width={PHONE}
        steps={[{ id: "a", name: "Review", median: day(0), waits: series }]}
      />
    ),
    activity: (
      <ActivityDays
        label="Activity"
        start={start}
        width={PHONE}
        added={series}
        removed={series}
        releases={[{ day: 0, name: "v1" }]}
        active={0}
      />
    ),
    signs: (
      <VitalSigns
        label="Signs"
        start={start}
        width={PHONE}
        signs={[
          {
            id: "a",
            name: "Commits",
            note: "",
            values: series,
            value: "1",
            step: true,
          },
        ]}
      />
    ),
    stems: (
      <Stems
        label="Stems"
        width={PHONE}
        line={day(0)}
        marks={series.slice(0, 12).map((v, i) => ({
          label: "Jan",
          name: `January ${i}`,
          value: v,
          words: String(v),
        }))}
      />
    ),
    notThere: <NotThere shape="river" width={PHONE} />,
  };
}

const CASES: Record<string, number[]> = {
  "no data": [],
  "one point": [1],
  "all zero": Array<number>(60).fill(0),
  "one giant value": [...Array<number>(60).fill(1), 90_000, 1],
  "ten years": Array.from({ length: 3650 }, (_, i) => (i * 7) % 11),
};

describe.each(Object.entries(CASES))("%s", (_, series) => {
  test.each(Object.entries(drawings(series)))("%s", (_name, element) => {
    const markup = renderToStaticMarkup(element);
    expect(markup).not.toBe("");
    expect(markup).not.toMatch(/NaN|Infinity|undefined/);
  });
});
