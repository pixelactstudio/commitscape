import { expect, test } from "vite-plus/test";
import type { Org } from "@commitscape/data";
import fixture from "./fixtures/org.json";
import {
  decideWords,
  grouping,
  headline,
  oneNote,
  orgOfBundle,
  question,
  since,
  type OrgProject,
} from "./model";

const data = orgOfBundle(fixture.org as Org);
const DAY = 86_400;

const project = (name: string, keepers: string[] | null, rest: Partial<OrgProject> = {}) =>
  ({
    id: `acme/${name}`,
    owner: "acme",
    name,
    href: null,
    private: false,
    archived: false,
    says: null,
    lines: 1_000,
    commits: 0,
    lastCommit: null,
    weeks: [],
    keepers: keepers && keepers.map((k) => ({ name: k, login: null })),
    ask: null,
    reading: false,
    ...rest,
  }) satisfies OrgProject;

test("each project of a bundle is in the group its people put it in", () => {
  const groups = grouping(data.projects);
  expect(
    Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.map((p) => p.name)])),
  ).toEqual({
    nobody: ["fuel"],
    one: ["boosters"],
    several: ["rockets"],
    unread: ["vault"],
    archived: ["engines"],
  });
  expect(headline("acme", groups)).toBe(
    "Nobody looks after 1 of the 3 projects of acme’s read so far",
  );
  expect(headline("acme", { ...groups, unread: [] })).toBe(
    "Nobody looks after 1 of acme’s 3 projects",
  );
});

test("the headline says when somebody looks after all", () => {
  expect(headline("acme", grouping([project("a", ["Ada"]), project("b", ["Ada", "Bo"])]))).toBe(
    "Somebody looks after all 2 of acme’s projects",
  );
  expect(headline("acme", grouping([project("a", null)]))).toBe(
    "None of acme’s projects is read yet",
  );
});

test("a person who holds several of the lone projects is named", () => {
  expect(
    oneNote([
      project("a", ["Riley Brooks"]),
      project("b", ["Riley Brooks"]),
      project("c", ["Sam Okafor"]),
    ]),
  ).toBe("Nobody else has worked there in 90 days. Two of them are Riley’s.");
});

test("a project to decide on says its last change and who uses it", () => {
  const at = Date.UTC(2026, 11, 10) / 1000;
  const legacy = project("legacy", [], {
    lastCommit: Date.UTC(2024, 10, 5) / 1000,
    ask: { name: "Jordan Ellis", login: "jordan", why: "wrote_most" },
  });
  const use = { usedBy: { "acme/legacy": ["a", "b", "c"] }, advisories: {}, read: 4, of: 4 };
  expect(decideWords(legacy, at, use)).toBe(
    "No change since November 2024. Three of your other projects still use it, so it cannot simply go.",
  );
  expect(decideWords(legacy, at, { ...use, usedBy: {}, read: 3 })).toBe(
    "No change since November 2024.",
  );
  expect(
    decideWords({ ...legacy, commits: 3, lastCommit: Date.UTC(2026, 3, 2) / 1000 }, at, null),
  ).toBe("Three changes in 12 months, the last in April.");
  expect(question(legacy)).toContain("Hi Jordan, nobody has changed acme/legacy");
});

test("how long ago is said in days, weeks, months and years", () => {
  expect([0, 1, 6, 21, 120, 800].map((d) => since(1_000 * DAY, (1_000 - d) * DAY))).toEqual([
    "Today",
    "Yesterday",
    "6 days ago",
    "3 weeks ago",
    "4 months ago",
    "2 years ago",
  ]);
});
