import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vite-plus/test";
import {
  aside,
  eachTime,
  hearing,
  holdsUntil,
  Ledger,
  notAgain,
  noteSeenClosed,
  now,
  schema,
  sha256,
  within,
  type Db,
} from "@commitscape/server";
import { heard, heardDb, repoFacts, testDeps } from "#/test/deps";
import { apiViewer, makeToken, revokeToken } from "./api-tokens";
import { digestOf } from "./digest";
import { answer, json, Refused, SiteError } from "./http";
import { isCall, keeping, keptCall, keptResponse, keptResult, keyOfRequest, PAGE_MS } from "./kept";
import { pullLabels } from "./pulls";
import { readable, type Deps, type Viewer } from "./repos";
import { kept, KEPT_MS, keptOf, Shelf, weigh } from "./shelf";

vi.mock("./env", () => ({
  env: { BETTER_AUTH_URL: "http://site.test", COUNTRY_HEADER: "cf-ipcountry" },
}));

const { access, account, repositories, session, user } = schema;
const SITE = "http://site.test";
const FN = "/_serverFn/";

const sees = new Map<string, Set<string>>();
const asked: string[] = [];
let db: Db;
let deps: Deps;
let made = 0;

const github = (async (input: string | URL | Request, init?: RequestInit) => {
  const { pathname } = new URL(String(input instanceof Request ? input.url : input));
  const token = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
  asked.push(`${token} ${pathname}`);
  const [, , owner = "", name = ""] = pathname.split("/");
  return sees.get(token)?.has(`${owner}/${name}`)
    ? Response.json(repoFacts(7, { full_name: `${owner}/${name}`, private: true }))
    : new Response("{}", { status: 404 });
}) as typeof fetch;

const cookieOf = (request: Request) =>
  /(?:^|; )who=([^;]*)/.exec(request.headers.get("cookie") ?? "")?.[1] ?? null;

function browser(request: Request): Viewer {
  const id = cookieOf(request);
  const who = async () => {
    if (!id) return null;
    const [s] = await db.select().from(session).where(eq(session.id, id));
    return s ? { id: s.id, userId: s.userId } : null;
  };
  return {
    address: "203.0.113.9",
    sameOrigin: true,
    session: who,
    token: async () => (await who().then((s) => s && `ghu_${s.userId}`)) ?? null,
  };
}

const secret = (request: Request) =>
  answer(async () => {
    made += 1;
    const viewer = await apiViewer(
      db,
      request,
      () => browser(request),
      "203.0.113.9",
      async (userId) => `ghu_${userId}`,
    );
    const row = await readable(deps, viewer, "acme", "secret");
    const s = await viewer.session();
    return json({ report: row.reportKey, for: s?.userId ?? null, private: row.isPrivate });
  });

async function send(
  path: string,
  headers: Record<string, string> = {},
  how: (request: Request) => Promise<Response> = secret,
  method = "GET",
) {
  const request = new Request(`${SITE}${path}`, { method, headers });
  const response =
    (await keptResponse(request, FN)) ?? (await keeping(request, FN, () => how(request)));
  return { status: response.status, text: await response.text(), headers: response.headers };
}

const SECRET = "/api/reports/acme/secret/answer?key=/api/overview";
const as = (who: string) => ({ cookie: `who=${who}` });

beforeAll(async () => {
  db = await heardDb();
  deps = { ...(await testDeps({ db })), github: { api: "http://github.test", fetcher: github } };
  for (const id of ["alice", "bob"]) {
    await db.insert(user).values({ id, name: id, email: `${id}@example.com` });
    await db.insert(account).values({
      id: `a-${id}`,
      accountId: id,
      providerId: "github",
      userId: id,
    });
  }
  await db.insert(repositories).values({
    id: "acme/secret",
    owner: "acme",
    name: "secret",
    isPrivate: true,
    status: "private",
    githubId: 7,
    installationId: 1,
    factsAt: now(),
    reportKey: "reports/secret/1",
    reportAt: 1,
  });
  sees.set("ghu_alice", new Set(["acme/secret"]));
  sees.set("ghu_bob", new Set());
});

afterAll(() => hearing(false));

afterEach(async () => {
  vi.useRealTimers();
  await heard();
  hearing(false);
  hearing(true);
  made = 0;
});

let signedIn = 0;
async function signIn(userId: string): Promise<string> {
  const id = `${userId}-${(signedIn += 1)}`;
  await db.insert(session).values({
    id,
    token: id,
    userId,
    expiresAt: new Date(Date.now() + 86_400_000),
    updatedAt: new Date(),
  });
  await heard();
  return id;
}

