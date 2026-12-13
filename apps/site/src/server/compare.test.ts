import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import type { Meta } from "@commitscape/data";
import { now, reportPrefix, schema } from "@commitscape/server";
import { fakeGitHub, signedIn, testDeps } from "#/test/deps";
import { comparedNames, reposOf } from "#/lib/compare";
import { compareOf } from "./compare";
import { SiteError } from "./http";

const { repositories, session, user } = schema;

afterEach(() => vi.unstubAllGlobals());

const facts = (fullName: string) =>
  JSON.stringify({
    fullName,
    description: null,
    stars: 1,
    forks: 0,
    sizeKb: 10,
    languages: [],
    contributors: [],
    releases: [],
    topics: [],
  });

async function setUp() {
  const deps = await testDeps();
  await deps.db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com" });
  await deps.db
    .insert(session)
    .values({ id: "s1", token: "s1", userId: "u1", expiresAt: new Date(Date.now() + 3_600_000) });
  await deps.db.insert(repositories).values([
    {
      id: "acme/built",
      owner: "acme",
      name: "built",
      status: "ok",
      githubId: 1,
      reportKey: reportPrefix("acme/built", "b1"),
      reportAt: now() - 60,
      reportLines: true,
      reportMeta: { name: "acme/built" } as Meta,
      factsAt: now(),
      facts: facts("acme/built"),
    },
    {
      id: "acme/fresh",
      owner: "acme",
      name: "fresh",
      status: "ok",
      githubId: 2,
      factsAt: now(),
      facts: facts("acme/fresh"),
    },
    {
      id: "acme/secret",
      owner: "acme",
      name: "secret",
      status: "private",
      isPrivate: true,
      githubId: 3,
      installationId: 42,
      factsAt: now(),
      facts: facts("acme/secret"),
    },
  ]);
  vi.stubGlobal("fetch", fakeGitHub({}).fetcher);
  return deps;
}

const viewer = () => signedIn({ token: async () => "ghu_ada" });

describe("comparing repositories", () => {
  test("returns each repository's Lookup in the order asked, an unbuilt one without a Report and ready to build", async () => {
    const deps = await setUp();
    const found = await compareOf(deps, viewer(), ["acme/fresh", "acme/built"]);
    expect(found.map((l) => [l.id, l.status, !!l.report, l.canBuild])).toEqual([
      ["acme/fresh", "ok", false, true],
      ["acme/built", "ok", true, false],
    ]);
  });

  test("a private repository the viewer cannot see reads as not found, with nothing of it told", async () => {
    const deps = await setUp();
    const [, secret] = await compareOf(deps, viewer(), ["acme/built", "acme/secret"]);
    expect(secret).toMatchObject({
      id: "acme/secret",
      status: "not_found",
      facts: null,
      report: null,
      build: null,
      canBuild: false,
    });
  });

  test("five repositories, one, or the same one twice are a 400", async () => {
    const deps = await setUp();
    const five = ["acme/a", "acme/b", "acme/c", "acme/d", "acme/e"];
    for (const names of [
      five,
      ["acme/built"],
      ["acme/built", "ACME/Built"],
      ["acme/built", "not a name"],
    ]) {
      const failed = await compareOf(deps, viewer(), names).catch((e: unknown) => e);
      expect(failed).toBeInstanceOf(SiteError);
      expect((failed as SiteError).status).toBe(400);
    }
  });

  test("the address keeps each owner/name once, in order, and leaves out what is not one", () => {
    expect(reposOf("acme/a, ACME/A,nope,https://github.com/acme/b,acme/c")).toEqual([
      "acme/a",
      "acme/b",
      "acme/c",
    ]);
    expect(reposOf(undefined)).toEqual([]);
    expect(comparedNames(["acme/a", "acme/b"])).toEqual([
      { owner: "acme", name: "a" },
      { owner: "acme", name: "b" },
    ]);
  });
});
