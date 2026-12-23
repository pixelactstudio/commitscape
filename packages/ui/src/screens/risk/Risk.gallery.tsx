import type { CoupledRow, Falls, Hotspot, Land, PersonRef, Presence } from "@commitscape/data";
import {
  COUPLED,
  FILES,
  FIXES,
  FOLDERS,
  HOTSPOTS,
  LIFE,
  PEOPLE,
  presenceOf,
  type AtlasFile,
  type Member,
} from "../../../gallery/atlas";
import type { Gallery } from "../../../gallery/story";
import { RiskView, type RiskViewProps } from "./RiskView";

const IDS = [...Object.keys(PEOPLE), "x"];

const person = (who: string): PersonRef => ({
  id: IDS.indexOf(who),
  name: who === "x" ? "Aiyana Cole" : PEOPLE[who as keyof typeof PEOPLE],
  colour: null,
  login: null,
});

const stateOf = (who: string): Presence =>
  who in LIFE ? (presenceOf(who as Member).toLowerCase() as Presence) : "active";

const pathOf = (f: AtlasFile, i: number) =>
  `${f.folder}/${f.part}/${f.name ?? `${f.part}-${i}.ts`}`;

const PATHS = new Map(FILES.map((f, i) => [f, pathOf(f, i)]));

const sum = (files: readonly AtlasFile[]) => files.reduce((a, f) => a + f.lines, 0);

const FALLS: Falls = (() => {
  const folders = FOLDERS.map((f) => {
    const own = FILES.filter((q) => q.folder === f.name);
    return {
      path: `${f.name}/`,
      lines: sum(own),
      nobody: sum(own.filter((q) => stateOf(q.owner) !== "active")),
    };
  });
  const lines = sum(FILES);
  const nobody = sum(FILES.filter((q) => stateOf(q.owner) !== "active"));
  const people = [...new Set(FILES.map((f) => f.owner))]
    .filter((who) => stateOf(who) === "active" && who !== "x")
    .map((who) => {
      const own = FILES.filter((f) => f.owner === who).sort((a, b) => b.lines - a.lines);
      return {
        person: person(who),
        lines: sum(own),
        files: own.length,
        share: sum(own) / lines,
        nobody_after: (nobody + sum(own)) / lines,
        by_folder: FOLDERS.map((f) => sum(own.filter((q) => q.folder === f.name))),
        parts: [],
        parts_total: who === "jordan" ? 10 : 4,
        lost: own.slice(0, 20).map((f) => ({ path: PATHS.get(f)!, lines: f.lines, next: null })),
        next: { person: person("priya"), parts: who === "jordan" ? 9 : 2, lines: 0 },
      };
    })
    .sort((a, b) => b.lines - a.lines);
  return { lines, nobody, folders, people, people_total: people.length };
})();

const LAND: Land = (() => {
  const sorted = [...FILES].sort((a, b) => b.lines - a.lines);
  const longest = sorted.slice(0, 400);
  const rest = FOLDERS.map((f) => {
    const own = sorted.slice(400).filter((q) => q.folder === f.name);
    return { folder: `${f.name}/`, files: own.length, lines: sum(own), commits: 0 };
  }).filter((r) => r.files > 0);
  return {
    window: "1y",
    files: FILES.length,
    lines: sum(FILES),
    commits: 2184,
    land: longest.map((f) => ({
      path: PATHS.get(f)!,
      lines: f.lines,
      commits: f.commits ?? 0,
      person: IDS.indexOf(f.owner),
      state: stateOf(f.owner),
    })),
    rest,
    people: IDS.map(person),
  };
})();

const HOT: Hotspot[] = HOTSPOTS.map((f, i) => {
  const commits = f.commits ?? 0;
  const owner = person(f.owner);
  const name = f.name ?? `${f.part}-${i}.ts`;
  return {
    path: `${f.folder}/${f.part}/${name}`,
    role: "code",
    lines: f.lines,
    churn: commits,
    score: commits * f.lines,
    complexity: 0,
    complexity_mean: 0,
    complexity_score: commits * f.lines,
    authors: 1,
    fixes: FIXES[name] ?? Math.round(commits * (0.18 + (f.lines % 23) / 100)),
    churn_by: [],
    lines_added: null,
    lines_removed: null,
    net_lines: null,
    last_touched: 0,
    owner: {
      person: owner,
      commits,
      share: 1,
      active: stateOf(f.owner) === "active",
      state: stateOf(f.owner),
      last_commit: null,
    },
    owners: [{ person: owner, commits }],
  };
});

const commitsOf = (name: string) => FILES.find((f) => f.name === name)?.commits ?? 30;

