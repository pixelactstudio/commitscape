import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import pg from "pg";
import { signInAs } from "./accounts";

const root = resolve(import.meta.dirname, "../../..");
const site = `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}`;
const setup = JSON.parse(readFileSync(join(root, "target", "site-e2e-env.json"), "utf8")) as {
  builderScript: string;
  builderEnv: Record<string, string>;
  databaseUrl: string;
};

const commits = (page: Page) => page.getByRole("tab", { name: /^Commits/ });
const TWENTY_ONE = /^Commits\s*21(?!\d)/;
const sharedCommits = (page: Page) => page.getByText(/^21 commits by \d+ (person|people)$/);

async function sql(text: string): Promise<Record<string, unknown>[]> {
  const client = new pg.Client(setup.databaseUrl);
  await client.connect();
  try {
    return (await client.query(text)).rows;
  } finally {
    await client.end();
  }
}

function builder(command: string): string {
  const done = spawnSync(process.execPath, [setup.builderScript, command], {
    encoding: "utf8",
    env: { ...process.env, ...setup.builderEnv },
  });
  if (done.status !== 0) throw new Error(done.stderr);
  return done.stdout;
}

function share(...args: string[]) {
  const done = spawnSync(
    join(root, "target/release/commitscape"),
    ["share", "--cache-dir", join(root, "target/site-e2e-share-cache"), ...args],
    {
      encoding: "utf8",
      env: { ...process.env, COMMITSCAPE_SITE: site, COMMITSCAPE_TELEMETRY: "0" },
    },
  );
  if (done.status !== 0) throw new Error(done.stderr);
  return (
    done.stdout
      .trim()
      .split("\n")
      .find((l) => l.startsWith("http")) ?? done.stdout.trim()
  );
}

test("a pasted link shows GitHub's facts at once, then the Report once it is built", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: /^Search( \/)?$/ }).click();
  const box = page.getByRole("dialog").getByRole("combobox");
  await box.fill("https://github.com/acme/ownership/tree/main");
  await expect(page.getByRole("option").first()).toHaveAccessibleName(/acme.*ownership/);
  await box.press("Enter");
  await expect(page).toHaveURL(/\/gh\/acme\/ownership$/);
  await expect(page.getByText("Three people and two folders")).toBeVisible();
  await expect(commits(page)).toHaveText(TWENTY_ONE, { timeout: 20_000 });
  await expect(page.getByText(/^Read \d+ minutes? ago$/).first()).toBeVisible();
});

