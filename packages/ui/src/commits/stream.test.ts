import { expect, test } from "vite-plus/test";
import { clock, DAY, kindOf } from "./stream";

test("a release names a Commit Kind and a commit's time is on its author's clock", () => {
  expect(kindOf("fixes").label).toBe("Fix");
  expect(kindOf(undefined).label).toBe("Other");
  expect(clock(DAY + 3600, 90)).toBe("02:30");
});
