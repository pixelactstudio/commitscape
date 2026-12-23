import jsQR from "jsqr";
import { describe, expect, test } from "vite-plus/test";
import { qrModules } from "./qr";

const SCALE = 4;
const QUIET = 4;

function read(modules: boolean[][]): string | null {
  const side = (modules.length + QUIET * 2) * SCALE;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const dark = modules[Math.floor(y / SCALE) - QUIET]?.[Math.floor(x / SCALE) - QUIET];
      if (!dark) continue;
      pixels.set([0, 0, 0, 255], (y * side + x) * 4);
    }
  return jsQR(pixels, side, side)?.data ?? null;
}

describe("qrModules", () => {
  test.each([
    "https://commitscape.com/u/a",
    "https://commitscape.com/u/mayachen/copy/Vb3kq1zXoA9pR2sT5uW7yQ",
    `https://commitscape.com/u/${"abcdefghij".repeat(3)}-person123/copy/${"x".repeat(22)}`,
    `http://self-hosted.example.internal:8080/u/x/copy/${"q".repeat(150)}`,
    `https://example.com/?q=${"z".repeat(600)}`,
    `https://example.com/?q=${"n".repeat(1500)}`,
  ])("is read back by a decoder: %s", (text) => {
    expect(read(qrModules(text))).toBe(text);
  });

  test("is square, with three finder squares, and grows with what it holds", () => {
    const small = qrModules("https://commitscape.com/u/a");
    expect(small.every((row) => row.length === small.length)).toBe(true);
    for (const [x, y] of [
      [3, 3],
      [small.length - 4, 3],
      [3, small.length - 4],
    ])
      expect(small[y!]![x!]).toBe(true);
    expect(qrModules("x".repeat(200)).length).toBeGreaterThan(small.length);
  });

  test("refuses what no QR code can hold", () => {
    expect(() => qrModules("x".repeat(3000))).toThrow("Too long");
  });
});
