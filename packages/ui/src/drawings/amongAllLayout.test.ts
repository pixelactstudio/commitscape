import { describe, expect, test } from "vite-plus/test";
import { layoutAmongAll } from "./amongAllLayout";

describe("layoutAmongAll", () => {
  test("draws months without commits at zero, in one unbroken line", () => {
    const counts = [4, 0, 0, 0, 0, 6, 0, 0, 0, 2];
    const { allLine, mineLine } = layoutAmongAll(counts, counts, { width: 300, height: 100 });
    for (const line of [allLine, mineLine]) expect(line.match(/M/g)).toHaveLength(1);
    expect(allLine).toMatch(/h33\.3.*h66\.7/);
  });
});
