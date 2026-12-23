import type { BlameRange, FolderFacts, Folders, Presence, RowMain, Yours } from "@commitscape/data";
import {
  END,
  FOLDERS,
  PARTS_OF,
  PEOPLE,
  alloc,
  shape,
  sum,
  times,
  type FolderName,
  type PersonId,
} from "../../gallery/atlas";

export const NOW = END / 1000;

const WEEK = 7 * 86_400;

export const PERIODS = { step: "week", starts: times(52, (i) => NOW - (51 - i) * WEEK) };

const ID = Object.fromEntries(Object.keys(PEOPLE).map((p, i) => [p, i + 1])) as Record<
  PersonId,
  number
>;

export const YOU = ID.maya;

export const personOf = (p: PersonId) => ({
  id: ID[p],
  name: PEOPLE[p],
  colour: null,
  login: null,
});

const main = (p: PersonId, share: number, state: Presence = "active"): RowMain => ({
  person: personOf(p),
  commits: 0,
  share,
  state,
});

const MAINS: Record<FolderName, [PersonId, number]> = {
  render: ["jordan", 0.41],
  router: ["maya", 0.54],
  server: ["priya", 0.47],
  i18n: ["riley", 0.26],
  adapters: ["jordan", 0.41],
  cli: ["riley", 0.28],
  devtools: ["jordan", 0.62],
  build: ["sam", 0.55],
  utils: ["kenji", 0.42],
  scripts: ["sam", 0.45],
};

const lastOf = (days: number) => NOW - days * 86_400;

const counts = (seed: number, total: number) => alloc(shape(seed, 52, 0.8), total);

const inside = (folder: (typeof FOLDERS)[number]) => {
  const parts = PARTS_OF[folder.name];
  const busy = sum(parts.map(([, share, weight]) => share * weight));
  return parts.map(([name, share, weight, holder], i) => {
    const commits = Math.round((folder.window * share * weight) / busy);
    return {
      path: `${folder.name}/${name}/`,
      lines: Math.round(folder.kiloLines * 1000 * share),
      files: Math.max(2, Math.round(folder.files * share)),
      commits,
      counts: counts(folder.seed * 31 + i, commits),
      last: lastOf(i * 3),
      hotspots: i < 2 ? 4 : 0,
      main: main(holder, 0.4 + ((i * 7) % 30) / 100),
      yours:
        holder === "maya"
          ? {
              commits: Math.round(commits * 0.6),
              counts: counts(folder.seed * 31 + i, Math.round(commits * 0.6)),
            }
          : null,
    };
  });
};

export const FOLDERS_ANSWER: Folders = {
  window: "1y",
  place: "",
  periods: PERIODS,
  lines: sum(FOLDERS.map((f) => f.kiloLines * 1000)),
  files: sum(FOLDERS.map((f) => f.files)),
  commits: 2184,
  hotspots: 164,
  total: FOLDERS.length,
  folders: [...FOLDERS]
    .sort((a, b) => b.kiloLines - a.kiloLines)
    .map((f, i) => ({
      path: `${f.name}/`,
      lines: f.kiloLines * 1000,
      files: f.files,
      commits: f.window,
      counts: f.weeks.slice(-52),
      last: lastOf(i < 2 ? 0 : i),
      hotspots: 8,
      main: main(MAINS[f.name][0], MAINS[f.name][1]),
      inside: inside(f),
      inside_total: PARTS_OF[f.name].length,
    })),
};

export const YOURS_ANSWER = {
  folders: FOLDERS_ANSWER.folders.map((f) => ({
    path: f.path,
    commits: 0,
    counts: f.counts.map((c) => Math.round(c * (f.path === "router/" ? 0.54 : 0.15))),
    days: [],
  })),
} as unknown as Yours;

const facts = (path: string, over: Partial<FolderFacts>): FolderFacts => ({
  window: "1y",
  path,
  parent: "",
  parent_lines: 612_000,
  periods: PERIODS,
  lines: 0,
  files: 0,
  commits: 0,
  counts: [],
  fixes: 0,
  repo_commits: 2184,
  repo_fixes: 612,
  last: NOW,
  hotspots: 0,
  main: null,
  holder: null,
  next: null,
  folders: [],
  folders_total: 0,
  rows: [],
  rows_total: 0,
  longest: [],
  yours: null,
  ...over,
});

const ROUTER = FOLDERS_ANSWER.folders.find((f) => f.path === "router/")!;

const file = (name: string, lines: number, commits: number, share: number, days: number) => ({
  path: `router/loaders/${name}`,
  role: name.includes("test") ? "test" : "code",
  lines,
  commits,
  counts: counts(name.length * 13 + lines, commits),
  last: lastOf(days),
  hotspot: true,
  main: main("maya", share),
  yours: {
    commits: Math.round(commits * share),
    counts: counts(name.length * 13 + lines, Math.round(commits * share)),
  },
});

