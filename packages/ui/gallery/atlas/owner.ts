import {
  DAYS_ALL,
  JOINED,
  KILO_LINES_BY_YEAR,
  LEFT,
  RELEASES,
  REPOSITORY_WEEKS,
  WEEKS_BY_PERSON,
} from "./history";
import { LIFE, presenceOf, type Member, type Presence } from "./repository";
import { alloc, DAY, END, N, rnd, sum, times, WIN, zeros } from "./random";

const NAMES: [name: string, face: string | null][] = [
  ["Theo Lindgren", "Julius Vaughan"],
  ["Amara Diallo", "Aliah Lane"],
  ["Felix Novak", "Eduard Franz"],
  ["Yuki Tanabe", "Elisa Nishikawa"],
  ["Clara Weiss", "Florence Shaw"],
  ["Mateo Fuentes", "Nicolas Trevino"],
  ["Keiko Mori", null],
  ["Sofia Petrov", "Zuzanna Burke"],
  ["Omar Haddad", "Ali Mahdi"],
  ["Elin Berg", "Freya Browning"],
  ["Lucas Moreau", "Ethan Campbell"],
  ["Anika Desai", "Priya Shepard"],
  ["Bruno Costa", null],
  ["Noah Fischer", "Noah Pierre"],
  ["Zoe Papadakis", "Katherine Moss"],
  ["Ravi Menon", "Ashwin Santiago"],
  ["Hana Kovac", "Sienna Hewitt"],
  ["Daniel Osei", "Marvin Robbins"],
  ["Marta Kowalska", "Alisa Hester"],
  ["Eli Navarro", "Cohen Lozano"],
  ["Astrid Holm", null],
  ["Chloe Tremblay", "Amélie Laurent"],
  ["Viktor Sandor", "Stefan Sears"],
  ["Leila Farouk", "Zaynab Donnelly"],
  ["Oscar Nilsen", "Olly Schroeder"],
  ["Grace Mbeki", "Brianna Ware"],
  ["Ivan Horvat", "Nikolas Gibbons"],
  ["Meilin Zhou", "Candice Wu"],
  ["Paolo Ricci", "Marco Kelly"],
  ["Dana Whitlock", null],
  ["Freya Dahl", "Mathilde Lewis"],
  ["Samir Aziz", "Hasan Johns"],
  ["Nora Quinn", "Molly Vaughan"],
  ["Tariq Malik", "Zahir Mays"],
  ["Julia Santos", "Sophia Perez"],
  ["Emil Vesely", "Leyton Fields"],
];

const WORKS_IN = [
  "router",
  "render",
  "server",
  "cli",
  "i18n",
  "adapters",
  "build",
  "utils",
  "devtools",
  "scripts",
];

type Life = {
  a: number;
  b: number | null;
  y: number;
  state?: Presence;
  weeks: number[];
  n: number;
};

export type OtherPerson = {
  name: string;
  first: number;
  last: number;
  state: Presence;
  weeks: number[];
  commits: number;
  year: number;
  reviews: number;
  worksIn: string;
};

