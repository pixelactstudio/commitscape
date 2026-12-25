import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { sql } from "./accounts";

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

test("a name typed before the page's code has come is looked for once it has", async ({ page }) => {
  let come = () => {};
  const typed = new Promise<void>((resolve) => {
    come = resolve;
  });
  await page.route(/\.js(\?|$)/, async (route) => {
    await typed;
    await route.continue();
  });
  await page.goto(`${REPO}?screen=code`, { waitUntil: "commit" });
  await page.getByRole("searchbox", { name: "Find a file by name or path" }).fill("g.txt");
  come();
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

const colourOf = (where: Locator) => where.evaluate((e) => getComputedStyle(e).color);

test("the words of a code file are coloured, in light and dark", async ({ page }) => {
  test.setTimeout(180_000);
  await page.route("https://raw.githubusercontent.com/**", (route) =>
    route.fulfill({
      body: 'import { a } from "./a";\n// a note\nexport const n: number = 42;\n',
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await page.goto("/gh/acme/crafted");
  await expect
    .poll(
      async () =>
        (await sql("SELECT report_at FROM repositories WHERE id = 'acme/crafted'"))[0]?.report_at ??
        null,
      { timeout: 90_000 },
    )
    .not.toBeNull();
  const failed: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && /hydrat/i.test(m.text())) failed.push(m.text());
  });
  await page.goto("/gh/acme/crafted?code=src%2Fapp.ts");
  const code = page.getByRole("region", { name: "app.ts, its text" });
  const keyword = code.locator(".syn-keyword").first();
  await expect(keyword).toBeVisible({ timeout: 30_000 });
  const light = await colourOf(keyword);
  expect(light).not.toBe(await colourOf(code));
  expect(await colourOf(code.locator(".syn-comment").first())).not.toBe(light);
  expect(await colourOf(code.locator(".syn-string").first())).not.toBe(light);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => colourOf(keyword)).not.toBe(light);
  expect(failed).toEqual([]);
});
