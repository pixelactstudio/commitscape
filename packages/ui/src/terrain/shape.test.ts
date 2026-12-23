import { describe, expect, it } from "vite-plus/test";
import { gridOf, SQRT3 } from "./grid";
import { shapeOf } from "./shape";

const view = { width: 1100, height: 540 };

const wanted = [
  { seed: "apps", name: 90, parts: [{ columns: 210 }, { columns: 160 }, { columns: 9 }] },
  { seed: "packages", name: 120, parts: [{ columns: 80 }, { columns: 40 }, { columns: 40 }] },
  { seed: "docs", name: 70, parts: [{ columns: 12 }] },
  { seed: "ci", name: 160, parts: [{ columns: 1 }] },
];

const cellsOf = (s: ReturnType<typeof shapeOf>["islands"][number]) =>
  [...s.x, ...s.ground.x].map((x, i) => [x, [...s.z, ...s.ground.z][i] as number] as const);

describe("the shape of the land", () => {
  const shape = shapeOf(wanted, view);

  it("gives every column a cell of its own on one lattice", () => {
    const all = shape.islands.flatMap(cellsOf);
    expect(new Set(all.map(([x, z]) => `${Math.round(x * 100)} ${Math.round(z * 100)}`)).size).toBe(
      all.length,
    );
    const grid = gridOf(
      all.map(([x]) => x),
      all.map(([, z]) => z),
    );
    expect(new Set(grid.cellOf).size).toBe(all.length);
    expect(shape.islands.map((s) => s.x.length)).toEqual([379, 160, 12, 1]);
  });

  it("leaves no hole in an island and a channel between two", () => {
    const islandAt = new Map<string, number>();
    const key = (x: number, z: number) => `${Math.round(x * 10)} ${Math.round(z * 10)}`;
    shape.islands.forEach((s, i) => {
      for (const [x, z] of cellsOf(s)) islandAt.set(key(x, z), i);
    });
    const sides = [0, 1, 2, 3, 4, 5].map((k) => [
      Math.cos((k * Math.PI) / 3) * SQRT3,
      Math.sin((k * Math.PI) / 3) * SQRT3,
    ]);
    shape.islands.forEach((s, i) => {
      for (const [x, z] of cellsOf(s)) {
        const around = sides.map(([dx = 0, dz = 0]) => islandAt.get(key(x + dx, z + dz)));
        expect(around.every((a) => a === undefined || a === i)).toBe(true);
      }
      for (let k = 0; k < s.x.length; k++) {
        const x = s.x[k] as number;
        const z = s.z[k] as number;
        for (const [dx = 0, dz = 0] of sides) expect(islandAt.get(key(x + dx, z + dz))).toBe(i);
      }
    });
  });

  it("keeps an island compact and stands the middle of a hill first", () => {
    for (const s of shape.islands) {
      const n = s.x.length + s.ground.x.length;
      const far = Math.max(...s.hull.map(([x, z]) => Math.hypot(x - s.middle[0], z - s.middle[1])));
      expect(Math.PI * far * far).toBeLessThan(n * SQRT3 * 1.5 * 3.4 + 40);
    }
    const [apps] = shape.islands;
    const first = [...apps!.part].filter((p) => p === 0).length;
    const cx = [...apps!.x.slice(0, first)].reduce((a, b) => a + b, 0) / first;
    const cz = [...apps!.z.slice(0, first)].reduce((a, b) => a + b, 0) / first;
    expect(Math.hypot(apps!.x[0]! - cx, apps!.z[0]! - cz)).toBeLessThan(3);
  });

  it("is the same every time, and empty for nothing", () => {
    expect(shapeOf(wanted, view)).toEqual(shape);
    expect(shapeOf([], view).islands).toEqual([]);
  });
});
