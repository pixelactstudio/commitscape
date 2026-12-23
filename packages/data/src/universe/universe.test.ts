import { describe, expect, it } from "vite-plus/test";
import { ByteReader, ByteWriter } from "./bytes";
import { cellKey, DIRECTIONS, gosper, hexAt, hexX, hexZ, lifetimes } from "./layout";
import { DAY_SECONDS } from "./time";
import {
  atlasOf,
  decodeAtlas,
  decodeNames,
  encodeAtlas,
  encodeNames,
  folderPath,
  OWNER_STATE,
  type AtlasRows,
} from "./payload";

const T0 = 1_500_000_000;
const D = DAY_SECONDS;

function rows(): AtlasRows {
  const files = [
    {
      file: 10,
      path: "README.md",
      alive: true,
      role: 3,
      language: "Markdown",
      generated: false,
      lockfile: false,
      lines: 40,
    },
    {
      file: 11,
      path: "src/a.ts",
      alive: true,
      role: 0,
      language: "TypeScript",
      generated: false,
      lockfile: false,
      lines: 120,
      complexity: 37,
      owner: 7,
      ownerState: 3,
    },
    {
      file: 12,
      path: "src/b.ts",
      alive: false,
      role: 0,
      language: "TypeScript",
      generated: false,
      lockfile: false,
      lines: null,
    },
    {
      file: 13,
      path: "src/deep/c.ts",
      alive: true,
      role: 0,
      language: "TypeScript",
      generated: false,
      lockfile: false,
      lines: 9,
    },
    {
      file: 14,
      path: "test/a.test.ts",
      alive: true,
      role: 2,
      language: "TypeScript",
      generated: false,
      lockfile: false,
      lines: 30,
    },
    {
      file: 15,
      path: "never/touched.ts",
      alive: false,
      role: 0,
      language: null,
      generated: false,
      lockfile: false,
      lines: null,
    },
  ];
  const people = [
    { id: 7, name: "Ada", login: "ada", bot: false },
    { id: 8, name: "Bob", login: null, bot: false },
    { id: 9, name: "ci-bot", login: "ci[bot]", bot: true },
  ];
  const commits = [
    {
      time: T0,
      person: 7,
      bulk: false,
      firstParent: true,
      files: [10, 11, 12],
      changes: [0, 0, 0],
    },
    { time: T0 + 2 * D, person: 7, bulk: false, firstParent: true, files: [11], changes: [1] },
    {
      time: T0 + 10 * D,
      person: 8,
      bulk: false,
      firstParent: false,
      files: [11, 13],
      changes: [1, 0],
    },
    { time: T0 + 11 * D, person: 8, bulk: false, firstParent: true, files: [11], changes: [1] },
    { time: T0 + 12 * D, person: 8, bulk: false, firstParent: true, files: [12], changes: [2] },
    { time: T0 + 40 * D, person: 9, bulk: false, firstParent: true, files: [14], changes: [0] },
    {
      time: T0 + 41 * D,
      person: 7,
      bulk: true,
      firstParent: true,
      files: [10, 11, 13, 14],
      changes: [1, 1, 1, 1],
    },
    { time: T0 + 800 * D, person: 8, bulk: false, firstParent: true, files: [14], changes: [1] },
  ];
  return {
    mainline: true,
    newest: T0 + 800 * D,
    commits,
    files,
    people,
    releases: [
      ["v1", T0 + 12 * D],
      ["v0", T0 + 1 * D],
    ],
  };
}

describe("bytes", () => {
  it("reads back what it wrote", () => {
    const w = new ByteWriter();
    const values = [0, 1, 127, 128, 300, 2 ** 31, 2 ** 40 + 3, 1_792_352_614];
    for (const v of values) w.uint(v);
    for (const v of [-1, 0, 5, -300, 2 ** 33]) w.int(v);
    w.text("héllo/wörld");
    w.byte(255);
    const r = new ByteReader(w.bytes());
    expect(values.map(() => r.uint())).toEqual(values);
    expect([1, 2, 3, 4, 5].map(() => r.int())).toEqual([-1, 0, 5, -300, 2 ** 33]);
    expect(r.text()).toBe("héllo/wörld");
    expect(r.byte()).toBe(255);
    expect(r.done).toBe(true);
    expect(() => r.byte()).toThrow();
  });
});

describe("gosper", () => {
  it("walks neighbouring hexes and never comes back to one", () => {
    const n = 7 ** 5 + 13;
    const { q, r } = gosper(n);
    const seen = new Set<number>();
    for (let i = 0; i < n; i++) {
      const key = cellKey(q[i] as number, r[i] as number);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      if (i > 0) {
        const dq = (q[i] as number) - (q[i - 1] as number);
        const dr = (r[i] as number) - (r[i - 1] as number);
        expect(DIRECTIONS.some(([a, b]) => a === dq && b === dr)).toBe(true);
      }
    }
  });

  it("finds the hex under a point", () => {
    for (const [q, r] of [
      [0, 0],
      [3, -2],
      [-5, 7],
    ] as const)
      expect(hexAt(hexX(q, r) + 0.3, hexZ(r) - 0.2)).toEqual([q, r]);
  });
});

describe("payload", () => {
  it("survives being written and read", () => {
    const { atlas, names } = atlasOf(rows());
    const back = decodeAtlas(encodeAtlas(atlas));
    expect(back).toEqual(atlas);
    expect(decodeNames(encodeNames(names))).toEqual(names);
  });

  it("numbers files by their first change, drops files that never changed and keeps folders from paths", () => {
    const { atlas, names } = atlasOf(rows());
    expect(names.names).toEqual(["README.md", "a.ts", "b.ts", "c.ts", "a.test.ts"]);
    expect(atlas.people.names).toEqual(["Bob", "Ada", "ci-bot"]);
    expect(folderPath(atlas, atlas.files.folder[3] as number)).toBe("src/deep");
    expect(atlas.files.lines[2]).toBe(-1);
    expect(atlas.files.lines[1]).toBe(120);
    expect(atlas.releases.names).toEqual(["v0", "v1"]);
    expect(atlas.changes.kind[2]).toBe(0);
  });

  it("holds each file's Complexity and its main owner with their state, and reads an Atlas of version 1 without them", () => {
    const { atlas } = atlasOf(rows());
    expect(atlas.files.complexity[1]).toBe(37);
    expect(atlas.people.names[atlas.files.owner[1] as number]).toBe("Ada");
    expect(atlas.files.ownerState[1]).toBe(OWNER_STATE.gone);
    expect(atlas.files.complexity[0]).toBe(-1);
    expect(atlas.files.owner[0]).toBe(-1);
    const old = decodeAtlas(encodeAtlas(atlas, 1));
    expect(old.files.complexity.every((c) => c === -1)).toBe(true);
    expect(old.files.ownerState.every((c) => c === OWNER_STATE.nobody)).toBe(true);
    expect({
      ...old,
      files: {
        ...old.files,
        complexity: atlas.files.complexity,
        owner: atlas.files.owner,
        ownerState: atlas.files.ownerState,
      },
    }).toEqual(atlas);
  });

  it("refuses bytes that are not an Atlas", () => {
    expect(() => decodeAtlas(new Uint8Array([1, 2, 3]))).toThrow("not an Atlas");
  });
});

describe("lifetimes", () => {
  const { atlas } = atlasOf(rows());
  const { born, died } = lifetimes(atlas);

  it("knows when files were born and when they were deleted", () => {
    expect(born[0]).toBe(T0);
    expect(died[2]).toBe(T0 + 12 * D);
    expect(died[1]).toBe(Infinity);
  });
});
