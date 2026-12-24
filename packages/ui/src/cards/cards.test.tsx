import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { CARD_FIXTURE, BEGINNER, NOBODY } from "./fixture";
import { CARDS, cardAt, shapeOf, sizeOf, type DrawnKind } from "./kinds";
import {
  DEFAULT_OPTIONS,
  optionsKey,
  optionsQuery,
  parseOptions,
  type CardOptions,
} from "./options";
import { CARD_TOKENS } from "./palette";
import { composeCard, renderCard, renderWords, stillOf, type DrawContext } from "./render";

const context = (theme: "light" | "dark", options: Partial<CardOptions> = {}): DrawContext => ({
  theme,
  options: { ...DEFAULT_OPTIONS, ...options },
  images: {},
  site: "commitscape.example",
});

const KINDS = Object.keys(CARDS) as DrawnKind[];
const THEMES = ["light", "dark"] as const;

async function pictured(name: string, svg: string) {
  await expect(svg).toMatchFileSnapshot(`./__snapshots__/${name}.svg`);
}

describe("every Card", () => {
  for (const kind of KINDS)
    for (const theme of THEMES)
      test(`${kind} in ${theme}`, async () => {
        const out = await renderCard(kind, CARD_FIXTURE[kind] as never, context(theme));
        expect(out.svg).toContain(`width="${sizeOf(kind).width}" height="${sizeOf(kind).height}"`);
        expect(out.svg).toContain("@keyframes");
        expect(out.still).not.toContain("@keyframes");
        expect(stillOf(out.svg)).toBe(out.still);
        expect(out.still).not.toContain("NaN");
        expect(out.still).not.toContain("<script");
        expect(out.alt).not.toContain("undefined");
        await pictured(`${kind}-${theme}`, out.still);
      });

  for (const kind of KINDS.filter((k) => CARDS[k].narrow))
    for (const theme of THEMES)
      test(`${kind} on a narrow page in ${theme}`, async () => {
        const out = await renderCard(
          kind,
          CARD_FIXTURE[kind] as never,
          context(theme, { narrow: true }),
        );
        expect(out.width).toBe(344);
        await pictured(`narrow-${kind}-${theme}`, out.still);
      });

  for (const kind of ["years", "year", "where", "strip", "preview"] as const)
    for (const theme of THEMES)
      test(`${kind} of somebody who has just begun, in ${theme}`, async () => {
        const out = await renderCard(kind, BEGINNER, context(theme));
        expect(out.still).not.toContain("NaN");
        await pictured(`first-${kind}-${theme}`, out.still);
      });

  test("counts the active days of the 365 that Versus and the profile count", async () => {
    const days = Array.from({ length: 400 }, (_, i) => (i === 34 || i === 35 || i === 399 ? 1 : 0));
    const out = await renderCard("days", { ...CARD_FIXTURE.days, days }, context("light"));
    expect(out.alt).toContain("2 active days of 365");
  });

  test("tells the share of lines that still run only when it is at most 100%", async () => {
    const survives = (lines: number, added: number | null) => ({
      ...CARD_FIXTURE.still,
      surviving: { lines, added, years: [[2026, lines]] as [number, number][] },
    });
    const within = await renderCard("still", survives(40_000, 80_000), context("light"));
    expect(within.alt).toContain("50% of their lines");
    const beyond = await renderCard("still", survives(214_219, 38_000), context("light"));
    expect(beyond.alt).toContain("lines still run");
    expect(beyond.alt).not.toContain("%");
    const unknown = await renderCard("still", survives(900, null), context("light"));
    expect(unknown.alt).not.toContain("%");
  });

  test("says so in the picture when there is nothing to draw", async () => {
    for (const kind of KINDS.filter((k) => CARDS[k].subject === "person")) {
      const out = await renderCard(kind, NOBODY as never, context("light"));
      expect(out.still).not.toContain("NaN");
    }
    const waiting = await renderWords("@nobody", "Nothing is read yet.", "years", context("light"));
    await pictured("waiting-light", waiting.still);
  });

  for (const colour of ["sea", "ink"] as const)
    for (const theme of THEMES)
      test(`years in ${colour}, ${theme}`, async () => {
        const out = await renderCard("years", CARD_FIXTURE.years, context(theme, { colour }));
        await pictured(`years-${colour}-${theme}`, out.still);
      });

  test("leaves the photo out and starts the name at the edge", async () => {
    const out = await renderCard("years", CARD_FIXTURE.years, context("light", { photo: false }));
    await pictured("years-nophoto-light", out.still);
  });
});

