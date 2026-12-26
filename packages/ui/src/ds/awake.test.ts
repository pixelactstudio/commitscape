import { expect, test } from "vite-plus/test";
import { isSign } from "./awake";

test("a pointer that moved, a press and a key are signs of somebody, a pointer that moved by nothing is not", () => {
  expect(isSign({ type: "pointermove", movementX: 0, movementY: 0 })).toBe(false);
  expect(isSign({ type: "pointermove", movementX: 0, movementY: -1 })).toBe(true);
  expect(isSign({ type: "pointerdown", movementX: 0, movementY: 0 })).toBe(true);
  expect(isSign({ type: "keydown" })).toBe(true);
});
