import { expect, test } from "vite-plus/test";
import { branchStateOf, heldBy, keptBack } from "./git";

const DAY = 86_400;
const read = { default: "main", pullsRead: true };

test("a branch people still need is never offered for deletion", () => {
  const kept = (name: string, over: object = {}) => keptBack({ name, ...over }, read);
  expect(kept("main")).toBe("default");
  expect(kept("topic", { openPull: true })).toBe("open-pull");
  expect(
    kept("topic", { pull: { number: 1, state: "OPEN", title: "A", mergedAt: null } }),
  ).toBe("open-pull");
  expect(kept("v2-api", { pulledInto: true })).toBe("base");
  for (const name of [
    "master",
    "develop",
    "dev",
    "staging",
    "Production",
    "release/2.1",
    "release-1.4",
    "releases/next",
    "gh-pages",
    "1.x",
    "v3",
  ])
    expect([name, kept(name)]).toEqual([name, "long-lived"]);
  for (const name of [
    "release-please--branches--main",
    "renovate/react-19.x",
    "dependabot/npm_and_yarn/vite-7",
    "changeset-release/main",
  ])
    expect([name, kept(name)]).toEqual([name, "bot"]);
  for (const name of ["side", "feat/login", "dev-tools", "release-notes", "fix/main-menu"])
    expect([name, kept(name)]).toEqual([name, null]);
});

test("while pull requests are not all read, nothing is offered for deletion", () => {
  expect(keptBack({ name: "side" }, { default: "main" })).toBe("unread");
  expect(keptBack({ name: "dev" }, { default: "main" })).toBe("long-lived");
});

test("an open pull request keeps a branch out of abandoned only while something moved", () => {
  const now = 1000 * DAY;
  const open = (updatedAt: number) => ({
    number: 69,
    state: "OPEN",
    title: "A",
    mergedAt: null,
    updatedAt,
  });
  const of = (age: number, pull: ReturnType<typeof open> | null) =>
    branchStateOf({ merged: false, at: now - age * DAY, pull }, now);
  expect(of(247, open(now - 247 * DAY))).toBe("abandoned");
  expect(of(247, open(now - 2 * DAY))).toBe("flight");
  expect(of(60, open(now - 60 * DAY))).toBe("flight");
  expect(of(60, null)).toBe("waiting");
  expect(of(3, null)).toBe("flight");
});

test("a commit two branches share is counted once", () => {
  const sets = {
    names: ["a", "b", "c"],
    sets: [
      { commits: 5, in: [0, 1] },
      { commits: 2, in: [1] },
      { commits: 3, in: [2] },
    ],
  };
  expect(heldBy(sets, ["a", "b"])).toBe(7);
  expect(heldBy(sets, ["a", "b", "c"])).toBe(10);
  expect(heldBy(sets, ["a", "elsewhere"])).toBeNull();
});
