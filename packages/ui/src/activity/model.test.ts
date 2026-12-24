import { expect, test } from "vite-plus/test";
import { kindsOf, leadOf, showOf, sizeSentence, weekFinding, windowWords } from "./model";
import type { Series } from "./model";

const day = (iso: string) => Date.parse(iso) / 86_400_000;

const series = (over: Partial<Series> = {}): Series => ({
  first: day("2026-08-01"),
  commits: [2, 5, 1],
  people: [1, 3, 1],
  added: [100, 400, 20],
  removed: [10, 40, 31_000],
  releases: [],
  marks: [],
  bulk: 0,
  largest: {
    day: day("2026-08-03"),
    commits: 1,
    added: 20,
    removed: 31_000,
    main: {
      sha: "a".repeat(40),
      subject: "refactor: delete the old router (#2614)",
      person: null,
      added: 20,
      removed: 31_000,
      files: 40,
    },
  },
  kinds: ["features", "fixes", "unclassified"],
  periods: [
    { start: day("2026-07-01") * 86_400, commits: 4, kinds: [1, 3, 0] },
    { start: day("2026-08-01") * 86_400, commits: 6, kinds: [2, 3, 1] },
  ],
  ...over,
});

test("a day that removed far more than any added leads the page", () => {
  const lead = leadOf(series(), "lines", "in 12 months");
  expect(lead.title).toBe("One day in August removed 31k lines");
  expect(lead.note).toBe(
    "520 lines were added in 12 months and 31k removed. A bar is a day; the longest one is cut.",
  );
  expect(lead.cutNote).toEqual({
    title: "31k lines on 3 August",
    detail: "refactor: delete the old router (#2614)",
  });
});

test("lines say what big commits they leave out", () => {
  const lead = leadOf(series({ bulk: 8, removed: [10, 40, 3] }), "lines", "in 12 months");
  expect(lead.title).toBe("The largest day, 3 August, changed 31k lines, big commits aside");
  expect(lead.note).toContain("8 big commits not counted.");
});

test("people lead with the busiest day, commits with theirs", () => {
  expect(leadOf(series(), "people", "in 30 days").title).toBe(
    "3 people committed on 2 August, the most in a day",
  );
  const commits = leadOf(series(), "commits", "in 30 days");
  expect(commits.title).toBe("5 commits on 2 August, the most in a day");
  expect(commits.note).toBe("8 commits in 30 days. A bar is a day.");
  expect(leadOf(series({ added: null, removed: null }), "lines", "in 30 days").note).toBe(
    "Lines are not counted here yet. 8 commits in 30 days. A bar is a day.",
  );
  expect(leadOf(series({ commits: [0, 0, 0] }), "commits", "in 30 days").title).toBe(
    "No commits in 30 days",
  );
});

test("kinds are ranked, the unnamed ones kept together", () => {
  const kinds = kindsOf(series());
  expect(kinds.title).toBe("Fixes outnumber features");
  expect(kinds.note).toBe(
    "Commits a month, July to August, told from the message first and then from the files. Each kind has a scale of its own.",
  );
  expect(kinds.rows).toEqual([
    { name: "Fixes", listKind: 1, months: [3, 3], peak: 3, commits: 6, share: 60 },
    { name: "Features", listKind: 0, months: [1, 2], peak: 2, commits: 3, share: 30 },
    { name: "Everything else", listKind: null, months: [0, 1], peak: 1, commits: 1, share: 10 },
  ]);
});

test("the week says how much falls in office hours", () => {
  const hours = (at: number, n: number) => Array.from({ length: 24 }, (_, h) => (h === at ? n : 0));
  const week = [hours(10, 3), ...Array.from({ length: 5 }, () => hours(10, 0)), hours(22, 1)];
  expect(weekFinding(week).title).toBe("75% of the commits fall between 9 and 18 on a weekday");
  expect(weekFinding(week).narrowTitle).toBe("Most of it falls between 9 and 18 on a weekday");
});

test("the address, the Window and the sizes in words", () => {
  expect(showOf("people")).toBe("people");
  expect(showOf("nonsense")).toBe("lines");
  expect(windowWords("all", false)).toBe("since the first commit");
  expect(windowWords("90d", true)).toBe("in these dates");
  expect(sizeSentence(null)).toBeNull();
});