test("the Overview's numbers are tabs the arrows move through, kept in the address, on a wide screen and a phone", async ({
  page,
}) => {
  await page.goto("/gh/acme/ownership");
  await page.waitForLoadState("networkidle");
  const tabs = page.getByRole("tablist", { name: "What to draw" });
  await tabs.getByRole("tab", { name: /^Commits/ }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(/tab=people/);
  await expect(tabs.getByRole("tab", { name: /^Authors and co-authors/ })).toBeFocused();
  await page.reload();
  await expect(tabs.getByRole("tab", { name: /^Authors and co-authors/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(tabs.getByRole("tab", { name: /^Merged/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("an old name leads to the new one and says so once, only when it really was its name", async ({
  page,
}) => {
  await sql(
    "INSERT INTO repo_names (id, repo_id, at) VALUES ('acme/ownership-old', 'acme/ownership', extract(epoch from now())::bigint) ON CONFLICT DO NOTHING",
  );
  const renamed = page.getByText(/^acme\/ownership-old is acme\/ownership now\./);
  await page.goto("/gh/acme/ownership-old?tab=people");
  await expect(page).toHaveURL(/\/gh\/acme\/ownership\?.*tab=people/);
  await expect(renamed).toBeVisible();
  await page.waitForLoadState("networkidle");
  await commits(page).click();
  await expect(renamed).toHaveCount(0);
  await expect(page).not.toHaveURL(/was=/);
  await page.goto("/gh/acme/ownership?was=acme%2Fanother");
  await expect(commits(page)).toBeVisible();
  await expect(page.getByText(/is acme\/ownership now/)).toHaveCount(0);
});

test("Home says what waits, on a phone without scrolling sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 2, name: /waits? for you$/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("each screen is drawn on the server from its address, with no email address", async ({
  page,
  request,
}) => {
  const html = await (await request.get("/gh/acme/ownership?screen=people")).text();
  expect(html).toContain("Alice Example");
  expect(html).not.toContain("alice@example.com");
  await page.goto("/gh/acme/ownership?screen=people");
  await expect(page.getByText("Alice Example").first()).toBeVisible();
  await expect(page.getByText("alice@example.com")).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Alice Example").first()).toBeVisible();
});

test("the People list takes the pointer, the arrow keys and a phone", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=people");
  const drawing = page.getByRole("img", { name: "The people with the most commits" });
  await expect(async () => {
    await page.mouse.move(0, 0);
    await drawing.hover({ position: { x: 20, y: 26 } });
    await expect(page.getByText(/, week of /).first()).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20_000 });
  await drawing.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/[?&]id=\d+/);
  await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/gh/acme/ownership?screen=people");
  await expect(
    page.getByRole("list", { name: / people$/ }).getByRole("link", { name: "Alice Example" }),
  ).toBeVisible();
});

test("the repository's page carries its social preview, and the card is served", async ({
  request,
}) => {
  const html = await (await request.get("/gh/acme/ownership")).text();
  expect(html).toContain('<meta property="og:title" content="acme/ownership on commitscape"/>');
  expect(html).toContain("Three people and two folders");
  expect(html).toMatch(
    /<meta property="og:image" content="http:\/\/127\.0\.0\.1:\d+\/api\/cards\/gh\/acme\/ownership\/hall-of-fame\.png"\/>/,
  );
  const card = await request.get("/api/cards/gh/acme/ownership/hall-of-fame.png");
  expect(card.status()).toBe(200);
  expect(card.headers()["content-type"]).toBe("image/png");
});

test("each way a lookup can fail says so plainly", async ({ page, context }) => {
  test.setTimeout(180_000);
  await page.goto("/gh/nobody/nothing");
  await expect(
    page.getByRole("heading", { name: "There is no repository here that you can see" }),
  ).toBeVisible();
  await page.goto("/gh/acme/secret");
  await expect(
    page.getByRole("heading", { name: "There is no repository here that you can see" }),
  ).toBeVisible();
  await signInAs(context, "alice");
  await page.goto("/gh/acme/huge");
  await expect(
    page.getByRole("main").getByText("This repository is too big for the Site to read."),
  ).toBeVisible({ timeout: 20_000 });
  await page.goto("/gh/acme/slow");
  await expect(page.getByRole("region", { name: "Building the Report" })).toBeVisible();
  await expect(page.getByRole("main").getByText("took longer than the Site allows")).toBeVisible({
    timeout: 120_000,
  });
});

test("a Report more than a day old shows while a newer one is built", async ({ page, context }) => {
  await signInAs(context, "alice");
  await sql(
    "UPDATE repositories SET report_at = report_at - 2 * 86400, checked_at = NULL WHERE id = 'acme/ownership'",
  );
  await page.goto("/gh/acme/ownership");
  await expect(commits(page)).toHaveText(TWENTY_ONE, { timeout: 20_000 });
  await expect(page.getByText("Building a newer Report").first()).toBeVisible();
  await expect(page.getByText(/^Read .+ ago$/).first()).toBeVisible({ timeout: 30_000 });
});

test("the API answers in plain words", async ({ request }) => {
  const missing = await request.get("/api/nope");
  expect(missing.status()).toBe(404);
  expect(await missing.json()).toEqual({ error: "No such API.", reason: "not_found" });
  expect((await request.get("/api/reports/nobody/nothing/commits")).status()).toBe(404);
  const list = await request.get("/api/reports/acme/ownership/commits");
  expect(list.status()).toBe(200);
  expect(await list.json()).toMatchObject({ total: 21, all: 21, next: null });
  expect(list.headers()["cache-control"]).toBe("private, max-age=300");
  expect((await request.get("/api/health")).status()).toBe(200);
});

test("/welcome asks what Home follows, and Later goes on to it", async ({ page, context }) => {
  await signInAs(context, "alice");
  await page.goto("/welcome");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What should Home follow?");
  await page.getByRole("button", { name: "Later" }).first().click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("/monday says what waits and what last week held, and gives its feed", async ({
  page,
  context,
}) => {
  await signInAs(context, "alice");
  await page.goto("/monday");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/waits? for you$/);
  await expect(page.getByRole("heading", { name: "Last week in your repositories" })).toBeVisible();
  await page.getByRole("button", { name: "Get it as a feed" }).click();
  await expect(page.getByText(/\/api\/feeds\/-\/monday\?/)).toBeVisible();
});

test("/privacy says what is kept", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "What commitscape keeps, and who can read it",
  );
});

test("an AI agent with the Site's MCP token reads a Report through MCP, and one without it is refused", async ({
  playwright,
}) => {
  const request = await playwright.request.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const call = (
    id: number,
    method: string,
    params: unknown,
    token = "e2e-mcp-token-e2e-mcp-token-e2e-mcp-token",
  ) =>
    request.post("/mcp", {
      data: { jsonrpc: "2.0", id, method, params },
      headers: { accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
    });
  const hello = await (
    await call(1, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "e2e", version: "1" },
    })
  ).json();
  expect(hello.result.serverInfo.name).toBe("commitscape");
  const answer = await (
    await call(2, "tools/call", {
      name: "read_report",
      arguments: { owner: "acme", repo: "ownership", screen: "overview", window: "all" },
    })
  ).json();
  expect(JSON.parse(answer.result.content[0].text).totals.commits).toBe(21);
  const tools = await (await call(3, "tools/list", {})).json();
  expect(tools.result.tools.map((t: { name: string }) => t.name)).not.toContain("request_build");
  expect((await call(4, "tools/list", {}, "wrong")).status()).toBe(401);
  await request.dispose();
});

test("a Shared Report opens from the link commitscape share printed, and its key never leaves the browser", async ({
  page,
}) => {
  const link = share("--yes", "--expires", "2", join(root, "fixtures/ownership"));
  expect(link).toMatch(new RegExp(`^${site}/s/[A-Za-z0-9_-]{22}#[A-Za-z0-9_-]{43}$`));
  const key = link.split("#")[1] ?? "";
  const seen: string[] = [];
  page.on("request", (r) =>
    seen.push([r.url(), JSON.stringify(r.headers()), r.postData() ?? ""].join("\n")),
  );
  await page.goto(link);
  await expect(sharedCommits(page)).toBeVisible({ timeout: 20_000 });
  const notice = page.getByText(/Whoever has the address can read it, until \d\d:\d\d/).first();
  const [, hours, minutes] = /until (\d\d):(\d\d)/.exec(await notice.innerText()) ?? [];
  const now = new Date();
  const left =
    (Number(hours) * 60 + Number(minutes) - now.getHours() * 60 - now.getMinutes() + 1440) % 1440;
  expect(left).toBeGreaterThan(110);
  expect(left).toBeLessThanOrEqual(120);
  expect(page.url()).not.toContain("#");
  expect(seen.length).toBeGreaterThan(3);
  for (const request of seen) expect(request).not.toContain(key);
  const stored = await page.request.get(link.split("#")[0]?.replace("/s/", "/api/shares/") ?? "");
  expect(Buffer.from(await stored.body()).toString("latin1")).not.toContain(key);
});

test("a changed byte, a wrong key or a cut link does not open", async ({ page }) => {
  const link = share("--yes", join(root, "fixtures/ownership"));
  const [base] = link.split("#");
  await page.route("**/api/shares/*", async (route) => {
    const answer = await route.fetch();
    const body = Buffer.from(await answer.body());
    body[40] = (body[40] ?? 0) ^ 1;
    await route.fulfill({ response: answer, body });
  });
  await page.goto(link);
  await expect(page.getByText("could not be unlocked")).toBeVisible();
  await page.unroute("**/api/shares/*");
  await page.goto("about:blank");
  await page.goto(`${base}#${"A".repeat(43)}`);
  await expect(page.getByText("could not be unlocked")).toBeVisible();
  await page.goto("about:blank");
  await page.goto(`${base}#short`);
  await expect(page.getByText("This link has lost its key")).toBeVisible();
});

test("the page's Delete button, and share --delete, take a Shared Report down", async ({
  page,
  request,
}) => {
  const link = share("--yes", join(root, "fixtures/ownership"));
  await page.goto(link);
  await expect(sharedCommits(page)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Delete it now" }).click();
  await expect(page.getByRole("heading", { name: "Deleted", level: 1 })).toBeVisible();
  await expect(page.getByText("This link no longer opens anything.")).toBeVisible();
  expect(
    (await request.get(link.split("#")[0]?.replace("/s/", "/api/shares/") ?? "")).status(),
  ).toBe(404);

  const other = share("--yes", join(root, "fixtures/ownership"));
  expect(share("--list")).toContain(other.split("#")[0]);
  expect(share("--delete", other)).toContain("Deleted");
  expect(
    (await request.get(other.split("#")[0]?.replace("/s/", "/api/shares/") ?? "")).status(),
  ).toBe(404);
});

test("an expired Shared Report answers 410, and the cleanup removes it", async ({
  page,
  request,
}) => {
  const link = share("--yes", "--expires", "1", join(root, "fixtures/ownership"));
  const id = link.split("/s/")[1]?.split("#")[0] ?? "";
  await sql(`UPDATE shares SET expires_at = 1 WHERE id = '${id}'`);
  expect((await request.get(`/api/shares/${id}`)).status()).toBe(410);
  await page.goto(link);
  await expect(page.getByText("This Shared Report has expired.")).toBeVisible();
  expect(builder("cleanup")).toContain('"shared":1');
  expect((await request.get(`/api/shares/${id}`)).status()).toBe(404);
});

test("the night's seed Builds read the most starred repositories again", async () => {
  test.setTimeout(90_000);
  await sql("UPDATE repositories SET report_at = 1 WHERE id = 'acme/ownership'");
  expect(builder("seed")).toContain("1 queued");
  await expect
    .poll(
      async () => {
        const row = (
          await sql("SELECT seed, report_at FROM repositories WHERE id = 'acme/ownership'")
        )[0];
        return { seed: row?.seed, built: Number(row?.report_at) > 1 };
      },
      { timeout: 60_000 },
    )
    .toEqual({ seed: true, built: true });
});

const PAGES = [
  "/dashboard",
  "/privacy",
  "/me",
  "/u/alice",
  "/u/alice/acme/ownership",
  "/gh/acme/ownership",
  "/gh/acme/ownership?screen=people",
  "/gh/acme/ownership?screen=universe",
  "/gh/nobody/nothing",
];

for (const path of PAGES) {
  test(`${path} has no serious accessibility problems`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const serious = violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map(
        (v) =>
          `${v.id} (${v.impact}): ${v.help} — ${v.nodes.length} element(s), e.g. ${v.nodes[0]?.target.join(" ")}`,
      );
    expect(serious).toEqual([]);
  });
}
