import { describe, expect, test } from "vite-plus/test";
import { svgBounds, touches, within } from "./bounds";

describe("the box of a drawing", () => {
  test("holds paths, rectangles and circles, with their strokes and the groups they stand in", () => {
    const svg =
      '<g transform="translate(10 20)"><path d="M0 0L10 5h5v4c1 2 3 3 4 5z" stroke="#000" stroke-width="2"/>' +
      '<rect x="1" y="1" width="4" height="5" fill="red"/></g>' +
      '<defs><rect x="-99" y="-99" width="1" height="1"/></defs><circle cx="100" cy="100" r="5"/>';
    expect(svgBounds(svg)).toEqual({ x: 9, y: 19, width: 96, height: 86 });
  });

  test("follows scale and leaves out clip paths and gradients", () => {
    const svg =
      '<clipPath id="a"><rect width="500" height="500"/></clipPath>' +
      '<g transform="translate(4 4) scale(2)"><rect width="10" height="5"/></g>';
    expect(svgBounds(svg)).toEqual({ x: 4, y: 4, width: 20, height: 10 });
  });

  test("counts the half circle of a small arc, the way the seeds are drawn", () => {
    const box = svgBounds('<path d="M10 20a3 3 0 1 0 6 0a3 3 0 1 0 -6 0"/>');
    expect(box?.y).toBeLessThanOrEqual(17);
    expect(box?.y! + box!.height).toBeGreaterThanOrEqual(23);
  });

  test("is null when nothing is drawn", () => {
    expect(svgBounds("")).toBeNull();
    expect(svgBounds('<defs><rect width="3" height="3"/></defs>')).toBeNull();
  });

  test("tells boxes that touch, with a gap, from boxes that do not", () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    expect(touches(a, { x: 10, y: 0, width: 5, height: 5 })).toBe(false);
    expect(touches(a, { x: 12, y: 0, width: 5, height: 5 }, 3)).toBe(true);
    expect(touches(a, { x: 5, y: 5, width: 5, height: 5 })).toBe(true);
    expect(within({ x: 1, y: 1, width: 3, height: 3 }, a)).toBe(true);
    expect(within({ x: 8, y: 1, width: 3, height: 3 }, a)).toBe(false);
  });
});
