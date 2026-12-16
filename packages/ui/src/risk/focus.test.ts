import { describe, expect, test } from "vite-plus/test";
import type { Risk, RiskPerson } from "@commitscape/data";
import { theirHotspots, theirIslands } from "./focus";

const page = { total: 3, offset: 0, shown: 3 };
const person = (id: number) => ({ id, name: `P${id}`, colour: 0, login: null });

const risk = {
  hotspots: [{ path: "a.ts" }, { path: "b.ts" }, { path: "c.ts" }],
  islands: [
    { folder: "a/", owner: { person: person(1) } },
    { folder: "b/", owner: { person: person(2) } },
  ],
  lists: { hotspots: page, islands: { ...page, total: 2, shown: 2 } },
} as unknown as Risk;

describe("Risk under a person Focus", () => {
  test("keeps the Hotspots the person changed and says how many", () => {
    const theirs = { hotspots: [{ path: "c.ts" }, { path: "a.ts" }] } as unknown as RiskPerson;
    const out = theirHotspots(risk, theirs);
    expect(out.hotspots.map((h) => h.path)).toEqual(["a.ts", "c.ts"]);
    expect(out.lists.hotspots?.total).toBe(2);
    expect(theirHotspots(risk, null)).toBe(risk);
  });

  test("keeps the Knowledge Islands the person holds", () => {
    const out = theirIslands(risk, 2);
    expect(out.islands.map((i) => i.folder)).toEqual(["b/"]);
    expect(out.lists.islands?.total).toBe(1);
    expect(theirIslands(risk, undefined)).toBe(risk);
  });
});
