import type { PersonCardData, RepoCardData } from "@commitscape/data";
import { random } from "../drawings/math";
import { BEGINNER, CARD_FIXTURE, NOBODY, PERSON } from "./fixture";
import type { DrawnKind } from "./kinds";

const LONG_NAME = "Bartholomew Konstantinopoulos-Featherstonehaugh";
const LONG_LOGIN = "bartholomew-konstantinopoulos-feather";

const calendar = (length: number, seed: number, busy: number): number[] => {
  const roll = random(seed);
  return Array.from({ length }, () => (roll() < 0.7 ? Math.round(roll() * busy) : 0));
};

const weeks = (n: number, busy: number) => {
  const roll = random(n);
  return Array.from({ length: n }, () => Math.round(roll() * busy));
};

const LANGUAGES = [
  "TypeScript",
  "JavaScript",
  "Objective-C++",
  "Jupyter Notebook",
  "Vim Script",
  "Emacs Lisp",
  "Visual Basic .NET",
  "Common Workflow Language",
];

/** A person with a long name and numbers in the millions, decades of work, a hundred repositories and twenty languages. */
const BUSIEST: PersonCardData = {
  ...PERSON,
  person: { login: LONG_LOGIN, name: LONG_NAME },
  days: calendar(26 * 364, 5, 40),
  totals: { contributions: 1_234_567, prsMerged: 98_765, reviews: 123_456 },
  repositories: Array.from({ length: 110 }, (_, i) => ({
    name: `a-repository-with-quite-a-long-name-${i}`,
    made: calendar(364, 40 + i, 30),
    reviewed: calendar(364, 400 + i, 6),
  })),
  repositoryCount: 4_321,
  languages: {
    years: Array.from({ length: 26 }, (_, i) => 2001 + i),
    list: Array.from({ length: 22 }, (_, i) => ({
      name: LANGUAGES[i % LANGUAGES.length]! + (i >= LANGUAGES.length ? ` ${i}` : ""),
      values: Array.from({ length: 26 }, (_, y) => Math.round(((i * 7 + y * 13) % 40) * (i + 1))),
    })),
  },
  surviving: {
    lines: 123_456_789,
    added: 90_000_000,
    years: [
      [2025, 1_000_000],
      [2026, 122_456_789],
    ],
  },
  work: {
    title: "A very patient reviewer",
    why: "more reviews than pull requests opened, by a long way",
    marks: [
      { value: 123_456, label: "reviews" },
      { value: 98_765, label: "opened" },
    ],
  },
  milestone: {
    id: "prs-100000",
    title: "100,000 pull requests merged",
    at: "2026-12-08",
    count: 100_000,
    unit: "pull requests merged",
  },
};

/** A person whose public work is one year old, with one repository and one language. */
const NEWCOMER: PersonCardData = {
  ...PERSON,
  person: { login: "ada", name: "Ada" },
  days: calendar(250, 8, 3),
  totals: { contributions: 312, prsMerged: 3, reviews: 0 },
  repositories: [{ name: "notes", made: calendar(364, 9, 3), reviewed: Array(364).fill(0) }],
  repositoryCount: 1,
  languages: { years: [2026], list: [{ name: "Rust", values: [312] }] },
  surviving: { lines: 900, added: null, years: null },
  work: { title: "Builder", why: "mostly new things", marks: [{ value: 3, label: "opened" }] },
  milestone: {
    id: "contributions-100",
    title: "100 contributions",
    at: "2026-10-01",
    count: 100,
    unit: "contributions",
  },
};

const LONG_REPO: RepoCardData = {
  owner: "an-organisation-with-a-long-name",
  name: "an-extremely-long-repository-name-indeed",
  weeks: weeks(300, 4_000),
};

const SMALL_REPO: RepoCardData = { owner: "a", name: "b", weeks: weeks(10, 3) };

const names = [
  LONG_NAME,
  "Zoë Ångström-Lindqvist",
  "Li",
  "Maximilian von Hohenzollern-Sigmaringen",
  "田中 太郎",
  "Priya Nair",
  "Sam",
];

const BIG_REPO = {
  ...CARD_FIXTURE.repository,
  repo: LONG_REPO,
  commits: 1_234_567,
  people: 98_765,
  folders: Array.from({ length: 12 }, (_, i) => ({
    name: `folder-${i}`,
    counts: weeks(52, 3_000 - i * 200),
  })),
};

export type WorstCase = { kind: DrawnKind; label: string; data: unknown };

const person = (kind: DrawnKind): WorstCase[] => [
  { kind, label: "longest", data: BUSIEST },
  { kind, label: "newest", data: NEWCOMER },
  { kind, label: "just begun", data: BEGINNER },
  { kind, label: "nobody", data: NOBODY },
];

