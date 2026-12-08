import { describe, expect, test } from "vitest";
import { NOT_IN_REPORT, readShared, type Affiliation, type Dependencies, type Lookup, type Responses, type Vitals } from "@commitscape/data";
import fixture from "./fixtures/compare.json";
import { absentOf, ASKING, compareEntries, gotOf, NOT_ASKED, NOT_HELD, READING, rowsOf, statusOf, strongest, type Cell, type Column } from "./model";

const bundle = new TextEncoder().encode(JSON.stringify(fixture));

const vitals = fixture.reports[0]?.data["/api/vitals?"] as Vitals;

const value = (n: number | null): Cell => ({ kind: "value", text: String(n), n });

async function columnsOf(): Promise<Column[]> {
  const shared = await readShared(bundle);
  if (shared.kind !== "compare") throw new Error("not a compare bundle");
  return Promise.all(
    compareEntries(shared.reports, "share:t").map(async ({ source }) => {
      if (!source) throw new Error("no source");
      const ask = async <T,>(path: string) => source.get<T>(path, {}).then((data) => ({ data, error: null }), (err: Error) => ({ data: null, error: err.message }));
      return { absent: null, vitals: gotOf(await ask<Vitals>("/api/vitals")), affiliation: gotOf(await ask("/api/affiliation")), responses: gotOf(await ask<Responses>("/api/responses")) } as Column;
    }),
  );
}

describe("the strongest of a row", () => {
  test("is the highest or lowest known number, every column holding it, and none for a tie or a single number", () => {
    expect(strongest([value(3), value(5), value(5)], "higher")).toEqual([1, 2]);
    expect(strongest([value(3), value(5), value(null)], "lower")).toEqual([0]);
    expect(strongest([value(4), value(4)], "higher")).toEqual([]);
    expect(strongest([value(4), { kind: "note", words: ASKING }], "higher")).toEqual([]);
    expect(strongest([value(1), value(2)], null)).toEqual([]);
  });
});

describe("a repository's Status", () => {
  test("is Archived when GitHub says so, over the history's", () => {
    expect(statusOf(vitals, null)).toBe("active");
    expect(statusOf(vitals, { archived: false } as Responses)).toBe("active");
    expect(statusOf(vitals, { archived: true } as Responses)).toBe("archived");
  });

  test("without a commit in a year it says so, rather than calling the repository abandoned", () => {
    const column: Column = { absent: null, vitals: gotOf({ data: { ...vitals, status: "abandoned" }, error: null }), affiliation: { state: "missing" }, responses: { state: "missing" } };
    expect(rowsOf([column]).find((r) => r.key === "status")?.cells[0]).toMatchObject({ kind: "value", text: "No commits in a year" });
  });
});

describe("a column without numbers", () => {
  test("says why: being read, not found, or private", () => {
    const lookup = (over: Partial<Lookup>) => ({ status: "ok", build: null, ...over }) as Lookup;
    expect(absentOf(lookup({ build: { id: "b", state: "running", step: null, reason: null, requestedAt: 1 } }))).toBe(READING);
    expect(absentOf(lookup({}))).toBe(READING);
    expect(absentOf(lookup({ status: "not_found" }))).toBe("Not found");
    expect(absentOf(lookup({ status: "private" }))).toMatch(/^Private/);
    expect(absentOf(undefined)).toBe(NOT_HELD);
  });

  test("an answer still being gathered asks GitHub, a missing or null one was not asked, and a missing Head Section is not in the Report", () => {
    const base: Column = { absent: null, vitals: gotOf({ data: vitals, error: null }), affiliation: gotOf<Affiliation>({ data: null, error: NOT_IN_REPORT }), responses: gotOf({ data: { gathering: true } as unknown as Responses, error: null }) };
    const cell = (c: Column, key: string) => rowsOf([c])[rowsOf([c]).findIndex((r) => r.key === key)]?.cells[0];
    expect(cell(base, "issues")).toEqual({ kind: "note", words: ASKING });
    expect(cell(base, "work")).toEqual({ kind: "note", words: NOT_HELD });
    expect(cell({ ...base, responses: gotOf({ data: null as unknown as Responses, error: null }) }, "reviews")).toEqual({ kind: "note", words: NOT_ASKED });
    expect(cell({ ...base, responses: gotOf<Responses>({ data: null, error: NOT_IN_REPORT }) }, "merges")).toEqual({ kind: "note", words: NOT_ASKED });
    expect(cell({ ...base, absent: READING }, "status")).toEqual({ kind: "note", words: READING });
    expect(cell({ ...base, reading: true }, "work")).toEqual({ kind: "note", words: READING });
  });
});