async function ready(who: string) {
  await send(SECRET, as(who));
  await heard();
  made = 0;
}

describe("an answer about a private repository", () => {
  test("is given again to the one it was made for, and to nobody else before or after it", async () => {
    const [alice, bob] = [await signIn("alice"), await signIn("bob")];
    expect((await send(SECRET, as(bob))).status).toBe(404);
    expect((await send(SECRET)).status).toBe(404);
    await ready(alice);
    const first = await send(SECRET, as(alice));
    const again = await send(SECRET, as(alice));
    expect(made).toBeLessThanOrEqual(1);
    expect(JSON.parse(first.text)).toEqual({
      report: "reports/secret/1",
      for: "alice",
      private: true,
    });
    expect(again.text).toBe(first.text);
    for (const headers of [
      as(bob),
      {},
      { cookie: "who=" },
      { cookie: `who=${alice}x` },
      { cookie: `other=${alice}` },
    ]) {
      const refused = await send(SECRET, headers);
      expect([refused.status, refused.text.includes("reports/secret")]).toEqual([404, false]);
    }
    expect((await send(SECRET, as(alice))).status).toBe(200);
  });

  test("stops at once when the one it was made for signs out", async () => {
    const alice = await signIn("alice");
    await ready(alice);
    expect((await send(SECRET, as(alice))).status).toBe(200);
    expect((await send(SECRET, as(alice))).status).toBe(200);
    await db.delete(session).where(eq(session.id, alice));
    await heard();
    expect((await send(SECRET, as(alice))).status).toBe(404);
  });

  test("lasts no longer than GitHub's word that they may see it", async () => {
    const alice = await signIn("alice");
    await db
      .insert(access)
      .values({ sessionId: alice, repoId: "acme/secret", allowed: true, until: now() + 20 });
    await send(SECRET, as(alice));
    made = 0;
    expect((await send(SECRET, as(alice))).status).toBe(200);
    expect(made).toBe(0);
    sees.set("ghu_alice", new Set());
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 21_000 });
    expect(21_000).toBeLessThan(KEPT_MS);
    await db.delete(schema.githubCache);
    expect((await send(SECRET, as(alice))).status).toBe(404);
    sees.set("ghu_alice", new Set(["acme/secret"]));
  });

  test("is given to a token's own requests alone, until the token is revoked", async () => {
    const alice = await signIn("alice");
    await ready(alice);
    const mine = await makeToken(db, "alice", "script");
    const theirs = await makeToken(db, "bob", "script");
    const by = (token: string) => ({ authorization: `Bearer ${token}` });
    await send(SECRET, by(mine.token));
    await heard();
    made = 0;
    expect((await send(SECRET, by(mine.token))).status).toBe(200);
    expect((await send(SECRET, by(mine.token))).status).toBe(200);
    expect(made).toBeLessThanOrEqual(1);
    expect((await send(SECRET, by(theirs.token))).status).toBe(404);
    expect((await send(SECRET, { ...by(theirs.token), ...as(alice) })).status).toBe(404);
    await revokeToken(db, "alice", mine.id);
    await heard();
    expect((await send(SECRET, by(mine.token))).status).toBe(401);
  });

  test("goes when the repository closes to everyone who could read it", async () => {
    const bob = await signIn("bob");
    await db
      .update(repositories)
      .set({ isPrivate: false, status: "ok", installationId: null })
      .where(eq(repositories.id, "acme/secret"));
    await heard();
    await ready(bob);
    expect((await send(SECRET, as(bob))).status).toBe(200);
    expect((await send(SECRET, as(bob))).status).toBe(200);
    expect((await send(SECRET)).status).toBe(200);
    await db
      .update(repositories)
      .set({ isPrivate: true, status: "private", installationId: 1 })
      .where(eq(repositories.id, "acme/secret"));
    await heard();
    expect((await send(SECRET, as(bob))).status).toBe(404);
    expect((await send(SECRET)).status).toBe(404);
  });

  test("is made anew each time while changes are not heard", async () => {
    const alice = await signIn("alice");
    await ready(alice);
    hearing(false);
    await send(SECRET, as(alice));
    await send(SECRET, as(alice));
    expect(made).toBe(2);
  });
});

