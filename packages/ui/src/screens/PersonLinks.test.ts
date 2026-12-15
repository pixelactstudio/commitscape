import { expect, test } from "vite-plus/test";
import type { FileOwner } from "@commitscape/data";
import { worksWith } from "./PersonLinks";

const owner = (id: number, name: string, commits: number): FileOwner => ({
  person: { id, name, colour: null, login: null },
  commits,
  share: 0.5,
  state: "active",
  last_commit: null,
});

test("the people who own the same files come first, by files shared then commits, the person left out", () => {
  const found = worksWith(1, [
    [owner(1, "Ada", 9), owner(2, "Bob", 3), owner(3, "Cy", 1)],
    [owner(1, "Ada", 4), owner(3, "Cy", 8)],
    [owner(4, "Dee", 20)],
  ]);
  expect(found.map((w) => [w.person.name, w.files, w.commits])).toEqual([
    ["Cy", 2, 9],
    ["Dee", 1, 20],
    ["Bob", 1, 3],
  ]);
});
