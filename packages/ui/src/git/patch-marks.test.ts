import { describe, expect, test } from "vite-plus/test";
import { patchRows } from "../commits/patch";
import { textOfPatch } from "./useMarkedPatch";

describe("the lines of a patch, as one text to colour", () => {
  test("keeps a line to a row and leaves the gaps out", () => {
    const rows = patchRows(
      ["@@ -1,2 +1,2 @@", " const a = 1;", "-let b;", "+let c;", "@@ -10 +10 @@", " end"].join(
        "\n",
      ),
    );
    const { text, at } = textOfPatch(rows);
    expect(text).toBe("const a = 1;\nlet b;\nlet c;\nend");
    expect(rows.map((r) => r.type)).toEqual(["line", "line", "line", "gap", "line"]);
    expect(at).toEqual([0, 1, 2, -1, 3]);
  });
});