describe("what is kept", () => {
  const page = (html: string, headers: Record<string, string> = {}, status = 200) => {
    let drawn = 0;
    return {
      drawn: () => drawn,
      draw: async () => {
        drawn += 1;
        const parts = html.match(/.{1,7}/gs) ?? [];
        const body = new ReadableStream<Uint8Array>({
          async pull(controller) {
            await Promise.resolve();
            const next = parts.shift();
            if (next === undefined) controller.close();
            else controller.enqueue(new TextEncoder().encode(next));
          },
        });
        return new Response(body, {
          status,
          headers: { "content-type": "text/html; charset=utf-8", ...headers },
        });
      },
    };
  };

  test("a page is passed on whole as it is drawn, and drawn once", async () => {
    const one = page("<html><head><title>One</title></head><body>é drawn</body></html>");
    const first = await send("/dashboard", as("x"), one.draw);
    const again = await send("/dashboard", as("x"), one.draw);
    expect(first.text).toBe("<html><head><title>One</title></head><body>é drawn</body></html>");
    expect(again.text).toBe(first.text);
    expect(again.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(one.drawn()).toBe(1);
    await send("/dashboard?w=1y", as("x"), one.draw);
    await send("/dashboard", as("y"), one.draw);
    await send("/dashboard", { ...as("x"), "cf-ipcountry": "DE" }, one.draw);
    expect(one.drawn()).toBe(4);
    await send("/dashboard", { cookie: "ph_abc=1; who=x" }, one.draw);
    expect(one.drawn()).toBe(4);
  });

  test("a page two ask for at once is drawn for one of them and given to both", async () => {
    const one = page("<html><head></head><body>both</body></html>");
    const [a, b] = await Promise.all([
      send("/privacy", {}, one.draw),
      new Promise((go) => setTimeout(go, 1)).then(() => send("/privacy", {}, one.draw)),
    ]);
    expect([a.text, b.text]).toEqual([
      "<html><head></head><body>both</body></html>",
      "<html><head></head><body>both</body></html>",
    ]);
    expect(one.drawn()).toBe(1);
  });

  test("a page that cannot be kept is still drawn one at a time, for all who asked meanwhile", async () => {
    const one = page("<head></head>late");
    let drawing = 0;
    let most = 0;
    const how = async () => {
      most = Math.max(most, (drawing += 1));
      notAgain();
      await new Promise((go) => setTimeout(go, 5));
      drawing -= 1;
      return one.draw();
    };
    const wave = () =>
      Promise.all(Array.from({ length: 21 }, () => send("/privacy?late", {}, how)));
    const sent = [...(await wave()), ...(await wave())];
    expect(new Set(sent.map((s) => s.text))).toEqual(new Set(["<head></head>late"]));
    expect([one.drawn(), most]).toEqual([4, 1]);
  });

  test("a redirect is kept though something beside it was still being read", async () => {
    let go = () => undefined as void;
    const late = new Promise<void>((done) => (go = done));
    let drawn = 0;
    const how = async (request: Request) => {
      drawn += 1;
      void keptResult(request, "beside", null, async () => {
        await late;
        return { result: 1 };
      });
      return new Response(null, { status: 307, headers: { location: "/gh/a/b?window=1y" } });
    };
    await send("/gh/a/b", as("x"), how);
    go();
    await heard();
    const again = await send("/gh/a/b", as("x"), how);
    expect([again.status, again.headers.get("location"), drawn]).toEqual([
      307,
      "/gh/a/b?window=1y",
      1,
    ]);
  });

  test("one with a cookie to set, a failure, a write and an address never kept are made each time", async () => {
    const cookie = page("a", { "set-cookie": "a=b" });
    await send("/me", {}, cookie.draw);
    await send("/me", {}, cookie.draw);
    expect(cookie.drawn()).toBe(2);
    const failed = page("a", {}, 500);
    await send("/welcome", {}, failed.draw);
    await send("/welcome", {}, failed.draw);
    expect(failed.drawn()).toBe(2);
    const get = (path: string, method = "GET") =>
      keyOfRequest(new Request(`${SITE}${path}`, { method }), FN);
    for (const path of [
      "/api/auth/get-session",
      "/api/health",
      "/api/shares/x",
      "/ingest/e",
      "/assets/a.js",
      "/mcp",
      "/nothing/of/the/site",
    ])
      expect([path, get(path)]).toEqual([path, null]);
    expect(get("/_serverFn/x", "POST")).toBeNull();
    for (const path of ["/_serverFn/x", "/gh/a/b", "/api/reports/a/b/commits"])
      expect(get(path)).not.toBeNull();
  });

  test("a Card is the same for everyone, so it is drawn once", async () => {
    const key = (headers: Record<string, string>) =>
      keyOfRequest(new Request(`${SITE}/api/cards/u/alice/year.svg`, { headers }), FN);
    expect(key(as("x"))).toBe(key(as("y")));
    expect(key({})).toBe(key(as("y")));
    const page = (headers: Record<string, string>) =>
      keyOfRequest(new Request(`${SITE}/u/alice`, { headers }), FN);
    expect(page(as("x"))).not.toBe(page(as("y")));
  });

  test("a kept Card does not say how long it took to draw", async () => {
    const card = async () =>
      new Response("<svg/>", {
        headers: { "content-type": "image/svg+xml", "x-render-ms": "199.2", etag: "one" },
      });
    const first = await send("/api/cards/u/b/year.svg", {}, card);
    const again = await send("/api/cards/u/b/year.svg", {}, card);
    expect([first.headers.get("x-render-ms"), first.headers.get("etag")]).toEqual(["199.2", "one"]);
    expect([again.headers.get("x-render-ms"), again.headers.get("etag")]).toEqual([null, "one"]);
    expect(again.text).toBe(first.text);
  });

  test("a page is drawn anew before a browser finds what it brought too old, a Card lasts its minute", async () => {
    const one = page("<head></head>aged");
    let cards = 0;
    const card = async () => {
      cards += 1;
      return new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } });
    };
    const at = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: at });
    const both = async () => {
      await send("/monday?aged", as("x"), one.draw);
      await send("/api/cards/u/c/year.svg", {}, card);
      return [one.drawn(), cards];
    };
    expect(PAGE_MS).toBeLessThan(30_000);
    expect(await both()).toEqual([1, 1]);
    vi.setSystemTime(at + PAGE_MS - 1);
    expect(await both()).toEqual([1, 1]);
    vi.setSystemTime(at + PAGE_MS + 1);
    expect(await both()).toEqual([2, 1]);
  });

  test("what a page takes along beside it does not shorten how long the page is kept", async () => {
    const one = page("<head></head>beside");
    const how = async () => {
      await aside(async () => holdsUntil(Date.now() + 1000));
      return one.draw();
    };
    const at = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: at });
    await send("/monday?beside", as("x"), how);
    vi.setSystemTime(at + 5000);
    await send("/monday?beside", as("x"), how);
    expect(one.drawn()).toBe(1);
  });

  test("what is counted each time it is given is counted for the kept one too", async () => {
    const counted: string[] = [];
    const how = async (request: Request) => {
      eachTime(request, (r) => counted.push(r.headers.get("x-visitor") ?? ""));
      return json({ ok: true });
    };
    await send("/api/cards/u/a/year.svg", { "x-visitor": "one" }, how);
    await send("/api/cards/u/a/year.svg", { "x-visitor": "two" }, how);
    expect(counted).toEqual(["one", "two"]);
  });

  test("a function's answer is read once for a person's pages, and again after they change it", async () => {
    const alice = await signIn("alice");
    let read = 0;
    const stars = (who: string, data: unknown = {}) => {
      const request = new Request(`${SITE}/gh/a/b?${read}`, { headers: as(who) });
      return keptResult(request, "stars", data, async () => {
        read += 1;
        const [row] = await db
          .select({ stars: repositories.stars })
          .from(repositories)
          .where(eq(repositories.id, "acme/secret"));
        return { result: row?.stars ?? null, context: { request } };
      });
    };
    expect(await stars(alice)).toEqual({ result: null });
    expect(await stars(alice)).toEqual({ result: null });
    expect(read).toBe(1);
    await stars(alice, { n: 1 });
    await stars("somebody");
    expect(read).toBe(3);
    await db.update(repositories).set({ stars: 5 }).where(eq(repositories.id, "acme/secret"));
    await heard();
    expect(await stars(alice)).toEqual({ result: 5 });
    const pages = page("<head></head>stars");
    await send("/repositories", as(alice), async () => {
      await stars(alice);
      return pages.draw();
    });
    await db.update(repositories).set({ stars: 6 }).where(eq(repositories.id, "acme/secret"));
    await heard();
    await send("/repositories", as(alice), async () => {
      expect(await stars(alice)).toEqual({ result: 6 });
      return pages.draw();
    });
    expect(pages.drawn()).toBe(2);
  });

  test("a page sent before all it asked for was there is not kept", async () => {
    let go = () => undefined as void;
    const late = new Promise<void>((done) => (go = done));
    const slow = page("<head></head>without");
    const how = async (request: Request) => {
      void keptResult(request, "slow", null, async () => {
        await late;
        return { result: 1 };
      });
      return slow.draw();
    };
    await send("/monday", as("x"), how);
    go();
    await heard();
    await send("/monday", as("x"), how);
    expect(slow.drawn()).toBe(2);
    await send("/monday", as("x"), how);
    expect(slow.drawn()).toBe(2);
  });
});

