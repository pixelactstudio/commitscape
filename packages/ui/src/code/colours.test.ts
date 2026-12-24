import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { SLOTS } from "../git/highlight";
import tokens from "../design/tokens.css?raw";

const sheet = readFileSync(join(import.meta.dirname, "../index.css"), "utf8");

const pair = (name: string): [string, string] => {
  const m = new RegExp(`--${name}:\\s*light-dark\\((#[0-9a-f]{6}),\\s*(#[0-9a-f]{6})\\)`).exec(
    tokens,
  );
  if (!m) throw new Error(`no ${name}`);
  return [m[1]!, m[2]!];
};

const luminance = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

const SURFACES = [
  "surface-sheet",
  "surface-sunken",
  "surface-selected",
  "data-added-soft",
  "status-act-soft",
];
const INKS = [
  "syntax-keyword",
  "syntax-string",
  "syntax-number",
  "syntax-function",
  "syntax-type",
  "syntax-tag",
  "syntax-attribute",
  "syntax-property",
  "text-tertiary",
  "text-secondary",
];

describe("the colours of code", () => {
  test("read at least 4.5 to 1 on every surface a line of code stands on, in light and dark", () => {
    for (const ink of INKS)
      for (const surface of SURFACES)
        for (const mode of [0, 1] as const)
          expect(
            contrast(pair(ink)[mode], pair(surface)[mode]),
            `${ink} on ${surface} ${mode ? "dark" : "light"}`,
          ).toBeGreaterThanOrEqual(4.5);
  });

  test("are drawn for every part of a language the highlighter names, apart from plain names", () => {
    for (const slot of SLOTS.filter((s) => s !== "" && s !== "variable"))
      expect(sheet, slot).toMatch(new RegExp(`\\.syn-${slot}\\b`));
  });
});
