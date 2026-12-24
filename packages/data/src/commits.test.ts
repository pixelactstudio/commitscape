import { expect, test } from "vite-plus/test";
import {
  cursorOf,
  listPager,
  pageLimit,
  prepare,
  releasePage,
  search,
  seqOf,
  UNKNOWN_PERSON,
} from "./commits";
import type { Params } from "./source";
import type { CommitList, ReleaseCommits } from "./types";

const person = (id: number, name: string, login: string | null, emails: string[]) => ({
  person: { id, name, colour: null, login },
  emails,
});

const list = {
  people: [
    person(0, "Alice Example", "alice", ["alice@example.com"]),
    person(1, "Bob Builder", null, []),
  ],
  person: [0, 1, 0, 1],
  subjects: ["Fix the Walk", "feat: search commits", "docs: README", "fix: walk twice"],
  times: [400, 300, 200, 100],
  offsets: [0, 0, 0, 60],
  merge: [false, true, false, false],
  kind: [10, 0, 2, 1],
  ids: ["a".repeat(40), "abc1234".padEnd(40, "0"), "b".repeat(40), "abc1299".padEnd(40, "0")],
};
const rows = (q: Parameters<typeof search>[1]) => [...search(prepare(list), q)];

test("every word must match the subject or the person, in any case and order", () => {
  expect(rows({ text: "" })).toEqual([0, 1, 2, 3]);
  expect(rows({ text: "WALK fix" })).toEqual([0, 3]);
  expect(rows({ text: "sear" })).toEqual([1]);
  expect(rows({ text: "bob" })).toEqual([1, 3]);
  expect(rows({ text: "alice@example walk" })).toEqual([0]);
  expect(rows({ text: "nothing like it" })).toEqual([]);
});

test("a word of seven hex characters or more also finds the commit its hash starts with", () => {
  expect(rows({ text: "ABC1234" })).toEqual([1]);
  expect(rows({ text: "abc12" })).toEqual([]);
  expect(rows({ text: "abc12 bob" })).toEqual([]);
  expect(rows({ text: "abc1299 bob" })).toEqual([3]);
});

test("filters narrow by person, time and kind", () => {
  expect(rows({ text: "", person: 1 })).toEqual([1, 3]);
  expect(rows({ text: "", from: 200, to: 300 })).toEqual([1, 2]);
  expect(rows({ text: "fix", kind: 1 })).toEqual([3]);
});

test("a chart's click narrows by merges, the day a commit landed, and the author's weekday and hour", () => {
  expect(rows({ text: "", merges: 0 })).toEqual([0, 2, 3]);
  expect(rows({ text: "", hour: 1 })).toEqual([3]);
  expect(rows({ text: "", weekday: 3 })).toEqual([0, 1, 2, 3]);
  expect(rows({ text: "", weekday: 0 })).toEqual([]);
  expect(rows({ text: "", since: 0, until: 0 })).toEqual([0, 1, 2, 3]);
  expect(rows({ text: "", since: 1 })).toEqual([]);
});

test("a cursor is opaque and only ever a position", () => {
  expect(seqOf(cursorOf(1234))).toBe(1234);
  expect(seqOf("")).toBeNull();
  expect(seqOf("not-a-cursor")).toBeNull();
  expect(pageLimit(undefined)).toBe(50);
  expect(pageLimit(5000)).toBe(200);
  expect(pageLimit(0)).toBe(1);
});

const full: CommitList = {
  link: "https://github.com/acme/rocket/commit/",
  lines: true,
  kinds: ["features", "fixes", "docs"],
  people: [
    person(7, "Alice Example", "alice", []),
    {
      person: { id: UNKNOWN_PERSON, name: "someone unknown", colour: null, login: null },
      emails: [],
    },
  ],
  ids: ["a1", "b2", "c3", "d4", "e5"],
  times: [500, 400, 300, 200, 100],
  landed: [500, 450, 300, 200, 100],
  offsets: [60, 0, 0, 0, -120],
  person: [0, 1, 0, 0, 1],
  subjects: ["feat: one", "fix: two", "docs: three", "feat: four", "fix: five"],
  kind: [0, 1, 2, 0, 1],
  scopes: ["parser", "ui"],
  scope: [0, null, 1, null, 0],
  merge: [false, true, false, false, false],
  mainline: [true, true, false, true, true],
  files: [1, 2, 3, 4, 5],
  added: [1, null, 3, 4, 5],
  removed: [0, null, 1, 2, 3],
};

