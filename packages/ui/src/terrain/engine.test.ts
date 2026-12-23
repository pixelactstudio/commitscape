import { atlasOf, DAY_SECONDS, type AtlasRows } from "@commitscape/data/universe";
import { describe, expect, it } from "vite-plus/test";
import { HOLDER, TerrainEngine, type SceneAsk } from "./engine";
import { perOf, sharesOf } from "./levels";
import { painted } from "./paint";
import { bandsOf } from "./rows";

const T = 1_500_000_000;
const D = DAY_SECONDS;

const file = (id: number, path: string, more: object = {}) => ({
  file: id,
  path,
  alive: true,
  role: 0,
  language: "TypeScript",
  generated: false,
  lockfile: false,
  lines: 100,
  owner: 1,
  ownerState: 1,
  ...more,
});

const commit = (day: number, person: number, files: number[], more: object = {}) => ({
  time: T + day * D,
  person,
  bulk: false,
  firstParent: true,
  files,
  changes: files.map(() => 1),
  ...more,
});

const copied = Array.from({ length: 30 }, (_, i) =>
  file(100 + i, `copies/lib/f${i}.ts`, { owner: null, ownerState: 0 }),
);

const rows: AtlasRows = {
  mainline: true,
  newest: T + 800 * D,
  files: [
    file(1, "src/router/loaders/loaders.ts", { lines: 900 }),
    file(2, "src/router/match/matcher.ts", { owner: 2, ownerState: 3 }),
    file(3, "src/render/stream.ts"),
    file(4, "src/render/old.ts", { alive: false, lines: null }),
    file(5, "docs/read.md", { language: null }),
    file(6, "src/render/stream.test.ts", { role: 2 }),
    file(7, "app.css", { language: "CSS" }),
    ...copied,
  ],
  people: [
    { id: 1, name: "Maya", login: "maya", bot: false },
    { id: 2, name: "Tomás", login: null, bot: false },
  ],
  commits: [
    commit(0, 2, [1, 2, 3, 4, 5, 6, 7], { changes: [0, 0, 0, 0, 0, 0, 0] }),
    commit(1, 2, [2, 4]),
    commit(
      10,
      1,
      copied.map((f) => f.file),
      { bulk: true, changes: copied.map(() => 0) },
    ),
    commit(300, 1, [4], { changes: [2] }),
    commit(700, 1, [1, 3]),
    commit(720, 1, [1]),
    commit(750, 1, [1, 2, 3], { bulk: true }),
    commit(800, 1, [1]),
  ],
  releases: [],
};

const engine = () => {
  const { atlas, names } = atlasOf(rows);
  const e = new TerrainEngine(atlas);
  e.names = names.names;
  return e;
};

const year = { from: T + 435 * D, to: T + 800 * D };
const lay = (e: TerrainEngine, folder = "", more: object = {}) =>
  e.lay({
    folder,
    to: T + 800 * D,
    width: 900,
    height: 500,
    columns: 2600,
    name: "northwind",
    was: null,
    ...more,
  });
const ask = (id: number, more: Partial<SceneAsk> = {}): SceneAsk => ({
  id,
  view: year,
  by: "changes",
  you: -1,
  bands: null,
  ...more,
});

