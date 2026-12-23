import type { DriftBranch } from "../../src/drawings/drift-geometry";
import type { LandFile } from "../../src/drawings/land";
import type { TerracePackage } from "../../src/drawings/terraces-geometry";
import type { YearRepo } from "../../src/drawings/year-islands";
import { FILES } from "./files";
import { PEOPLE, TOTAL, FOLDERS } from "./history";
import { BRANCHES, DEPENDENCIES, LIFE, PULL_2852, presenceOf } from "./repository";
import { ELEVEN, JORDAN_YEAR, MY_YEARS, ORGANISATION, PUBLIC } from "./people";
import { KESTREL_BRANCHES, KESTREL_PACKAGES } from "./owner";
import { alloc, DAY, END, rnd, shape, sum, times, weekly } from "./random";

export const END_DAY = Math.round(END / DAY);

export type AtlasLandFile = LandFile & {
  name: string;
  heat: number;
  owner: string;
};

const DELETED = [150, 130, 122, 96, 79, 70, 66, 56, 53, 32];

export const ATLAS_LAND: AtlasLandFile[] = [
  ...FILES.map((f, i) => ({
    id: `${f.folder}/${f.part}/${f.name ?? i}`,
    folder: f.folder,
    region: f.part,
    lines: f.lines,
    born: i,
    name: f.name ?? `${f.part}-${i}.ts`,
    heat: f.heat,
    owner: f.owner as string,
  })),
  ...FOLDERS.flatMap((folder, k) =>
    times(DELETED[k]!, (j) => ({
      id: `${folder.name}/gone-${j}`,
      folder: folder.name,
      lines: 0,
      born: 1_000_000 + j,
      deleted: true,
      name: `gone-${j}.ts`,
      heat: 0,
      owner: "x",
    })),
  ),
];

export const HEAT_TONES = [
  "data-ground",
  "data-amount-2",
  "data-amount-4",
  "data-amount-6",
  "data-amount-7",
];

const tiny = (folder: string, lines: number[], heat: number, from: number): AtlasLandFile[] =>
  lines.map((l, i) => ({
    id: `${folder}/${i}`,
    folder,
    lines: l,
    born: from + i,
    name: `${folder}-${i}.go`,
    heat,
    owner: "maya",
  }));

export const NINE_FILES: AtlasLandFile[] = [
  ...tiny("internal/parse", [62, 41, 27], 2, 0),
  ...tiny("cmd/tern", [38], 2, 10),
  ...tiny("root", [21, 8, 5, 4, 4], 1, 20),
];

const HUGE_NAMES = [
  "kestrel-server",
  "kestrel-router",
  "adapters",
  "compiler",
  "devtools",
  "examples",
];

export const huge = (total: number, names: readonly string[], folders: number): AtlasLandFile[] => {
  const r = rnd(31);
  const weights = times(folders, (i) => 1 / (i + 1) ** 0.8);
  let born = 0;
  return alloc(weights, total).flatMap((count, k) =>
    times(count, (j) => ({
      id: `${k}/${j}`,
      folder: names[k] ?? `folder-${k}`,
      region: `s${Math.floor(j / Math.max(12, count / 5))}`,
      lines: Math.round(80 + r() ** 3 * 1900),
      born: born++,
      name: `${j}.ts`,
      heat: [0, 1, 1, 2, 2, 3, 4][Math.floor(r() ** 1.9 * 6.99)]!,
      owner: r() < 0.08 ? "jordan" : r() < 0.1 ? "tomas" : "maya",
    })),
  );
};

export const EIGHTY_THOUSAND = () => huge(80_000, HUGE_NAMES, 18);

export const SIX_NAMES = HUGE_NAMES;

export const standingWithout =
  (who: string) => (files: readonly AtlasLandFile[]) => (i: number) => {
    const owner = files[i]!.owner;
    if (owner === who) return "goes" as const;
    return owner in LIFE && presenceOf(owner as keyof typeof LIFE) === "Active"
      ? ("stays" as const)
      : ("none" as const);
  };

const PLACES = ["server/actions", "server/http", "router/loaders"];
const LEADS = ["actions.ts", "form-data.ts", "loaders.ts"];

