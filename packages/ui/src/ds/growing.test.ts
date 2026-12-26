import { describe, expect, test } from "vite-plus/test";
import { rowsUntil } from "./growing";

describe("rowsUntil", () => {
  const room = { top: 1000, height: 4600 };

  test("draws as many rows as reach the place", () => {
    expect(rowsUntil(3300, room, 100)).toBe(50);
    expect(rowsUntil(3301, room, 100)).toBe(51);
  });

  test("draws some at a time however near the place is, and never more than there are", () => {
    expect(rowsUntil(1010, room, 100)).toBe(12);
    expect(rowsUntil(90_000, room, 100)).toBe(100);
    expect(rowsUntil(1010, { top: 1000, height: 230 }, 5)).toBe(5);
  });

  test("counts from above the screen when the reader jumped past the room's top", () => {
    expect(rowsUntil(1000, { top: -1300, height: 4600 }, 100)).toBe(50);
  });

  test("draws the rest when the rows have no height", () => {
    expect(rowsUntil(3000, { top: 0, height: 0 }, 100)).toBe(100);
  });
});
