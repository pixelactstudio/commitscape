import { describe, expect, test } from "vite-plus/test";
import { layoutSpine } from "./spineLayout";
import {
  barStep,
  besideLines,
  binned,
  cutBar,
  gridStep,
  layoutActivity,
  onLines,
} from "./activityLayout";
import { sortRows } from "./apartLayout";
import { tableRows } from "./arrivalsLayout";
import { fewEnoughForColumns, weeksOf } from "./columnsLayout";
import { coreTone, layoutCore } from "./coreLayout";
import { dateMarks, fit, hours, short, spaced, written } from "./format";
import {
  findCut,
  HILL_FLOOR,
  layoutHills,
  rankRows,
  scaleHills,
  stretchFactor,
} from "./hillsLayout";
import { grabbed, move } from "./historyLayout";
import { placeNames } from "./hotspotsLayout";
import { topLanguages } from "./languagesLayout";
import { thread } from "./lifeLinesLayout";
import { marksOf } from "./marksLayout";
import { crest } from "./curve";
import { hill, lift, mono, samples, spread } from "./math";
import { layoutPosts } from "./postsLayout";
import { bands } from "./riverLayout";
import { busiestWeek, layers, layoutShoreline } from "./shorelineLayout";
import { density, FEW, layoutSteps } from "./stepsLayout";
import { ageWords, halfWords, layoutAge, periodAt, periodTones, ROW, rowAt } from "./codeAgeLayout";
import { namedReleases, tideSegments } from "./tideLayout";
import { layoutWaits } from "./waitsLayout";

const zeros = (n: number) => Array<number>(n).fill(0);
const days = (n: number, at: Record<number, number> = {}) => {
  const out = zeros(n);
  for (const [i, v] of Object.entries(at)) out[Number(i)] = v;
  return out;
};
const row = (id: string, series: number[]) => ({
  id,
  name: id,
  days: series,
});
const hillsOptions = {
  width: 810,
  from: 0,
  to: 364,
  amp: 148,
  rowMin: 30,
  labelWidth: 84,
  valueWidth: 44,
};

