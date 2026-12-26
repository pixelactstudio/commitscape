import type { Lookup } from "./lookup";
import type { VitalsStatus } from "./types";

export type ComparisonNumbers = {
  maintainers: number | null;
  busFactor: number | null;
  people: number | null;
  lines: number | null;
  stars: number | null;
  commits: number | null;
  merged: number | null;
  firstReview: number | null;
  releases: number | null;
  withoutActiveOwner: number | null;
  oldCode: number | null;
  scorecard: number | null;
};

export type ComparisonPerson = {
  name: string;
  login: string | null;
  commits: number;
  held: boolean;
  you: boolean;
};

export type ReleaseTide = {
  firstDay: number;
  waiting: number[];
  releases: { name: string; at: number; waited: number }[];
};

export type ComparisonSide = {
  asked: string;
  lookup: Lookup;
  words: {
    status: VitalsStatus | null;
    lastCommit: number | null;
    language: { name: string; share: number } | null;
    licence: string | null;
    description: string | null;
  };
  yours: number | null;
  numbers: ComparisonNumbers;
  releaseGap: number | null;
  weeks: { from: number; commits: number[] } | null;
  people: ComparisonPerson[];
  peopleTotal: number;
  age: { year: number; lines: number }[];
  oldBefore: number;
  reviews: { waits: number[]; pulls: number; withinDay: number | null } | null;
  tide: ReleaseTide | null;
};

export type Comparison = { at: number; sides: ComparisonSide[] };
