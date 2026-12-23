import { DAYS_BY_PERSON, MY_YEAR, REPOSITORY_WEEKS, type YearRow } from "./history";
import { HOURS, STEPS } from "./repository";
import { alloc, DAY, END, rnd, shape, sum, times, weekly, zeros } from "./random";

export const WAITS: { now: number[]; before: number[] }[] = (() => {
  const step = 5;
  const n = (7 * 24 * 60) / step;
  const rate = (i: number) => {
    const h = (i * step) / 60;
    const day = Math.floor(h / 24);
    const q = h % 24;
    if (day > 4) return q > 9 && q < 21 ? 0.07 : 0.01;
    return q >= 9 && q < 18 ? 1 : q >= 18 && q < 23 ? 0.16 : q >= 7 && q < 9 ? 0.3 : 0.012;
  };
  const passed = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) passed[i + 1] = passed[i] + (rate(i) * step) / 60;
  const inWeek = passed[n];
  const flat = HOURS.flat();
  const total = sum(flat);
  const run = (count: number, median: number, spread: number, seed: number) => {
    const r = rnd(seed);
    const out: number[] = [];
    for (let j = 0; j < count; j++) {
      let z = r() * total;
      let k = 0;
      while (k < 167 && (z -= flat[k]) > 0) k++;
      const i0 = Math.floor(((k + r()) * 60) / step);
      const g = Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(6.2832 * r());
      const w = median * Math.exp(g * spread);
      const goal = passed[i0] + w;
      const weeks = Math.floor(goal / inWeek);
      const rest = goal - weeks * inWeek;
      let a = 0;
      let b = n;
      while (b - a > 1) {
        const c = (a + b) >> 1;
        if (passed[c] <= rest) a = c;
        else b = c;
      }
      out.push(Math.max(1 / 12, ((weeks * n + a - i0) * step) / 60 + (r() * step) / 60));
    }
    return out.sort((x, y) => x - y);
  };
  const fit = (count: number, goal: number, spread: number, seed: number) => {
    let a = 0.02;
    let b = 80;
    let v: number[] = [];
    for (let i = 0; i < 34; i++) {
      const m = Math.sqrt(a * b);
      v = run(count, m, spread, seed);
      if (v[count >> 1] < goal) a = m;
      else b = m;
    }
    return v;
  };
  return STEPS.map((q, i) => {
    const spread = [1.5, 1.35, 1.4, 1.5][i];
    return { now: fit(909, q.now, spread, 91 + i), before: fit(699, q.before, spread, 191 + i) };
  });
})();

export type ComparedMeasure = {
  name: string;
  counts: string;
  values: number[];
  words?: string[];
};

export const COMPARED: ComparedMeasure[] = (
  [
    ["Maintainers", "3 commits in 90 days", [8, 41, 1106, 2]],
    ["Bus Factor", "behind 80% of commits", [3, 11, 214, 1]],
    ["People", "in 12 months", [24, 188, 4302, 9]],
    ["Lines", "in the code now", [612e3, 1.4e6, 28.1e6, 88e3], ["612k", "1.4M", "28.1M", "88k"]],
    ["Stars", "on GitHub", [4212, 21500, 138e3, 1870], ["4,212", "21.5k", "138k", "1,870"]],
    ["Commits", "in 12 months", [2184, 5210, 61240, 410]],
    ["Pull requests merged", "in 12 months", [909, 1974, 19880, 122]],
    ["First review", "median wait", [3.67, 6.17, 19, 26], ["3h 40m", "6h 10m", "19h", "26h"]],
    ["Releases", "in 12 months", [9, 26, 11, 4]],
    ["Without an Active owner", "share of the lines", [24, 9, 31, 12], ["24%", "9%", "31%", "12%"]],
    ["Written before 2023", "share of the lines", [40, 52, 68, 31], ["40%", "52%", "68%", "31%"]],
    ["OpenSSF Scorecard", "of 10", [7.4, 8.6, 6.9, 5.1], ["7.4", "8.6", "6.9", "5.1"]],
  ] as [string, string, number[], string[]?][]
).map(([name, counts, values, words]) => ({ name, counts, values, words }));

