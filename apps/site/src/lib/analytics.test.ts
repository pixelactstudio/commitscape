import { regionById } from "@commitscape/data/analytics";
import type { AnyRouter } from "@tanstack/react-router";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import type { Live, Person } from "./analytics";

const LINK = "/s/Zm9vYmFyYmF6cXV4MTIzNA";
const analytics = { region: "tell", choice: null, level: "full", id: "person-1" };
const user = { login: "alice", name: "Alice", image: null };

let told: string[] = [];

vi.mock("./env", () => ({ publicEnv: { PUBLIC_POSTHOG_KEY: "phc_test" } }));
vi.mock("./posthog", () => ({
  start: (key: string, { signedIn }: Live) => void told.push(`start ${key} ${signedIn}`),
  putAt: ({ level }: Live, person: Person | null) =>
    void told.push(`put ${person?.login ?? "nobody"} at ${level}`),
  capture: (event: string) => void told.push(event),
}));

const opened = (path: string) => vi.stubGlobal("window", { location: { pathname: path } });
const routerOf = (part: object) => part as AnyRouter;

beforeEach(() => {
  vi.resetModules();
  told = [];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("PostHog starts as soon as its code is here, and is told what waited for it in the order it came", async () => {
  const { applyLevel, startAnalytics, track } = await import("./analytics");
  startAnalytics(regionById("tell"), "basic", false);
  applyLevel("basic", null);
  track("first");
  applyLevel("full", null);
  startAnalytics(regionById("tell"), "full", false);
  expect(told).toEqual([]);
  await vi.waitFor(() => expect(told).toHaveLength(4));
  expect(told).toEqual([
    "start phc_test false",
    "put nobody at basic",
    "first",
    "put nobody at full",
  ]);
  track("second");
  expect(told.at(-1)).toBe("second");
});

test("PostHog starts from what the page brings, at the visitor's level, before the rest of the page is read", async () => {
  opened("/gh/acme/private-thing");
  const { countFromStart } = await import("./analytics");
  const context = { analytics, user, mode: "dark" };
  const server = routerOf({
    isServer: true,
    options: { dehydrate: () => ({ left: 1 }) },
    state: { matches: [{ context }] },
  });
  countFromStart(server);
  const sent = await server.options.dehydrate?.();
  expect(sent).toEqual({ left: 1, visitor: { analytics, user } });

  const rest = vi.fn(async () => {
    await vi.waitFor(() => expect(told).toHaveLength(2));
  });
  const browser = routerOf({ isServer: false, options: { hydrate: rest } });
  countFromStart(browser);
  await browser.options.hydrate?.(sent);
  expect(rest).toHaveBeenCalledWith(sent);
  expect(told).toEqual(["start phc_test true", "put alice at full"]);
});

test("a page a link opens starts nothing", async () => {
  opened(LINK);
  const { countFromStart, track } = await import("./analytics");
  const browser = routerOf({ isServer: false, options: {} });
  countFromStart(browser);
  await browser.options.hydrate?.({ visitor: { analytics, user } });
  track("seen");
  await import("./posthog");
  expect(told).toEqual([]);
});

test("a page names PostHog's files where visits are counted, never without a key or on a page a link opens", async () => {
  const { analyticsFiles } = await import("./analytics");
  const files = ["/assets/posthog.js"];
  expect(analyticsFiles("phc_test", "/gh/acme/private-thing", files)).toEqual(files);
  expect(analyticsFiles(undefined, "/gh/acme/private-thing", files)).toEqual([]);
  expect(analyticsFiles("phc_test", LINK, files)).toEqual([]);
});
