import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { CommitsView, type CommitsViewProps, type ListCommit, type ListDay } from "./CommitsView";

const DAY = 20_000;

const commit = (i: number): ListCommit => ({
  sha: `${i}`.padStart(40, "0"),
  title: `Commit number ${i}`,
  pull: null,
  person: { name: "Ana Vale", login: null },
  kind: "Fix",
  added: 3,
  removed: 1,
  time: "10:00",
  hour: 10,
});

const day = (n: number, rows: number, count = rows, cut = false): ListDay => ({
  day: DAY - n,
  title: `Day ${n}`,
  count,
  release: null,
  rows: Array.from({ length: rows }, (_, i) => commit(n * 1000 + i)),
  cut,
});

const noop = () => {};

const base: CommitsViewProps = {
  title: "30 commits by 2 people",
  sub: "All of them are in a release.",
  query: "",
  onQuery: noop,
  history: null,
  onJump: noop,
  days: [day(0, 2), day(1, 300, 300)],
  hrefOf: () => "",
  releaseHref: () => undefined,
  error: null,
  nothing: null,
  selected: null,
  onPick: noop,
  more: null,
  finish: "That is the first commit.",
};

const html = (over: Partial<CommitsViewProps> = {}) =>
  renderToStaticMarkup(<CommitsView {...base} {...over} />);

test("a day of hundreds shows its first few and a button that says how many are left", () => {
  const out = html({ days: [day(0, 2), day(1, 300, 300)] });
  expect(out).toContain("Commit number 1000");
  expect(out).toContain("Commit number 1002");
  expect(out).not.toContain("Commit number 1003");
  expect(out).toContain("Show 40 of 297 more");
});

test("only the commits near the screen stand in the document, however many are loaded", () => {
  const days = Array.from({ length: 4000 }, (_, i) => day(i, 3));
  const out = html({ days });
  const rows = out.match(/data-sha=/g) ?? [];
  expect(rows.length).toBeGreaterThan(5);
  expect(rows.length).toBeLessThan(80);
});

test("a list with more to read says it is reading, and one at its end says so quietly", () => {
  expect(html({ more: { onMore: noop, busy: true, loaded: 100 } })).toContain(
    "Reading older commits",
  );
  expect(html()).toContain("That is the first commit.");
  expect(html({ more: { onMore: noop, busy: false, failed: true, loaded: 100 } })).toContain(
    "The older commits could not be read.",
  );
});

test("a list that waits has its final height from the first frame", () => {
  const out = html({ days: null });
  expect(out).toContain('aria-busy="true"');
  expect(out).toContain("min-height:calc(100dvh - 13rem)");
});

test("the kind of a commit is left out of a row once the list is narrower than 900 px", () => {
  const out = html();
  expect(out).toContain("@max-[900px]:hidden");
  expect(out).not.toContain("@max-2xl:hidden");
});