export const OTHER_PEOPLE: OtherPerson[] = (() => {
  const pool = [...WEEKS_BY_PERSON.others];
  const dayOf = (w: number) => END - (N - 1 - w) * 7 * DAY;
  const yearOfWeek = (w: number) => new Date(dayOf(w)).getUTCFullYear();
  const all = pool.map((_, w) => w);
  const r = rnd(4801);
  const namedJoined: Record<number, number> = {};
  const namedLeft: Record<number, number> = {};
  for (const p of Object.keys(LIFE) as Member[]) {
    const y = new Date(LIFE[p][0]).getUTCFullYear();
    namedJoined[y] = (namedJoined[y] ?? 0) + 1;
    if (presenceOf(p) === "Gone") {
      const z = new Date(LIFE[p][1]).getUTCFullYear();
      namedLeft[z] = (namedLeft[z] ?? 0) + 1;
    }
  }
  const joins: number[] = [];
  const leaves: number[] = [];
  for (const [y, c] of Object.entries(JOINED))
    for (let i = 0; i < c - (namedJoined[+y] ?? 0); i++) joins.push(+y);
  for (const [y, c] of Object.entries(LEFT))
    for (let i = 0; i < c - (namedLeft[+y] ?? 0); i++) leaves.push(+y);
  const take = (ok: (w: number) => boolean, near: number) => {
    const c = all.filter((w) => pool[w] && ok(w));
    if (!c.length) throw new Error("no commit left to give");
    const w = c.reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a));
    pool[w]--;
    return w;
  };
  const lives: Life[] = joins.map((y) => ({ a: 0, b: null, y, weeks: [], n: 0 }));
  const span = (y: number) => {
    const c = all.filter((w) => yearOfWeek(w) === y);
    return [c[0], c[c.length - 1]];
  };
  for (const q of [...lives].sort((x, y) => y.y - x.y)) {
    const [s, e] = span(q.y);
    q.a = take((w) => w >= s && w <= e, s + (e - s) * r());
  }
  for (const y of leaves) {
    const [s, e] = span(y);
    const near = lives.filter(
      (q) => q.b == null && q.a < s + (e - s) * 0.8 && q.y <= y && q.y >= y - 5,
    );
    const t = take((w) => w >= s && w <= e && w < N - 53, s + (e - s) * (0.15 + r() * 0.8));
    const options = (near.length ? near : lives.filter((q) => q.b == null))
      .filter((q) => q.a < t)
      .sort((x, z) => x.a - z.a);
    if (!options.length) throw new Error(`nobody to leave in ${y}`);
    const q = options[Math.floor(r() * Math.min(4, options.length))];
    q.b = t;
    q.state = "Gone";
  }
  const left = lives.filter((q) => q.b == null).sort((x, y) => x.a - y.a);
  left.slice(0, 3).forEach((q, i) => {
    q.b = take((w) => w >= N - 51 && w < N - 27, N - 48 + i * 8);
    q.state = "Quiet";
  });
  for (const q of left.slice(3)) {
    q.b = take(
      (w) => w >= N - 24 && w > q.a,
      Math.min(N - 1, Math.max(q.a + 1, N - 22 + r() * 22)),
    );
    q.state = "Active";
  }
  for (const q of lives) {
    q.weeks = zeros(N);
    q.weeks[q.a]++;
    q.weeks[q.b ?? q.a]++;
    q.n = 2;
  }
  const last = (q: Life) => q.b ?? q.a;
  for (const w of all)
    while (pool[w]) {
      const there = lives.filter((q) => q.a <= w && last(q) >= w && q.n < 11);
      const options = there.length
        ? there
        : lives
            .filter(
              (q) =>
                q.n < 11 &&
                (w < q.a || w > last(q)) &&
                yearOfWeek(w) === yearOfWeek(w < q.a ? q.a : last(q)) &&
                (q.state === "Gone" ? w < N - 53 : true),
            )
            .sort(
              (x, y) =>
                Math.min(Math.abs(w - x.a), Math.abs(w - last(x))) -
                Math.min(Math.abs(w - y.a), Math.abs(w - last(y))),
            )
            .slice(0, 1);
      if (!options.length) throw new Error(`nobody was there in week ${w}`);
      const q = options[Math.floor(r() * options.length)];
      q.weeks[w]++;
      q.n++;
      pool[w]--;
      q.a = Math.min(q.a, w);
      q.b = Math.max(last(q), w);
    }
  lives.sort((x, y) => x.a - y.a);
  const inYear = lives.map((q) => sum(q.weeks.slice(WIN)));
  const reviews = alloc(
    lives.map((_, i) => (inYear[i] ? inYear[i] * (0.4 + r() * 1.8) : 0)),
    102,
  );
  return lives.map((q, i) => {
    const first = WORKS_IN[Math.floor(r() * 10)];
    const second = q.n > 6 ? WORKS_IN[(i * 3 + 4) % 10] : null;
    return {
      name: NAMES[i][0],
      first: dayOf(q.a),
      last: q.state === "Active" ? Math.min(END, dayOf(last(q))) : dayOf(last(q)),
      state: q.state ?? "Active",
      weeks: q.weeks,
      commits: q.n,
      year: inYear[i],
      reviews: reviews[i],
      worksIn: second && second !== first ? `${first}, ${second}` : first,
    };
  });
})();

export type StaleBranch = {
  name?: string;
  state: "In flight" | "Waiting" | "Abandoned";
  lastCommit: number;
  ahead: number;
};

export const KESTREL_BRANCHES: StaleBranch[] = (() => {
  const r = rnd(12);
  const big: StaleBranch[] = (
    [
      ["tiered-storage", "In flight", 2.2, 412],
      ["new-planner", "In flight", 9.4, 286],
      ["wasm-host", "In flight", 0.3, 174],
      ["arm64-simd", "Waiting", 41, 238],
      ["lease-rework", "Waiting", 66, 131],
      ["columnar-cache", "Abandoned", 420, 690],
      ["edge-scheduler", "Abandoned", 1610, 544],
      ["query-hints", "Abandoned", 2890, 371],
      ["rust-bindings", "Abandoned", 205, 318],
    ] as const
  ).map(([name, state, lastCommit, ahead]) => ({ name, state, lastCommit, ahead }));
  const rest = (
    [
      ["In flight", 691, 7],
      ["Waiting", 369, 8],
      ["Abandoned", 2837, 8],
    ] as const
  ).flatMap(([state, count, typical]) =>
    times(count, (): StaleBranch => {
      const ahead = Math.min(
        124,
        Math.max(1, Math.round(typical * Math.pow(-Math.log(r() + 1e-6), 1.7))),
      );
      const lastCommit =
        state === "In flight"
          ? Math.pow(r(), 1.6) * 30
          : state === "Waiting"
            ? 30 + r() * 60
            : 90 * Math.exp(Math.pow(r(), 0.85) * Math.log(4380 / 90));
      return { state, ahead, lastCommit };
    }),
  );
  return [...big, ...rest];
})();

