import { atlasOf, DAY_SECONDS, type AtlasRows } from "@commitscape/data/universe";
import { describe, expect, it } from "vite-plus/test";
import { FILE_STATE, HOLDER, TerrainEngine } from "./engine";
import { bandsOf, painted, SUNK } from "./paint";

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

const rows: AtlasRows = {
  mainline: true,
  newest: T + 800 * D,
  files: [
    file(1, "src/router/loaders/loaders.ts", { lines: 900 }),
    file(2, "src/router/match/matcher.ts", { owner: 2, ownerState: 3 }),
    file(3, "src/render/stream.ts"),
    file(4, "src/render/old.ts", { alive: false, lines: null }),
    file(5, "docs/read.md", { language: "Markdown" }),
  ],
  people: [
    { id: 1, name: "Maya", login: "maya", bot: false },
    { id: 2, name: "Tomás", login: null, bot: false },
  ],
  commits: [
    commit(0, 2, [1, 2, 3, 4, 5], { changes: [0, 0, 0, 0, 0] }),
    commit(1, 2, [2, 4]),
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
  const e = new TerrainEngine(atlas, 1.2);
  e.names = names.names;
  return e;
};

const year = { from: T + 435 * D, to: T + 800 * D };

describe("what the Terrain asks", () => {
  it("opens the folder that holds nearly everything, so its folders are the islands", () => {
    const { islands, regions, count } = engine().ground;
    expect(count).toBe(5);
    expect(islands.map((i) => i.path).sort()).toEqual(["docs", "src/render", "src/router"]);
    const router = islands.find((i) => i.name === "router");
    expect(router?.regions.map((g) => regions[g]?.path).sort()).toEqual([
      "src/router/loaders",
      "src/router/match",
    ]);
    for (const i of islands) expect(i.to).toBeGreaterThan(i.from);
  });

  it("counts the commits of a Window without Bulk Commits and keeps deleted files as shoals", () => {
    const e = engine();
    const s = e.scene(year, true);
    const loaders = e.rankOfPath("src/router/loaders/loaders.ts");
    const old = e.rankOfPath("src/render/old.ts");
    expect(s.commits[loaders]).toBe(3);
    expect(s.lines[loaders]).toBe(900);
    expect(s.state[old]).toBe(FILE_STATE.gone);
    expect(s.gone).toBe(1);
    expect(s.presence[e.rankOfPath("src/router/match/matcher.ts")]).toBe(HOLDER.left);
  });

  it("goes back in time", () => {
    const e = engine();
    const before = e.scene({ from: T - 1, to: T + 10 * D }, true);
    const old = e.rankOfPath("src/render/old.ts");
    expect(before.state[old]).toBe(FILE_STATE.there);
    expect(before.holder[old]).toBe(e.ground.people.names.indexOf("Tomás"));
    expect(before.presence[old]).toBe(HOLDER.active);
    expect(
      e.scene({ from: T - 1, to: T - 1 }, false).state.every((v) => v === FILE_STATE.none),
    ).toBe(true);
  });

  it("says what a folder holds and which changed most", () => {
    const e = engine();
    const router = e.ground.islands.find((i) => i.name === "router")!;
    const all = e.stretch(router.from, router.to, year);
    expect(all).toMatchObject({ files: 2, commits: 3, lines: 1000 });
    const [first] = e.busiest(year);
    expect(e.ground.regions[first!.region]?.name).toBe("loaders");
  });

  it("tells what one file had in a Window, and who began it", () => {
    const e = engine();
    const loaders = e.rankOfPath("src/router/loaders/loaders.ts");
    const maya = e.ground.people.names.indexOf("Maya");
    const f = e.file(loaders, year, maya)!;
    expect(f).toMatchObject({
      path: "src/router/loaders/loaders.ts",
      commits: 3,
      mine: 3,
      lines: 900,
      longer: 0,
    });
    expect(f.periods.step).toBe("week");
    expect(f.counts.reduce((a, b) => a + b, 0)).toBe(3);
    expect(f.yours?.reduce((a, b) => a + b, 0)).toBe(3);
    expect(f.owners).toEqual([{ person: maya, commits: 3 }]);
    expect(f.first?.person).toBe(e.ground.people.names.indexOf("Tomás"));
    expect(f.coupled).toEqual([]);
  });

  it("tells what somebody who has gone leaves in a folder, and who changed it since", () => {
    const e = engine();
    const router = e.ground.islands.find((i) => i.name === "router")!;
    const maya = e.ground.people.names.indexOf("Maya");
    const tomas = e.ground.people.names.indexOf("Tomás");
    const left = e.left(router.from, router.to, tomas, year, maya);
    expect(left.last).toEqual({ time: T + D, person: tomas });
    expect(left.commits).toBe(3);
    expect(left.periods.step).toBe("month");
    expect(left.counts.reduce((a, b) => a + b, 0)).toBe(3);
    expect(left.mine).toBe(3);
    expect(left.next).toEqual([{ person: maya, commits: 3 }]);
    expect(left.others).toEqual({ people: 0, commits: 0 });
    expect(left.longest).toEqual([
      {
        rank: e.rankOfPath("src/router/match/matcher.ts"),
        path: "src/router/match/matcher.ts",
        lines: 100,
      },
    ]);
  });

  it("finds files and folders by a part of their path", () => {
    const e = engine();
    expect(e.find("matcher")[0]).toMatchObject({
      kind: "file",
      path: "src/router/match/matcher.ts",
    });
    expect(e.find("loaders")[0]).toMatchObject({ kind: "folder", path: "src/router/loaders" });
    expect(e.find("old.ts")).toEqual([]);
    expect(e.path(e.rankOfPath("docs/read.md"), year.to)).toBe("docs/read.md");
    expect(e.rankOfPath("nowhere.ts")).toBe(-1);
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
    const quiet = [
      ...Array.from({ length: 1813 }, (_, i) => 1 + (i % 2)),
      ...Array.from({ length: 288 }, (_, i) => 3 + (i % 2)),
      ...Array.from({ length: 196 }, (_, i) => 5 + (i % 36)),
      41,
      60,
      90,
      120,
    ];
    expect(bandsOf(quiet)).toEqual([2, 10, 40, Infinity]);
    expect(bandsOf([0, 1, 2, 0])).toEqual([1, Infinity]);
    expect(bandsOf([0, 0])).toEqual([]);
  });

  it("gives every file a height and a colour, and the key its counts", () => {
    const e = engine();
    const scene = e.scene(year, true);
    const read = (name: string) =>
      name === "status-act" ? "rgb(179, 32, 15)" : "rgb(255, 255, 255)";
    const o = { you: 0, bands: bandsOf(scene.commits), only: null, inside: null, rise: 6 };
    const { height, colour, key } = painted(e.ground, scene, { ...o, by: "owner" }, read);
    expect(height[e.rankOfPath("src/render/old.ts")]).toBeCloseTo(SUNK);
    expect(height[e.rankOfPath("src/router/loaders/loaders.ts")]).toBeCloseTo(6.5);
    const left = e.rankOfPath("src/router/match/matcher.ts") * 4;
    expect([...colour.slice(left, left + 4)]).toEqual([179, 32, 15, 1]);
    expect(key.rows.map((r) => [r.label, r.count])).toEqual([
      ["You", 3],
      ["Gone", 1],
    ]);
    expect(key.deleted).toBe(1);
  });
});
