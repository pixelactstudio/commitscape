import type { Gallery } from "../../gallery/story";
import {
  DAY,
  END,
  FILES,
  FOLDERS,
  KILO_LINES_BY_YEAR,
  LANGUAGES,
  LIFE,
  LINES_WRITTEN,
  N,
  PEOPLE,
  WEEKS_BY_PERSON,
  presenceOf,
  rnd,
  shape,
  times,
  zeros,
  type Member,
} from "../../gallery/atlas";
import { Cell, Frame } from "./cells";
import {
  ActiveBand,
  AgeRows,
  Arrivals,
  Core,
  Hotspots,
  Languages,
  LifeLines,
  WhatStillRuns,
  YearsOfCode,
  lifeScale,
  type ArrivalYear,
  type CodeFolder,
  type HotFile,
  type Life,
  type Part,
  type Run,
} from "./index";

const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const dated = (t: number) =>
  new Date(t).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const historyStart = iso(END - (N - 1) * 7 * DAY);
const YEARS = [2026, 2025, 2024, 2023, 2022, 2021, 2020];

const five: CodeFolder[] = FOLDERS.slice(0, 3)
  .concat(FOLDERS.filter((f) => f.name === "i18n" || f.name === "adapters"))
  .map((f) => ({
    id: f.name,
    name: f.name,
    lines: KILO_LINES_BY_YEAR[f.name].map((v) => v * 1000),
  }));

const young: CodeFolder[] = [
  { id: "internal", name: "internal", lines: [130] },
  { id: "cmd", name: "cmd", lines: [38] },
  { id: "root", name: "root", lines: [42] },
];

const old: CodeFolder[] = [
  ["kernel", 586],
  ["drivers", 737],
  ["fs", 210],
  ["net", 173],
  ...times(212, (i) => [`more${i}`, 0.83] as const),
].map(([name, kilo], i) => {
  const r = rnd(i + 5);
  const weights = times(33, (y) => (y > 5 ? 0.35 : 0.3 + y * 0.25) * (0.6 + r()));
  const total = weights.reduce((a, b) => a + b, 0);
  return {
    id: String(name),
    name: String(name),
    lines: weights.map((w) => Math.round((w / total) * Number(kilo) * 1000)),
  };
});
const oldYears = times(33, (i) => 2026 - i);

const years = (folders: CodeFolder[], all: number[], seam: number, andBefore = false) => (
  <YearsOfCode
    label="Lines left by folder and year"
    folders={folders}
    years={all}
    andBefore={andBefore}
    seam={seam}
    height={140}
    labelWidth={100}
    minWidth={52}
    width={400}
    still
  />
);

const runs = (total: number, seed: number): Run[] => {
  const r = rnd(seed);
  const out: Run[] = [];
  let left = total;
  while (left > 0) {
    const lines = Math.min(left, Math.max(1, Math.round((total / 40) * (0.2 + r() * 1.6))));
    out.push({ lines, year: 2020 + Math.floor(r() * 7) });
    left -= lines;
  }
  return out;
};

const parts = (total: number, names: string[]): Part[] =>
  names.map((name, i) => ({ name, from: Math.round((i * total) / names.length) }));

const core = (body: Run[], named: Part[], view: [number, number]) => (
  <Core
    label="Lines of the file by the year they were written"
    runs={body}
    parts={named}
    now={2026}
    view={view}
    onView={() => {}}
    width={260}
    still
  />
);

const hot: HotFile[] = FILES.filter((f) => (f.commits ?? 0) >= 8 && f.lines >= 400).map((f, i) => ({
  id: String(i),
  name: f.name ?? `${f.part}-${i}.ts`,
  commits: f.commits ?? 0,
  lines: f.lines,
  state:
    f.owner === "tomas" || f.owner === "leo" ? "Gone" : f.owner === "morgan" ? "Quiet" : "Active",
  you: f.owner === "maya",
}));

const crowded: HotFile[] = times(1600, (i) => {
  const r = rnd(i + 11);
  return {
    id: String(i),
    name: `f${i}.ts`,
    commits: Math.round(9 * 2 ** (r() ** 3 * 5)),
    lines: Math.round(480 * 2 ** (r() ** 3 * 3.6)),
    state: r() > 0.9 ? "Gone" : r() > 0.9 ? "Quiet" : "Active",
  };
});

