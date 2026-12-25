import { expect, test } from "vite-plus/test";
import { longerThan } from "./first-view";

test("tells what is long without reading all of it", () => {
  expect(longerThan({ a: 1, b: ["x", null] }, 100)).toBe(false);
  expect(longerThan("x".repeat(101), 100)).toBe(true);
  let read = 0;
  const rows = Array.from({ length: 1000 }, () => ({
    get n() {
      read++;
      return 1;
    },
  }));
  expect(longerThan(rows, 100)).toBe(true);
  expect(read).toBeLessThan(50);
});
