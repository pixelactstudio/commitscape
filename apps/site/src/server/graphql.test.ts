import { beforeAll, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { forgetGitHubLimits, now, schema, type Db } from "@commitscape/server";
import { testDb } from "#/test/deps";
import { graphql, unanswered, type GraphQL } from "./graphql";
import { SiteError } from "./http";

type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };

function github(replies: Reply[]) {
  const sent: { token: string | null; variables: Record<string, unknown> }[] = [];
  let at = 0;
  const fetcher = (async (_url: string, init: RequestInit) => {
    sent.push({
      token: new Headers(init.headers).get("authorization"),
      variables: (JSON.parse(String(init.body)) as { variables: Record<string, unknown> })
        .variables,
    });
    const reply = replies[Math.min(at++, replies.length - 1)] ?? {};
    return new Response(JSON.stringify(reply.body ?? { data: {} }), {
      status: reply.status ?? 200,
      headers: reply.headers,
    });
  }) as unknown as typeof fetch;
  return { sent, fetcher };
}

const QUERY = "query($login: String!) { user(login: $login) { login } }";
let db: Db;

beforeAll(async () => {
  db = await testDb();
});

beforeEach(async () => {
  forgetGitHubLimits();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await db.delete(schema.githubCache);
});

const client = (fetcher: typeof fetch, over: Partial<GraphQL> = {}): GraphQL => ({
  api: "http://github.test",
  token: "site",
  fetcher,
  count: { requests: 0 },
  cache: { db, scope: "public" },
  ...over,
});