export const SALTMARSH = {
  owner: "saltmarsh",
  name: "saltmarsh",
  weeks: alloc(
    shape(733, 156, 0.7).map((v, i) => v * (0.3 + i / 110)),
    1010,
  ),
};

type YearInput = [
  owner: string,
  name: string,
  commits: number,
  pulls: number,
  reviews: number,
  days?: number[],
];

export const yearOf = (rows: YearInput[], seed: number): YearRow[] =>
  rows.map(([owner, name, commits, pulls, reviews, days], i) => {
    const made = (
      days ? [...days] : weekly(alloc(shape(seed + i * 7, 52, 0.7), commits), seed + i)
    ).slice(-364);
    if (days) {
      const w = made.map((v, j) => v * (1 + (j % 5) * 0.2));
      alloc(w, pulls).forEach((v, j) => {
        made[j] += v;
      });
    } else
      alloc(
        made.map((v, j) => (v ? v * (1 + (j % 3)) : 0)),
        pulls,
      ).forEach((v, j) => {
        made[j] += v;
      });
    const reviewed = reviews
      ? weekly(alloc(shape(seed + 90 + i * 5, 52, 0.8), reviews), seed + 50 + i)
      : zeros(364);
    return {
      owner,
      name,
      commits,
      pulls,
      reviews,
      total: commits + pulls + reviews,
      made,
      reviewed,
    };
  });

export const JORDAN_YEAR = yearOf(
  [
    ["northwind", "atlas", 771, 334, 312, DAYS_BY_PERSON.jordan],
    ["northwind", "atlas-cli", 88, 26, 31],
    ["jordanellis", "patchwork", 119, 0, 0],
    ["northwind", "cloud", 41, 12, 18],
    ["lumen-ui", "lumen", 14, 4, 2],
    ["", "11 more", 47, 9, 5],
  ],
  820,
);

export const daysTotal = (y: YearRow[]) =>
  y[0].made.map((_, i) => sum(y.map((q) => q.made[i] + q.reviewed[i])));

export const streak = (days: number[]) => {
  let best = 0;
  let run = 0;
  let end = 0;
  days.forEach((v, i) => {
    run = v ? run + 1 : 0;
    if (run > best) {
      best = run;
      end = i;
    }
  });
  return { days: best, end, now: run };
};

export const dayDate = (i: number) => new Date(END - (363 - i) * DAY);

export type Year = { year: number; total: number; days: number[] };

const years = (
  first: number,
  totals: number[],
  seed: number,
  last: YearRow[],
  o: { from?: number; run?: [year: number, at: number, length: number] } = {},
): Year[] =>
  totals.map((total, i) => {
    const year = first + i;
    if (i === totals.length - 1) return { year, total, days: daysTotal(last) };
    let w = shape(seed + i * 11, 52, 0.55);
    if (!i && o.from) w = w.map((v, j) => (j < (o.from ?? 0) ? 0 : v));
    const d = weekly(alloc(w, total), seed + i * 3);
    if (o.run && o.run[0] === year) {
      const [, a, n] = o.run;
      for (let j = a; j < a + n; j++)
        if (!d[j]) {
          const k = d.findIndex((v, q) => v > 2 && (q < a || q >= a + n));
          d[k]--;
          d[j]++;
        }
      for (const j of [a - 1, a + n])
        if (d[j]) {
          const k = (j + 40) % 364;
          d[k] += d[j];
          d[j] = 0;
        }
    }
    return { year, total, days: d };
  });

export const MY_YEARS = years(
  2014,
  [38, 164, 307, 522, 486, 640, 812, 1108, 1021, 1297, 1236, 1405, 1658],
  1500,
  MY_YEAR,
  { from: 13, run: [2023, 35, 46] },
);

export const JORDAN_YEARS = years(
  2016,
  [61, 240, 388, 706, 1190, 1402, 1655, 1720, 1988, 2140, 1833],
  1700,
  JORDAN_YEAR,
  { from: 20 },
);

