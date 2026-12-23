import {
  alloc,
  bumped,
  date,
  DAY,
  END,
  N,
  PREV,
  rnd,
  shape,
  sum,
  times,
  week,
  weekly,
  WIN,
  zeros,
  type Bump,
} from "./random";

export const PEOPLE = {
  maya: "Maya Chen",
  jordan: "Jordan Ellis",
  priya: "Priya Nair",
  sam: "Sam Okafor",
  riley: "Riley Brooks",
  kenji: "Kenji Watanabe",
  ines: "Ines Varga",
  tomas: "Tomás Ruiz",
  morgan: "Morgan Hale",
  aiyana: "Aiyana Cole",
  leo: "Leo Marchetti",
  nadia: "Nadia Rahman",
  bart: "Bartholomew Featherstonehaugh-Kowalczyk",
  oda: "Oda Lindqvist",
  j: "J",
  ama: "Ama Boateng",
  hiroko: "Hiroko Dallas",
  nik: "Nikola Brandt",
  rosa: "Rosa Iglesias",
  femi: "Femi Adeyemi",
} as const;

export type PersonId = keyof typeof PEOPLE;

const xmas = (i: number) => {
  const d = new Date(END - (N - 1 - i) * 7 * DAY);
  return (d.getUTCMonth() === 11 && d.getUTCDate() > 21) ||
    (d.getUTCMonth() === 0 && d.getUTCDate() < 5)
    ? 0.25
    : 1;
};

const person = (
  seed: number,
  a: number,
  b: number,
  pre: number,
  prev: number,
  win: number,
  bumps: Bump[] = [],
) => {
  const s = shape(seed, N).map((v, i) => (i < a || i > b ? 0 : v * xmas(i) * bumped(i, bumps)));
  const cut = (x: number, y: number) => s.map((v, i) => (i >= x && i < y ? v : 0));
  const p = [alloc(cut(0, PREV), pre), alloc(cut(PREV, WIN), prev), alloc(cut(WIN, N), win)];
  const o = s.map((_, i) => p[0][i] + p[1][i] + p[2][i]);
  if (b < N - 1 && !o[b]) {
    const j = o.indexOf(Math.max(...o));
    o[j]--;
    o[b]++;
  }
  if (!o[a]) {
    const lo = a < PREV ? 0 : a < WIN ? PREV : WIN;
    const hi = a < PREV ? PREV : a < WIN ? WIN : N;
    let j = lo;
    for (let i = lo; i < hi; i++) if (o[i] > o[j]) j = i;
    o[j]--;
    o[a]++;
  }
  return o;
};

export const WEEKS_BY_PERSON = {
  tomas: person(3, 0, week(2025, 3, 14), 1728, 60, 0, [
    [week(2023, 6), 9, 1.6],
    [20, 30, 1],
  ]),
  jordan: person(5, week(2019, 9, 9), N - 1, 1370, 700, 771, [
    [week(2026, 4, 10), 9, 1.5],
    [week(2023, 7), 14, 0.9],
  ]),
  morgan: person(12, week(2020, 1, 20), week(2026, 4, 20), 298, 60, 44),
  maya: person(8, week(2020, 10, 5), N - 1, 730, 560, 612, [[week(2026, 9, 25), 12, 1.7]]),
  ines: person(21, week(2021, 4, 12), week(2026, 5, 18), 322, 35, 31),
  priya: person(14, week(2022, 2, 14), N - 1, 246, 320, 398, [[week(2026, 7, 10), 8, 0.7]]),
  leo: person(31, week(2022, 6, 6), week(2023, 11, 20), 141, 0, 0),
  sam: person(44, week(2023, 6, 12), N - 1, 125, 90, 96),
  riley: person(52, week(2024, 2, 5), N - 1, 72, 80, 88),
  nadia: person(61, week(2024, 8, 19), week(2025, 11, 24), 52, 10, 0),
  kenji: person(73, week(2025, 7, 7), N - 1, 0, 25, 71),
  aiyana: person(80, week(2026, 6, 8), N - 1, 0, 0, 12),
  others: person(91, 8, N - 1, 194, 10, 61),
};

