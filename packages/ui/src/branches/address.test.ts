import { expect, test } from "vite-plus/test";
import { queryOf, toRoute } from "../route";
import * as to from "../to";

const NAMES = [
  "t3/e2e-mac-52977-6-race",
  "fix/#12 and 100%",
  "a b/c%2Fd",
  "feat/ünï/x",
  "release/1.0?x=1&y=2",
  "123",
  "true",
];

test("a branch name with a slash, a hash, a percent sign, spaces or a plain number survives the address", () => {
  for (const name of NAMES) {
    const query = queryOf({ screen: "branches", ...to.branchPage(name) });
    const back = toRoute(Object.fromEntries(new URLSearchParams(query)));
    expect(back.screen).toBe("branches");
    expect(back.branch).toBe(name);
  }
});

test("the page of a branch is the Branches screen with the name", () => {
  expect(to.branchPage("x/y")).toEqual({ screen: "branches", branch: "x/y" });
});

test("what a group of branches filters by survives the address", () => {
  const query = queryOf({ screen: "branches", author: "maria-rcks", state: "flight" });
  const back = toRoute(Object.fromEntries(new URLSearchParams(query)));
  expect(back.author).toBe("maria-rcks");
  expect(back.state).toBe("flight");
});
