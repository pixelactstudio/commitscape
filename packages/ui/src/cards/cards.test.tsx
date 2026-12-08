import { describe, expect, test } from "vitest";
import { CARDS } from "./kinds";
import { mergedStat } from "./Cards";
import { ACHIEVEMENT, ARCHETYPE, HALL, PROFILE, STANDING, VERSUS, WRAPPED } from "./fixture";
import { renderCard } from "./render";

const DATA = { totals: PROFILE, survival: PROFILE, repositories: PROFILE, calendar: PROFILE, languages: PROFILE, preview: PROFILE, standing: STANDING, "hall-of-fame": HALL, "repo-compact": HALL, "repo-stats": HALL, "repo-faces": HALL, versus: VERSUS, archetype: ARCHETYPE, achievement: ACHIEVEMENT, wrapped: WRAPPED, "wrapped-calendar": WRAPPED } as const;

describe("every Card", () => {
  for (const kind of Object.keys(CARDS) as (keyof typeof CARDS)[]) {
    for (const theme of ["light", "dark"] as const) {
      test(`${kind} in ${theme}`, async () => {
        const spec = CARDS[kind] as (typeof CARDS)["totals"];
        const out = await renderCard(spec, DATA[kind] as never, theme, { images: {}, site: "commitscape.example" });
        expect(out.animated.startsWith(`<svg width="${out.width}" height="${out.height}"`)).toBe(true);
        expect(out.animated).toContain("@keyframes");
        expect(out.still).not.toContain("@keyframes");
        expect(out.still).not.toMatch(/fill="#0[123][0-9a-f]{4}"/);
        await expect(out.animated).toMatchFileSnapshot(`./__snapshots__/${kind}-${theme}.svg`);
      });
    }
  }
});

describe("the Wrapped Card's pull requests", () => {
  test("never says 0 merged when the pull requests were not read", () => {
    expect(mergedStat({ complete: true, prsMerged: 246, prsOpened: 260 })).toEqual(["246", "pull requests merged"]);
    expect(mergedStat({ complete: false, prsMerged: 40, prsOpened: 260 })).toEqual(["40+", "pull requests merged"]);
    expect(mergedStat({ complete: false, prsMerged: 0, prsOpened: 260 })).toEqual(["260", "pull requests opened"]);
  });
});
