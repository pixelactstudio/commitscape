import type { Identity, Profile, ProfileRepo, ProfileTotals } from "./profile";
import type { Achievement, Archetype } from "./traits";

export type VersusSide = {
  identity: Pick<Identity, "login" | "name">;
  totals: ProfileTotals;
  surviving: number | null;
};

export type VersusView =
  | "surviving"
  | "prsMerged"
  | "reviews"
  | "commits"
  | "linesAdded"
  | "activeDays"
  | "longestStreak"
  | "hoursToMerge";

export const VERSUS_VIEWS: { id: VersusView; label: string; lowerWins?: boolean }[] = [
  { id: "surviving", label: "Lines that still run" },
  { id: "prsMerged", label: "Pull requests merged" },
  { id: "reviews", label: "Reviews given" },
  { id: "commits", label: "Commits" },
  { id: "linesAdded", label: "Lines added, merged" },
  { id: "activeDays", label: "Active days" },
  { id: "longestStreak", label: "Longest streak" },
  { id: "hoursToMerge", label: "Time to merge", lowerWins: true },
];

export type VersusRow = {
  view: VersusView;
  label: string;
  a: number | null;
  b: number | null;
  winner: "a" | "b" | "tie" | null;
};

function valueOf(side: VersusSide, view: VersusView): number | null {
  if (view === "surviving") return side.surviving;
  return side.totals[view];
}

/** Each view's winner between two people: the higher number, or the lower for time to merge; a tie when equal; no winner when either is unknown. Never an overall winner. */
export function versusRows(a: VersusSide, b: VersusSide): VersusRow[] {
  return VERSUS_VIEWS.map((v) => {
    const x = valueOf(a, v.id);
    const y = valueOf(b, v.id);
    let winner: VersusRow["winner"] = null;
    if (x !== null && y !== null) winner = x === y ? "tie" : x > y !== !!v.lowerWins ? "a" : "b";
    return { view: v.id, label: v.label, a: x, b: y, winner };
  });
}

export type VersusPerson = {
  identity: Identity;
  totals: ProfileTotals;
  surviving: number | null;
  lastYear: { firstDay: number; days: number[] };
  years: {
    year: number;
    contributions: number;
    commits: number;
    prs: number;
    reviews: number;
    issues: number;
  }[];
  languages: { name: string; colour: string | null; commits: number }[];
  archetypes: Archetype[];
  achievements: Achievement[];
  repositories: number;
  read: {
    prs: number;
    prsTotal: number;
    complete: boolean;
    /** Years GitHub did not answer for, counted nowhere. */
    missing?: number[];
    /** More of this side is being read. */
    reading?: boolean;
    /** Nothing of this side is read yet, so nothing here is a number of theirs. */
    waiting?: boolean;
    /** GitHub did not answer for the rest of this side. */
    failed?: boolean;
  };
  windows?: Record<VersusSpan, WindowTotals>;
  counted?: Record<VersusSpan, { commits: number; reviews: number }>;
  merged?: VersusMerged[] | null;
};

export type VersusMerged = { day: number; added: number; hours: number };

export type VersusSpan = "30d" | "90d" | "1y";

export const VERSUS_SPANS: Record<VersusSpan, number> = { "30d": 30, "90d": 90, "1y": 365 };

export type WindowTotals = {
  contributions: number;
  activeDays: number;
  longestStreak: number;
  prsMerged: number | null;
  linesAdded: number | null;
  hoursToMerge: number | null;
};

export type WindowView = keyof WindowTotals;

export const WINDOW_VIEWS: { id: WindowView; label: string; lowerWins?: boolean }[] = [
  { id: "contributions", label: "Contributions" },
  { id: "prsMerged", label: "Pull requests merged" },
  { id: "linesAdded", label: "Lines added, merged" },
  { id: "activeDays", label: "Active days" },
  { id: "longestStreak", label: "Longest streak" },
  { id: "hoursToMerge", label: "Time to merge", lowerWins: true },
];

const DAY_SECONDS = 86_400;

