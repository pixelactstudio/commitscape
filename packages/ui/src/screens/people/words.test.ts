import { expect, test } from "vite-plus/test";
import {
  ago,
  busFactorTitle,
  fraction,
  joinedNote,
  joinedTitle,
  peopleTitle,
  percent,
  presenceNote,
  restNote,
  reviewTitle,
  stillHereNote,
} from "./words";

test("the lead says who still commits, singular and plural", () => {
  expect(peopleTitle({ people: 48, active: 19 }, "atlas")).toBe(
    "19 of the 48 people who built atlas still commit",
  );
  expect(peopleTitle({ people: 3, active: 1 }, "atlas")).toBe(
    "1 of the 3 people who built atlas still commits",
  );
  expect(peopleTitle({ people: 3, active: 3 }, "atlas")).toBe(
    "All 3 people who built atlas still commit",
  );
  expect(peopleTitle({ people: 3, active: 0 }, "atlas")).toBe(
    "Nobody who built atlas still commits",
  );
});

test("the note under it leaves out the states nobody has", () => {
  expect(presenceNote({ active: 19, quiet: 5, gone: 24 })).toBe(
    "5 more are Quiet, with a last commit 6 to 12 months ago. 24 have been Gone for longer.",
  );
  expect(presenceNote({ active: 0, quiet: 0, gone: 1 })).toBe(
    "1 has been Gone for longer than a year.",
  );
  expect(presenceNote({ active: 0, quiet: 0, gone: 0 })).toBe("");
});

test("shares read as people say them", () => {
  expect([percent(0.353), percent(0.02), percent(0.0004)]).toEqual(["35%", "2.0%", "<0.1%"]);
  expect([fraction(0.261), fraction(0.41)]).toEqual(["a quarter", "41%"]);
  expect(restNote(36, 2, 11)).toEqual({ count: "36 more", commits: "2 to 11 commits each" });
});

test("the phone's finding counts the fewest people with over 80%", () => {
  expect(busFactorTitle([0.35, 0.28, 0.19, 0.1, 0.08], 24)).toBe(
    "Three of 24 people made 82% of it",
  );
  expect(busFactorTitle([1], 1)).toBe("One person made all of it");
  expect(busFactorTitle([0.2], 24)).toBeNull();
});

test("the review finding takes the pair who review each other most", () => {
  const name = (l: string) => ({ p: "Priya", j: "Jordan", me: "You" })[l] ?? l;
  const pairs = [
    { reviewer: "p", author: "j", pulls: 118 },
    { reviewer: "j", author: "p", pulls: 97 },
    { reviewer: "me", author: "j", pulls: 200 },
  ];
  expect(reviewTitle(pairs, name)).toBe("Priya and Jordan review each other most");
  expect(reviewTitle(pairs.slice(2), name)).toBe("You review Jordan most");
  expect(reviewTitle([], name)).toBe("Nobody has reviewed anything here");
  const even = [
    { reviewer: "p", author: "j", pulls: 1 },
    { reviewer: "me", author: "p", pulls: 1 },
  ];
  expect(reviewTitle(even, name)).toBe("Who reviews whom");
});

test("joined and left speaks of the last year somebody left", () => {
  const years = [
    { year: 2025, joined: 4, left: 7 },
    { year: 2026, joined: 4, left: 0 },
  ];
  expect(joinedTitle(years)).toBe("In 2025 seven left and four joined");
  expect(joinedNote(years, 2026)).toContain("nobody has left in 2026 yet");
  expect(joinedTitle([{ year: 2026, joined: 1, left: 0 }])).toBe(
    "One person joined in 2026, and nobody has left",
  );
});

test("a moment is told against the one the Report looks from", () => {
  const day = () => "9 Sep 2019";
  expect(ago(1000, 1720, day)).toBe("12 minutes ago");
  expect(ago(0, 90_000, day)).toBe("yesterday");
  expect(ago(0, 1e9, day)).toBe("9 Sep 2019");
});

test("who is still here is said of those before the newest year, or of all of them when there is no year before", () => {
  expect(
    stillHereNote({ people: 1949, active: 101 }, { year: 2026, came: 80, here: 70 }),
  ).toBe(
    "Of the 1,869 who came before 2026, 31 are still here. Choose a layer to see its people in the list.",
  );
  expect(
    stillHereNote({ people: 1819, active: 1707 }, { year: 2026, came: 1819, here: 1707 }),
  ).toBe("All of them came in 2026, and 1,707 are still here.");
});
