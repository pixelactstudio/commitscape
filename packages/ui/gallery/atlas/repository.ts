import { FILES, PARTS_OF, type AtlasFile, type Holder } from "./files";
import {
  DAYS_ALL,
  FOLDERS,
  RELEASES,
  REPOSITORY_WEEKS,
  TOTAL,
  type FolderName,
  type PersonId,
} from "./history";
import { alloc, date, DAY, END, N, rnd, shape, sum, times, zeros } from "./random";

export const DAYS_OF_YEAR = DAYS_ALL.slice(-364);

export const daysAgo = (y: number, m: number, d: number) => Math.round((END - date(y, m, d)) / DAY);

export type Presence = "Active" | "Quiet" | "Gone";

export const LIFE = {
  tomas: [date(2019, 3, 14), date(2025, 3, 14)],
  jordan: [date(2019, 9, 9), END],
  morgan: [date(2020, 1, 20), date(2026, 4, 20)],
  maya: [date(2020, 10, 5), END],
  ines: [date(2021, 4, 12), date(2026, 5, 18)],
  priya: [date(2022, 2, 14), END],
  leo: [date(2022, 6, 6), date(2023, 11, 20)],
  sam: [date(2023, 6, 12), date(2026, 12, 9)],
  riley: [date(2024, 2, 5), END],
  nadia: [date(2024, 8, 19), date(2025, 11, 24)],
  kenji: [date(2025, 7, 7), END],
  aiyana: [date(2026, 6, 8), date(2026, 12, 8)],
} satisfies Partial<Record<PersonId, [first: number, last: number]>>;

export type Member = keyof typeof LIFE;

export const presenceOf = (p: Member): Presence => {
  const ago = (END - LIFE[p][1]) / DAY;
  return ago <= 180 ? "Active" : ago <= 365 ? "Quiet" : "Gone";
};

export const REVIEWS: {
  by: string[];
  given: Record<string, Record<string, number>>;
} = {
  by: ["jordan", "priya", "maya", "kenji", "sam", "riley", "others"],
  given: {
    jordan: { maya: 64, priya: 97, sam: 31, riley: 22, kenji: 29, others: 69 },
    maya: { jordan: 71, priya: 63, sam: 22, riley: 19, kenji: 14, others: 16 },
    priya: { jordan: 118, maya: 58, sam: 24, riley: 17, kenji: 21, others: 48 },
    sam: { jordan: 21, maya: 8, priya: 17, riley: 11, kenji: 6, others: 21 },
    riley: { jordan: 12, maya: 6, priya: 9, sam: 8, kenji: 5, others: 31 },
    kenji: { jordan: 34, maya: 9, priya: 18, sam: 10, riley: 6, others: 19 },
    others: { jordan: 24, maya: 7, priya: 21, sam: 12, riley: 11, kenji: 8, others: 19 },
  },
};

export const MERGED = {
  jordan: 320,
  maya: 139,
  priya: 171,
  sam: 52,
  riley: 49,
  kenji: 38,
  others: 140,
};

export const HOURS = (() => {
  const r = rnd(6);
  const totals = zeros(7);
  DAYS_OF_YEAR.forEach((v, i) => {
    const weekday = (new Date(END - (DAYS_OF_YEAR.length - 1 - i) * DAY).getUTCDay() + 6) % 7;
    totals[weekday] += v;
  });
  const bell = (x: number, width: number) => Math.exp(-((x / width) ** 2));
  return totals.map((t, i) =>
    alloc(
      times(
        24,
        (h) =>
          (i < 5
            ? bell(h - 11, 2.4) +
              1.05 * bell(h - 15.6, 2.1) +
              (i === 3 ? 0.5 : 0.2) * bell(h - 21.3, 1.5)
            : bell(h - (i === 5 ? 11 : 17), 4)) *
          (0.8 + r() * 0.4),
      ),
      t,
    ),
  );
})();

