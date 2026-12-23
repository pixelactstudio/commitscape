import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const shots = resolve(import.meta.dirname, "../../../target/preview/site");
mkdirSync(shots, { recursive: true });

const PAGES: [string, string][] = [
  ["dashboard", "/dashboard"],
  ["privacy", "/privacy"],
  ["settings", "/me"],
  ["profile", "/u/alice"],
  ["standing", "/u/alice/acme/ownership"],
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
  page.on("console", (m) => m.text().startsWith("SHIFT") && process.stdout.write(`${m.text()}\n`));
  return page.evaluate(
    () =>
      new Promise<number>((done) => {
        let total = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as (PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          })[])
            if (!e.hadRecentInput) {
              total += e.value;
              for (const s of (
                e as unknown as {
                  sources: {
                    node: Node | null;
                    previousRect: DOMRectReadOnly;
                    currentRect: DOMRectReadOnly;
                  }[];
                }
              ).sources)
                console.log(
                  "SHIFT",
                  e.value.toFixed(4),
                  Math.round(e.startTime),
                  [s.previousRect.x, s.previousRect.y, s.previousRect.width, s.previousRect.height]
                    .map(Math.round)
                    .join(","),
                  [s.currentRect.x, s.currentRect.y, s.currentRect.width, s.currentRect.height]
                    .map(Math.round)
                    .join(","),
                  (
                    (s.node instanceof Element ? s.node : s.node?.parentElement)?.outerHTML ?? ""
                  ).slice(0, 220),
                );
            }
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
  expect(html).toContain("@layer astryx-theme");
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
  const palette = page.getByRole("dialog", { name: "Search this Report" });
  await expect(async () => {
    await page.keyboard.press("Control+k");
    await expect(palette).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.keyboard.type("Carol");
  await expect(page.getByRole("option", { name: /^Carol/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /Commits that mention/ })).toBeVisible();
});

test("a commit opens in a sheet from the start of its hash in the address", async ({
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
  await page.goto(`/gh/acme/ownership?screen=commits&sha=${commit?.sha.slice(0, 7)}`);
  const sheet = page.locator("[data-commit-sheet]");
  await expect(sheet).toContainText(/\d+ files?/, { timeout: 20_000 });
  await expect(page.getByRole("dialog")).toContainText(commit?.subject ?? "");
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/sha=/);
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
  const palette = page.getByRole("dialog", { name: "Search this Report" });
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
  await expect(page.locator("[data-commit-sheet]")).toContainText(/\d+ files?/);
});
