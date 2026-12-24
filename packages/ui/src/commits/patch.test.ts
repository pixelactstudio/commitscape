import { expect, test } from "vite-plus/test";
import { firstLines, patchRows } from "./patch";

const PATCH = `@@ -118,3 +118,3 @@ export async function flush
 export async function flush() {
-  await all(pending);
+  for (const r of pending) {}
@@ -188,2 +188,2 @@
 close() {
-}
+};
\\ No newline at end of file
`;

test("a patch is numbered on both sides, and what lies between its hunks is counted", () => {
  const rows = patchRows(PATCH);
  expect(rows).toHaveLength(7);
  expect(rows[0]).toEqual({
    type: "line",
    kind: "context",
    old: 118,
    new: 118,
    text: "export async function flush() {",
  });
  expect(rows[1]).toMatchObject({ kind: "removed", old: 119, new: null });
  expect(rows[2]).toMatchObject({ kind: "added", old: null, new: 119 });
  expect(rows[3]).toEqual({ type: "gap", key: "gap-188", lines: 68 });
  expect(rows[4]).toMatchObject({ old: 188, new: 188 });
});

test("a long patch keeps its first lines and says what is folded", () => {
  const long = `@@ -1,0 +1,100 @@\n${Array.from({ length: 100 }, (_, i) => `+${i}`).join("\n")}`;
  const shown = firstLines(patchRows(long), 40);
  expect([shown.rows.length, shown.added, shown.removed, shown.rest]).toEqual([40, 60, 0, 60]);
  expect(firstLines(patchRows(PATCH), 40).rest).toBe(0);
});
