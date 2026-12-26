import { expect, test } from "vite-plus/test";
import { lastWeek, weekStart, type Digest } from "@commitscape/data";
import { digestLines, rssOf, vitalsChanges, weekAsked } from "./digest";

const at = (iso: string) => Date.parse(iso) / 1000;

test("a week runs from Monday 00:00 UTC, and the last whole one is the week before today's", () => {
  expect(weekStart(at("2026-12-16T12:00:00Z"))).toBe(at("2026-12-14T00:00:00Z"));
  expect(weekStart(at("2026-12-13T23:59:59Z"))).toBe(at("2026-12-07T00:00:00Z"));
  expect(lastWeek(at("2026-12-16T12:00:00Z"))).toBe(at("2026-12-07T00:00:00Z"));
});

test("a digest is asked for a whole past week only", () => {
  const today = at("2026-12-16T12:00:00Z");
  expect(weekAsked({}, today)).toBe(at("2026-12-07T00:00:00Z"));
  expect(weekAsked({ from: at("2026-11-30T00:00:00Z") }, today)).toBe(at("2026-11-30T00:00:00Z"));
  expect(() => weekAsked({ from: at("2026-12-01T00:00:00Z") }, today)).toThrow(/Monday/);
  expect(() => weekAsked({ from: at("2026-12-14T00:00:00Z") }, today)).toThrow(/last week/);
});

test("Vitals changes are told only when a reading of the week before exists", () => {
  const now = { week: 7, status: "quiet" as const, maintainers: 1, bus_factor: 1 };
  const before = { week: 0, status: "active" as const, maintainers: 3, bus_factor: 2 };
  expect(vitalsChanges(now, null)).toEqual([]);
  expect(vitalsChanges(now, before)).toEqual([
    "Status went from Active to Quiet.",
    "Maintainers went from 3 to 1.",
    "The Bus Factor went from 2 to 1.",
  ]);
  expect(vitalsChanges(now, { ...now, week: 0 })).toEqual([]);
});

const digest: Digest = {
  repo: "acme/<rocket>",
  from: at("2026-12-07T00:00:00Z"),
  to: at("2026-12-14T00:00:00Z") - 1,
  latest: at("2026-12-07T00:00:00Z"),
  commits: 12,
  bots: 0,
  people: 1,
  new_people: [
    { person: { id: 3, name: "Ada", colour: null, login: "ada" }, first: 0, commits: 2 },
  ],
  pulls: { merged: 2, list: [] },
  pulls_note: null,
  releases: [{ tag: "v1.0", at: 0, url: null }],
  issues_note: "",
  vitals: { now: null, before: null, changes: ["Maintainers went from 3 to 1."] },
};

test("a digest reads as lines ending with its page", () => {
  expect(digestLines(digest, "https://site/x")).toEqual([
    "12 commits by 1 person on the default branch.",
    "First commits: ada.",
    "2 pull requests merged.",
    "Released: v1.0.",
    "Maintainers went from 3 to 1.",
    "https://site/x",
  ]);
});

test("the feed escapes what it is given", () => {
  const xml = rssOf(
    "acme/<rocket>",
    [digest],
    "https://site/gh/a/b?screen=digest",
    (from) => `https://site/gh/a/b?screen=digest&id=${from}`,
  );
  expect(xml).toContain(
    "<title>acme/&lt;rocket&gt;: the week of 2026-12-07 to 2026-12-13, UTC</title>",
  );
  expect(xml).toContain("&amp;id=");
  expect(xml).not.toContain("<rocket>");
  expect(xml.match(/<item>/g)?.length).toBe(1);
});
