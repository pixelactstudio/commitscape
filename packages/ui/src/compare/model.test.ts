import { describe, expect, test } from "vite-plus/test";
import {
  NOT_IN_REPORT,
  readShared,
  type Affiliation,
  type Lookup,
  type Responses,
  type Vitals,
} from "@commitscape/data";
import fixture from "./fixtures/compare.json";
import {
  absentOf,
  ASKING,
  compareEntries,
  fillOf,
  gotOf,
  measuresOf,
  NOT_ASKED,
  NOT_HELD,
  READING,
  statusOf,
  type Column,
  type Measure,
} from "./model";

const bundle = new TextEncoder().encode(JSON.stringify(fixture));

const vitals = fixture.reports[0]?.data["/api/vitals?"] as Vitals;

const measures = (columns: Column[]): Record<string, Measure> =>
  Object.fromEntries(measuresOf(columns).flatMap((g) => g.measures.map((m) => [m.key, m])));

async function columnsOf(): Promise<Column[]> {
  const shared = await readShared(bundle);
  if (shared.kind !== "compare") throw new Error("not a compare bundle");
  return Promise.all(
    compareEntries(shared.reports, "share:t").map(async ({ source }) => {
      if (!source) throw new Error("no source");
      const ask = async <T>(path: string) =>
        source.get<T>(path, {}).then(
          (data) => ({ data, error: null }),
          (err: Error) => ({ data: null, error: err.message }),
        );
      return {
        absent: null,
        vitals: gotOf(await ask<Vitals>("/api/vitals")),
        affiliation: gotOf(await ask("/api/affiliation")),
        responses: gotOf(await ask<Responses>("/api/responses")),
      } as Column;
    }),
  );
}

describe("a measure's Meter", () => {
  test("fills against the largest of its row, against 100% for a share, and not at all for a missing number or a text row", () => {
    const row = (scale: Measure["scale"], ns: (number | null)[]): Measure => ({
      key: "k",
      label: "k",
      about: "",
      scale,
      cells: ns.map((n) => ({ kind: "value", text: String(n), n })),
    });
    expect([0, 1, 2].map((i) => fillOf(row("max", [3, 6, null]), i))).toEqual([0.5, 1, null]);
    expect(fillOf(row("share", [0.42]), 0)).toBe(0.42);
    expect(fillOf(row("none", [5]), 0)).toBeNull();
    expect(fillOf({ ...row("max", [1]), cells: [{ kind: "note", words: ASKING }] }, 0)).toBeNull();
  });
});

describe("a repository's Status", () => {
  test("is Archived when GitHub says so, over the history's", () => {
    expect(statusOf(vitals, null)).toBe("active");
    expect(statusOf(vitals, { archived: false } as Responses)).toBe("active");
    expect(statusOf(vitals, { archived: true } as Responses)).toBe("archived");
  });

  test("without a commit in a year it says so, rather than calling the repository abandoned", () => {
    const column: Column = {
      absent: null,
      vitals: gotOf({ data: { ...vitals, status: "abandoned" }, error: null }),
      affiliation: { state: "missing" },
      responses: { state: "missing" },
    };
    expect(statusOf(column.vitals.state === "ok" ? column.vitals.data : vitals, null)).toBe(
      "abandoned",
    );
    expect(measures([column]).maintainers?.cells[0]).toMatchObject({
      kind: "value",
      text: "2",
      n: 2,
    });
  });
});

describe("a column without numbers", () => {
  test("says why: being read, not found, or private", () => {
    const lookup = (over: Partial<Lookup>) => ({ status: "ok", build: null, ...over }) as Lookup;
    expect(
      absentOf(
        lookup({ build: { id: "b", state: "running", step: null, reason: null, requestedAt: 1 } }),
      ),
    ).toBe(READING);
    expect(absentOf(lookup({}))).toBe(READING);
    expect(absentOf(lookup({ status: "not_found" }))).toBe("Not found");
    expect(absentOf(lookup({ status: "private" }))).toMatch(/^Private/);
    expect(absentOf(undefined)).toBe(NOT_HELD);
  });

  test("an answer still being gathered asks GitHub, a missing or null one was not asked, and a missing Head Section is not in the Report", () => {
    const base: Column = {
      absent: null,
      vitals: gotOf({ data: vitals, error: null }),
      affiliation: gotOf<Affiliation>({ data: null, error: NOT_IN_REPORT }),
      responses: gotOf({ data: { gathering: true } as unknown as Responses, error: null }),
    };
    const cell = (c: Column, key: string) => measures([c])[key]?.cells[0];
    expect(cell(base, "issues")).toEqual({ kind: "note", words: ASKING });
    expect(cell(base, "work")).toEqual({ kind: "note", words: NOT_HELD });
    expect(
      cell(
        { ...base, responses: gotOf({ data: null as unknown as Responses, error: null }) },
        "reviews",
      ),
    ).toEqual({ kind: "note", words: NOT_ASKED });
    expect(
      cell(
        { ...base, responses: gotOf<Responses>({ data: null, error: NOT_IN_REPORT }) },
        "merges",
      ),
    ).toEqual({ kind: "note", words: NOT_ASKED });
    expect(cell({ ...base, absent: READING }, "bus")).toEqual({ kind: "note", words: READING });
    expect(cell({ ...base, reading: true }, "work")).toEqual({ kind: "note", words: READING });
  });
});

