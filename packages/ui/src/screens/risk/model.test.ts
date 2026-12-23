import { expect, test } from "vite-plus/test";
import type { Fall, Falls, Land } from "@commitscape/data";
import { choices, headline, landOf, shareWords, whoNext } from "./model";

const fall = (id: number, lines: number, over: Partial<Fall> = {}): Fall => ({
  person: { id, name: id === 1 ? "Jordan Ellis" : `Person ${id}`, colour: null, login: `p${id}` },
  lines,
  files: 1,
  share: lines / 100,
  nobody_after: (24 + lines) / 100,
  by_folder: [lines, 0],
  parts: [],
  parts_total: 10,
  lost: [],
  next: { person: { id: 2, name: "Priya Nair", colour: null, login: null }, parts: 9, lines: 5 },
  ...over,
});

const falls: Falls = {
  lines: 100,
  nobody: 24,
  folders: [
    { path: "core/", lines: 60, nobody: 4 },
    { path: "web/", lines: 40, nobody: 20 },
  ],
  people: [fall(1, 26), fall(2, 20), fall(3, 10), fall(4, 5), fall(5, 4), fall(6, 1)],
  people_total: 6,
};

test("the finding says in words how much code would be left without an owner", () => {
  const jordan = falls.people[0]!;
  expect(headline(falls, jordan, false)).toBe(
    "Without Jordan, half the code would have no Active owner",
  );
  expect(headline(falls, jordan, true)).toBe(
    "Without you, half the code would have no Active owner",
  );
  expect(headline(falls, null, false)).toBe("A quarter of the code has no Active owner");
  expect(headline({ ...falls, nobody: 0 }, null, false)).toBe(
    "Every line of code has an Active owner",
  );
  expect(shareWords(0.41)).toBe("41% of the code");
});

test("who would know the parts next is named", () => {
  expect(whoNext(falls, falls.people[0]!, false)).toBe(
    "Priya knows 9 of Jordan’s 10 parts best after them.",
  );
  expect(whoNext(falls, null, false)).toBeNull();
});

test("the reader and the chosen person are always among the choices", () => {
  const ids = (chosen: Fall | null, viewer: string | null) =>
    choices(falls.people, chosen, viewer, new Map()).map((p) => p.person.id);
  expect(ids(null, null)).toEqual([1, 2, 3, 4]);
  expect(ids(falls.people[4]!, null)).toEqual([1, 2, 3, 5]);
  expect(ids(falls.people[4]!, "P6")).toEqual([1, 2, 5, 6]);
});

test("the land keeps what each folder holds, listed files and the rest together", () => {
  const land: Land = {
    window: "1y",
    files: 12,
    lines: 100,
    commits: 1,
    land: [
      { path: "core/a.rs", lines: 20, commits: 1, person: 1, state: "active" },
      { path: "web/b.rs", lines: 10, commits: 1, person: 7, state: "gone" },
    ],
    rest: [
      { folder: "core/", files: 4, lines: 40, commits: 0 },
      { folder: "web/", files: 6, lines: 30, commits: 0 },
    ],
    people: [],
  };
  const chosen = falls.people[0]!;
  const { files, standing } = landOf(land, falls, chosen);
  const by = (folder: string, stands: string) =>
    Math.round(
      files.reduce(
        (a, f, i) => a + (f.folder === folder && standing[i] === stands ? f.lines : 0),
        0,
      ),
    );
  expect(by("core", "goes")).toBe(26);
  expect(by("core", "none")).toBe(4);
  expect(by("core", "stays")).toBe(30);
  expect(by("web", "none")).toBe(20);
  expect(by("web", "stays")).toBe(20);
  expect(files.find((f) => f.id === "core/a.rs")?.region).toBe("");
  expect(new Set(files.filter((f) => f.rest).map((f) => f.region))).toEqual(
    new Set(["rest:goes", "rest:none", "rest:stays"]),
  );
});