describe("the curves", () => {
  test("a path goes through every point and never overshoots", () => {
    const d = mono([
      [0, 10],
      [10, 0],
      [20, 0],
      [30, 10],
    ]);
    expect(d.startsWith("M0 10C")).toBe(true);
    const ys = [...d.matchAll(/[\d.]+ (-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...ys)).toBeLessThanOrEqual(10);
  });

  test("nothing and one point draw no curve", () => {
    expect(mono([])).toBe("");
    expect(mono([[3, 4]])).toBe("M3 4");
  });

  test("a hill keeps its weekly rate and takes no samples from nothing", () => {
    const flat = Array<number>(100).fill(2);
    expect(hill(flat, [50], 4)[0]).toBeCloseTo(14, 5);
    expect(hill(flat, [0, 3, 97, 99], 4).every((v) => Math.abs(v - 14) < 1e-9)).toBe(true);
    expect(hill([0, 0, 7, 0, 0], [-40, 2, 60], 1)).toEqual([0, expect.closeTo(19.728, 2), 0]);
    const known = new Array<number>(60).fill(2, 30);
    expect(hill(known, [10, 30, 45, 59], 4).map(Math.round)).toEqual([0, 14, 14, 14]);
    expect(samples(0, 0, 2)).toEqual([]);
    expect(samples(0, 1, 2)).toEqual([0]);
    expect(samples(0, 6, 2)).toEqual([0, 2, 4, 5]);
  });

  test("the line is drawn only where there is a hill", () => {
    const values = [0, 0, 1, 2, 1, 0, 0];
    const points = values.map((v, i) => [i, v] as const);
    expect(crest(values, points).startsWith("M2 1")).toBe(true);
    expect(crest([0, 0, 0], points.slice(0, 3))).toBe("");
  });

  test("a week on its own stands 2.5 high and anything else 1", () => {
    const out = lift([0, 0.5, 0, 0, 20, 30, 20, 0], 1);
    expect(out[1]).toBeCloseTo(2.5);
    expect(out[0]).toBe(0);
    expect(out[5]).toBe(30);
    expect(lift([0.05, 9], 1)[0]).toBe(1);
  });

  test("labels are pushed apart without changing their order", () => {
    const [a, b, c] = spread([10, 12, 14], 20);
    expect(a).toBeCloseTo(-8, 1);
    expect(b).toBeCloseTo(12, 1);
    expect(c).toBeCloseTo(32, 1);
    expect(spread([1, 2], 20, 0, 100)).toEqual([0, 20]);
  });
});

describe("hills", () => {
  test("the quietest row is first and past eleven rows the rest are one", () => {
    const rows = Array.from({ length: 14 }, (_, i) => row(`f${i}`, days(30, { 1: i + 1 })));
    const ranked = rankRows(rows, 0, 30);
    expect(ranked).toHaveLength(11);
    const more = ranked.find((r) => r.id === "more")!;
    expect(more.name).toBe("4 more");
    expect(more.rest).toBe(true);
    expect(more.total).toBe(1 + 2 + 3 + 4);
    expect(ranked.at(-1)!.id).toBe("more");
    const others = ranked.slice(0, -1).map((r) => r.total);
    expect(others).toEqual([...others].sort((a, b) => a - b));
  });

  test("the rows drawn together stay last even when they have fewer commits than the others", () => {
    const rows = [
      row("a", days(30, { 1: 9 })),
      { ...row("more", days(30, { 1: 1 })), rest: true },
      row("b", days(30, { 1: 5 })),
    ];
    expect(rankRows(rows, 0, 30).map((r) => r.id)).toEqual(["b", "a", "more"]);
  });

  test("a row gets the room its own peak needs", () => {
    const busy = Array<number>(364).fill(4);
    const quiet = days(364, { 100: 1 });
    const laid = layoutHills(
      rankRows([row("a", quiet), row("b", busy), row("c", busy)], 0, 364),
      hillsOptions,
    );
    const [a, b, c] = laid.rows.map((r) => r.base);
    expect(b! - a!).toBeGreaterThan(30);
    expect(c! - b!).toBeGreaterThan(30);
    expect(laid.height).toBe(c! + 10);
  });

  test("many folders drawn together never set the scale of the others", () => {
    const steady = Array<number>(364).fill(3);
    const crowd = Array<number>(364).fill(40);
    const laid = layoutHills(
      rankRows([row("a", steady), { ...row("more", crowd), rest: true }], 0, 364),
      hillsOptions,
    );
    expect(laid.ceiling).toBeLessThan(40);
    expect(laid.reach[0]!).toBeGreaterThan(laid.reach[1]! * 0.9);
  });

  test("when one scale leaves a good part of the rows flat, each row gets a scale of its own", () => {
    const big = Array<number>(364).fill(4);
    const small = Array<number>(364).fill(0.1);
    const rows = [row("a", big), row("b", big), row("c", small), row("d", small)];
    const shared = layoutHills(rankRows(rows, 0, 364), { ...hillsOptions, by: "all" });
    const auto = layoutHills(rankRows(rows, 0, 364), { ...hillsOptions, by: "auto" });
    const { own, ceiling } = scaleHills(rankRows(rows, 0, 364), { ...hillsOptions, by: "auto" });
    expect([own, ceiling]).toEqual([auto.own, auto.ceiling]);
    expect(shared.own).toBe(false);
    expect(auto.own).toBe(true);
    expect(auto.scales[0]!).toBeGreaterThan(shared.scales[0]! * 2);
    expect(Math.min(...auto.reach)).toBeGreaterThanOrEqual(40);
  });

  test("rows stand further apart to fill the room, never less than before and never past 2.2 times", () => {
    const bases = [20, 70, 120];
    expect(stretchFactor(bases, undefined)).toBe(1);
    expect(stretchFactor(bases, 100)).toBe(1);
    expect(stretchFactor(bases, 130)).toBe(1);
    expect(stretchFactor(bases, 190)).toBeCloseTo(180 / 120);
    expect(stretchFactor(bases, 1000)).toBe(2.2);
    expect(stretchFactor([], 300)).toBe(1);
  });

  test("a row that rests joins its stretches of work with a dotted line on its base", () => {
    const gap = days(364, {});
    for (let i = 0; i < 40; i++) gap[i] = 3;
    for (let i = 200; i < 240; i++) gap[i] = 3;
    const [laid] = layoutHills(rankRows([row("a", gap)], 0, 364), hillsOptions).rows;
    expect(laid!.quiet).toMatch(/^M[\d.]+ [\d.]+H[\d.]+$/);
    expect(laid!.quiet).toContain(` ${laid!.base}H`);
    const [solid] = layoutHills(
      rankRows([row("a", days(364, { 1: 1 }).fill(2))], 0, 364),
      hillsOptions,
    ).rows;
    expect(solid!.quiet).toBe("");
  });

  test("little looks little: the scale never drops under 12 a week", () => {
    const laid = layoutHills(rankRows([row("a", days(364, { 360: 1 }))], 0, 364), hillsOptions);
    expect(laid.ceiling).toBe(HILL_FLOOR);
    expect(laid.giant).toBeNull();
  });

  test("a week over four times the next is cut and labelled", () => {
    const steady = Array<number>(364).fill(3);
    const giant = steady.map((v, i) => (i >= 80 && i < 87 ? 134 : v));
    const laid = layoutHills(rankRows([row("a", steady), row("b", giant)], 0, 364), hillsOptions);
    expect(laid.giant?.week).toBe(938);
    expect(laid.ceiling).toBeLessThan(40);
    expect(findCut([[0, 0, 0]], [0, 1, 2], 4)).toBeNull();
  });

  test("ten years on a phone stays a few hundred samples a row", () => {
    const long = Array.from({ length: 3650 }, (_, i) => i % 5);
    const laid = layoutHills(rankRows([row("a", long)], 0, 3650), {
      ...hillsOptions,
      width: 358,
      to: 3650,
    });
    expect(laid.at.length).toBeLessThan(200);
    expect(laid.rows[0]!.area).not.toContain("NaN");
  });

  test("no rows at all is an empty drawing", () => {
    const laid = layoutHills([], hillsOptions);
    expect(laid.rows).toEqual([]);
    expect(Number.isFinite(laid.height)).toBe(true);
  });
});

test("an end of the Window never passes the other or leaves the history", () => {
  expect(move([10, 20], "from", 30, 100)).toEqual([19, 20]);
  expect(move([10, 20], "to", -30, 100)).toEqual([10, 11]);
  expect(move([10, 20], "all", -30, 100)).toEqual([0, 10]);
  expect(move([10, 20], "all", 300, 100)).toEqual([90, 100]);
  expect(grabbed(101, 100, 120)).toBe("from");
  expect(grabbed(119, 100, 120)).toBe("to");
  expect(grabbed(160, 100, 200)).toBe("all");
});

test("you are always one of the four named, the rest are one band", () => {
  const people = [
    ...Array.from({ length: 6 }, (_, i) => ({
      id: `p${i}`,
      name: `P${i}`,
      days: [10 - i],
    })),
    { id: "me", name: "You", days: [1], you: true },
  ];
  const out = bands(people, 0, 1);
  expect(out.map((p) => p.id)).toEqual(["p0", "p1", "p2", "me", "others"]);
  expect(out.at(-1)!.name).toBe("3 others");
  expect(bands([people[0]!], 0, 1)).toHaveLength(1);
  expect(bands([], 0, 1)).toEqual([]);
});

describe("how old the code is", () => {
  const place = (id: string, lines: number[]) => ({
    id,
    name: id,
    lines,
    before: lines[0] ?? 0,
    middle: 300,
  });
  const options = (width: number) => ({
    width,
    labels: ["2024", "2025", "2026"],
    whole: [10, 30, 60],
    places: [place("apps/server", [5, 15, 30]), place("docs", [5, 15, 30])],
  });

  test("a colour is an age: the newest period is the strongest, the oldest the palest olive", () => {
    expect(periodTones(1)).toEqual(["data-amount-4"]);
    expect(periodTones(3)).toEqual(["data-old-4", "data-new-1", "data-new-5"]);
    const many = periodTones(40);
    expect(many[0]).toBe("data-old-4");
    expect(many.at(-1)).toBe("data-new-5");
    expect(many).toHaveLength(40);
  });

  test("every folder has a row of the same length, split old to new by its own lines", () => {
    const layout = layoutAge(options(1200));
    expect(layout.stacked).toBe(false);
    const [a, b] = layout.rows;
    const end = (r: typeof a) => r!.segments.at(-1)!.x + r!.segments.at(-1)!.width;
    expect(Math.round(end(a))).toBeGreaterThanOrEqual(
      Math.round(layout.block.barX + layout.block.barW) - 1,
    );
    expect(Math.round(end(a))).toBe(Math.round(end(b)));
    expect(a!.segments.map((s) => s.band)).toEqual([0, 1, 2]);
    expect(a!.segments[0]!.width).toBeLessThan(a!.segments[2]!.width);
    expect(a!.older).toBeCloseTo(0.1);
  });

  test("a repository with nothing over a year old leaves that column out and gives its room to the rows", () => {
    const old = layoutAge(options(1200));
    const o = options(1200);
    const young = layoutAge({ ...o, places: o.places.map((p) => ({ ...p, before: 0 })) });
    expect([old.hasOlder, young.hasOlder]).toEqual([true, false]);
    expect(young.block.barW).toBeGreaterThan(old.block.barW);
    expect(young.block.middleX).toBe(old.block.middleX);
  });

  test("with little room the drawings stand one over the other", () => {
    const layout = layoutAge(options(700));
    expect(layout.stacked).toBe(true);
    expect(layout.block.x).toBe(0);
    expect(layout.block.top).toBeGreaterThan(layout.chart.top + layout.chart.height);
  });

  test("a bar for each period, the tallest as high as the chart, and a point finds its period or its row", () => {
    const layout = layoutAge(options(1200));
    expect(layout.chart.bars).toHaveLength(3);
    expect(layout.chart.bars[2]!.height).toBeGreaterThan(layout.chart.bars[0]!.height * 5);
    expect(periodAt(layout, 1, 3)).toBe(0);
    expect(periodAt(layout, layout.chart.width - 1, 3)).toBe(2);
    expect(periodAt(layout, layout.chart.width + 50, 3)).toBeNull();
    const row = layout.rows[1]!;
    expect(rowAt(layout, layout.block.barX + layout.block.barW - 2, row.y + ROW / 2)).toEqual({
      row: "docs",
      band: 2,
    });
    expect(rowAt(layout, layout.block.x + 4, row.y + 4)).toEqual({ row: "docs", band: null });
  });

  test("where half of the code stands, since a month or in the last days or weeks", () => {
    const at = Date.UTC(2026, 11, 24) / 1000;
    expect(halfWords(at, 100)).toBe("since September");
    expect(halfWords(at, 400)).toBe("since November 2025");
    expect(halfWords(at, 20)).toBe("in the last 3 weeks");
    expect(halfWords(at, 29)).toBe("in the last 4 weeks");
    expect(halfWords(at, 33)).toBe("since November");
  });

  test("an age in words", () => {
    expect([1, 10, 20, 100, 400, 900, 1900].map(ageWords)).toEqual([
      "1 day",
      "10 days",
      "3 weeks",
      "3 months",
      "13 months",
      "2.5 years",
      "5 years",
    ]);
  });
});

test("weeks end on the last day, and eight a week or fewer are columns", () => {
  expect(weeksOf([1, 1, 1, 1, 1, 1, 1, 1, 1])).toEqual([2, 7]);
  expect(weeksOf([])).toEqual([]);
  expect(fewEnoughForColumns([8, 0])).toBe(true);
  expect(fewEnoughForColumns([9])).toBe(false);
});

test("past 220 the dots become columns", () => {
  const waiting = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: String(i), hours: i + 1 }));
  expect(layoutWaits(waiting(220), { width: 400, height: 48 }).many).toBe(false);
  expect(layoutWaits(waiting(221), { width: 400, height: 48 }).many).toBe(true);
  expect(layoutWaits([], { width: 400, height: 48 }).others).toBe("");
});

