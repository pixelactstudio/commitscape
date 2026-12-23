import type { Gallery } from "../../gallery/story";
import {
  DAY,
  DAYS_ALL,
  DAYS_BY_FOLDER,
  DAYS_BY_PERSON,
  END,
  FOLDERS,
  LINES_BY_DAY,
  MY_DAYS_BY_FOLDER,
  N,
  PEOPLE,
  RELEASES,
  SIGNS,
  TOTAL,
  shape,
  times,
  zeros,
} from "../../gallery/atlas";
import { Cell, Frame } from "./cells";
import {
  ActivityDays,
  Hills,
  HistoryStrip,
  River,
  Tide,
  VitalSigns,
  type HillRow,
  type Release,
  type RiverPerson,
  type Sign,
} from "./index";

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const yearStart = iso(END - 363 * DAY);
const historyStart = iso(END - (N - 1) * 7 * DAY);

const releases: Release[] = RELEASES.filter((r) => r.at >= END - 363 * DAY).map((r) => ({
  day: Math.round((r.at - END) / DAY) + 363,
  name: r.version,
}));

const late = (days: number[], total: number, last: number): number[] => {
  const out = zeros(364);
  for (let i = 0; i < total; i++) out[363 - ((i * 7) % last)]!++;
  return out.map((v, i) => v + (days[i] ?? 0));
};

const folders: HillRow[] = FOLDERS.map((f) => ({
  id: f.name,
  name: f.name,
  days: DAYS_BY_FOLDER[f.name],
  mine: MY_DAYS_BY_FOLDER[f.name],
}));
const eight = folders.filter((f) => f.id !== "devtools" && f.id !== "scripts");

const busiest = [...folders]
  .sort((a, b) => b.days.reduce((n, v) => n + v, 0) - a.days.reduce((n, v) => n + v, 0))
  .slice(0, 6);

const giant: HillRow[] = ["i18n", "server", "router", "render"].map((id) => {
  const days = DAYS_BY_FOLDER[id as keyof typeof DAYS_BY_FOLDER];
  return {
    id,
    name: id,
    days: id === "render" ? days.map((v, i) => (i >= 75 && i < 82 ? v + 130 : v)) : days,
  };
});

const huge: HillRow[] = [
  ...folders
    .filter((f) => f.id !== "scripts")
    .map((f) => ({
      id: f.id,
      name:
        f.id === "render"
          ? "packages/kestrel-server/runtime"
          : f.id === "router"
            ? "packages/kestrel/router"
            : f.name,
      days: f.days.map((v) => v * 61),
    })),
  ...times(203, (i) => ({
    id: `small${i}`,
    name: `small-${i}`,
    days: times(364, (d) => ((d + i) % 4 === 0 ? 1 : 0)),
  })),
];

const hills = (rows: HillRow[], emptyNote?: string) => (
  <Hills
    label="Commits a week by folder"
    start={yearStart}
    rows={rows}
    amp={70}
    rowMin={26}
    labelWidth={72}
    valueWidth={48}
    emptyNote={emptyNote}
    width={400}
    still
  />
);

const person = (id: string, name: string, days: number[], you = false): RiverPerson => ({
  id,
  name,
  days,
  you,
});

const jordan = person("jordan", "Jordan", DAYS_BY_PERSON.jordan);
const you = person("maya", "You", DAYS_BY_PERSON.maya, true);
const everybody: RiverPerson[] = [
  ...Object.entries(DAYS_BY_PERSON)
    .filter(([id]) => id !== "maya" && id !== "others")
    .map(([id, days]) => person(id, PEOPLE[id as keyof typeof PEOPLE].split(" ")[0]!, days)),
  you,
  { id: "rest", name: "others", days: DAYS_BY_PERSON.others, others: 12 },
];
const crowd: RiverPerson[] = [
  person("oda", "Oda", DAYS_BY_PERSON.priya),
  person("ama", "Ama", DAYS_BY_PERSON.kenji),
  { id: "rest", name: "others", days: DAYS_ALL.slice(-364).map((v) => v * 4), others: 4118 },
];

const river = (people: RiverPerson[], height = 140, labelWidth = 84) => (
  <River
    label="Commits a week by person"
    start={yearStart}
    people={people}
    height={height}
    labelWidth={labelWidth}
    width={400}
    still
  />
);

const strip = (weeks: number[], start: string, back: number) => (
  <HistoryStrip
    weeks={weeks}
    start={start}
    from={weeks.length - back}
    to={weeks.length}
    onWindow={() => {}}
    width={400}
    still
  />
);

const thirty = shape(9, 1560, 0.5).map((v, i) => Math.round(v * (4 + i / 40)));

const everyRelease = (n: number, first: number): Release[] =>
  times(n, (i) => ({
    day: Math.round(((i + 1) * 355) / n),
    name: `v${first + i}`,
  }));

const tide = (days: number[], out: Release[]) => (
  <Tide
    label="Commits waiting for a release"
    start={yearStart}
    days={days}
    releases={out}
    width={400}
    still
  />
);

const signs: Sign[] = [
  {
    id: "commits",
    name: "Commits",
    note: "In the 12 months up to then",
    values: SIGNS.commits,
    value: "2,184",
    was: "1,950 a year ago",
  },
  {
    id: "people",
    name: "People",
    note: "With a commit in 12 months",
    values: SIGNS.people,
    value: "24",
    was: "21 a year ago",
  },
  {
    id: "review",
    name: "First review",
    note: "Median wait",
    values: SIGNS.firstReview,
    value: "3h 40m",
    was: "9h a year ago",
  },
  {
    id: "gap",
    name: "Days between releases",
    note: "Median of 12 months",
    values: SIGNS.gap,
    value: "41",
    was: "47 a year ago",
  },
  {
    id: "bus",
    name: "Bus Factor",
    note: "People behind 80% of commits",
    values: SIGNS.busFactor,
    value: "3",
    was: "4 a year ago",
    step: true,
    bad: true,
  },
  {
    id: "unowned",
    name: "Code without an Active owner",
    note: "Share of the lines",
    values: SIGNS.unowned,
    value: "24%",
    was: "17% a year ago",
    bad: true,
  },
];