export const KINDS = (() => {
  const months = times(12, (i) =>
    sum(
      DAYS_OF_YEAR.filter((_, k) => {
        const t = new Date(END - (DAYS_OF_YEAR.length - 1 - k) * DAY);
        const m = (t.getUTCFullYear() - 2026) * 12 + t.getUTCMonth();
        return i === 0 ? m <= 0 : m === i;
      }),
    ),
  );
  const rows: [string, number, number, number][] = [
    ["Fixes", 612, 3, 1],
    ["Features", 498, 8, 1.1],
    ["Refactors", 305, 5, 1],
    ["Docs", 214, 9, 1],
    ["Everything else", 555, 11, 1],
  ];
  const shapes = rows.map(([, n, s]) => shape(s * 7 + 1, 12, 0.7).map((v) => v * n));
  let m = shapes.map((row) => [...row]);
  for (let t = 0; t < 60; t++) {
    m = m.map((row, k) => {
      const q = sum(row);
      return row.map((v) => (v * rows[k][1]) / q);
    });
    for (let j = 0; j < 12; j++) {
      const q = sum(m.map((row) => row[j]));
      for (const row of m) row[j] *= months[j] / q;
    }
  }
  const out = m.map((row, k) => alloc(row, rows[k][1]));
  for (let g = 0; g < 400; g++) {
    const e = months.map((month, j) => sum(out.map((row) => row[j])) - month);
    const a = e.indexOf(Math.max(...e));
    const b = e.indexOf(Math.min(...e));
    if (!e[a]) break;
    const k = out.map((row, i) => [row[a], i]).sort((x, y) => y[0] - x[0])[0][1];
    out[k][a]--;
    out[k][b]++;
  }
  return {
    names: rows.map((q) => q[0]),
    totals: rows.map((q) => q[1]),
    byMonth: out,
    months,
  };
})();

export type CommitRow = {
  who: PersonId;
  subject: string;
  kind: string;
  folder: FolderName;
  id: string;
  added: number;
  removed: number;
  pull: number;
  time: string;
  with?: string;
};

const commit = (
  who: PersonId,
  subject: string,
  kind: string,
  folder: FolderName,
  id: string,
  added: number,
  removed: number,
  pull: number,
  time: string,
  withWhom?: string,
): CommitRow => ({ who, subject, kind, folder, id, added, removed, pull, time, with: withWhom });

export const COMMITS: { day: string; count: number; rows: CommitRow[]; hidden: number }[] = [
  {
    day: "Today",
    count: 12,
    rows: [
      commit(
        "jordan",
        "Cache the route manifest",
        "Performance",
        "router",
        "a91f3c2",
        214,
        61,
        2851,
        "11:28",
      ),
      commit(
        "maya",
        "Show the nearest boundary when a loader throws",
        "Fix",
        "render",
        "7c0de41",
        320,
        88,
        2843,
        "09:48",
        "Priya",
      ),
      commit(
        "priya",
        "Accept form data over two megabytes in actions",
        "Feature",
        "server",
        "e2b9917",
        188,
        40,
        2845,
        "09:12",
      ),
      commit(
        "kenji",
        "Remove the old polyfills",
        "Chore",
        "utils",
        "03fa6d8",
        12,
        1840,
        2844,
        "08:31",
      ),
    ],
    hidden: 8,
  },
  {
    day: "Yesterday",
    count: 7,
    rows: [
      commit("sam", "Release v3.4.0", "Build", "scripts", "b84c220", 6, 6, 2842, "14:18"),
      commit(
        "riley",
        "Say what a layout route may not do",
        "Docs",
        "router",
        "5d10e9a",
        74,
        12,
        2835,
        "13:40",
      ),
      commit(
        "maya",
        "Split loaders.ts into read and revalidate",
        "Refactor",
        "router",
        "19c7f35",
        640,
        602,
        2834,
        "11:22",
      ),
      commit(
        "jordan",
        "Keep asset names stable across builds",
        "Fix",
        "build",
        "c33b0a7",
        22,
        9,
        2839,
        "10:07",
      ),
    ],
    hidden: 3,
  },
  {
    day: "Tuesday 8 December",
    count: 20,
    rows: [
      commit(
        "priya",
        "Flush the head before the data",
        "Performance",
        "render",
        "8ab25d0",
        96,
        140,
        2830,
        "17:54",
      ),
      commit(
        "riley",
        "Czech and Finnish messages",
        "Feature",
        "i18n",
        "d7714ef",
        402,
        0,
        2819,
        "15:31",
      ),
      commit(
        "aiyana",
        "Do not ask twice for the port",
        "Fix",
        "cli",
        "f09e1bc",
        6,
        3,
        2837,
        "11:15",
      ),
    ],
    hidden: 17,
  },
  {
    day: "Monday 7 December",
    count: 10,
    rows: [
      commit(
        "jordan",
        "One session store",
        "Refactor",
        "server",
        "42e8cb1",
        251,
        388,
        2826,
        "16:20",
      ),
      commit(
        "kenji",
        "Read paths with spaces on Windows",
        "Fix",
        "utils",
        "9e1f70b",
        38,
        11,
        2832,
        "10:44",
      ),
    ],
    hidden: 8,
  },
];

