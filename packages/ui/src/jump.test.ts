import { expect, test } from "vite-plus/test";
import { jumpSource, type Jump } from "./jump";

const jump = (id: string, label: string, group: string): Jump => ({
  id,
  label,
  auxiliaryData: { group, to: {} },
});

test("⌘K matches every word typed, in any order, once the list arrives", async () => {
  let arrive: (list: Jump[]) => void = () => {};
  const source = jumpSource(new Promise((ok) => (arrive = ok)));
  const early = source.search("example bob");
  arrive([
    jump("screen:people", "People", "Screens"),
    jump("person:1", "Bob Example", "People"),
    jump("person:2", "Alice Example", "People"),
    jump("file:src/bob.rs", "src/bob.rs", "Files"),
  ]);
  expect((await early).map((j) => j.id)).toEqual(["person:1", "commits:example bob"]);
  expect((await source.search("BOB")).map((j) => j.id)).toEqual([
    "person:1",
    "file:src/bob.rs",
    "commits:BOB",
  ]);
  expect((await source.bootstrap()).map((j) => j.id)).toEqual(["screen:people"]);
});

test("matches that begin with the first word come before the others", async () => {
  const source = jumpSource(
    Promise.resolve([
      jump("file:src/dana.rs", "src/dana.rs", "Files"),
      jump("person:2", "Jordan Danford", "People"),
      jump("person:1", "Dana Wood", "People"),
    ]),
  );
  expect((await source.search("dan")).map((j) => j.id)).toEqual([
    "person:1",
    "file:src/dana.rs",
    "person:2",
    "commits:dan",
  ]);
});
