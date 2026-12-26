import type { Life as CrowdLife, PersonRef } from "@commitscape/data";
import type { Life } from "../../drawings";
import { date } from "../../format";

const WEEK = 7 * 86_400;

/** One row of the People list. `weeks` is null while their Life is still being read. */
export type Row = {
  id: number;
  name: string;
  login: string | null;
  you: boolean;
  state: "active" | "quiet" | "gone";
  first: number;
  last: number;
  commits: number;
  inWindow: number;
  share: number;
  folders: string[];
  weeks: number[] | null;
  reviews: number | null;
};

/** A Life's commits in every week of the drawing, from the repository's first. */
export function weeksOf(life: Pick<CrowdLife, "from" | "counts">, weeks: number): number[] {
  const out = Array<number>(weeks).fill(0);
  life.counts.forEach((v, i) => {
    if (life.from + i < weeks) out[life.from + i] = v;
  });
  return out;
}

export const weekOf = (time: number, start: number, weeks: number): number =>
  Math.max(0, Math.min(weeks - 1, Math.floor((time - start) / WEEK)));

/** The week each year begins in, for the lines and labels of the drawing; thinned so they never touch. */
export function januaries(start: number, weeks: number): { year: number; week: number }[] {
  const out: { year: number; week: number }[] = [];
  const first = new Date(start * 1000).getUTCFullYear();
  const last = new Date((start + (weeks - 1) * WEEK) * 1000).getUTCFullYear();
  const every = Math.ceil((last - first) / 9) || 1;
  for (let year = first + 1; year <= last; year++) {
    if ((last - year) % every) continue;
    out.push({ year, week: weekOf(Date.UTC(year, 0, 1) / 1000, start, weeks) });
  }
  return out;
}

const STATES = { active: "Active", quiet: "Quiet", gone: "Gone" } as const;

/** The year of a moment on the Report's clock. */
export const yearAt = (seconds: number, offset = 0): number =>
  new Date((seconds + offset * 60) * 1000).getUTCFullYear();

/** A row as the Life Lines drawing takes it, with its last day written beside a line that stopped. */
export const lifeOf = (row: Row, weeks: number, offset = 0): Life => ({
  id: String(row.id),
  name: row.name,
  weeks: row.weeks ?? Array<number>(weeks).fill(0),
  you: row.you,
  state: STATES[row.state],
  ...(row.state === "active" || row.weeks === null
    ? {}
    : { last: `Last ${date(row.last, offset)}` }),
});

export type RowContext = {
  weeks: number;
  you: number | null;
  loginOf: (person: PersonRef) => string | null;
  reviewsOf: (login: string | null) => number | null;
};

export function rowOfLife(life: CrowdLife, c: RowContext): Row {
  const login = c.loginOf(life.person);
  return {
    id: life.person.id,
    name: life.person.name,
    login,
    you: life.person.id === c.you,
    state: life.state,
    first: life.first,
    last: life.last,
    commits: life.commits,
    inWindow: life.in_window,
    share: life.share,
    folders: life.folders.map((f) => f.folder),
    weeks: weeksOf(life, c.weeks),
    reviews: c.reviewsOf(login),
  };
}

/** Someone as the list of everybody knows them, before their Life has been read. */
export type Listed = {
  person: PersonRef;
  first: number;
  last: number;
  commits: number;
  inWindow: number;
  state: Row["state"];
};

export function rowOfListed(listed: Listed, windowCommits: number, c: RowContext): Row {
  const login = c.loginOf(listed.person);
  return {
    id: listed.person.id,
    name: listed.person.name,
    login,
    you: listed.person.id === c.you,
    state: listed.state,
    first: listed.first,
    last: listed.last,
    commits: listed.commits,
    inWindow: listed.inWindow,
    share: windowCommits > 0 ? listed.inWindow / windowCommits : 0,
    folders: [],
    weeks: null,
    reviews: c.reviewsOf(login),
  };
}

export const TWELVE = 12;

/** The twelve with the most commits and the reader, by first commit. */
export function firstRows(
  lives: ReadonlyMap<number, CrowdLife>,
  busiest: readonly number[],
  reader: CrowdLife | null,
): CrowdLife[] {
  const out = busiest.slice(0, TWELVE).flatMap((id) => lives.get(id) ?? []);
  if (reader && !out.some((l) => l.person.id === reader.person.id)) out.push(reader);
  return out.sort((a, b) => a.first - b.first);
}