test("past 2,000 a mark stands for more than one", () => {
  expect(marksOf(0)).toEqual({ marks: 0, each: 1 });
  expect(marksOf(1000)).toEqual({ marks: 1000, each: 1 });
  expect(marksOf(48_200)).toEqual({ marks: 1928, each: 25 });
});

test("the tide falls to zero at each release and the rest waits", () => {
  const segments = tideSegments([1, 2, 3, 4], [{ day: 1, name: "v1" }]);
  expect(segments.map((s) => [s.name, s.commits])).toEqual([
    ["v1", 3],
    [null, 7],
  ]);
  expect(tideSegments([], [])).toHaveLength(1);
  const near = [
    { x: 100, commits: 5, name: "v1" },
    { x: 104, commits: 9, name: "v2" },
    { x: 300, commits: 1, name: "v3" },
  ];
  expect([...namedReleases(near)].sort((a, b) => a - b)).toEqual([1, 2]);
});

test("a life line is as long as the person's commits, with a colour where it changes", () => {
  const weeks = (n: number, [from, to]: [number, number], high: number) =>
    Array.from({ length: n }, (_, i) => (i >= from && i <= to ? high : 1));
  const options = { width: 400, height: 44, max: 10 };
  expect(thread({ id: "a", name: "A", weeks: [0, 0] }, options)).toBeNull();
  const one = thread({ id: "a", name: "A", weeks: days(100, { 50: 1 }) }, options);
  expect(one?.dot).toBe(true);
  const long = thread({ id: "a", name: "A", weeks: Array(520).fill(3) }, options);
  expect(long?.dot).toBe(false);
  expect(long?.stops.map((s) => s.offset)).toEqual([0, 1]);
  const burst = thread({ id: "a", name: "A", weeks: weeks(520, [250, 270], 9) }, options);
  const tokens = burst?.stops.map((s) => s.token) ?? [];
  expect(tokens.length).toBeGreaterThan(3);
  expect(tokens.length).toBeLessThan(10);
  expect([tokens[0], tokens.at(-1)]).toEqual(["data-amount-4", "data-amount-4"]);
});

