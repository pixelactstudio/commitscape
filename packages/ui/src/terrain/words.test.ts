import { expect, test } from "vite-plus/test";
import { findingOf } from "./words";

test("a folder's name keeps its case, also at the start of the finding", () => {
  expect(findingOf("changes", null, ["react-reconciler", "react-dom"], "in 12 months")).toBe(
    "react-reconciler and react-dom change the most",
  );
  expect(findingOf("changes", null, ["src"], "in 12 months")).toBe("src changes the most");
});
