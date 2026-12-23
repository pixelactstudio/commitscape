import { describe, expect, test } from "vitest";
import type { Ages } from "@commitscape/data";
import { ageModel, ageNote, ageTitle } from "./age";

const base: Ages = {
  by: "lines",
  at: 0,
  place: "",
  years: [2019, 2020, 2021],
  total: 100,
  before_year: 70,
  median_days: 900,
  lines: [40, 30, 30],
  months: [],
  month_lines: [],
  folders: [
    {
      path: "apps/server/",
      total: 60,
      before_year: 50,
      median_days: 1200,
      lines: [30, 20, 10],
      month_lines: [],
    },
    { path: "docs/", total: 0, before_year: 0, median_days: null, lines: [0, 0, 0], month_lines: [] },
  ],
  more: { folders: 4, total: 40, before_year: 20, median_days: 400, lines: [10, 10, 20], month_lines: [] },
};

describe("the age of the code", () => {
  test("by the year, with folders that hold no lines left out and the rest in the last row", () => {
    const m = ageModel(base);
    expect(m.step).toBe("year");
    expect(m.labels).toEqual(["2019", "2020", "2021"]);
    expect(m.places.map((p) => p.name)).toEqual(["apps/server", "4 more"]);
    expect(m.places[0]).toMatchObject({ before: 50, middle: 1200, lines: [30, 20, 10] });
  });

  test("month by month when the answer holds months", () => {
    const start = Date.UTC(2026, 0, 1) / 1000;
    const next = Date.UTC(2026, 1, 1) / 1000;
    const m = ageModel({
      ...base,
      months: [start, next],
      month_lines: [60, 40],
      folders: [{ ...base.folders[0]!, month_lines: [35, 25] }],
      more: null,
    });
    expect(m.step).toBe("month");
    expect(m.labels).toEqual(["January 2026", "February 2026"]);
    expect(m.axis).toEqual(["Jan 2026", "Feb"]);
    expect(m.whole).toEqual([60, 40]);
    expect(m.places[0]!.lines).toEqual([35, 25]);
  });

  test("an answer from before the months and the middle line still draws by the year", () => {
    const old = { ...base } as Partial<Ages>;
    delete old.months;
    delete old.month_lines;
    delete old.median_days;
    const m = ageModel(old as Ages);
    expect(m.step).toBe("year");
    expect(m.middle).toBeNull();
  });

  test("in a repository younger than a year no line is called older than a year", () => {
    const m = ageModel(base, base.at - 200 * 86_400);
    expect(m.before).toBe(0);
    expect(m.places.every((p) => p.before === 0)).toBe(true);
    expect(ageTitle(m)).toBe("Half of the code was written in the last 2.5 years");
  });

  test("the title says what is old, or how new half of it is", () => {
    expect(ageTitle(ageModel(base))).toBe("70% of the code is more than a year old");
    expect(ageTitle(ageModel({ ...base, before_year: 20 }))).toBe(
      "Half of the code was written in the last 2.5 years",
    );
    expect(ageTitle(ageModel({ ...base, before_year: 0, median_days: 120 }))).toBe(
      "Half of the code was written in the last 4 months",
    );
    expect(ageTitle(ageModel({ ...base, before_year: 100 }))).toBe(
      "All of the code is more than a year old",
    );
    expect(ageTitle(ageModel({ ...base, total: 0 }))).toBe("How old the code is");
    expect(ageTitle(ageModel({ ...base, before_year: 0, median_days: null }))).toBe(
      "None of the code is more than a year old",
    );
  });

  test("the note says the share older than a year when the title does not", () => {
    expect(ageNote(ageModel({ ...base, before_year: 20 }))).toContain("20% is more than a year old");
    expect(ageNote(ageModel(base))).not.toContain("% is more");
  });
});
