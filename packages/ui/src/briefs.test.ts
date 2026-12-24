import { expect, test } from "vite-plus/test";
import type { Overview, People } from "@commitscape/data";
import { lastSeen, recentDays } from "./briefs";

const overview = (days: number[]) =>
  ({
    first_day: 1000,
    days,
    commits: days.reduce((a, b) => a + b, 0),
    active_people: 3,
  }) as unknown as Overview;

test("a long history is told by its last 400 days and its sum", async () => {
  const days = Array.from({ length: 1000 }, (_, i) => i % 7);
  const recent = await recentDays.of(overview(days));
  expect(recent.from).toBe(1600);
  expect(recent.days).toEqual(days.slice(600));
  expect(recent.first_day).toBe(1000);
  expect(recent.commits).toBe(days.reduce((a, b) => a + b, 0));
});

test("a short history is told whole", async () => {
  expect(await recentDays.of(overview([1, 0, 2]))).toEqual({
    first_day: 1000,
    from: 1000,
    days: [1, 0, 2],
    commits: 3,
    people: 3,
  });
});

test("only those seen in the year before the newest commit are told", async () => {
  const day = 86_400;
  const person = (name: string, last: number) => ({
    person: { id: 1, name, colour: null, login: name },
    last,
    last_commit: null,
  });
  const people = {
    people: [person("now", 900 * day), person("then", 600 * day), person("before", 400 * day)],
  } as unknown as People;
  expect(await lastSeen.of(people)).toEqual([
    { login: "now", name: "now", last: 900 * day },
    { login: "then", name: "then", last: 600 * day },
  ]);
});