/** What a person did in the last `days` days ending at `at`: contributions, active days and the longest streak from their calendar, and pull requests merged in it with their lines and median hours to merge; the pull request numbers are null when their pull requests were not read. */
export function windowTotals(
  p: Pick<Profile, "calendar" | "prs" | "read">,
  days: number,
  at: number,
): WindowTotals {
  const today = Math.floor(at / DAY_SECONDS);
  const start = today - days + 1;
  let contributions = 0;
  let activeDays = 0;
  let longestStreak = 0;
  let run = 0;
  p.calendar.days.forEach((n, i) => {
    if (p.calendar.firstDay + i < start) return;
    contributions += n;
    activeDays += n > 0 ? 1 : 0;
    run = n > 0 ? run + 1 : 0;
    longestStreak = Math.max(longestStreak, run);
  });
  if (!p.read.complete && p.prs.length === 0)
    return {
      contributions,
      activeDays,
      longestStreak,
      prsMerged: null,
      linesAdded: null,
      hoursToMerge: null,
    };
  const merged = p.prs.filter(
    (r) =>
      r.state === "MERGED" && r.mergedAt && Date.parse(r.mergedAt) / 1000 >= start * DAY_SECONDS,
  );
  const hours = merged
    .map((r) => (Date.parse(r.mergedAt ?? r.createdAt) - Date.parse(r.createdAt)) / 3_600_000)
    .sort((x, y) => x - y);
  const mid =
    hours.length > 0
      ? ((hours[Math.floor((hours.length - 1) / 2)] ?? 0) +
          (hours[Math.ceil((hours.length - 1) / 2)] ?? 0)) /
        2
      : null;
  return {
    contributions,
    activeDays,
    longestStreak,
    prsMerged: merged.length,
    linesAdded: merged.reduce((s, r) => s + (r.promotion ? 0 : r.additions), 0),
    hoursToMerge: mid,
  };
}

export type WindowRow = {
  view: WindowView;
  label: string;
  a: number | null;
  b: number | null;
  winner: "a" | "b" | "tie" | null;
};

/** Each Window view's winner between two people, the same way as `versusRows`: the higher number, the lower time to merge, a tie, or none when either is unknown. */
export function windowRows(a: WindowTotals, b: WindowTotals): WindowRow[] {
  return WINDOW_VIEWS.map((v) => {
    const x = a[v.id];
    const y = b[v.id];
    let winner: WindowRow["winner"] = null;
    if (x !== null && y !== null && !(x === 0 && y === 0))
      winner = x === y ? "tie" : x > y !== !!v.lowerWins ? "a" : "b";
    return { view: v.id, label: v.label, a: x, b: y, winner };
  });
}

export type SharedWork = { prsMerged: number; commits: number; reviews: number };

export type SharedRepo = {
  owner: string;
  name: string;
  stars: number;
  language: string | null;
  colour: string | null;
  a: SharedWork;
  b: SharedWork;
};

export type Between = { aReviewedB: number; bReviewedA: number };

export type VersusFull = {
  a: VersusSide;
  b: VersusSide;
  rows: VersusRow[];
  people: { a: VersusPerson; b: VersusPerson };
  shared: SharedRepo[];
  between: Between | null;
};

const SHARED_MAX = 24;

const weight = (w: SharedWork) => w.prsMerged * 4 + w.commits + w.reviews;

/** The public repositories where both people have work, the ones where the lesser of the two did the most first. */
export function sharedRepositories(a: ProfileRepo[], b: ProfileRepo[]): SharedRepo[] {
  const theirs = new Map(
    b.filter((r) => !r.private).map((r) => [`${r.owner}/${r.name}`.toLowerCase(), r]),
  );
  const work = (r: ProfileRepo): SharedWork => ({
    prsMerged: r.prsMerged,
    commits: r.commits,
    reviews: r.reviews,
  });
  const both: SharedRepo[] = [];
  for (const r of a) {
    const o = r.private ? undefined : theirs.get(`${r.owner}/${r.name}`.toLowerCase());
    if (!o) continue;
    const x = work(r);
    const y = work(o);
    if (weight(x) === 0 || weight(y) === 0) continue;
    both.push({
      owner: r.owner,
      name: r.name,
      stars: Math.max(r.stars, o.stars),
      language: r.language ?? o.language,
      colour: r.colour ?? o.colour,
      a: x,
      b: y,
    });
  }
  return both
    .sort(
      (p, q) =>
        Math.min(weight(q.a), weight(q.b)) - Math.min(weight(p.a), weight(p.b)) ||
        weight(q.a) + weight(q.b) - (weight(p.a) + weight(p.b)) ||
        q.stars - p.stars,
    )
    .slice(0, SHARED_MAX);
}

/** How often each reviewed the other's pull requests, as far as either Profile saw; null when neither saw any. */
export function betweenOf(
  a: Pick<Profile, "identity" | "partners">,
  b: Pick<Profile, "identity" | "partners">,
): Between | null {
  const find = (p: Pick<Profile, "partners">, login: string) =>
    p.partners.find((x) => x.login.toLowerCase() === login.toLowerCase());
  const inA = find(a, b.identity.login);
  const inB = find(b, a.identity.login);
  const aReviewedB = Math.max(inA?.reviewedTheirs ?? 0, inB?.reviewedYours ?? 0);
  const bReviewedA = Math.max(inA?.reviewedYours ?? 0, inB?.reviewedTheirs ?? 0);
  return aReviewedB + bReviewedA > 0 ? { aReviewedB, bReviewedA } : null;
}
