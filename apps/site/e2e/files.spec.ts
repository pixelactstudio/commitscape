import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const shots = resolve(import.meta.dirname, "../../../target/preview/site");
mkdirSync(shots, { recursive: true });

const REPO = "/gh/acme/ownership";

const rows = (page: Page) => page.getByRole("treegrid").getByRole("row");

test.beforeAll(async ({ browser, request }) => {
  const page = await browser.newPage();
  await page.goto(REPO);
  await expect
    .poll(async () => (await request.get(REPO)).text(), { timeout: 30_000 })
    .toContain("Alice Example");
  await page.close();
});

test("the Files page opens a folder in the tree, by pointer and by keys", async ({ page }) => {
  await page.goto(`${REPO}?screen=code`);
  const alpha = rows(page).filter({ hasText: "alpha" }).first();
  await expect(alpha).toBeVisible();
  await alpha.getByRole("link", { name: "alpha", exact: true }).click();
  await expect(page).toHaveURL(/code=alpha%2F/);
  await expect(alpha).toHaveAttribute("aria-expanded", "true");
  await expect(rows(page).filter({ hasText: "f.txt" })).toBeVisible();

  await alpha.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(alpha).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ArrowRight");
  await expect(alpha).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("j");
  await expect(rows(page).filter({ hasText: "f.txt" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/code=alpha%2Ff\.txt/);
});

test("a file of the Files page is found by its name", async ({ page }) => {
  await page.goto(`${REPO}?screen=code`);
  await page.getByRole("searchbox", { name: "Find a file by name or path" }).fill("g.txt");
  await expect(rows(page).filter({ hasText: "g.txt" })).toBeVisible();
  await expect(rows(page).filter({ hasText: "f.txt" })).toHaveCount(0);
  await expect(page).toHaveURL(/find=g\.txt/);
});

test("one file shows its text, a chosen line lives in the address, and its history is a view", async ({
  page,
}) => {
  await page.route("https://raw.githubusercontent.com/**", (route) =>
    route.fulfill({ body: "one\ntwo\n", headers: { "access-control-allow-origin": "*" } }),
  );
  await page.goto(`${REPO}?code=alpha%2Ff.txt`);
  await expect(page.getByRole("heading", { name: "f.txt", level: 2 })).toBeVisible();
  const code = page.getByRole("region", { name: "f.txt, its text" });
  await expect(code).toBeVisible({ timeout: 20_000 });
  await code.getByRole("link", { name: "Line 1", exact: true }).click();
  await expect(page).toHaveURL(/line=1/);
  await expect(code.locator('[data-line="1"]')).toHaveAttribute("data-chosen", "true");
  await expect(page.getByText("Line 1 chosen")).toBeVisible();

  await page.reload();
  await expect(code.locator('[data-line="1"]')).toHaveAttribute("data-chosen", "true", {
    timeout: 20_000,
  });

  await page.getByRole("button", { name: /^History/ }).click();
  await expect(page).toHaveURL(/view=history/);
  await expect(page.getByRole("region", { name: "History" })).toBeVisible();

  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`${REPO}?code=alpha%2Ff.txt`);
    await expect(code).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: join(shots, `one-file-${scheme}.png`), fullPage: true });
  }
});

test("a file that is not there says so and offers the way back", async ({ page }) => {
  await page.goto(`${REPO}?code=alpha%2Fnot-here.txt`);
  await expect(page.getByText(/There is no not-here\.txt/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "All files" }).click();
  await expect(page).not.toHaveURL(/not-here/);
});

test("on a phone the Files page lists folders to touch, without sideways scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${REPO}?screen=code`);
  await expect(page.getByText("Touch a folder to open it.")).toBeVisible();
  await rows(page).filter({ hasText: "alpha" }).first().click();
  await expect(rows(page).filter({ hasText: "f.txt" })).toBeVisible();
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(wide).toBeLessThanOrEqual(0);
  await page.screenshot({ path: join(shots, "files-phone.png"), fullPage: true });
});