export const TOTAL = times(N, (i) => sum(Object.values(WEEKS_BY_PERSON).map((p) => p[i])));

export type FolderName =
  | "render"
  | "router"
  | "server"
  | "i18n"
  | "adapters"
  | "cli"
  | "devtools"
  | "build"
  | "utils"
  | "scripts";

export type Folder = {
  name: FolderName;
  kiloLines: number;
  files: number;
  born: number;
  window: number;
  all: number;
  seed: number;
  weeks: number[];
};

const folder = (
  name: FolderName,
  kiloLines: number,
  files: number,
  born: number,
  window: number,
  all: number,
  seed: number,
): Folder => ({ name, kiloLines, files, born, window, all, seed, weeks: [] });

export const FOLDERS: Folder[] = [
  folder("render", 124, 348, 0, 540, 2310, 1),
  folder("router", 105, 286, 3, 612, 2460, 2),
  folder("server", 96, 271, week(2019, 11), 421, 1720, 3),
  folder("i18n", 58, 214, week(2021, 9), 176, 610, 4),
  folder("adapters", 52, 176, week(2021, 3), 214, 830, 5),
  folder("cli", 44, 158, week(2020, 4), 188, 760, 6),
  folder("devtools", 42, 149, week(2022, 6), 84, 540, 7),
  folder("build", 38, 124, 18, 142, 690, 8),
  folder("utils", 34, 118, 6, 118, 520, 9),
  folder("scripts", 19, 62, 0, 31, 240, 10),
];

{
  const shapes = FOLDERS.map((f) =>
    shape(f.seed * 17 + 2, N, 0.4).map((v, i) =>
      i < f.born
        ? 0
        : Math.pow(v, 0.8) * (i < WIN ? (f.all - f.window) / (9412 - 2184) : f.window / 2184),
    ),
  );
  const totals = TOTAL.map((_, i) => sum(shapes.map((x) => x[i])));
  FOLDERS.forEach((f, k) => {
    const w = TOTAL.map((t, i) => (t * shapes[k][i]) / (totals[i] || 1));
    const before = alloc(
      w.map((v, i) => (i < WIN ? v : 0)),
      f.all - f.window,
    );
    const within = alloc(
      w.map((v, i) => (i >= WIN ? v : 0)),
      f.window,
    );
    f.weeks = before.map((v, i) => v + within[i]);
  });
}

export const PULL_REQUESTS = (() => {
  const s = shape(301, N, 0.3);
  const w = TOTAL.map((t, i) => (i < 30 ? 0 : t * s[i] ** 0.4));
  const a = alloc(
    w.map((v, i) => (i < WIN ? v : 0)),
    2602,
  );
  const b = alloc(
    w.map((v, i) => (i >= WIN ? v : 0)),
    909,
  );
  return a.map((v, i) => v + b[i]);
})();

export type Release = {
  version: string;
  at: number;
  major: number;
  first: boolean;
  commits?: number;
  mine?: number;
  note?: string;
};

export const RELEASES: Release[] = (() => {
  const out: Release[] = [];
  const run = (major: number, from: number, to: number, k: number) => {
    for (let i = 0; i < k; i++)
      out.push({
        version: `v${major}${i ? ".x" : ".0.0"}`,
        at: from + ((to - from) * i) / (k - 1),
        major,
        first: !i,
      });
  };
  run(0, date(2019, 4, 2), date(2020, 2, 20), 11);
  run(1, date(2020, 6, 17), date(2022, 3, 8), 18);
  run(2, date(2022, 5, 30), date(2025, 10, 14), 20);
  const third: [string, number, number, string][] = [
    ["v3.0.0", date(2024, 6, 14), 612, "New router, new cache, Node 20"],
    ["v3.0.1", date(2024, 9, 30), 140, ""],
    ["v3.0.2", date(2025, 2, 11), 188, ""],
    ["v3.0.3", date(2025, 8, 20), 201, ""],
    ["v3.0.4", date(2026, 1, 15), 164, "Fixes for streaming on slow networks"],
    ["v3.0.5", date(2026, 2, 17), 171, "Smaller client bundle"],
    ["v3.1.0", date(2026, 4, 7), 286, "Typed links"],
    ["v3.1.1", date(2026, 5, 18), 158, "Fixes for typed links"],
    ["v3.1.2", date(2026, 6, 25), 149, "Faster cold start"],
    ["v3.2.0", date(2026, 8, 13), 254, "Route level code splitting without config"],
    ["v3.2.1", date(2026, 9, 15), 133, "Fixes a redirect loop on trailing slashes"],
    ["v3.3.0", date(2026, 10, 29), 219, "Streaming works behind proxies that buffer"],
    ["v3.4.0", date(2026, 12, 9), 344, "Server actions with nested forms, faster manifests"],
  ];
  for (const [version, at, commits, note] of third)
    out.push({ version, at, major: 3, first: version === "v3.0.0", commits, note });
  return out;
})();

