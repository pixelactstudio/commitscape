import { expect, test } from "vite-plus/test";
import {
  GIT_SCREENS,
  GROUPS,
  focusOf,
  paramsOf,
  SCREENS,
  screensOf,
  TITLES,
  UNWINDOWED,
  windowOf,
} from "./route";

test("the screens come from their one list, in the sidebar's order", () => {
  expect(SCREENS).toEqual([
    "overview",
    "activity",
    "people",
    "universe",
    "commits",
    "pulls",
    "issues",
    "branches",
    "releases",
    "digest",
    "code",
    "risk",
    "deps",
    "vitals",
  ]);
  expect(GROUPS.map((g) => g.title)).toEqual(["The story", "The work", "The code"]);
  expect(GIT_SCREENS).toEqual(["pulls", "issues", "branches", "digest", "code"]);
  expect(screensOf(false)).toEqual([
    "overview",
    "activity",
    "people",
    "universe",
    "commits",
    "releases",
    "risk",
    "deps",
    "vitals",
  ]);
  expect([...UNWINDOWED]).toEqual([
    "universe",
    "branches",
    "releases",
    "digest",
    "code",
    "deps",
    "vitals",
  ]);
  expect(TITLES.pulls).toBe("Pull requests");
});

test("Risk opens on a year unless a Window is chosen or the Report lacks one", () => {
  const meta = { window: "all", windows: ["30d", "90d", "1y", "all"] };
  expect(windowOf({ screen: "risk" }, meta)).toBe("1y");
  expect(windowOf({ screen: "risk", window: "30d" }, meta)).toBe("30d");
  expect(windowOf({ screen: "people" }, meta)).toBe("all");
  expect(windowOf({ screen: "risk" }, { window: "all", windows: ["all"] })).toBe("all");
  expect(
    paramsOf(
      { screen: "risk" },
      { ...meta, name: "x", anchor: 0, history: "full", lines: "counted", avatars: false },
    ).window,
  ).toBe("1y");
});

test("the Focus is read from the address and never sent with an answer", () => {
  const meta = {
    window: "all",
    windows: ["all"],
    name: "x",
    anchor: 0,
    history: "full",
    lines: "counted",
    avatars: false,
  };
  expect(paramsOf({ screen: "risk", folder: "src", person: 3 }, meta)).toEqual({ window: "all" });
  expect(focusOf({ folder: "src" })).toEqual({ folder: "src/" });
  expect(focusOf({ folder: "src/", person: 3 })).toEqual({ folder: "src/", person: 3 });
  expect(focusOf({ folder: "/" })).toEqual({});
});
