import { describe, expect, test } from "vite-plus/test";
import { BEGINNER, CARD_FIXTURE, NOBODY } from "./fixture";
import { layoutProblems } from "./layout";
import { CARDS, type DrawnKind } from "./kinds";
import { DEFAULT_OPTIONS } from "./options";
import { projectsArt } from "./art-land";
import { loaded, type DrawContext } from "./render";
import { paletteOf } from "./palette";
import { WORST } from "./worst";

const context = (narrow: boolean, theme: "light" | "dark" = "light"): DrawContext => ({
  theme,
  options: { ...DEFAULT_OPTIONS, narrow },
  images: {},
  site: "commitscape.example",
});

const KINDS = Object.keys(CARDS) as DrawnKind[];

const cases = [
  ...KINDS.map((kind) => ({ kind, label: "typical", data: CARD_FIXTURE[kind] as unknown })),
  ...KINDS.filter((k) => CARDS[k].subject === "person").flatMap((kind) => [
    { kind, label: "somebody who has just begun", data: BEGINNER as unknown },
    { kind, label: "nobody", data: NOBODY as unknown },
  ]),
  ...WORST.map((c) => ({ ...c, label: `worst: ${c.label}` })),
];

describe("the layout of every Card", () => {
  for (const { kind, label, data } of cases)
    for (const narrow of CARDS[kind].narrow ? [false, true] : [false])
      test(`${kind}, ${label}${narrow ? ", on a narrow page" : ""}: no word touches the drawing, none is cut by the edge, and the drawing keeps to its box`, async () => {
        expect(await layoutProblems(kind, data as never, context(narrow), loaded())).toEqual([]);
      });
});

describe("a drawing of a very large organisation", () => {
  test("is made of a few thousand columns, not one for every thousand lines", () => {
    const p = paletteOf("light");
    const art = projectsArt(p, {
      x: 0,
      y: 0,
      width: 216,
      height: 182,
      projects: Array.from({ length: 40 }, (_, i) => ({
        name: `project-${i}`,
        lines: 300_000_000_000 / (i + 1),
        changes: 100 + i,
        keepers: i % 3,
      })),
    });
    expect(art.length).toBeGreaterThan(100);
    expect(art.length).toBeLessThan(6_000_000);
  }, 20_000);
});
