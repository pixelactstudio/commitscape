import { describe, expect, it } from "vite-plus/test";
import type { CommitRow } from "@commitscape/data";
import { DAY, clock, daysOf, dayWords, kindOf, stripOf } from "./stream";

const row = (sha: string, landed: number, personId = 1, added: number | null = 1): CommitRow => ({
  sha,
  at: landed,
  landed,
  offset: 0,
  personId,
  subject: sha,
  kind: 0,
  merge: false,
  mainline: true,
  files: 1,
  added,
  removed: added === null ? null : 0,
});

describe("the commit stream", () => {
  it("groups commits by the day they landed, with their people and lines", () => {
    const days = daysOf(
      [
        row("c", 10 * DAY + 3600, 1, 5),
        row("b", 10 * DAY + 60, 2, 2),
        row("a", 9 * DAY + 60, 1, null),
      ],
      [],
      { top: true, more: false },
    );
    expect(days.map((d) => [d.day, d.rows.length, d.people, d.added])).toEqual([
      [10, 2, 2, 7],
      [9, 1, 1, null],
    ]);
    expect(days.at(-1)?.cut).toBe(false);
  });

  it("puts a release above the newest commit it holds, on the day it was made, and marks the last day cut while more pages wait", () => {
    const tag = {
      name: "v1",
      time: 10 * DAY + 120,
      step: "minor",
      channel: "stable",
      commits: 2,
      people: 1,
    };
    const days = daysOf(
      [row("c", 10 * DAY + 3600), row("b", 10 * DAY + 60), row("a", 9 * DAY)],
      [tag],
      { top: true, more: true },
    );
    expect(days[0]?.items.map((i) => (i.type === "row" ? i.row.sha : i.tag.name))).toEqual([
      "c",
      "v1",
      "b",
    ]);
    expect(days.at(-1)?.cut).toBe(true);
    const late = daysOf([row("b", 10 * DAY)], [{ ...tag, time: 11 * DAY }], {
      top: false,
      more: false,
    });
    expect(late[0]?.items).toHaveLength(1);
  });

  it("names days, Kinds and times the way the list reads them", () => {
    expect(dayWords(20, 20).title).toBe("Today");
    expect(dayWords(19, 20).title).toBe("Yesterday");
    expect(dayWords(15, 20)).toEqual({ title: "Friday", sub: "16 January" });
    expect(kindOf("features")).toEqual({ label: "Feature", tone: "violet" });
    expect(kindOf("fixes").tone).toBe("orange");
    expect(clock(3600 * 13 + 31 * 60, 0)).toBe("13:31");
    expect(clock(0, 120)).toBe("02:00");
    expect(
      stripOf(
        [
          { kind: "other", commits: 9 },
          { kind: "fixes", commits: 3 },
          { kind: "features", commits: 5 },
          { kind: "docs", commits: 0 },
        ],
        ["features", "fixes", "docs", "other"],
      ).map((k) => k.kind),
    ).toEqual(["features", "fixes", "other"]);
  });
});