describe("a Shared compare bundle", () => {
  test("reads each Report through its own source, and fills each measure against its row, with no winner overall", async () => {
    const shared = await readShared(bundle);
    if (shared.kind !== "compare") throw new Error("not a compare bundle");
    const entries = compareEntries(shared.reports, "share:t");
    expect(entries.map((e) => [e.name, e.href, e.source?.id])).toEqual([
      ["acme/rockets", "/gh/acme/rockets", "share:t:0"],
      ["acme/fuel", "/gh/acme/fuel", "share:t:1"],
    ]);
    const rows = measures(await columnsOf());
    expect(rows.maintainers?.cells.map((c) => c.kind === "value" && c.text)).toEqual(["2", "0"]);
    expect(rows.work?.cells.map((c) => c.kind === "value" && c.text)).toEqual([
      "Company-led, acme.example 67%",
      "Community",
    ]);
    expect(rows.elephant?.cells).toEqual([
      { kind: "value", text: "1", aux: "28% of commits left out", n: 1 },
      { kind: "value", text: "–", aux: "no company addresses", n: null },
    ]);
    expect(rows.issues?.cells[0]).toMatchObject({ kind: "value", text: "90%", aux: "in 5 h" });
    expect(rows.issues?.cells[1]).toEqual({ kind: "note", words: NOT_ASKED });
    expect(rows.gap?.cells.map((c) => c.kind === "value" && c.text)).toEqual([
      "2 months",
      "7 months",
    ]);
    expect(rows.releases && fillOf(rows.releases, 1)).toBeCloseTo(1 / 6);
  });
});

describe("the measures of concentration and owners gone", () => {
  test("read the Vitals' new numbers, and say when an older Report lacks them", () => {
    const knowledge = {
      lines: 1000,
      active: 500,
      quiet: 200,
      gone: 300,
      nobody: 0,
      active_share: 0.5,
      quiet_share: 0.2,
      gone_share: 0.3,
      nobody_share: 0,
    };
    const now: Column = {
      absent: null,
      vitals: gotOf({
        data: {
          ...vitals,
          concentration: { busiest: 20, files: 4, changes: 80, share: 0.8 },
          knowledge,
        },
        error: null,
      }),
      affiliation: { state: "missing" },
      responses: { state: "missing" },
    };
    const old: Column = {
      absent: null,
      vitals: gotOf({
        data: { ...vitals, concentration: undefined, knowledge: undefined } as unknown as Vitals,
        error: null,
      }),
      affiliation: { state: "missing" },
      responses: { state: "missing" },
    };
    const rows = measures([now, old]);
    expect(rows.concentration?.cells[0]).toMatchObject({
      kind: "value",
      text: "80%",
      aux: "of changes",
      n: 0.8,
    });
    expect(rows.gone?.cells[0]).toMatchObject({ kind: "value", text: "30%", n: 0.3 });
    expect(rows.concentration?.cells[1]).toEqual({ kind: "note", words: NOT_HELD });
    expect(rows.gone?.cells[1]).toEqual({ kind: "note", words: NOT_HELD });
  });
});

describe("how each repository merges", () => {
  test("is shown only where the Site keeps pull requests, each stage with how many it is from, or unknown", () => {
    const base: Column = {
      absent: null,
      vitals: { state: "missing" },
      affiliation: { state: "missing" },
      responses: { state: "missing" },
    };
    expect(measures([base])["cycle-pickup"]).toBeUndefined();
    const cycle: Column = {
      ...base,
      cycle: {
        state: "ok",
        data: {
          span: { since: null, until: 0 },
          merged: 4,
          stages: [
            { stage: "coding", n: 0, median: null },
            { stage: "pickup", n: 3, median: 7200 },
            { stage: "review", n: 2, median: 3600 },
            { stage: "merge", n: 2, median: 1800 },
          ],
          months: null,
        },
      },
    };
    const m = measures([cycle, { ...base, cycle: { state: "loading" } }]);
    expect(m["cycle-pickup"]?.cells[0]).toEqual({
      kind: "value",
      text: "2 h",
      aux: "3 of 4",
      n: 2,
    });
    expect(m["cycle-coding"]?.cells[0]).toMatchObject({ text: "–", aux: "unknown" });
    expect(m["cycle-merge"]?.cells[1]).toEqual({ kind: "loading" });
  });
});