describe("the land of a folder", () => {
  it("has an island for each folder in it and one for its own files", () => {
    const { level } = lay(engine());
    expect(level.islands.map((i) => [i.kind, i.name, i.files])).toEqual([
      ["folder", "src", 4],
      ["folder", "docs", 1],
      ["files", "files in northwind", 1],
      ["folder", "copies/lib", 30],
    ]);
    expect(level.trail).toEqual([{ path: "", name: "northwind" }]);
  });

  it("sets code that came in bulk aside, last and small", () => {
    const { level } = lay(engine());
    expect(level.islands.map((i) => i.aside)).toEqual([false, false, false, true]);
    expect(lay(engine(), "copies").level.islands.every((i) => !i.aside)).toBe(true);
  });

  it("goes down to a folder of files, with the way back", () => {
    const e = engine();
    const src = lay(e, "src");
    expect(src.level.islands.map((i) => i.path)).toEqual(["src/router", "src/render"]);
    const render = lay(e, "src/render/");
    expect(render.level.islands).toHaveLength(1);
    expect(render.level.islands[0]).toMatchObject({ kind: "files", per: 1, files: 2 });
    expect(render.level.trail.map((s) => s.name)).toEqual(["northwind", "src", "render"]);
  });

  it("goes through folders that hold one folder, and to the nearest there is", () => {
    const e = engine();
    expect(lay(e, "copies").level.folder).toBe("copies/lib");
    expect(lay(e, "src/router/nowhere/at/all").level.folder).toBe("src/router");
    expect(lay(e, ".").level).toMatchObject({ folder: ".", files: 1 });
  });

  it("has only the files of its moment", () => {
    const e = engine();
    const early = lay(e, "src/render", { to: T + 20 * D });
    expect(early.level.files).toBe(3);
    expect(e.rankOfPath(early.id, "src/render/old.ts")).toBeGreaterThanOrEqual(0);
    expect(e.rankOfPath(lay(e, "src/render").id, "src/render/old.ts")).toBe(-1);
  });

  it("says where every column stood on the land before", () => {
    const e = engine();
    const all = lay(e);
    const src = lay(e, "src", { was: all.id });
    const loaders = e.rankOfPath(src.id, "src/router/loaders/loaders.ts");
    expect(src.moves?.from[loaders]).toBe(e.rankOfPath(all.id, "src/router/loaders/loaders.ts"));
    expect([...src.moves!.from].every((r) => r >= 0)).toBe(true);
    const up = lay(e, "", { was: src.id });
    expect([...up.moves!.from].filter((r) => r >= 0)).toHaveLength(4);
  });

  it("gives big folders less than in proportion and small ones enough to be seen", () => {
    const files = [8539, 1863, 563, 9, 1];
    const shares = sharesOf(
      files,
      files.map(() => false),
      2600,
    );
    expect(Math.max(...shares)).toBeLessThanOrEqual(2600 * 0.42 + 1);
    expect(shares.slice(3)).toEqual([9, 1]);
    expect([...shares].sort((a, b) => b - a)).toEqual(shares);
    expect(sharesOf([12, 3], [false, false], 2600)).toEqual([12, 3]);
    expect(perOf(8539, shares[0]!)).toBe(8);
    expect(perOf(10, 10)).toBe(1);
  });
});

describe("what the columns of a land have", () => {
  it("counts the commits of a Window without Bulk Commits, by island and by file", () => {
    const e = engine();
    const l = lay(e);
    const s = e.scene(ask(l.id));
    expect(s.commits[e.rankOfPath(l.id, "src/router/loaders/loaders.ts")]).toBe(3);
    expect(s.islands.map((i) => i.commits)).toEqual([3, 0, 0, 0]);
    expect(s.total).toBe(3);
    expect(s.rows.reduce((n, r) => n + r.count, 0)).toBe(6);
  });

  it("goes back in time", () => {
    const e = engine();
    const l = lay(e, "src/render", { to: T + 20 * D });
    const old = e.rankOfPath(l.id, "src/render/old.ts");
    const then = e.scene(ask(l.id, { view: { from: T - 1, to: T + 10 * D }, by: "owner" }));
    expect(then.there[old]).toBe(1);
    expect(then.holder[old]).toBe(e.ground.people.names.indexOf("Tomás"));
    expect(then.presence[old]).toBe(HOLDER.active);
    const before = e.scene(ask(l.id, { view: { from: T - 1, to: T - 1 } }));
    expect(before.there.every((v) => v === 0)).toBe(true);
  });

  it("gives the owners with the most code a row each, marks the gone, and knows you", () => {
    const e = engine();
    const l = lay(e);
    const rowsOf = (you: number) =>
      e
        .scene(ask(l.id, { by: "owner", you }))
        .rows.filter((r) => r.count > 0)
        .map((r) => [r.label, r.count]);
    expect(rowsOf(-1)).toEqual([
      ["Maya", 5],
      ["Owner has gone", 1],
    ]);
    expect(rowsOf(e.ground.people.names.indexOf("Maya"))[0]).toEqual(["You", 5]);
  });

  it("keeps a person's colour from the whole repository to a folder", () => {
    const e = new TerrainEngine(
      atlasOf({
        ...rows,
        files: rows.files.map((f) => (f.file === 2 ? { ...f, ownerState: 1 } : f)),
      }).atlas,
    );
    const colourIn = (folder: string) =>
      e
        .scene(ask(lay(e, folder).id, { by: "owner" }))
        .rows.find((r) => r.count > 0 && r.label === "Tomás")?.colour;
    expect(colourIn("")).toBe("data-kind-2");
    expect(colourIn("src/router/match")).toBe("data-kind-2");
  });

  it("splits the tests from a language that has most of the lines, and names files in none", () => {
    const e = engine();
    const s = e.scene(ask(lay(e).id, { by: "language" }));
    expect(s.rows.filter((r) => r.count > 0).map((r) => [r.label, r.count])).toEqual([
      ["TypeScript", 3],
      ["Docs", 1],
      ["Styles", 1],
      ["TypeScript tests", 1],
    ]);
  });

  it("tells the ages of a young repository in weeks", () => {
    const labels = (e: TerrainEngine, id: number) =>
      e.scene(ask(id, { by: "age" })).rows.map((r) => r.label);
    const old = engine();
    expect(labels(old, lay(old).id)[0]).toBe("Under 3 months");
    const young = new TerrainEngine(
      atlasOf({
        ...rows,
        newest: T + 300 * D,
        commits: rows.commits.filter((c) => c.time <= T + 300 * D),
      }).atlas,
    );
    expect(labels(young, lay(young).id)[0]).toBe("This week");
  });

  it("names a column by its file", () => {
    const e = engine();
    const l = lay(e, "src/render");
    const rank = e.rankOfPath(l.id, "src/render/stream.ts");
    expect(e.column(l.id, rank)).toEqual({
      rank,
      files: 1,
      path: "src/render/stream.ts",
      name: "stream.ts",
    });
    expect(
      e
        .named(l.id, 5)
        .map((f) => f.name)
        .sort(),
    ).toEqual(["stream.test.ts", "stream.ts"]);
  });
});

