import { describe, expect, test } from "vite-plus/test";
import { pagesOf, PRS_READ, searchPrs } from "./pull-search";

const DAY = 86_400_000;

type Given = { number: number; createdAt: string; private: boolean };

function github(all: Given[], silent: (from: string, to: string) => boolean = () => false) {
  const pages: string[] = [];
  let counts = 0;
  const inside = (q: string) => {
    const [, from = "", to = ""] = /created:(\S+)\.\.(\S+)/.exec(q) ?? [];
    const held = all
      .filter((p) => p.createdAt.slice(0, 10) >= from && p.createdAt.slice(0, 10) <= to)
      .filter((p) => !p.private || !q.includes("is:public"))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { from, to, held };
  };
  const fetcher = (async (_url: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body)) as {
      query: string;
      variables: Record<string, string>;
    };
    if (query.includes("c0: search(")) {
      counts++;
      return Response.json({
        data: Object.fromEntries(
          Object.entries(variables).map(([k, q]) => [
            `c${k.slice(1)}`,
            { issueCount: inside(q).held.length },
          ]),
        ),
      });
    }
    const { from, to, held } = inside(variables.q ?? "");
    pages.push(`${from}..${to}`);
    if (silent(from, to)) return new Response("", { status: 502 });
    const first = Number(/first: (\d+)/.exec(query)?.[1]);
    const at = Number(variables.after ?? 0);
    return Response.json({
      data: {
        search: {
          issueCount: held.length,
          pageInfo: {
            hasNextPage: at + first < Math.min(1000, held.length),
            endCursor: `${at + first}`,
          },
          nodes: held.slice(at, at + first).map(({ private: isPrivate, ...p }) => ({
            ...p,
            repository: { nameWithOwner: "a/b", isPrivate },
          })),
        },
      },
    });
  }) as unknown as typeof fetch;
  return {
    pages,
    counts: () => counts,
    gh: { api: "http://github.test", token: "t", fetcher },
  };
}

function random(seed: number) {
  let state = seed;
  return (most: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state % most;
  };
}

const numbers = (list: { number: number }[]) => list.map((p) => p.number).sort((a, b) => a - b);

describe("a person's pull requests by date", () => {
  test("are the ones a plain look through all of them finds, however they lie", async () => {
    for (let seed = 1; seed <= 25; seed++) {
      const next = random(seed);
      const years = [2020, 2021, 2023, 2024, 2025, 2026].filter(() => next(5) > 0);
      const bursts = Array.from({ length: 1 + next(6) }, () => ({
        day: Date.UTC(2020, 0, 1) + next(2500) * DAY,
        n: next(260),
        over: 1 + next(120),
      }));
      const all = bursts
        .flatMap((b) => Array.from({ length: b.n }, () => b.day + next(b.over) * DAY + next(DAY)))
        .map((at, number) => ({
          number,
          createdAt: new Date(at).toISOString(),
          private: next(4) === 0,
        }));
      const since = next(2) === 0 ? undefined : (Date.UTC(2023, 4, 1) + next(400) * DAY) / 1000;
      const open = next(2) === 0;
      const plain = all.filter(
        (p) =>
          years.includes(Number(p.createdAt.slice(0, 4))) &&
          (!open || !p.private) &&
          Date.parse(p.createdAt) >= (since ?? 0) * 1000,
      );
      const { gh, pages } = github(all);
      const found = await searchPrs(gh, "ada", years, since, open);
      expect(numbers(found), `seed ${seed}`).toEqual(numbers(plain));
      expect(pages.length).toBeLessThanOrEqual(3 + Math.ceil(plain.length / 40));
    }
  });

  test("come as one page and nothing else when one holds them all", async () => {
    const all = Array.from({ length: 90 }, (_, number) => ({
      number,
      createdAt: new Date(Date.UTC(2022, 0, 1) + number * 15 * DAY).toISOString(),
      private: false,
    }));
    const { gh, pages, counts } = github(all);
    const years = [2022, 2023, 2024, 2025];
    expect(await searchPrs(gh, "ada", years, undefined, true, 90)).toHaveLength(90);
    expect([pages, counts()]).toEqual([["2022-01-01..2025-12-31"], 0]);
  });

  test("are the newest when there are more than are read, and each page but the last is nearly full", async () => {
    const all = Array.from({ length: PRS_READ + 900 }, (_, number) => ({
      number,
      createdAt: new Date(Date.UTC(2020, 0, 1) + number * 0.5 * DAY).toISOString(),
      private: false,
    }));
    const { gh, pages } = github(all);
    const years = [2020, 2021, 2022, 2023, 2024, 2025, 2026];
    const found = numbers(await searchPrs(gh, "ada", years, undefined, true, all.length));
    expect(found.length).toBeGreaterThanOrEqual(PRS_READ);
    expect(found).toEqual(numbers(all).slice(-found.length));
    expect(pages.length).toBeLessThan(50);
  });

  test("a range GitHub does not answer for is halved, and what fits is still found", async () => {
    const all = Array.from({ length: 60 }, (_, number) => ({
      number,
      createdAt: new Date(Date.UTC(2025, 0, 1) + number * 5 * DAY).toISOString(),
      private: false,
    }));
    const long = (from: string, to: string) => Date.parse(to) - Date.parse(from) > 200 * DAY;
    const { gh } = github(all, long);
    expect(numbers(await searchPrs(gh, "ada", [2025], undefined, true, 60))).toEqual(numbers(all));
  }, 15_000);

  test("spans are put together only when nothing between them is left out", () => {
    const spans = [
      { from: 300, to: 399, count: 40 },
      { from: 200, to: 299, count: 0 },
      { from: 100, to: 199, count: 60 },
      { from: 0, to: 50, count: 10 },
    ];
    expect(pagesOf(spans, 1000)).toEqual([
      { from: 100, to: 399, count: 100 },
      { from: 0, to: 50, count: 10 },
    ]);
    expect(pagesOf(spans, 90)).toEqual([{ from: 100, to: 399, count: 100 }]);
    expect(pagesOf([{ from: 0, to: 9, count: null }], 10)).toHaveLength(1);
    expect(pagesOf([], 10)).toEqual([]);
  });
});
