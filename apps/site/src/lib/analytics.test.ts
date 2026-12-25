import { regionById } from "@commitscape/data/analytics";
import { expect, test, vi } from "vite-plus/test";
import {
  analyticsFiles,
  applyLevel,
  fetchAnalytics,
  startAnalytics,
  track,
  type Live,
} from "./analytics";

const told: string[] = [];
let fetched = 0;

vi.mock("./env", () => ({ publicEnv: { PUBLIC_POSTHOG_KEY: "phc_test" } }));
vi.mock("./posthog", () => {
  fetched++;
  return {
    start: (key: string) => void told.push(`start ${key}`),
    putAt: ({ level }: Live) => void told.push(`put at ${level}`),
    capture: (event: string) => void told.push(event),
  };
});

test("PostHog's code is fetched ahead, and nothing is started or told by that", async () => {
  fetchAnalytics("/gh/acme/private-thing");
  await vi.waitFor(() => expect(fetched).toBe(1));
  expect(told).toEqual([]);
});

test("PostHog starts as soon as its code is here, and is told what waited for it in the order it came", async () => {
  startAnalytics(regionById("tell"), "basic", false);
  applyLevel("basic", null);
  track("first");
  applyLevel("full", null);
  startAnalytics(regionById("tell"), "full", false);
  expect(told).toEqual([]);
  await vi.waitFor(() => expect(told).not.toEqual([]));
  expect(told).toEqual(["start phc_test", "put at basic", "first", "put at full"]);
  track("second");
  expect(told.at(-1)).toBe("second");
});

test("a page names PostHog's files where visits are counted, never without a key or on a page a link opens", () => {
  const files = ["/assets/posthog.js"];
  expect(analyticsFiles("phc_test", "/gh/acme/private-thing", files)).toEqual(files);
  expect(analyticsFiles(undefined, "/gh/acme/private-thing", files)).toEqual([]);
  expect(analyticsFiles("phc_test", "/s/Zm9vYmFyYmF6cXV4MTIzNA", files)).toEqual([]);
});
