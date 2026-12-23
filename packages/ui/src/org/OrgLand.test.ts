import { expect, test } from "vite-plus/test";
import { columnsOf, landOf, LAND_AT_MOST, leftWords } from "./OrgLand";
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
  ...rest,
});

test("an island has between two columns and twenty-four, and more of them the larger the project", () => {
  const sizes = [0, 10, 500, 20_000, 1_000_000, 50_000_000, 4_000_000_000];
  const columns = sizes.map((sizeKb) => columnsOf({ sizeKb, lines: null }));
  expect(Math.min(...columns)).toBe(2);
  expect(Math.max(...columns)).toBeLessThanOrEqual(24);
  expect(columns).toEqual([...columns].sort((a, b) => a - b));
  expect(columnsOf({ sizeKb: null, lines: null })).toBe(2);
  expect(columnsOf({ sizeKb: null, lines: 200_000 })).toBeGreaterThan(2);
});

test("only the forty busiest projects are drawn, and the rest are told in words", () => {
  const projects = [
    ...Array.from({ length: 60 }, (_, i) =>
      project(`p${i}`, { commits: i, keepers: i % 3 === 0 ? [] : [{ name: "Ada", login: null, commits: 3 }] }),
    ),
    project("attic", { archived: true, commits: 999 }),
    project("who", { keepers: null, commits: 999 }),
  ];
  const { shown, left } = landOf(projects);
  expect(shown).toHaveLength(LAND_AT_MOST);
  expect(shown[0]?.name).toBe("p59");
  expect(shown.map((p) => p.name)).not.toContain("attic");
  expect(shown.map((p) => p.name)).not.toContain("who");
  expect(left.nobody + left.some).toBe(20);
  expect(leftWords(left)).toMatch(/^20 quieter projects are not drawn: \d+ with somebody looking after them, \d+ with nobody\.$/);
  expect(leftWords({ nobody: 0, some: 0 })).toBeNull();
});
