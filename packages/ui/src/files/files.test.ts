import { describe, expect, test } from "vite-plus/test";
import type { BlameRange, FileRow } from "@commitscape/data";
import { densityStep, gather, layoutFolderStrip } from "../drawings/folderStripLayout";
import { byWho, byYear, chosenLines, notesOf, partAt, partsOf, thisYear } from "./fileModel";
import { filesTitle, foldersAbove, foundFiles, OUTSIDE, stripOf, treeRows } from "./model";
import { FOLDERS_ANSWER, LOADERS_FACTS, ROUTER_FACTS } from "./sample";
import { ago, agoIn, fileSentence, lastWords, onlyBigCommits, windowStart } from "./words";

const NOW = Date.UTC(2026, 11, 10) / 1000;
const day = (n: number) => NOW - n * 86_400;

describe("the strip", () => {
  const folder = (id: string, lines: number) => ({
    id,
    name: id,
    lines,
    parts: [{ id: `${id}a`, name: "a", lines, density: lines }],
  });

  test("gives each folder the width of its lines, the parts inside it filling it", () => {
    const { blocks, segments } = layoutFolderStrip([folder("a/", 300), folder("b/", 100)], 404);
    expect(blocks.map((b) => [b.id, b.x, b.width])).toEqual([
      ["a/", 0, 300],
      ["b/", 304, 100],
    ]);
    expect(segments.map((s) => s.width)).toEqual([300, 100]);
    expect(segments.map((s) => s.step)).toEqual([6, 4]);
  });

  test("draws the folders too narrow to touch as one", () => {
    const many = [
      folder("big/", 10_000),
      ...Array.from({ length: 40 }, (_, i) => folder(`${i}/`, 1)),
    ];
    expect(gather(many, 1000).map((f) => f.name)).toEqual(["big/", "40 more"]);
  });

  test("steps the colour by where a part stands among all of them", () => {
    expect([1, 0.8, 0.5, 0.3, 0.1].map(densityStep)).toEqual([6, 5, 4, 3, 2]);
  });

  test("keeps what is outside the folders inside them as one part with no number", () => {
    const [render] = stripOf(FOLDERS_ANSWER);
    expect(render?.name).toBe("render");
    expect(render?.parts.reduce((a, p) => a + p.lines, 0)).toBe(render?.lines);
  });

  test("gives the code outside every folder a part that can be pressed and is named for where it is", () => {
    const told = { ...FOLDERS_ANSWER, lines: FOLDERS_ANSWER.lines * 2 };
    expect(stripOf(told).at(-1)).toMatchObject({
      id: OUTSIDE,
      name: "outside",
      parts: [{ id: OUTSIDE, density: null }],
    });
    expect(stripOf({ ...told, place: "apps/" }).at(-1)?.name).toBe("outside apps");
  });
});

