import type { Box } from "./bounds";

/** The right half of a Card, where its drawing stands when the words are on the left. */
export const HALF: Box = { x: 240, y: 14, width: 216, height: 182 };

/** The same on the narrow Card of a phone. */
export const HALF_NARROW: Box = { x: 176, y: 56, width: 150, height: 134 };

/** A strip across the whole Card, from its top to its bottom, edge to edge. */
export const band = (width: number, top: number, bottom: number): Box => ({
  x: 0,
  y: top,
  width,
  height: bottom - top,
});

/** The largest square in a box, in its middle. */
export function squareIn(box: Box): Box {
  const size = Math.min(box.width, box.height);
  return {
    x: box.x + (box.width - size) / 2,
    y: box.y + (box.height - size) / 2,
    width: size,
    height: size,
  };
}
