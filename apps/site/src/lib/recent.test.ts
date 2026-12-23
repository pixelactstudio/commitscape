import { afterEach, expect, test, vi } from "vite-plus/test";
import { forgetRecent, recent, recentPages } from "./recent";

afterEach(() => vi.unstubAllGlobals());

test("what this browser opened is forgotten when its person signs out", () => {
  const kept = new Map([
    ["commitscape:recent", JSON.stringify([{ kind: "repo", id: "acme/secret" }])],
    [
      "commitscape:recent-pages",
      JSON.stringify([{ kind: "pull", href: "/gh/a/b", title: "Hidden", repo: "acme/secret" }]),
    ],
    ["theme", "dark"],
  ]);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => kept.get(k) ?? null,
    removeItem: (k: string) => void kept.delete(k),
  });
  expect([recent().length, recentPages().length]).toEqual([1, 1]);
  forgetRecent();
  expect([recent(), recentPages(), [...kept.keys()]]).toEqual([[], [], ["theme"]]);
});
