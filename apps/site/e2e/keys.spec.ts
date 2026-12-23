import { expect, test } from "@playwright/test";

test("J and K walk the rows of People and Branches", async ({ page }) => {
  test.setTimeout(180_000);
  const at = () => page.evaluate(() => document.activeElement?.getAttribute("href") ?? null);

  await page.goto("/gh/acme/ownership?screen=people");
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("j");
  const first = await at();
  expect(first).not.toBeNull();
  await page.keyboard.press("j");
  await expect.poll(at).not.toBe(first);
  await page.keyboard.press("k");
  await expect.poll(at).toBe(first);

  await page.goto("/gh/acme/fuel?screen=branches");
  await expect(page.getByRole("heading", { name: "1 merged branch can go" })).toBeVisible({
    timeout: 120_000,
  });
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("j");
  await expect
    .poll(() =>
      page.evaluate(() => !!document.activeElement?.closest("[data-row], [data-stretch]")),
    )
    .toBe(true);
});
