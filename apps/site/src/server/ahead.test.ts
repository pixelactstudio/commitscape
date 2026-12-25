import { expect, test, vi } from "vite-plus/test";
import { firstPathsOf, isQuiet, makingAhead } from "./ahead";

test("work made ahead runs one at a time, waits while the Site is busy, and is not counted as a visit", async () => {
  let busy = true;
  const ran: string[] = [];
  let running = 0;
  const ahead = makingAhead(
    () => busy,
    () => Infinity,
    1,
  );
  const work = (name: string) => async () => {
    expect([running, isQuiet()]).toEqual([0, true]);
    running += 1;
    await new Promise((done) => setTimeout(done, 2));
    running -= 1;
    ran.push(name);
  };
  ahead.later("a", work("a"));
  ahead.later("a", work("a again"));
  ahead.later("b", async () => {
    await work("b")();
    throw new Error("no");
  });
  ahead.later("c", work("c"));
  await new Promise((done) => setTimeout(done, 20));
  expect(ran).toEqual([]);
  busy = false;
  await expect.poll(() => ran).toEqual(["a again", "b", "c"]);
  expect(isQuiet()).toBe(false);
});

test("what waits is dropped when memory is short", async () => {
  const ran = vi.fn(async () => undefined);
  let free = 0;
  const ahead = makingAhead(
    () => false,
    () => free,
  );
  ahead.later("a", ran);
  await new Promise((done) => setTimeout(done, 5));
  expect(ran).not.toHaveBeenCalled();
  free = 1024 ** 3;
  ahead.later("b", ran);
  await expect.poll(() => ran.mock.calls.length).toBe(1);
});

test("a repository's first paths are its screens and its Card", () => {
  expect(firstPathsOf("acme", "rocket")).toEqual([
    "/gh/acme/rocket",
    "/gh/acme/rocket?screen=people",
    "/gh/acme/rocket?screen=pulls",
    "/gh/acme/rocket?screen=commits",
    "/api/cards/gh/acme/rocket/repository.png",
  ]);
});
