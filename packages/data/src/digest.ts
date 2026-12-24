import type { PersonRef, VitalsStatus } from "./types";

export const DIGEST_PATH = "/api/digest";

export const WEEK = 7 * 86_400;

const MONDAY = 4 * 86_400;

/** The start of the week (Monday 00:00 UTC) a moment falls in. */
export const weekStart = (at: number): number => Math.floor((at - MONDAY) / WEEK) * WEEK + MONDAY;

/** The start of the last whole week before a moment's own. */
export const lastWeek = (at: number): number => weekStart(at) - WEEK;

export type DigestPerson = { person: PersonRef; first: number; commits: number };

export type DigestPull = {
  number: number;
  title: string;
  author: string | null;
  merged_at: number;
};

export type DigestRelease = { tag: string; at: number; url: string | null };

export type VitalsReading = {
  week: number;
  status: VitalsStatus;
  maintainers: number;
  bus_factor: number | null;
};

/** One week of a repository, Monday to Sunday in UTC: its commits on the default branch, Bots' among them, the people who made the others, who made their first commit, the pull requests merged, the releases, and how its Vitals changed since the week before. */
export type Digest = {
  repo: string;
  from: number;
  to: number;
  latest: number;
  commits: number;
  bots: number;
  people: number;
  new_people: DigestPerson[];
  pulls: { merged: number; list: DigestPull[] } | null;
  pulls_note: string | null;
  releases: DigestRelease[];
  issues_note: string;
  vitals: { now: VitalsReading | null; before: VitalsReading | null; changes: string[] };
};
