import { expect, test } from "vite-plus/test";
import type { PullFile, PullFileNote } from "@commitscape/data";
import { patchRows } from "../commits/patch";
import { anchorsOf, foldOf, textOf, threadsOf } from "./changes";

const file = (over: Partial<PullFile>): PullFile => ({
  path: "src/a.ts",
  old: null,
  status: "modified",
  added: 3,
  removed: 1,
  patch: "@@ -1,2 +1,4 @@\n a\n+b\n+c\n+d\n-e",
  ...over,
});

const note = (id: number, over: Partial<PullFileNote> = {}): PullFileNote => ({
  id,
  replyTo: null,
  path: "src/a.ts",
  line: 2,
  side: "new",
  login: "ada",
  at: `2026-03-0${id}T00:00:00Z`,
  body: "Why?",
  url: "",
  ...over,
});

test("a small file starts open, and a lockfile, a generated file, a large one and one without lines start folded with the reason", () => {
  expect(foldOf(file({}))).toEqual({ folded: false, word: null });
  expect(foldOf(file({ path: "pnpm-lock.yaml" })).word).toBe("A lockfile, folded.");
  expect(foldOf(file({ path: "apps/site/src/routeTree.gen.ts" })).word).toBe(
    "A generated file, folded.",
  );
  expect(foldOf(file({ path: "dist/app.js" })).folded).toBe(true);
  expect(foldOf(file({ added: 500, removed: 20 })).word).toBe("520 lines changed, folded.");
  expect(foldOf(file({ patch: null })).word).toBe(
    "GitHub sends no lines for this file: it is binary or too large.",
  );
  expect(
    foldOf(file({ patch: null, added: 0, removed: 0, status: "renamed", old: "src/b.ts" })).word,
  ).toBe("Renamed from src/b.ts. No line changed.");
});

test("the notes of a file are threads, a first note and the answers to it", () => {
  const all = [
    note(3, { replyTo: 1 }),
    note(1),
    note(2, { line: 9 }),
    note(4, { path: "src/b.ts" }),
    note(5, { replyTo: 99 }),
  ];
  const threads = threadsOf(all, "src/a.ts");
  expect(threads.map((t) => [t.root.id, t.replies.map((r) => r.id)])).toEqual([
    [1, [3]],
    [2, []],
    [5, []],
  ]);
});

test("a thread sits after the row of its line, and one whose line is not in the patch is loose", () => {
  const rows = patchRows("@@ -1,2 +1,4 @@\n a\n+b\n+c\n-e");
  const threads = [
    { root: note(1, { line: 2 }), replies: [] },
    { root: note(2, { line: 2, side: "old" }), replies: [] },
    { root: note(3, { line: 30 }), replies: [] },
    { root: note(4, { line: null }), replies: [] },
  ];
  const placed = anchorsOf(rows, threads);
  expect([...placed.at.entries()].map(([row, list]) => [row, list.map((t) => t.root.id)])).toEqual([
    [1, [1]],
    [3, [2]],
  ]);
  expect(placed.loose.map((t) => t.root.id)).toEqual([3, 4]);
});

test("the lines of a patch are one text, a line to a row", () => {
  const rows = patchRows("@@ -1,2 +1,2 @@\n a\n-b\n+c\n@@ -9,1 +9,1 @@\n z");
  expect(textOf(rows)).toBe("a\nb\nc\nz");
});
