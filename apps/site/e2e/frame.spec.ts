import { expect, test, type Page } from "@playwright/test";

const sidebar = (page: Page) =>
  page.locator('aside[aria-label="Sidebar"]').filter({ visible: true }).first();

async function ready(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

test.describe("on a wide screen", () => {
  test.use({ viewport: { width: 2200, height: 1000 } });

  for (const path of ["/dashboard", "/repositories", "/u/alice", "/vs/alice/bob"]) {
    test(`${path} fills the sheet from edge to edge`, async ({ page }) => {
      await ready(page, path);
      const sheet = (await page.locator("#main").boundingBox())!;
      const body = (await page.locator("#main > div").last().boundingBox())!;
      expect(Math.round(body.width)).toBeGreaterThanOrEqual(Math.round(sheet.width) - 4);
    });
  }
});

test("the views in the page bar neither scroll nor show a bar when they fit", async ({ page }) => {
  await ready(page, "/gh/acme/ownership?screen=universe");
  const views = page.getByRole("navigation", { name: "Views" });
  await expect(views).toBeVisible();
  const [across, down] = await views.evaluate((nav) => [
    nav.scrollWidth - nav.clientWidth,
    nav.scrollHeight - nav.clientHeight,
  ]);
  expect(across).toBe(0);
  expect(down).toBe(0);
  expect(await views.evaluate((nav) => getComputedStyle(nav).overflowY)).toBe("hidden");
});

test("Home and Repositories stand in the sidebar of a repository, and your repositories on your own pages", async ({
  page,
}) => {
  await ready(page, "/gh/acme/ownership");
  await expect(sidebar(page).getByRole("link", { name: "Home" })).toBeVisible();
  await expect(sidebar(page).getByRole("link", { name: /^Repositories/ })).toBeVisible();
  await ready(page, "/dashboard");
  await expect(sidebar(page).getByText("Your repositories")).toBeVisible();
  await expect(sidebar(page).getByRole("link", { name: "ownership" })).toBeVisible();
});

test("the switcher opens on a search field and goes by the keyboard", async ({ page }) => {
  await ready(page, "/gh/acme/ownership");
  await sidebar(page).getByTitle("acme/ownership").click();
  const find = page.getByRole("searchbox", { name: "Find a repository" });
  await expect(find).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator("a[data-switch]:focus")).toHaveCount(1);
  await find.focus();
  await find.fill("engines");
  await expect(page.locator("a[data-switch]", { hasText: "ownership" })).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/gh\/acme\/engines/);
});

test("from a repository to a person's page keeps the way back", async ({ page }) => {
  await ready(page, "/gh/acme/ownership");
  await sidebar(page).getByRole("button", { name: /dana$/ }).click();
  await page.getByRole("menuitem", { name: "Profile" }).click();
  await expect(page).toHaveURL(/\/u\/dana/);
  const back = page.locator("#main header").getByRole("link", { name: "acme/ownership" });
  await expect(back).toHaveAttribute("href", "/gh/acme/ownership");
  await back.click();
  await expect(page).toHaveURL(/\/gh\/acme\/ownership/);
});

test("going from one page of a repository to another keeps the old page and lights the new item at once", async ({
  page,
}) => {
  await ready(page, "/gh/acme/ownership");
  const heading = page.locator("#main header h1");
  await expect(heading).toHaveText("Overview");
  await sidebar(page).getByRole("link", { name: "People" }).click();
  await expect(sidebar(page).getByRole("link", { name: "People" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.locator("#main")).not.toContainText("Still reading", { timeout: 15_000 });
  await expect(heading).toHaveText("People");
});
