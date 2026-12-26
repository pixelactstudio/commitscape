import { expect, test } from "vite-plus/test";
import { ATLAS_BOARD, ATLAS_WAITS } from "../../gallery/atlas/pulls";
import { FIRST_SHOWN, groupsOf, leadOf } from "./board";
import { boardAbout, boardOf, firstBoard, pairsOf, waitsInShort } from "./briefs";
import { usualWait } from "./cycle";

test("the first board says the same of every pull request and has whole rows for those in view", () => {
  const drawn = boardOf(firstBoard(ATLAS_BOARD));
  expect(leadOf(drawn, ATLAS_BOARD.at)).toEqual(leadOf(ATLAS_BOARD, ATLAS_BOARD.at));
  const whole = groupsOf(ATLAS_BOARD.rows);
  expect(
    groupsOf(drawn.rows).map((g) => [g.group, g.rows.map((r) => [r.number, r.title, r.since])]),
  ).toEqual(whole.map((g) => [g.group, g.rows.map((r) => [r.number, r.title, r.since])]));
  for (const [i, g] of groupsOf(drawn.rows).entries())
    expect(g.rows.slice(0, FIRST_SHOWN[g.group])).toEqual(
      whole[i]!.rows.slice(0, FIRST_SHOWN[g.group]),
    );
});

test("a board about one pull request keeps its row and the order of them all", () => {
  const { number, group } = ATLAS_BOARD.rows[2]!;
  const about = boardAbout(ATLAS_BOARD, [number]);
  expect(about.rows).toEqual([ATLAS_BOARD.rows[2]]);
  expect(about.order).toHaveLength(ATLAS_BOARD.rows.length);
  expect(about.order[2]).toEqual({ number, group });
  expect(about.counts).toEqual(ATLAS_BOARD.counts);
  expect(boardAbout(ATLAS_BOARD, []).order).toEqual([]);
});

test("the waits in short have the same medians and none of the waits", () => {
  const short = waitsInShort(ATLAS_WAITS);
  expect(usualWait(short)).toBe(usualWait(ATLAS_WAITS));
  expect(usualWait(short, "review")).toBe(usualWait(ATLAS_WAITS, "review"));
  expect(short.steps.flatMap((s) => [...s.waits, ...(s.before?.waits ?? [])])).toEqual([]);
});

test("the pairs of an author are those who read their pull requests", () => {
  const pairs = {
    span: ATLAS_WAITS.span,
    read: true,
    people: [],
    peopleTotal: 3,
    pairs: [
      { reviewer: "a", author: "Zed", pulls: 4 },
      { reviewer: "b", author: "kim", pulls: 2 },
    ],
    pairsTotal: 2,
  };
  expect(pairsOf(pairs, "zed").pairs).toEqual([pairs.pairs[0]]);
});
