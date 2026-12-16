import { expect, test } from "vite-plus/test";
import { heatLevels } from "./days";

test("heat levels follow the person's own days with work, so a few huge days dim nothing", () => {
  const level = heatLevels([0, 1, 1, 2, 2, 3, 3, 4, 5, 6, 400]);
  expect(level(0)).toBe(0);
  expect(level(1)).toBe(1);
  expect(level(3)).toBe(3);
  expect(level(6)).toBe(5);
  expect(level(400)).toBe(5);
  expect(heatLevels([0, 0])(3)).toBe(5);
});
