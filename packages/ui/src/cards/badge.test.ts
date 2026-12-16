import { describe, expect, test } from "vite-plus/test";
import type { Vitals } from "@commitscape/data";
import { badgeOf, badgeSvg, badgeWidth, notBuilt, REPO_BADGES } from "./badge";

const DAY = 86_400;
const ANCHOR = 1_764_547_200;

const vitals = {
  anchor: ANCHOR,
  status: "active",
  last_commit: ANCHOR - DAY,
  maintainers: [
    { person: { id: 1, name: "Ada", colour: 0, login: "ada" }, commits: 9 },
    { person: { id: 2, name: "Bo", colour: 1, login: "bo" }, commits: 4 },
  ],
  bus_factor: 1,
  releases: { in_year: 4, typical_gap_days: 60, since_last_days: 12 },
} as unknown as Vitals;

describe("a repository's badges", () => {
  test("say what Vitals says", () => {
    expect(badgeOf("badge-status", vitals, ANCHOR)).toEqual({
      label: "status",
      value: "active",
      tone: "good",
    });
    expect(badgeOf("badge-bus-factor", vitals, ANCHOR)).toEqual({
      label: "bus factor",
      value: "1",
      tone: "poor",
    });
    expect(badgeOf("badge-maintainers", vitals, ANCHOR)).toEqual({
      label: "maintainers",
      value: "2",
      tone: "good",
    });
    expect(badgeOf("badge-last-release", vitals, ANCHOR).value).toBe("12 days ago");
  });

  test("count the days since the last release on from the Build", () => {
    expect(badgeOf("badge-last-release", vitals, ANCHOR + 3 * DAY + 5).value).toBe("15 days ago");
    const none = { ...vitals, releases: { ...vitals.releases, since_last_days: null } };
    expect(badgeOf("badge-last-release", none, ANCHOR)).toMatchObject({
      value: "none",
      tone: "none",
    });
    const quiet = { ...vitals, status: "quiet", maintainers: [], bus_factor: null } as Vitals;
    expect(badgeOf("badge-status", quiet, ANCHOR).tone).toBe("fair");
    expect(badgeOf("badge-maintainers", quiet, ANCHOR).tone).toBe("poor");
    expect(badgeOf("badge-bus-factor", quiet, ANCHOR).value).toBe("unknown");
  });

  test("are 20 px high, as wide as their words, and grey when not built", () => {
    const svg = badgeSvg(notBuilt("badge-status"), "light");
    expect(svg).toContain('height="20"');
    expect(svg).toContain(`width="${badgeWidth(notBuilt("badge-status"))}"`);
    expect(svg).toContain("status: not built");
    expect(svg).toContain("#8a8984");
    expect(badgeSvg({ label: "a<b", value: "&", tone: "good" }, "dark")).toContain("a&lt;b: &amp;");
  });

  for (const kind of REPO_BADGES)
    for (const theme of ["light", "dark"] as const)
      test(`${kind} in ${theme}`, async () => {
        await expect(badgeSvg(badgeOf(kind, vitals, ANCHOR), theme)).toMatchFileSnapshot(
          `./__snapshots__/${kind}-${theme}.svg`,
        );
      });
});