/** The Cards that are hardest to lay out: the longest names, the largest numbers, the most and the fewest things to draw. */
export const WORST: WorstCase[] = [
  ...(
    [
      "years",
      "year",
      "days",
      "numbers",
      "where",
      "languages",
      "still",
      "works",
      "milestone",
      "strip",
      "preview",
    ] as const
  ).flatMap(person),
  {
    kind: "place",
    label: "longest",
    data: {
      person: BUSIEST.person,
      repo: { owner: LONG_REPO.owner, name: LONG_REPO.name },
      commits: Array.from({ length: 5_000 }, (_, i) => Math.round(90_000 / (i + 1))),
      at: 4_321,
    },
  },
  {
    kind: "place",
    label: "alone",
    data: { person: NEWCOMER.person, repo: { owner: "a", name: "b" }, commits: [1], at: 0 },
  },
  {
    kind: "versus",
    label: "longest",
    data: {
      a: { ...BUSIEST.person, contributions: 1_234_567, days: calendar(364, 1, 90) },
      b: { login: "li", name: names[3]!, contributions: 987_654, days: calendar(364, 2, 90) },
    },
  },
  {
    kind: "versus",
    label: "nothing",
    data: {
      a: { login: "a", name: "A", contributions: 0, days: Array(364).fill(0) },
      b: {
        login: "b",
        name: "B",
        contributions: 1,
        days: Array(364)
          .fill(0)
          .map((_, i) => (i === 363 ? 1 : 0)),
      },
    },
  },
  { kind: "repository", label: "longest", data: BIG_REPO },
  {
    kind: "repository",
    label: "one folder",
    data: {
      ...BIG_REPO,
      repo: SMALL_REPO,
      commits: 1,
      people: 1,
      folders: [{ name: "src", counts: weeks(52, 1) }],
    },
  },
  {
    kind: "repository",
    label: "quiet",
    data: { ...BIG_REPO, repo: SMALL_REPO, commits: 0, people: 0, folders: [] },
  },
  {
    kind: "people",
    label: "longest",
    data: {
      repo: LONG_REPO,
      total: 98_765,
      people: names.map((name, i) => ({
        login: i === 2 ? null : `login${i}`,
        name,
        commits: Math.round(1_000_000 / (i + 1) ** 2),
      })),
    },
  },
  {
    kind: "people",
    label: "one",
    data: { repo: SMALL_REPO, total: 1, people: [{ login: "a", name: "A", commits: 1 }] },
  },
  {
    kind: "people",
    label: "equal",
    data: {
      repo: SMALL_REPO,
      total: 7,
      people: names.map((name) => ({ login: null, name, commits: 12 })),
    },
  },
  {
    kind: "land",
    label: "longest",
    data: { ...CARD_FIXTURE.land, repo: LONG_REPO, lines: 3_123_456_789, folders: 987 },
  },
  {
    kind: "land",
    label: "one file",
    data: {
      ...CARD_FIXTURE.land,
      repo: SMALL_REPO,
      files: [{ path: "main.rs", lines: 40, commits: 2 }],
      rest: [],
      lines: 40,
      folders: 1,
    },
  },
  {
    kind: "age",
    label: "longest",
    data: { ...CARD_FIXTURE.age, repo: LONG_REPO, total: 3_123_456_789 },
  },
  {
    kind: "age",
    label: "one year",
    data: {
      ...CARD_FIXTURE.age,
      repo: SMALL_REPO,
      years: [2026],
      counts: [400],
      total: 400,
      before: { year: 2026, count: 0 },
    },
  },
  {
    kind: "release",
    label: "longest",
    data: {
      ...CARD_FIXTURE.release,
      repo: LONG_REPO,
      tag: "v2026.12.24-rc.12+build.5",
      commits: 1_234_567,
      people: 98_765,
      days: 4_321,
    },
  },
  {
    kind: "release",
    label: "one commit",
    data: {
      ...CARD_FIXTURE.release,
      repo: SMALL_REPO,
      tag: "v1",
      commits: 1,
      people: 1,
      days: 1,
      build: [{ day: CARD_FIXTURE.release.build[0]!.day, kinds: [{ kind: "fix", count: 1 }] }],
    },
  },
  {
    kind: "repo-numbers",
    label: "longest",
    data: {
      ...CARD_FIXTURE["repo-numbers"],
      repo: LONG_REPO,
      stars: 12_345_678,
      lines: 3_123_456_789,
      people: 98_765,
      releases: 4_321,
    },
  },
  {
    kind: "repo-numbers",
    label: "no stars",
    data: {
      ...CARD_FIXTURE["repo-numbers"],
      repo: SMALL_REPO,
      stars: null,
      since: null,
      lines: 4,
      people: 1,
      releases: 0,
    },
  },
  {
    kind: "repo-strip",
    label: "longest",
    data: {
      repo: LONG_REPO,
      language: "Common Workflow Language",
      licence: "GNU Affero General Public License v3.0 or later",
      stars: 12_345_678,
      faces: ["a", "b", "c", "d", "e"],
    },
  },
  {
    kind: "repo-strip",
    label: "bare",
    data: { repo: SMALL_REPO, language: null, licence: null, stars: null, faces: [] },
  },
  {
    kind: "organisation",
    label: "longest",
    data: {
      owner: "an-organisation-with-a-long-name-and-more",
      lines: 123_456_789,
      projects: Array.from({ length: 300 }, (_, i) => ({
        name: `project-${i}`,
        lines: Math.round(60_000_000 / (i + 1)),
        changes: 1_000 - i,
        keepers: i % 5,
      })),
    },
  },
  {
    kind: "organisation",
    label: "one project",
    data: {
      owner: "a",
      lines: 40,
      projects: [{ name: "only", lines: 40, changes: 2, keepers: 1 }],
    },
  },
];
