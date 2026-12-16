import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, test } from "vite-plus/test";
import { CATALOG } from "@commitscape/data";
import { now, schema, seedIndex } from "@commitscape/server";
import { fakeEngine, packed, testDeps, viewer, type Asked } from "#/test/deps";
import type { Deps, Viewer } from "./repos";
import { mcpAllowed, mcpServer, toolName } from "./mcp";

const TOKEN = "a".repeat(40);
const asked = (authorization?: string) =>
  new Request("https://commitscape.example/mcp", {
    method: "POST",
    headers: authorization ? { authorization } : {},
  });

async function connected(deps: Deps, as: Viewer) {
  const [client, server] = InMemoryTransport.createLinkedPair();
  await mcpServer(deps, as).connect(server);
  const mcp = new Client({ name: "test", version: "1" });
  await mcp.connect(client);
  return mcp;
}

type Called = { isError?: boolean; content: { type: string; text: string }[] };

const read = (result: unknown) =>
  JSON.parse((result as Called).content[0]?.text ?? "null") as unknown;

async function withReport(handle: (a: Asked) => unknown) {
  const deps = await testDeps({ engine: fakeEngine(handle) });
  await deps.db.insert(schema.repositories).values([
    {
      id: "acme/rocket",
      owner: "acme",
      name: "rocket",
      githubId: 1,
      status: "ok",
      factsAt: now(),
      reportKey: "reports/gh/acme/rocket/b1",
      reportAt: 500,
    },
    {
      id: "acme/vault",
      owner: "acme",
      name: "vault",
      githubId: 2,
      status: "private",
      isPrivate: true,
      factsAt: now(),
      reportKey: "reports/gh/acme/vault/b1",
      reportAt: 500,
      installationId: 9,
    },
  ]);
  const si = await seedIndex(deps.db, "acme/rocket", {
    anchor: 3_456_000,
    persons: [{ id: 3, name: "Alice" }],
    files: [{ file: 0, path: "a.ts" }],
    commits: [{ sha: "a1".repeat(20), at: 864_000, person: 3, subject: "one", files: [0] }],
  });
  await packed(deps.db, si);
  return deps;
}