const PAIRS: CoupledRow[] = COUPLED.map(([dirA, a, dirB, b, degree, together]) => ({
  first: `${dirA}${a}`,
  second: `${dirB}${b}`,
  first_role: "code",
  second_role: "code",
  cross_folder: true,
  kind: "pair",
  together,
  first_commits: Math.max(together, commitsOf(a)),
  second_commits: Math.max(together, commitsOf(b)),
  degree: degree / 100,
  strength: "moderate",
  first_given_second: degree / 100,
  second_given_first: degree / 100,
}));

const ready = <T,>(data: T) => ({ data, missing: false, error: null });

const jordan = FALLS.people.find((p) => p.person.id === IDS.indexOf("jordan")) ?? null;

const VIEWER = "maya-chen";

const LOGINS = new Map([[IDS.indexOf("maya"), VIEWER]]);

const atlas: RiskViewProps = {
  falls: ready(FALLS),
  land: ready(LAND),
  chosen: jordan,
  hotspots: HOT,
  hotspotCount: HOT.length,
  pairs: PAIRS,
  pairCount: PAIRS.length,
  same: [],
  sameCount: 0,
  groups: [],
  files: [],
  rank: "lines",
  tab: null,
  file: null,
  all: false,
  viewer: VIEWER,
  logins: LOGINS,
  href: () => "#",
  onChoose: () => {},
};

const nothing: RiskViewProps = {
  ...atlas,
  falls: ready({ lines: 0, nobody: 0, folders: [], people: [], people_total: 0 }),
  land: ready({ ...LAND, files: 0, lines: 0, land: [], rest: [], people: [] }),
  chosen: null,
  hotspots: [],
  hotspotCount: 0,
  pairs: [],
  pairCount: 0,
};

const one: RiskViewProps = {
  ...atlas,
  falls: ready({
    lines: 120,
    nobody: 0,
    folders: [{ path: "src/", lines: 120, nobody: 0 }],
    people: [
      {
        ...jordan!,
        lines: 120,
        files: 1,
        nobody_after: 1,
        by_folder: [120],
        parts_total: 1,
        next: null,
      },
    ],
    people_total: 1,
  }),
  land: ready({
    ...LAND,
    files: 1,
    lines: 120,
    land: [
      { path: "src/main.rs", lines: 120, commits: 4, person: jordan!.person.id, state: "active" },
    ],
    rest: [],
  }),
  chosen: { ...jordan!, lines: 120, nobody_after: 1, by_folder: [120], next: null, parts_total: 1 },
  hotspots: [],
  hotspotCount: 0,
  pairs: [],
  pairCount: 0,
};

const huge: RiskViewProps = {
  ...atlas,
  land: ready({
    ...LAND,
    files: 164_000,
    rest: FOLDERS.map((f) => ({
      folder: `${f.name}/`,
      files: 16_000,
      lines: 2_800_000,
      commits: 0,
    })),
  }),
  falls: ready({
    ...FALLS,
    lines: FALLS.lines + 28_000_000,
    nobody: FALLS.nobody + 8_000_000,
    folders: FALLS.folders.map((f) => ({
      ...f,
      lines: f.lines + 2_800_000,
      nobody: f.nobody + 800_000,
    })),
  }),
  hotspotCount: 12_480,
};

const gallery: Gallery = {
  title: "Screens/Risk",
  stories: [
    { name: "Without Jordan", width: 1198, node: <RiskView {...atlas} /> },
    { name: "Nobody taken away", width: 1198, node: <RiskView {...atlas} chosen={null} /> },
    { name: "Phone", width: 390, node: <RiskView {...atlas} /> },
    { name: "Narrow, 820", width: 820, node: <RiskView {...atlas} /> },
    { name: "All pairs", width: 1198, node: <RiskView {...atlas} tab="pairs" /> },
    { name: "Nothing yet", width: 1198, node: <RiskView {...nothing} /> },
    { name: "One file", width: 1198, node: <RiskView {...one} /> },
    { name: "Very large", width: 1198, node: <RiskView {...huge} /> },
    {
      name: "What falls failed",
      width: 1198,
      node: (
        <RiskView
          {...atlas}
          falls={{ data: null, missing: false, error: "The engine did not answer." }}
          chosen={null}
        />
      ),
    },
    {
      name: "Written before",
      width: 1198,
      node: (
        <RiskView
          {...atlas}
          falls={{ data: null, missing: true, error: null }}
          land={{ data: null, missing: true, error: null }}
          chosen={null}
        />
      ),
    },
  ],
};

export default gallery;