export const LANGUAGES = (() => {
  const totals = [36, 158, 290, 486, 440, 566, 690, 880, 790, 980, 930, 1040, 1231];
  const share: Record<string, number[]> = {
    JavaScript: [0.8, 0.55, 0.36, 0.3, 0.3, 0.25, 0.13, 0.07, 0.05, 0.03, 0.02, 0.01, 0],
    Elm: [0, 0.3, 0.52, 0.55, 0.48, 0.33, 0.1, 0.02, 0, 0, 0, 0, 0],
    TypeScript: [0, 0, 0.05, 0.1, 0.18, 0.38, 0.72, 0.84, 0.8, 0.73, 0.69, 0.65, 0],
    Go: [0, 0, 0, 0, 0, 0, 0.02, 0.04, 0.07, 0.09, 0.09, 0.08, 0],
    Rust: [0, 0, 0, 0, 0, 0, 0, 0, 0.06, 0.08, 0.08, 0.08, 0],
    Astro: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.05, 0.1, 0.17, 0],
  };
  const names = [...Object.keys(share), "Others"];
  const last = [0, 0, 684, 74, 71, 374, 28];
  return {
    names,
    years: totals.map((_, i) => 2014 + i),
    totals,
    values: names.map((n, k) =>
      totals.map((t, i) =>
        i === 12
          ? last[k]
          : n === "Others"
            ? t - sum(Object.values(share).map((q) => Math.round(q[i] * t)))
            : Math.round(share[n][i] * t),
      ),
    ),
  };
})();

export const LINES_WRITTEN: [year: number, addedKilo: number, leftKilo: number][] = [
  [2020, 14.2, 3.1],
  [2021, 22.8, 8.9],
  [2022, 18.4, 9.2],
  [2023, 24.1, 14.6],
  [2024, 20.9, 14.8],
  [2025, 24.6, 19.9],
  [2026, 27.3, 24],
];

export const MILESTONES: [what: string, day: string, where: string, year: number, month: number][] =
  [
    ["Merged into a repository with 10,000 stars", "11 March 2021", "lumen-ui/lumen", 2021, 2],
    ["100 pull requests merged", "14 May 2021", "", 2021, 4],
    ["100 reviews", "3 September 2021", "", 2021, 8],
    ["10,000 lines still running", "8 June 2022", "", 2022, 5],
    ["30 days in a row", "14 February 2023", "46 in the end, until 2 March", 2023, 1],
    ["A line that lasted five years", "5 October 2025", "northwind/atlas", 2025, 9],
    ["1,000 reviews", "8 December 2026", "", 2026, 11],
  ];

export const STANDING: [repository: string, standing: string][] = [
  ["atlas", "2nd of 24 by commits"],
  ["mayachen.dev", "Only you"],
  ["atlas-cli", "3rd of 9 by commits"],
  ["ledger", "4th of 14 by commits"],
  ["lumen", "21st of 104 by commits"],
  ["fenwick", "48th of 188 by commits"],
];

export const ALL_TIME = {
  maya: {
    merged: 712,
    reviews:
      1000 +
      sum(MY_YEAR.filter((q) => q.name !== "ledger").map((q) => q.reviewed[362] + q.reviewed[363])),
  },
  jordan: { merged: 1604, reviews: 1871 },
};

export const MERGED_THIS_YEAR = { maya: 180, jordan: 361 };

const activeDays = (days: number[]) => days.filter((v) => v).length;

export const PUBLIC = (() => {
  const rows = MY_YEAR.filter((q) => q.name !== "ledger");
  const days = daysTotal(rows);
  const total = sum(days);
  const ledger = MY_YEAR.find((q) => q.name === "ledger");
  const hidden = {
    commits: ledger?.commits ?? 0,
    pulls: ledger?.pulls ?? 0,
    reviews: ledger?.reviews ?? 0,
  };
  const all = MY_YEARS.map((q, i) =>
    i === MY_YEARS.length - 1 ? { year: q.year, total, days } : q,
  );
  const values = LANGUAGES.values.map((q, k) =>
    q.map((x, i) => (i === 12 && LANGUAGES.names[k] === "Go" ? x - hidden.commits : x)),
  );
  const languages = {
    names: LANGUAGES.names,
    years: LANGUAGES.years,
    values,
    totals: LANGUAGES.years.map((_, i) => sum(values.map((q) => q[i]))),
  };
  return {
    rows,
    days,
    total,
    years: all,
    allTime: sum(all.map((q) => q.total)),
    repositories: 26,
    commits: 1231 - hidden.commits,
    opened: 191 - hidden.pulls,
    merged: 172,
    reviews: 236 - hidden.reviews,
    languages,
    typescriptShare: Math.round(
      (values[LANGUAGES.names.indexOf("TypeScript")][12] / languages.totals[12]) * 100,
    ),
  };
})();