test("rows of the arrivals table stay 20 apart and inside the drawing", () => {
  const out = tableRows([250, 251, 252], 260);
  expect(out).toEqual([212, 232, 252]);
  expect(tableRows([], 260)).toEqual([]);
});

test("the core's frame is never thinner than four", () => {
  const layout = layoutCore([{ lines: 48_000, year: 2026 }], [], {
    height: 260,
    left: 8,
    bar: 30,
    now: 2026,
  });
  expect(layout.frame(100, 101).height).toBeGreaterThanOrEqual(4);
  expect(coreTone(2026, 2026)).toBe("data-amount-6");
  expect(coreTone(2000, 2026)).toBe("data-amount-1");
});

test("two names never lie on each other", () => {
  const dot = (name: string) => ({
    file: {
      id: name,
      name,
      commits: 1,
      lines: 1,
      state: "Active" as const,
    },
    x: 200,
    y: 100,
  });
  const out = placeNames([dot("a.ts"), dot("b.ts")], [dot("a.ts")], {
    left: 0,
    right: 400,
    top: 0,
    bottom: 200,
  });
  const [a, b] = out;
  expect(Math.abs(a!.y - b!.y) >= 18 || Math.abs(a!.x - b!.x) >= a!.width).toBe(true);
});

test("a name never covers a dot, and the first is always written", () => {
  const dot = (name: string, x: number, y: number) => ({
    file: { id: name, name, commits: 1, lines: 1, state: "Active" as const },
    x,
    y,
  });
  const crowd = Array.from({ length: 121 }, (_, i) =>
    dot(`d${i}`, 140 + (i % 11) * 12, 40 + Math.floor(i / 11) * 12),
  );
  const first = dot("renderer.js", 200, 100);
  const second = dot("a.ts", 212, 100);
  const out = placeNames([first, second], [first, second, ...crowd], {
    left: 0,
    right: 400,
    top: 0,
    bottom: 300,
  });
  expect(out[0]!.name).toBe("renderer.js");
  expect(out[0]!.lead).toBeDefined();
  for (const l of out)
    for (const d of [first, second, ...crowd])
      expect(d.x > l.x && d.x < l.x + l.width && d.y > l.y && d.y < l.y + 18).toBe(false);
});