type PullFile = [
  folder: string,
  file: string,
  added: number,
  removed: number,
  holder: PersonId,
  flag?: "Hotspot" | "New",
];

export const PULL_2852: PullFile[] = [
  ["server/actions", "actions.ts", 96, 12, "priya", "Hotspot"],
  ["server/actions", "nested-form.ts", 72, 0, "priya", "New"],
  ["server/actions", "parse-fields.ts", 31, 9, "priya"],
  ["server/actions", "actions.test.ts", 18, 2, "priya"],
  ["server/actions", "action-result.ts", 14, 4, "jordan"],
  ["server/actions", "field-path.ts", 5, 2, "priya"],
  ["server/actions", "action-id.ts", 3, 1, "priya"],
  ["server/actions", "index.ts", 1, 1, "priya"],
  ["server/http", "form-data.ts", 58, 11, "priya"],
  ["server/http", "body-limit.ts", 17, 4, "priya"],
  ["server/http", "read-body.ts", 12, 2, "jordan"],
  ["server/http", "form-data.test.ts", 5, 1, "priya"],
  ["router/loaders", "loaders.ts", 16, 5, "maya", "Hotspot"],
  ["router/loaders", "revalidate.ts", 8, 2, "maya"],
];

export type Step = {
  name: string;
  now: number;
  before: number;
  spread: number;
};

export const STEPS: Step[] = [
  { name: "First commit to opened", now: 26, before: 29, spread: 1.5 },
  { name: "Opened to first review", now: 3.67, before: 9, spread: 1.35 },
  { name: "First review to approved", now: 8.5, before: 11, spread: 1.45 },
  { name: "Approved to merged", now: 0.83, before: 1.17, spread: 1.3 },
];

export const SIZES: [size: string, meaning: string, pulls: number, hours: number][] = [
  ["XS", "under 10 lines", 142, 1.83],
  ["S", "under 50", 231, 5.33],
  ["M", "under 250", 318, 17],
  ["L", "under 1,000", 164, 42],
  ["XL", "1,000 or more", 54, 102],
];

export const FIRST_REVIEW_HOURS = [8.4, 7.6, 7.9, 6.1, 5.2, 4.8, 3.9, 4.1, 3.2, 2.9, 3.1, 2.8];

export const REVIEW_BY_FOLDER: [FolderName, number][] = [
  ["adapters", 26],
  ["devtools", 20],
  ["i18n", 14],
  ["build", 7],
  ["scripts", 5],
  ["server", 4],
  ["cli", 3.3],
  ["render", 3.2],
  ["router", 2.8],
  ["utils", 2.5],
];

export const hoursWords = (h: number) => {
  const m = Math.round(h * 60);
  if (m < 60) return `${m}m`;
  if (h < 24) {
    const q = Math.floor(m / 60);
    const z = Math.round((m % 60) / 10) * 10;
    return `${q}h${z ? ` ${z}m` : ""}`;
  }
  const d = Math.floor(h / 24);
  const q = Math.round(h % 24);
  return `${d}d${q ? ` ${q}h` : ""}`;
};

export const mainSince = (days: number) => sum(DAYS_ALL.slice(DAYS_ALL.length - days));

export type BranchState = "In flight" | "Waiting" | "Abandoned";

export type Branch = {
  name: string;
  who: PersonId;
  started: number;
  lastCommit: number;
  ahead: number;
  pull: number | null;
  behind: number;
  state: BranchState;
};