export type MyRepository = {
  name: string;
  left: number;
  added: number;
  merged: number;
  private: boolean;
};

export const MY_REPOSITORIES: MyRepository[] = (
  [
    ["atlas", 61.2, 17.1, 139],
    ["mayachen.dev", 14.6, 0, 0],
    ["atlas-cli", 8.1, 3.9, 21],
    ["lumen", 4.2, 1.6, 6],
    ["fenwick", 1.3, 0.5, 3],
    ["create-atlas", 1.9, 0.4, 2],
    ["csv-peek", 1.7, 0, 0],
    ["dotfiles", 0.9, 0, 0],
    ["examples", 0.6, 0.2, 1],
    ["ledger", 5.3, 2.2, 8, 1],
  ] as [string, number, number, number, number?][]
).map(([name, left, added, merged, hidden]) => ({
  name,
  left,
  added,
  merged,
  private: !!hidden,
}));

export const publicSum = (k: "left" | "added" | "merged") =>
  Math.round(sum(MY_REPOSITORIES.filter((q) => !q.private).map((q) => q[k])) * 10) / 10;

const waits = (n: number, median: number, seed: number) => {
  const r = rnd(seed);
  const v = times(n, () => Math.exp((r() + r() + r() - 1.5) * 2.2)).sort((a, b) => a - b);
  const h = n >> 1;
  const mid = n % 2 ? v[h] : (v[h - 1] + v[h]) / 2;
  return v.map((x) => (x * median) / mid);
};

export const MY_WAITS = { public: waits(172, 9.33, 611), private: waits(8, 31, 612) };

export const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

export type VersusView = {
  name: string;
  what: string;
  mine: number;
  theirs: number;
  words?: [string, string];
  fewerIsBetter?: boolean;
};

export const VERSUS_VIEWS: VersusView[] = [
  { name: "Commits", what: "in 12 months", mine: PUBLIC.commits, theirs: 1080 },
  {
    name: "Active days",
    what: "of 364",
    mine: activeDays(PUBLIC.days),
    theirs: activeDays(daysTotal(JORDAN_YEAR)),
  },
  {
    name: "Longest streak",
    what: "days in a row",
    mine: streak(PUBLIC.days).days,
    theirs: streak(daysTotal(JORDAN_YEAR)).days,
  },
  {
    name: "Time to merge",
    what: "median, shorter leads",
    mine: Math.round(median(MY_WAITS.public) * 100) / 100,
    theirs: 14,
    words: ["9h 20m", "14h"],
    fewerIsBetter: true,
  },
  {
    name: "Pull requests merged",
    what: "in 12 months",
    mine: publicSum("merged"),
    theirs: MERGED_THIS_YEAR.jordan,
  },
  {
    name: "Reviews given",
    what: "in 12 months",
    mine: PUBLIC.reviews,
    theirs: sum(JORDAN_YEAR.map((q) => q.reviews)),
  },
  {
    name: "Lines added",
    what: "in merged pull requests",
    mine: publicSum("added") * 1000,
    theirs: 62400,
  },
  {
    name: "Lines that still run",
    what: "of all they wrote",
    mine: publicSum("left") * 1000,
    theirs: 168200,
  },
];

export const monthsOf = (y: Year) => {
  const m = zeros(12);
  y.days.forEach((v, i) => {
    m[dayDate(i).getUTCMonth()] += v;
  });
  return m;
};

export const LAST_WEEK_MINE = {
  atlas: sum(DAYS_BY_PERSON.maya.slice(353, 360)),
  ledger: 0,
  "atlas-cli": 1,
  lumen: 1,
};

