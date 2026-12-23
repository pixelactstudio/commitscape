import { expect, test } from "vite-plus/test";
import { changeBands, latelyTitle, looksAfter, without } from "./words";

const jordan = { name: "Jordan Ellis", you: false };

const next = (parts: number) => ({
  person: { id: 2, name: "Priya Nair", colour: null, login: null },
  parts,
  lines: 10,
});

test("what a person looks after, for them and for you", () => {
  expect(looksAfter(jordan, 10, 503, "atlas")).toBe("Jordan looks after 10 parts of atlas");
  expect(looksAfter({ name: "Maya", you: true }, 1, 3, "atlas")).toBe(
    "You look after 1 part of atlas",
  );
  expect(looksAfter(jordan, 0, 1, "atlas")).toBe("Jordan is the main owner of 1 file");
});

test("what would fall without them, Active and after they left", () => {
  expect(without(jordan, true, [], 10, next(9), false)).toBe(
    "Without Jordan, nine of the ten would fall to Priya",
  );
  expect(without(jordan, true, [], 3, next(3), true)).toBe(
    "Without Jordan, all three would fall to you",
  );
  expect(without(jordan, false, [], 10, next(9), false)).toBe(
    "Priya knows nine of Jordan’s ten parts next",
  );
  expect(without(jordan, true, [], 2, null, false)).toBe("Nobody else Active knows Jordan’s parts");
});

test("the last four weeks, and the groups of a file's commits", () => {
  expect(latelyTitle(jordan, { days: 28, commits: 64, of: 100, share: 0.64 })).toBe(
    "Jordan made 64% of the commits in the last four weeks",
  );
  expect(latelyTitle(jordan, { days: 28, commits: 0, of: 0, share: 0 })).toBe(
    "Nobody committed in the last four weeks",
  );
  expect(changeBands(40).map((b) => b.words)).toEqual(["None", "1 to 7", "8 to 14", "15 to 40"]);
});