const top = [...crowded].sort((a, b) => b.commits * b.lines - a.commits * a.lines);
["controller.ts", "reconcile.ts", "scheduler.ts", "hydrate.ts"].forEach((name, i) => {
  top[i]!.name = name;
});

const two: HotFile[] = [
  { id: "a", name: "parse.ts", commits: 14, lines: 900, state: "Active", you: true },
  { id: "b", name: "lexer.ts", commits: 10, lines: 640, state: "Active", you: true },
];

const member = (id: Member): Life => ({
  id,
  name: PEOPLE[id],
  weeks: WEEKS_BY_PERSON[id],
  you: id === "maya",
  state: presenceOf(id),
  last: presenceOf(id) === "Active" ? undefined : `Last ${dated(LIFE[id][1])}`,
});
const members = (Object.keys(LIFE) as Member[]).map(member);

const one: Life = {
  id: "one",
  name: "J",
  weeks: zeros(N).map((_, i) => (i === N - 3 ? 1 : 0)),
  state: "Active",
};
const giant: Life = {
  ...member("jordan"),
  id: "giant",
  weeks: WEEKS_BY_PERSON.jordan.map((v, i) => (i > 340 && i < 345 ? v + 60 : v)),
};

const scale = lifeScale(members);

const lives = (people: Life[], max = scale) => (
  <LifeLines
    label="Commits of each person over time"
    start={historyStart}
    people={people}
    max={max}
    rowHeight={44}
    width={400}
    still
  />
);

const active = times(84, (i) => Math.round(512 / (1 + Math.exp(-(i - 42) / 12))));

const came = (count: number, first: number, monthly: number): ArrivalYear[] =>
  times(count, (y) => {
    const months = times(count * 12, (m) => {
      const age = m - y * 12;
      if (age < 0) return 0;
      const fade = age < 12 ? 0.4 + age / 20 : Math.exp(-(age - 12) / 20) * 0.8 + 0.08;
      return Math.round(monthly * (1 + y / 3) * fade * (0.9 + 0.2 * Math.sin(m / 5 + y)));
    });
    const arrived = 400 + y * 260;
    return {
      year: first + y,
      came: arrived,
      here: Math.round(arrived * (y === count - 1 ? 1 : 0.06 + y * 0.015)),
      months,
    };
  });

const written = LINES_WRITTEN.map(([year, added, left]) => ({
  year,
  added: added * 1000,
  left: left * 1000,
}));

const languages = LANGUAGES.names.map((name, k) => ({ name, values: LANGUAGES.values[k]! }));

const manyLanguages = times(31, (i) => ({
  name: ["TypeScript", "Go", "Rust", "Python", "JavaScript", "C"][i] ?? `Language ${i}`,
  values: shape(i + 3, 13, 0.5).map((v) => Math.round((v * 400) / (i + 1))),
}));

