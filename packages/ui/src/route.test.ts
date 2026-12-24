import { expect, test } from "vite-plus/test";
import {
  activityAsked,
  datesOf,
  focusOf,
  folderRequests,
  GIT_SCREENS,
  GROUPS,
  otherRequests,
  paramsOf,
  primaryRequest,
  SCREENS,
  screensOf,
  TITLES,
  toRoute,
  UNWINDOWED,
  windowOf,
} from "./route";

test("the screens come from their one list, in the sidebar's order", () => {
  expect(SCREENS).toEqual([
    "overview",
    "universe",
    "people",
    "activity",
    "pulls",
    "commits",
    "branches",
    "releases",
    "issues",
    "digest",
    "code",
    "risk",
    "deps",
    "vitals",
  ]);
  expect(GROUPS.map((g) => g.title)).toEqual(["Story", "Work", "Code"]);
  expect(GROUPS.flatMap((g) => g.screens)).toEqual(
    SCREENS.filter((s) => s !== "issues" && s !== "digest"),
  );
  expect(GIT_SCREENS).toEqual(["pulls", "branches", "issues", "digest", "code"]);
  expect(screensOf(false)).toEqual([
    "overview",
    "universe",
    "people",
    "activity",
    "commits",
    "releases",
    "risk",
    "deps",
    "vitals",
  ]);
  expect([...UNWINDOWED]).toEqual(["commits", "branches", "releases", "digest", "deps", "vitals"]);
  expect(TITLES.pulls).toBe("Pull requests");
});

test("Risk opens on a year unless a Window is chosen or the Report lacks one", () => {
  const meta = { window: "all", windows: ["30d", "90d", "1y", "all"] };
  expect(windowOf({ screen: "code" }, meta)).toBe("1y");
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

test("Activity asks for the person the Focus names, and only Activity", () => {
  expect(activityAsked({ person: 3 }, { window: "1y" })).toEqual({ window: "1y", person: 3 });
  expect(activityAsked({}, { window: "1y" })).toEqual({ window: "1y" });
});

test("a chart's selection becomes whole days in the address, in either order", () => {
  const day = 86_400;
  expect(datesOf({ from: 20 * day + 5000, to: 10 * day + 7 })).toEqual({
    from: 10,
    to: 20,
    window: undefined,
  });
  expect(datesOf(null)).toEqual({ from: undefined, to: undefined });
});

test("the lands of Risk and of a person are asked for with the page", () => {
  const params = { window: "1y" };
  const paths = (search: Record<string, unknown>) =>
    otherRequests(toRoute(search), params).map(([a]) =>
      typeof a === "string" ? a : `${a.path} ${a.name}`,
    );
  expect(paths({ screen: "risk" })).toEqual(["/api/falls", "/api/land", "/api/risk"]);
  expect(paths({ screen: "people", id: 3 })).toEqual([
    "/api/crowd names",
    "/api/land",
    "/api/falls",
  ]);
  expect(paths({ screen: "people" })).toEqual(["/api/outline"]);
});

test("the Files screen asks for the facts of every folder its address opens, outermost first", () => {
  const params = { window: "1y" };
  const asked = (search: Record<string, unknown>, reader: number | null) =>
    folderRequests(toRoute(search), params, reader);
  expect(asked({ screen: "code", code: "packages/ui/" }, 7)).toEqual([
    ["/api/folder", { window: "1y", path: "", id: 7 }],
    ["/api/folder", { window: "1y", path: "packages/", id: 7 }],
    ["/api/folder", { window: "1y", path: "packages/ui/", id: 7 }],
  ]);
  expect(asked({ screen: "code", code: "src/" }, null)).toEqual([
    ["/api/folder", { window: "1y", path: "" }],
    ["/api/folder", { window: "1y", path: "src/" }],
  ]);
  expect(asked({ screen: "code", code: "/" }, null)).toEqual([
    ["/api/folder", { window: "1y", path: "" }],
  ]);
  expect(asked({ screen: "code", code: "src/app.ts" }, null)).toEqual([]);
  expect(asked({ screen: "people" }, null)).toEqual([]);
});

test("Dependencies and Vitals ask for every answer they are drawn from together", () => {
  expect(primaryRequest({ screen: "deps" }, {})).toEqual(["/api/deps", {}]);
  const vitals = [
    primaryRequest({ screen: "vitals" }, {})?.[0],
    ...otherRequests({ screen: "vitals" }, {}).map(([path]) => path),
  ];
  expect(vitals).toEqual(["/api/vitals", "/api/signs", "/api/signals", "/api/responses"]);
});
