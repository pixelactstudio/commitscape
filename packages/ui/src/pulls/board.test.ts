import { expect, test } from "vite-plus/test";
import { boardOf, boardRow, PULLS_NOW } from "../../gallery/atlas/pulls";
import { checksOf, groupsOf, leadOf, matches, moreOf } from "./board";

const row = (number: number, group: "you" | "first_review" | "idle", waited: number) =>
  boardRow({
    number,
    title: "Stream errors past the shell",
    group,
    author: "sam",
    lines: 96,
    waited,
    folders: ["render/stream"],
    asked: ["maya"],
    label: "bug",
  });

test("words are looked for in the title, number, people, labels and folders", () => {
  const r = row(2847, "you", 26);
  for (const q of ["shell", "#2847", "sam", "maya", "bug", "render/stream", "stream bug"])
    expect(matches(r, { q }, PULLS_NOW)).toBe(true);
  expect(matches(r, { q: "graphql" }, PULLS_NOW)).toBe(false);
});

test("filters narrow by person, size, review and age", () => {
  const r = row(2847, "you", 26);
  expect(matches(r, { author: "SAM", reviewer: "maya", size: "m" }, PULLS_NOW)).toBe(true);
  expect(matches(r, { review: "none" }, PULLS_NOW)).toBe(true);
  expect(matches(r, { review: "approved" }, PULLS_NOW)).toBe(false);
  expect(matches(r, { stale: true }, PULLS_NOW)).toBe(false);
  expect(matches(row(1, "idle", 24 * 120), { stale: true }, PULLS_NOW)).toBe(true);
  expect(matches(r, { draft: true }, PULLS_NOW)).toBe(false);
});

test("groups come in the order of who acts next, and empty ones are left out", () => {
  const rows = [row(1, "idle", 900), row(2, "you", 5), row(3, "first_review", 9)];
  expect(groupsOf(rows).map((g) => g.group)).toEqual(["you", "first_review", "idle"]);
});

test("a long group is shown 50 at a time", () => {
  expect(moreOf(9)).toEqual({ label: "Show 9 more", add: 9 });
  expect(moreOf(1234)).toEqual({ label: "Show 50 more of 1,234", add: 50 });
});

test("the finding says what waits for the viewer, or the count for a visitor", () => {
  const rows = [row(1, "you", 26), row(2, "first_review", 72)];
  expect(leadOf(boardOf(rows), PULLS_NOW).title).toBe("1 of 2 waits for you");
  expect(leadOf(boardOf([rows[1]!]), PULLS_NOW).title).toBe("Nothing waits for you");
  expect(leadOf(boardOf(rows, { you: null }), PULLS_NOW).title).toBe("2 open pull requests");
  expect(leadOf(boardOf(rows), PULLS_NOW + 3 * 86_400).sub).toBe(
    "The longest of yours has waited 4 days.",
  );
});

test("checks say how many failed", () => {
  expect(
    checksOf({ checks: "failure", checkCounts: { passed: 13, failed: 1, running: 0, total: 14 } })
      .words,
  ).toBe("1 of 14 checks failed");
  const counts = { passed: 29, failed: 2, running: 0, total: 31 };
  expect(checksOf({ checks: "pending", checkCounts: counts })).toEqual({
    state: "failed",
    failed: 2,
    words: "2 of 31 checks failed",
  });
  expect(
    checksOf({ checks: "pending", checkCounts: { ...counts, passed: 20, running: 9 } }).words,
  ).toBe("2 of 31 checks failed, 9 running");
  expect(checksOf({ checkCounts: { passed: 1, failed: 0, running: 0, total: 1 } }).words).toBe(
    "1 check passed",
  );
  expect(checksOf({ checks: "success" }).words).toBe("Checks passed");
  expect(checksOf({}).state).toBe("none");
});