test("rows that differ most come first, alike ones are apart", () => {
  const measure = (id: string, values: number[]) => ({
    id,
    name: id,
    what: "",
    values,
  });
  const out = sortRows([
    measure("alike", [10, 11]),
    measure("far", [1, 100]),
    measure("none", [0, 0]),
  ]);
  expect(out.apart.map((r) => r.id)).toEqual(["far"]);
  expect(out.alike.map((r) => r.id)).toEqual(["alike", "none"]);
});

test("six languages, then Others", () => {
  const language = (name: string, n: number) => ({ name, values: [n] });
  const out = topLanguages(Array.from({ length: 31 }, (_, i) => language(`L${i}`, i + 1)));
  expect(out).toHaveLength(7);
  expect(out.at(-1)!.name).toBe("Others");
  expect(topLanguages([])).toEqual([]);
});

test("four layers at most, the largest at the bottom", () => {
  const repository = (id: string, n: number) => ({
    id,
    name: id,
    made: [n],
  });
  const out = layers([1, 5, 2, 9, 3, 4].map((n) => repository(`r${n}`, n)));
  expect(out.map((r) => r.id)).toEqual(["r9", "r5", "r4", "more"]);
  expect(out.at(-1)!.made).toEqual([6]);
  expect(busiestWeek([]).total).toBe(0);
  expect(busiestWeek([1, 1, 1, 1, 1, 1, 1, 1]).total).toBe(7);
});