describe("the MCP server", () => {
  test("answers only a client sending the Site's token, and nobody when the Site has none", () => {
    expect(mcpAllowed(asked(`Bearer ${TOKEN}`), TOKEN)).toBe(true);
    expect(mcpAllowed(asked(`Bearer ${TOKEN}x`), TOKEN)).toBe(false);
    expect(mcpAllowed(asked(TOKEN), TOKEN)).toBe(false);
    expect(mcpAllowed(asked(), TOKEN)).toBe(false);
    expect(mcpAllowed(asked(`Bearer ${TOKEN}`), undefined)).toBe(false);
  });

  test("has a tool for every answer of the catalog besides the screens read_report covers, and none starts a Build", async () => {
    const mcp = await connected(await testDeps(), viewer());
    const names = (await mcp.listTools()).tools.map((t) => t.name);
    for (const name of [
      "lookup_repository",
      "read_person",
      "read_profile",
      "read_report",
      "read_standings",
      "report_summary",
      "list_answers",
      "read_answer",
      "search_commits",
      "read_commit",
      "list_pull_requests",
      "pull_request_stats",
      "pull_request_insight",
      "pull_request_cycle",
      "read_pull_request",
      "list_issues",
      "issue_stats",
      "read_issue",
      "file_reviewers",
      "reviewed_files",
      "list_branches",
      "compare_repositories",
      "read_org",
    ])
      expect(names).toContain(name);
    for (const name of [
      "read_vitals",
      "read_risk",
      "read_risk_trend",
      "read_if_person_left",
      "read_files",
      "read_file",
      "read_codeowners",
      "read_releases",
      "read_release",
      "released_in",
      "read_dependencies",
    ])
      expect(names).toContain(name);
    for (const entry of CATALOG.filter(
      (e) =>
        ![
          "/api/overview",
          "/api/activity",
          "/api/people",
          "/api/person",
          "/api/map",
          "/api/stats",
        ].includes(e.path),
    ))
      expect(names).toContain(toolName(entry.path));
    expect(names.filter((n) => /build/i.test(n))).toEqual([]);
    expect(toolName("/api/some/new")).toBe("read_some_new");
  });

  test("a catalog tool asks its answer with the params it was given, a Window included", async () => {
    const deps = await withReport(({ endpoint, body }) =>
      endpoint === "/v1/answer" && body.path === "/api/risk"
        ? { window: (body.params as { window: string }).window, hotspots: [] }
        : undefined,
    );
    const mcp = await connected(deps, viewer());
    const risk = await mcp.callTool({
      name: "read_risk",
      arguments: { owner: "acme", repo: "rocket", window: "1y", top: 5 },
    });
    expect(read(risk)).toEqual({ window: "1y", hotspots: [] });
    const any = await mcp.callTool({
      name: "read_answer",
      arguments: { owner: "acme", repo: "rocket", path: "/api/risk", params: { window: "90d" } },
    });
    expect(read(any)).toEqual({ window: "90d", hotspots: [] });
  });

  test("errors carry words and a reason: an answer no Report has, a param left out, and a private Report the viewer may not read", async () => {
    const deps = await withReport(() => undefined);
    const mcp = await connected(deps, viewer());
    const unknown = (await mcp.callTool({
      name: "read_answer",
      arguments: { owner: "acme", repo: "rocket", path: "/api/someday" },
    })) as Called;
    expect(unknown.isError).toBe(true);
    expect(read(unknown)).toMatchObject({ reason: "unknown_answer" });
    const file = (await mcp.callTool({
      name: "read_answer",
      arguments: { owner: "acme", repo: "rocket", path: "/api/file", params: { window: "all" } },
    })) as Called;
    expect(read(file)).toMatchObject({ reason: "missing_param", param: "path" });
    const vault = (await mcp.callTool({
      name: "read_vitals",
      arguments: { owner: "acme", repo: "vault" },
    })) as Called;
    expect(read(vault)).toMatchObject({ reason: "no_report" });
  });

  test("read_commit reads one commit by the start of its hash", async () => {
    const deps = await withReport(() => undefined);
    const mcp = await connected(deps, viewer());
    const found = read(
      await mcp.callTool({
        name: "read_commit",
        arguments: { owner: "acme", repo: "rocket", sha: "A1A1A1A" },
      }),
    );
    expect(found).toMatchObject({
      sha: "a1".repeat(20),
      subject: "one",
      person: { id: 3, name: "Alice" },
      files: [{ path: "a.ts", change: "modified" }],
    });
  });

  test("read_issue reads an issue with the pull request that closes it, and read_pull_request what it closes", async () => {
    const deps = await withReport(() => undefined);
    await deps.db.insert(schema.issues).values({
      repoId: "acme/rocket",
      number: 2,
      author: "alice",
      state: "closed",
      title: "It shakes",
      createdAt: 100,
      closedAt: 200,
      updatedAt: 200,
    });
    await deps.db.insert(schema.pullRequests).values({
      repoId: "acme/rocket",
      number: 5,
      author: "bob",
      state: "MERGED",
      title: "fix: hold it still",
      createdAt: 150,
      mergedAt: 190,
      updatedAt: 190,
      additions: 1,
      deletions: 1,
      checks: "success",
    });
    await deps.db.insert(schema.pullCloses).values({
      repoId: "acme/rocket",
      number: 5,
      issue: 2,
      title: "It shakes",
      state: "closed",
    });
    const mcp = await connected(deps, viewer());
    expect(
      read(
        await mcp.callTool({
          name: "read_issue",
          arguments: { owner: "acme", repo: "rocket", number: 2 },
        }),
      ),
    ).toMatchObject({ number: 2, closedBy: [5], pulls: [{ number: 5, state: "merged" }] });
    expect(
      read(
        await mcp.callTool({
          name: "read_pull_request",
          arguments: { owner: "acme", repo: "rocket", number: 5 },
        }),
      ),
    ).toMatchObject({ closes: [{ issue: 2, state: "closed" }], checks: "success" });
  });

  test("list_answers gives the catalog", async () => {
    const mcp = await connected(await testDeps(), viewer());
    const listed = read(await mcp.callTool({ name: "list_answers", arguments: {} })) as {
      answers: { path: string }[];
    };
    expect(listed.answers.map((a) => a.path)).toEqual(CATALOG.map((e) => e.path));
  });
});