export const JOINED: Record<number, number> = {
  2019: 7,
  2020: 8,
  2021: 7,
  2022: 7,
  2023: 6,
  2024: 5,
  2025: 4,
  2026: 4,
};

export const LEFT: Record<number, number> = {
  2020: 1,
  2021: 2,
  2022: 4,
  2023: 5,
  2024: 5,
  2025: 7,
};

export const LINES_BY_DAY = (() => {
  const r = rnd(77);
  const n = 365;
  const w = times(n, (i) => {
    const day = new Date(END - (n - 1 - i) * DAY).getUTCDay();
    const g = TOTAL[WIN + Math.min(51, Math.floor(i / 7))];
    return (day === 0 || day === 6 ? 0.18 : 1) * g * Math.exp((r() - 0.5) * 1.7);
  });
  const added = alloc(w, 212000);
  const big = n - 1 - Math.floor((END - date(2026, 8, 18)) / DAY);
  const w2 = w.map((v, i) => (i === big ? 0 : v * Math.exp((r() - 0.5) * 1.5)));
  const removed = alloc(w2, 133000);
  removed[big] = 31000;
  return { added, removed, big };
})();

const shaped = (seed: number, total: number, bumps: Bump[] = []) =>
  alloc(
    shape(seed, 52, 0.6).map((v, i) => v * bumped(i, bumps)),
    total,
  );

export const MINE: [repository: string, commits: number, weeks: number[]][] = (() => {
  const atlas = WEEKS_BY_PERSON.maya.slice(WIN);
  const pulls = shaped(401, 352);
  return [
    ["northwind/atlas", 964, atlas.map((v, i) => v + pulls[i])],
    ["mayachen/mayachen.dev", 374, shaped(402, 374, [[22, 2.2, 7]])],
    ["northwind/atlas-cli", 104, shaped(403, 104)],
    ["quarry-labs/ledger", 73, shaped(404, 73)],
    ["lumen-ui/lumen", 43, shaped(405, 43)],
    ["fenwick/fenwick", 29, shaped(406, 29)],
  ];
})();

export const smooth = (a: readonly number[], k = 1) =>
  a.map((_, i) => {
    let s = 0;
    let n = 0;
    for (let j = -k; j <= k; j++)
      if (a[i + j] != null) {
        s += a[i + j];
        n++;
      }
    return s / n;
  });

export const roll = (weeks: readonly number[], seed: number) => {
  const r = rnd(seed);
  const d = weeks.flatMap((v) =>
    alloc(
      [1, 1.1, 1.1, 1, 0.8, 0.18, 0.15].map((x) => x * Math.exp((r() - 0.5) * 2.6)),
      v,
    ),
  );
  return d
    .map((_, i) => sum(d.slice(Math.max(0, i - 6), i + 1)))
    .map((v, i, a) => (v * 2 + (a[i - 1] ?? v) + (a[i + 1] ?? v)) / 4)
    .map((v, i) => (i < 6 ? ((v * 7) / (i + 1)) * 0.5 + v * 0.5 : v));
};