describe("a Card as a strip and as a link preview", () => {
  const pictureOf = (svg: string) => svg.slice(svg.indexOf('<g class="cs-d">'));

  test("shows the Card that was chosen, in its size and with its words", async () => {
    for (const [shape, size] of [
      ["strip", 'width="480" height="88"'],
      ["preview", 'width="600" height="315"'],
    ] as const) {
      const seen = new Set<string>();
      for (const kind of KINDS.filter((k) => shapeOf(k) === "card")) {
        const card = await renderCard(kind, CARD_FIXTURE[kind] as never, context("light"));
        const out = await renderCard(
          kind,
          CARD_FIXTURE[kind] as never,
          context("light", { shape }),
        );
        expect(out.svg, kind).toContain(size);
        expect(out.alt, kind).toBe(card.alt);
        expect(out.still, kind).not.toContain("NaN");
        seen.add(pictureOf(out.still));
      }
      expect(seen.size).toBe(KINDS.filter((k) => shapeOf(k) === "card").length);
    }
  });

  test("a strip keeps its shape whatever is asked", async () => {
    const out = await renderCard(
      "strip",
      CARD_FIXTURE.strip,
      context("light", { shape: "preview" }),
    );
    expect([out.width, out.height]).toEqual([480, 88]);
  });

  test("is told in two lines: whom it is about, and what the Card says", () => {
    const strip = context("light", { shape: "strip" });
    const languages = composeCard("languages", CARD_FIXTURE.languages, strip);
    expect(languages.name).toBe(CARD_FIXTURE.languages.person.name);
    expect(`${languages.name}, ${languages.says}`).toBe(languages.alt);
    const land = composeCard("land", CARD_FIXTURE.land, strip);
    expect(land.says).toMatch(/lines? in [\d,]+ folders?$/);
  });
});

describe("a Card's address", () => {
  test("of an earlier design still names a Card", () => {
    expect(cardAt("person", "totals")?.kind).toBe("numbers");
    expect(cardAt("person", "survival")?.kind).toBe("still");
    expect(cardAt("person", "repositories")?.kind).toBe("where");
    expect(cardAt("person", "calendar")?.kind).toBe("days");
    expect(cardAt("person", "languages")?.kind).toBe("languages");
    expect(cardAt("person", "preview")?.kind).toBe("preview");
    expect(cardAt("person", "archetype")?.kind).toBe("works");
    expect(cardAt("person", "achievement-prs-100")).toEqual({
      kind: "milestone",
      milestone: "prs-100",
    });
    expect(cardAt("place", "standing")?.kind).toBe("place");
    expect(cardAt("repository", "hall-of-fame")?.kind).toBe("people");
    expect(cardAt("repository", "repo-faces")?.kind).toBe("people");
    expect(cardAt("repository", "repo-compact")?.kind).toBe("repo-strip");
    expect(cardAt("repository", "repo-stats")?.kind).toBe("repo-numbers");
    expect(cardAt("repository", "repo-activity")?.kind).toBe("repository");
    expect(cardAt("versus", "versus")?.kind).toBe("versus");
    expect(cardAt("person", "constructor")).toBeNull();
    expect(cardAt("repository", "years")).toBeNull();
  });

  test("reads the styles of earlier Cards as the nearest colour", () => {
    const colour = (query: string) => parseOptions(new URLSearchParams(query)).colour;
    expect(colour("preset=midnight")).toBe("sea");
    expect(colour("preset=mono&bg=dots&corner=square")).toBe("ink");
    expect(colour("preset=sunset")).toBe("land");
    expect(colour("accent=2a78d6")).toBe("sea");
    expect(colour("accent=64748b")).toBe("ink");
    expect(colour("accent=f97316")).toBe("land");
    expect(colour("accent=nonsense")).toBe("land");
    expect(colour("colour=sea&preset=mono")).toBe("sea");
  });

  test("carries its choices and leaves the defaults out", () => {
    expect(optionsQuery(DEFAULT_OPTIONS)).toBe("");
    const options = { colour: "ink", photo: false, shape: "strip", narrow: true } as const;
    expect(optionsQuery(options, "dark")).toBe(
      "theme=dark&colour=ink&photo=off&shape=strip&narrow",
    );
    expect(parseOptions(new URLSearchParams(optionsQuery(options, "dark")))).toEqual(options);
    expect(optionsKey(DEFAULT_OPTIONS)).toBe("");
    expect(optionsKey(options)).toBe("ink-nophoto-strip-narrow");
  });
});

describe("the colours of a Card", () => {
  test("are the design's tokens", () => {
    const css = readFileSync(join(import.meta.dirname, "../design/tokens.css"), "utf8");
    for (const [token, [light, dark]] of Object.entries(CARD_TOKENS))
      expect(css).toContain(`--${token}: light-dark(${light}, ${dark});`);
  });
});

describe("the age Card of a young repository", () => {
  const young = {
    ...CARD_FIXTURE.age,
    years: [2026],
    counts: [400],
    total: 400,
    before: { year: 2026, count: 0 },
  };

  test("tells half of the code by the month it dates from", async () => {
    const out = await renderCard(
      "age",
      {
        ...young,
        periods: {
          step: "month",
          labels: ["October 2026", "November 2026", "December 2026"],
          counts: [100, 100, 200],
          at: Date.UTC(2026, 11, 24) / 1000,
          middle: 70,
        },
      },
      context("light"),
    );
    expect(out.alt).toContain("half of its lines written since October");
  });

  test("says all of it was written this year when nothing tells it by the month", async () => {
    const out = await renderCard("age", young, context("light"));
    expect(out.alt).toContain("all of its lines written in 2026");
    expect(out.still).not.toContain("before 2026");
  });
});
