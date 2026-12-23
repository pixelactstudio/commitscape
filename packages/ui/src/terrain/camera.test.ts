import { describe, expect, it } from "vite-plus/test";
import {
  fitted,
  FOV,
  groundAt,
  kept,
  lens,
  projector,
  REST,
  STILL_FOV,
  stillCam,
  Traveller,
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

  it("shows the same land through the lens of the still drawing", () => {
    const far = lens(cam, STILL_FOV);
    const a = projector(cam, W, H)(4, 0, -2);
    const b = projector(far, W, H)(4, 0, -2);
    expect(b[0]).toBeCloseTo(a[0], 0);
    expect(b[1]).toBeCloseTo(a[1], 0);
  });

  it("stands where the still drawing has the land", () => {
    const view = { cell: 5, ox: 120, oy: 200 };
    const at = projector(stillCam(view, W, H), W, H);
    for (const [x, z] of [
      [20, 30],
      [140, 60],
      [70, 110],
    ] as const) {
      const p = at(x, 0, z);
      expect(Math.abs(p[0] - (x * view.cell + view.ox))).toBeLessThan(W * 0.012);
      expect(Math.abs(p[1] - (z * view.cell * 0.6 + view.oy))).toBeLessThan(H * 0.012);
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