export const BRANCHES: Branch[] = (
  [
    ["nested-forms", "priya", 4, 1 / 24, 11, 2852],
    ["stream-errors", "maya", 9, 3 / 24, 7, 2847],
    ["node-18-shims", "maya", 12, 5 / 24, 4, 2838],
    ["i18n-dutch", "riley", 13, 1, 3, 2840],
    ["viewport-prefetch", "jordan", 21, 5 / 24, 6, 2849],
    ["cookie-sessions", "aiyana", 38, 6, 9, 2811],
    ["route-tree", "jordan", 47, 9, 14, 2796],
    ["manifest-reader", "sam", 64, 3, 22, 2829],
    ["docs-search", "riley", 58, 45, 5, null],
    ["plural-compiler", "ines", 231, 210, 26, null],
    ["deno-edge", "morgan", 262, 236, 44, null],
    ["devtools-v2", "tomas", 702, 640, 38, null],
  ] as [string, PersonId, number, number, number, number | null][]
).map(([name, who, started, lastCommit, ahead, pull]) => ({
  name,
  who,
  started,
  lastCommit,
  ahead,
  pull,
  behind: mainSince(started),
  state: pull || lastCommit < 30 ? "In flight" : lastCommit <= 90 ? "Waiting" : "Abandoned",
}));

export const DELETABLE: [name: string, who: PersonId, days: number, how: string, pull: number][] = [
  ["split-loaders", "maya", 1, "Squashed", 2834],
  ["search-types", "sam", 2, "Squashed", 2828],
  ["session-store", "jordan", 3, "Merged", 2826],
  ["fix/redirect-loop", "maya", 89, "Rebased", 2702],
];

export const RELEASE_NOTES: Record<string, string> = {
  "v3.4.0": "Smaller route manifests, actions that take files",
  "v3.3.0": "Streaming works behind proxies that buffer",
  "v3.2.1": "Fixes a redirect loop on trailing slashes",
  "v3.2.0": "Routes split without any configuration",
  "v3.1.2": "Faster cold start",
  "v3.1.1": "Fixes for typed links",
  "v3.1.0": "Typed links",
  "v3.0.5": "Smaller client bundle",
  "v3.0.4": "Fixes for streaming on slow networks",
};

export const releaseNamed = (version: string) => {
  const found = RELEASES.find((q) => q.version === version);
  if (!found) throw new Error(`no release ${version}`);
  return found;
};

export const SINCE_RELEASE = DAYS_ALL[DAYS_ALL.length - 1];

export const RELEASE_340 = (() => {
  const commits = releaseNamed("v3.4.0").commits ?? 0;
  const a = DAYS_ALL.length - 1 - daysAgo(2026, 10, 29) + 1;
  const b = DAYS_ALL.length - 1 - daysAgo(2026, 12, 9) + 1;
  const days = DAYS_ALL.slice(a, b);
  const kinds: [string, number][] = [
    ["Fixes", 94],
    ["Features", 52],
    ["Refactors", 41],
    ["Docs", 31],
    ["Performance", 9],
    ["Everything else", commits - 227],
  ];
  const r = rnd(341);
  const by = kinds.map(() => days.map(() => 0));
  const left = kinds.map((q) => q[1]);
  days.forEach((v, i) => {
    for (let j = 0; j < v; j++) {
      const w = left.map((q) => q * (0.6 + r()));
      let z = r() * sum(w);
      let k = 0;
      while (k < w.length - 1 && (z -= w[k]) > 0) k++;
      left[k]--;
      by[k][i]++;
    }
  });
  const mine = releaseNamed("v3.4.0").mine ?? 0;
  const o = alloc([148, 71, 24, 19, 17, 9], commits - mine - 11);
  const people: [PersonId, number][] = [
    ["jordan", o[0]],
    ["priya", o[1]],
    ["sam", o[2]],
    ["riley", o[3]],
    ["kenji", o[4]],
    ["maya", mine],
    ["aiyana", o[5]],
  ];
  return { commits, days, kinds, by, mine, people, others: 11, contributors: 17 };
})();

export const holderPresence = (p: Holder): Presence =>
  p === "x" || !(p in LIFE) ? "Active" : presenceOf(p as Member);

