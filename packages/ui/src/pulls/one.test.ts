import { expect, test } from "vite-plus/test";
import {
  ATLAS_WAITS,
  HEADER_2852,
  INSIGHT_2852,
  LIVE_2852,
  PULL_TREE,
  PULLS_NOW,
} from "../../gallery/atlas/pulls";
import { cycleLead, monthFinding, monthsOf, sizeFinding } from "./cycle";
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
