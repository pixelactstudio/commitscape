import { describe, expect, test } from "vite-plus/test";
import { fakeGitHub, testDb } from "#/test/deps";
import { searchGitHub } from "./search";

const searching = async (fetcher: typeof fetch) => ({
  db: await testDb(),
  github: { api: "http://github.test", fetcher },
});

describe("searchGitHub", () => {
  test("finds people and repositories by name", async () => {
    const { fetcher } = fakeGitHub({
      "/search/users": {
        items: [
          { login: "gaearon", avatar_url: "https://a/1", type: "User" },
          { login: "facebook", avatar_url: "https://a/2", type: "Organization" },
        ],
      },
      "/search/repositories": {
        items: [
          {
            full_name: "gaearon/overreacted.io",
            description: "A blog",
            stargazers_count: 7000,
            language: "JavaScript",
          },
        ],
      },
    });
    const found = await searchGitHub(await searching(fetcher), "gaear");
    expect(found.people).toEqual([
      { login: "gaearon", avatar: "https://a/1", organization: false },
      { login: "facebook", avatar: "https://a/2", organization: true },
    ]);
    expect(found.repositories).toEqual([
      {
        owner: "gaearon",
        name: "overreacted.io",
        description: "A blog",
        stars: 7000,
        language: "JavaScript",
      },
    ]);
  });

  test("asks only for repositories once an owner is typed", async () => {
    const { asked, fetcher } = fakeGitHub({ "/search/repositories": { items: [] } });
    await searchGitHub(await searching(fetcher), "vercel/ne");
    expect(asked).toEqual(["/search/repositories"]);
  });

  test("asks nothing for a single letter", async () => {
    const { asked, fetcher } = fakeGitHub({});
    expect(await searchGitHub(await searching(fetcher), "a")).toEqual({
      people: [],
      repositories: [],
    });
    expect(asked).toEqual([]);
  });

  test("answers nothing when GitHub refuses", async () => {
    const { fetcher } = fakeGitHub({});
    expect(await searchGitHub(await searching(fetcher), "nobody-here")).toEqual({
      people: [],
      repositories: [],
    });
  });

  test("a signed-in person's search goes on their own token, and what it found is kept for them alone", async () => {
    const tokens: (string | null)[] = [];
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      tokens.push(new Headers(init?.headers).get("authorization"));
      const url = new URL(String(input));
      return Response.json(
        url.pathname === "/search/repositories"
          ? {
              items: [
                {
                  full_name: "acme/secret-plan",
                  description: null,
                  stargazers_count: 0,
                  language: null,
                },
              ],
            }
          : { items: [] },
      );
    }) as typeof fetch;
    const deps = {
      db: await testDb(),
      github: { api: "http://github.test", token: "site", fetcher },
    };
    const mine = await searchGitHub(deps, "secret-pl", { token: "ghu_alice", scope: "user:u1" });
    expect(mine.repositories.map((r) => r.name)).toEqual(["secret-plan"]);
    expect(tokens).toEqual(["Bearer ghu_alice", "Bearer ghu_alice"]);
    await searchGitHub(deps, "secret-pl", { token: "ghu_bob", scope: "user:u2" });
    expect(tokens.slice(2)).toEqual(["Bearer ghu_bob", "Bearer ghu_bob"]);
  });
});
