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

test("how long it takes says the first review and the slowest size", () => {
  expect(cycleLead(ATLAS_WAITS, "1y").title).toBe("The first review comes in 3h 40m, it was 9h");
  expect(sizeFinding(ATLAS_WAITS).title).toBe("A pull request over 1,000 lines takes four days");
  expect(monthFinding(monthsOf(ATLAS_WAITS))).toBe("It has come down since April");
});