describe("a Shared compare bundle", () => {
  test("reads each Report through its own source, and marks each row's strongest without an overall winner", async () => {
    const shared = await readShared(bundle);
    if (shared.kind !== "compare") throw new Error("not a compare bundle");
    const entries = compareEntries(shared.reports, "share:t");
    expect(entries.map((e) => [e.name, e.href, e.source?.id])).toEqual([
      ["acme/rockets", "/gh/acme/rockets", "share:t:0"],
      ["acme/fuel", "/gh/acme/fuel", "share:t:1"],
    ]);
    const rows = Object.fromEntries(rowsOf(await columnsOf()).map((r) => [r.key, r]));
    expect(rows.status?.cells.map((c) => c.kind === "value" && c.text)).toEqual(["Active", "Quiet"]);
    expect(rows.status?.strongest).toEqual([0]);
    expect(rows.old?.strongest).toEqual([]);
    expect(rows.work?.cells.map((c) => c.kind === "value" && c.text)).toEqual(["company-led (acme.example)", "community"]);
    expect(rows.work?.strongest).toEqual([]);
    expect(rows.issues?.cells[1]).toEqual({ kind: "note", words: NOT_ASKED });
    expect(rows.issues?.strongest).toEqual([]);
    expect(rows.trend?.cells[0]).toMatchObject({ kind: "value", n: 145 });
    expect(rows.stars?.cells).toEqual([{ kind: "value", text: "321", n: 321 }, { kind: "note", words: NOT_ASKED }]);
    expect(rows.stars?.strongest).toEqual([]);
  });
});

describe("the rows of concentration, owners gone and dependencies", () => {
  test("read the Vitals' new numbers and the flagged dependencies, and say when an older Report lacks them", () => {
    const knowledge = { lines: 1000, active: 500, quiet: 200, gone: 300, nobody: 0, active_share: 0.5, quiet_share: 0.2, gone_share: 0.3, nobody_share: 0 };
    const now: Column = {
      absent: null,
      vitals: gotOf({ data: { ...vitals, concentration: { busiest: 20, files: 4, changes: 80, share: 0.8 }, knowledge }, error: null }),
      affiliation: { state: "missing" },
      responses: { state: "missing" },
      deps: gotOf({ data: { read_at: 1, github: "read", manifests: [], packages: [{ status: "abandoned" }, { status: "healthy" }, { status: "one_person" }], lists: {} } as unknown as Dependencies, error: null }),
    };
    const old: Column = { absent: null, vitals: gotOf({ data: { ...vitals, concentration: undefined, knowledge: undefined } as unknown as Vitals, error: null }), affiliation: { state: "missing" }, responses: { state: "missing" } };
    const rows = Object.fromEntries(rowsOf([now, old]).map((r) => [r.key, r]));
    expect(rows.concentration?.cells[0]).toMatchObject({ kind: "value", text: "80%", n: 0.8 });
    expect(rows.gone?.cells[0]).toMatchObject({ kind: "value", text: "30%", n: 0.3 });
    expect(rows.deps?.cells[0]).toMatchObject({ kind: "value", text: "2", n: 2 });
    expect(rows.concentration?.cells[1]).toEqual({ kind: "note", words: NOT_HELD });
    expect(rows.gone?.cells[1]).toEqual({ kind: "note", words: NOT_HELD });
    expect(rows.deps?.cells[1]).toEqual({ kind: "note", words: NOT_HELD });
  });
});
