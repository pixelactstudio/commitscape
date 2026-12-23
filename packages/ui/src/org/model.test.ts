import { expect, test } from "vite-plus/test";
import type { Org } from "@commitscape/data";
import fixture from "./fixtures/org.json";
import type { AppState } from "@commitscape/data";
import {
  activity,
  activityTitle,
  botWords,
  countsOf,
  decideWords,
  grouping,
  headline,
  inShow,
  languagesOf,
  languagesTitle,
  lookers,
  lookersTitle,
  matching,
  monthStarts,
  needs,
  onlyBot,
  orgOfBundle,
  question,
  readAllLabel,
  readAllNote,
  readsOf,
  since,
  sizeWords,
  sorted,
  startOf,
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
    keepers: keepers && keepers.map((k) => ({ name: k, login: null, commits: 4 })),
    ask: null,
    reading: false,
    sizeKb: null,
    open: null,
    stars: null,
    language: null,
    languages: [],
    commits90: null,
    months: null,
    readable: "yes",
    step: null,
    bot: null,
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
    unknown: ["vault"],
    archived: ["engines"],
  });
  expect(headline("acme", groups)).toBe(
    "Nobody looks after 1 of the 3 projects of acme’s read so far",
  );
  expect(headline("acme", { ...groups, unknown: [] })).toBe(
    "Nobody looks after 1 of acme’s 3 projects",
  );
});

test("a reading that stopped halfway counts only what was read, and says so", () => {
  const groups = grouping([project("a", []), project("b", ["Ada"])]);
  expect(headline("acme", groups, true)).toBe(
    "Nobody looks after 1 of the 2 projects of acme’s read so far",
  );
  expect(headline("acme", grouping([]), true)).toBe("None of acme’s projects is read yet");
});

test("the headline says when somebody looks after all", () => {
  expect(headline("acme", grouping([project("a", ["Ada"]), project("b", ["Ada", "Bo"])]))).toBe(
    "Somebody looks after all 2 of acme’s projects",
  );
  expect(headline("acme", grouping([project("a", null)]))).toBe(
    "None of acme’s projects is read yet",
  );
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

const AT = Date.UTC(2026, 11, 24, 12) / 1000;

test("the last twelve calendar months start on the first of each month, the oldest first", () => {
  const starts = monthStarts(AT);
  expect(starts).toHaveLength(12);
  expect(new Date(starts[0]! * 1000).toISOString()).toBe("2026-01-01T00:00:00.000Z");
  expect(new Date(starts[11]! * 1000).toISOString()).toBe("2026-12-01T00:00:00.000Z");
  expect(new Date(monthStarts(Date.UTC(2026, 1, 3) / 1000)[0]! * 1000).toISOString()).toBe(
    "2025-03-01T00:00:00.000Z",
  );
});

test("people are listed by how many projects each looks after, archived ones aside", () => {
  const rows = lookers([
    project("a", ["Ada", "Bo"]),
    project("b", ["Ada"]),
    project("c", ["Bo"], { archived: true }),
    project("d", []),
  ]);
  expect(rows.map((r) => [r.name, r.projects])).toEqual([
    ["Ada", 2],
    ["Bo", 1],
  ]);
  expect(lookersTitle(rows)).toBe("Ada looks after 2 projects, more than anyone");
  expect(lookersTitle([])).toBe("Nobody looks after a project");
  expect(lookersTitle(lookers([project("a", ["Ada", "Bo"])]))).toBe(
    "Two people look after 1 project each, the most",
  );
});

test("the year adds the months of every project that is not archived", () => {
  const a = activity(
    [
      project("a", [], { months: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5] }),
      project("b", [], { months: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1] }),
      project("c", [], { months: [9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9], archived: true }),
      project("d", []),
    ],
    AT,
  );
  expect(a.totals[0]).toBe(3);
  expect(a.totals[11]).toBe(6);
  expect(a.total).toBe(9);
  expect(a.counted).toBe(2);
  expect(activityTitle(a)).toBe("9 changes in 12 months, most in December");
  expect(activityTitle(activity([], AT))).toBe("Nothing changed in the last 12 months");
});

test("languages are shared out by bytes, the largest first, the small ones in Others", () => {
  const rows = languagesOf([
    project("a", [], {
      languages: [
        { name: "TypeScript", bytes: 600 },
        { name: "CSS", bytes: 100 },
      ],
    }),
    project("b", [], {
      languages: Array.from({ length: 8 }, (_, i) => ({ name: `L${i}`, bytes: 10 })),
    }),
  ]);
  expect(rows[0]).toMatchObject({ name: "TypeScript", projects: 1 });
  expect(rows.at(-1)?.name).toBe("Others");
  expect(rows.reduce((n, r) => n + r.share, 0)).toBeCloseTo(1);
  expect(languagesTitle(rows)).toMatch(/^TypeScript is \d+% of what is written$/);
});