test("a list in memory is paged newest first, a cursor after the last row shown", async () => {
  const page = listPager(full);
  const first = await page({ limit: 2 });
  expect(first.rows.map((r) => r.sha)).toEqual(["a1", "b2"]);
  expect(first).toMatchObject({ all: 5, total: 5, link: full.link, lines: true });
  expect(Object.keys(first.people).sort()).toEqual(["4294967295", "7"]);
  expect(first.rows[1]).toEqual({
    sha: "b2",
    at: 400,
    landed: 450,
    offset: 0,
    personId: UNKNOWN_PERSON,
    subject: "fix: two",
    kind: 1,
    merge: true,
    mainline: true,
    files: 2,
    added: null,
    removed: null,
    scope: null,
  });
  const second = await page({ limit: 2 }, first.next ?? undefined);
  expect(second.rows.map((r) => r.sha)).toEqual(["c3", "d4"]);
  const third = await page({ limit: 2 }, second.next ?? undefined);
  expect(third.rows.map((r) => r.sha)).toEqual(["e5"]);
  expect(third.next).toBeNull();
});

test("days are those the commits landed on, on the Report clock", async () => {
  const day = 86_400;
  const late = { ...full, landed: [day + 60, day - 60, 300, 200, 100] };
  const shas = async (clock: number, day: number) =>
    (await listPager(late, undefined, clock)({ since: day, until: day })).rows.map((r) => r.sha);
  expect(await shas(0, 1)).toEqual(["a1"]);
  expect(await shas(60, 1)).toEqual(["a1", "b2"]);
  expect(await shas(-60, 1)).toEqual([]);
});

test("a list in memory is searched as the Site searches its rows", async () => {
  const page = listPager(full);
  expect((await page({ q: "FEAT" })).rows.map((r) => r.sha)).toEqual(["a1", "d4"]);
  expect((await page({ q: "alice fix" })).rows).toEqual([]);
  expect((await page({ person: UNKNOWN_PERSON })).rows.map((r) => r.sha)).toEqual(["b2", "e5"]);
  expect((await page({ person: 99 })).total).toBe(0);
  expect((await page({ kind: 2 })).rows.map((r) => r.sha)).toEqual(["c3"]);
  expect((await page({ scope: "Parser" })).rows.map((r) => r.sha)).toEqual(["a1", "e5"]);
  expect((await page({ scope: "parser", kind: 1 })).rows.map((r) => r.sha)).toEqual(["e5"]);
  expect((await page({ scope: "nowhere" })).total).toBe(0);
  expect((await page({ from: 200, to: 400 })).total).toBe(3);
  expect((await page({ mainline: 1 })).rows.map((r) => r.sha)).toEqual(["a1", "b2", "d4", "e5"]);
  expect((await page({ mainline: 0 })).rows.map((r) => [r.sha, r.mainline])).toEqual([
    ["c3", false],
  ]);
});

test("a release's commits are read a page at a time from its answer and shaped as the Commit List's rows", async () => {
  const asked: Params[] = [];
  const commit = (n: number) => ({
    sha: `${n}`.padStart(40, "a"),
    at: 100 - n,
    landed: 100 - n,
    offset: 0,
    person: n % 2,
    subject: `feat: ${n}`,
    kind: 0,
    scope: null,
    mainline: true,
    files: 1,
    added: null,
    removed: null,
  });
  const source = {
    get: async <T>(_path: string, params: Params = {}): Promise<T> => {
      asked.push(params);
      const offset = Number(params.offset);
      const all = [0, 1, 2].map(commit);
      return {
        tag: "v1.1.0",
        base: "v1.0.0",
        range: "mainline",
        merges: 1,
        link: null,
        lines: false,
        kinds: ["features"],
        people: [
          { id: 0, name: "Ann", colour: null, login: null },
          { id: 1, name: "Bob", colour: null, login: null },
        ],
        commits: all.slice(offset, offset + Number(params.top)),
        lists: { commits: { total: 3, offset, shown: 2, complete: true } },
      } as unknown as ReleaseCommits as T;
    },
  };
  const first = await releasePage(source, { tag: "v1.1.0", base: "v1.0.0" }, undefined, 2);
  expect(first.rows.map((r) => [r.subject, r.personId, r.merge])).toEqual([
    ["feat: 0", 0, false],
    ["feat: 1", 1, false],
  ]);
  expect([first.total, first.next, first.people["1"]?.name]).toEqual([3, "2", "Bob"]);
  const last = await releasePage(source, { tag: "v1.1.0", base: "v1.0.0" }, first.next ?? "", 2);
  expect([last.rows.length, last.next]).toEqual([1, null]);
  expect(asked[1]).toMatchObject({ tag: "v1.1.0", base: "v1.0.0", list: "commits", offset: 2 });
});
