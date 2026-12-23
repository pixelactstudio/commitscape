import { REPOSITORY_WEEKS } from "./history";
import { SIDE_BY_SIDE } from "./repository";
import { alloc, rnd, shape, sum, times, weekly } from "./random";

const fit = (m: number[][], rows: number[], columns: number[]) => {
  let q = m.map((v) => v.map((x) => x + 1e-4));
  for (let t = 0; t < 80; t++) {
    q = q.map((v, i) => {
      const s = sum(v);
      return v.map((x) => (x * rows[i]) / s);
    });
    const cs = columns.map((_, k) => sum(q.map((v) => v[k])));
    q = q.map((v) => v.map((x, k) => (x * columns[k]) / cs[k]));
  }
  const o = q.map((v) => v.map((x) => Math.floor(x)));
  const dr = rows.map((x, i) => x - sum(o[i]));
  const dc = columns.map((x, k) => x - sum(o.map((v) => v[k])));
  const cells: [number, number, number][] = [];
  q.forEach((v, i) => v.forEach((x, k) => cells.push([x - Math.floor(x), i, k])));
  cells.sort((x, y) => y[0] - x[0]);
  for (let p = 0; p < 9; p++)
    for (const [, i, k] of cells)
      if (dr[i] > 0 && dc[k] > 0) {
        o[i][k]++;
        dr[i]--;
        dc[k]--;
      }
  return o;
};

type FolderInput = [name: string, files: number, kiloLines: number, window: number];

const made = (
  seed: number,
  inputs: FolderInput[],
  total: number,
  window: number,
  length: number,
  people: [string, number][],
  byWeek: number[] | null,
  bump: (folder: number, week: number) => number,
) => {
  const start = length - 52;
  const shapes = inputs.map((_, i) =>
    shape(seed + 100 + i * 13, length, 0.45).map((v, k) => (k < i * 7 ? 0 : v)),
  );
  const old = alloc(
    inputs.map((f) => f[3]),
    total - window,
  );
  let weeks = inputs.map((f, i) => {
    const a = alloc(
      shapes[i].map((v, k) => (k < start ? v : 0)),
      old[i],
    );
    const b = alloc(
      shapes[i].map((v, k) => (k >= start ? v * bump(i, k - start) : 0)),
      f[3],
    );
    return a.map((v, k) => v + b[k]);
  });
  if (byWeek) {
    const g = fit(
      weeks.map((_, i) => shapes[i].slice(start).map((v, k) => v * bump(i, k))),
      inputs.map((f) => f[3]),
      byWeek,
    );
    weeks = weeks.map((q, i) => [...q.slice(0, start), ...g[i]]);
  }
  const all = shapes[0].map((_, k) => sum(weeks.map((q) => q[k])));
  const folders = inputs.map(([name, files, kiloLines, inWindow], i) => ({
    name,
    files,
    kiloLines,
    window: inWindow,
    weeks: weeks[i],
    days: weekly(weeks[i].slice(-52), seed + 300 + i),
  }));
  const files = (() => {
    const r = rnd(seed + 400);
    const out: { folder: string; lines: number; weight: number; heat: number }[] = [];
    for (const f of folders) {
      const raw = times(f.files, () => Math.exp((r() + r() + r() - 1.5) * 2.1));
      const s = sum(raw);
      for (const v of raw)
        out.push({
          folder: f.name,
          lines: Math.max(4, Math.min(1600, Math.round((v / s) * f.kiloLines * 1000))),
          weight: Math.pow(r(), 2.4) * (f.window / f.files) * (0.5 + (v / s) * f.files * 0.5),
          heat: 0,
        });
    }
    const by = [...out].sort((a, b) => b.weight - a.weight);
    const n = out.length;
    by.forEach((q, i) => {
      q.heat = i < 2 ? 4 : i < n * 0.04 ? 3 : i < n * 0.19 ? 2 : i < n * 0.62 ? 1 : 0;
    });
    return out;
  })();
  const rest = window - sum(people.map((q) => q[1]));
  const lastYear = all.slice(-52);
  const who: [string, number][] = [...people, ["x", rest]];
  const weights = who.map((_, i) => {
    const s = shape(seed + 500 + i * 7, 52, 0.5);
    return lastYear.map((v, k) => v * s[k]);
  });
  const grid = byWeek
    ? fit(
        weights,
        who.map((q) => q[1]),
        lastYear,
      )
    : who.map(([, c], i) => alloc(weights[i], c));
  return {
    folders,
    files,
    weeks: all,
    who: who.map(([person, commits], i) => ({
      person,
      commits,
      days: weekly(grid[i], seed + 600 + i),
    })),
    rest,
    kiloLines: sum(inputs.map((f) => f[2])),
    fileCount: sum(inputs.map((f) => f[1])),
    window,
    commits: total,
  };
};

