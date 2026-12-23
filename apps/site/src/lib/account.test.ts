import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { here, keepIntent, takeIntent } from "./account";

const location = { pathname: "/gh/acme/rocket", search: "?screen=people", hash: "#top" };
let kept: Map<string, string>;

beforeEach(() => {
  kept = new Map();
  vi.stubGlobal("window", {
    location: { ...location },
    sessionStorage: {
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
      removeItem: (k: string) => void kept.delete(k),
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("what was pressed before signing in", () => {
  test("is done once, on the page it was pressed on", () => {
    expect(here()).toBe("/gh/acme/rocket?screen=people#top");
    keepIntent("share", { kind: "report" });
    expect(takeIntent("build")).toBeNull();
    expect(takeIntent("share")).toEqual({ data: { kind: "report" } });
    expect(takeIntent("share")).toBeNull();
  });

  test("is not done on another page, nor a quarter of an hour later", () => {
    keepIntent("share", 1);
    window.location.pathname = "/gh/acme/other";
    expect(takeIntent("share")).toBeNull();
    vi.useFakeTimers();
    keepIntent("share", 1);
    vi.advanceTimersByTime(16 * 60_000);
    expect(takeIntent("share")).toBeNull();
  });

  test("is forgotten without trouble when the browser keeps nothing", () => {
    vi.stubGlobal("window", {
      location,
      get sessionStorage() {
        throw new Error("denied");
      },
    });
    expect(() => keepIntent("share", 1)).not.toThrow();
    expect(takeIntent("share")).toBeNull();
  });
});
