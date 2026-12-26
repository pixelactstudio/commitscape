import {
  OVERVIEW_TOP,
  type Activity,
  type Crowd,
  type Dependencies,
  type Dependency,
  type HostedReleases,
  type Overview,
  type People,
  type PersonRef,
} from "@commitscape/data";
import type { Tag } from "./commits/model";
import type { Brief } from "./data";

export const WHOLE = { window: "all", top: OVERVIEW_TOP };

const RECENT = 400;

export type RecentDays = {
  first_day: number;
  /** The day `days` begins on: the first of them, or 400 days before the last. */
  from: number;
  days: number[];
  commits: number;
  people: number;
};

/** The days of the last year, when the first commit was and how many there are. */
export const recentDays: Brief<Overview, RecentDays> = {
  name: "recent",
  path: "/api/overview",
  of: ({ first_day, days, commits, active_people }) => {
    const cut = Math.max(0, days.length - RECENT);
    return {
      first_day,
      from: first_day + cut,
      days: days.slice(cut),
      commits,
      people: active_people,
    };
  },
};

/** How many commits every day of the history has. */
export const historyDays: Brief<Overview, Pick<Overview, "first_day" | "days">> = {
  name: "history",
  path: "/api/overview",
  of: ({ first_day, days }) => ({ first_day, days }),
};

export type ReleasedPackage = Pick<Dependency, "name" | "dev" | "latest_at">;

/** How many packages need somebody, and when each one used in production was last released. */
export const depsNeeds: Brief<Dependencies, { needed: number; packages: ReleasedPackage[] }> = {
  name: "needs",
  path: "/api/deps",
  of: async ({ packages }) => {
    const { needing } = await import("./screens/deps/model");
    return {
      needed: needing(packages),
      packages: packages
        .filter((p) => !p.dev && p.latest_at !== null)
        .map(({ name, dev, latest_at }) => ({ name, dev, latest_at })),
    };
  },
};

/** What Activity takes from this answer when it has every day from another. */
export const activityWeek: Brief<Activity, Pick<Activity, "week" | "sizes">> = {
  name: "week",
  path: "/api/activity",
  of: ({ week, sizes }) => ({ week, sizes }),
};

/** How many commits Bots made. */
export const botCommits: Brief<People, number> = {
  name: "bots",
  path: "/api/people",
  of: ({ bots }) => bots.reduce((sum, b) => sum + b.commits, 0),
};

/** Who is drawn among the people of a repository. */
export const crowdNames: Brief<Crowd, PersonRef[]> = {
  name: "names",
  path: "/api/crowd",
  of: ({ lives }) => lives.map((l) => l.person),
};

/** The releases a commit can be in, and how many commits wait for the next one. */
export const releaseTags: Brief<HostedReleases, { tags: Tag[]; waiting: number }> = {
  name: "tags",
  path: "/api/releases",
  of: async (releases) => {
    const { stableTags } = await import("./commits/model");
    return { tags: stableTags(releases), waiting: releases.unreleased?.commits ?? 0 };
  },
};

export type LastSeen = { login: string | null; name: string; last: number };

const SEEN_DAYS = 400;

/** Who has committed in the year before the newest commit, and when each of them last did. */
export const lastSeen: Brief<People, LastSeen[]> = {
  name: "seen",
  path: "/api/people",
  of: ({ people }) => {
    const seen = people.map(({ person, last, last_commit }) => ({
      login: person.login,
      name: person.name,
      last: last_commit ?? last,
    }));
    const newest = seen.reduce((most, p) => Math.max(most, p.last), 0);
    return seen.filter((p) => newest - p.last < SEEN_DAYS * 86_400);
  },
};
