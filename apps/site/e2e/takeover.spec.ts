import { expect, test, type Page } from "@playwright/test";

const REPO = "/gh/acme/ownership";

async function takenOver(page: Page) {
  await expect
    .poll(() =>
      page
        .locator("main h1")
        .first()
        .evaluate((h) => Object.keys(h).some((key) => key.startsWith("__reactProps"))),
    )
    .toBe(true);
  await page.waitForLoadState("networkidle");
}

test.beforeAll(async ({ browser, request }) => {
  const page = await browser.newPage();
  await page.goto(REPO);
  await expect
    .poll(async () => (await request.get(REPO)).text(), { timeout: 30_000 })
    .toContain("Alice Example");
  await page.close();
});

for (const path of [REPO, `${REPO}?screen=code`, `${REPO}?screen=releases`, "/u/alice"])
  test(`the browser takes over what the server drew on ${path}`, async ({ page }) => {
    let come = () => {};
    const drawn = new Promise<void>((resolve) => {
      come = resolve;
    });
    await page.route(/\.js(\?|$)/, async (route) => {
      await drawn;
      await route.continue();
    });
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(page.locator("div[hidden][id^='S:']")).toHaveCount(0);
    const before = await page.locator("main, main h1").elementHandles();
    expect(before.length).toBeGreaterThan(1);
    come();
    await takenOver(page);
    for (const element of before) expect(await element.evaluate((e) => e.isConnected)).toBe(true);
  });

test("a part of the page the server sent late is not drawn a second time", async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ["setTimeout", "requestAnimationFrame"] as const) {
      const soon = window[name].bind(window) as (run: () => void, ms?: number) => number;
      Object.assign(window, {
        [name]: (run: () => void, ms?: number) =>
          run.name === "bound $RV" ? 0 : soon(run, ms),
      });
    }
  });
  await page.goto(`${REPO}?screen=releases`);
  await takenOver(page);
  await expect(page.getByText("No releases yet")).toHaveCount(1);
  await expect(page.getByText("No releases yet")).toBeVisible();
});