export const bumpy = (weeks: readonly number[], seed: number) => {
  const r = rnd(seed);
  const total = sum(weeks);
  let k = 1;
  return alloc(
    weeks.map((v, i) => {
      if (i % 2 === 0) k = Math.exp((r() - 0.5) * 1.5);
      return v * k * Math.exp((r() - 0.5) * 0.7);
    }),
    total,
  );
};

export const ROLLING: [repository: string, commits: number, days: number[]][] = MINE.map(
  (m, i) => [m[0], m[1], roll(bumpy(m[2], 70 + i), 90 + i)],
);

export const ROLLING_ALL_MINE = ROLLING[0][2].map((_, i) => sum(ROLLING.map((m) => m[2][i])) + 1);

export const ROLLING_JORDAN = roll(
  bumpy(
    alloc(
      WEEKS_BY_PERSON.jordan.slice(WIN).map((v) => v + 3),
      1430,
    ),
    55,
  ),
  56,
);

export const MY_WEEKS_BY_FOLDER = (() => {
  const weight: Record<FolderName, number> = {
    router: 0.5,
    render: 0.16,
    server: 0.09,
    adapters: 0.06,
    cli: 0.06,
    utils: 0.05,
    i18n: 0.04,
    build: 0.02,
    devtools: 0.01,
    scripts: 0.01,
  };
  const out = {} as Record<FolderName, number[]>;
  for (const f of FOLDERS) out[f.name] = zeros(52);
  for (let w = 0; w < 52; w++) {
    let left = WEEKS_BY_PERSON.maya[WIN + w];
    const cap = {} as Record<FolderName, number>;
    for (const f of FOLDERS) cap[f.name] = f.weeks[WIN + w];
    while (left > 0) {
      let best: FolderName | null = null;
      let value = -1;
      for (const f of FOLDERS) {
        if (out[f.name][w] >= cap[f.name]) continue;
        const v =
          (weight[f.name] / (out[f.name][w] + 1)) * (1 + 0.25 * Math.sin(w * 0.7 + f.seed));
        if (v > value) {
          value = v;
          best = f.name;
        }
      }
      if (!best) break;
      out[best][w]++;
      left--;
    }
  }
  return out;
})();

const flattened = (q: number[]) => {
  const m = sum(q) / 52;
  return q.map((v) => v * 0.32 + m * 0.68);
};

export const REPOSITORY_WEEKS: Record<string, number[]> = {
  atlas: TOTAL.slice(WIN),
  "atlas-cli": alloc(shape(501, 52, 0.7), 604),
  ledger: alloc(shape(512, 52, 0.7), 388),
  lumen: alloc(shape(523, 52, 0.5), 1912),
  "mayachen.dev": MINE[1][2],
  fenwick: alloc(shape(545, 52, 0.5), 5210),
  kestrel: alloc(flattened(shape(556, 52, 0.3)), 61240),
  tern: [...zeros(51), 3],
};

export const KILO_LINES_BY_YEAR: Record<FolderName, number[]> = {
  render: [18, 22, 24, 16, 14, 12, 18],
  router: [21, 20, 16, 13, 10, 11, 14],
  server: [12, 14, 18, 15, 13, 10, 14],
  i18n: [5, 8, 11, 13, 12, 9, 0],
  adapters: [6, 7, 9, 10, 11, 9, 0],
  cli: [5, 6, 8, 8, 6, 5, 6],
  devtools: [1, 2, 6, 16, 17, 0, 0],
  build: [3, 4, 6, 6, 6, 5, 8],
  utils: [2, 3, 4, 5, 5, 6, 9],
  scripts: [0, 1, 1, 2, 3, 4, 8],
};

export const DAYS_BY_FOLDER = {} as Record<FolderName, number[]>;
export const MY_DAYS_BY_FOLDER = {} as Record<FolderName, number[]>;

FOLDERS.forEach((f, i) => {
  const all = f.weeks.slice(WIN);
  const mine = MY_WEEKS_BY_FOLDER[f.name];
  const a = weekly(mine, 700 + i);
  const b = weekly(
    all.map((v, k) => v - mine[k]),
    720 + i,
  );
  MY_DAYS_BY_FOLDER[f.name] = a;
  DAYS_BY_FOLDER[f.name] = a.map((v, k) => v + b[k]);
});