const bell = (x: number, width: number) => Math.exp(-((x / width) ** 2));

export const LOOM = {
  ...made(
    9000,
    [
      ["components", 412, 61, 612],
      ["icons", 240, 18, 96],
      ["docs", 188, 24, 318],
      ["tests", 130, 17, 214],
      ["hooks", 96, 11, 196],
      ["theme", 74, 9, 128],
      ["demos", 61, 6, 49],
      ["scripts", 22, 2, 27],
    ],
    8900,
    1640,
    290,
    [
      ["ama", 502],
      ["nik", 388],
      ["rosa", 231],
      ["femi", 118],
      ["oda", 74],
    ],
    null,
    (i, k) => 1 + (i === 0 ? 1.4 * bell(k - 36, 6) : 0) + (i === 2 ? 1.8 * bell(k - 14, 4) : 0),
  ),
  people: 31,
  everPeople: 214,
};

export const LEDGER = {
  ...made(
    7100,
    [
      ["accounts", 84, 14, 128],
      ["postings", 66, 12, 96],
      ["reports", 58, 9, 61],
      ["api", 41, 7, 48],
      ["jobs", 32, 5, 31],
      ["web", 74, 8, 24],
    ],
    2310,
    388,
    212,
    [
      ["oda", 118],
      ["femi", 97],
      ["nik", 64],
      ["maya", 52],
    ],
    REPOSITORY_WEEKS.ledger,
    (i, k) => 1 + (i === 1 ? 1.6 * bell(k - 22, 6) : 0) + (i === 0 ? 1.5 * bell(k - 46, 5) : 0),
  ),
  people: 14,
  everPeople: 22,
};

REPOSITORY_WEEKS.loom = LOOM.weeks.slice(-52);

