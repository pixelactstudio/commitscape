import { describe, expect, it } from "vite-plus/test";
import {
  fitted,
  FOV,
  groundAt,
  kept,
  projectionOf,
  projector,
  REST,
  Traveller,
  viewOf,
  zoomed,
  type Cam,
} from "./camera";

const cam: Cam = { x: 3, y: 0, z: -2, dist: 80, az: 0.4, el: 0.7, fov: FOV };
const W = 858;
const H = 700;

describe("the camera", () => {
  it("puts what it looks at in the middle and finds the ground under a pixel again", () => {
    const at = projector(cam, W, H);
    const [px, py] = at(3, 0, -2);
    expect(px).toBeCloseTo(W / 2);
    expect(py).toBeCloseTo(H / 2);
    const p = at(20, 0, 9);
    const ground = groundAt(cam, p[0], p[1], W, H);
    expect(ground?.[0]).toBeCloseTo(20);
    expect(ground?.[1]).toBeCloseTo(9);
  });

  it("gives WebGL the same places as the names are written at", () => {
    const by = (m: number[], v: number[]) =>
      [0, 1, 2, 3].map((r) => v.reduce((sum, x, c) => sum + m[c * 4 + r]! * x, 0));
    const at = projector(cam, W, H);
    for (const point of [
      [3, 0, -2],
      [20, 4, 9],
      [-11, 1.5, -30],
    ] as const) {
      const [x = 0, y = 0, z = 0, w = 1] = by(
        projectionOf(cam.fov, W / H, 3, 1500),
        by(viewOf(cam), [...point, 1]),
      );
      const [px, py, far] = at(point[0], point[1], point[2]);
      expect((x / w / 2 + 0.5) * W).toBeCloseTo(px, 6);
      expect((0.5 - y / w / 2) * H).toBeCloseTo(py, 6);
      expect(w).toBeCloseTo(far, 6);
      expect(Math.abs(z / w)).toBeLessThan(1);
    }
  });

  it("comes closer to the point under the pointer", () => {
    const about: [number, number] = [20, 9];
    const before = projector(cam, W, H)(20, 0, 9);
    const after = projector(zoomed(cam, 0.5, about), W, H)(20, 0, 9);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });

  it("fits the land into the part nothing covers", () => {
    const points = [-40, -30, 40, -30, 40, 30, -40, 30];
    const inset = { top: 90, right: 40, bottom: 60, left: 20 };
    const c = fitted(points, 2, W, H, inset, 0, REST);
    const at = projector(c, W, H);
    for (let i = 0; i < points.length; i += 2) {
      const p = at(points[i] as number, 0, points[i + 1] as number);
      expect(p[0]).toBeGreaterThan(inset.left - 2);
      expect(p[0]).toBeLessThan(W - inset.right + 2);
      expect(p[1]).toBeGreaterThan(inset.top - 2);
      expect(p[1]).toBeLessThan(H - inset.bottom + 2);
    }
  });

  it("fits a land of twenty thousand files as well as a small one", () => {
    const points = [-420, -310, 420, -310, 420, 310, -420, 310, 0, 0];
    const inset = { top: 90, right: 40, bottom: 60, left: 20 };
    const c = fitted(points, 4, W, H, inset, 0, REST);
    const at = projector(c, W, H);
    for (let i = 0; i < points.length; i += 2) {
      const p = at(points[i] as number, 0, points[i + 1] as number);
      expect(p[0]).toBeGreaterThan(inset.left - 2);
      expect(p[0]).toBeLessThan(W - inset.right + 2);
      expect(p[1]).toBeGreaterThan(inset.top - 2);
      expect(p[1]).toBeLessThan(H - inset.bottom + 2);
    }
  });

  it("stays over the land", () => {
    const c = kept(
      { ...cam, x: 900, el: 0, dist: 1e5 },
      { minX: -40, maxX: 40, minZ: -30, maxZ: 30 },
      200,
    );
    expect(c.x).toBeLessThan(60);
    expect(c.dist).toBe(200);
    expect(c.el).toBeGreaterThan(0.1);
  });

  it("flies to a place and is there at once with less movement", () => {
    const t = new Traveller(cam, (c) => c);
    const to = { ...cam, x: 30, dist: 20 };
    t.fly(to, 0.5);
    for (let i = 0; i < 40; i++) t.step(1 / 60);
    expect(t.cam).toEqual(to);
    expect(t.moving).toBe(false);
    t.calm = true;
    t.fly(cam, 0.5);
    expect(t.cam).toEqual(cam);
  });
});
