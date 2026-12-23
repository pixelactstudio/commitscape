import { expect, test } from "vite-plus/test";
import { takingTurns } from "./turns";

const forever = new AbortController().signal;

function held() {
  let release = () => undefined as void;
  const done = new Promise<void>((r) => (release = r));
  return { done, release };
}

test("one asker's work waits for their last, others' goes on beside it up to the most there may be", async () => {
  const turn = takingTurns(2);
  const started: string[] = [];
  const first = held();
  const second = held();
  const work = (name: string, until: Promise<void>) => async () => {
    started.push(name);
    await until;
    return name;
  };
  const all = [
    turn("ada", forever, work("ada 1", first.done)),
    turn("ada", forever, work("ada 2", Promise.resolve())),
    turn("bo", forever, work("bo", second.done)),
    turn("cy", forever, work("cy", Promise.resolve())),
  ];
  await new Promise((r) => setTimeout(r, 5));
  expect(started).toEqual(["ada 1", "bo"]);
  first.release();
  await all[0];
  await all[1];
  await all[3];
  expect(started).toEqual(["ada 1", "bo", "ada 2", "cy"]);
  second.release();
  expect(await Promise.all(all)).toEqual(["ada 1", "ada 2", "bo", "cy"]);
});

test("work whose asker left before its turn never starts, and work that fails gives its turn back", async () => {
  const turn = takingTurns(1);
  const first = held();
  const left = new AbortController();
  let ran = false;
  const running = turn("ada", forever, () => first.done);
  const older = turn("ada", left.signal, async () => {
    ran = true;
  });
  left.abort();
  await expect(older).rejects.toThrow("Nobody waits");
  first.release();
  await running;
  await expect(turn("ada", left.signal, async () => 1)).rejects.toThrow("Nobody waits");
  await expect(turn("ada", forever, async () => Promise.reject(new Error("no")))).rejects.toThrow(
    "no",
  );
  expect(await turn("ada", forever, async () => 2)).toBe(2);
  expect(ran).toBe(false);
});
