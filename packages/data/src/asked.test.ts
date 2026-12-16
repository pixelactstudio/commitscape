import { describe, expect, test } from "vite-plus/test";
import { askedOf, askOf, limited, PLAIN, rolesOf, topOf, totalOf, withoutList } from "./asked";
import { reportSource } from "./source";
import type { ListPage } from "./types";

const people = { window: "all", people: [{ id: 1 }, { id: 2 }, { id: 3 }], bots: [] };

const meta = {
  name: "r",
  windows: ["all"],
  window: "all",
  anchor: 0,
  history: "full",
  lines: "counted",
  avatars: false,
};

type Listed = { lists: Record<string, ListPage> } & Record<string, unknown>;

const hotspot = (path: string, role: string, churn: number) => ({ path, role, churn });

function risk() {
  const hotspots = Array.from({ length: 60 }, (_, i) =>
    hotspot(`src/f${String(i).padStart(2, "0")}.js`, "code", 100 - i),
  );
  hotspots.push(hotspot("src/__tests__/a-test.js", "test", 500), hotspot("ci.yml", "ci", 1));
  return {
    window: "all",
    hotspots,
    coupling: [
      { first: "a.expect.md", second: "b.expect.md", first_role: "test", second_role: "test" },
      { first: "src/a.js", second: "src/a-test.js", first_role: "code", second_role: "test" },
    ],
    departed: [],
    islands: [{ folder: "src/" }],
    folders: [{ folder: "" }, { folder: "src/" }],
    lists: {},
  };
}

const paths = (v: unknown, list: string) =>
  ((v as Listed)[list] as { path: string }[]).map((r) => r.path);

describe("an answer's lists", () => {
  test("say their total, and a request pages the first list unless it names another", () => {
    expect(limited("/api/people", askOf({ top: 1 }), people)).toEqual({
      ...people,
      people: [{ id: 1 }],
      lists: {
        people: {
          total: 3,
          offset: 0,
          shown: 1,
          sort: null,
          prefix: null,
          roles: null,
          by_role: null,
          strengths: null,
          by_strength: null,
          facets: null,
          complete: true,
        },
      },
    });
    expect((limited("/api/people", PLAIN, people) as Listed).people).toHaveLength(3);
    expect(limited("/api/activity", askOf({ top: 1 }), people)).toBe(people);
    expect(limited("/api/people", askOf({ top: 1 }), null)).toBeNull();
  });

  test("of hotspots default to code and say how many of each Role there are", () => {
    const v = limited("/api/risk", PLAIN, risk()) as Listed;
    expect(v.lists.hotspots).toMatchObject({
      total: 60,
      shown: 50,
      offset: 0,
      roles: ["code"],
      by_role: { code: 60, test: 1, ci: 1 },
      complete: true,
    });
    expect(v.lists.coupling).toMatchObject({ total: 1, shown: 1 });
    expect(v.lists.islands).toMatchObject({ total: 1 });
    expect(totalOf(v as never, "hotspots", v.hotspots as unknown[])).toBe(60);
  });

  test("page, sort and filter by path and Role as the engine does", () => {
    const page = limited("/api/risk", askOf({ list: "hotspots", top: 5, offset: 50 }), risk());
    expect(paths(page, "hotspots")).toEqual([
      "src/f50.js",
      "src/f51.js",
      "src/f52.js",
      "src/f53.js",
      "src/f54.js",
    ]);
    const both = limited(
      "/api/risk",
      askOf({ roles: "code,test", sort: "-churn", top: 2 }),
      risk(),
    ) as Listed;
    expect(paths(both, "hotspots")).toEqual(["src/__tests__/a-test.js", "src/f00.js"]);
    expect(both.lists.hotspots.total).toBe(61);
    const pairs = limited(
      "/api/risk",
      askOf({ list: "coupling", roles: "test", prefix: "src/" }),
      risk(),
    ) as Listed;
    expect(pairs.coupling).toEqual([risk().coupling[1]]);
    expect(pairs.lists.hotspots.shown).toBe(50);
  });

  test("held in part by a Shared Report keep their total and are paged only within what it holds", () => {
    const stored = limited("/api/risk", PLAIN, risk()) as Listed;
    stored.lists.hotspots = { ...stored.lists.hotspots, complete: false };
    const again = limited(
      "/api/risk",
      askOf({ offset: 10, top: 5, roles: "all" }),
      stored,
    ) as Listed;
    expect(paths(again, "hotspots")).toEqual([
      "src/f10.js",
      "src/f11.js",
      "src/f12.js",
      "src/f13.js",
      "src/f14.js",
    ]);
    expect(again.lists.hotspots).toMatchObject({
      total: 60,
      offset: 10,
      shown: 5,
      roles: ["code"],
      complete: false,
    });
    expect((limited("/api/risk", askOf({ offset: 50 }), stored) as Listed).hotspots).toEqual([]);
  });

  test("of coupled pairs show strong and moderate ones unless weak ones are asked for", () => {
    const pairs = [
      {
        first: "a.js",
        second: "b.js",
        first_role: "code",
        second_role: "code",
        strength: "strong",
      },
      {
        first: "c.js",
        second: "d.js",
        first_role: "code",
        second_role: "code",
        strength: "moderate",
      },
      { first: "e.js", second: "f.js", first_role: "code", second_role: "code", strength: "weak" },
    ];
    const plain = limited("/api/risk", PLAIN, { coupling: pairs }) as Listed;
    expect(plain.coupling).toHaveLength(2);
    expect(plain.lists.coupling).toMatchObject({
      total: 2,
      strengths: ["strong", "moderate"],
      by_strength: { strong: 1, moderate: 1, weak: 1 },
    });
    const weak = limited("/api/risk", askOf({ list: "coupling", strength: "weak" }), {
      coupling: pairs,
    }) as Listed;
    expect(weak.coupling).toEqual([pairs[2]]);
    expect(
      (
        limited("/api/risk", askOf({ list: "coupling", strength: "all" }), {
          coupling: pairs,
        }) as Listed
      ).coupling,
    ).toHaveLength(3);
  });

  test("the Releases' tags show the stable tags of the main family unless a family, channel or line is asked for", () => {
    const tag = (
      name: string,
      family: string | null,
      channel: string | null,
      line: string | null,
    ) => ({ name, family, channel, line });
    const tags = [
      tag("v2.0.0-rc.1", "", "pre-release", "2.0"),
      tag("v1.1.0", "", "stable", "1.1"),
      tag("cli-0.3.0", "cli", "stable", "0.3"),
      tag("v1.0.1", "", "stable", "1.0"),
      tag("status", null, null, null),
    ];
    const releases = { tags, main_family: "" };
    const plain = limited("/api/releases", PLAIN, releases) as Listed;
    expect((plain.tags as { name: string }[]).map((t) => t.name)).toEqual(["v1.1.0", "v1.0.1"]);
    expect(plain.lists.tags).toMatchObject({
      total: 2,
      facets: { family: "", channel: "stable", line: "all" },
    });
    const names = (params: Record<string, string>) =>
      (
        (limited("/api/releases", askOf(params), releases) as Listed).tags as { name: string }[]
      ).map((t) => t.name);
    expect(names({ family: "cli" })).toEqual(["cli-0.3.0"]);
    expect(names({ channel: "all" })).toEqual(["v2.0.0-rc.1", "v1.1.0", "v1.0.1"]);
    expect(names({ family: "all", channel: "all" })).toEqual([
      "v2.0.0-rc.1",
      "v1.1.0",
      "cli-0.3.0",
      "v1.0.1",
      "status",
    ]);
    expect(names({ line: "1.0" })).toEqual(["v1.0.1"]);
    expect(withoutList({ family: "cli", channel: "all", line: "1.0", tag: "v1" })).toEqual({
      tag: "v1",
    });
  });

  test("rows written before Roles pass any Role filter", () => {
    expect(
      (limited("/api/risk", PLAIN, { hotspots: [{ path: "a" }] }) as Listed).hotspots,
    ).toHaveLength(1);
  });

  test("the same from a stored Report", async () => {
    const source = reportSource({ meta, data: { "/api/people?window=all": people } }, "r");
    expect(await source.get("/api/people", { window: "all", top: 0 })).toMatchObject({
      people: [],
      lists: { people: { total: 3, shown: 0 } },
    });
    expect(await source.get("/api/people", { window: "all" })).toMatchObject(people);
  });
});