test("a page drawn without what GitHub refused its reader is kept, and one drawn without what failed is not", async () => {
  for (const [error, times] of [
    [new Refused("GitHub said no."), 1],
    [new SiteError(502, "GitHub could not be asked."), 2],
  ] as const) {
    let drawn = 0;
    const how = async (request: Request) => {
      drawn += 1;
      await keptResult(request, `lines ${times}`, null, () => Promise.reject(error)).catch(
        () => null,
      );
      return new Response("<head></head>drawn", { headers: { "content-type": "text/html" } });
    };
    await send(`/monday?lines=${times}`, as("z"), how);
    await send(`/monday?lines=${times}`, as("z"), how);
    expect(drawn).toBe(times);
  }
});

describe("what is worked out about a repository from its rows", () => {
  test("is worked out once for all who may read it, and anew once a row of its changes", async () => {
    let worked = 0;
    const stars = (id: string, ask: unknown = null) =>
      keptOf("stars", id, ask, async () => {
        worked += 1;
        const [row] = await db
          .select({ stars: repositories.stars })
          .from(repositories)
          .where(eq(repositories.id, id));
        return row?.stars ?? null;
      });
    await stars("acme/secret");
    await stars("acme/secret");
    expect(worked).toBe(1);
    await stars("acme/secret", { window: "1y" });
    await stars("acme/other");
    expect(worked).toBe(3);
    await db.update(repositories).set({ stars: 77 }).where(eq(repositories.id, "acme/secret"));
    await heard();
    expect(await stars("acme/secret")).toBe(77);
    await stars("acme/other");
    expect(worked).toBe(4);
  });

  test("a digest writes down a week's Vitals when they changed, so the digest made from them is kept", async () => {
    let worked = 0;
    let status = "active";
    const digest = () =>
      keptOf("digest", "acme/secret", status, () => {
        worked += 1;
        return digestOf(
          db,
          { id: "acme/secret", owner: "acme", name: "secret", pullsReadAt: null, indexId: null },
          {},
          async (key) =>
            key === "/api/vitals" ? { status, maintainers: [1, 2], bus_factor: 1 } : null,
        );
      });
    for (let i = 0; i < 4; i++) {
      expect((await digest()).vitals.now).toMatchObject({ status, maintainers: 2, bus_factor: 1 });
      await heard();
    }
    expect(worked).toBe(2);
    status = "quiet";
    expect((await digest()).vitals.now?.status).toBe("quiet");
  });

  test("counts of a private repository kept for one who may read it are refused to everyone else", async () => {
    const [alice, bob] = [await signIn("alice"), await signIn("bob")];
    const labels = (headers: Record<string, string>) =>
      send("/api/reports/acme/secret/labels", headers, (request) =>
        answer(async () => json(await pullLabels(deps, browser(request), "acme", "secret"))),
      );
    expect((await labels(as(bob))).status).toBe(404);
    for (const [who, status] of [
      [as(alice), 200],
      [as(bob), 404],
      [{}, 404],
      [as(alice), 200],
    ] as const)
      expect((await labels(who)).status).toBe(status);
    await db.delete(session).where(eq(session.id, alice));
    await heard();
    expect((await labels(as(alice))).status).toBe(404);
  });

  test("whoever changes a row reads it anew in the same request, before the change is heard", async () => {
    const stars = () =>
      keptOf("stars again", "acme/secret", null, async () => {
        const [row] = await db
          .select({ stars: repositories.stars })
          .from(repositories)
          .where(eq(repositories.id, "acme/secret"));
        return row?.stars ?? null;
      });
    await stars();
    const seen: unknown[] = [];
    await send("/repositories", as("w"), async (request) => {
      await keptResult(request, "change", null, async () => {
        await db.update(repositories).set({ stars: 78 }).where(eq(repositories.id, "acme/secret"));
        seen.push(await stars());
        return { result: null };
      });
      await keptResult(request, "read", null, async () => {
        seen.push(await stars());
        return { result: null };
      });
      return json({});
    });
    expect(seen).toEqual([78, 78]);
  });
});

