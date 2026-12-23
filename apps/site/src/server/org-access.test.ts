import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { schema } from "@commitscape/server";
import { testDeps } from "#/test/deps";
import { accessOf, forgetInstallations, readingOf } from "./org-access";
import { onWebhook } from "./webhooks";

const { builds, repositories } = schema;

const as = { userId: "u1", token: "ghu_ada" };
const key = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();

type Answer = Record<string, unknown>;

function app(answers: Answer) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const path = new URL(String(input instanceof Request ? input.url : input)).pathname;
    asked.push(path);
    return path in answers
      ? Response.json(answers[path])
      : Response.json({ message: "Not Found" }, { status: 404 });
  });
  return asked;
}

const configured = { appId: "1", privateKey: key, api: "http://github.test" };

async function setUp(over: { app?: typeof configured | null; covered?: string[] } = {}) {
  const fetcher = (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    return url.pathname === "/user/installations/9/repositories"
      ? Response.json({ repositories: (over.covered ?? []).map((full_name) => ({ full_name })) })
      : Response.json({}, { status: 404 });
  }) as typeof fetch;
  return testDeps({
    app: over.app === undefined ? configured : over.app,
    github: { api: "http://github.test", fetcher },
  });
}

beforeEach(() => forgetInstallations());
afterEach(() => vi.unstubAllGlobals());

test("an account with no private repository the reader can see has nothing to say about the App", async () => {
  const deps = await setUp();
  expect(await accessOf(deps, as, "acme", "organization", [], "commitscape", "/org/acme")).toEqual({
    app: null,
    connected: new Set(),
  });
});

test("a server with no App says so, and a private repository the Site already holds an installation for is still readable", async () => {
  const deps = await setUp({ app: null });
  await deps.db.insert(repositories).values({
    id: "acme/vault",
    owner: "acme",
    name: "vault",
    status: "private",
    isPrivate: true,
    installationId: 7,
  });
  const found = await accessOf(
    deps,
    as,
    "acme",
    "organization",
    ["acme/vault", "acme/safe"],
    "commitscape",
    "/org/acme",
  );
  expect(found.app).toMatchObject({ configured: false, install: null, installed: false });
  expect([...found.connected]).toEqual(["acme/vault"]);
});

test("where the App is not installed it gives the way to install it, coming back to the page, and the owners to ask", async () => {
  const deps = await setUp();
  app({});
  const found = await accessOf(
    deps,
    as,
    "acme",
    "organization",
    ["acme/vault"],
    "commitscape",
    "/org/acme",
  );
  expect(found.app).toEqual({
    configured: true,
    install: "https://github.com/apps/commitscape/installations/new?state=%2Forg%2Facme",
    manage: null,
    installed: false,
    covers: null,
    owners: "https://github.com/orgs/acme/people",
  });
  expect(found.connected.size).toBe(0);
});

test("an App installed on every repository reads every private one, once its installation is looked for again", async () => {
  const deps = await setUp();
  app({});
  const before = await accessOf(deps, as, "acme", "organization", ["acme/vault"], "x", "/org/acme");
  expect(before.app?.installed).toBe(false);
  const asked = app({ "/orgs/acme/installation": { id: 9, repository_selection: "all" } });
  const still = await accessOf(deps, as, "acme", "organization", ["acme/vault"], "x", "/org/acme");
  expect(still.app?.installed).toBe(false);
  expect(asked).toEqual([]);
  forgetInstallations();
  const after = await accessOf(deps, as, "acme", "organization", ["acme/vault"], "x", "/org/acme");
  expect(after.app).toMatchObject({
    installed: true,
    covers: "all",
    manage: "https://github.com/organizations/acme/settings/installations/9",
  });
  expect([...after.connected]).toEqual(["acme/vault"]);
});

test("a webhook about an installation makes the next look find the installation as it is now", async () => {
  const deps = await setUp();
  app({});
  await accessOf(deps, as, "acme", "organization", ["acme/vault"], "x", "/org/acme");
  app({ "/orgs/acme/installation": { id: 9, repository_selection: "all" } });
  await onWebhook(deps, "installation", { action: "created", installation: { id: 9 } });
  const after = await accessOf(deps, as, "acme", "organization", ["acme/vault"], "x", "/org/acme");
  expect(after.app?.installed).toBe(true);
});

test("an answer GitHub did not give is not kept as no installation, and the App is asked with a time limit", async () => {
  const deps = await setUp();
  const signals: (AbortSignal | null | undefined)[] = [];
  vi.stubGlobal("fetch", async (_input: string | URL | Request, init?: RequestInit) => {
    signals.push(init?.signal);
    return Response.json({}, { status: 502 });
  });
  const down = await accessOf(deps, as, "acme", "organization", ["acme/vault"], "x", "/org/acme");
  expect(down.app?.installed).toBe(false);
  expect(signals.length).toBeGreaterThan(0);
  expect(signals.every((s) => s instanceof AbortSignal)).toBe(true);
  app({ "/orgs/acme/installation": { id: 9, repository_selection: "all" } });
  const back = await accessOf(deps, as, "acme", "organization", ["acme/vault"], "x", "/org/acme");
  expect(back.app?.installed).toBe(true);
});

test("an App installed on chosen repositories reads only those, by the list the reader's own token shows", async () => {
  const deps = await setUp({ covered: ["acme/vault"] });
  app({ "/orgs/acme/installation": { id: 9, repository_selection: "selected" } });
  const found = await accessOf(
    deps,
    as,
    "acme",
    "organization",
    ["acme/vault", "acme/other"],
    "x",
    "/org/acme",
  );
  expect(found.app).toMatchObject({ installed: true, covers: "selected" });
  expect([...found.connected]).toEqual(["acme/vault"]);
});

test("a person's own account is found by its user address and managed in their own settings", async () => {
  const deps = await setUp();
  app({ "/users/ada/installation": { id: 3, repository_selection: "all" } });
  const found = await accessOf(deps, as, "ada", "user", ["ada/diary"], "x", "/org/ada");
  expect(found.app).toMatchObject({
    installed: true,
    manage: "https://github.com/settings/installations/3",
    owners: null,
  });
});

test("the Builds queued or running are told by repository, a running one before a queued one", async () => {
  const deps = await setUp();
  await deps.db
    .insert(repositories)
    .values({ id: "acme/a", owner: "acme", name: "a", status: "ok" });
  await deps.db.insert(builds).values([
    { id: "b1", repoId: "acme/a", state: "queued", requestedAt: 1 },
    { id: "b2", repoId: "acme/a", state: "running", step: "reading", requestedAt: 2 },
    { id: "b3", repoId: "acme/a", state: "done", requestedAt: 0 },
  ]);
  expect([...(await readingOf(deps, ["acme/a", "acme/b"]))]).toEqual([
    ["acme/a", { state: "running", step: "reading" }],
  ]);
  expect((await readingOf(deps, [])).size).toBe(0);
});
