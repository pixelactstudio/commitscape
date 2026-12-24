import { describe, expect, it } from "vite-plus/test";
import type { NeedItem } from "@commitscape/data";
import { openedWords, waitingWords, waitsIn, whenWords } from "./words";

const now = Date.UTC(2026, 11, 10, 12) / 1000;

const pull = (kind: "review" | "changes", number: number): NeedItem => ({
  kind,
  key: `${kind}${number}`,
  repo: "northwind/atlas",
  number,
  title: "t",
  url: "u",
  who: null,
  at: now,
  files: null,
  additions: null,
  deletions: null,
  checks: null,
  approvers: [],
});

describe("whenWords", () => {
  it("counts minutes, hours, days, weeks, then says the date", () => {
    expect(whenWords(now - 720, now)).toBe("12 minutes ago");
    expect(whenWords(now - 7200, now)).toBe("2 hours ago");
    expect(whenWords(now - 11 * 3600, now)).toBe("Today");
    expect(whenWords(now - 86_400, now)).toBe("Yesterday");
    expect(whenWords(now - 9 * 86_400, now)).toBe("9 days ago");
    expect(whenWords(now - 35 * 86_400, now)).toBe("5 weeks ago");
    expect(whenWords(Date.UTC(2026, 9, 11) / 1000, now)).toBe("11 October");
  });

  it("says when something was opened", () => {
    expect(openedWords(null, now)).toBe("not opened yet");
    expect(openedWords(now - 3 * 86_400, now)).toBe("opened on Monday");
    expect(openedWords(Date.UTC(2026, 10, 24) / 1000, now)).toBe("opened on 24 November");
  });
});

describe("waiting words", () => {
  it("says which repositories wait and for how many things", () => {
    expect(
      waitingWords(
        [
          { name: "atlas", things: 5 },
          { name: "ledger", things: 1 },
        ],
        27,
      ),
    ).toEqual({
      title: "Two of your 27 repositories wait for you",
      line: "atlas for five things, ledger for one.",
    });
    expect(waitingWords([], 1).title).toBe("Nothing waits for you in your repository");
  });

  it("says why one repository waits", () => {
    expect(waitsIn([pull("review", 1), pull("review", 2), pull("changes", 3)], "/gh/a/b")).toEqual({
      reason: "2 to review, 1 more",
      action: "See them",
      href: "/gh/a/b?screen=pulls",
    });
    expect(waitsIn([pull("changes", 3)], "/gh/a/b")?.href).toBe("/gh/a/b?screen=pulls&pr=3");
    expect(waitsIn([], "/gh/a/b")).toBeNull();
  });
});
