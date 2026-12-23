import { createHash, createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";

test("a personal API token made on the account page reads Reports, CSV and MCP as its person, until it is revoked", async ({
  page,
  playwright,
}) => {
  await page.goto("/me#command-line");
  await page.waitForLoadState("networkidle");
  const tokens = page.getByRole("region", { name: "Command line and tools" });
  await tokens.getByRole("button", { name: "Make a token" }).click();
  const naming = page.getByRole("dialog", { name: "Make a token" });
  await naming.getByLabel("Name").fill("e2e script");
  await naming.getByRole("button", { name: "Make the token" }).click();
  const shown = page.getByTestId("new-token").locator("code");
  await expect(shown).toHaveText(/^csp_[A-Za-z0-9_-]{40}$/);
  const token = await shown.innerText();
  await page.getByRole("button", { name: "I have it" }).click();
  await expect(tokens.getByText("e2e script", { exact: true })).toBeVisible();

  const api = await playwright.request.newContext({
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { authorization: `Bearer ${token}` },
  });
  const catalog = await api.get("/api/reports/catalog");
  expect(catalog.status()).toBe(200);
  const listed = (await catalog.json()) as {
    answers: { path: string; window: boolean; csv: boolean }[];
  };
  expect(listed.answers.find((a) => a.path === "/api/risk")).toMatchObject({
    window: true,
    csv: true,
  });
  expect(listed.answers.find((a) => a.path === "/api/vitals")).toMatchObject({
    window: false,
    csv: false,
  });

  const people = await api.get("/api/reports/acme/ownership/answer?path=/api/people&window=all");
  expect(people.status()).toBe(200);
  expect(((await people.json()) as { people: unknown[] }).people.length).toBeGreaterThan(0);
  const ids = ((await people.json()) as { people: { person: { id: number } }[] }).people
    .slice(0, 2)
    .map((p) => p.person.id);
  const leaving = await api.get(
    `/api/reports/acme/ownership/answer?path=/api/risk/people&window=all&ids=${ids.join(",")}`,
  );
  expect(leaving.status()).toBe(200);
  const left = (await leaving.json()) as {
    people: { id: number }[];
    knowledge: { without_active_after: number; without_active_now: number };
  };
  expect(left.people.map((p) => p.id).sort()).toEqual([...ids].sort());
  expect(left.knowledge.without_active_after).toBeGreaterThanOrEqual(
    left.knowledge.without_active_now,
  );
  const csv = await api.get(
    "/api/reports/acme/ownership/answer?path=/api/people&window=all&format=csv",
  );
  expect(csv.status()).toBe(200);
  expect(csv.headers()["content-type"]).toBe("text/csv; charset=utf-8");
  expect((await csv.text()).split("\r\n")[0]).toContain("person.name");
  const notTable = await api.get("/api/reports/acme/ownership/answer?path=/api/vitals&format=csv");
  expect(notTable.status()).toBe(400);
  expect(await notTable.json()).toMatchObject({ reason: "not_a_table" });
  const missing = await api.get("/api/reports/acme/ownership/answer?path=/api/file&window=all");
  expect(missing.status()).toBe(400);
  expect(await missing.json()).toMatchObject({ reason: "missing_param", param: "path" });

  const call = (id: number, method: string, params: unknown) =>
    api.post("/mcp", {
      data: { jsonrpc: "2.0", id, method, params },
      headers: { accept: "application/json, text/event-stream" },
    });
  const tools = (await (await call(1, "tools/list", {})).json()) as {
    result: { tools: { name: string }[] };
  };
  const names = tools.result.tools.map((t) => t.name);
  for (const name of [
    "read_vitals",
    "read_risk",
    "read_risk_trend",
    "read_if_person_left",
    "read_if_people_left",
    "read_file",
    "read_files",
    "search_commits",
    "read_releases",
    "read_release",
    "read_release_commits",
    "released_in",
    "read_dependencies",
    "read_codeowners",
    "compare_repositories",
    "read_org",
    "list_pull_requests",
    "pull_request_stats",
    "pull_request_insight",
    "list_branches",
    "list_answers",
    "read_answer",
    "read_repository_person",
    "read_person",
    "compare_people",
    "read_proof_of_work",
    "read_file_story",
    "read_file_history",
  ])
    expect(names).toContain(name);
  const mcpCsv = (await (
    await call(5, "tools/call", {
      name: "read_answer",
      arguments: {
        owner: "acme",
        repo: "ownership",
        path: "/api/people",
        params: { window: "all" },
        format: "csv",
      },
    })
  ).json()) as { result: { content: { text: string }[] } };
  expect(mcpCsv.result.content[0]?.text.split("\r\n")[0]).toContain("person.name");
  const vitals = (await (
    await call(2, "tools/call", {
      name: "read_vitals",
      arguments: { owner: "acme", repo: "ownership" },
    })
  ).json()) as { result: { content: { text: string }[] } };
  expect(JSON.parse(vitals.result.content[0]?.text ?? "null")).toHaveProperty("bus_factor");
  const commits = (await (
    await call(3, "tools/call", {
      name: "search_commits",
      arguments: { owner: "acme", repo: "ownership", limit: 5 },
    })
  ).json()) as { result: { content: { text: string }[] } };
  expect(JSON.parse(commits.result.content[0]?.text ?? "null")).toMatchObject({ total: 21 });

  const affiliation = await api.get("/api/reports/acme/ownership/answer?path=/api/affiliation");
  expect(affiliation.status()).toBe(200);
  const places = (
    (await affiliation.json()) as { places?: { people: number; unread: string | null } }
  ).places;
  expect(places?.unread ?? null).toBeNull();
  expect(typeof places?.people).toBe("number");
  const digest = await api.get("/api/reports/acme/ownership/answer?path=/api/digest");
  expect(digest.status()).toBe(200);
  expect(await digest.json()).toMatchObject({
    repo: "acme/ownership",
    issues_note: expect.any(String),
  });
  const reader = await playwright.request.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const hash = createHash("sha256").update(token).digest("hex");
  const keyOf = (repo: string) =>
    createHmac("sha256", hash).update(`feed:acme/${repo}`).digest("base64url");
  const shownPart = encodeURIComponent(token.slice(0, "csp_".length + 8));
  const address = `/api/feeds/acme/ownership?t=${shownPart}&key=${keyOf("ownership")}`;
  const feed = await reader.get(address);
  expect(feed.status()).toBe(200);
  expect(feed.headers()["content-type"]).toBe("application/rss+xml; charset=utf-8");
  expect((await feed.text()).match(/<item>/g)?.length).toBe(8);
  expect((await reader.get("/api/feeds/acme/ownership")).status()).toBe(401);
  expect((await reader.get(`/api/feeds/acme/ownership?token=${token}`)).status()).toBe(401);
  expect(
    (await reader.get(`/api/feeds/acme/linear?t=${shownPart}&key=${keyOf("ownership")}`)).status(),
  ).toBe(401);

  await tokens.getByRole("button", { name: "Revoke" }).first().click();
  await expect(tokens.getByText("e2e script", { exact: true })).toHaveCount(0);
  const refused = await api.get("/api/reports/acme/ownership/answer?path=/api/people&window=all");
  expect(refused.status()).toBe(401);
  expect((await reader.get(address)).status()).toBe(401);
  await reader.dispose();
  expect((await call(4, "tools/list", {})).status()).toBe(401);
  await api.dispose();
});
