import { expect, test } from "vitest";
import { GIT_SCREENS, GROUPS, SCREENS, screensOf, TITLES, UNWINDOWED } from "./route";

test("the screens come from their one list, in the sidebar's order", () => {
  expect(SCREENS).toEqual(["overview", "people", "activity", "map", "commits", "universe", "code", "branches", "pulls"]);
  expect(GROUPS.map((g) => g.title)).toEqual(["Report", "Explore", "Git"]);
  expect(GIT_SCREENS).toEqual(["code", "branches", "pulls"]);
  expect(screensOf(false)).toEqual(["overview", "people", "activity", "map", "commits", "universe"]);
  expect([...UNWINDOWED]).toEqual(["universe", "code", "branches"]);
  expect(TITLES.pulls).toBe("Pull requests");
});
