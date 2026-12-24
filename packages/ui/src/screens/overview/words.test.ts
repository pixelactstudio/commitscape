import { expect, test } from "vite-plus/test";
import type {
  CommitRow,
  Hills,
  Landscape,
  Outline,
  PersonRef,
  PullWaits,
  River,
} from "@commitscape/data";
import { daySeries, historyWeeks, weekSpan } from "./series";
import { numbersOf } from "./View";
import { ago, change, findings, hillsTitle, longDate, riverWords, short } from "./words";
import { isYoung, youngWords } from "./Young";

const DAY = 86_400;
const monday = Date.UTC(2026, 11, 7) / 1000;

test("a change is a number until the older one is large enough for a percentage", () => {
  expect(change(12, 9)).toBe("+3");
  expect(change(9, 12)).toBe("−3");
  expect(change(2184, 1890)).toBe("+16%");
  expect(change(5, 5)).toBeNull();
  expect(change(5, null)).toBeNull();
  expect(change(1001, 1000)).toBeNull();
});

test("numbers are short only when they are long", () => {
  expect(short(9999)).toBe("9,999");
  expect(short(18_400)).toBe("18k");
  expect(short(612_000)).toBe("612k");
  expect(short(1_284_000)).toBe("1.3M");
});

test("the first review is set against the days it was measured against", () => {
  const told = (span: "30d" | "1y" | "range" | "all", days: number | null) =>
    findings({
      outline: { left_behind: null, bus_factor: null } as unknown as Outline,
      you: null,
      now: monday,
      span,
      waits: {
        read: true,
        merged: 9,
        span: { since: days === null ? null : monday - days * DAY, until: monday },
        steps: [
          { stage: "pickup", n: 4, median: 3600, before: days === null ? null : { median: 7200 } },
        ],
      } as unknown as PullWaits,
    }).map((f) => f.reason);
  expect(told("30d", 30)).toEqual(["It was 2h on the same days a year before."]);
  expect(told("1y", 365)).toEqual(["It was 2h in the 12 months before."]);
  expect(told("range", 500)).toEqual(["It was 2h in the same time before."]);
  expect(told("all", null)).toEqual([
    "By the median, of 4 pull requests somebody reviewed.",
  ]);
});

test("nothing is said of first reviews where only bots gave any", () => {
  const waits = {
    read: true,
    span: { since: null, until: monday },
    steps: [{ stage: "pickup", n: 0, median: null, before: null }],
  } as unknown as PullWaits;
  const outline = { left_behind: null, bus_factor: null } as unknown as Outline;
  expect(findings({ outline, you: null, now: monday, span: "all", waits })).toEqual([]);
});

test("the finding over the hills names the places that took over", () => {
  const hills = {
    passed: {
      folder: "apps/server/",
      other: "apps/web/",
      month: Date.UTC(2026, 9, 1) / 1000,
      months: 2,
    },
    busiest: null,
  } as unknown as Hills;
  const anchor = Date.UTC(2026, 11, 20) / 1000;
  expect(hillsTitle(hills, "all", anchor)).toBe("apps/server took over from apps/web in October");
  const busiest = {
    passed: null,
    busiest: { folders: ["apps/server/", "packages/contracts/"], commits: 90, share: 0.61 },
  } as unknown as Hills;
  expect(hillsTitle(busiest, "all", anchor)).toBe(
    "apps/server and packages/contracts took 61% of the commits",
  );
});

test("a series keeps what a wider Window said and leaves holes outside this one", () => {
  const year = daySeries({
    base: 100,
    length: 6,
    from: 100,
    to: 105,
    days: { first: 100, counts: [1, 2, 3, 4, 5, 6] },
  });
  expect(year).toEqual([1, 2, 3, 4, 5, 6]);
  const narrow = daySeries({
    base: 100,
    length: 6,
    from: 103,
    to: 105,
    days: { first: 103, counts: [7, 0, 9] },
    before: year,
  });
  expect(narrow).toEqual([1, 2, 3, 7, 0, 9]);
  const alone = daySeries({
    base: 100,
    length: 3,
    from: 101,
    to: 102,
    days: { first: 101, counts: [4, 5] },
  });
  expect(0 in alone).toBe(false);
  expect(alone.slice(1)).toEqual([4, 5]);
});