describe("what lies in a folder and a file", () => {
  it("says what a folder holds", () => {
    const e = engine();
    expect(e.stretch("src/router", year)).toMatchObject({
      files: 2,
      commits: 3,
      lines: 1000,
      busiest: { path: "src/router/loaders/loaders.ts", commits: 3 },
    });
  });

  it("tells what one file had in a Window, and who began it", () => {
    const e = engine();
    const maya = e.ground.people.names.indexOf("Maya");
    const f = e.file("src/router/loaders/loaders.ts", year, maya)!;
    expect(f).toMatchObject({ commits: 3, mine: 3, lines: 900, longer: 0, busier: 0 });
    expect(f.periods.step).toBe("week");
    expect(f.counts.reduce((a, b) => a + b, 0)).toBe(3);
    expect(f.owners).toEqual([{ person: maya, commits: 3 }]);
    expect(f.first?.person).toBe(e.ground.people.names.indexOf("Tomás"));
    expect(e.file("nowhere.ts", year, -1)).toBeNull();
  });

  it("tells what somebody who has gone leaves in a folder, and who changed it since", () => {
    const e = engine();
    const maya = e.ground.people.names.indexOf("Maya");
    const tomas = e.ground.people.names.indexOf("Tomás");
    const left = e.left("src/router", tomas, year, maya);
    expect(left.last).toEqual({ time: T + D, person: tomas });
    expect(left).toMatchObject({ commits: 3, mine: 3, next: [{ person: maya, commits: 3 }] });
    expect(left.longest).toEqual([{ path: "src/router/match/matcher.ts", lines: 100 }]);
  });

  it("finds files and folders by a part of their path", () => {
    const e = engine();
    expect(e.find("matcher")[0]).toMatchObject({
      kind: "file",
      path: "src/router/match/matcher.ts",
    });
    expect(e.find("loaders")[0]).toMatchObject({ kind: "folder", path: "src/router/loaders" });
    expect(e.find("old.ts")).toEqual([]);
  });
});

describe("how the land is painted", () => {
  it("puts most files in the first band and a handful in the last", () => {
    const commits = [
      ...Array.from({ length: 861 }, (_, i) => 1 + (i % 7)),
      ...Array.from({ length: 312 }, (_, i) => 8 + (i % 7)),
      ...Array.from({ length: 88 }, (_, i) => 15 + (i % 26)),
      44,
      48,
      61,
    ];
    expect(bandsOf(commits)).toEqual([7, 15, 40, Infinity]);
    expect(bandsOf([1, 2, 2, 3, 3, 4, 5, 5, 6, 6, 7, 7])).toEqual([5, Infinity]);
    expect(bandsOf([0, 1, 2, 0])).toEqual([1, Infinity]);
    expect(bandsOf([0, 0])).toEqual([]);
  });

  it("gives every file a height and a colour, and the key its counts", () => {
    const e = engine();
    const l = lay(e);
    const scene = e.scene(ask(l.id, { by: "owner" }));
    const read = (name: string) =>
      name === "status-act" ? "rgb(179, 32, 15)" : "rgb(255, 255, 255)";
    const { height, colour, key, there } = painted(l, scene, null, read);
    const long = e.rankOfPath(l.id, "src/router/loaders/loaders.ts");
    const left = e.rankOfPath(l.id, "src/router/match/matcher.ts");
    expect(height[long]).toBe(Math.max(...height));
    expect(height[long]! / Math.min(...height)).toBeLessThanOrEqual(8.001);
    expect([...colour.slice(left * 4, left * 4 + 4)]).toEqual([179, 32, 15, 1]);
    expect(key.aside).toBe(30);
    expect([...there]).toEqual([1, 1, 1, 1]);
  });
});
