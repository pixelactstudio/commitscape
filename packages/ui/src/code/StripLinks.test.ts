import { expect, test } from "vite-plus/test";
import { pullsOf, releasesOf } from "./StripLinks";

test("a file's pull requests are listed once each, newest first", () => {
  const pull = (number: number) => ({ number, title: `#${number}`, state: null });
  expect(
    pullsOf([{ pull: pull(9) }, { pull: null }, { pull: pull(4) }, { pull: pull(9) }]).map(
      (p) => p.number,
    ),
  ).toEqual([9, 4]);
});

test("a file's releases are listed once each, newest first", () => {
  expect(
    releasesOf([{ released: null }, { released: "v2" }, { released: "v2" }, { released: "v1" }]),
  ).toEqual(["v2", "v1"]);
});
