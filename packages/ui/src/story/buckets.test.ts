import { describe, expect, it } from "vite-plus/test";
import { bucketed } from "./buckets";

const at = (y: number, m: number, d: number) => Date.UTC(y, m, d) / 1000;

describe("bucketed", () => {
  it("groups weeks into the month their start falls in", () => {
    const weeks = [at(2024, 0, 29), at(2024, 1, 5), at(2024, 1, 26), at(2024, 2, 4)].map(
      (start) => ({
        start,
      }),
    );
    const out = bucketed(weeks, "month");
    expect(out.map((b) => [b.start, b.from, b.to])).toEqual([
      [at(2024, 0, 1), 0, 0],
      [at(2024, 1, 1), 1, 2],
      [at(2024, 2, 1), 3, 3],
    ]);
  });

  it("groups months into quarters", () => {
    const months = [0, 1, 2, 3, 4].map((m) => ({ start: at(2023, m + 1, 1) }));
    const out = bucketed(months, "quarter");
    expect(out.map((b) => [b.start, b.items.length])).toEqual([
      [at(2023, 0, 1), 2],
      [at(2023, 3, 1), 3],
    ]);
  });
});
