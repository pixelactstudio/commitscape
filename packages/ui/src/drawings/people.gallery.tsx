import type { Gallery } from "../../gallery/story";
import {
  DAY,
  DAYS_BY_PERSON,
  END,
  HOURS,
  MY_YEAR,
  PEOPLE,
  rnd,
  times,
  zeros,
} from "../../gallery/atlas";
import { Cell, Frame } from "./cells";
import {
  BackToBack,
  Columns,
  Shoreline,
  SmallHill,
  SmallYear,
  Week,
  smallScale,
  type YearRepository,
} from "./index";

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const yearStart = iso(END - 363 * DAY);

const at = (length: number, spots: Record<number, number>): number[] => {
  const out = zeros(length);
  for (const [i, v] of Object.entries(spots)) out[Number(i)] = v;
  return out;
};

const mine: YearRepository[] = MY_YEAR.map((r) => ({
  id: `${r.owner}/${r.name}`,
  name: r.name,
  made: r.made,
  reviewed: r.reviewed,
}));
const few: YearRepository[] = [
  {
    id: "fenwick",
    name: "fenwick",
    made: at(364, { 211: 3, 280: 1, 301: 5, 340: 1, 355: 2, 356: 1 }),
    reviewed: at(364, { 301: 2 }),
  },
];
const reviews: YearRepository[] = mine.map((r, i) => ({
  ...r,
  made: r.made.map((v, d) => Math.round(v * (i ? 0.2 : 0.3) * (d > 200 && d < 260 ? 2.5 : 1))),
  reviewed: r.reviewed?.map((v) => v * 6),
}));

const year = (repositories: YearRepository[], emptyNote?: string) => (
  <Shoreline
    label="A year of commits and reviews"
    start={yearStart}
    repositories={repositories}
    emptyNote={emptyNote}
    width={400}
    still
  />
);

const columns = (weeks: number[], own?: number[]) => (
  <Columns label="Commits a week" start={yearStart} weeks={weeks} mine={own} still />
);
const total61 = (() => {
  const own = times(52, (i) =>
    [0, 7].includes(i) || (i > 9 && i < 22) || (i > 28 && i < 31) || i > 31
      ? i > 41 && i < 47
        ? 2
        : 1
      : 0,
  );
  const others = times(52, (i) =>
    i === 14 || i === 16 || (i > 35 && i < 41) ? 1 : i > 41 && i < 45 ? 2 : i > 49 ? 1 : 0,
  );
  return { own, all: own.map((v, i) => v + others[i]!) };
})();

const sparse = (seed: number, chance: number, size: number) => {
  const r = rnd(seed);
  return times(364, () => (r() < chance ? 1 + Math.floor(r() * size) : 0));
};
const quiet = sparse(5, 0.08, 1);
const you = DAYS_BY_PERSON.maya;
const busiest = DAYS_BY_PERSON.jordan;
const scale = smallScale([quiet, you, busiest]);

const hill = (days: number[], own = false) => (
  <SmallHill label="Commits over 12 months" days={days} you={own} max={scale} still />
);

const week = (hours: number[][]) => (
  <Week
    label="Commits by weekday and hour"
    hours={hours}
    peak={46}
    gap={22}
    every={6}
    width={400}
    still
  />
);
const three = times(7, (d) => at(24, d === 1 ? { 21: 1 } : d === 5 ? { 10: 1, 11: 1 } : {}));
const allDay = times(7, (d) =>
  times(24, (h) => Math.round((d < 5 ? 210 : 90) * (1 + 0.12 * Math.sin(h / 4 + d)))),
);

const posts = (count: number, from: number) => {
  const r = rnd(count);
  return times(count, (i) => ({
    id: String(i),
    day: from + Math.floor(r() * (363 - from)),
    repository: [
      "northwind/atlas",
      "mayachen/mayachen.dev",
      "quarry-labs/ledger",
      "lumen-ui/lumen",
    ][Math.floor(r() ** 2 * 4)]!,
    lines: Math.round(5 + r() ** 3 * 900),
  }));
};

const sides = (
  <BackToBack
    label="Your days and Jordan's days"
    start={yearStart}
    left={{ name: "You", days: DAYS_BY_PERSON.maya, you: true }}
    right={{ name: PEOPLE.jordan, days: DAYS_BY_PERSON.jordan }}
    still
  />
);

