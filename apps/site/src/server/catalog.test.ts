import { describe, expect, test } from "vite-plus/test";
import { CATALOG, LISTS } from "@commitscape/data";
import { catalog, checkAsked, csvOf, entryOf, keyOfQuery, missingReason } from "./catalog";

const thrown = (run: () => unknown): unknown => {
  try {
    run();
  } catch (e) {
    return e;
  }
  return null;
};

describe("the API catalog", () => {
  test("names every answer with its params, its Window and whether it comes as CSV", () => {
    for (const path of Object.keys(LISTS)) expect(entryOf(path)?.csv, path).toBe(true);
    expect(entryOf("/api/risk")).toMatchObject({ window: true, type: "Risk", csv: true });
    expect(entryOf("/api/risk")?.params.map((p) => p.name)).toEqual([
      "window",
      "from",
      "to",
      "rank",
    ]);
    expect(entryOf("/api/vitals")).toMatchObject({ window: false, csv: false, params: [] });
    expect(entryOf("/api/release")?.params.find((p) => p.name === "tag")?.required).toBe(true);
    expect(catalog().answers).toBe(CATALOG);
    expect(new Set(CATALOG.map((e) => e.path)).size).toBe(CATALOG.length);
  });

  test("a question leaving out a param its answer needs is refused naming the param; others pass", () => {
    expect(thrown(() => checkAsked("/api/file", { window: "all" }))).toMatchObject({
      status: 400,
      detail: { reason: "missing_param", param: "path" },
    });
    expect(() => checkAsked("/api/release", { tag: "" })).toThrow("tag");
    expect(() => checkAsked("/api/file", { path: "src/a.rs" })).not.toThrow();
    expect(() => checkAsked("/api/someday", {})).not.toThrow();
    expect(missingReason("/api/risk")).toBe("not_in_report");
    expect(missingReason("/api/someday")).toBe("unknown_answer");
  });

  test("a question is its key, or its path with every other param", () => {
    expect(keyOfQuery(new URLSearchParams("key=/api/risk?window=1y"))).toBe("/api/risk?window=1y");
    expect(
      keyOfQuery(new URLSearchParams("path=/api/risk&window=1y&format=csv&at=5&top=200")),
    ).toBe("/api/risk?window=1y&top=200");
    expect(keyOfQuery(new URLSearchParams("path=/api/vitals"))).toBe("/api/vitals");
    expect(keyOfQuery(new URLSearchParams("window=1y"))).toBe("");
  });
});

describe("an answer as CSV", () => {
  const risk = {
    window: "1y",
    hotspots: [
      {
        path: "src/a,b.rs",
        churn: 4,
        owner: { person: { id: 1, name: 'Ann "A"' }, share: 0.5 },
        churn_by: [1, 2],
        tags: [],
      },
      { path: "=cmd()", churn: -2, owner: null, extra: "new\nline" },
    ],
    coupling: [{ first: "a", second: "b" }],
  };

  test("is one list's rows, nested fields as dotted columns, quoted where needed", () => {
    const csv = csvOf("/api/risk", risk, null);
    expect(csv.split("\r\n")).toEqual([
      "path,churn,owner.person.id,owner.person.name,owner.share,churn_by,tags,owner,extra",
      '"src/a,b.rs",4,1,"Ann ""A""",0.5,1;2,,,',
      '\'=cmd(),-2,,,,,,,"new\nline"',
      "",
    ]);
    expect(csvOf("/api/risk", risk, "coupling")).toBe("first,second\r\na,b\r\n");
  });

  test("of an answer or list that has no rows to give is a 400 naming its lists", () => {
    expect(thrown(() => csvOf("/api/risk", risk, "nothing"))).toMatchObject({
      status: 400,
      detail: {
        reason: "not_a_table",
        lists: [
          "hotspots",
          "coupling",
          "coupling_same_folder",
          "groups",
          "coupled_files",
          "departed",
          "quiet",
          "islands",
          "folders",
          "folder_coupling",
        ],
      },
    });
    expect(() => csvOf("/api/vitals", { bus_factor: 2 }, null)).toThrow("no list");
  });
});