export const ELEVEN = (
  [
    ["2026-12-05", "fenwick/fenwick", "Say which Go version is needed", "#8131", 4],
    ["2026-12-02", "fenwick/fenwick", "Correct the install steps for Windows", "#8120", 18],
    ["2026-11-19", "northwind/atlas", "Translate the router errors into Japanese", "#2788", 96],
    ["2026-10-28", "northwind/atlas", "Fix a typo in the Japanese messages", "#2761", 2],
    ["2026-10-04", "hirokod/notes-cli", "Keep the last ten notes", "", 61],
    ["2026-09-06", "hirokod/notes-cli", "Search in titles", "", 38],
    ["2026-08-23", "hirokod/notes-cli", "Add tags", "", 112],
    ["2026-08-16", "hirokod/notes-cli", "Write the README", "", 44],
    ["2026-08-14", "hirokod/notes-cli", "Save notes as files", "", 86],
    ["2026-08-14", "hirokod/notes-cli", "Print a list", "", 29],
    ["2026-08-14", "hirokod/notes-cli", "First commit", "", 12],
  ] as [string, string, string, string, number][]
).map(([day, repository, title, number, lines]) => ({
  at: Date.parse(day),
  index: 363 - Math.round((END - Date.parse(day)) / DAY),
  repository,
  title,
  number,
  lines,
}));

type ProofPiece = {
  index: number;
  repository: string;
  title: string;
  number: number | "";
  kind: number;
  added: number;
  removed: number;
};

export const PROOF = (() => {
  const from = 363 - Math.round((END - Date.UTC(2026, 8, 1)) / DAY);
  const r = rnd(4242);
  const n = 364 - from;
  const kindNames = ["Features", "Fixes", "Performance", "Refactors", "Docs"];
  const kinds = [21, 17, 6, 8, 6].flatMap((c, k) => Array<number>(c).fill(k));
  const named: ProofPiece[] = (
    [
      ["2026-12-10", "atlas", "Show the nearest boundary when a loader throws", 2843, 1, 320, 88],
      ["2026-12-07", "ledger", "Close the month without locking the table", 418, 0, 164, 40],
      ["2026-12-09", "atlas", "Split loaders.ts into read and revalidate", 2834, 3, 640, 602],
      ["2026-11-24", "atlas-cli", "Coloured diffs in the upgrade guide", 311, 0, 204, 12],
      ["2026-11-16", "atlas", "Drop two copies of the route table", 2779, 2, 48, 310],
      [
        "2026-11-11",
        "atlas",
        "Keep prefetched routes when the window loses focus",
        2768,
        1,
        96,
        31,
      ],
      ["2026-10-22", "atlas", "Stream works behind proxies that buffer", 2749, 0, 412, 96],
      ["2026-10-15", "ledger", "Round amounts the same way everywhere", 402, 1, 58, 44],
      ["2026-10-06", "atlas", "How loaders are cached", 2727, 4, 188, 20],
      ["2026-09-22", "atlas-cli", "Pick the next free port instead of failing", 296, 1, 118, 24],
      ["2026-09-14", "atlas", "Redirect loop on trailing slashes", 2702, 1, 42, 18],
      ["2026-09-03", "atlas", "Typed params for nested routes", 2689, 0, 530, 120],
    ] as [string, string, string, number, number, number, number][]
  ).map(([day, repository, title, number, kind, added, removed]) => ({
    index: 363 - Math.round((END - Date.parse(day)) / DAY) - from,
    repository,
    title,
    number,
    kind,
    added,
    removed,
  }));
  for (const q of named) kinds.splice(kinds.indexOf(q.kind), 1);
  const cap: Record<string, number> = { atlas: 44, "atlas-cli": 8, ledger: 6 };
  for (const q of named) cap[q.repository]--;
  const list: ProofPiece[] = [...named];
  const pool = Object.entries(cap)
    .flatMap(([k, v]) => Array<string>(v).fill(k))
    .sort(() => r() - 0.5);
  kinds.sort(() => r() - 0.5);
  const busy = daysTotal(MY_YEAR).slice(from);
  pool.forEach((repository, j) => {
    let i: number;
    do i = Math.floor(r() * n);
    while (!busy[i] || new Date(Date.UTC(2026, 8, 1) + i * DAY).getUTCDay() % 6 === 0);
    const added = Math.round(12 + Math.exp(r() * r() * 6.2));
    list.push({
      index: i,
      repository,
      title: "",
      number: "",
      kind: kinds[j],
      added,
      removed: Math.round(added * (0.1 + r() * 0.9)),
    });
  });
  list.sort((x, y) => y.index - x.index);
  const picked = (k: "made" | "reviewed") =>
    sum(
      MY_YEAR.filter((q) => ["atlas", "atlas-cli", "ledger"].includes(q.name)).map((q) =>
        sum(q[k].slice(from)),
      ),
    );
  const at = (day: string) => 363 - Math.round((END - Date.parse(day)) / DAY) - from;
  const lastRelease: Record<string, string> = {
    atlas: "2026-12-09",
    "atlas-cli": "2026-11-30",
    ledger: "2026-12-04",
  };
  return {
    from,
    days: n,
    list,
    kindNames,
    reviews: picked("reviewed"),
    added: sum(list.map((q) => q.added)),
    removed: sum(list.map((q) => q.removed)),
    activeDays: new Set(list.map((q) => q.index)).size,
    releases: (
      [
        ["v3.2.1", "2026-09-15"],
        ["v3.3.0", "2026-10-29"],
        ["v3.4.0", "2026-12-09"],
      ] as [string, string][]
    ).map(([version, day]) => [version, at(day)] as const),
    released: list.filter((q) => q.index <= at(lastRelease[q.repository])).length,
    reviewed: 57,
  };
})();

