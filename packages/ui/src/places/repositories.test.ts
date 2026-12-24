import { describe, expect, it } from "vite-plus/test";
import type { MyRepository } from "@commitscape/data";
import { arrange, weeksOfDays, whoseChips } from "./repositories";

const now = 2_000_000_000;

const repo = (name: string, over: Partial<MyRepository> = {}): MyRepository => ({
  id: `acme/${name}`,
  owner: "acme",
  name,
  private: false,
  description: null,
  language: null,
  stars: null,
  account: "acme",
  sources: ["installed"],
  state: "ready",
  progress: null,
  readAt: null,
  viewedAt: null,
  pinned: false,
  followed: true,
  left: false,
  days: null,
  yours: null,
  commits: null,
  yourCommits: null,
  lastCommit: null,
  week: null,
  open: null,
  waiting: 0,
  ...over,
});

const ask = { needs: null, login: "maya", now, sort: "visit", whose: "all", query: "" } as const;

describe("arrange", () => {
  const repos = [
    repo("quiet"),
    repo("waits", { waiting: 2 }),
    repo("gone-away", { left: true }),
    ...Array.from({ length: 9 }, (_, i) => repo(`r${i}`, { viewedAt: now - i })),
  ];

  it("puts those that wait first and keeps the unvisited apart", () => {
    const a = arrange(repos, ask);
    expect(a.waiting.map((r) => r.name)).toEqual(["waits"]);
    expect(a.shown).toHaveLength(9);
    expect(a.rest.map((r) => r.name)).toEqual(["quiet"]);
    expect(a.left.map((r) => r.name)).toEqual(["gone-away"]);
  });

  it("keeps a chosen order whole, and only says which wait", () => {
    const busy = [repo("big", { commits: 9 }), repo("waits", { commits: 1, waiting: 2 })];
    const a = arrange(busy, { ...ask, sort: "commits" });
    expect(a.shown.map((r) => r.name)).toEqual(["big", "waits"]);
    expect(a.waiting.map((r) => r.name)).toEqual(["waits"]);
    expect(a.rest).toEqual([]);
  });

  it("fills a short list and shows everything that matches a name", () => {
    expect(arrange([repo("a"), repo("b")], ask).shown).toHaveLength(2);
    expect(arrange(repos, { ...ask, query: "quiet" }).shown.map((r) => r.name)).toEqual(["quiet"]);
  });
});

describe("chips", () => {
  it("names the accounts, your own and elsewhere, and only when there is a choice", () => {
    expect(whoseChips([repo("a")], "maya")).toEqual([{ value: "all", label: "All 1" }]);
    expect(
      whoseChips(
        [repo("a"), repo("b", { account: "maya" }), repo("c", { sources: ["viewed"] })],
        "maya",
      ).map((c) => c.label),
    ).toEqual(["All 3", "acme 1", "Your own 1", "Elsewhere 1"]);
  });
});

describe("weeksOfDays", () => {
  it("sums the last 364 days in sevens", () => {
    const days = Array.from({ length: 365 }, () => 1);
    expect(weeksOfDays(days)).toEqual(Array.from({ length: 52 }, () => 7));
  });
});