test("a year names its repositories where no name covers another", () => {
  const year = (id: string, at: number, made: number) => ({
    id,
    name: id,
    made: days(364, { [at]: made, [at + 1]: made }),
  });
  const out = layoutShoreline(
    [year("big", 300, 60), year("atlas", 40, 40), year("lumen", 180, 30)],
    { width: 1000, amp: 230, maxScale: 6, head: 30 },
  );
  expect(out.names.map((n) => n.id)).toEqual(["atlas", "lumen"]);
  expect(out.pin.day).toBe(301);
});

test("under ten pull requests each one is a dot", () => {
  const step = (n: number) => ({
    id: "a",
    name: "A",
    median: 3,
    waits: Array<number>(n).fill(3),
  });
  const options = { width: 620, labelWidth: 180, rowHeight: 78 };
  expect(layoutSteps([step(FEW - 1)], options).rows[0]!.dots).toHaveLength(9);
  expect(layoutSteps([step(FEW)], options).rows[0]!.dots).toEqual([]);
  expect(Math.max(...density([]))).toBe(0);
});

test("a day that removed far more than any other added is cut", () => {
  const out = layoutActivity([10, 20], [5, 31_000], {
    width: 1150,
    up: 170,
    from: 0,
    to: 2,
  });
  expect(out.cut?.value).toBe(31_000);
  expect(out.down).toBeCloseTo(170 * 1.2);
  expect(gridStep(2400)).toBe(1000);
});

