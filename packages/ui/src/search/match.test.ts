import { describe, expect, it } from "vite-plus/test";
import { asked, distance, grouped, holdAbove, lit, named, nearAndFar } from "./match";
import type { SearchHit, SearchKindId } from "./model";

const hit = (id: string, kind: SearchKindId, title: string, near = false): SearchHit => ({
  id,
  kind,
  title,
  near,
});

describe("asked", () => {
  it("reads the mark in front as the kind", () => {
    expect(asked("#28", null)).toEqual({ q: "28", kind: "pull" });
    expect(asked("@jo", null)).toEqual({ q: "jo", kind: "person" });
    expect(asked(" load ", "file")).toEqual({ q: "load", kind: "file" });
  });
});

describe("distance", () => {
  it("ranks the name itself, its start, a word of it, inside it", () => {
    expect(
      ["load", "loaders.ts", "split-loaders", "download", "x"].map((t) => distance(t, "load")),
    ).toEqual([0, 1, 2, 3, 4]);
    expect(lit("Split loaders", "load")).toEqual(["Split ", "load", "ers"]);
    expect(lit("x", "load")).toBeNull();
  });
});

describe("grouped", () => {
  const hits = [
    hit("p", "pull", "Show the loader"),
    hit("f", "file", "loaders.ts", true),
    hit("f", "file", "loaders.ts"),
    hit("b", "branch", "split-loaders"),
  ];

  it("puts the closest name first and lists a thing once", () => {
    const groups = grouped(hits, "load", null);
    expect(groups.map((g) => g.label)).toEqual(["Files and folders", "Pull requests", "Branches"]);
    expect(groups[0]?.hits).toHaveLength(1);
  });

  it("puts a repository, page or person called what was typed before everything", () => {
    const groups = grouped(
      [
        hit("file:hexyl.rs", "file", "hexyl.rs"),
        hit("repo:sharkdp/hexyl", "github", "sharkdp/hexyl"),
        hit("page:/risk", "page", "Risk"),
      ],
      "hexyl",
      null,
    );
    expect(groups.map((g) => g.label)).toEqual(["Best match", "Files and folders", "Go to"]);
    expect(named(hit("page:/risk", "page", "Risk"), "risk")).toBe(0);
    expect(named(hit("person:ada", "person", "Ada Byron"), "ada")).toBe(0);
    expect(named(hit("file:risk", "file", "risk"), "risk")).toBe(9);
  });

  it("leaves what was down to the chosen line as it was when more comes", () => {
    const early = grouped([hit("a", "file", "load"), hit("b", "file", "loads")], "load", null);
    const late = grouped(
      [
        hit("z", "pull", "load"),
        hit("c", "file", "load"),
        hit("a", "file", "load"),
        hit("b", "file", "loads"),
      ],
      "load",
      null,
    );
    expect(holdAbove(early, late, "a").flatMap((g) => g.hits.map((h) => h.id))).toEqual([
      "a",
      "c",
      "b",
      "z",
    ]);
  });

  it("keeps one kind, in the groups its hits name", () => {
    const pulls = grouped([{ ...hit("o", "pull", "#2"), group: "Open" }, ...hits], "", "pull");
    expect(pulls.map((g) => g.label)).toEqual(["Open", "Pull requests"]);
  });

  it("never cuts the way to look further", () => {
    const commits = Array.from({ length: 6 }, (_, i) => hit(`c${i}`, "commit", `c${i}`));
    const [group] = grouped(
      [...commits, { ...hit("all", "commit", "Commits that mention"), far: 5 }],
      "zz",
      null,
    );
    expect(group?.hits.map((h) => h.id)).toEqual(["c0", "c1", "c2", "c3", "c4", "all"]);
    expect(group?.note).toBe("and 1 more. Type on to narrow them");
  });

  it("says when there is more", () => {
    const many = Array.from({ length: 7 }, (_, i) => hit(`f${i}`, "file", `a${i}`));
    expect(grouped(many, "a", null)[0]?.note).toBe("and 2 more. Type on to narrow them");
  });

  it("splits a phone's list into here and elsewhere", () => {
    const [near, far] = nearAndFar(grouped(hits, "load", null), "atlas");
    expect(near?.label).toBe("In atlas");
    expect(far?.label).toBe("Elsewhere");
  });
});