export const ORGANISATION = (
  [
    [
      "atlas",
      "The framework our products are built with",
      612,
      2184,
      24,
      ["jordan", "maya", "priya", "sam", "riley", "kenji", "aiyana", "rosa"],
      "Today",
      47,
    ],
    [
      "cloud",
      "The hosting service customers pay for",
      402,
      1122,
      14,
      ["sam", "priya", "oda", "jordan"],
      "Today",
      21,
    ],
    ["billing", "Invoices and payments", 83, 412, 5, ["oda", "femi"], "Yesterday", 7],
    ["atlas-cli", "The command line tool", 74, 604, 9, ["jordan", "maya", "aiyana"], "Today", 6],
    ["vscode-atlas", "The plug-in for the editor", 61, 301, 4, ["kenji"], "Yesterday", 3],
    ["examples", "Sample projects people copy", 46, 198, 11, ["riley", "maya"], "2 days ago", 3],
    ["atlas-docs", "The manual", 39, 38, 3, ["riley"], "9 days ago", 0],
    ["infra", "Our servers, written down", 31, 221, 4, ["sam", "oda"], "Today", 4],
    ["design-kit", "Buttons, colours and icons", 28, 164, 4, ["ama", "nik"], "3 days ago", 2],
    ["crash-reports", "Collects errors from customers", 26, 57, 2, ["sam"], "12 days ago", 0],
    ["playground", "Try atlas in the browser", 22, 88, 3, ["priya"], "6 days ago", 0],
    ["create-atlas", "Starts a new project", 18, 246, 5, ["aiyana", "sam"], "Yesterday", 2],
    ["status-page", "Tells customers when something is down", 9, 36, 2, ["femi"], "3 weeks ago", 1],
    ["brand", "Logos and pictures", 4, 22, 2, ["ama"], "2 weeks ago", 0],
    ["eslint-config", "Rules that keep code tidy", 3, 12, 2, ["riley"], "5 weeks ago", 0],
    ["atlas-legacy", "The first version of atlas", 118, 0, 0, [], "November 2024", 0],
    ["starter-shop", "A shop to start from", 19, 0, 0, [], "October 2025", 0],
    ["forms", "The contact forms on our website", 14, 3, 1, [], "April", 0],
  ] as [string, string, number, number, number, string[], string, number][]
).map(([name, says, kiloLines, commits, people, by, last, pulls]) => ({
  name,
  says,
  kiloLines,
  commits,
  people,
  by,
  last,
  pulls,
}));

