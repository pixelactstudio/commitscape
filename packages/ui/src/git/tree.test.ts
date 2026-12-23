import { expect, test } from "vite-plus/test";
import { find } from "./tree";

const paths = [
  "README.md",
  "src/main/java/App.java",
  "src/main/java/util/Log.java",
  "src/test/AppTest.java",
  "src/z.ts",
  "docs/a.md",
  "docs/b.md",
].sort();

test("finding a file by letters in order puts a name match and a start of word first", () => {
  expect(find(paths, "", 5)).toEqual([]);
  const found = find(paths, "app", 5).map((i) => paths[i]);
  expect(found[0]).toBe("src/main/java/App.java");
  expect(found).toContain("src/test/AppTest.java");
  expect(find(paths, "zzz", 5)).toEqual([]);
  expect(find(paths, "ajl", 5).map((i) => paths[i])).toContain("src/main/java/util/Log.java");
});
