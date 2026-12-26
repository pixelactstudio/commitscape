import { expect, test } from "vite-plus/test";
import {
  ATLAS_WAITS,
  HEADER_2852,
  INSIGHT_2852,
  LIVE_2852,
  PULL_TREE,
  PULLS_NOW,
} from "../../gallery/atlas/pulls";
import {
  cycleLead,
  folderNote,
  lateFinding,
  monthFinding,
  monthNote,
  monthsOf,
  sizeFinding,
  usualWait,
} from "./cycle";
import { foldersOf, reviewNotes } from "./insight";
import { journeyOf } from "./journey";
import { landingOf } from "./land";

test("before a review: Hotspots, the file left out, yours and the tests", () => {
  const notes = reviewNotes({
    insight: INSIGHT_2852,
    you: "maya",
    it: true,
    behind: 3,
    mergeable: "yes",
  });
  expect(notes.map((n) => n.key)).toEqual(["hotspots", "missing", "yours", "behind", "tests"]);
  expect(notes[0]?.title).toBe("It changes two Hotspots");
  expect(notes[2]?.title).toBe("Two of the files are yours");
});

test("the files you look after are never counted out of none", () => {
  const titleOf = (over: object) =>
    reviewNotes({ insight: { ...INSIGHT_2852, ...over }, you: "maya" }).find(
      (n) => n.key === "yours",
    )?.title;
  expect(titleOf({})).toBe("You look after 2 of its 14 files");
  expect(titleOf({ files: [], filesTotal: 0 })).toBe("You look after 2 of the files");
});

test("files are grouped by folder, yours first", () => {
  const folders = foldersOf(INSIGHT_2852, "maya");
  expect(folders.map((f) => f.folder)).toEqual(["router/loaders", "server/actions", "server/http"]);
  expect(folders[0]?.note).toBe("Yours");
});

test("the small land holds the folders changed most, with one pin each", () => {
  const land = landingOf(PULL_TREE, INSIGHT_2852, "maya");
  expect(land.places).toBe(3);
  expect(land.files.filter((f) => f.pin)).toHaveLength(3);
  expect(land.mine).toBe(true);
});

test("the journey marks the step it is at", () => {
  const journey = journeyOf({
    h: HEADER_2852,
    waits: ATLAS_WAITS,
    live: LIVE_2852,
    now: PULLS_NOW,
  });
  expect(journey.steps.map((s) => s.state)).toEqual(["done", "done", "now", "next", "next"]);
  expect(journey.title).toBe("It waits for a first review, and is later than usual");
});

test("the checks say how long they took beside how long they usually take", () => {
  const checks = (seconds: number | null, state = HEADER_2852.checks) =>
    journeyOf({
      h: { ...HEADER_2852, checks: state },
      waits: { ...ATLAS_WAITS, checks: seconds },
      live: LIVE_2852,
      now: PULLS_NOW,
    }).steps[1]?.when;
  expect(checks(480)).toBe("6 minutes, usually 8");
  expect(checks(2 * 3600)).toBe("6 minutes, usually 2 hours");
  expect(checks(null)).toBe("6 minutes");
  expect(checks(480, "pending")).toBe("Usually 8 minutes");
});

test("a wait of under a minute is said so and never as 0m", () => {
  const waits = (median: number) => ({
    ...ATLAS_WAITS,
    steps: ATLAS_WAITS.steps.map((s) => ({ ...s, median })),
  });
  const firstAt = HEADER_2852.createdAt + 3600;
  const approved = (gap: number) =>
    journeyOf({
      h: {
        ...HEADER_2852,
        firstReviewAt: firstAt,
        decision: "approved",
        reviews: [
          {
            login: "maya",
            reviews: 2,
            firstAt,
            lastAt: null,
            state: "approved",
            approvedAt: firstAt + gap,
          },
        ],
      },
      waits: waits(5),
      live: LIVE_2852,
      now: PULLS_NOW,
    }).steps.map((s) => s.when);
  expect(approved(20)[3]).toBe("Under a minute later");
  expect(approved(600)[3]).toBe("10m later");
  const waiting = journeyOf({
    h: { ...HEADER_2852, firstReviewAt: null, decision: null, reviews: [] },
    waits: waits(5),
    live: LIVE_2852,
    now: PULLS_NOW,
  }).steps.map((s) => s.when);
  expect(waiting[2]).toBe("Usually within a minute");
  expect(waiting[3]).toBe("Usually under a minute later");
});

test("how long it takes says the first review and the slowest size", () => {
  expect(cycleLead(ATLAS_WAITS, "1y").title).toBe("The first review comes in 3h 40m, it was 9h");
  expect(sizeFinding(ATLAS_WAITS).title).toBe("A pull request over 1,000 lines takes four days");
  expect(monthFinding(monthsOf(ATLAS_WAITS))).toBe("It has come down since April");
});

test("a median of a few reviews is not called usual, and none is said plainly", () => {
  const over = (n: number, median: number | null) => ({
    ...ATLAS_WAITS,
    steps: ATLAS_WAITS.steps.map((s) => (s.stage === "pickup" ? { ...s, n, median } : s)),
  });
  expect(usualWait(over(4, 3600))).toBeNull();
  expect(usualWait(over(5, 3600))).toBe(3600);
  const journey = journeyOf({
    h: HEADER_2852,
    waits: over(4, 3600),
    live: LIVE_2852,
    now: PULLS_NOW,
  });
  expect(journey.title).toBe("It waits for a first review");
  expect(journey.steps[2]?.when).toBe("Nobody has looked yet");
  expect(cycleLead(over(0, null), "all").title).toBe("Nobody has reviewed a pull request yet");
  expect(cycleLead(over(0, null), "1y").title).toBe("Nobody reviewed a pull request in 12 months");
  expect(lateFinding({ past: null, total: 0, folder: null, longest: [] }).title).toBe(
    "No usual wait yet",
  );
});

test("months of more than one year carry it, and those left out are told", () => {
  const month = (year: number, m: number) => ({
    start: Date.UTC(year, m, 1) / 1000,
    pulls: 1,
    median: 3600,
  });
  const waits = {
    ...ATLAS_WAITS,
    months: [month(2024, 0), { ...month(2024, 1), median: null }, month(2025, 6)],
  };
  expect(monthsOf(waits).map((m) => [m.label, m.name])).toEqual([
    ["Jan 2024", "January 2024"],
    ["Jul 2025", "July 2025"],
  ]);
  expect(monthNote(waits, null)).toContain("Months without a review are left out.");
  expect(monthNote(ATLAS_WAITS, null)).not.toContain("left out");
  expect(monthsOf(ATLAS_WAITS)[0]?.label).toBe("Jan");
});

test("the folders say how many pull requests they are told over", () => {
  expect(folderNote({ ...ATLAS_WAITS, folderPulls: { n: 12, of: 46 } })).toBe(
    " Over 12 of the 46 reviewed, those whose files were read.",
  );
  expect(folderNote({ ...ATLAS_WAITS, folderPulls: { n: 46, of: 46 } })).toBe("");
});
