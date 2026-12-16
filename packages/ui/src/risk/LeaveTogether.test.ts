import { expect, test } from "vite-plus/test";
import { idsParam } from "./LeaveTogether";

test("the people asked to leave together are one ids param, each once, in order", () => {
  expect(idsParam([])).toBeNull();
  expect(idsParam([7, 3, 7])).toBe("3,7");
});
