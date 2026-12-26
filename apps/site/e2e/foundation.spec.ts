import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const shots = resolve(import.meta.dirname, "../../../target/preview/site");
mkdirSync(shots, { recursive: true });

const PAGES: [string, string][] = [
  ["dashboard", "/dashboard"],
  ["privacy", "/privacy"],
  ["settings", "/me"],
  ["profile", "/u/alice"],
  ["person", "/u/alice/acme/ownership"],
  ["cards", "/u/alice/cards"],
  ["work", "/u/alice/work?from=2026-08-01&to=2026-08-31"],
  ["versus", "/vs/alice/bob"],
  ["repository", "/gh/acme/ownership"],
  ["repository-people", "/gh/acme/ownership?screen=people"],
  ["repository-activity", "/gh/acme/ownership?screen=activity"],
  ["repository-map", "/gh/acme/ownership?screen=map"],
  ["repository-commits", "/gh/acme/ownership?screen=commits"],
  ["repository-risk", "/gh/acme/ownership?screen=risk"],
  ["repository-releases", "/gh/acme/ownership?screen=releases"],
  ["not-found", "/gh/nobody/nothing"],
];

async function layoutShift(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((done) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as (PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          })[])
            if (!e.hadRecentInput) total += e.value;
        }).observe({ type: "layout-shift", buffered: true });
        setTimeout(() => done(total), 500);
      }),
  );
}

test.beforeAll(async ({ browser, request }) => {
  const page = await browser.newPage();
  await page.goto("/gh/acme/ownership");
  await expect
    .poll(async () => (await request.get("/gh/acme/ownership")).text(), { timeout: 30_000 })
    .toContain("Alice Example");
  await page.close();
});

for (const [name, path] of PAGES) {
  test(`${path} draws on the server, moves less than 0.05, and asks nothing again after hydration`, async ({
    page,
  }) => {
    const after: string[] = [];
    let loaded = false;
    page.on("request", (r) => {
      if (loaded && r.url().includes("/_serverFn/")) after.push(r.url());
    });
    await page.goto(path, { waitUntil: "load" });
    loaded = true;
    await page.waitForLoadState("networkidle");
    const shift = await layoutShift(page);
    test.info().annotations.push({ type: "cls", description: `${path} ${shift.toFixed(4)}` });
    expect(shift).toBeLessThan(0.05);
    expect(after).toEqual([]);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/favicon.svg");
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.screenshot({ path: join(shots, `phase32-${name}-${scheme}.png`), fullPage: true });
    }
  });
}

test("the theme chosen is drawn by the server, so the page never flashes the other one", async ({
  page,
  request,
}) => {
  const html = await (
    await request.get("/privacy", { headers: { cookie: "commitscape-theme=dark" } })
  ).text();
  expect(html).toMatch(/<html[^>]*data-theme="dark"/);
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/.exec(html)?.[1] ?? "";
  const sheets = [...head.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)].map(
    ([link]) => /\bhref="([^"]+)"/.exec(link)?.[1] ?? "",
  );
  const css = await Promise.all(sheets.map(async (href) => (await request.get(href)).text()));
  expect(css.some((sheet) => /@layer astryx-theme\s*\{/.test(sheet))).toBe(true);
  await page.context().addCookies([
    {
      name: "commitscape-theme",
      value: "dark",
      url: `http://127.0.0.1:${process.env.SITE_PORT ?? 8790}/`,
    },
  ]);
  const styles: string[] = [];
  page.on("console", (m) => styles.push(m.text()));
  await page.goto("/privacy");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await page.locator("style[data-astryx-theme]").count()).toBe(0);
  expect(styles.join("\n")).not.toContain("runtime style injection");
});

test("the repository page's search finds people and commits", async ({ page }) => {
  await page.goto("/gh/acme/ownership");
  const palette = page.getByRole("dialog", { name: "Search" });
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.keyboard.type("Carol");
  await expect(page.getByRole("option", { name: /^Carol/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /Commits that mention/ })).toBeVisible();
});

const newest = async (request: APIRequestContext) => {
  const list = (await (
    await request.get("/api/reports/acme/ownership/commits?limit=1")
  ).json()) as { rows: { sha: string; subject: string }[] };
  const commit = list.rows[0];
  expect(commit).toBeDefined();
  return commit!;
};