export const HUGE = (() => {
  const inputs: FolderInput[] = [
    ["runtime", 21400, 4810, 13820],
    ["compiler", 18200, 3960, 9740],
    ["server", 12600, 2210, 7310],
    ["bindings", 9800, 3120, 5280],
    ["renderer", 8700, 1890, 4960],
    ["tests", 64200, 5340, 4610],
    ["docs", 7300, 610, 3240],
    ["tools", 5100, 480, 2190],
    ["examples", 11200, 390, 1120],
    ["55 more", 53900, 5290, 8970],
  ];
  const lastThree = SIDE_BY_SIDE[2].weeks;
  const recent = sum(lastThree);
  const old = alloc(
    shape(6200, 653, 0.12).map((q, i) => Math.pow(q, 0.28) * (0.25 + 1.1 * bell(i - 440, 190))),
    1284300 - recent,
  );
  const weeks = [...old, ...lastThree];
  const year = weeks.slice(-52);
  const folders = inputs.map(([name, files, kiloLines, inWindow], i) => {
    const w = alloc(
      shape(6300 + i * 7, 52, 0.35).map((q, k) => Math.pow(q, 0.55) * year[k]),
      inWindow,
    );
    return { name, files, kiloLines, window: inWindow, days: weekly(w, 6400 + i) };
  });
  const groups = (
    [
      ["186 with over 100", 186, 47000],
      ["410 with 11 to 100", 410, 7284],
      ["1,800 with 2 to 10", 1800, 5050],
      ["1,906 with one", 1906, 1906],
    ] as [string, number, number][]
  ).map(([name, people, commits], i) => ({
    name,
    people,
    commits,
    days: weekly(
      alloc(
        shape(6500 + i * 9, 52, 0.25).map((q, k) => Math.pow(q, 0.4) * year[k]),
        commits,
      ),
      6600 + i,
    ),
  }));
  const months = 187;
  const peopleByMonth = shape(6700, months, 0.07)
    .map((q, i) =>
      Math.round(
        Math.pow(q, 0.22) *
          (14 + 1290 / (1 + Math.exp(-(i - 78) / 17))) *
          (i > 140 ? 1 - (i - 140) * 0.0042 : 1),
      ),
    )
    .slice(0, months - 1);
  const top = (
    [
      ["bart", 812, 0.62],
      ["oda", 704, 0.45],
      ["ama", 611, 0.3],
      ["nik", 588, 0.7],
      ["rosa", 402, 0.22],
      ["femi", 377, 0.12],
    ] as [string, number, number][]
  ).map(([person, commits, joined], i) => {
    const n = weeks.length;
    const s = Math.round(n * joined);
    const w = shape(6800 + i * 5, n, 0.6).map((q, k) =>
      k < s ? 0 : q * (1 + 0.8 * Math.sin((k - s) / 60 + i)),
    );
    return {
      person,
      commits,
      weeks: [
        ...alloc(w.slice(0, n - 52), Math.round(((commits * (n - 52 - s)) / 52) * 0.8)),
        ...alloc(w.slice(n - 52), commits),
      ],
    };
  });
  const byYear: [number, number, number][] = [
    [2011, 96, 1],
    [2012, 240, 2],
    [2013, 420, 3],
    [2014, 690, 6],
    [2015, 1010, 10],
    [2016, 1520, 17],
    [2017, 2180, 29],
    [2018, 2940, 45],
    [2019, 3560, 66],
    [2020, 4010, 98],
    [2021, 4520, 148],
    [2022, 4294, 187],
    [2023, 3760, 236],
    [2024, 3420, 346],
    [2025, 3150, 704],
    [2026, 2404, 2404],
  ];
  const n = peopleByMonth.length;
  const from = (y: number) => (y === 2011 ? 0 : 7 + (y - 2012) * 12);
  const span = (y: number) => (y === 2011 ? 7 : y === 2026 ? 11 : 12);
  const weights = byYear.map(([y, came, here], i) => {
    const a = from(y);
    const l = span(y);
    const z = n - 1 - a - l;
    const end = (0.5 * here) / came;
    const p = z > 0 ? Math.log(0.17 / end) / Math.log(1 + z / 4) : 0;
    const r = shape(8800 + i * 3, n, 0.05);
    return times(n, (t) =>
      t < a
        ? 0
        : (t < a + l
            ? (came / l) * (1 + (t - a) * 0.17)
            : came * 0.17 * Math.pow(1 + (t - a - l) / 4, -p)) * Math.pow(r[t], 0.12),
    );
  });
  const byMonth = times(n, (t) =>
    alloc(
      weights.map((q) => q[t]),
      peopleByMonth[t],
    ),
  );
  const years = byYear.map(([year, came, here], i) => ({
    year,
    came,
    here,
    months: byMonth.map((q) => q[i]),
  }));
  return {
    folders,
    weeks,
    groups,
    peopleByMonth,
    top,
    years,
    kiloLines: 28100,
    files: 212400,
  };
})();

export const LONG_NAMES = (() => {
  const inputs: FolderInput[] = [
    ["vertical-datum-transformations", 96, 31, 168],
    ["bathymetric-survey-normalisation", 58, 17, 97],
    ["geoid-undulation-grids", 44, 12, 71],
    ["continental-tile-specifications", 31, 9, 48],
    ["documentation", 27, 5, 28],
  ];
  const length = 260;
  const folders = inputs.map(([name, files, kiloLines, inWindow], i) => {
    const w = alloc(shape(7700 + i * 7, 52, 0.8), inWindow);
    return { name, files, kiloLines, window: inWindow, weeks: w, days: weekly(w, 7800 + i) };
  });
  const weeks = [
    ...alloc(shape(7600, length - 52, 0.6), 1930 - 412),
    ...folders[0].weeks.map((_, k) => sum(folders.map((q) => q.weeks[k]))),
  ];
  return { folders, weeks };
})();

REPOSITORY_WEEKS["terrain-elevation-reference-models"] = LONG_NAMES.weeks.slice(-52);
