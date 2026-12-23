export type PersonCardKind =
  | "years"
  | "year"
  | "days"
  | "numbers"
  | "where"
  | "languages"
  | "still"
  | "works"
  | "milestone"
  | "strip"
  | "preview";

export type RepoCardKind =
  | "repository"
  | "people"
  | "land"
  | "age"
  | "release"
  | "repo-numbers"
  | "repo-strip";

export type CardKind =
  | PersonCardKind
  | RepoCardKind
  | "place"
  | "versus"
  | "organisation"
  | "badge-status"
  | "badge-bus-factor"
  | "badge-maintainers"
  | "badge-last-release";

export type CardPerson = { login: string; name: string };

export type CardMilestone = {
  id: string;
  title: string;
  /** The day it was reached, when that is known. */
  at: string | null;
  /** How many of something it took, when it is a count. */
  count: number | null;
  unit: string | null;
};

export type CardWork = {
  title: string;
  why: string;
  marks: { value: number; label: string }[];
};

export type PersonCardData = {
  person: CardPerson;
  /** The last day of the calendar, as a day number. */
  end: number;
  /** Contributions on each day of the whole public history, oldest first, ending on `end`. */
  days: number[];
  totals: {
    contributions: number;
    prsMerged: number;
    reviews: number;
  };
  /** Days made and reviewed in each repository over the 364 days ending on `end`, busiest first. */
  repositories: { name: string; made: number[]; reviewed: number[] }[];
  /** How many public repositories they worked in over those days. */
  repositoryCount: number;
  languages: { years: number[]; list: { name: string; values: number[] }[] };
  surviving: {
    lines: number;
    added: number | null;
    years: [year: number, lines: number][] | null;
  } | null;
  work: CardWork | null;
  milestone: CardMilestone | null;
};

export type PlaceCardData = {
  person: CardPerson;
  repo: { owner: string; name: string };
  /** Commits of everyone in the last 12 months, most first. */
  commits: number[];
  /** Where this person stands in that list; null with no commit there in 12 months. */
  at: number | null;
};

export type VersusCardData = {
  a: CardPerson & { contributions: number; days: number[] };
  b: CardPerson & { contributions: number; days: number[] };
};

export type RepoCardData = {
  owner: string;
  name: string;
  /** Commits a week, oldest first, for its small picture; null before a first read. */
  weeks: number[] | null;
};

export type RepositoryCardData = {
  repo: RepoCardData;
  until: number;
  commits: number;
  people: number;
  folders: { name: string; counts: number[] }[];
};

export type PeopleCardData = {
  repo: RepoCardData;
  people: { login: string | null; name: string; commits: number }[];
  total: number;
};

export type LandCardData = {
  repo: RepoCardData;
  files: { path: string; lines: number; commits: number }[];
  rest: { folder: string; files: number; lines: number; commits: number }[];
  lines: number;
  folders: number;
};

export type AgeCardData = {
  repo: RepoCardData;
  by: "lines" | "files";
  years: number[];
  counts: number[];
  total: number;
  before: { year: number; count: number };
  periods?: {
    step: "month" | "quarter";
    labels: string[];
    counts: number[];
    at: number;
    middle: number | null;
  };
};

export type ReleaseCardData = {
  repo: RepoCardData;
  tag: string;
  at: number;
  commits: number;
  people: number;
  days: number | null;
  /** Each day that had commits, oldest first, with how many of each kind. */
  build: { day: number; kinds: { kind: string; count: number }[] }[];
};

export type RepoNumbersCardData = {
  repo: RepoCardData;
  since: number | null;
  stars: number | null;
  lines: number;
  people: number;
  releases: number;
};

export type RepoStripCardData = {
  repo: RepoCardData;
  language: string | null;
  licence: string | null;
  stars: number | null;
  faces: (string | null)[];
};

export type OrganisationCardData = {
  owner: string;
  projects: { name: string; lines: number; changes: number; keepers: number }[];
  lines: number;
};

export type CardData = {
  years: PersonCardData;
  year: PersonCardData;
  days: PersonCardData;
  numbers: PersonCardData;
  where: PersonCardData;
  languages: PersonCardData;
  still: PersonCardData;
  works: PersonCardData;
  milestone: PersonCardData;
  strip: PersonCardData;
  preview: PersonCardData;
  place: PlaceCardData;
  versus: VersusCardData;
  repository: RepositoryCardData;
  people: PeopleCardData;
  land: LandCardData;
  age: AgeCardData;
  release: ReleaseCardData;
  "repo-numbers": RepoNumbersCardData;
  "repo-strip": RepoStripCardData;
  organisation: OrganisationCardData;
};

/** Photos by lower case login, as data URLs. */
export type CardImages = Record<string, string>;