{
  const extra: [string, number[]][] = [
    ["saltmarsh", SALTMARSH.weeks.slice(-52)],
    ...ORGANISATION.filter((q) => !REPOSITORY_WEEKS[q.name]).map((q, i): [string, number[]] => [
      q.name,
      q.commits ? alloc(shape(900 + i * 13, 52, 0.6), q.commits) : zeros(52),
    ]),
    ["patchwork", alloc(shape(771, 52, 0.6), 131)],
    ["sundial", zeros(52).map((_, i) => (i === 10 ? 1 : 0))],
    [
      "notes-cli",
      (() => {
        const w = zeros(52);
        for (const q of ELEVEN.filter((e) => /notes/.test(e.repository)))
          w[Math.min(51, Math.floor(q.index / 7))]++;
        return w;
      })(),
    ],
  ];
  for (const [n, w] of extra) if (!REPOSITORY_WEEKS[n]) REPOSITORY_WEEKS[n] = w;
  REPOSITORY_WEEKS.forms = zeros(52).map((_, i) => (i === 17 ? 2 : i === 18 ? 1 : 0));
  for (const [n, seed, spread, total] of [
    ["csv-peek", 781, 0.8, 19],
    ["dotfiles", 787, 0.9, 11],
    ["harbour", 793, 0.5, 420],
    ["paperboat", 797, 0.5, 1310],
    ["quay", 811, 0.7, 88],
  ] as [string, number, number, number][])
    REPOSITORY_WEEKS[n] = alloc(shape(seed, 52, spread), total);
}

export const MY_27 = (
  [
    ["northwind", "atlas", 612, "12 minutes ago"],
    ["quarry-labs", "ledger", 52, "2 hours ago"],
    ["northwind", "atlas-cli", 71, "Today"],
    ["lumen-ui", "lumen", 32, "Today"],
    ["mayachen", "mayachen.dev", 374, "Yesterday"],
    ["mayachen", "tern", 3, "This morning"],
    ["fenwick", "fenwick", 22, "Today"],
    ["northwind", "cloud", 9, "Today"],
    ["quarry-labs", "harbour", 4, "Yesterday"],
    ["quarry-labs", "paperboat", 1, ""],
    ["northwind", "create-atlas", 6, "Yesterday"],
    ["mayachen", "csv-peek", 19, "11 October"],
    ["mayachen", "dotfiles", 11, "2 November"],
    ["northwind", "examples", 3, "2 days ago"],
    ["northwind", "crash-reports", 1, "12 days ago"],
    ["northwind", "atlas-docs", 2, "9 days ago"],
    ["kestrel", "kestrel", 2, "Today"],
    ["northwind", "vscode-atlas", 1, "Yesterday"],
    ["northwind", "infra", 1, "Today"],
    ["northwind", "design-kit", 0, "3 days ago"],
    ["northwind", "playground", 1, "6 days ago"],
    ["northwind", "status-page", 0, "3 weeks ago"],
    ["northwind", "brand", 0, "2 weeks ago"],
    ["northwind", "eslint-config", 1, "5 weeks ago"],
    ["quarry-labs", "quay", 1, "Last week"],
    ["saltmarsh", "saltmarsh", 1, "2 days ago"],
    ["mayachen", "sundial", 1, "February"],
  ] as [string, string, number, string][]
).map(([owner, name, mine, last]) => ({ owner, name, mine, last }));

export const dayRow = (repository: string, mine: number, seed: number) => {
  const all = weekly(REPOSITORY_WEEKS[repository], seed);
  const y = MY_YEAR.find((q) => q.name === repository);
  if (!mine) return { all, mine: null };
  if (mine === sum(all)) return { all, mine: all };
  const w = all.map((v, i) => (v ? (y && y.made[i] ? v : v * 0.12) : 0));
  const m = alloc(w, mine).map((v, i) => Math.min(v, all[i]));
  let left = mine - sum(m);
  for (let i = 0; i < 364 && left > 0; i++)
    if (m[i] < all[i] && m[i]) {
      const t = Math.min(left, all[i] - m[i]);
      m[i] += t;
      left -= t;
    }
  return { all, mine: m };
};