export type CodePart = {
  folder: FolderName;
  part: string;
  files: number;
  lines: number;
  by: Partial<Record<Holder, number>>;
  main: Holder;
  next?: Holder;
  state: Presence;
  members: AtlasFile[];
};

export const CODE_PARTS: CodePart[] = FOLDERS.flatMap((f) =>
  PARTS_OF[f.name].map(([part]) => {
    const members = FILES.filter((u) => u.folder === f.name && u.part === part);
    const by: Partial<Record<Holder, number>> = {};
    for (const u of members) by[u.owner] = (by[u.owner] ?? 0) + u.lines;
    const ranked = (Object.entries(by) as [Holder, number][]).sort((a, b) => b[1] - a[1]);
    return {
      folder: f.name,
      part,
      files: members.length,
      lines: sum(members.map((u) => u.lines)),
      by,
      main: ranked[0][0],
      next: ranked[1]?.[0],
      state: holderPresence(ranked[0][0]),
      members,
    };
  }),
);

const linesWhere = (test: (u: AtlasFile) => boolean) => sum(FILES.filter(test).map((u) => u.lines));

export const RISK = {
  gone: linesWhere((u) => holderPresence(u.owner) === "Gone"),
  quiet: linesWhere((u) => holderPresence(u.owner) === "Quiet"),
  jordan: linesWhere((u) => u.owner === "jordan"),
  all: linesWhere(() => true),
};

{
  const r = rnd(4242);
  const ranges = [
    [0, 0],
    [1, 7],
    [8, 14],
    [15, 40],
    [41, 60],
  ];
  for (const u of FILES) {
    if (u.commits != null) continue;
    const [a, b] = ranges[u.heat];
    u.commits = u.heat ? Math.min(b, a + Math.floor(Math.pow(r(), 1.5) * (b - a + 1))) : 0;
  }
}

const percentile = (a: number[], p: number) =>
  [...a].sort((x, y) => x - y)[Math.floor(a.length * p)];

const CHANGED = FILES.filter((u) => (u.commits ?? 0) > 0);

export const HOTSPOT_COMMITS = Math.max(
  3,
  percentile(
    CHANGED.map((u) => u.commits ?? 0),
    0.75,
  ),
);

export const HOTSPOT_LINES = percentile(
  CHANGED.map((u) => u.lines),
  0.75,
);

export const HOTSPOTS = CHANGED.filter(
  (u) => (u.commits ?? 0) >= HOTSPOT_COMMITS && u.lines >= HOTSPOT_LINES,
).sort((a, b) => (b.commits ?? 0) * b.lines - (a.commits ?? 0) * a.lines);

{
  const names: Record<string, string[]> = {
    "server/http": ["respond.ts", "form-data.ts", "read-body.ts"],
    "server/actions": ["parse-fields.ts", "action-result.ts"],
    "router/loaders": ["revalidate.ts", "defer.ts", "prefetch.ts"],
    "router/match": ["segments.ts", "rank.ts", "locale-prefix.ts"],
    "render/stream": ["flush.ts", "queue.ts", "suspend.ts"],
    "render/tree": ["reconcile.ts", "component.ts"],
    "render/hydrate": ["hydrate.ts", "islands.ts"],
    "render/errors": ["boundary.tsx"],
    "cli/commands": ["dev.ts", "build-command.ts"],
    "adapters/node": ["handler.ts"],
    "adapters/edge": ["edge-handler.ts"],
    "i18n/locale": ["locale.ts"],
    "i18n/messages": ["compile.ts"],
    "build/plugins": ["route-plugin.ts"],
    "utils/async": ["race.ts"],
    "server/workers": ["pool.ts"],
    "server/auth": ["csrf.ts", "headers.ts"],
    "router/manifest": ["read-manifest.ts"],
    "render/cache": ["cache.ts"],
    "scripts/release": ["publish.ts"],
    "router/history": ["scroll.ts"],
    "devtools/panel": ["panel.tsx"],
  };
  for (const u of HOTSPOTS) {
    if (u.name) continue;
    const list = names[`${u.folder}/${u.part}`];
    if (list?.length) u.name = list.shift();
  }
}

