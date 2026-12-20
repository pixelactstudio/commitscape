import { expect, test } from "vite-plus/test";
import { sevenKinds, sevenOf } from "./kinds";

test("every Kind folds into one of the seven", () => {
  expect(sevenOf("features")).toBe("feature");
  expect(sevenOf("performance")).toBe("other");
  expect(sevenOf("reverts")).toBe("other");
  expect(sevenOf("CI")).toBe("chore");
  expect(sevenOf("dependencies")).toBe("other");
});

test("the seven come in their order with the folded counts added up", () => {
  const seven = sevenKinds([
    { kind: "fixes", commits: 3 },
    { kind: "performance", commits: 2 },
    { kind: "unclassified", commits: 1 },
  ]);
  expect(seven.map((k) => k.key)).toEqual([
    "feature",
    "fix",
    "refactor",
    "chore",
    "docs",
    "test",
    "other",
  ]);
  expect(seven.find((k) => k.key === "other")?.commits).toBe(3);
  expect(seven.find((k) => k.key === "fix")?.tone).toBe("orange");
});