describe("the list of files", () => {
  test("says which folder is largest and which changes the most", () => {
    expect(filesTitle(FOLDERS_ANSWER)).toBe(
      "render is the largest folder, router changes the most",
    );
    expect(filesTitle({ ...FOLDERS_ANSWER, folders: [], files: 1 })).toBe("1 file");
    expect(filesTitle({ ...FOLDERS_ANSWER, folders: [], files: 0 })).toBe("No files yet");
    const only = FOLDERS_ANSWER.folders[0]!;
    expect(filesTitle({ ...FOLDERS_ANSWER, folders: [only] })).toBe("render is the only folder");
    expect(filesTitle({ ...FOLDERS_ANSWER, folders: [only], files: only.files })).toBe(
      "Everything is in render",
    );
  });

  test("opens a folder in place, its folders then its files, the Hotspots first", () => {
    const rows = treeRows({
      told: FOLDERS_ANSWER,
      open: new Set(["router/", "router/loaders/"]),
      opened: new Map([
        ["router/", { state: "ready", facts: ROUTER_FACTS }],
        ["router/loaders/", { state: "ready", facts: LOADERS_FACTS }],
      ]),
      all: new Set(),
      yours: null,
      root: null,
    });
    const at = rows.findIndex((r) => r.id === "router/");
    expect(rows.slice(at, at + 4).map((r) => [r.kind, "name" in r ? r.name : "", r.depth])).toEqual(
      [
        ["folder", "router", 0],
        ["folder", "match", 1],
        ["folder", "loaders", 1],
        ["file", "revalidate.ts", 2],
      ],
    );
    expect(rows.find((r) => r.kind === "more")).toMatchObject({ words: "65 more files" });
  });

  test("lists every folder and file at the root, counted or not, whatever the Top folders are", () => {
    const [first] = ROUTER_FACTS.folders;
    const [file] = LOADERS_FACTS.rows;
    const root = {
      ...ROUTER_FACTS,
      path: "",
      folders: [{ ...first!, path: "packages/" }],
      folders_total: 1,
      rows: [{ ...file!, path: "README.md" }],
      rows_total: 1,
    };
    const rows = treeRows({
      told: FOLDERS_ANSWER,
      open: new Set(["public/"]),
      opened: new Map(),
      all: new Set(),
      yours: null,
      root: { state: "ready", facts: root },
      head: {
        paths: ["README.md", "packages/a.ts", "pnpm-lock.yaml", "public/logo.png"],
        lines: [1, 2, 3, null],
        last: [1, 2, 3, 4],
      },
    });
    expect(rows.map((r) => [r.id, r.depth])).toEqual([
      ["packages/", 0],
      ["README.md", 0],
      ["public/", 0],
      ["public/logo.png", 1],
      ["pnpm-lock.yaml", 0],
    ]);
  });

  test("names every folder above a path", () => {
    expect(foldersAbove("a/b/c.ts")).toEqual(["a/", "a/b/"]);
    expect(foldersAbove("a/b/")).toEqual(["a/"]);
  });

  test("finds by name over every file and narrows by what the File table knows", () => {
    const tree = {
      paths: ["src/app.ts", "src/app.test.ts", "docs/a.md"],
      lines: [10, 20, null],
      last: [1, 2, 3],
      lang: [0, 0, 1],
      langs: ["typescript", "markdown"],
    };
    const row = (path: string, id: number) =>
      ({
        path,
        lines: 5,
        churn: 3,
        last_touched: 9,
        hot: false,
        owner: { person: { id, name: "Ada" } },
      }) as unknown as FileRow;
    const narrow = { q: "", who: null, lang: null, role: null };
    expect(foundFiles(tree, [row("src/app.ts", 1)], narrow).total).toBe(3);
    expect(foundFiles(tree, [row("src/app.ts", 1)], { ...narrow, who: 1 }).rows).toEqual([
      expect.objectContaining({ path: "src/app.ts", commits: 3 }),
    ]);
    expect(foundFiles(tree, [], { ...narrow, lang: "markdown" }).rows.map((r) => r.path)).toEqual([
      "docs/a.md",
    ]);
    expect(foundFiles(tree, [], { ...narrow, q: "apptest" }).rows[0]?.path).toBe("src/app.test.ts");
  });
});

const range = (from: number, to: number, at: number, login: string): BlameRange => ({
  from,
  to,
  at,
  sha: "abc1234def",
  subject: "Change",
  person: { name: `${login} Smith`, login },
});

