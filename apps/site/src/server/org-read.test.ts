import { expect, test, vi } from "vite-plus/test";
import { now, schema } from "@commitscape/server";
import { signedIn, testDeps } from "#/test/deps";
import { graphqlOf, hub } from "#/test/estate";
import { allow } from "./limits";
import { readAll } from "./org-read";
import { BUILD_LIMIT } from "./repos";

vi.mock("./context", () => ({
  siteGitHub: vi.fn(() => ({ api: "http://github.test", token: "site token" })),
}));

const { repositories, session, user } = schema;

const me = () => signedIn({ token: async () => "ghu_ada" });

const facts = (name: string) =>
  JSON.stringify({
    fullName: `acme/${name}`,
    description: null,
    stars: 1,
    forks: 0,
    sizeKb: 10,
    languages: [],
    contributors: [],
    releases: [],
    topics: [],
  });

async function setUp(names: string[]) {
  const repos = [
    ...names.map((n) => hub(n)),
    hub("vault", { private: true }),
    hub("attic", { archived: true }),
    hub("done"),
  ];
  const deps = await testDeps({ github: { api: "http://github.test", fetcher: graphqlOf(repos) } });
  await deps.db.insert(user).values({ id: "u1", name: "Ada", email: "ada@example.com" });
  await deps.db
    .insert(session)
    .values({ id: "s1", token: "s1", userId: "u1", expiresAt: new Date(Date.now() + 3_600_000) });
  await deps.db.insert(repositories).values(
    [...names, "attic"].map((name, i) => ({
      id: `acme/${name}`,
      owner: "acme",
      name,
      githubId: name.length,
      status: "ok",
      factsAt: now(),
      facts: facts(name),
      sizeKb: i,
    })),
  );
  await deps.db.insert(repositories).values({
    id: "acme/done",
    owner: "acme",
    name: "done",
    githubId: 4,
    status: "ok",
    factsAt: now(),
    facts: facts("done"),
    reportKey: "r/done",
    reportAt: 300,
  });
  return deps;
}

test("Read all asks a Build of each project that has no Report and can be read, never a private one the App cannot read nor an archived one", async () => {
  const deps = await setUp(["fresh", "rocket"]);
  const done = await readAll(deps, me(), "acme");
  expect(done).toEqual({
    state: "ok",
    queued: expect.arrayContaining(["acme/fresh", "acme/rocket"]),
    failed: [],
    limited: false,
    left: 0,
  });
  if (done.state !== "ok") throw new Error(done.state);
  expect(done.queued).toHaveLength(2);
  expect(deps.sent).toHaveLength(2);
});

test("when the Builds an address may ask for are used up, it says how many are left for later", async () => {
  const deps = await setUp(["fresh", "rocket"]);
  for (let i = 0; i < BUILD_LIMIT.max; i++) await allow(deps.db, BUILD_LIMIT, "203.0.113.9");
  const done = await readAll(deps, me(), "acme");
  expect(done).toEqual({ state: "ok", queued: [], failed: [], limited: true, left: 2 });
  expect(deps.sent).toEqual([]);
});

test("a signed-out visitor is asked to sign in and nothing is read", async () => {
  const deps = await setUp(["fresh"]);
  expect(await readAll(deps, signedIn({ session: async () => null }), "acme")).toMatchObject({
    state: "sign_in",
  });
});
