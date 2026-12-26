import { expect, test } from "vite-plus/test";
import { soon } from "./soon";

test("gives what is done in time, undefined for what is late, and the failure of what failed in time", async () => {
  const late = new Promise<string>((done) => setTimeout(() => done("late"), 200));
  expect(await soon(Promise.resolve("here"), 50)).toBe("here");
  expect(await soon(late, 5)).toBeUndefined();
  expect(await late).toBe("late");
  await expect(soon(Promise.reject(new Error("no")), 50)).rejects.toThrow("no");
});
