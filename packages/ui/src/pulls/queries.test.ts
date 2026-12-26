import { expect, test } from "vite-plus/test";
import type { GitSource } from "../git/source";
import { gitKey } from "../git/source";
import { changesQuery, listPagesQuery, listQuery, pairsQuery } from "./queries";

const git = { id: "gh:acme/rocket@git1" } as unknown as GitSource;

test("the reviewers a pull request reads are kept under an address of their own, not the People page's", () => {
  expect(pairsQuery(git, { window: "1y" }, "ada").queryKey).not.toEqual(
    gitKey(git, "review-pairs", JSON.stringify({ window: "1y" })),
  );
});

test("a list read down page by page is kept under one address whatever page it is on", () => {
  const a = listPagesQuery(git, { state: "merged", page: 1, per: 50 }).queryKey;
  const b = listPagesQuery(git, { state: "merged", page: 4, per: 50 }).queryKey;
  expect(a).toEqual(b);
  expect(a).not.toEqual(listQuery(git, { state: "merged", per: 50 }).queryKey);
});

test("the changes of two pull requests are kept apart", () => {
  expect(changesQuery(git, 1).queryKey).not.toEqual(changesQuery(git, 2).queryKey);
});
