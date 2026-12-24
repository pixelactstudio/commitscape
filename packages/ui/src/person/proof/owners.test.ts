import { describe, expect, test } from "vite-plus/test";
import { findIn, groupByOwner, isOff, offAfter, type RepositoryRow } from "./owners";

const row = (repo: string, count: number, on = true, priv = false): RepositoryRow => ({
  repo,
  count,
  on,
  private: priv,
});

describe("the repositories of a Proof of Work by owner", () => {
  const rows = [
    row("acme/rocket", 40),
    row("acme/anvil", 12),
    row("acme/idle", 0),
    row("zed/one", 90, true, true),
    row("zed/two", 3, false, true),
    row("solo/tool", 5),
  ];

  test("puts the owner with the most work first, and in each the repositories with work first", () => {
    const groups = groupByOwner(rows);
    expect(groups.map((g) => [g.owner, g.count])).toEqual([
      ["zed", 93],
      ["acme", 52],
      ["solo", 5],
    ]);
    expect(groups[1]!.repositories.map((r) => r.name)).toEqual(["rocket", "anvil", "idle"]);
  });

  test("says how many of an owner's repositories are on, and whether all are private", () => {
    const [zed, acme] = groupByOwner(rows);
    expect(zed).toMatchObject({ on: 1, private: true });
    expect(acme).toMatchObject({ on: 3, private: false });
  });

  test("keeps an owner whose repositories have no work after the ones that have", () => {
    const groups = groupByOwner([row("a/x", 0), row("b/y", 1)]);
    expect(groups.map((g) => g.owner)).toEqual(["b", "a"]);
  });

  test("is quick with six hundred repositories", () => {
    const many = Array.from({ length: 600 }, (_, i) => row(`org${i % 3}/repo-${i}`, i % 7));
    const started = performance.now();
    const groups = groupByOwner(many);
    expect(groups).toHaveLength(3);
    expect(groups.reduce((n, g) => n + g.repositories.length, 0)).toBe(600);
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe("what is left off", () => {
  const all = ["acme/rocket", "acme/anvil", "acme/idle", "zed/one", "zed/two", "solo/tool"];

  test("is read by a repository's name or by its whole owner", () => {
    const off = new Set(["acme/*", "solo/tool"]);
    expect(isOff(off, "ACME/Rocket")).toBe(true);
    expect(isOff(off, "solo/tool")).toBe(true);
    expect(isOff(off, "zed/one")).toBe(false);
  });

  test("an owner all of whose repositories are turned off is one entry", () => {
    expect(offAfter(new Set(), all, ["acme/rocket", "acme/anvil", "acme/idle"], false)).toEqual([
      "acme/*",
    ]);
  });

  test("a single repository of an owner is named, not the owner", () => {
    expect(offAfter(new Set(), all, ["solo/tool"], false)).toEqual(["solo/tool"]);
    expect(offAfter(new Set(), all, ["zed/one"], false)).toEqual(["zed/one"]);
  });

  test("turning one repository on again names the others that stay off", () => {
    expect(offAfter(new Set(["acme/*"]), all, ["acme/anvil"], true)).toEqual([
      "acme/rocket",
      "acme/idle",
    ]);
  });

  test("turning an owner on takes its entry away and leaves the rest as it was", () => {
    expect(
      offAfter(
        new Set(["acme/*", "solo/tool"]),
        all,
        ["acme/rocket", "acme/anvil", "acme/idle"],
        true,
      ),
    ).toEqual(["solo/tool"]);
  });

  test("nothing off is an empty list", () => {
    expect(offAfter(new Set(["zed/one"]), all, ["zed/one"], true)).toEqual([]);
  });
});

describe("finding a repository among the owners", () => {
  const groups = groupByOwner([
    row("acme/rocket", 40),
    row("acme/anvil", 12, false),
    row("zed/rocket-two", 3, true, true),
    row("zed/one", 90, true, true),
  ]);

  test("keeps only the owners with a match, and counts, boxes and lock as of the matches alone", () => {
    const found = findIn(groups, " Rocket ");
    expect(found.map((g) => [g.owner, g.repositories.length, g.count, g.on, g.private])).toEqual([
      ["acme", 1, 40, 1, false],
      ["zed", 1, 3, 1, true],
    ]);
  });

  test("keeps everything for nothing, and nothing for no match", () => {
    expect(findIn(groups, "  ")).toHaveLength(2);
    expect(findIn(groups, "nothing like it")).toEqual([]);
  });
});