export const FIXES: Record<string, number> = {
  "loaders.ts": 19,
  "actions.ts": 19,
  "stream.ts": 16,
  "matcher.ts": 11,
  "manifest.ts": 6,
};

export const COUPLED: [
  folderA: string,
  fileA: string,
  folderB: string,
  fileB: string,
  share: number,
  commits: number,
][] = [
  ["server/actions/", "actions.ts", "render/stream/", "stream.ts", 46, 29],
  ["router/manifest/", "read-manifest.ts", "build/graph/", "manifest.ts", 40, 10],
  ["server/http/", "form-data.ts", "router/loaders/", "revalidate.ts", 38, 11],
  ["i18n/locale/", "locale.ts", "router/match/", "locale-prefix.ts", 35, 9],
  ["cli/commands/", "dev.ts", "devtools/panel/", "panel.tsx", 32, 8],
  ["adapters/node/", "handler.ts", "server/http/", "respond.ts", 31, 15],
];

export type Dependency = {
  name: string | null;
  ecosystem: "npm" | "cargo";
  version?: string;
  latest?: string;
  releases?: number;
  days: number;
  run: "Production" | "Development";
  files?: number;
  by?: PersonId;
  priority: "Act" | "Plan" | "Watch" | "Fine";
  level: "latest" | "patch" | "minor" | "major1" | "major2";
};

export const DEPENDENCIES: Dependency[] = (() => {
  const known: Dependency[] = (
    [
      ["certkit", "cargo", "0.10.55", "0.10.72", 17, 412, "Production", 3, "tomas", "Act", "patch"],
      ["mdx-press", "npm", "9.2.1", "9.2.1", 0, 0, "Production", 1, "maya", "Act", "latest"],
      ["fetchline", "npm", "5.28.2", "7.2.0", 38, 566, "Production", 12, "maya", "Plan", "major2"],
      ["domlite", "npm", "24.1.0", "24.1.0", 0, 0, "Production", 6, "kenji", "Watch", "latest"],
      [
        "tapestry",
        "npm",
        "3.4.18",
        "4.1.17",
        26,
        318,
        "Development",
        2,
        "riley",
        "Watch",
        "major1",
      ],
      ["schemata", "npm", "4.1.0", "4.1.12", 12, 121, "Production", 58, "priya", "Fine", "patch"],
      [
        "spindle",
        "cargo",
        "1.40.0",
        "1.48.0",
        14,
        203,
        "Production",
        31,
        "jordan",
        "Fine",
        "minor",
      ],
      ["viewkit", "npm", "19.0.1", "19.2.0", 7, 176, "Production", 412, "tomas", "Fine", "minor"],
      ["quickpack", "npm", "7.1.4", "7.3.0", 9, 92, "Development", 4, "sam", "Fine", "minor"],
    ] as const
  ).map(([name, ecosystem, version, latest, releases, days, run, files, by, priority, level]) => ({
    name,
    ecosystem,
    version,
    latest,
    releases,
    days,
    run,
    files,
    by,
    priority,
    level,
  }));
  const count = { latest: 71, patch: 22, minor: 19, major1: 9, major2: 5 };
  const r = rnd(18);
  for (const q of known) count[q.level]--;
  const range = {
    latest: [0, 0],
    patch: [4, 150],
    minor: [20, 300],
    major1: [90, 520],
    major2: [260, 900],
  };
  const ecosystems = times(126 - known.length, (i) => (i % 9 === 4 ? "cargo" : "npm"));
  let i = 0;
  const out = [...known];
  for (const level of Object.keys(count) as Dependency["level"][])
    for (let j = 0; j < count[level]; j++) {
      const [a, b] = range[level];
      const run = r() < 0.7 ? "Production" : "Development";
      out.push({
        name: null,
        ecosystem: ecosystems[i++],
        level,
        days: level === "latest" ? 0 : Math.round(a * Math.pow(b / a, r())),
        run,
        priority: level === "major2" || level === "major1" ? "Watch" : "Fine",
      });
    }
  for (const q of out) if (q.level === "major2" && q.name !== "fetchline") q.run = "Development";
  let production = out.filter((q) => q.run === "Production").length;
  for (const q of out) {
    if (production === 91) break;
    if (q.name || q.level === "major2") continue;
    if (production < 91 && q.run === "Development") {
      q.run = "Production";
      production++;
    } else if (production > 91 && q.run === "Production") {
      q.run = "Development";
      production--;
    }
  }
  return out;
})();

