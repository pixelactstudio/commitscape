import { expect, test } from "vite-plus/test";
import { columnsFor, firstNamed, landOf, LAND_AT_MOST, leftWords, sharedWords } from "./OrgLand";
import type { OrgProject } from "./model";

const project = (name: string, rest: Partial<OrgProject> = {}): OrgProject => ({
  id: `acme/${name}`,
  owner: "acme",
  name,
  href: null,
  private: false,
  archived: false,
  says: null,
  lines: null,
  commits: 0,
  lastCommit: null,
  weeks: null,
  keepers: [],
  ask: null,
  reading: false,
  sizeKb: 100,
  open: null,
  stars: null,
  language: null,
  languages: [],
  commits90: 0,
  months: null,
  readable: "yes",
  step: null,
  bot: null,
  ...rest,
});

test("islands drawn together have between two and twenty-four columns, more the larger the project, and a field of equals still has a size", () => {
  const sizes = [10, 500, 20_000, 1_000_000, 50_000_000, 4_000_000_000];
  const columns = columnsFor(sizes);
  expect(Math.min(...columns)).toBe(2);
  expect(Math.max(...columns)).toBe(24);
  expect(columns).toEqual([...columns].sort((a, b) => a - b));
  expect(new Set(columns).size).toBe(sizes.length);
  expect(columnsFor([700, 700])).toEqual([8, 8]);
  expect(columnsFor([null, 100, 100_000])[0]).toBe(2);
});

test("only the forty busiest projects are drawn, and the rest are told in words", () => {
  const projects = [
    ...Array.from({ length: 60 }, (_, i) =>
      project(`p${i}`, {
        commits: i,
        sizeKb: 100 + i * 500,
        keepers: i % 3 === 0 ? [] : [{ name: "Ada", login: null, commits: 3 }],
      }),
    ),
    project("attic", { archived: true, commits: 999 }),
    project("who", { keepers: null, commits: 999 }),
  ];
  const land = landOf(projects);
  const { shown, left } = land;
  expect(shown).toHaveLength(LAND_AT_MOST);
  expect(shown[0]?.name).toBe("p59");
  expect(shown.map((p) => p.name)).not.toContain("attic");
  expect(shown.map((p) => p.name)).not.toContain("who");
  expect(left.nobody + left.some).toBe(20);
  expect(leftWords(left)).toMatch(
    /^20 quieter projects are not drawn: \d+ with somebody looking after them, \d+ with nobody\.$/,
  );
  expect(leftWords({ nobody: 0, some: 0 })).toBeNull();
  expect(new Set(shown.map((p) => p.columns)).size).toBeGreaterThan(3);
});

test("when most islands share one state it is said once", () => {
  const many = Array.from({ length: 30 }, (_, i) =>
    project(`p${i}`, {
      commits: i,
      sizeKb: 100 + i * 900,
      keepers: i < 4 ? [{ name: "Ada", login: null, commits: 3 }] : [],
    }),
  );
  const land = landOf(many);
  expect(land.shared).toBe("nobody");
  expect(sharedWords(land)).toBe(
    "26 of the 30 islands drawn have nobody looking after them: flat and red.",
  );
  const few = landOf(many.slice(0, 5));
  expect(landOf([project("b", { bot: "buildbot-x" })]).shown[0]?.bot).toBe("buildbot-x");
  expect(few.shared).toBeNull();
  expect(sharedWords(few)).toBeNull();
});

test("islands nobody looks after are named first, then the largest", () => {
  const ada = [{ name: "Ada", login: null, commits: 3 }];
  const { shown } = landOf([
    project("small", { commits: 9, sizeKb: 10, keepers: ada }),
    project("large", { commits: 1, sizeKb: 90_000, keepers: ada }),
    project("nobody", { commits: 2, sizeKb: 40, keepers: [] }),
  ]);
  expect(firstNamed(shown).map((p) => p.name)).toEqual(["nobody", "large", "small"]);
});
