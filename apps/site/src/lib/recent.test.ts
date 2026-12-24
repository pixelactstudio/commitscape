import { afterEach, expect, test, vi } from "vite-plus/test";
import { forgetRecent, lastVisit, recent, recentPages } from "./recent";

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

test("the last visit is a page of this Site, else Home", () => {
  const after = (list: unknown) => {
    vi.stubGlobal("localStorage", { getItem: () => JSON.stringify(list) });
    return lastVisit();
  };
  expect(after([{ kind: "repo", id: "acme/loom.js" }])).toBe("/gh/acme/loom.js");
  expect(after([{ kind: "person", id: "maya-chen" }])).toBe("/u/maya-chen");
  for (const id of ["../..", "acme/..", "//evil.example", "https://evil.example", "a/b?c", ""])
    expect(after([{ kind: "repo", id }])).toBe("/dashboard");
  expect(after([])).toBe("/dashboard");
});
