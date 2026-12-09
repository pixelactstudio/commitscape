import { expect, test } from "vitest";
import { GIT_SCREENS, GROUPS, paramsOf, SCREENS, screensOf, TITLES, UNWINDOWED, windowOf } from "./route";

test("the screens come from their one list, in the sidebar's order", () => {
  expect(SCREENS).toEqual(["overview", "people", "activity", "map", "commits", "risk", "releases", "deps", "vitals", "universe", "code", "branches", "pulls"]);
  expect(GROUPS.map((g) => g.title)).toEqual(["Report", "Explore", "Git"]);
  expect(GIT_SCREENS).toEqual(["code", "branches", "pulls"]);
  expect(screensOf(false)).toEqual(["overview", "people", "activity", "map", "commits", "risk", "releases", "deps", "vitals", "universe"]);
  expect([...UNWINDOWED]).toEqual(["releases", "deps", "vitals", "universe", "code", "branches"]);
  expect(TITLES.pulls).toBe("Pull requests");
});

test("Risk opens on a year unless a Window is chosen or the Report lacks one", () => {
  const meta = { window: "all", windows: ["30d", "90d", "1y", "all"] };
  expect(windowOf({ screen: "risk" }, meta)).toBe("1y");
  expect(windowOf({ screen: "risk", window: "30d" }, meta)).toBe("30d");
  expect(windowOf({ screen: "people" }, meta)).toBe("all");
  expect(windowOf({ screen: "risk" }, { window: "all", windows: ["all"] })).toBe("all");
  expect(paramsOf({ screen: "risk" }, { ...meta, name: "x", anchor: 0, history: "full", lines: "counted", avatars: false }).window).toBe("1y");
});