const gallery: Gallery = {
  title: "Drawings of code",
  stories: [
    {
      name: "Years of code",
      width: 1344,
      node: (
        <Frame>
          <Cell name="A repository from this year">{years(young, [2026], 2026)}</Cell>
          <Cell name="Normal">{years(five, YEARS, 2023, true)}</Cell>
          <Cell name="Thirty years">{years(old, oldYears, 2021)}</Cell>
          <Cell name="Nothing">{years([], YEARS, 2023)}</Cell>
        </Frame>
      ),
    },
    {
      name: "Years of code, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="By folder" width={326}>
            <AgeRows folders={five} years={YEARS} seam={2023} />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "The core",
      width: 944,
      node: (
        <Frame>
          <Cell name="40 lines" width={260}>
            {core([{ lines: 40, year: 2026 }], [{ name: "main", from: 0 }], [0, 40])}
          </Cell>
          <Cell name="Normal" width={260}>
            {core(
              runs(1840, 3),
              parts(1840, [
                "imports",
                "readLoaders",
                "streamDeferred",
                "cacheKey",
                "revalidate",
                "helpers",
              ]),
              [140, 360],
            )}
          </Cell>
          <Cell name="Far too much" width={260}>
            {core(
              runs(48_000, 4),
              parts(48_000, ["open", "parse", "emit", "retry", "merge", "walk", "index"]),
              [18_000, 18_100],
            )}
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Hotspots",
      width: 1344,
      node: (
        <Frame>
          <Cell name="Two Hotspots">
            <Hotspots label="Files by commits and lines" files={two} still />
          </Cell>
          <Cell name="Normal">
            <Hotspots label="Files by commits and lines" files={hot} still />
          </Cell>
          <Cell name="Far too much">
            <Hotspots label="Files by commits and lines" files={crowded} still />
          </Cell>
          <Cell name="Nothing">
            <Hotspots label="Files by commits and lines" files={[]} still />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Life lines",
      width: 1344,
      node: (
        <Frame>
          <Cell name="One commit">{lives([one])}</Cell>
          <Cell name="A little, then gone">{lives([member("leo")])}</Cell>
          <Cell name="Normal">{lives([member("jordan")])}</Cell>
          <Cell name="You">{lives([member("maya")])}</Cell>
          <Cell name="One giant month">{lives([giant], lifeScale([giant]))}</Cell>
          <Cell name="Far too much">
            <ActiveBand label="People active each month" active={active} width={400} />
          </Cell>
          <Cell name="Everybody" width={810}>
            <LifeLines
              label="Commits of each person over time"
              start={historyStart}
              people={members}
              width={810}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Life lines, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="Everybody" width={326}>
            <LifeLines
              label="Commits of each person over time"
              start={historyStart}
              people={members}
              width={326}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "The years they came",
      width: 1214,
      node: (
        <Frame>
          <Cell name="One year">
            <Arrivals
              label="People by the year of their first commit"
              start="2026-01-01"
              years={came(1, 2026, 60)}
              height={150}
              table={false}
              width={400}
              still
            />
          </Cell>
          <Cell name="Five years">
            <Arrivals
              label="People by the year of their first commit"
              start="2011-01-01"
              years={came(5, 2011, 25)}
              height={150}
              table={false}
              width={400}
              still
            />
          </Cell>
          <Cell name="Sixteen years" width={840}>
            <Arrivals
              label="People by the year of their first commit"
              start="2011-01-01"
              years={came(16, 2011, 70)}
              width={840}
              still
            />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "What still runs",
      width: 904,
      node: (
        <Frame>
          <Cell name="Normal">
            <WhatStillRuns label="Lines written and left by year" years={written} you still />
          </Cell>
          <Cell name="One year">
            <WhatStillRuns label="Lines written and left by year" years={written.slice(-1)} still />
          </Cell>
          <Cell name="Thirty years">
            <WhatStillRuns
              label="Lines written and left by year"
              years={times(30, (i) => ({
                year: 1997 + i,
                added: 4000 + i * 700,
                left: 400 + i * i * 18,
              }))}
              still
            />
          </Cell>
          <Cell name="Nothing">
            <WhatStillRuns label="Lines written and left by year" years={[]} still />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Languages",
      width: 904,
      node: (
        <Frame>
          <Cell name="Normal">
            <Languages
              label="Commits by language over the years"
              languages={languages}
              years={LANGUAGES.years}
              still
            />
          </Cell>
          <Cell name="One">
            <Languages
              label="Commits by language over the years"
              languages={languages.slice(2, 3)}
              years={LANGUAGES.years}
              still
            />
          </Cell>
          <Cell name="31 languages">
            <Languages
              label="Commits by language over the years"
              languages={manyLanguages}
              years={LANGUAGES.years}
              still
            />
          </Cell>
          <Cell name="Nothing">
            <Languages label="Commits by language over the years" languages={[]} years={[]} still />
          </Cell>
        </Frame>
      ),
    },
    {
      name: "Code, phone",
      width: 390,
      node: (
        <Frame>
          <Cell name="The core" width={326}>
            <Core
              label="Lines of the file by the year they were written"
              runs={runs(1840, 3)}
              parts={parts(1840, ["imports", "readLoaders", "helpers"])}
              now={2026}
              view={[140, 360]}
              onView={() => {}}
              width={164}
              still
            />
          </Cell>
          <Cell name="Hotspots" width={326}>
            <Hotspots label="Files by commits and lines" files={hot} width={326} still />
          </Cell>
          <Cell name="The years they came" width={326}>
            <Arrivals
              label="People by the year of their first commit"
              start="2011-01-01"
              years={came(16, 2011, 70)}
              table={false}
              height={160}
              width={326}
              still
            />
          </Cell>
          <Cell name="What still runs" width={326}>
            <WhatStillRuns
              label="Lines written and left by year"
              years={written}
              widest={40}
              gap={4}
              width={326}
              still
            />
          </Cell>
          <Cell name="Languages" width={326}>
            <Languages
              label="Commits by language over the years"
              languages={languages}
              years={LANGUAGES.years}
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