test("a listing that names nothing known as public changes nothing", async () => {
  const on = new Ledger();
  await within(on, () => noteSeenClosed(db, [{ name: "acme/secret", githubId: 7 }]));
  expect(on.wrote).toBe(false);
});

describe("a shelf", () => {
  test("an answer not kept is made once more for all who asked while it was made, never one beside another", async () => {
    const shelf = new Shelf<number>(1000);
    let runs = 0;
    let beside = 0;
    let most = 0;
    const ask = () =>
      kept(
        shelf,
        "a",
        () => 1,
        async () => {
          runs += 1;
          beside += 1;
          most = Math.max(most, beside);
          await new Promise((done) => setTimeout(done, 5));
          beside -= 1;
          notAgain();
          return runs;
        },
      );
    const first = ask();
    const others = Array.from({ length: 20 }, ask);
    expect(await first).toBe(1);
    expect(await Promise.all(others)).toEqual(Array(20).fill(2));
    expect([runs, most]).toEqual([2, 1]);
  });

  test("an answer that may not be shared is made by each who asked", async () => {
    const shelf = new Shelf<number>(1000);
    let runs = 0;
    const ask = () =>
      kept(
        shelf,
        "a",
        () => null,
        async () => (runs += 1),
      );
    expect(new Set(await Promise.all([ask(), ask(), ask()])).size).toBe(3);
  });

  test("a failure is not kept, one that is an answer says so again only when asked again", async () => {
    const shelf = new Shelf<number>(1000);
    let runs = 0;
    const fails = () =>
      kept(
        shelf,
        "a",
        () => 1,
        async () => {
          runs += 1;
          throw new SiteError(404, "no");
        },
      );
    await expect(fails()).rejects.toThrow("no");
    await expect(fails()).rejects.toThrow("no");
    expect(runs).toBe(2);
  });

  test("what is over its room goes, the least recently asked for first, and one too big never enters", async () => {
    const shelf = new Shelf<string>(800);
    const put = (key: string, bytes: number) =>
      kept(
        shelf,
        key,
        () => bytes,
        async () => key,
      );
    for (const key of ["a", "b", "c", "d", "e", "f", "g", "h"]) await put(key, 100);
    expect(shelf.bytes()).toBe(800);
    expect(shelf.find("a")?.value).toBe("a");
    await put("i", 100);
    expect([shelf.find("b"), shelf.find("a")?.value]).toEqual([null, "a"]);
    await put("big", 101);
    expect(shelf.find("big")).toBeNull();
  });

  test("a value weighs about what its text does", () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({ id: i, name: `name ${i}` }));
    const text = JSON.stringify(rows).length;
    expect(weigh(rows)).toBeGreaterThan(text);
    expect(weigh(rows)).toBeLessThan(text * 5);
    expect(weigh(new Uint8Array(500))).toBe(500);
    expect(weigh(null)).toBe(8);
  });
});