const dayOfYear = (y: number, m: number, d: number) =>
  Math.round((Date.UTC(y, m - 1, d) - END) / DAY) + 364;
const moments = [
  { day: dayOfYear(2026, 4, 20), text: "Morgan’s last" },
  { day: dayOfYear(2026, 5, 18), text: "Ines’s last" },
  { day: dayOfYear(2026, 6, 8), text: "Aiyana’s first commit" },
];

const gallery: Gallery = {
  title: "Drawings of time",
  stories: [
    {
      name: "Hills",
      width: 1344,
      node: (
        <Frame>
          <Cell name="Nothing">{hills([], "The last one was on 3 March 2025")}</Cell>
          <Cell name="One folder, three weeks">
            {hills([{ id: "src", name: "src", days: late(zeros(364), 10, 21) }])}
          </Cell>
          <Cell name="A few">
            {hills([
              { id: "docs", name: "docs", days: late(zeros(364), 5, 56) },
              { id: "src", name: "src", days: late(zeros(364), 20, 91) },
            ])}
          </Cell>
          <Cell name="Normal">{hills(eight)}</Cell>
          <Cell name="One giant week">{hills(giant)}</Cell>
          <Cell name="Far too much">{hills(huge)}</Cell>
        </Frame>
      ),
    },
    {
      name: "Hills, wide",
      width: 874,
      node: (
        <Frame>
          <Cell name="With releases" width={810}>
            <Hills
              label="Commits a week by folder"
              start={yearStart}
              rows={folders}
              releases={releases}
              active={{ row: "router", day: 250 }}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Hills, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="Six busiest" width={326}>
            <Hills
              label="Commits a week by folder"
              start={yearStart}
              rows={busiest}
              amp={70}
              rowMin={26}
              labelWidth={64}
              valueWidth={40}
              width={326}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "All of the history",
      width: 1344,
      node: (
        <Frame>
          <Cell name="Three weeks old">{strip([3, 4, 3], iso(END - 2 * 7 * DAY), 3)}</Cell>
          <Cell name="One year old">{strip(TOTAL.slice(-52), yearStart, 13)}</Cell>
          <Cell name="Thirty years old">{strip(thirty, iso(END - 1559 * 7 * DAY), 13)}</Cell>
          <Cell name="All of atlas" width={810}>
            <HistoryStrip
              weeks={TOTAL}
              start={historyStart}
              from={N - 52}
              to={N}
              onWindow={() => {}}
              inset={[84, 44]}
              width={810}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "All of the history, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="All of atlas" width={326}>
            <HistoryStrip
              weeks={TOTAL}
              start={historyStart}
              from={N - 13}
              to={N}
              onWindow={() => {}}
              width={326}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Who over time",
      width: 904,
      node: (
        <Frame>
          <Cell name="One person">{river([you])}</Cell>
          <Cell name="Two people">{river([jordan, you], 120)}</Cell>
          <Cell name="Normal">{river(everybody)}</Cell>
          <Cell name="Far too much">{river(crowd, 140, 104)}</Cell>
        </Frame>
      ),
    },
    {
      name: "The tide",
      width: 1344,
      node: (
        <Frame>
          <Cell name="Never released">{tide(DAYS_ALL.slice(-364), [])}</Cell>
          <Cell name="Normal">{tide(DAYS_ALL.slice(-364), everyRelease(9, 1))}</Cell>
          <Cell name="Every week">{tide(DAYS_ALL.slice(-364), everyRelease(44, 120))}</Cell>
          <Cell name="Nothing">{tide([], [])}</Cell>
        </Frame>
      ),
    },
    {
      name: "Activity",
      width: 1214,
      node: (
        <Frame>
          <Cell name="Lines a day" width={1150}>
            <ActivityDays
              label="Lines added and removed on each day"
              start={iso(END - 364 * DAY)}
              added={LINES_BY_DAY.added}
              removed={LINES_BY_DAY.removed}
              releases={releases}
              moments={moments}
              note={{ title: "31k lines on 18 August", detail: "The old router was deleted" }}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Activity, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="Lines a day" width={326}>
            <ActivityDays
              label="Lines added and removed on each day"
              start={iso(END - 364 * DAY)}
              added={LINES_BY_DAY.added}
              removed={LINES_BY_DAY.removed}
              up={90}
              width={326}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Vitals over four years",
      width: 1214,
      node: (
        <Frame>
          <Cell name="Signs" width={1150}>
            <VitalSigns label="Six signs over four years" start="2022-12-01" signs={signs} still />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Vitals, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="Signs" width={326}>
            <VitalSigns
              label="Six signs over four years"
              start="2022-12-01"
              signs={signs.slice(0, 3)}
              width={326}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Time, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="Who over time" width={326}>
            <River
              label="Commits a week by person"
              start={yearStart}
              people={everybody}
              labelWidth={76}
              width={326}
              still
            />
          </Cell>
          <Cell name="The tide" width={326}>
            <Tide
              label="Commits waiting for a release"
              start={yearStart}
              days={DAYS_ALL.slice(-364)}
              releases={everyRelease(9, 1)}
              width={326}
              still
            />
          </Cell>
        </Frame>
      ),
    },
  ],
};

export default gallery;