describe("one file", () => {
  const ranges = [range(1, 2, day(1), "ada"), range(3, 6, day(800), "bo")];

  test("colours the lines by year, newest strongest, and says how much is this year", () => {
    const painted = byYear(ranges, 7);
    expect(painted.legend).toEqual([
      { label: "2026", token: "data-amount-6" },
      { label: "2024", token: "data-amount-5" },
    ]);
    expect(painted.tones.slice(0, 3)).toEqual(["data-amount-6", "data-amount-6", "data-amount-5"]);
    expect(painted.tones[6]).toBeNull();
    expect(painted.runs).toEqual([
      { lines: 2, token: "data-amount-6" },
      { lines: 4, token: "data-amount-5" },
      { lines: 1, token: "data-track" },
    ]);
    expect(thisYear(ranges, 7, NOW)).toBeCloseTo(2 / 6);
  });

  test("colours the lines by who, you in your colour", () => {
    const painted = byWho(ranges, 6, (p) => p.login === "ada");
    expect(painted.legend).toEqual([
      { label: "You", token: "data-you" },
      { label: "bo Smith", token: "data-amount-6" },
    ]);
  });

  test("notes who wrote a run where the writer or month changes", () => {
    expect(notesOf(ranges, NOW, (p) => p.login === "ada").map((n) => [n.line, n.words])).toEqual([
      [1, "You, yesterday"],
      [3, "bo, October 2024"],
    ]);
  });

  test("names the parts a file declares at its left edge", () => {
    const parts = partsOf(
      [
        "import x from 'y';",
        "",
        "export async function readLoaders() {",
        "  function inner() {}",
        "}",
        "class Store {}",
      ],
      "typescript",
    );
    expect(parts).toEqual([
      { name: "top of the file", from: 0 },
      { name: "readLoaders", from: 2 },
      { name: "Store", from: 5 },
    ]);
    expect(partsOf(["func (r *Repo) Open() {", "func Close() {"], "go").map((p) => p.name)).toEqual(
      ["Open", "Close"],
    );
    expect(
      partsOf(["# One", "```", "# not a heading", "```", "## Two"], "markdown").map((p) => p.name),
    ).toEqual(["One", "Two"]);
    expect(partsOf(["const a = 1;"], "typescript")).toEqual([]);
    expect(partAt(parts, 4)?.name).toBe("readLoaders");
  });

  test("keeps a chosen range inside the file", () => {
    expect(chosenLines(undefined, 3, 10)).toBeNull();
    expect(chosenLines(12, undefined, 10)).toBeNull();
    expect(chosenLines(8, 3, 10)).toEqual([3, 8]);
    expect(chosenLines(8, 99, 10)).toEqual([8, 10]);
  });

  test("says when and how long ago", () => {
    expect([0, 1, 6, 42, 420, 900].map((d) => ago(day(d), NOW))).toEqual([
      "today",
      "yesterday",
      "6 days ago",
      "6 weeks ago",
      "14 months ago",
      "June 2024",
    ]);
    expect([day(0), day(1), day(2), day(400)].map((t) => lastWords(t, NOW))).toEqual([
      "today",
      "yesterday",
      "8 December",
      "5 November 2025",
    ]);
  });

  test("says in one sentence how long a file is and how much it changed", () => {
    const base = { language: "TypeScript", window: "1y", last: null, since: null, now: NOW };
    expect(fileSentence({ ...base, lines: 1840, commits: 61, rank: 1 })).toBe(
      "1,840 lines of TypeScript. It changed 61 times in 12 months, more than any other file.",
    );
    expect(
      fileSentence({
        ...base,
        lines: null,
        language: "A binary file",
        window: "30d",
        commits: 0,
        rank: null,
      }),
    ).toBe("A binary file. Its lines are not counted. It did not change in 30 days.");
  });

  test("says its count leaves commits out when its history holds some it does not count", () => {
    const of = { language: "Markdown", window: "1y", since: null, now: NOW, rank: null };
    expect(fileSentence({ ...of, lines: 492, commits: 13, last: day(0), uncounted: true })).toBe(
      "492 lines of Markdown. It changed 13 times in 12 months. That leaves out commits that changed very many files at once.",
    );
  });

  test("tells days on the Report's clock", () => {
    const late = NOW - 3600;
    expect([lastWords(late, NOW), lastWords(late, NOW, 330)]).toEqual(["yesterday", "today"]);
  });

  test("says when only commits of very many files at once touched a file, and not that it did not change", () => {
    const since = windowStart("1y", NOW);
    const ask = { lines: 120, language: "TypeScript", commits: 0, rank: null, now: NOW };
    expect(fileSentence({ ...ask, window: "1y", last: day(10), since })).toBe(
      "120 lines of TypeScript. Only commits that changed very many files at once touched it in 12 months, the last one 10 days ago.",
    );
    expect(fileSentence({ ...ask, window: "all", last: day(10), since: null })).toBe(
      "120 lines of TypeScript. Only commits that changed very many files at once ever touched it, the last one 10 days ago.",
    );
    expect(fileSentence({ ...ask, window: "1y", last: day(420), since })).toBe(
      "120 lines of TypeScript. It did not change in 12 months. The last commit that touched it was 14 months ago.",
    );
    expect(fileSentence({ ...ask, window: "1y", last: null, since })).toBe(
      "120 lines of TypeScript. It did not change in 12 months.",
    );
  });

  test("tells a Window's start and whether big commits alone touched a file in it", () => {
    expect(windowStart("90d", NOW)).toBe(NOW - 90 * 86_400);
    expect(windowStart("all", NOW)).toBeNull();
    expect(windowStart("range", NOW, 500)).toBe(500);
    expect(onlyBigCommits(0, 900, 800)).toBe(true);
    expect(onlyBigCommits(0, 700, 800)).toBe(false);
    expect(onlyBigCommits(0, 5, null)).toBe(true);
    expect(onlyBigCommits(0, null, null)).toBe(false);
    expect(onlyBigCommits(3, 900, 800)).toBe(false);
    expect(onlyBigCommits(null, 900, 800)).toBe(false);
  });

  test("says a date after 'was'", () => {
    expect([day(6), day(900)].map((t) => agoIn(t, NOW))).toEqual(["6 days ago", "in June 2024"]);
  });
});