export const DAYS_BY_PERSON = Object.fromEntries(
  Object.entries(WEEKS_BY_PERSON).map(([p, w], i) => [p, weekly(w.slice(WIN), 740 + i)]),
) as Record<keyof typeof WEEKS_BY_PERSON, number[]>;

export type YearRow = {
  owner: string;
  name: string;
  made: number[];
  reviewed: number[];
  commits: number;
  pulls: number;
  reviews: number;
  total: number;
};

export const MY_YEAR: YearRow[] = (() => {
  const mine = WEEKS_BY_PERSON.maya.slice(WIN);
  const rows: [string, string, number, number, number][] = [
    ["atlas", "northwind", 612, 147, 205],
    ["mayachen.dev", "mayachen", 374, 0, 0],
    ["atlas-cli", "northwind", 71, 22, 11],
    ["ledger", "quarry-labs", 52, 9, 12],
    ["lumen", "lumen-ui", 32, 6, 5],
    ["fenwick", "fenwick", 22, 4, 3],
    ["21 more", "", 68, 3, 0],
  ];
  const bumps: Record<string, Bump[]> = {
    "atlas-cli": [[7, 3, 4]],
    "mayachen.dev": [
      [22, 2.2, 7],
      [37, 3, 3],
    ],
    ledger: [[29, 6, 2]],
    lumen: [[43, 3, 5]],
    "21 more": [[14, 4, 2]],
  };
  return rows.map(([name, owner, commits, pulls, reviews], i) => {
    const w =
      name === "atlas"
        ? [...mine]
        : name === "mayachen.dev"
          ? MINE[1][2]
          : shaped(810 + i, commits, bumps[name]);
    const p = pulls ? shaped(830 + i, pulls) : zeros(52);
    const made = w.map((v, k) => v + p[k]);
    const reviewed = reviews
      ? alloc(
          mine.map(
            (v, k) =>
              (i ? 1 : 0.35) +
              (i ? 0 : v / 14) +
              Math.max(0, Math.sin(k * 0.35 + i)) * (i ? 1 : 2.2),
          ),
          reviews,
        )
      : zeros(52);
    return {
      owner,
      name,
      made: weekly(made, 850 + i),
      reviewed: weekly(reviewed, 870 + i),
      commits,
      pulls,
      reviews,
      total: commits + pulls + reviews,
    };
  });
})();

export const DAYS_ALL = weekly(TOTAL, 990);
export const DAYS_MINE = weekly(WEEKS_BY_PERSON.maya, 991);

{
  const dayIndex = (t: number) => DAYS_ALL.length - 1 - Math.round((END - t) / DAY);
  for (let i = 1; i < RELEASES.length; i++) {
    const release = RELEASES[i];
    const a = dayIndex(Math.max(...RELEASES.filter((q) => q.at < release.at).map((q) => q.at)));
    const b = dayIndex(release.at);
    release.commits = sum(DAYS_ALL.slice(a + 1, b + 1));
    release.mine = Math.min(release.commits, sum(DAYS_MINE.slice(a + 1, b + 1)));
  }
}

export const LAST_WEEK: Record<string, string> = (() => {
  const a = 363 - Math.round((END - date(2026, 11, 30)) / DAY);
  const b = a + 7;
  const mine = (q: YearRow) => sum(q.made.slice(a, b)) + sum(q.reviewed.slice(a, b));
  return {
    atlas: "60 commits by 8 people, 19 merged",
    "atlas-cli": "2 commits by 2 people, 1 merged",
    ledger: "8 commits by 4 people, 1 first-timer",
    lumen: `${REPOSITORY_WEEKS.lumen[50]} commits by 14 people, 12 merged`,
    fenwick: `${REPOSITORY_WEEKS.fenwick[50]} commits by 41 people, 38 merged`,
    "mayachen.dev": `${mine(MY_YEAR[1])} commits, all yours`,
  };
})();