describe("an MCP client's calls", () => {
  const call = (token: string, id: number | string, body: Record<string, unknown> = {}) => {
    const text = JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name: "read", arguments: { repo: "secret" } },
      ...body,
    });
    return new Request(`${SITE}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(text)),
      },
      body: text,
    });
  };

  test("are answered again under their own id, for the token that asked alone", async () => {
    let answered = 0;
    const handle = (request: Request, isError = false) =>
      keptCall(request, () =>
        keeping(request, FN, async () => {
          answered += 1;
          const { id } = (await request.json()) as { id: unknown };
          const token = request.headers.get("authorization");
          return Response.json({
            result: { ...(isError ? { isError } : {}), content: [sha256(token ?? "")] },
            jsonrpc: "2.0",
            id,
          });
        }),
      );
    const first = await (await handle(call("one", 1))).json();
    const again = await (await handle(call("one", "two"))).json();
    expect(again).toEqual({ ...first, id: "two" });
    expect(answered).toBe(1);
    const other = (await (await handle(call("other", 1))).json()) as { result: unknown };
    expect(other.result).not.toEqual((first as { result: unknown }).result);
    await handle(call("one", 1, { method: "initialize" }));
    await handle(call("one", 1, { method: "initialize" }));
    expect(answered).toBe(4);
    const failing = { params: { name: "fails" } };
    await handle(call("one", 1, failing), true);
    await handle(call("one", 1, failing), true);
    expect(answered).toBe(6);
    expect([isCall(call("one", 1)), isCall(new Request(`${SITE}/mcp`))]).toEqual([true, false]);
  });
});
