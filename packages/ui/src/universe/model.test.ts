import { describe, expect, it } from "vite-plus/test";
import { PRESENCE, WEEK_SECONDS } from "@commitscape/data/universe";
import {
  biggestDrop,
  countRows,
  keyOf,
  lifeByMonth,
  momentKind,
  monthAt,
  monthsOf,
  presenceAt,
  rowOf,
} from "./model";

const DAY = 86_400;
const origin = Date.UTC(2024, 0, 10) / 1000;
const week = (t: number) => (t - origin) / WEEK_SECONDS;

describe("months", () => {
  it("lists every calendar month from the first commit's to the newest's", () => {
    const starts = monthsOf(origin, Date.UTC(2024, 3, 2) / 1000);
    expect(starts).toEqual([0, 1, 2, 3].map((m) => Date.UTC(2024, m, 1) / 1000));
    expect(monthAt(starts, Date.UTC(2024, 1, 29) / 1000)).toBe(1);
    expect(monthAt(starts, origin)).toBe(0);
  });
});

describe("lifeByMonth", () => {
  const starts = monthsOf(origin, Date.UTC(2024, 2, 20) / 1000);
  const life = {
    born: Float32Array.from([
      0,
      0,
      week(Date.UTC(2024, 1, 5) / 1000),
      week(Date.UTC(2024, 1, 6) / 1000),
    ]),
    died: Float32Array.from([
      1e7,
      week(Date.UTC(2024, 2, 3) / 1000),
      week(Date.UTC(2024, 2, 4) / 1000),
      1e7,
    ]),
  };

  it("counts the files standing at the end of each month, and what arrived and went", () => {
    const m = lifeByMonth(starts, origin, life, 0, 4);
    expect(m.alive).toEqual([2, 4, 2]);
    expect(m.arrived).toEqual([2, 2, 0]);
    expect(m.deleted).toEqual([0, 0, 2]);
    expect(biggestDrop(m)).toEqual({ month: 2, files: 2 });
  });

  it("keeps to a folder's ranks", () => {
    expect(lifeByMonth(starts, origin, life, 2, 4).alive).toEqual([0, 2, 1]);
  });

  it("has no drop when no month lost files", () => {
    expect(biggestDrop({ alive: [1, 2], arrived: [1, 1], deleted: [0, 0] })).toBeNull();
  });
});

describe("rowOf", () => {
  const files = {
    role: Float32Array.from([0, 1, 2, 5]),
    language: Float32Array.from([0, 3, 8, 9]),
  };
  const frame = {
    colour: Float32Array.from([PRESENCE.yours, PRESENCE.gone, 9, PRESENCE.quiet]),
    touched: Float32Array.from([100, 60, 0, -1e6]),
  };

  it("files a holder by their Presence, or under No one", () => {
    expect([0, 1, 2, 3].map((r) => rowOf("holder", r, files, frame, 104, 5))).toEqual([0, 3, 4, 2]);
  });

  it("puts dependencies with CI and generated files last", () => {
    expect([0, 1, 2, 3].map((r) => rowOf("role", r, files, frame, 104, 5))).toEqual([0, 3, 1, 4]);
  });

  it("buckets the time since a file last changed", () => {
    expect([0, 1, 2, 3].map((r) => rowOf("stale", r, files, frame, 104, 5))).toEqual([0, 1, 3, 3]);
  });

  it("names the four main languages and puts the rest together", () => {
    expect([0, 1, 2, 3].map((r) => rowOf("language", r, files, frame, 104, 5))).toEqual([
      0, 3, 4, 4,
    ]);
    expect(rowOf("language", 1, files, frame, 104, 2)).toBe(2);
    expect(keyOf("language", ["TypeScript", "CSS"]).rows.map((r) => r.label)).toEqual([
      "TypeScript",
      "CSS",
      "The rest",
    ]);
  });
});

describe("countRows", () => {
  it("counts only the files standing at the week", () => {
    const life = { born: Float32Array.from([0, 0, 5]), died: Float32Array.from([1e7, 2, 1e7]) };
    expect(countRows(3, 0, 3, 3, life, (r) => r)).toEqual([1, 0, 0]);
  });
});

describe("presenceAt", () => {
  const t = Date.UTC(2025, 0, 1) / 1000;
  it("reads Active, Quiet and Gone from the last commit", () => {
    expect(presenceAt(t - 30 * DAY, t)).toBe("active");
    expect(presenceAt(t - 200 * DAY, t)).toBe("quiet");
    expect(presenceAt(t - 400 * DAY, t)).toBe("gone");
    expect(presenceAt(null, t)).toBe("gone");
  });
});

describe("momentKind", () => {
  it("knows each Moment by its title", () => {
    expect(
      [
        "First commit",
        "v1.0.0",
        "TypeScript takes over",
        "Busiest day",
        "Biggest clean-up",
        "Ana leaves",
        "Bo joins",
        "Quiet stretch",
        "You join",
      ].map(momentKind),
    ).toEqual([
      "first",
      "release",
      "language",
      "busiest",
      "cleanup",
      "left",
      "joined",
      "quiet",
      "joined",
    ]);
  });
});
