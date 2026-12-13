import { describe, expect, it } from "vite-plus/test";
import { DURATION, EASE, FRAME, MOTION, RADIUS, SPACE, TYPE, Z } from "./tokens";
import css from "./tokens.css?raw";

const value = (name: string) => css.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1]?.trim();
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

describe("design tokens", () => {
  it("keep the type scale the same in CSS and TypeScript, with unitless line heights", () => {
    for (const [name, t] of Object.entries(TYPE)) {
      expect(value(`type-${name}`)).toBe(`${t.size / 16}rem`);
      expect(value(`type-${name}-leading`)).toBe(String(t.leading));
    }
  });

  it("never set text below 12px", () => {
    for (const t of Object.values(TYPE)) expect(t.size).toBeGreaterThanOrEqual(12);
  });

  it("keep spacing, radii, layers and chrome the same in CSS and TypeScript", () => {
    for (const [name, px] of Object.entries(SPACE))
      expect(value(`space-${kebab(name)}`)).toBe(`${px / 16}rem`);
    for (const [name, px] of Object.entries(RADIUS))
      expect(value(`radius-${name}`)).toBe(`${px}px`);
    for (const [name, z] of Object.entries(Z)) expect(value(`z-${name}`)).toBe(`${z}`);
    expect(value("page")).toBe(`${FRAME.page}rem`);
    expect(value("page-narrow")).toBe(`${FRAME.pageNarrow}rem`);
    expect(value("content")).toBe(`${FRAME.content}rem`);
    expect(value("header-height")).toBe(`${FRAME.header}rem`);
    expect(value("sidebar-width")).toBe(`${FRAME.sidebar}rem`);
    expect(value("repo-bar-height")).toBe(`${FRAME.repoBar}rem`);
    expect(value("screen-header-height")).toBe(`${FRAME.screenHeader}rem`);
  });

  it("keep motion timings the same in CSS, TypeScript and the Astryx theme", () => {
    for (const name of ["instant", "exit", "base", "reveal", "scene"] as const)
      expect(value(`duration-${name}`)).toBe(`${Math.round(DURATION[name] * 1000)}ms`);
    for (const name of ["fast", "medium", "slow"])
      expect(value(`duration-${name}`)).toBeUndefined();
    expect(MOTION.fast).toBe(DURATION.fast * 1000);
    expect(MOTION.slow).toBe(DURATION.slow * 1000);
    expect(DURATION.instant).toBeLessThanOrEqual(0.15);
    expect(DURATION.fast).toBeLessThanOrEqual(0.15);
    expect(value("ease-out")).toBe(`cubic-bezier(${EASE.out.join(", ")})`);
    expect(value("ease-in-out")).toBe(`cubic-bezier(${EASE.inOut.join(", ")})`);
    expect(value("ease-in")).toBe(`cubic-bezier(${EASE.in.join(", ")})`);
    expect(value("ease-emphasized")).toBe(`cubic-bezier(${EASE.emphasized.join(", ")})`);
  });

  it("give every colour token a light and a dark value or a reference", () => {
    const colours = [
      ...css.matchAll(
        /--((?:s|heat|green|blue|orange)-?\d|brand[a-z-]*|added|removed|on-brand|color-(?:bg|text|border|accent|added|removed)-[a-z-]+):\s*([^;]+);/g,
      ),
    ];
    expect(colours.length).toBeGreaterThan(50);
    for (const [, , v] of colours) expect(v).toMatch(/^(light-dark\(|var\()/);
  });

  it("keep every surface and text colour solid in both modes", () => {
    const solid = [
      "bg-page",
      "bg-surface",
      "bg-raised",
      "bg-sunken",
      "bg-hover",
      "bg-active",
      "bg-inverse",
      "text-primary",
      "text-secondary",
      "text-tertiary",
      "text-disabled",
      "text-inverse",
      "border-subtle",
      "border-default",
      "border-strong",
    ];
    for (const name of solid)
      expect(value(`color-${name}`), name).toMatch(/^light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)$/);
  });

  it("pin the brand to its exact purples", () => {
    expect(value("color-accent-solid")).toBe("light-dark(#623cdb, #9479f0)");
    expect(value("color-border-focus")).toBe("var(--color-accent-solid)");
    expect(value("brand")).toBe("var(--color-accent-solid)");
  });

  it("drop the retired tokens", () => {
    for (const name of ["ink-quiet", "page-wide", "surface-2"]) expect(value(name)).toBeUndefined();
  });
});
