import { describe, expect, test } from "vite-plus/test";
import { BEGINNER, CARD_FIXTURE, NOBODY } from "./fixture";
import { layoutProblems } from "./layout";
import { CARDS, shapeOf, type CardShape, type DrawnKind } from "./kinds";
import { DEFAULT_OPTIONS } from "./options";
import { projectsArt } from "./art-land";
import { releaseArt } from "./art-marks";
import { loaded, type DrawContext } from "./render";
import { paletteOf } from "./palette";
import { WORST } from "./worst";

const context = (narrow: boolean, shape: CardShape = "card"): DrawContext => ({
  theme: "light",
  options: { ...DEFAULT_OPTIONS, narrow, shape },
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
  for (const { kind, label, data } of cases.filter((c) => shapeOf(c.kind) === "card"))
    for (const shape of ["strip", "preview"] as const)
      test(`${kind}, ${label}, as a ${shape}`, async () => {
        const found = await layoutProblems(kind, data as never, context(false, shape), loaded());
        expect(found).toEqual([]);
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

describe("the build-up of a release", () => {
  const day = (i: number, at: number) => ({ day: at + i, kinds: [{ kind: "fix", count: 3 }] });
  const p = paletteOf("light");
  const box = { width: 480, height: 116, y: 80 };
  test("keeps to a few hundred columns when it ran for years", () => {
    const art = releaseArt(p, [day(0, 18_000), day(4_000, 18_000)], box);
    expect(art.art.length).toBeGreaterThan(100);
    expect(art.art.length).toBeLessThan(200_000);
  });
  test("is drawn when the days come in no order, and none when there are none", () => {
    expect(releaseArt(p, [day(9, 20_000), day(0, 20_000), day(4, 20_000)], box).art).not.toBe("");
    expect(releaseArt(p, [], box).art).toBe("");
    expect(releaseArt(p, [{ day: Number.NaN, kinds: [] }], box).art).toBe("");
  });
});
