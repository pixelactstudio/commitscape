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

test("a commit has its own page, and an address with only its hash still opens it", () => {
  const route = to.routeTo(risk, to.commit("abc1234"));
  expect(route).toMatchObject({ screen: "commits", sha: "abc1234", window: "1y" });
  expect(route.rank).toBeUndefined();
  expect(toRoute({ screen: "risk", sha: "abc1234" })).toMatchObject({ screen: "commits" });
  expect(toRoute({ screen: "code", code: "src/", sha: "abc1234" })).toEqual({
    screen: "commits",
    sha: "abc1234",
  });
  expect(toRoute(Object.fromEntries(new URLSearchParams(queryOf(route))))).toMatchObject({
    screen: "commits",
    sha: "abc1234",
  });
});

test("a change of screen leaves the commit and the picked one behind", () => {
  const route = to.routeTo(
    { screen: "commits", sha: "abc1234", peek: "def5678" },
    to.release("v1.0.0"),
  );
  expect(route.sha).toBeUndefined();
  expect(route.peek).toBeUndefined();
  expect(route.tag).toBe("v1.0.0");
});

test("a branch opens its pull request when it has one", () => {
  expect(to.branch(12)).toEqual({ screen: "pulls", pr: 12 });
  expect(to.branch(null)).toEqual({ screen: "branches" });
  expect(to.dep("npm", "react")).toEqual({ screen: "deps", eco: "npm", find: "react" });
});

test("a release's commits open the Commits screen on its tag and base, other filters dropped", () => {
  const route = to.routeTo(risk, to.releaseCommits("v1.1.0", "v1.0.0"));
  expect(route).toMatchObject({ screen: "commits", tag: "v1.1.0", base: "v1.0.0", window: "1y" });
  expect(route.who).toBeUndefined();
  expect(to.routeTo(risk, to.releaseCommits("v2.0.0", null)).base).toBeUndefined();
});
