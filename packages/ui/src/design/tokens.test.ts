import { describe, expect, it } from "vite-plus/test";
import { CURVE, DURATION, EASE, MOVE } from "../motion/constants";
import { MOTION, TEXT_STYLES } from "./tokens";
import css from "./tokens.css?raw";
import type from "./type-tokens.css?raw";

const value = (name: string) => css.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1]?.trim();

describe("design tokens", () => {
  it("keep motion timings the same in CSS, TypeScript and the Astryx theme", () => {
    for (const name of ["instant", "exit", "base"] as const)
      expect(value(`duration-${name}`)).toBe(`${Math.round(DURATION[name] * 1000)}ms`);
    for (const name of ["fast", "medium", "slow"])
      expect(value(`duration-${name}`)).toBeUndefined();
    expect(MOTION.fast).toBe(DURATION.fast * 1000);
    expect(MOTION.slow).toBe(DURATION.slow * 1000);
    expect(DURATION.instant).toBeLessThanOrEqual(0.15);
    expect(DURATION.fast).toBeLessThanOrEqual(0.15);
    expect(value("ease-out")).toBe(`cubic-bezier(${EASE.out.join(", ")})`);
  });

  it("give every Figma colour a light and a dark value", () => {
    const colours = [
      ...css.matchAll(
        /\n {2}--((?:surface|line|text|action|data|status|brand)-[a-z0-9-]+):\s*([^;]+);/g,
      ),
    ];
    expect(colours.length).toBeGreaterThan(70);
    for (const [, , v] of colours) expect(v).toMatch(/^(light-dark\(#|var\()/);
  });

  it("give the names the Astryx theme uses as references to the Figma ones", () => {
    for (const name of [
      "color-bg-page",
      "color-text-primary",
      "color-accent-solid",
      "brand",
    ])
      expect(value(name), name).toMatch(/^var\(--/);
    expect(value("color-accent-solid")).toBe("var(--action-fill)");
    expect(value("color-border-focus")).toBe("var(--text-primary)");
  });

  it("keep the Figma text styles the same in CSS and TypeScript, none below 12px", () => {
    for (const [name, t] of Object.entries(TEXT_STYLES)) {
      const block = type.match(new RegExp(`@utility type-${name} \\{([^}]*)\\}`))?.[1] ?? "";
      expect(block, name).toContain(`font-size: ${t.size / 16}rem;`);
      expect(block, name).toContain(`line-height: ${t.leading / 16}rem;`);
      expect(t.size).toBeGreaterThanOrEqual(12);
    }
  });

  it("keep the movement timings the same in CSS and TypeScript", () => {
    for (const [name, s] of Object.entries(MOVE))
      expect(value(`move-${name}`)).toBe(`${s * 1000}ms`);
    for (const [name, c] of Object.entries(CURVE))
      expect(value(`ease-${name}`)).toBe(`cubic-bezier(${c.join(", ")})`);
  });

  it("drop the retired tokens", () => {
    for (const name of ["ink-quiet", "page-wide", "surface-2"]) expect(value(name)).toBeUndefined();
  });
});
