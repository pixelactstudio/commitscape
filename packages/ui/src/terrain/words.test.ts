import { describe, expect, it } from "vite-plus/test";
import { agoWords, fullDate, shortMonth, splitPath } from "./words";

describe("the words of the land", () => {
  it("split a path into its folder and its name", () => {
    expect(splitPath("src/router/match.ts")).toEqual(["src/router/", "match.ts"]);
    expect(splitPath("README.md")).toEqual(["", "README.md"]);
  });

  it("tell a day and a month on the Report's clock", () => {
    const late = Date.UTC(2026, 8, 30, 22) / 1000;
    expect([fullDate(late), fullDate(late, 180), shortMonth(late, 180)]).toEqual([
      "30 September 2026",
      "1 October 2026",
      "Oct 2026",
    ]);
  });

  it("say how long ago something was", () => {
    const now = 1_700_000_000;
    expect([0, 1, 12, 90, 900].map((d) => agoWords(now - d * 86_400, now))).toEqual([
      "today",
      "a day ago",
      "12 days ago",
      "3 months ago",
      "2 years ago",
    ]);
  });
});