describe("a request's params", () => {
  test("ask for a whole number of rows up to the most, else for the default", () => {
    expect([topOf({ top: 8 }), topOf({ top: "0" }), topOf({ top: "1000" })]).toEqual([8, 0, 1000]);
    expect([
      topOf({}),
      topOf({ top: "" }),
      topOf({ top: "lots" }),
      topOf({ top: -1 }),
      topOf({ top: 1001 }),
      topOf({ top: 1.5 }),
    ]).toEqual([null, null, null, null, null, null]);
    expect(
      withoutList({
        window: "all",
        top: 8,
        offset: 2,
        list: "x",
        sort: "a",
        prefix: "p",
        roles: "code",
      }),
    ).toEqual({ window: "all" });
  });

  test("read a page strictly", () => {
    expect(
      askOf({
        list: "coupling",
        top: "200",
        offset: "50",
        sort: "-together",
        prefix: "src/",
        roles: "code, Test,nope",
      }),
    ).toEqual({
      list: "coupling",
      top: 200,
      offset: 50,
      sort: "-together",
      prefix: "src/",
      roles: ["code", "test"],
      strengths: null,
    });
    expect(askOf({ offset: "-3", sort: "a b", roles: "nope" })).toEqual(PLAIN);
    expect(rolesOf("all")).toHaveLength(5);
  });

  test("a question keeps only the params its answer depends on", () => {
    expect(askedOf({ window: "all", person: 3, folder: "src/", top: 8, path: "" })).toEqual({
      window: "all",
      top: 8,
    });
    expect(askedOf({ window: "1y", person: 3, folder: "src/" }, "/api/activity")).toEqual({
      window: "1y",
      person: 3,
    });
    expect(askedOf({ window: "1y", person: 3 }, "/api/overview")).toEqual({ window: "1y" });
    expect(askedOf({ base: "v1.0.0", tag: "v1.1.0", from: "" })).toEqual({
      base: "v1.0.0",
      tag: "v1.1.0",
    });
    expect(askedOf({ window: "1y", rank: "complexity", id: 7 })).toEqual({
      window: "1y",
      rank: "complexity",
      id: 7,
    });
    expect(
      askedOf({
        list: "coupling",
        offset: 50,
        sort: "-degree",
        prefix: "src/",
        roles: "code",
        other: 1,
      }),
    ).toEqual({ list: "coupling", offset: 50, sort: "-degree", prefix: "src/", roles: "code" });
  });
});