export const ROUTER_FACTS = facts("router/", {
  folders: ROUTER.inside,
  folders_total: ROUTER.inside.length,
});

export const LOADERS_FACTS = facts("router/loaders/", {
  rows: [
    file("loaders.ts", 1840, 61, 0.57, 1),
    file("defer.ts", 1654, 27, 0.63, 8),
    file("revalidate.ts", 1944, 26, 0.69, 1),
    file("loaders.test.ts", 1120, 39, 0.54, 1),
    ...times(8, (i) => ({
      ...file(`part-${i}.ts`, 900 - i * 80, 4, 0.5, 20 + i),
      hotspot: false,
    })),
  ],
  rows_total: 69,
});

const SHOWN: [code: string, year: number, who: PersonId][] = [
  ["/** Starts every loader of a route at once, settles them in page order. */", 2024, "tomas"],
  ["export async function readLoaders(route: Route, ctx: Context) {", 2024, "tomas"],
  ["  const started = route.loaders.map((loader) => start(loader, ctx));", 2026, "maya"],
  ["  const deferred = started.filter((run) => run.loader.defer);", 2026, "maya"],
  ["  const blocking = started.filter((run) => !run.loader.defer);", 2026, "maya"],
  ["", 2026, "maya"],
  ["  for (const run of blocking) {", 2026, "maya"],
  ["    const result = await settle(run);", 2026, "jordan"],
  ["    if (result.redirect) return stopAll(started, result.redirect);", 2026, "jordan"],
  ["    ctx.data.set(run.loader.id, result.value);", 2026, "jordan"],
  ["  }", 2026, "jordan"],
  ["", 2026, "jordan"],
  ["  // The shell can go out now. The deferred part follows.", 2024, "tomas"],
  ["  ctx.stream.open(route.shell);", 2024, "tomas"],
  ["  await streamDeferred(deferred, ctx);", 2024, "tomas"],
  ["  return ctx.data;", 2024, "tomas"],
  ["}", 2024, "tomas"],
  ["", 2024, "tomas"],
  ["function start(loader: Loader, ctx: Context): Run {", 2026, "maya"],
  ["  const key = cacheKey(loader, ctx.params);", 2026, "maya"],
  ["  const cached = ctx.cache.get(key);", 2026, "maya"],
  ["  if (cached && !isStale(cached, loader)) {", 2026, "maya"],
  ["    return { loader, key, promise: Promise.resolve(cached.value) };", 2026, "maya"],
  ["  }", 2026, "maya"],
  ["  const controller = new AbortController();", 2026, "maya"],
  ["  const promise = loader.load({ ...ctx.params, signal: controller.signal });", 2026, "maya"],
  ["  return { loader, key, promise, abort: () => controller.abort() };", 2026, "maya"],
  ["}", 2026, "maya"],
];

const PARTS: [name: string, lines: number, year: number, who: PersonId][] = [
  ["imports", 148, 2021, "tomas"],
  ["orderResults", 164, 2026, "maya"],
  ["streamDeferred", 262, 2025, "maya"],
  ["cacheKey", 118, 2021, "priya"],
  ["revalidate", 490, 2026, "maya"],
  ["runInOrder", 188, 2023, "jordan"],
  ["redirects", 156, 2019, "tomas"],
  ["errors", 174, 2025, "jordan"],
  ["helpers", 112, 2019, "priya"],
];

const sample = () => {
  const lines: [string, number, PersonId][] = [];
  const body = (name: string, size: number, year: number, who: PersonId) => {
    lines.push([`export function ${name}(run: Run): Result {`, year, who]);
    for (let i = 1; i < size - 1; i++)
      lines.push([
        `  const step${i} = run.steps[${i}]?.value ?? null;`,
        i % 37 > 26 ? year - 1 : year,
        who,
      ]);
    lines.push(["}", year, who]);
  };
  const [first, ...rest] = PARTS;
  body(...first!);
  lines.push(...SHOWN);
  for (const part of rest) body(...part);
  return lines;
};

const SAMPLE = sample();

export const SAMPLE_TEXT = SAMPLE.map(([code]) => code).join("\n");

export const SAMPLE_BLAME: BlameRange[] = SAMPLE.reduce<BlameRange[]>(
  (ranges, [, year, who], i) => {
    const last = ranges.at(-1);
    const at = Date.UTC(year, 1, 1) / 1000;
    const person = { name: PEOPLE[who], login: who };
    if (last && last.person.login === who && last.at === at) last.to = i + 1;
    else
      ranges.push({
        from: i + 1,
        to: i + 1,
        sha: `a91f3c${i}`,
        at,
        subject: "Read loaders at once",
        person,
      });
    return ranges;
  },
  [],
);
