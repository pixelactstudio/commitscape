import { describe, expect, test } from "vite-plus/test";
import { toRoute, screenRoute, toSearch } from "../route";
import { codeLink, codePath, crumbsOf, folderFile, openingFile, repoPathOf } from "./address";
import { ageOf, bytes, lfsOf, stalenessOf } from "./data";
import { plainMarkdown } from "./markdown";
import { entriesOf } from "./entries";
import type { GitTree } from "@commitscape/data";

describe("the Code screen's address", () => {
  test("opens a path on the Code screen, keeping the Window and leaving one screen's state behind", () => {
    const route = toRoute({ screen: "people", window: "1y", id: 4 });
    expect(codeLink(route, "src/a.ts", 12)).toMatchObject({
      screen: "code",
      window: "1y",
      code: "src/a.ts",
      line: 12,
      id: undefined,
    });
    expect(codeLink(route, "").code).toBe("/");
    expect(toSearch(codeLink(route, "src/a.ts"))).toEqual({
      screen: "code",
      window: "1y",
      code: "src/a.ts",
    });
  });

  test("keeps old addresses working: the Code screen's path, and the Code window over another screen", () => {
    expect(toRoute({ screen: "code", path: "crates/core/main.rs", line: "9" })).toEqual({
      screen: "code",
      code: "crates/core/main.rs",
      line: 9,
    });
    expect(toRoute({ screen: "code" })).toEqual({ screen: "code", code: "/" });
    expect(toRoute({ screen: "branches", code: "a.ts", win: "max" })).toEqual({
      screen: "code",
      code: "a.ts",
    });
  });

  test("the panel's Code item opens the top, keeps the path on Code, and other screens leave it", () => {
    const here = toRoute({ screen: "code", code: "a.ts", line: 3, view: "story" });
    expect(screenRoute(toRoute({ screen: "risk" }), "code")).toMatchObject({
      screen: "code",
      code: "/",
    });
    expect(screenRoute(here, "code")).toMatchObject({
      screen: "code",
      code: "a.ts",
      line: 3,
      view: undefined,
    });
    expect(toSearch(screenRoute(here, "people"))).toEqual({ screen: "people" });
  });

  test("reads the path", () => {
    expect(codePath({ code: "/" })).toBe("");
    expect(codePath({ code: "src/" })).toBe("src/");
  });

  test("opens a folder on its read-me, else its first file, else the first file inside it", () => {
    expect(folderFile(["docs/a.md", "docs/README.md", "docs/x/b.md"], "docs/")).toBe(
      "docs/README.md",
    );
    expect(folderFile(["docs/x/b.md", "docs/a.md"], "docs")).toBe("docs/a.md");
    expect(folderFile(["src/x/y/c.ts"], "src/")).toBe("src/x/y/c.ts");
    expect(folderFile(["src/a.ts"], "docs/")).toBeNull();
  });

  test("opens on the read-me at the top, else the first Hotspot, else the first file", () => {
    expect(openingFile(["docs/README.md", "README.md", "src/a.ts"], ["src/a.ts"])).toBe(
      "README.md",
    );
    expect(openingFile(["docs/README.md", "src/a.ts", "src/b.ts"], ["src/b.ts"])).toBe("src/b.ts");
    expect(openingFile(["src/a.ts"], [])).toBe("src/a.ts");
    expect(openingFile([], [])).toBeNull();
  });

  test("names each folder above a path for the breadcrumb", () => {
    expect(crumbsOf("crates/core/main.rs")).toEqual([
      { name: "crates", path: "crates/" },
      { name: "core", path: "crates/core/" },
      { name: "main.rs", path: "crates/core/main.rs" },
    ]);
    expect(crumbsOf("crates/")).toEqual([{ name: "crates", path: "crates/" }]);
  });

  test("makes relative links in a file paths in the repository", () => {
    expect(repoPathOf("docs/README.md", "../src/a.ts#L3")).toBe("src/a.ts");
    expect(repoPathOf("README.md", "./docs/")).toBe("docs/");
    expect(repoPathOf("README.md", "/LICENSE")).toBe("LICENSE");
    expect(repoPathOf("README.md", "https://example.com")).toBeNull();
    expect(repoPathOf("README.md", "#usage")).toBeNull();
    expect(repoPathOf("README.md", "../../x")).toBeNull();
  });
});

describe("what a file says of itself", () => {
  test("tells a Git LFS pointer by its first line", () => {
    const oid = "a".repeat(64);
    expect(
      lfsOf(`version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize 12345\n`),
    ).toEqual({ oid, size: 12345 });
    expect(lfsOf("version 2\n")).toBeNull();
  });

  test("says how long ago a line changed in the fewest letters", () => {
    const now = 1_000_000_000;
    expect([0, 3, 45, 400, 1200].map((d) => ageOf(now - d * 86_400, now))).toEqual([
      "today",
      "3d",
      "1mo",
      "1y",
      "3y",
    ]);
  });

  test("reads a byte count in the unit that reads best", () => {
    expect([512, 2048, 3 * 1024 ** 2].map(bytes)).toEqual(["512 B", "2 KB", "3 MB"]);
  });

  test("puts days since a change in its Staleness bucket", () => {
    expect([3, 10, 60, 200, 900].map(stalenessOf)).toEqual([
      "under a week",
      "under a month",
      "under 3 months",
      "under a year",
      "a year or more",
    ]);
  });

  test("makes the HTML in a README plain Markdown", () => {
    expect(
      plainMarkdown(
        '<p align="center"><img src="logo.png" alt="Logo" width="80"></p>\n<!-- hidden -->\n# Title',
      ),
    ).toBe("![Logo](logo.png)\n\n# Title");
  });
});

describe("a folder on the Code screen", () => {
  const tree = {
    paths: ["src/a/x.ts", "src/a/y.ts", "src/b.ts", "top.md"],
    people: [
      { name: "Ada", login: "ada" },
      { name: "Bo", login: null },
    ],
    lines: [10, 20, 5, null],
    churn: [3, 4, 2, 1],
    last: [100, 200, 50, 10],
    owners: [[0], [0], [1], [1]],
    dirs: [{ path: "src/a/", files: 2, size: 0, commits: 6, last: 200, owners: [0] }],
  } as unknown as GitTree;

  test("lists what is right inside it, with lines, commits, the main owner and its Hotspots", () => {
    const hot = new Map([["src/a/y.ts", 1]]);
    expect(entriesOf(tree, "src/", hot, undefined)).toEqual([
      expect.objectContaining({
        name: "a",
        dir: true,
        lines: 30,
        commits: 6,
        last: 200,
        hot: true,
      }),
      expect.objectContaining({ name: "b.ts", dir: false, lines: 5, commits: 2, hot: false }),
    ]);
    expect(entriesOf(tree, "src/", hot, undefined)[0]?.owner).toEqual({
      person: { name: "Ada", login: "ada" },
      share: null,
    });
    expect(entriesOf(tree, "none/", hot, undefined)).toEqual([]);
  });
});