export const PULL_LAND = PLACES.flatMap((place, k) => {
  const members = FILES.map((f, i) => ({ f, i })).filter(
    (q) => `${q.f.folder}/${q.f.part}` === place,
  );
  const wanted = PULL_2852.filter((p) => p[0] === place);
  const names = new Map<number, (typeof wanted)[number]>();
  for (const change of wanted) {
    const named = members.find((q) => q.f.name === change[1]);
    const free = members
      .filter((q) => !q.f.name && !names.has(q.i))
      .sort((a, b) => b.f.lines - a.f.lines)[3];
    const at = named ?? free;
    if (at) names.set(at.i, change);
  }
  const live = members.map(({ f, i }) => {
    const change = names.get(i);
    const name = change?.[1] ?? f.name ?? `${f.part}-${i}.ts`;
    return {
      id: `${place}/${name}`,
      folder: place,
      lines: f.lines,
      born: k * 1_000 + i,
      name,
      changed: change !== undefined,
      mine: change?.[4] === "maya",
      pin: change !== undefined && LEADS.includes(change[1]),
    };
  });
  return [
    ...live,
    ...times(12, (j) => ({
      id: `${place}/gone-${j}`,
      folder: place,
      lines: 0,
      born: 1_000_000 + j,
      deleted: true,
      name: `gone-${j}.ts`,
    })),
  ];
});

export const JORDAN_REPOS: YearRepo[] = JORDAN_YEAR.map((r) => ({
  name: r.name,
  days: r.made.map((v, i) => v + (r.reviewed[i] ?? 0)),
}));

export const ELEVEN_REPOS: YearRepo[] = ["notes-cli", "atlas", "fenwick"].map((name) => {
  const days = times(364, () => 0);
  for (const q of ELEVEN) if (q.repository.endsWith(`/${name}`)) days[q.index]!++;
  return { name, days };
});

export const MANY_REPOS: YearRepo[] = [
  "api",
  "web",
  "mobile",
  "infra",
  "docs",
  "design",
  "billing",
  "search",
  "mail",
  "auth",
  "jobs",
]
  .map((name, i) => ({ name, total: Math.round(900 / (1 + i * 0.6)) }))
  .concat(times(212, (i) => ({ name: `tool-${i}`, total: 2 })))
  .map((r, i) => ({
    name: r.name,
    days: weekly(alloc(shape(4000 + i * 7, 52, 0.7), r.total), 4000 + i).slice(-364),
  }));

export const RING_YEARS = MY_YEARS.map((y) => ({ year: y.year, total: y.total, days: y.days }));

export const RING_FIRST = [
  {
    year: 2026,
    total: ELEVEN.length,
    days: times(364, (d) => ELEVEN.filter((q) => q.index === d).length),
  },
];

export const RING_THIRTY = times(30, (i) => ({
  year: 1997 + i,
  total: 200 + i * i * 9,
  days: weekly(alloc(shape(3000 + i * 7, 52, 0.6), 200 + i * i * 9), i),
}));

const STATE = {
  "In flight": "flight",
  Waiting: "waiting",
  Abandoned: "abandoned",
} as const;

export const ATLAS_BRANCHES: DriftBranch[] = BRANCHES.map((b) => ({
  name: b.name,
  ahead: b.ahead,
  days: b.lastCommit,
  state: STATE[b.state],
  mine: b.who === "maya",
}));

export const MANY_BRANCHES: DriftBranch[] = KESTREL_BRANCHES.map((b) => ({
  name: b.name ?? "",
  ahead: b.ahead,
  days: b.lastCommit,
  state: STATE[b.state],
}));

const LEVEL = {
  latest: "latest",
  patch: "patch",
  minor: "minor",
  major1: "major",
  major2: "majors",
} as const;

const PRIORITY = { Act: "act", Plan: "plan", Watch: "watch", Fine: "fine" } as const;

export const ATLAS_PACKAGES: TerracePackage[] = DEPENDENCIES.map((d) => ({
  name: d.name ?? "",
  level: LEVEL[d.level],
  priority: PRIORITY[d.priority],
  production: d.run === "Production",
  days: d.days,
}));

export const MANY_PACKAGES: TerracePackage[] = KESTREL_PACKAGES.map((d) => ({
  name: d.name ?? "",
  level: LEVEL[d.level],
  priority: PRIORITY[d.priority],
  production: d.run === "Production",
  days: d.days,
}));

export const ESTATE = ORGANISATION.map((q) => ({
  name: q.name,
  lines: q.kiloLines * 1_000,
  changes: q.commits,
  owners: q.by.map((p) => PEOPLE[p as keyof typeof PEOPLE] ?? p),
}));

export const ATLAS_WEEKS = TOTAL;

export const MAYA_WEEKS = PUBLIC.years.flatMap((y) =>
  times(52, (i) => sum(y.days.slice(i * 7, i * 7 + 7))),
);
