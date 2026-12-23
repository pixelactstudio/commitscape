import type { LandFile } from "./land";

export type YearRepo = { name: string; days: readonly number[] };

export type YearIsland = { name: string; total: number; days: readonly number[] };

const MOST_ISLANDS = 12;

/** The repositories that get an island of their own, largest first, the rest as one named by their number. */
export function yearIslands(repos: readonly YearRepo[], most = MOST_ISLANDS): YearIsland[] {
  const islands = repos
    .map((r) => ({ name: r.name, days: r.days, total: r.days.reduce((a, v) => a + v, 0) }))
    .filter((r) => r.total > 0)
    .sort((a, b) => b.total - a.total || (a.name < b.name ? -1 : 1));
  if (islands.length <= most) return islands;
  const own = islands.slice(0, most - 1);
  const rest = islands.slice(most - 1);
  const length = Math.max(...rest.map((r) => r.days.length));
  const days = Array.from({ length }, (_, d) => rest.reduce((a, r) => a + (r.days[d] ?? 0), 0));
  return [
    ...own,
    { name: `${rest.length} more`, total: rest.reduce((a, r) => a + r.total, 0), days },
  ];
}

export type YearDay = LandFile & { day: number };

/** A column for every day somebody worked somewhere, the fullest days at the heart of each island. */
export function yearFiles(islands: readonly YearIsland[]): { files: YearDay[]; tallest: number } {
  let tallest = 1;
  const files = islands.flatMap((island, i) =>
    island.days.flatMap((count, day): YearDay[] => {
      if (count <= 0) return [];
      tallest = Math.max(tallest, count);
      return [
        {
          id: `${island.name}/${String(day).padStart(4, "0")}`,
          folder: island.name,
          lines: count,
          born: i * 1_000_000 - count,
          day,
        },
      ];
    }),
  );
  return { files, tallest };
}

/** The step of the land ramp a day takes, 3 to 7, by its share of the fullest day. */
export function dayStep(count: number, tallest: number): number {
  const share = count / tallest;
  return share >= 0.55 ? 7 : share >= 0.34 ? 6 : share >= 0.18 ? 5 : share >= 0.08 ? 4 : 3;
}
