import { describe, expect, test } from "vite-plus/test";
import { agePeriods, MONTHS_MOST } from "./ages";

const month = (year: number, i: number) => Date.UTC(year, i, 1) / 1000;

describe("the periods the age of the code is told in", () => {
  test("by the year when the answer holds no months", () => {
    const p = agePeriods({ years: [2019, 2020], months: [], month_lines: [] });
    expect(p.step).toBe("year");
    expect(p.labels).toEqual(["2019", "2020"]);
    expect(p.lines({ lines: [4, 5], month_lines: [] })).toEqual([4, 5]);
  });

  test("by the year for an answer from before months, which has none of them", () => {
    const old = { years: [2026] } as Parameters<typeof agePeriods>[0];
    expect(agePeriods(old).step).toBe("year");
  });

  test("by the month up to eighteen of them, the year written where it begins and at each January", () => {
    const months = [month(2025, 10), month(2025, 11), month(2026, 0), month(2026, 1)];
    const p = agePeriods({ years: [2025, 2026], months, month_lines: [1, 2, 3, 4] });
    expect(p.step).toBe("month");
    expect(p.labels).toEqual(["November 2025", "December 2025", "January 2026", "February 2026"]);
    expect(p.axis).toEqual(["Nov 2025", "Dec", "Jan 2026", "Feb"]);
    expect(p.lines({ lines: [], month_lines: [1, 2, 3, 4] })).toEqual([1, 2, 3, 4]);
  });

  test("by the quarter past eighteen months, a part quarter at each end counted as it is", () => {
    const months = Array.from({ length: MONTHS_MOST + 2 }, (_, i) => month(2025, 1 + i));
    const month_lines = months.map(() => 1);
    const p = agePeriods({ years: [2025, 2026], months, month_lines });
    expect(p.step).toBe("quarter");
    expect(p.labels[0]).toBe("January to March 2025");
    expect(p.labels.at(-1)).toBe("July to September 2026");
    expect(p.axis).toEqual(["Q1 2025", "Q2", "Q3", "Q4", "Q1 2026", "Q2", "Q3"]);
    expect(p.lines({ lines: [], month_lines })).toEqual([2, 3, 3, 3, 3, 3, 3]);
  });
});