const gallery: Gallery = {
  title: "Drawings of people",
  stories: [
    {
      name: "Your year",
      width: 904,
      node: (
        <Frame>
          <Cell name="Nothing">{year([], "The last one was in lumen, on 9 June 2024")}</Cell>
          <Cell name="A few">{year(few)}</Cell>
          <Cell name="Normal">{year(mine)}</Cell>
          <Cell name="Mostly reviews">{year(reviews)}</Cell>
        </Frame>
      ),
    },
    {
      name: "Your year, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="Normal" width={326}>
            <Shoreline
              label="A year of commits and reviews"
              start={yearStart}
              repositories={mine}
              width={326}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Columns",
      width: 1044,
      node: (
        <Frame>
          <Cell name="One commit" width={300}>
            {columns(at(52, { 51: 1 }), at(52, { 51: 1 }))}
          </Cell>
          <Cell name="Two commits" width={300}>
            {columns(at(52, { 48: 1, 51: 1 }))}
          </Cell>
          <Cell name="61 commits" width={300}>
            {columns(total61.all, total61.own)}
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Small hills",
      width: 1384,
      node: (
        <Frame>
          <Cell name="Nothing" width={232}>
            {hill(zeros(364))}
          </Cell>
          <Cell name="One commit" width={232}>
            {hill(at(364, { 195: 1 }))}
          </Cell>
          <Cell name="Quiet" width={232}>
            {hill(quiet)}
          </Cell>
          <Cell name="You" width={232}>
            {hill(you, true)}
          </Cell>
          <Cell name="The busiest person" width={232}>
            {hill(busiest)}
          </Cell>
        </Frame>
      ),
    },
    {
      name: "The week",
      width: 1344,
      node: (
        <Frame>
          <Cell name="Three commits">{week(three)}</Cell>
          <Cell name="Normal">{week(HOURS)}</Cell>
          <Cell name="Day and night">{week(allDay)}</Cell>
          <Cell name="Nothing">{week(times(7, () => zeros(24)))}</Cell>
        </Frame>
      ),
    },
    {
      name: "The week, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="Normal" width={326}>
            <Week
              label="Commits by weekday and hour"
              hours={HOURS}
              peak={46}
              gap={22}
              every={6}
              width={326}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Back to back",
      width: 904,
      node: (
        <Frame>
          <Cell name="Normal">{sides}</Cell>
          <Cell name="One day">
            <BackToBack
              label="One day each"
              start={yearStart}
              left={{ name: "You", days: at(364, { 300: 1 }), you: true }}
              right={{ name: "J", days: at(364, { 100: 1 }) }}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "A small year",
      width: 1344,
      node: (
        <Frame>
          <Cell name="Nothing">
            <SmallYear
              label="A year, a mark for each thing done"
              start={yearStart}
              days={364}
              posts={[]}
              still
            />
          </Cell>
          <Cell name="Joined last month">
            <SmallYear
              label="A year, a mark for each thing done"
              start={yearStart}
              days={364}
              from={334}
              posts={posts(6, 334)}
              still
            />
          </Cell>
          <Cell name="Normal">
            <SmallYear
              label="A year, a mark for each thing done"
              start={yearStart}
              days={364}
              posts={posts(180, 0)}
              still
            />
          </Cell>
          <Cell name="Far too much">
            <SmallYear
              label="A year, a mark for each thing done"
              start={yearStart}
              days={364}
              posts={posts(4000, 0)}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "People, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="Columns" width={326}>
            <Columns
              label="Commits a week"
              start={yearStart}
              weeks={total61.all}
              mine={total61.own}
              width={326}
              still
            />
          </Cell>
          <Cell name="Small hill" width={326}>
            <SmallHill label="Commits over 12 months" days={you} you width={326} still />
          </Cell>
          <Cell name="Back to back" width={326}>
            <BackToBack
              label="Your days and Jordan's days"
              start={yearStart}
              left={{ name: "You", days: DAYS_BY_PERSON.maya, you: true }}
              right={{ name: PEOPLE.jordan, days: DAYS_BY_PERSON.jordan }}
              width={326}
              still
            />
          </Cell>
          <Cell name="A small year" width={326}>
            <SmallYear
              label="A year, a mark for each thing done"
              start={yearStart}
              days={364}
              posts={posts(20, 0)}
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
