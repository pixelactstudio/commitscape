import { expect, test } from "vitest";
import type { CoupledRow, FolderOwners, PersonRef, Risk } from "@commitscape/data";
import { folderLabel, holderOf, lookup, normalise, suggest } from "./lookup";

const ann: PersonRef = { id: 1, name: "Ann", colour: 0, login: "ann" };
const bob: PersonRef = { id: 2, name: "Bob", colour: 1, login: null };

const folder = (path: string, commits: number): FolderOwners => ({ folder: path, parent: null, depth: path.split("/").length - 1, lines: 0, commits, bus_factor: 1, owners: [{ person: ann, commits, share: 1, active: true, state: "active", last_commit: 0 }] });

const pair = (first: string, second: string, roles: [string, string], degree: number, given: [number, number], together: number, strength: "strong" | "moderate"): CoupledRow => ({ first, second, first_role: roles[0], second_role: roles[1], cross_folder: first.split("/")[0] !== second.split("/")[0], kind: "pair", together, degree, first_given_second: given[0], second_given_first: given[1], strength });

const risk: Pick<Risk, "folders" | "hotspots" | "coupling" | "coupling_same_folder" | "departed" | "islands"> = {
  hotspots: [{ path: "src/parser/lex.rs", role: "code", lines: 400, churn: 12, score: 4800, complexity: 800, complexity_mean: 2, complexity_score: 9600, authors: 1, fixes: 0, churn_by: [], lines_added: null, lines_removed: null, net_lines: null, last_touched: 0, owner: null, owners: [{ person: bob, commits: 9 }] }],
  coupling: [pair("docs/a.md", "src/parser/lex.rs", ["docs", "code"], 0.4, [0.9, 0.42], 5, "moderate")],
  coupling_same_folder: [pair("src/parser/lex.rs", "src/parser/mod.rs", ["code", "code"], 0.5, [0.6, 0.75], 6, "strong"), pair("docs/a.md", "docs/b.md", ["docs", "docs"], 0.4, [0.5, 0.5], 5, "moderate")],
  departed: [{ folder: "old/", lines: 100, commits: 20, departed_share: 0.9, quiet_share: 0, owners: [] }],
  islands: [{ folder: "src/parser/", lines: 900, commits: 30, owner: { person: ann, commits: 28, share: 0.93, active: true, state: "active", last_commit: 0 } }],
  folders: [folder("", 200), folder("src/", 120), folder("src/parser/", 30)],
};

test("paths are read as typed, with the root under any of its names", () => {
  expect(normalise("  ./src/parser/ ")).toBe("src/parser/");
  expect(normalise("/src//lib.rs")).toBe("src/lib.rs");
  expect(normalise("src\\a.rs")).toBe("src/a.rs");
  for (const root of ["/", "(root)", ".", "./"]) expect(normalise(root)).toBe("/");
  expect(normalise("   ")).toBe("");
  expect(folderLabel("")).toBe("(root)");
  expect(folderLabel("src/")).toBe("src/");
});

test("a listed folder answers itself, with or without its slash", () => {
  for (const typed of ["src/parser/", "src/parser"]) {
    const found = lookup(risk, typed);
    expect(found).toMatchObject({ kind: "folder", path: "src/parser/", exact: true });
    expect(found?.folder?.folder).toBe("src/parser/");
    expect(found?.kind === "folder" && found.island?.owner.person.id).toBe(1);
  }
  expect(lookup(risk, "/")).toMatchObject({ kind: "folder", path: "", exact: true, folder: { folder: "" } });
});

test("a folder that is not listed walks up to the nearest listed one", () => {
  expect(lookup(risk, "src/parser/deep/")).toMatchObject({ kind: "folder", path: "src/parser/deep/", exact: false, folder: { folder: "src/parser/" } });
  expect(lookup(risk, "tests/")).toMatchObject({ kind: "folder", exact: false, folder: { folder: "" } });
  expect(lookup(risk, "old/")).toMatchObject({ kind: "folder", exact: false, departed: { folder: "old/" } });
  expect(lookup(risk, "old")).toMatchObject({ kind: "folder", path: "old/", exact: false, departed: { folder: "old/" } });
  expect(holderOf(risk.folders.filter((f) => f.folder !== ""), "tests/x.rs")).toBeNull();
  expect(holderOf(risk.folders, "srcx/a.rs")?.folder).toBe("");
});

test("a file listed in the panels answers with its owners and the files that change with it", () => {
  const found = lookup(risk, "src/parser/lex.rs");
  expect(found?.kind).toBe("file");
  if (found?.kind !== "file") return;
  expect(found.folder?.folder).toBe("src/parser/");
  expect(found.hotspot?.owners[0]?.person.name).toBe("Bob");
  expect(found.partners).toEqual([
    { path: "docs/a.md", together: 5, degree: 0.4, chance: 0.9 },
    { path: "src/parser/mod.rs", together: 6, degree: 0.5, chance: 0.75 },
  ]);
});

test("a file listed only in a coupling row has partners and no hotspot; an unknown file has only its folder", () => {
  const coupled = lookup(risk, "docs/b.md");
  expect(coupled).toMatchObject({ kind: "file", hotspot: null, partners: [{ path: "docs/a.md", chance: 0.5 }], folder: { folder: "" } });
  expect(lookup(risk, "src/main.rs")).toMatchObject({ kind: "file", hotspot: null, partners: [], folder: { folder: "src/" } });
  expect(lookup(risk, "")).toBeNull();
});

test("suggestions list folders before files, the shortest first", () => {
  expect(suggest(risk, "parser")).toEqual(["src/parser/", "src/parser/lex.rs", "src/parser/mod.rs"]);
  expect(suggest(risk, "DOCS", 1)).toEqual(["docs/a.md"]);
  expect(suggest(risk, "")).toEqual([]);
});
