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
  expect(notes[2]?.title).toBe("You look after 2 of its 14 files");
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

test("how long it takes says the first review and the slowest size", () => {
  expect(cycleLead(ATLAS_WAITS, "1y").title).toBe("The first review comes in 3h 40m, it was 9h");
  expect(sizeFinding(ATLAS_WAITS).title).toBe(
    "A pull request of 1,000 lines or more takes four days",
  );
  expect(monthFinding(monthsOf(ATLAS_WAITS))).toBe("It has come down since January");
});
