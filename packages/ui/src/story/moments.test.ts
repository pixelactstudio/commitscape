import { expect, test } from "vite-plus/test";
import type { TimelineMoment } from "@commitscape/data";
import { pickMoments } from "./moments";

const at = (kind: string, time: number, more: Partial<TimelineMoment> = {}): TimelineMoment => ({
  kind,
  time,
  person: null,
  name: null,
  count: null,
  until: null,
  from: null,
  to: null,
  ...more,
});

test("sizes the Moments so a chart can name the largest, whatever their order", () => {
  const picked = pickMoments([
    at("first_commit", 1),
    at("release", 2, { name: "v1.0.0" }),
    at("language_shift", 3, { from: "JavaScript", to: "TypeScript" }),
    at("busiest_day", 4, { count: 61 }),
    at("cleanup", 5, { count: 38_000 }),
  ]);
  const largest = [...picked]
    .sort((a, b) => b.size - a.size)
    .slice(0, 3)
    .map((m) => m.title);
  expect(largest).toEqual(["Busiest day", "Biggest clean-up", "v1.0.0"]);
  expect(picked.map((m) => m.time)).toEqual([1, 2, 3, 4, 5]);
});
