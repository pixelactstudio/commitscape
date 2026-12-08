import { describe, expect, test } from "vitest";
import type { Dependency, DepStatus } from "@commitscape/data";
import { countsOf, ecosystemsOf, groupDeps, isFlagged, registriesRead } from "./model";

function dep(name: string, ecosystem: string, status: DepStatus): Dependency {
  return { ecosystem, name, wanted: "^1", resolved: "1.0.0", dev: false, manifests: ["package.json"], latest: "1.0.0", latest_at: null, deprecated: false, repo: null, archived: null, last_commit: null, maintainers: null, bus_factor: null, sampled: false, status };
}

const PACKAGES = [dep("zod", "npm", "healthy"), dep("serde", "cargo", "one_person"), dep("left-pad", "npm", "retired"), dep("anyhow", "cargo", "one_person"), dep("mystery", "python", "unknown"), dep("react", "npm", "one_person"), dep("old", "go", "abandoned")];

const names = (groups: ReturnType<typeof groupDeps>) => groups.map((g) => [g.status, g.packages.map((p) => p.name)]);

describe("grouping dependencies", () => {
  test("groups by status in order, each by ecosystem then name, without empty groups", () => {
    expect(names(groupDeps(PACKAGES, {}))).toEqual([
      ["retired", ["left-pad"]],
      ["abandoned", ["old"]],
      ["one_person", ["anyhow", "serde", "react"]],
      ["healthy", ["zod"]],
      ["unknown", ["mystery"]],
    ]);
  });

  test("flagged keeps retired, abandoned and one person", () => {
    expect(names(groupDeps(PACKAGES, { status: "flagged" })).map(([s]) => s)).toEqual(["retired", "abandoned", "one_person"]);
    expect(PACKAGES.filter(isFlagged)).toHaveLength(5);
  });

  test("an ecosystem filter and a status filter combine", () => {
    expect(names(groupDeps(PACKAGES, { status: "flagged", ecosystem: "npm" }))).toEqual([
      ["retired", ["left-pad"]],
      ["one_person", ["react"]],
    ]);
    expect(names(groupDeps(PACKAGES, { status: "healthy", ecosystem: "cargo" }))).toEqual([]);
    expect(names(groupDeps(PACKAGES, { status: "all", ecosystem: "go" }))).toEqual([["abandoned", ["old"]]]);
  });

  test("ecosystems are listed most used first, and statuses counted", () => {
    expect(ecosystemsOf(PACKAGES)).toEqual([
      { ecosystem: "npm", count: 3 },
      { ecosystem: "cargo", count: 2 },
      { ecosystem: "go", count: 1 },
      { ecosystem: "python", count: 1 },
    ]);
    expect(countsOf(PACKAGES)).toEqual({ retired: 1, abandoned: 1, one_person: 3, quiet: 0, healthy: 1, unknown: 1 });
  });
});

test("registries count as read when any dependency has a registry fact", () => {
  const listed = PACKAGES.map((p) => ({ ...p, latest: null }));
  expect(registriesRead(listed)).toBe(false);
  expect(registriesRead([...listed, { ...dep("x", "npm", "unknown"), latest: null, latest_at: 1 }])).toBe(true);
});
