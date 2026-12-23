import { describe, expect, it } from "vite-plus/test";
import { choiceGroups, shownChoices, type Choosable } from "./chooseGroups";

const repo = (id: string, extra: Partial<Choosable> = {}): Choosable => {
  const [owner = "", name = ""] = id.split("/");
  return {
    id,
    owner,
    name,
    account: owner,
    installed: false,
    state: "ready",
    progress: null,
    days: null,
    yours: null,
    commits: null,
    yourCommits: null,
    followed: false,
    ...extra,
  };
};

const ALL = [
  repo("maya/site", { yourCommits: 9 }),
  repo("northwind/atlas", { installed: true, yourCommits: 612 }),
  repo("northwind/cloud", { installed: true, yourCommits: 0 }),
  repo("lumen-ui/lumen", { yourCommits: 32 }),
  repo("northwind/old", { installed: true, state: "gone" }),
];

describe("what Home can follow", () => {
  it("puts accounts first, then one's own, then the rest, and leaves out what is gone", () => {
    const groups = choiceGroups(ALL, "Maya");
    expect(groups.map((g) => g.title)).toEqual(["northwind", "Your own", "Elsewhere"]);
    expect(groups[0]!.note).toBe("you worked in 1 of its repositories");
    expect(groups[0]!.repositories.map((r) => r.name)).toEqual(["atlas", "cloud"]);
  });

  it("never hides a chosen row", () => {
    const groups = choiceGroups(ALL, "maya");
    const { groups: shown, hidden } = shownChoices(groups, new Set(["lumen-ui/lumen"]), 1);
    expect(hidden).toBe(2);
    expect(shown.flatMap((g) => g.repositories.map((r) => r.id))).toEqual([
      "northwind/atlas",
      "lumen-ui/lumen",
    ]);
  });
});
