import { expect, test, vi } from "vite-plus/test";
import { EMPTY } from "./grid";
import { Land, type Place, type Shown } from "./land";
import type { Look } from "./look";
import type { Order, Picture } from "./painter";
import type { Drawing, Press } from "./press";

const look: Look = {
  night: false,
  sheet: [1, 0.9, 0.8],
  ink: [0, 0, 0],
  shoal: [0.5, 0.5, 0.5],
  shallow: [0.6, 0.7, 0.8],
  deep: [0.3, 0.4, 0.5],
  contour: [0.4, 0.4, 0.4],
  shade: [0.7, 0.7, 0.7],
  spark: [1, 1, 1],
  beach: [0.9, 0.9, 0.6],
};

const place: Place = {
  count: 2,
  x: Float32Array.from([0, Math.sqrt(3)]),
  z: Float32Array.from([0, 0]),
  island: Int32Array.from([0, 0]),
  ground: {
    x: Float32Array.from([2 * Math.sqrt(3)]),
    z: Float32Array.from([0]),
    island: Int32Array.from([0]),
  },
  islands: [
    {
      hull: [
        [-1, -1],
        [5, -1],
        [5, 1],
        [-1, 1],
      ],
    },
  ],
  bounds: { minX: -1, maxX: 5, minZ: -1, maxZ: 1 },
};

const shown = (heights: number[]): Shown => ({
  height: Float32Array.from(heights),
  colour: Uint8Array.from([10, 20, 30, 0, 40, 50, 60, 0]),
  there: Uint8Array.from([1]),
});

function stood({ laid = true, calm = true } = {}) {
  const orders: Order[] = [];
  const pictures: { picture: Picture; done: () => void }[] = [];
  const press: Press = {
    soft: false,
    take: (order) => void orders.push(order),
    draw: (picture, done) =>
      void pictures.push({ picture, done: () => done({ width: 1, height: 1 } as Drawing) }),
    close: () => {},
  };
  const drawn = vi.fn();
  const wake = vi.fn();
  const land = new Land({
    press,
    calm,
    hooks: { wake, drawn, pixels: (w, h, most) => [w * most, h * most] },
  });
  land.setLook(look);
  if (laid) land.lay(place, shown([3, EMPTY]));
  land.setSize(400, 300, { top: 0, right: 0, bottom: 0, left: 0 });
  return { land, orders, pictures, drawn, wake };
}

test("a land gives the press its columns once and its tables when they change", () => {
  const { land, orders, pictures } = stood();
  land.frame(0, 0);
  expect(orders.map((o) => o.kind).sort()).toEqual(["coast", "columns", "tables"]);
  const tables = orders.find((o) => o.kind === "tables");
  if (tables?.kind !== "tables") throw new Error("no tables");
  const heights = [...tables.heights].filter((_, i) => i % 2 === 0 && tables.heights[i]! > EMPTY);
  expect(heights).toHaveLength(3);
  expect(heights[0]).toBe(3);
  const { picture } = pictures[0]!;
  expect([picture.width, picture.height]).toEqual([800, 600]);
  expect(picture.clear).toEqual(look.sheet);
  expect(picture.fields).toHaveLength(1);
  expect(picture.sea.field).toBe(picture.fields[0]!.id);

  pictures[0]!.done();
  land.choose(1);
  land.frame(16, 0);
  expect(orders).toHaveLength(3);
  expect(pictures[1]!.picture.shared.uChosen).toBe(1);

  pictures[1]!.done();
  land.show(shown([5, 2]), 0);
  land.frame(32, 0);
  expect(orders.at(-1)?.kind).toBe("tables");
});

test("a picture waits for the one before it, and is asked for as soon as that is done", () => {
  const { land, pictures, drawn, wake } = stood();
  land.frame(0, 0);
  wake.mockClear();
  land.choose(0);
  expect(land.frame(16, 0)).toBe(false);
  expect(pictures).toHaveLength(1);
  wake.mockClear();
  pictures[0]!.done();
  expect(drawn).toHaveBeenCalledTimes(1);
  expect(wake).toHaveBeenCalledTimes(1);
  land.frame(32, 0);
  expect(pictures).toHaveLength(2);
});

test("a land rises in the time it takes, however long each picture is on its way", () => {
  const { land, pictures } = stood({ calm: false });
  [0, 500, 1000].forEach((now, i) => {
    expect(land.travelling).toBe(true);
    land.frame(now);
    pictures[i]!.done();
  });
  expect(land.travelling).toBe(false);
});

test("a picture says whether land was in it when it was asked for", () => {
  const { land, pictures, drawn } = stood({ laid: false });
  land.frame(0, 0);
  land.lay(place, shown([3, EMPTY]));
  pictures[0]!.done();
  expect(drawn.mock.lastCall![0].landed).toBe(false);
  land.frame(16, 0);
  pictures[1]!.done();
  expect(drawn.mock.lastCall![0].landed).toBe(true);
});

test("a land that is gone gives back what it kept and draws nothing more", () => {
  const { land, orders, pictures, drawn } = stood();
  land.frame(0, 0);
  land.dispose();
  pictures[0]!.done();
  expect(drawn).not.toHaveBeenCalled();
  const kept = orders.flatMap((o) => (o.kind === "drop" || o.kind === "from" ? [] : [o.id]));
  const gone = orders.flatMap((o) => (o.kind === "drop" ? [...o.ids] : []));
  for (const id of new Set(kept)) expect(gone).toContain(id);
});
