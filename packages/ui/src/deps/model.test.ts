import { describe, expect, test } from "vitest";
import type { BehindLevel, DepPriority, Dependency } from "@commitscape/data";
import { behindWords, ecosystemsOf, filterDeps, reasonWords, registriesRead, sortDeps } from "./model";

function dep(name: string, ecosystem: string, priority: DepPriority, extra: Partial<Dependency> = {}): Dependency {
  return {
    ecosystem,
    name,
    wanted: "^1",
    resolved: "1.0.0",
    used_at: null,
    dev: false,
    manifests: ["package.json"],
    latest: "1.0.0",
    latest_at: null,
    behind: { level: "current", exact: true, majors: 0, minors: 0, patches: 0, releases: 0, days: 0 },
    licence: null,
    downloads: null,
    downloads_days: null,
    deprecated: false,
    deprecation: null,
    pinned: null,
    vulns: [],
    repo: null,
    archived: null,
    last_commit: null,
    maintainers: null,
    bus_factor: null,
    sampled: false,
    status: "healthy",
    priority,
    reasons: [],
    git: null,
    ...extra,
  };
}

const behind = (level: BehindLevel, majors: number, days: number | null) => ({ level, exact: true, majors, minors: 0, patches: 0, releases: null, days });

const PACKAGES = [
  dep("zod", "npm", "fine"),
  dep("serde", "cargo", "watch", { behind: behind("major", 1, 300) }),
  dep("left-pad", "npm", "act", { deprecated: true, deprecation: "use padStart", reasons: ["deprecated"] }),
  dep("vitest", "npm", "plan", { dev: true, behind: behind("major", 3, 900) }),
  dep("mystery", "python", "unknown", { behind: behind("unknown", 0, null) }),
];

const names = (list: Dependency[]) => list.map((d) => d.name);

describe("dependencies on the screen", () => {
  test("filters combine: flagged, ecosystem, behind level, run time or dev, and a part of the name", () => {
    expect(names(filterDeps(PACKAGES, { prio: "flagged" }))).toEqual(["left-pad", "vitest"]);
    expect(names(filterDeps(PACKAGES, { prio: "watch" }))).toEqual(["serde"]);
    expect(names(filterDeps(PACKAGES, { eco: "npm", use: "runtime" }))).toEqual(["zod", "left-pad"]);
    expect(names(filterDeps(PACKAGES, { level: "major", use: "dev" }))).toEqual(["vitest"]);
    expect(names(filterDeps(PACKAGES, { find: "PAD" }))).toEqual(["left-pad"]);
  });

  test("sorts by priority by default, and by any field either way", () => {
    expect(names(sortDeps(PACKAGES, undefined))).toEqual(["left-pad", "vitest", "serde", "zod", "mystery"]);
    expect(names(sortDeps(PACKAGES, "-behind")).slice(0, 2)).toEqual(["vitest", "serde"]);
    expect(names(sortDeps(PACKAGES, "-days")).slice(0, 2)).toEqual(["vitest", "serde"]);
    expect(names(sortDeps(PACKAGES, "name"))).toEqual(["left-pad", "mystery", "serde", "vitest", "zod"]);
  });

  test("reasons and how far behind read as words", () => {
    const leftPad = PACKAGES[2]!;
    expect(reasonWords(leftPad, "deprecated")).toBe("Deprecated: use padStart");
    expect(behindWords(PACKAGES[3]!)).toBe("3 majors");
    expect(behindWords(PACKAGES[0]!)).toBe("current");
    expect(reasonWords(dep("x", "npm", "act", { vulns: [{ id: "GHSA-1", aliases: [], summary: null, severity: "high", score: 7.5, fixed: "1.2.4", published: null }] }), "vulnerable")).toBe("1 known vulnerability, the worst high");
  });

  test("ecosystems are listed most used first, and registries count as read once any answered", () => {
    expect(ecosystemsOf(PACKAGES)[0]).toEqual({ ecosystem: "npm", count: 3 });
    expect(registriesRead(PACKAGES)).toBe(true);
    expect(registriesRead([dep("a", "npm", "unknown", { latest: null })])).toBe(false);
  });
});