describe("graphql", () => {
  test("a public answer under the Site's token is asked once and then served from Postgres, and only requests that reach GitHub are counted", async () => {
    const gh = github([{ body: { data: { user: { login: "alice" } } } }]);
    const c = client(gh.fetcher);
    expect(await graphql(c, QUERY, { login: "alice" })).toEqual({ user: { login: "alice" } });
    expect(await graphql(c, QUERY, { login: "alice" })).toEqual({ user: { login: "alice" } });
    expect(gh.sent).toHaveLength(1);
    expect(c.count?.requests).toBe(1);
    await graphql(c, QUERY, { login: "bob" });
    expect(c.count?.requests).toBe(2);
  });

  test("a visitor's own token is never cached or served from the shared cache", async () => {
    const gh = github([{ body: { data: { user: { login: "private-view" } } } }]);
    const own = client(gh.fetcher, { token: "ghu_alice", cache: undefined });
    await graphql(own, QUERY, { login: "alice" });
    await graphql(own, QUERY, { login: "alice" });
    expect(gh.sent).toHaveLength(2);
    expect(await db.select().from(schema.githubCache)).toEqual([]);
  });

  test("a query asked with a time to live of zero is never kept", async () => {
    const gh = github([{ body: { data: { viewer: { login: "site-owner" } } } }]);
    const c = client(gh.fetcher);
    await graphql(c, "query { viewer { login } }", {}, 0);
    await graphql(c, "query { viewer { login } }", {}, 0);
    expect(gh.sent).toHaveLength(2);
    expect(await db.select().from(schema.githubCache)).toEqual([]);
  });

  test("identical requests made together are one request", async () => {
    const gh = github([{ body: { data: { user: { login: "alice" } } } }]);
    const c = client(gh.fetcher);
    await Promise.all([1, 2, 3].map(() => graphql(c, QUERY, { login: "alice" })));
    expect(gh.sent).toHaveLength(1);
  });

  test("when GitHub's limit is reached the stale answer is served, and with none a SiteError says so", async () => {
    const gh = github([
      { body: { data: { user: { login: "alice" } } } },
      { status: 403, body: { message: "rate limited" } },
      { body: { errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] } },
    ]);
    const c = client(gh.fetcher);
    await graphql(c, QUERY, { login: "alice" });
    await db.update(schema.githubCache).set({ until: now() - 1 });
    expect(await graphql(c, QUERY, { login: "alice" })).toEqual({ user: { login: "alice" } });
    await expect(graphql(c, QUERY, { login: "bob" })).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining("rate limit"),
    });
    await expect(
      graphql(client(gh.fetcher, { token: "other" }), QUERY, { login: "carol" }),
    ).rejects.toThrow(SiteError);
  });

  test("a token that is out of points is not spent: nothing is sent until its window resets", async () => {
    const reset = String(now() + 1800);
    const gh = github([
      {
        body: { data: { user: { login: "alice" } } },
        headers: {
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": reset,
          "x-ratelimit-resource": "graphql",
        },
      },
    ]);
    const c = client(gh.fetcher);
    await graphql(c, QUERY, { login: "alice" });
    await expect(graphql(c, QUERY, { login: "bob" })).rejects.toMatchObject({ status: 503 });
    expect(gh.sent).toHaveLength(1);
  });

  test("a 502 is asked once more, and an answer after it stands", async () => {
    const gh = github([{ status: 502 }, { body: { data: { user: { login: "alice" } } } }]);
    expect(await graphql(client(gh.fetcher, { cache: undefined }), QUERY)).toEqual({
      user: { login: "alice" },
    });
    expect(gh.sent).toHaveLength(2);
    const down = github([{ status: 502 }]);
    const error = await graphql(client(down.fetcher, { cache: undefined }), QUERY).catch(
      (e: unknown) => e,
    );
    expect(unanswered(error)).toBe(true);
    expect(down.sent).toHaveLength(2);
    const said = github([{ body: { errors: [{ message: "Field 'x' does not exist" }] } }]);
    const refused = await graphql(client(said.fetcher, { cache: undefined }), QUERY).catch(
      (e: unknown) => e,
    );
    expect(unanswered(refused)).toBe(false);
    expect(said.sent).toHaveLength(1);
  });

  test("GitHub's rate limit is named only when no points are left", async () => {
    const refused = (remaining: string) =>
      graphql(
        client(
          github([
            {
              status: 403,
              headers: {
                "x-ratelimit-limit": "5000",
                "x-ratelimit-remaining": remaining,
                "x-ratelimit-reset": String(now() + 1800),
                "x-ratelimit-resource": "graphql",
              },
            },
          ]).fetcher,
          { cache: undefined, token: `left-${remaining}` },
        ),
        QUERY,
      );
    await expect(refused("4998")).rejects.toThrow("slow down");
    await expect(refused("0")).rejects.toThrow("rate limit");
  });

  test("asked to slow down, a question for later waits a minute and goes on, and any other is refused at once", async () => {
    vi.useFakeTimers();
    try {
      const slow = {
        status: 403,
        headers: {
          "x-ratelimit-limit": "5000",
          "x-ratelimit-remaining": "4000",
          "x-ratelimit-reset": String(now() + 1800),
          "x-ratelimit-resource": "graphql",
        },
      };
      const gh = github([slow, { body: { data: { user: { login: "alice" } } } }]);
      const c = client(gh.fetcher, { cache: undefined, token: "slowed", later: true });
      const waiting = graphql(c, QUERY, { login: "alice" });
      await vi.advanceTimersByTimeAsync(59_000);
      expect(gh.sent).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await waiting).toEqual({ user: { login: "alice" } });
      expect(gh.sent).toHaveLength(2);
      const at = github([slow]);
      await expect(
        graphql(client(at.fetcher, { cache: undefined, token: "slowed too" }), QUERY),
      ).rejects.toThrow("slow down");
      expect(at.sent).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  test("a token asks at most sixteen questions at once, those for later behind the others", async () => {
    let running = 0;
    let most = 0;
    const order: string[] = [];
    const fetcher = (async (_url: string, init: RequestInit) => {
      const { variables } = JSON.parse(String(init.body)) as { variables: { login: string } };
      order.push(variables.login);
      most = Math.max(most, ++running);
      await new Promise((go) => setTimeout(go, 5));
      running--;
      return Response.json({ data: {} });
    }) as unknown as typeof fetch;
    const c = client(fetcher, { cache: undefined });
    await Promise.all(
      Array.from({ length: 60 }, (_, i) =>
        graphql({ ...c, later: i < 30 }, QUERY, { login: `${i < 30 ? "later" : "now"}-${i}` }),
      ),
    );
    expect(most).toBe(16);
    expect(order.slice(16, 46).every((login) => login.startsWith("now"))).toBe(true);
  });

  test("a missing token, an unaccepted one and a failure are SiteErrors", async () => {
    await expect(
      graphql(client(github([{}]).fetcher, { token: null }), QUERY),
    ).rejects.toMatchObject({ status: 503 });
    await expect(
      graphql(client(github([{ status: 401 }]).fetcher, { cache: undefined }), QUERY),
    ).rejects.toMatchObject({ status: 401, detail: { reason: "token_lost" } });
    await expect(
      graphql(client(github([{ status: 500 }]).fetcher, { cache: undefined }), QUERY),
    ).rejects.toMatchObject({ status: 502 });
    const stalled = (async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }) as unknown as typeof fetch;
    await expect(graphql(client(stalled, { cache: undefined }), QUERY)).rejects.toMatchObject({
      status: 504,
    });
    await expect(
      graphql(
        client(github([{ body: { errors: [{ message: "Something broke" }] } }]).fetcher, {
          cache: undefined,
        }),
        QUERY,
      ),
    ).rejects.toMatchObject({ status: 502, message: "Something broke" });
  });
});
