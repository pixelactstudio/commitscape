import { expect, test } from "vite-plus/test";
import { queryOf, toRoute, type Route } from "./route";
import * as to from "./to";

const risk: Route = {
  screen: "risk",
  window: "1y",
  folder: "src/",
  rank: "complexity",
  lens: "owners",
  who: 3,
};

test("a target keeps the Window and Focus and drops the old screen's params", () => {
  const route = to.routeTo(risk, to.person(4));
  expect(route.screen).toBe("people");
  expect(route.id).toBe(4);
  expect(route.window).toBe("1y");
  expect(route.folder).toBe("src/");
  expect(route.rank).toBeUndefined();
  expect(route.lens).toBeUndefined();
  expect(route.who).toBeUndefined();
});

test("a folder opens on the Code screen with a trailing slash", () => {
  expect(to.routeTo(risk, to.folder("src/ui")).code).toBe("src/ui/");
  expect(to.routeTo(risk, to.folder("")).code).toBe("/");
  expect(to.routeTo(risk, to.file("src/a.ts", 9))).toMatchObject({ code: "src/a.ts", line: 9 });
});

test("a person's commits, pull requests and reviews", () => {
  expect(to.personCommits(7)).toMatchObject({ screen: "commits", who: 7, merges: "out" });
  expect(to.pullsBy("ada")).toMatchObject({ screen: "pulls", author: "ada" });
  expect(to.reviewedBy("ada")).toMatchObject({ screen: "pulls", reviewer: "ada" });
});

test("a commit opens over the screen on view, and its address reads back", () => {
  const route = to.routeTo(risk, to.commit("abc1234"));
  expect(route).toMatchObject({ screen: "risk", rank: "complexity", sha: "abc1234" });
  expect(toRoute(Object.fromEntries(new URLSearchParams(queryOf(route))))).toMatchObject({
    screen: "risk",
    sha: "abc1234",
    window: "1y",
  });
});

test("a commit's sheet closes on a change of screen", () => {
  const route = to.routeTo({ screen: "commits", sha: "abc1234" }, to.release("v1.0.0"));
  expect(route.sha).toBeUndefined();
  expect(route.tag).toBe("v1.0.0");
});

test("a branch opens its pull request when it has one", () => {
  expect(to.branch(12)).toEqual({ screen: "pulls", pr: 12 });
  expect(to.branch(null)).toEqual({ screen: "branches" });
  expect(to.dep("npm", "react")).toEqual({ screen: "deps", eco: "npm", find: "react" });
});