type Level = "latest" | "patch" | "minor" | "major1" | "major2";

export type StalePackage = {
  name: string | null;
  level: Level;
  priority: "Act" | "Plan" | "Fine";
  run: "Production" | "Development";
  days: number;
};

export const KESTREL_PACKAGES: StalePackage[] = (() => {
  const r = rnd(77);
  const make = (level: Level, count: number, lo: number, hi: number) =>
    times(count, (): StalePackage => {
      const run = r() < 0.58 ? "Production" : "Development";
      const days = level === "latest" ? 0 : Math.round(lo + (hi - lo) * Math.pow(r(), 2.2));
      return { name: null, level, priority: "Fine", run, days };
    });
  const all = [
    ...make("latest", 1204, 0, 0),
    ...make("patch", 466, 3, 540),
    ...make("minor", 402, 9, 890),
    ...make("major1", 221, 60, 1460),
    ...make("major2", 125, 240, 3120),
  ];
  const at = (level: Level) => all.filter((p) => p.level === level);
  const name = (level: Level, n: string) =>
    Object.assign(at(level)[0], { name: n, priority: "Act", run: "Production" });
  name("latest", "tokenring");
  name("patch", "hexfile");
  name("minor", "zipline-core");
  name("major1", "protoquill");
  name("major2", "gridfont");
  const give = (level: Level, count: number, priority: "Act" | "Plan") => {
    for (const p of at(level)
      .filter((q) => q.priority === "Fine")
      .slice(0, count))
      p.priority = priority;
  };
  give("patch", 9, "Act");
  give("minor", 12, "Act");
  give("major1", 12, "Act");
  give("major1", 64, "Plan");
  give("major2", 112, "Plan");
  return all;
})();

export const FENWICK = (() => {
  const r = rnd(311);
  const head = [760, 640, 560, 480, 420, 360, 290, 240, 190, 150, 80];
  const mid = times(36, (i) => 26 - Math.floor(i / 7.2));
  const left = 5210 - sum(head) - sum(mid) - 22;
  const tail = Array<number>(140).fill(1);
  for (let i = 0; i < left - 140; i++) tail[Math.floor(Math.pow(r(), 2.6) * 60)]++;
  tail.sort((a, b) => b - a);
  const who = [...head, ...mid, 22, ...tail];
  const day = REPOSITORY_WEEKS.fenwick.flatMap((v) =>
    alloc([1.1, 1.2, 1.25, 1.15, 1, 0.35, 0.3], v),
  );
  const releases: number[] = [];
  let d = 6;
  for (let i = 0; i < 26; i++) {
    releases.push(d);
    d += i % 5 === 3 ? 13 : 14;
  }
  return { who, linesByYear: [210e3, 182e3, 154e3, 126e3, 168e3, 190e3, 370e3], day, releases };
})();

export const ATLAS_SHAPE = (() => {
  const who: [string, number][] = [];
  for (const p of Object.keys(LIFE) as Member[]) {
    const n = sum(WEEKS_BY_PERSON[p].slice(WIN));
    if (n) who.push([p, n]);
  }
  for (const q of OTHER_PEOPLE) if (q.year) who.push([q.name, q.year]);
  who.sort((a, b) => b[1] - a[1]);
  const n = 364;
  const dayIndex = (t: number) => Math.round(n - 1 - (END - t) / DAY);
  const byYear = Object.values(KILO_LINES_BY_YEAR);
  return {
    who: who.map((q) => q[1]),
    me: who.findIndex((q) => q[0] === "maya"),
    linesByYear: [0, 1, 2, 3, 4, 5, 6].map((i) => sum(byYear.map((v) => v[i])) * 1e3),
    day: DAYS_ALL.slice(-n),
    releases: RELEASES.filter((q) => q.at > END - n * DAY)
      .map((q) => dayIndex(q.at))
      .sort((a, b) => a - b),
    before: (() => {
      const last = RELEASES.filter((q) => q.at <= END - n * DAY)
        .sort((a, b) => a.at - b.at)
        .at(-1);
      return last
        ? sum(DAYS_ALL.slice(dayIndex(last.at) + DAYS_ALL.length - n + 1, DAYS_ALL.length - n))
        : 0;
    })(),
  };
})();
