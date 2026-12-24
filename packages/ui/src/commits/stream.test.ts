import { expect, test } from "vite-plus/test";
import { clock, DAY } from "./stream";

test("a commit's time is on its author's clock", () => {
  expect(clock(DAY + 3600, 90)).toBe("02:30");
});