test("the strip's last week ends on the last day", () => {
  const weeks = historyWeeks({ firstDay: 0, days: Array<number>(10).fill(1) });
  expect(weeks).toEqual({ weeks: [3, 7], startDay: -4 });
  expect(weekSpan(weeks, 3, 9)).toEqual([1, 2]);
});

const maya: PersonRef = { id: 1, name: "Maya Chen", colour: null, login: null };
const row = (at: number): CommitRow => ({
  sha: `${at}`,
  at,
  landed: at,
  offset: 0,
  personId: 1,
  subject: "x",
  kind: 0,
  merge: false,
  mainline: true,
  files: 1,
  added: 1,
  removed: 0,
});

test("dates are told on the Report's clock", () => {
  const justAfterMidnight = Date.UTC(2026, 8, 12, 18, 31) / 1000;
  expect(longDate(justAfterMidnight, 330)).toBe("13 September 2026");
  expect(longDate(justAfterMidnight)).toBe("12 September 2026");
  expect(ago(justAfterMidnight, justAfterMidnight + 6 * 3600, 330)).toBe("today");
  expect(ago(justAfterMidnight, justAfterMidnight + 6 * 3600)).toBe("yesterday");
});

test("one author's river says what Bots made beside them", () => {
  const river = {
    commits: 1650,
    people: 1,
    bus_factor: 1,
    held: 1650,
    rows: [{ person: { id: 1, name: "Maya Chen", colour: null, login: null }, commits: 1650 }],
    bands: [],
    led: [],
  } as unknown as River;
  expect(riverWords(river, 1, "1y", monday, 534)).toMatchObject({
    title: "You made every commit a person made",
    note: "1,650 commits in 12 months. Bots made 534 more.",
  });
  expect(riverWords(river, null, "all", monday)).toMatchObject({
    title: "Maya made every commit",
    note: "1,650 commits over all time.",
  });
});

test("nothing is compared with a Window the repository was not there for", () => {
  const year = {
    commits: 69,
    people: 1,
    first_time: 0,
    lines_added: 37_915,
    lines_removed: 10,
    uncounted_commits: 0,
  };
  const none = { ...year, commits: 0, people: 0, lines_added: 0, lines_removed: 0 };
  const landscape = { from: monday, now: year, before: none } as unknown as Landscape;
  const merged = { stats: null, merged: 3, before: 0, loading: false, why: "Not read" };
  expect(numbersOf(landscape, merged, monday + DAY).map((n) => n.change)).toEqual([
    null,
    null,
    null,
    null,
  ]);
  expect(numbersOf(landscape, merged, monday - 500 * DAY)[0]!.change).toBe("+69");
});

test("Bots' commits stand beside one person's own in a young repository", () => {
  const sole = { person: maya, commits: 1, share: 1, state: "active" as const };
  const rows = [row(monday + 7 * 3600), row(monday + 8 * 3600), row(monday + 10 * 3600)];
  const outline = { commits: 3, people: 1, most: sole };
  expect(youngWords(rows, { 1: maya }, outline, 1, monday + 11 * 3600).title).toBe(
    "You made one commit this morning, Bots two more",
  );
});

test("a young repository says who made how many commits, and when", () => {
  const rows = [row(monday + 7 * 3600), row(monday + 8 * 3600), row(monday + 10 * 3600)];
  const people = { 1: maya };
  const outline = { commits: 3, people: 1 };
  expect(youngWords(rows, people, outline, 1, monday + 11 * 3600).title).toBe(
    "You made three commits this morning",
  );
  expect(youngWords(rows, people, outline, null, monday + 2 * DAY).title).toBe(
    "Maya made three commits in three days",
  );
  expect(youngWords([row(monday)], people, { commits: 1, people: 1 }, 1, monday + 540).title).toBe(
    "You made the first commit nine minutes ago",
  );
});

test("young means under two weeks and few enough commits to draw", () => {
  expect(isYoung({ first_commit: monday, commits: 3 }, monday + 13 * DAY)).toBe(true);
  expect(isYoung({ first_commit: monday, commits: 3 }, monday + 14 * DAY)).toBe(false);
  expect(isYoung({ first_commit: monday, commits: 201 }, monday + DAY)).toBe(false);
  expect(isYoung({ first_commit: null, commits: 0 }, monday)).toBe(false);
});
