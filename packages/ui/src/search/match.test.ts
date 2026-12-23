import { describe, expect, it } from "vite-plus/test";
import { asked, distance, grouped, lit, nearAndFar } from "./match";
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
