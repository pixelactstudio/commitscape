import { describe, expect, test } from "vite-plus/test";
import { now, schema, sha256 } from "@commitscape/server";
import { testDb, testDeps, viewer } from "#/test/deps";
import {
  apiViewer,
  bearerOf,
  feedHolderOf,
  feedKeyOf,
  feedQueryOf,
  holderOf,
  isTokenSession,
  listTokens,
  makeToken,
  revokeToken,
  tokenViewer,
  TOKENS_MAX,
  USED_EVERY,
} from "./api-tokens";
import { canSee } from "./repos";

const person = async (db: Awaited<ReturnType<typeof testDb>>, id = "u1") => {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@example.com` });
};

const asked = (authorization?: string) =>
  new Request("https://commitscape.example/api/reports/acme/rocket/answer", {
    headers: authorization ? { authorization } : {},
  });

describe("personal API tokens", () => {
  test("are shown once when made, kept only as a hash, and listed by name, first characters and dates", async () => {
    const db = await testDb();
    await person(db);
    const made = await makeToken(db, "u1", "  laptop  ");
    expect(made.token).toMatch(/^csp_[A-Za-z0-9_-]{40}$/);
    expect(made).toMatchObject({ name: "laptop", prefix: made.token.slice(0, 12), usedAt: null });
    const [row] = await db.select().from(schema.apiTokens);
    expect(row?.hash).toBe(sha256(made.token));
    expect(JSON.stringify(row)).not.toContain(made.token);
    expect(await listTokens(db, "u1")).toEqual([
      { id: made.id, name: "laptop", prefix: made.prefix, createdAt: made.createdAt, usedAt: null },
    ]);
    expect(await listTokens(db, "u2")).toEqual([]);
  });

  test("act as their person, note when they were used at most once a minute, and stop when revoked", async () => {
    const db = await testDb();
    await person(db);
    await person(db, "u2");
    const made = await makeToken(db, "u1", "script");
    expect(await holderOf(db, made.token)).toEqual({ tokenId: made.id, userId: "u1" });
    const used = (await listTokens(db, "u1"))[0]?.usedAt ?? 0;
    expect(used).toBeGreaterThan(now() - 5);
    await db.update(schema.apiTokens).set({ usedAt: now() - USED_EVERY - 1 });
    await holderOf(db, made.token);
    expect((await listTokens(db, "u1"))[0]?.usedAt).toBeGreaterThan(now() - 5);
    expect(await revokeToken(db, "u2", made.id)).toBe(false);
    expect(await holderOf(db, made.token)).not.toBeNull();
    expect(await revokeToken(db, "u1", made.id)).toBe(true);
    expect(await holderOf(db, made.token)).toBeNull();
    expect(await holderOf(db, "csp_never-made")).toBeNull();
    expect(await holderOf(db, "ghp_not-ours")).toBeNull();
  });

  test("need a name and stop at twenty a person", async () => {
    const db = await testDb();
    await person(db);
    await expect(makeToken(db, "u1", "   ")).rejects.toMatchObject({
      status: 400,
      detail: { reason: "bad_name" },
    });
    await expect(makeToken(db, "u1", "x".repeat(61))).rejects.toMatchObject({ status: 400 });
    for (let i = 0; i < TOKENS_MAX; i++) await makeToken(db, "u1", `t${i}`);
    await expect(makeToken(db, "u1", "one more")).rejects.toMatchObject({
      status: 400,
      detail: { reason: "too_many_tokens" },
    });
  });

  test("an API request is its token's person, with their own GitHub token; without a bearer token it is the cookies' visitor, and a token this Site does not hold is a 401", async () => {
    const db = await testDb();
    await person(db);
    const made = await makeToken(db, "u1", "script");
    expect(bearerOf(asked(`Bearer ${made.token}`))).toBe(made.token);
    expect(bearerOf(asked("Basic abc"))).toBeNull();
    const cookies = viewer();
    const github = async (userId: string) => `ghu_${userId}`;
    expect(await apiViewer(db, asked(), () => cookies, "1.1.1.1", github)).toBe(cookies);
    const v = await apiViewer(db, asked(`Bearer ${made.token}`), () => cookies, "1.1.1.1", github);
    const s = await v.session();
    expect(s?.userId).toBe("u1");
    expect(isTokenSession(s?.id ?? "")).toBe(true);
    expect(await v.token()).toBe("ghu_u1");
    expect(v.sameOrigin).toBe(false);
    await expect(
      apiViewer(db, asked("Bearer csp_revoked"), () => cookies, "1.1.1.1", github),
    ).rejects.toMatchObject({ status: 401, detail: { reason: "bad_token" } });
  });

  test("whether GitHub shows a token's person a private repository is asked with their own token and remembered without a session row", async () => {
    const seen: (string | null)[] = [];
    const fetcher = (async (_: string, init: RequestInit) => {
      seen.push(new Headers(init.headers).get("authorization"));
      return Response.json({ id: 7 });
    }) as unknown as typeof fetch;
    const deps = await testDeps({ github: { api: "http://github.test", token: "site", fetcher } });
    await person(deps.db);
    const made = await makeToken(deps.db, "u1", "script");
    const holder = (await holderOf(deps.db, made.token)) ?? { tokenId: "", userId: "" };
    const v = tokenViewer(holder, "1.1.1.1", async () => "ghu_alice");
    const s = await v.session();
    expect(await canSee(deps, s?.id ?? "", "ghu_alice", "acme", "vault", 7)).toBe(true);
    expect(await canSee(deps, s?.id ?? "", "ghu_alice", "acme", "vault", 7)).toBe(true);
    expect(seen).toEqual(["Bearer ghu_alice"]);
    expect(await deps.db.select().from(schema.access)).toEqual([]);
  });
});

describe("feed addresses", () => {
  test("open one repository's feed only, are made once per person, and stop with their token", async () => {
    const db = await testDb();
    await person(db);
    const query = await feedQueryOf(db, "u1", "Acme", "Rocket");
    expect(await feedQueryOf(db, "u1", "Acme", "Rocket")).toBe(query);
    expect(await listTokens(db, "u1")).toHaveLength(1);
    const params = new URLSearchParams(query);
    const shown = params.get("t") ?? "";
    const key = params.get("key") ?? "";
    const [row] = await db.select().from(schema.apiTokens);
    expect(key).toBe(feedKeyOf(row?.hash ?? "", "acme", "rocket"));
    expect(query).not.toContain(row?.hash ?? "-");
    expect(await feedHolderOf(db, shown, key, "acme", "rocket")).toEqual({
      tokenId: row?.id,
      userId: "u1",
    });
    expect(await feedHolderOf(db, shown, key, "acme", "other")).toBeNull();
    expect(await feedHolderOf(db, shown, `${key}x`, "acme", "rocket")).toBeNull();
    expect(await feedHolderOf(db, "csp_short", key, "acme", "rocket")).toBeNull();
    await revokeToken(db, "u1", row?.id ?? "");
    expect(await feedHolderOf(db, shown, key, "acme", "rocket")).toBeNull();
  });
});
