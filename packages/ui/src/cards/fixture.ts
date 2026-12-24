import type { CardData, PersonCardData, RepoCardData } from "@commitscape/data";
import { random } from "../drawings/math";

const END = Date.UTC(2026, 11, 10) / 86_400_000;

function calendar(length: number, seed: number, busy: number): number[] {
  const roll = random(seed);
  return Array.from({ length }, (_, i) => {
    const weekend = (END - length + i) % 7;
    const wave = 0.6 + 0.4 * Math.sin(i / 37) + 0.3 * Math.sin(i / 11);
    const quiet = weekend === 2 || weekend === 3 ? 0.25 : 1;
    return roll() < 0.62 * quiet ? Math.round(roll() * roll() * busy * Math.max(0.15, wave)) : 0;
  });
}

const year = (seed: number, busy: number) => calendar(364, seed, busy);

export const PERSON: PersonCardData = {
  person: { login: "mayachen", name: "Maya Chen" },
  end: END,
  days: calendar(13 * 364 - 90, 3, 9),
  totals: { contributions: 10_621, prsMerged: 712, reviews: 1_001 },
  repositories: ["atlas", "atlas-cli", "ledger", "lumen", "docs-search", "fenwick", "kestrel"].map(
    (name, i) => ({
      name,
      made: year(11 + i, Math.max(2, 10 - i * 2)),
      reviewed: year(31 + i, Math.max(1, 5 - i)),
    }),
  ),
  repositoryCount: 26,
  languages: {
    years: [2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
    list: [
      { name: "TypeScript", values: [0, 0, 0, 20, 60, 130, 210, 330, 420, 500, 640, 700, 910] },
      { name: "JavaScript", values: [120, 200, 260, 300, 280, 230, 160, 130, 90, 70, 40, 30, 20] },
      { name: "Elm", values: [0, 40, 120, 210, 250, 190, 90, 40, 10, 0, 0, 0, 0] },
      { name: "Go", values: [0, 0, 0, 0, 0, 20, 60, 120, 180, 200, 190, 220, 260] },
      { name: "Rust", values: [0, 0, 0, 0, 0, 0, 0, 10, 40, 90, 150, 190, 230] },
      { name: "Astro", values: [0, 0, 0, 0, 0, 0, 0, 0, 0, 20, 90, 130, 150] },
    ],
  },
  surviving: {
    lines: 94_500,
    added: 152_000,
    years: [
      [2020, 4_100],
      [2021, 9_800],
      [2022, 12_600],
      [2023, 14_200],
      [2024, 16_900],
      [2025, 18_300],
      [2026, 18_600],
    ],
  },
  work: {
    title: "Reviewer",
    why: "more reviews than opened",
    marks: [
      { value: 224, label: "reviews" },
      { value: 182, label: "opened" },
    ],
  },
  milestone: {
    id: "reviews-1000",
    title: "1,000 reviews",
    at: "2026-12-08",
    count: 1_000,
    unit: "reviews",
  },
};

const eleven = () => {
  const days = Array<number>(364).fill(0);
  for (const at of [235, 237, 238, 239, 247, 262, 293, 320, 344, 358, 361]) days[at] = 1 + (at % 3);
  return days;
};

export const BEGINNER: PersonCardData = {
  ...PERSON,
  person: { login: "hirokod", name: "Hiroko Dallas" },
  days: eleven(),
  totals: { contributions: 11, prsMerged: 1, reviews: 0 },
  repositories: ["errors", "atlas", "notes"].map((name, i) => ({
    name,
    made: eleven().map((v, d) => ((d + i) % 3 === 0 ? v : 0)),
    reviewed: Array<number>(364).fill(0),
  })),
  repositoryCount: 3,
  languages: { years: [], list: [] },
  surviving: null,
  work: null,
  milestone: null,
};

export const NOBODY: PersonCardData = {
  ...BEGINNER,
  days: [],
  totals: { contributions: 0, prsMerged: 0, reviews: 0 },
  repositories: [],
  repositoryCount: 0,
};

const weeks = (seed: number, busy: number) => {
  const roll = random(seed);
  return Array.from({ length: 53 }, (_, i) =>
    Math.round((0.4 + roll()) * busy * (0.7 + 0.5 * Math.sin(i / 6 + seed))),
  ).map((v) => Math.max(0, v));
};

export const REPO: RepoCardData = { owner: "northwind", name: "atlas", weeks: weeks(5, 40) };

export const CARD_FIXTURE: CardData = {
  years: PERSON,
  year: PERSON,
  days: PERSON,
  numbers: PERSON,
  where: PERSON,
  languages: PERSON,
  still: PERSON,
  works: PERSON,
  milestone: PERSON,
  strip: PERSON,
  preview: PERSON,
  place: {
    person: PERSON.person,
    repo: { owner: "northwind", name: "atlas" },
    commits: [771, 612, 398, 96, 88, 71, 44, 30, 22, 18, 12, 9, 7, 6, 4, 3, 3, 2, 2, 2, 1, 1, 1, 1],
    at: 1,
  },
  versus: {
    a: { login: "mayachen", name: "Maya Chen", contributions: 1_585, days: year(3, 9) },
    b: { login: "jordanellis", name: "Jordan Ellis", contributions: 1_833, days: year(8, 10) },
  },
  repository: {
    repo: REPO,
    until: END * 86_400,
    commits: 2_184,
    people: 24,
    folders: ["router", "render", "server", "cli", "i18n", "adapters"].map((name, i) => ({
      name,
      counts: weeks(20 + i, 18 - i * 2),
    })),
  },
  people: {
    repo: REPO,
    total: 24,
    people: [
      { login: "jordanellis", name: "Jordan Ellis", commits: 771 },
      { login: "mayachen", name: "Maya Chen", commits: 612 },
      { login: "priyanair", name: "Priya Nair", commits: 398 },
      { login: "samokafor", name: "Sam Okafor", commits: 96 },
      { login: "rileybrooks", name: "Riley Brooks", commits: 88 },
      { login: null, name: "Kenji Watanabe", commits: 71 },
      { login: "morganhale", name: "Morgan Hale", commits: 44 },
    ],
  },
  land: {
    repo: REPO,
    files: Array.from({ length: 400 }, (_, i) => {
      const folder = ["router", "render", "server", "cli", "i18n", "adapters", "build", "devtools"][
        Math.floor((i * i) / 37) % 8
      ]!;
      return {
        path: `${folder}/file-${i}.ts`,
        lines: Math.round(
          Math.min(
            2_100,
            120 * Math.exp((((i * 0.618) % 1) + ((i * 0.755) % 1) + ((i * 0.57) % 1) - 1.5) * 2.1),
          ),
        ),
        commits: Math.floor(41 * (((i * 37) % 101) / 101) ** 4),
      };
    }),
    rest: [
      { folder: "utils", files: 120, lines: 9_000, commits: 400 },
      { folder: "scripts", files: 40, lines: 2_000, commits: 60 },
      { folder: "router", files: 150, lines: 14_000, commits: 300 },
      { folder: "render", files: 150, lines: 12_000, commits: 220 },
      { folder: "server", files: 150, lines: 11_000, commits: 160 },
      { folder: "cli", files: 90, lines: 7_000, commits: 90 },
      { folder: "adapters", files: 90, lines: 6_000, commits: 50 },
    ],
    lines: 612_000,
    folders: 10,
  },
  age: {
    repo: REPO,
    by: "lines",
    years: [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026],
    counts: [30_000, 40_000, 52_000, 70_000, 90_000, 100_000, 110_000, 120_000],
    total: 612_000,
    before: { year: 2023, count: 192_000 },
  },
  release: {
    repo: REPO,
    tag: "v3.4.0",
    at: Date.UTC(2026, 11, 9) / 1000,
    commits: 316,
    people: 17,
    days: 41,
    build: Array.from({ length: 41 }, (_, i) => ({
      day: END - 41 + i,
      kinds: [
        { kind: "fix", count: 2 + (i % 4) },
        { kind: "feat", count: 1 + (i % 3) },
        { kind: "refactor", count: i % 5 === 0 ? 2 : 0 },
        { kind: "docs", count: i % 7 === 0 ? 1 : 0 },
        { kind: "chore", count: i % 6 === 0 ? 2 : 0 },
      ],
    })),
  },
  "repo-numbers": {
    repo: { ...REPO, weeks: [...weeks(5, 10), ...weeks(6, 25), ...weeks(7, 40)] },
    since: Date.UTC(2019, 2, 14) / 1000,
    stars: 4_212,
    lines: 612_000,
    people: 48,
    releases: 62,
  },
  "repo-strip": {
    repo: REPO,
    language: "TypeScript",
    licence: "MIT",
    stars: 4_212,
    faces: ["jordanellis", "mayachen", "priyanair", "samokafor", "rileybrooks"],
  },
  organisation: {
    owner: "Northwind",
    lines: 1_600_000,
    projects: Array.from({ length: 18 }, (_, i) => ({
      name: `project-${i}`,
      lines: Math.round(400_000 / (i + 1)) + 4_000,
      changes: Math.round(3_000 / (i + 1)) + 20,
      keepers: i === 7 || i === 15 ? 0 : i % 4 === 3 ? 1 : 3,
    })),
  },
};