test("with a room the plot keeps its height, and with nothing below the line zero is the floor", () => {
  const options = { width: 400, up: 100, from: 0, to: 2, room: 300 };
  const both = layoutActivity([10, 20], [5, 10], options);
  const only = layoutActivity([10, 20], undefined, options);
  expect(both.zero + both.down).toBeCloseTo(300);
  expect(both.down).toBeCloseTo(100);
  expect(only.down).toBe(0);
  expect(only.zero).toBeCloseTo(300);
});

test("a long Window is drawn a week or a month a bar, and a phone sooner", () => {
  expect([barStep(365, false), barStep(365, true), barStep(3650, false)]).toEqual([1, 7, 30]);
  expect(binned([1, 2, 3, 4, 5], 1, 5, 2)).toEqual([5, 9]);
  expect(cutBar([10, 20], [5, 31_000])).toBe(1);
  expect(cutBar([10, 20], [5, 8])).toBeNull();
});

test("an upright year has today at the top and is pressed by the day", () => {
  const out = layoutSpine(Array<number>(364).fill(3), 928);
  expect(out.y(363)).toBe(16);
  expect(out.y(0)).toBe(912);
  expect(out.day(out.y(200))).toBe(200);
  expect(out.area.endsWith("Z")).toBe(true);
  expect(layoutSpine([], 400).area).toBe("");
});

test("names on a drawing of days never touch", () => {
  const marks = [
    { x: 100, width: 80, text: "a" },
    { x: 190, width: 60, text: "b" },
    { x: 196, width: 60, text: "c" },
  ];
  const placed = besideLines(marks, 0, 400, 3);
  expect(placed.map((m) => [m.text, m.anchor])).toEqual([
    ["c", "start"],
    ["b", "end"],
    ["a", "end"],
  ]);
  expect(onLines(marks, 0, 400).map((m) => m.text)).toEqual(["c", "a"]);
});

test("dates and numbers are written as they are read", () => {
  expect(dateMarks("2025-12-11", 0, 364, 280, 30).map((m) => m.text)).toEqual([
    "Jan",
    "Apr",
    "Jul",
    "Oct",
  ]);
  expect(dateMarks("2019-03-14", 0, 2800, 600, 44)[0]!.text).toBe("2020");
  expect(dateMarks("2019-03-14", 0, 730, 620, 30).map((m) => m.text)).toContain("2020");
  expect(dateMarks("2019-03-14", 0, 730, 620, 30).map((m) => m.text)).not.toContain("Jan");
  expect(dateMarks("2025-01-01", 0, 0, 100)).toEqual([]);
  expect(short(2184)).toBe("2,184");
  expect(short(212_000)).toBe("212k");
  expect(short(1_284_300)).toBe("1.3M");
  expect(hours(3.67)).toBe("3h 40m");
  expect(hours(26)).toBe("1d 2h");
  expect(fit("kestrel-server/runtime", 80)).toBe("…/runtime");
});

test("a small year names its repositories only while there is room", () => {
  const posts = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: String(i),
      day: i * 3,
      repository: "a/b",
      lines: 10,
    }));
  const options = { width: 400, height: 140, from: 0, days: 364 };
  expect(layoutPosts(posts(11), options).names).toHaveLength(1);
  expect(layoutPosts(posts(38), options).names).toEqual([]);
  expect(layoutPosts([], options).posts).toEqual([]);
});

test("long histories are dated in years, counts keep their tenths", () => {
  const marks = dateMarks("2019-03-14", 0, 2800, 680, 44, 12);
  expect(marks.every((m) => /^\d{4}$/.test(m.text))).toBe(true);
  expect(written(7.4)).toBe("7.4");
  expect(written(5210)).toBe("5,210");
});

test("tick labels that would touch give way, the ends of the scale first", () => {
  expect(
    spaced([
      [0, 60],
      [50, 90],
      [150, 200],
      [190, 240],
    ]),
  ).toEqual([true, false, false, true]);
  expect(spaced([])).toEqual([]);
});