test("a commit has its own page, drawn by the server from an address with only its hash", async ({
  page,
  request,
}) => {
  const commit = await newest(request);
  const address = `/gh/acme/ownership?sha=${commit.sha.slice(0, 7)}`;
  expect(await (await request.get(address)).text()).toContain("data-commit-page");
  await page.goto(address);
  const found = page.locator("[data-commit-page]");
  await expect(found.getByRole("heading", { level: 2 })).toContainText(
    commit.subject.replace(/ \(#\d+\)$/, ""),
  );
  await expect(found).toContainText(/\d+ files?/, { timeout: 20_000 });
  await page.locator("header").getByRole("link", { name: "Commits", exact: true }).click();
  await expect(page).not.toHaveURL(/sha=/);
  await expect(page.locator("[data-commit]").first()).toBeVisible();
});

test("J moves to the next commit beside its pane, Escape closes the pane and Enter opens the page", async ({
  page,
}) => {
  await page.goto("/gh/acme/ownership?screen=commits");
  await page.waitForLoadState("networkidle");
  const second = await page.locator("[data-commit]").nth(1).getAttribute("data-sha");
  const pane = page.locator("[data-commit-peek]");
  await expect(pane).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("j");
  await expect(page).toHaveURL(new RegExp(`peek=${second}`));
  await expect(pane).toContainText(second!.slice(0, 7));
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/peek=none/);
  await expect(pane).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`sha=${second}`));
  await expect(page.locator("[data-commit-page]")).toBeVisible();
});

test("the commit list is one window of rows that ends with a quiet line, with the year beside it", async ({
  page,
}) => {
  await page.goto("/gh/acme/ownership?screen=commits");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[data-commit]").first()).toBeVisible({ timeout: 20_000 });
  await page.locator("[data-commit]").first().hover();
  await expect(async () => {
    await page.mouse.wheel(0, 2_000);
    await expect(page.getByText("That is the first commit.")).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByRole("img", { name: /Commits a day over a year/ })).toBeVisible();
  expect(await page.locator("[data-commit-list]").count()).toBe(1);
});

test("narrowing the list keeps its rows on show until the new ones are there", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=commits");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[data-commit]").first()).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => {
    const w = window as unknown as { __blank: boolean };
    w.__blank = false;
    new MutationObserver(() => {
      if (!document.querySelector("[data-commit]")) w.__blank = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  const search = page.getByRole("searchbox", { name: /Find a commit/ });
  await search.fill("beta");
  await page.waitForLoadState("networkidle");
  await search.fill("carol");
  await page.waitForLoadState("networkidle");
  await search.fill("");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[data-commit]").first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __blank: boolean }).__blank)).toBe(
    false,
  );
});

test("a day of Activity opens its commits from the keyboard", async ({ page }) => {
  await page.goto("/gh/acme/ownership?screen=activity&window=all");
  await page.waitForLoadState("networkidle");
  await page.getByRole("img", { name: /Press a day to see its commits/ }).focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/screen=commits.*since=\d+/);
  await expect(page.locator("[data-commit]").first()).toBeVisible();
});

test("Activity, the commit list and one commit fit a phone", async ({ page, request }) => {
  const commit = await newest(request);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const query of ["screen=activity", "screen=commits", `sha=${commit.sha}`]) {
    await page.goto(`/gh/acme/ownership?${query}`);
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  }
});

test("the repository page's search finds a commit by the start of its hash and opens it", async ({
  page,
  request,
}) => {
  const list = (await (
    await request.get("/api/reports/acme/ownership/commits?limit=1")
  ).json()) as {
    rows: { sha: string; subject: string }[];
  };
  const commit = list.rows[0];
  expect(commit).toBeDefined();
  await page.goto("/gh/acme/ownership");
  const palette = page.getByRole("dialog", { name: "Search" });
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.keyboard.type(commit?.sha.slice(0, 8) ?? "");
  const words = (commit?.subject ?? "").slice(0, 20).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const option = page.getByRole("option", { name: new RegExp(words) });
  await expect(option.first()).toBeVisible({ timeout: 10_000 });
  await option.first().click();
  await expect(page).toHaveURL(new RegExp(`sha=${commit?.sha}`));
  await expect(page.locator("[data-commit-page]")).toContainText(/\d+ files?/);
});