test("the list narrows by group and by what was typed, and counts each group", () => {
  const all = [
    project("rocket", ["Ada", "Bo"], { commits90: 12, language: "Rust" }),
    project("lone", ["Ada"], { commits90: 4 }),
    project("old", [], { commits90: 0, private: true }),
    project("dead", [], { archived: true, commits90: 0 }),
    project("who", null),
  ];
  expect(countsOf(all)).toEqual({
    all: 5,
    nobody: 1,
    one: 1,
    active: 2,
    quiet: 1,
    archived: 1,
    private: 1,
  });
  expect(inShow(all[2]!, "nobody")).toBe(true);
  expect(inShow(all[3]!, "nobody")).toBe(false);
  expect(matching(all[0]!, "bo")).toBe(true);
  expect(matching(all[0]!, "rust")).toBe(true);
  expect(matching(all[0]!, "zzz")).toBe(false);
});

test("a sorted list keeps its order for ties and starts each column the way it reads best", () => {
  const list = [
    project("b", ["Ada"], { commits90: 3, sizeKb: 5, lastCommit: 10 }),
    project("a", ["Ada", "Bo"], { commits90: 3, sizeKb: 50, lastCommit: 20 }),
    project("c", [], { commits90: 9, sizeKb: 1, lastCommit: 5 }),
  ];
  expect(sorted(list, startOf("changes")).map((p) => p.name)).toEqual(["c", "a", "b"]);
  expect(sorted(list, startOf("name")).map((p) => p.name)).toEqual(["a", "b", "c"]);
  expect(sorted(list, startOf("people")).map((p) => p.name)).toEqual(["c", "b", "a"]);
  expect(sorted(list, startOf("size")).map((p) => p.name)).toEqual(["a", "b", "c"]);
  expect(sorted(list, { by: "size", down: false }).map((p) => p.name)).toEqual(["c", "b", "a"]);
});

test("reading is offered only for what can be read, with how long it takes", () => {
  const reads = readsOf([
    project("a", [], { href: "/gh/acme/a" }),
    project("b", null),
    project("c", null, { private: true, readable: "app" }),
    project("d", null, { reading: true }),
    project("e", null, { archived: true }),
  ]);
  expect(reads).toEqual({ read: 1, reading: 1, readable: 1, blocked: 1 });
  expect(readAllLabel(1)).toBe("Read it");
  expect(readAllLabel(12)).toBe("Read all 12");
  expect(readAllLabel(578)).toBe("Read the 20 most recent");
  expect(readAllNote(578)).toBe(
    "578 can be read. 20 an hour is the limit from your address, so all of them take about 29 hours.",
  );
});

test("private projects say what they need where the App is not installed, is partly, or is not set up", () => {
  const app = (over: Partial<AppState>): AppState => ({
    configured: true,
    install: "https://github.com/apps/x/installations/new",
    manage: null,
    installed: false,
    covers: null,
    owners: "https://github.com/orgs/acme/people",
    ...over,
  });
  expect(needs(app({}), "acme", 0)).toBeNull();
  expect(needs(null, "acme", 3)).toBeNull();
  const none = needs(app({ configured: false, install: null }), "acme", 2);
  expect(none?.words).toBe(
    "2 private projects cannot be read here: this server has no GitHub App set up.",
  );
  expect(none?.install).toBeUndefined();
  const open = needs(app({}), "acme", 3);
  expect(open?.words).toBe(
    "3 private projects can be read only through commitscape’s GitHub App, installed on acme.",
  );
  expect(open?.install).toContain("installations/new");
  expect(open?.ask).toContain("install commitscape’s GitHub App on acme");
  const part = needs(
    app({ installed: true, covers: "selected", manage: "https://github.com/x" }),
    "acme",
    1,
  );
  expect(part?.words).toBe(
    "commitscape’s GitHub App is installed on acme, but not on this private project.",
  );
  expect(part?.manage).toBe("https://github.com/x");
  expect(part?.install).toBeUndefined();
});

test("one line says how many of those nobody looks after a bot changes, once there are several, and a row says which bot", () => {
  const some = (n: number) =>
    grouping([
      ...Array.from({ length: n }, (_, i) => project(`bot${i}`, [], { bot: "buildbot-x" })),
      project("plain", []),
      project("staffed", ["Ada"]),
    ]);
  expect(botWords(some(2))).toBeNull();
  expect(botWords(some(3))).toBe("3 of the 4 with nobody are changed by a bot.");
  expect(botWords(grouping([project("a", ["Ada"], { bot: "buildbot-x" })]))).toBeNull();
  expect(onlyBot("buildbot-x")).toBe("Only a bot: buildbot-x");
  expect(matching(project("a", [], { bot: "buildbot-x" }), "buildbot")).toBe(true);
});

test("sizes are said in KB, MB and GB", () => {
  expect([null, 12, 4_200, 3_100_000].map(sizeWords)).toEqual(["—", "12 KB", "4.2 MB", "3.1 GB"]);
});