export const SIGNS = (() => {
  const months = 49;
  const at = (m: number) => N - 1 - Math.round((months - 1 - m) * (52 / 12));
  const yearly = (a: number[]) =>
    times(months, (m) => sum(a.slice(Math.max(0, at(m) - 51), at(m) + 1)));
  const ease = (a: number, b: number, k: number, seed: number, jitter: number, places = 0) => {
    const w = shape(seed, months, 0.3).map((v) => Math.log(v));
    return times(months, (i) => {
      const t = i / (months - 1);
      const v = a + (b - a) * Math.pow(t, k);
      const edge = Math.min(1, (months - 1 - i) / 6);
      return +(v * (1 + w[i] * jitter * edge)).toFixed(places);
    });
  };
  const commits = yearly(TOTAL);
  const people = ease(13, 24, 1.2, 8, 0.07);
  people[months - 13] = 21;
  people[months - 1] = 24;
  const gap = ease(58, 41, 0.8, 12, 0.08);
  gap[months - 13] = 47;
  gap[months - 1] = 41;
  const firstReview = times(months, (i) =>
    i <= months - 13
      ? +(
          15 -
          6 * Math.pow(i / (months - 13), 1.25) +
          0.5 * Math.sin(i * 0.55) * (1 - i / (months - 13))
        ).toFixed(2)
      : +(9 - (9 - 3.67) * Math.pow((i - (months - 13)) / 12, 0.8)).toFixed(2),
  );
  const busFactor = times(months, (i) => (i < 15 ? 5 : i < 41 ? 4 : 3));
  const unowned = ease(6, 24, 1.4, 22, 0.05);
  unowned[months - 13] = 17;
  unowned[months - 1] = 24;
  return { commits, people, gap, firstReview, busFactor, unowned };
})();

export const SCORECARD: [check: string, score: number][] = [
  ["Maintained", 10],
  ["CI tests", 10],
  ["Code review", 9],
  ["Dependency updates", 9],
  ["Licence", 10],
  ["Security policy", 10],
  ["Pinned dependencies", 6],
  ["Branch protection", 5],
  ["Signed releases", 2],
  ["Fuzzing", 0],
];

export const SIDE_BY_SIDE = (() => {
  const threeYears = (seed: number, a: number, b: number, w: number[], z = 0.4) => {
    const flat = (s: number) => {
      const q = shape(s, 52, 0.4);
      const m = sum(q) / 52;
      return q.map((v) => v * (1 - z) + m * z);
    };
    return [...alloc(flat(seed), a), ...alloc(flat(seed + 1), b), ...w];
  };
  return [
    { owner: "northwind", name: "atlas", weeks: TOTAL.slice(N - 156) },
    {
      owner: "fenwick",
      name: "fenwick",
      weeks: threeYears(601, 3980, 4720, REPOSITORY_WEEKS.fenwick),
    },
    {
      owner: "kestrel",
      name: "kestrel",
      weeks: threeYears(611, 66400, 64120, REPOSITORY_WEEKS.kestrel, 0.68),
    },
  ];
})();

export const SHARED_COMMITS = { match: 204, loaders: 236, history: 71, manifest: 118, links: 52 };

export const TOP_COMMITTER: Record<string, [PersonId, number]> = {
  render: ["jordan", 221],
  router: ["maya", 331],
  server: ["priya", 198],
  i18n: ["riley", 46],
  adapters: ["jordan", 88],
  cli: ["riley", 52],
  devtools: ["jordan", 52],
  build: ["sam", 78],
  utils: ["kenji", 49],
  scripts: ["sam", 14],
  "router/loaders": ["maya", 165],
  "router/match": ["maya", 135],
  "router/manifest": ["jordan", 68],
  "router/history": ["jordan", 44],
  "router/links": ["jordan", 35],
  "loaders.ts": ["maya", 35],
  "defer.ts": ["maya", 17],
  "revalidate.ts": ["maya", 18],
  "loaders.test.ts": ["maya", 21],
};
