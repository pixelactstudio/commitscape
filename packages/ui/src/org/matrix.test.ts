import { describe, expect, test } from "vite-plus/test";
import type { Org, OrgRow, PersonCommits } from "@commitscape/data";
import fixture from "./fixtures/org.json";
import { whoWorksWhere } from "./matrix";

const org = fixture.org as Org;

const person = (
  id: number,
  name: string,
  login: string | null,
  commits: number,
): PersonCommits => ({ person: { id, name, colour: null, login }, commits });

const row = (name: string, people: PersonCommits[], maintainers: PersonCommits[] = []): OrgRow => ({
  name,
  remote: `acme/${name}`,
  private: false,
  archived: false,
  pushed_at: null,
  built: true,
  vitals:
    maintainers.length > 0
      ? { ...(org.rows[0]?.vitals as NonNullable<OrgRow["vitals"]>), maintainers }
      : null,
  people,
});

const grid = (m: ReturnType<typeof whoWorksWhere>) =>
  Object.fromEntries(
    m.people.map((p, i) => [
      p.login ?? p.name,
      Object.fromEntries(m.repos.map((r, j) => [r.name, m.counts[i]?.[j]])),
    ]),
  );

describe("who works where", () => {
  test("is the same person across repositories by login, whatever name each repository knows them by", () => {
    const m = whoWorksWhere([
      row("a", [person(1, "Alice Example", "alice", 5)]),
      row("b", [person(9, "A. Example", "Alice", 3)]),
    ]);
    expect(m.people).toEqual([
      { key: "@alice", login: "alice", name: "Alice Example", total: 8, repos: 2 },
    ]);
    expect(grid(m)).toEqual({ alice: { a: 5, b: 3 } });
  });

  test("joins a name without a login to the one login that name goes with, and keeps a name with no login on its own", () => {
    const m = whoWorksWhere([
      row("a", [person(1, "Alice", "alice", 5), person(2, "Carol", null, 2)]),
      row("b", [
        person(3, "alice ", null, 4),
        person(4, "Carol", null, 1),
        person(5, "Dan", null, 1),
      ]),
    ]);
    expect(m.people.map((p) => [p.key, p.login, p.total])).toEqual([
      ["@alice", "alice", 9],
      ["~carol", null, 3],
      ["~dan", null, 1],
    ]);
    expect(grid(m)).toEqual({ alice: { a: 5, b: 4 }, Carol: { a: 2, b: 1 }, Dan: { a: 0, b: 1 } });
  });

  test("leaves a name shared by two logins unjoined", () => {
    const m = whoWorksWhere([
      row("a", [person(1, "Sam", "sam1", 2), person(2, "Sam", "sam2", 3)]),
      row("b", [person(3, "Sam", null, 4)]),
    ]);
    expect(m.people.map((p) => p.key)).toEqual(["~sam", "@sam2", "@sam1"]);
  });

  test("counts a Maintainer the people list left out, without counting anyone twice", () => {
    const m = whoWorksWhere([
      row(
        "a",
        [person(1, "Alice", "alice", 9)],
        [person(1, "Alice", "alice", 9), person(2, "Bob", "bob", 4)],
      ),
    ]);
    expect(grid(m)).toEqual({ alice: { a: 9 }, bob: { a: 4 } });
  });

  test("keeps the busiest people and repositories and says how many it left out", () => {
    const rows = ["a", "b", "c"].map((name, i) =>
      row(name, [
        person(1, "Alice", "alice", i + 1),
        person(2, "Bob", "bob", 10 * (i + 1)),
        person(3, "Carol", "carol", 1),
      ]),
    );
    const m = whoWorksWhere([...rows, row("quiet", [])], { people: 2, repos: 2 });
    expect(m.people.map((p) => p.login)).toEqual(["bob", "alice"]);
    expect(m.repos.map((r) => r.name)).toEqual(["c", "b"]);
    expect([m.morePeople, m.moreRepos]).toEqual([1, 1]);
    expect(m.counts).toEqual([
      [30, 20],
      [3, 2],
    ]);
  });

  test("reads a Shared org bundle's rows", () => {
    const m = whoWorksWhere(org.rows);
    expect(m.people.map((p) => [p.login ?? p.name, p.total])).toEqual([
      ["alice", 15],
      ["bob", 8],
      ["Carol Example", 2],
      ["Dan Example", 1],
    ]);
    expect(m.repos.map((r) => r.name)).toEqual(["rockets", "boosters"]);
  });
});
