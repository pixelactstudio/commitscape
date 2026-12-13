import { describe, expect, test } from "vite-plus/test";
import { placePins } from "./Columns";

describe("Moment pins", () => {
  test("keep their column when they have room", () => {
    expect(placePins([50, 120, 300], 10, 400)).toEqual([50, 120, 300]);
  });

  test("never sit closer than a pin's width, in date order, inside the plot", () => {
    expect(placePins([42, 40, 41, 300], 10, 400)).toEqual([61, 21, 41, 300]);
    expect(placePins([12, 11], 10, 400)).toEqual([30, 10]);
    const end = placePins([395, 396], 10, 400);
    expect(end).toEqual([380, 400]);
  });
});
